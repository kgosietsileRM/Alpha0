import { rawValue } from '@/model/interpolate';
import { clamp } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import { focalDistance } from './data';
import { xyz } from './pose';

const axes = ['x', 'y', 'z'];
const read = (l: Layer, k: string, f: number) => (l.props[k] ? rawValue(l.props[k], f) : 0);
export interface TrailPoint {
  f: number;
  key: boolean;
  point: ReturnType<typeof xyz>;
}
/** Pure curve sampling. Don't seek the timeline or run a model/solver once
 * per dot. Only directly editable world-space tracks receive path handles. */
export function motionTrail(sc: Scene, l: Layer, orthographic = false) {
  const o = l.space;
  if (
    !o ||
    l.parent ||
    o.role === 'World' ||
    o.constraint === 'Follow' ||
    o.constraint === 'Copy transform' ||
    (o.role === 'Card' &&
      (l.folder || l.path?.length || l.constraint || l.props.motionX || l.props.motionY)) ||
    axes.some((k) => l.props[k]?.link || l.props[k]?.expr || l.props[k]?.bake)
  )
    return [];
  const keys = new Set<number>();
  for (const k of axes)
    for (const a of l.props[k]?.keys ?? [])
      if (a.f >= Math.max(0, l.in) && a.f < Math.min(sc.n, l.out)) keys.add(a.f);
  if (keys.size < 2) return [];
  const ordered = [...keys].sort((a, b) => a - b),
    start = ordered[0],
    end = ordered.at(-1)!;
  const times = new Set<number>();
  for (let i = 0; i <= 64; i++) times.add(Math.round(start + ((end - start) * i) / 64));
  if (keys.size <= 128) for (const k of keys) times.add(k);
  const path: TrailPoint[] = [];
  for (const f of [...times].sort((a, b) => a - b)) {
    const x = read(l, 'x', f) - sc.w / 2,
      y = read(l, 'y', f) - sc.h / 2;
    let z = read(l, 'z', f),
      scale = 1;
    if (o.role === 'Card') {
      z *= l.props.parallax ? clamp(read(l, 'parallax', f) / 100, -10, 10) : 1;
      if (o.keepSize && !orthographic) scale = Math.max(0.01, 1 + z / focalDistance(sc));
    }
    path.push({ f, key: keys.has(f), point: xyz(x * scale, y * scale, z) });
  }
  return path;
}
/** Moving a path key in a new dimension shouldn't translate the entire
 * animation. Hold untouched axes at the previous and following path key. */
export function guardTrailAxis(l: Layer, k: string, frame: number, value: number) {
  const t = prop(l, k);
  if (t.keys.length) return;
  let prev = -Infinity,
    next = Infinity;
  for (const key of axes)
    for (const point of l.props[key]?.keys ?? []) {
      if (point.f < frame) prev = Math.max(prev, point.f);
      if (point.f > frame) next = Math.min(next, point.f);
    }
  if (Number.isFinite(prev)) insertKey(l, k, prev, value, 'Ease In Out');
  if (Number.isFinite(next)) insertKey(l, k, next, value, 'Ease In Out');
}
