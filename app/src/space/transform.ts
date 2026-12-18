import { guardTrailAxis } from './trails';
import { Box3, Matrix4, Vector3 } from 'three';
import { say } from '@/app/overlays';
import { clamp, rnd } from '@/model/math';
import { val } from '@/model/interpolate';
import type { Layer } from '@/model/types';
import { driven } from '@/nodes/runtime';
import { editable, scene, setValue } from '@/state/access';
import { readUI } from '@/state/editor';
import { mutate } from '@/state/history';
import { boneKey, focalDistance } from './data';
import { rootSelection } from './editing';
import { location, orientation, type Actor } from './pose';
import { units, type Pane, type Hit, type Tool3 } from './guides';
import type { Stage } from './scene';
import { useWork } from './work';

function inverse(a: Actor, stage: Stage, bone = -1, frame?: number) {
  const local = new Matrix4(),
    object = a.bones[bone] || a.pivot;
  if (object.parent) local.copy(object.parent.matrixWorld).invert().setPosition(0, 0, 0);
  if (a.e.o.role === 'Card') {
    const at = (k: string) =>
      frame !== undefined && a.e.layer ? val(a.e.layer, k, frame, stage.sc) : a.e.v[k];
    const parallax = clamp(at('parallax') / 100, -10, 10);
    const m =
      a.e.o.keepSize && stage.shot.o.projection !== 'Orthographic'
        ? Math.max(0.01, 1 + (at('z') * parallax) / focalDistance(stage.sc))
        : 1;
    local.premultiply(new Matrix4().makeScale(1 / m, 1 / m, Math.abs(parallax) > 0.001 ? 1 / parallax : 0));
  }
  return local;
}
function members(stage: Stage) {
  const list = editable().filter(
    (l) => l.space && l.space.role !== 'World' && stage.actors.has(l.id) && !stage.actors.get(l.id)!.e.hidden
  );
  return rootSelection(
    scene().layers,
    list.map((l) => l.id)
  );
}
function movable(l: Layer, k: string) {
  return !l.lock && !l.props[k]?.link && !l.props[k]?.expr && !driven(l, k, readUI().frame, scene());
}
export function groundSelection(stage: Stage) {
  const list = members(stage).filter(
    (l) =>
      l.space?.shape !== 'Floor' && stage.drawables.has(l.id) && ['x', 'y', 'z'].every((k) => movable(l, k))
  );
  if (!list.length) return say('Select an unlocked object or card to place', 'Info');
  const floor = Array.from(stage.actors.values()).find(
    (a) => a.e.o.shape === 'Floor' && stage.drawables.has(a.e.id)
  );
  const level = floor ? new Box3().setFromObject(stage.drawables.get(floor.e.id)!).max.y : -stage.sc.h * 0.14;
  mutate(
    () => {
      for (const l of list) {
        const bounds = new Box3().setFromObject(stage.drawables.get(l.id)!);
        if (bounds.isEmpty()) continue;
        const t = new Vector3(0, level - bounds.min.y, 0).applyMatrix4(
          inverse(stage.actors.get(l.id)!, stage)
        );
        for (const [i, k] of ['x', 'y', 'z'].entries())
          if (Math.abs(t.getComponent(i)) > 0.0001)
            setValue(l, k, val(l, k) + t.getComponent(i) * (i ? -1 : 1));
      }
    },
    'Placed on ' + (floor?.e.name || 'working grid')
  );
}
/** Resolve the gesture once in world space, then transform each delta into its
 * own parent's basis. Animated parents never drag their selected children twice. */
export function beginTransform(p: Pane, hit: Hit, l: Layer, tool: Tool3) {
  const a = p.stage.actors.get(l.id)!;
  const bone = hit.bone ?? -1,
    axis = hit.axis ?? 3,
    rot = tool === 'Rotate',
    scale = tool === 'Scale';
  if (bone >= 0 && scale) return;
  const keys = (rot ? ['rx', 'ry', 'rot'] : scale ? ['sx', 'sy', 'sz'] : ['x', 'y', 'z']).map((k) =>
    bone >= 0 ? boneKey(bone, k) : k
  );
  const target = a.bones[bone] || a.pivot,
    unitsPerPx = units(p.cam, hit.trail?.point ?? location(target), p.h);
  const { local, snap, angle, increment } = useWork.getState();
  const basis = orientation(target);
  const list = bone >= 0 || hit.trail ? [l] : members(p.stage);
  const transforms = list.map((obj) => ({
    obj,
    base: keys.map((k) => val(obj, k)),
    allowed: keys.map((k) => movable(obj, k)),
    inverse: inverse(p.stage.actors.get(obj.id)!, p.stage, bone, hit.trail?.f),
  }));
  if (!transforms.length) return;
  return (dx: number, dy: number, ev: PointerEvent) => {
    const fine = ev.altKey ? 0.15 : 1;
    const delta = (hit.dir ? dx * hit.dir.x + dy * hit.dir.y : dx - dy) * fine;
    const quantize = ev.shiftKey !== snap;
    const step = rot ? angle : scale ? 10 : increment;
    const quant = (v: number) => (quantize ? Math.round(v / step) * step : v);
    const dir =
      axis === 3
        ? new Vector3(dx * fine, -dy * fine, 0).applyQuaternion(p.cam.quaternion)
        : new Vector3().setComponent(axis, delta * (axis === 0 ? 1 : -1));
    if (local && axis !== 3) dir.applyQuaternion(basis);
    dir.multiplyScalar(unitsPerPx);
    // Snap a single translation, not the absolute XYZ values of every separate
    // layer. This preserves their distances and keeps a local move on its axis.
    if (quantize && !rot && !scale) {
      if (axis !== 3) {
        const n = dir.length();
        if (n > 0) dir.multiplyScalar(quant(n) / n);
      } else dir.set(quant(dir.x), quant(dir.y), quant(dir.z));
    }
    let feedback = '';
    for (const { obj, base, allowed, inverse } of transforms) {
      const move = dir.clone().applyMatrix4(inverse);
      const offsets = [move.x, -move.y, -move.z];
      const values = [];
      for (let i = 0; i < 3; i++) {
        if (!allowed[i] || (rot && (axis === 3 ? 2 : axis) !== i) || (scale && axis !== 3 && i !== axis))
          continue;
        const value = rot
          ? quant(base[i] + delta * 0.77)
          : scale
            ? base[i] * Math.max(0.002, quant(100 + delta * 0.9) / 100)
            : base[i] + offsets[i];
        if (
          !rot &&
          !scale &&
          axis !== 3 &&
          Math.abs(offsets[i]) < 1e-9 &&
          !quantize &&
          Math.abs(delta) > 1e-9
        )
          continue;
        if (hit.trail) {
          if (
            !obj.props[keys[i]]?.keys.some((key) => key.f === hit.trail!.f) &&
            Math.abs(value - base[i]) < 0.00001
          )
            continue;
          guardTrailAxis(obj, keys[i], hit.trail.f, base[i]);
          setValue(obj, keys[i], value, hit.trail.f, true);
        } else setValue(obj, keys[i], value);
        if (obj === l || !feedback)
          values.push('XYZ'[i] + ' ' + rnd(value, 1) + (rot ? '°' : scale ? '%' : ''));
      }
      if (values.length) feedback = values.join('   ');
    }
    return feedback ? feedback + (quantize ? '   ·   Snap' : '') : 'Driven by graph';
  };
}
