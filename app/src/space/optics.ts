import { val } from '@/model/interpolate';
import { OrthographicCamera, type Vector3 } from 'three';
import { outputShot, shotWindow } from '@/engine/outputRange';
import { clamp, copy } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import { driven } from '@/nodes/runtime';
import { frameOf, viewCamera } from './angles';
import { focalDistance } from './data';
import { addTake, cutList, atFrame, resolvedPose } from './editorial';
import { location, type Lens, type Pose } from './pose';

export const opticTools = ['Pick focus', 'Track focus', 'Rack focus', 'Push / pull', 'Measure'] as const;
export type Optic = (typeof opticTools)[number];
export type FocusTool = Exclude<Optic, 'Push / pull' | 'Measure'>;
export const depthAt = (cam: Lens, point: Vector3) => -point.clone().applyMatrix4(cam.matrixWorldInverse).z;
export function depthInfo(pose: Pose, id: string, point: Vector3) {
  const item = pose.actors.get(id);
  if (!item) throw Error('Choose a visible surface');
  const depth = depthAt(pose.camera, point),
    center = depthAt(pose.camera, location(item.pivot));
  return { depth, center, bias: depth - center, delta: depth - pose.shot.v.focus, name: item.e.name };
}
function writable(sc: Scene, l: Layer, frame: number, keys: string[]) {
  if (l.lock) throw Error(`Unlock ${l.name} first.`);
  const key = keys.find(
    (k) => l.props[k]?.link || l.props[k]?.expr || l.props[k]?.bake || driven(l, k, frame, sc)
  );
  if (key) throw Error(`${l.name} · ${key} is driven. Edit the driver or release it first.`);
}
/** Compute the new pivot in camera coordinates, then solve back through
 * the parent and the card's parallax/keep-size transform. A position and
 * scale are computed from the original sample on every pointer move. */
export function depthMove(sc: Scene, pose: Pose, l: Layer, frame: number, hold: boolean) {
  const actor = pose.actors.get(l.id),
    o = l.space,
    cam = pose.camera;
  if (!actor || actor.e.hidden || actor.e.generated || !o || !['Model', 'Block', 'Card'].includes(o.role))
    throw Error('Drag a timeline prop or a 2.5D card.');
  if (o.constraint && o.constraint !== 'None') throw Error('Move the constraint controller instead.');
  const card = o.role === 'Card';
  if (
    card &&
    !o.linked &&
    (l.parent || l.folder || l.path?.length || l.props.motionX || l.props.motionY || l.constraint)
  )
    throw Error('Use an independent card or a 3D parent for this move.');
  // A shot that follows the dragged rig cannot preserve a fixed screen ray.
  const pending = [pose.shot.id],
    seen = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (id === l.id) throw Error('The camera follows this object. Use the Move tool or another camera.');
    if (seen.has(id)) continue;
    seen.add(id);
    const e = pose.actors.get(id)?.e;
    if (!e) continue;
    if (e.parent) pending.push(e.parent);
    if (e.o.target && (e.o.targetMode === 'Target' || (e.o.constraint && e.o.constraint !== 'None')))
      pending.push(e.o.target);
    if (e.o.ikTarget) pending.push(e.o.ikTarget);
    if (e.o.pole) pending.push(e.o.pole);
    for (const chain of e.o.chains ?? []) {
      pending.push(chain.target);
      if (chain.pole) pending.push(chain.pole);
    }
  }
  const v = actor.e.v,
    parallax = card ? clamp(v.parallax / 100, -10, 10) : 1;
  if (Math.abs(parallax) < 0.0001) throw Error('Increase parallax above zero before pushing this card.');
  const ortho = cam instanceof OrthographicCamera;
  const mult = (z: number) =>
    card && actor.e.o.keepSize && !ortho ? Math.max(0.01, 1 + z / focalDistance(sc)) : 1;
  const m0 = mult(v.z * parallax);
  const pt = location(actor.pivot).applyMatrix4(cam.matrixWorldInverse),
    d = -pt.z;
  if (d <= cam.near || d > cam.far) throw Error('Select a pivot in front of the active camera.');
  const matrix = actor.pivot.parent!.matrixWorld;
  if (Math.abs(matrix.determinant()) < 1e-14)
    throw Error('Restore the parent scale before moving this object.');
  const inverse = matrix.clone().invert();
  const linked = !!actor.e.parent;
  const scale = (!ortho && hold) || (!ortho && card && actor.e.o.keepSize);
  const axes = card ? ['sx', 'sy'] : ['sx', 'sy', 'sz'];
  const base = Object.fromEntries(axes.map((k) => [k, val(l, k, frame, sc)]));
  writable(sc, l, frame, ['x', 'y', 'z', ...(scale ? axes : [])]);
  function sample(distance: number) {
    const z = clamp(distance, cam.near * 2, cam.far * 0.98),
      ratio = ortho ? 1 : z / d;
    const point = pt.clone().multiplyScalar(ratio);
    point.z = -z;
    point.applyMatrix4(cam.matrixWorld).applyMatrix4(inverse);
    const m = mult(-point.z);
    const result: Record<string, number> = {
      x: point.x / m + (linked ? 0 : sc.w / 2),
      y: -point.y / m + (linked ? 0 : sc.h / 2),
      z: -point.z / parallax,
    };
    if (scale) for (const k of axes) result[k] = (base[k] * (hold ? ratio : 1) * m0) / m;
    return { depth: z, values: result };
  }
  return { start: d, sample };
}
export interface FocusRequest {
  frame: number;
  mode: FocusTool;
  id: string;
  point: Vector3;
  blur: number;
  length: number;
  auto: boolean;
}
/** Compute a complete immutable focus edit. Protect locked and connected
 * controls, and return all destructive changes for confirmation. */
