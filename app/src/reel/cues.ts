import type { Layer, Scene, Marker } from '@/model/types';
import { clamp, rnd, uid } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import { limitProperty } from '@/nodes/channels';
import type { Reaction } from './types';
import { onsets, response } from './bands';
import type { Sound } from '@/engine/types';
import { previous, team, trimmed } from './timing';
import { squeeze } from './ops';
export function stamp(
  sc: Scene,
  f: number,
  sync: NonNullable<Marker['sync']>,
  layer?: string,
  name?: string
) {
  const marker: Marker = {
    id: uid(),
    f: clamp(Math.round(f), 0, sc.n - 1),
    name:
      name?.trim() ||
      sync + ' ' + (sc.markers.filter((m) => m.sync === sync && m.layer === layer).length + 1),
    color: sync === 'Beat' ? '#6ad4ba' : sync === 'Tap' ? '#f9ad62' : '#bd9df6',
    layer,
    sync,
  };
  sc.markers.push(marker);
  return marker;
}
export function detect(
  sc: Scene,
  l: Layer,
  s: Partial<Sound> | undefined,
  signal: Reaction['band'],
  sensitivity: number,
  gap: number
) {
  const beats = onsets(l, sc, s, signal, sensitivity, gap);
  return installBeats(sc, l, beats);
}
/** Replace cues only after analysis has finished and its project is still current. */
export function installBeats(sc: Scene, l: Layer, beats: number[]) {
  sc.markers = sc.markers.filter((m) => m.sync !== 'Beat' || m.layer !== l.id);
  for (const [i, f] of beats.entries()) stamp(sc, f, 'Beat', l.id, `Beat ${i + 1}`);
  return beats.length;
}
export function tempo(a: number[], fps: number) {
  const gaps = a
    .slice(1)
    .map((f, i) => f - a[i])
    .filter((x) => x > 0)
    .sort((a, b) => a - b);
  return gaps.length ? rnd((60 * fps) / gaps[Math.floor(gaps.length / 2)], 1) : 0;
}
export function nearest(f: number, frames: number[], within = Infinity) {
  let diff = within,
    result = f;
  for (const time of frames) {
    const d = Math.abs(time - f);
    if (d <= diff) {
      diff = d;
      result = time;
    }
  }
  return result;
}
/** Quantize complete poses, never collapsing two original times onto one
 * marker or changing key order. Retain handles and easing verbatim. */
export function snapPose(l: Layer, frames: number[], within: number) {
  const times = Array.from(
    new Set(
      Object.values(l.props)
        .filter((t) => !t.bake)
        .flatMap((t) => t.keys.map((k) => k.f))
    )
  ).sort((a, b) => a - b);
  const result = new Map<number, number>();
  let last = -Infinity,
    n = 0;
  for (const [i, f] of times.entries()) {
    const next = times[i + 1] ?? Infinity;
    const t = nearest(f, frames, within),
      value = t > last && t < next ? t : f;
    if (value !== f) n++;
    last = value;
    result.set(f, value);
  }
  for (const t of Object.values(l.props)) if (!t.bake) for (const k of t.keys) k.f = result.get(k.f) ?? k.f;
  return n;
}
export function snapStart(sc: Scene, l: Layer, frames: number[], within: number) {
  const f = nearest(l.in, frames, within),
    prior = previous(sc, l),
    left = prior?.out === l.in ? prior : undefined;
  if (f === l.in) return false;
  if (
    team(l, sc).some((x) => x.lock) ||
    (left && team(left, sc).some((x) => x.lock)) ||
    trimmed(l, 'in', f) !== f ||
    (left && trimmed(left, 'out', f) !== f)
  )
    return false;
  if (left) squeeze(sc, left, 'out', f, false);
  squeeze(sc, l, 'in', f, false);
  return true;
}
export function bakeResponse(
  sc: Scene,
  source: Layer,
  target: Layer,
  s: Partial<Sound> | undefined,
  settings: Reaction,
  first: number,
  last: number,
  step: number
) {
  const t = prop(target, settings.key);
  if (t.control === 'fixed' || t.bake || t.expr || t.link || step < 1 || last <= first) return 0;
  const values = [];
  // The value rendered live is also the value written into the curve. Tiny
  // rounding errors at an opacity threshold can still change exported pixels.
  const sample = (f: number) => [
    f,
    limitProperty(target, settings.key, response(settings, source, f, sc, s)),
  ];
  for (let f = first; f < last; f += step) values.push(sample(f));
  if (values.at(-1)?.[0] !== last - 1) values.push(sample(last - 1));
  if (!values.length) return 0;
  t.keys = t.keys.filter((k) => k.f < first || k.f >= last);
  const after = t.keys.filter((k) => k.f >= last);
  t.keys = t.keys.filter((k) => k.f < first);
  for (const [f, v] of values) insertKey(target, settings.key, f, v, 'Linear');
  t.keys.push(...after);
  (target.reel ??= {}).react = { ...settings, off: true };
  return values.length;
}
