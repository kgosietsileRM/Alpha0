import { channel } from '@/flat/rig';
import { clamp, mix } from '@/model/math';
import { faceSpan } from './expressionTime';
import { val } from '@/model/interpolate';
import type { Bone2, Layer, Point, Scene, Skeleton2 } from '@/model/types';
import { driven, layerAt } from '@/nodes/runtime';
import { world } from '@/engine/compositor';
import { solve, type SolveOptions } from './kinematics';
import { poseTime } from './time';
import { faceKey, blinkKey, viewKey, offsetKey, type Feature, type Values } from './types';

export function facePose(role: Feature, id: number, amount: number, blink: number) {
  const side = role.startsWith('Left') ? -1 : 1;
  const [smile, squint, tilt, open] = [
    [0, 0, 0, 0],
    [1, 0.12, -9, 0.12],
    [-1, 0.14, 19, 0.04],
    [-0.4, 0.36, -32, 0.18],
    [0, -0.22, 9, 1],
    [0, 1, 0, 0],
  ][Math.round(id)] ?? [0, 0, 0, 0];
  if (role.includes('eye'))
    return [0, Math.max(blink, squint) * amount * 0.32, side * tilt * 0.35 + Math.max(blink, squint) * 75];
  if (role.includes('brow')) return [0, (-open + 0.22 * squint) * amount * 0.4, side * tilt];
  if (role === 'Jaw') return [0, open * amount, open * 13];
  return [0, amount * (-0.3 * smile + 0.12 * open), smile * 18 - open * 12];
}
export function expressionOffsets(r: Skeleton2, from: number, to: number, t: number, blink: number) {
  const out: Values = {};
  for (const p of r.face ?? []) {
    const a = facePose(p.feature, from, p.amount, blink),
      b = facePose(p.feature, to, p.amount, blink);
    (['x', 'y', 'turn'] as const).forEach((axis, i) => {
      out[`j2_${p.bone}_${axis}`] = mix(a[i], b[i], t);
    });
  }
  return out;
}
function faceAt(l: Layer, sc: Scene, f: number, view?: Values) {
  const r = l.skeleton!,
    active = driven(l, faceKey, f, sc),
    blink = clamp(driven(l, blinkKey, f, sc)?.value ?? view?.[blinkKey] ?? val(l, blinkKey, f, sc), 0, 1);
  const read = active?.value ?? view?.[faceKey] ?? val(l, faceKey, f, sc);
  const span =
    !active && view?.[faceKey] === undefined ? faceSpan(r, l.props[faceKey], poseTime(r.loop, f)) : undefined;
  if (span) return expressionOffsets(r, ...span, blink);
  return expressionOffsets(r, read, read, 0, blink);
}
export const viewAt = (l: Layer, sc: Scene, f: number) =>
  l.skeleton?.views?.length ? l.skeleton.views[Math.round(val(l, viewKey, f, sc)) - 1] : undefined;
export const isDriven = (l: Layer, b: Bone2, sc: Scene, f: number) => !!driven(l, channel(b), f, sc);
export function editableAngle(l: Layer, b: Bone2, sc: Scene, f: number) {
  if (!isDriven(l, b, sc, f)) return channel(b);
  return b.driver === 'Offset' ? offsetKey(b) : undefined;
}
export function toLocal(m: DOMMatrix, [x, y]: Point): Point {
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
}
export function solveAt(layer: Layer, sc: Scene, f: number, grab?: SolveOptions['grab'], initial?: Values) {
  const l = layerAt(layer, sc, f),
    r = l.skeleton;
  if (!r) return [];
  const view = driven(l, viewKey, f, sc) ? viewAt(l, sc, f)?.values : undefined;
  const offsets: Values = r.face?.length ? faceAt(l, sc, f, view) : {};
  const opts: SolveOptions = { frame: poseTime(r.loop, f), grab };
  if (r.magnets?.some((m) => m.space === 'Scene' || m.plant)) {
    const inverse = world(l, f, sc).inverse();
    opts.sceneToRig = (p) => toLocal(inverse, p);
  }
  if (l.folder) {
    opts.protected = new Set<string>();
    for (const b of r.bones)
      if (isDriven(l, b, sc, f)) {
        if (b.driver === 'Offset')
          offsets[channel(b)] =
            (offsets[channel(b)] ?? 0) + (initial?.[offsetKey(b)] ?? val(l, offsetKey(b), f, sc));
        else opts.protected.add(b.id);
      }
  }
  return solve(
    r,
    (k) => {
      const d = driven(l, k, f, sc);
      const v = d?.value ?? initial?.[k] ?? view?.[k] ?? (l.props[k] ? val(l, k, f, sc) : undefined);
      return offsets[k] ? (v ?? 0) + offsets[k] : v;
    },
    opts
  );
}
export function partDesign(layer: Layer, sc: Scene, f: number) {
  for (const owner of sc.layers) {
    if (!owner.skeleton?.parts?.some((p) => p.layer === layer.id)) continue;
    const l = layerAt(owner, sc, f),
      r = l.skeleton!,
      slot = r.parts?.find((p) => p.layer === layer.id);
    if (!slot) continue;
    const view = viewAt(l, sc, f),
      id = view?.swaps[slot.layer] ?? slot.symbol;
    const art = r.symbols?.find((s) => s.id === id);
    return { owner: l, slot, art, hidden: !!slot.hidden || !!view?.hidden.includes(slot.layer) };
  }
}
export function surfaceFor(l: Layer, sc: Scene, f: number, part?: string) {
  const r = l.skeleton;
  if (!r?.surfaces?.length) return;
  if (part) {
    const slot = r.parts?.find((p) => p.layer === part && p.kind === 'Mesh');
    if (slot) {
      const symbol = viewAt(l, sc, f)?.swaps[slot.layer] ?? slot.symbol;
      return r.surfaces.find((s) => s.layer === part && s.symbol === symbol);
    }
  }
  return r.surfaces.find((s) => !s.layer && !s.symbol);
}