export function planFocus(sc: Scene, pose: Pose, request: FocusRequest) {
  const { frame: f, mode, id, point, length, auto } = request;
  const hit = depthInfo(pose, id, point),
    subject = pose.actors.get(id)!.e;
  if (hit.depth <= pose.camera.near || hit.depth >= pose.camera.far)
    throw Error('Choose a point in front of the active camera.');
  const tracking = mode === 'Track focus',
    rack = mode === 'Rack focus';
  if (tracking && (subject.generated || !sc.layers.find((t) => t.id === id)?.space))
    throw Error('Use Pick focus for a generated surface, or Track Focus in the graph.');
  const source = outputShot(sc, f);
  let original = sc.layers.find((t) => t.id === source?.id);
  if (original && original.id !== pose.shot.id)
    throw Error('Hide the guide camera before editing the output shot.');
  if (pose.shot.layer?.guide) throw Error('Hide the guide camera before editing the output shot.');
  const notes: string[] = [];
  let draft = sc;
  if (!original) {
    const shots = cutList(sc);
    if (!shots) throw Error('Set a fixed camera switch in the graph before matching a shot.');
    const out = atFrame(shots, f).b;
    original = viewCamera(sc, frameOf(sc, pose), 'Focus · F ' + f, f, out);
    draft = addTake(sc, [original]);
    notes.push(
      `Add a matching free camera for frames ${f}–${out - 1}${source ? ' and use it on the foreground render' : ''}? It holds this framing. Use Director → Record first to keep a moving shot.`
    );
  }
  const camera = copy(original),
    options = camera.space!,
    was = options.focusTarget;
  const distanceKey = tracking || (rack && was) ? 'focusBias' : 'focus';
  const strength = clamp(request.blur, 0, 60);
  const setBlur = Math.abs(strength - pose.shot.v.dof) > 0.0001;
  const keys = [distanceKey, ...(tracking && !was ? ['focus'] : []), ...(setBlur ? ['dof'] : [])];
  writable(draft, original, f, keys);
  function set(k: string, v: number) {
    const t = prop(camera, k);
    if (t.keys.length || auto) insertKey(camera, k, f, v);
    else t.v = v;
  }
  let last = f,
    distance = hit.depth;
  if (rack) {
    const span = shotWindow(draft, f);
    if (!span) throw Error('The camera is dynamically switched. Use a fixed cut for a focus pull.');
    last = Math.min(f + Math.max(1, Math.round(length)), span[1] - 1);
    if (last === f) throw Error('Move earlier in this shot to leave room for the focus pull.');
    writable(draft, original, last, [distanceKey]);
    const end = resolvedPose(draft, last);
    if (end.shot.id !== camera.id) throw Error('Finish the focus pull before the next cut.');
    const next = end.actors.get(id);
    // A picked surface tracks its subject's solved pivot plus the original
    // surface offset. Without that subject, project the original world point.
    distance =
      next && !next.e.hidden
        ? depthAt(end.camera, location(next.pivot)) + hit.bias
        : depthAt(end.camera, point);
    if (distance <= end.camera.near || distance >= end.camera.far)
      throw Error('This point leaves the camera depth range. Try a shorter pull.');
    const anchor = was && end.actors.get(was);
    if (was && !anchor) throw Error('The current focus target is missing. Pick a manual distance first.');
    const target = anchor ? distance - depthAt(end.camera, location(anchor.pivot)) : distance;
    const track = prop(camera, distanceKey),
      inner = track.keys.filter((k) => k.f > f && k.f < last);
    if (inner.length)
      notes.push(
        `Replace ${inner.length} interior focus ${inner.length === 1 ? 'key' : 'keys'} between F ${f} and ${last}? Surrounding keys stay intact.`
      );
    track.keys = track.keys.filter((k) => k.f <= f || k.f >= last);
    insertKey(camera, distanceKey, f, was ? pose.shot.v.focusBias : pose.shot.v.focus, 'Ease In Out');
    insertKey(camera, distanceKey, last, target);
  } else {
    if (was && was !== (tracking ? id : undefined))
      notes.push(
        `Replace tracking on ${camera.name} with ${tracking ? 'a new subject' : 'manual focus'}? The focus target applies to the whole camera.`
      );
    if (tracking && !was && camera.props.focus?.keys.length)
      notes.push(
        'Tracking takes over this camera’s manual focus animation. The original keys are kept if you turn tracking off.'
      );
    if (tracking) {
      options.focusTarget = id;
      set('focusBias', hit.bias);
    } else {
      delete options.focusTarget;
      set('focus', distance);
    }
  }
  if (setBlur) set('dof', strength);
  const doc = { ...draft, layers: draft.layers.map((l) => (l === original ? camera : l)) };
  return { doc, camera, notes, last, distance, name: hit.name, key: distanceKey };
}
