import { fxDetail } from './finishing';
import { defVal, names, pair } from './constants';
import { copy, last } from './math';
import type { Cel, Curve, Drawing, DrawingLayer, Keyframe, Layer, PropertyTrack } from './types';

export const isCel = (l: Layer | undefined | null): l is DrawingLayer => !!l?.cels;
export const isIn = (l: Layer, f: number) => f >= l.in && f < l.out;
export const drawn = (l?: Layer) =>
  !!l && !['audio', 'camera', 'group', 'null', 'bone', 'light', 'environment', 'model'].includes(l.type);
export function prop(l: Layer, k: string): PropertyTrack {
  return l.props[k] ?? (l.props[k] = { v: defVal[k] ?? 0, ...fxDetail(l, k), keys: [] });
}

export function trackLabel(l: Layer, k: string, separate = false) {
  let str =
    l.props[k]?.label ||
    fxDetail(l, k)?.label ||
    (k.endsWith('round') && k !== 'round' ? 'Corner radius' : names[k]) ||
    k;
  const bone = k.match(/^bone(\d+)_(.+)$/);
  if (bone && !l.props[k]?.label) str = `Bone ${bone[1]} · ${names[bone[2]] || bone[2]}`;
  if (k === 'x' && (l.separate || separate)) str = 'X Position';
  if (k === 'sx' && separate) str = 'X Scale';
  if (k === 'ax' && separate) str = 'X Anchor';
  return str;
}

/** Keep edits to keys outside a partial bake. The covered part of the original
 * curve is preserved independently, even if its baked keys are removed. */
export function syncUnbaked(t: PropertyTrack) {
  const bake = t.bake;
  if (!bake) return;
  const inside = ({ f }: Keyframe) => bake.ranges.some(([a, b]) => f >= a && f <= b);
  const changes = t.keys.filter((key) => !inside(key));
  if (!bake.original && !changes.length) return;
  const source = bake.original ?? (bake.original = { v: t.v, keys: [] });
  source.keys = [...source.keys.filter(inside), ...copy(changes)].sort((a, b) => a.f - b.f);
}
export function retimeBake(t: PropertyTrack, fn: (f: number) => number) {
  if (!t.bake) return;
  const map = (f: number) => Math.round(fn(f));
  t.bake.ranges = t.bake.ranges.map(([a, b]) => {
    const x = map(a),
      y = map(b);
    return [Math.min(x, y), Math.max(x, y)];
  });
  const source = t.bake.original;
  if (source)
    source.keys = Array.from(
      new Map(
        source.keys.map((k) => {
          k.f = map(k.f);
          return [k.f, k] as const;
        })
      ).values()
    ).sort((a, b) => a.f - b.f);
}

export function groupKeys(l: Layer, k: string) {
  return pair[k] && !(k === 'x' && l.separate) ? [k, pair[k]] : [k];
}

export function animated(l: Layer) {
  return Object.keys(l.props).filter((k) => l.props[k].keys.length);
}

export function groupChannels(l: Layer, ks: string[]) {
  let out: string[] = [];
  ks.forEach((k) => {
    let pairKey = Object.keys(pair).find((a) => pair[a] === k && groupKeys(l, a).length > 1);
    k = pairKey || k;
    if (!out.includes(k)) out.push(k);
  });
  return out;
}

export function precedingIndex(a: { f: number }[], f: number) {
  let lo = 0,
    hi = a.length;
  while (lo < hi) {
    let m = (lo + hi) >> 1;
    if (a[m].f <= f) lo = m + 1;
    else hi = m;
  }
  return lo - 1;
}

export function preceding<T extends { f: number }>(a: T[], f: number) {
  return a[precedingIndex(a, f)];
}

export function celEnd(l: Layer, c: Cel) {
  return l.cels![l.cels!.indexOf(c) + 1]?.f ?? l.out;
}

export function newDrawing(l: Layer, orig?: Drawing) {
  let idx = Math.max(0, ...Object.keys(l.drawings!).map(Number)) + 1;
  l.drawings![idx] = orig ? copy(orig) : { strokes: [] };
  return idx;
}

export function putCel(l: Layer, f: number, d: number): Cel {
  if (!l.cels!.length || last(l.cels!).f < f) {
    let c = { f, d };
    l.cels!.push(c);
    return c;
  }
  let c = l.cels!.find((c) => c.f === f);
  if (c) c.d = d;
  else {
    c = { f, d };
    l.cels!.push(c);
    l.cels!.sort((a, b) => a.f - b.f);
  }
  return c;
}

export function insertKey(
  l: Layer,
  k: string,
  f: number,
  v: number,
  e?: string,
  fallback = 'Ease In Out',
  custom?: Curve
): Keyframe {
  let t = prop(l, k),
    a = t.keys;
  if (t.control === 'fixed') return { f, v: t.v, e: 'Hold' };
  if (t.control === 'discrete') {
    v = Math.round(v);
    e = 'Hold';
  }
  if (!a.length || last(a).f < f) {
    let key: Keyframe = { f, v, e: e || fallback };
    if (key.e === 'Custom' && custom) key.b = custom.slice();
    a.push(key);
    return key;
  }
  let hit = a.find((key) => key.f === f);
  if (hit) {
    hit.v = v;
    if (e) hit.e = e;
    return hit;
  }
  hit = { f, v, e: e || fallback };
  if (hit.e === 'Custom' && custom) hit.b = custom.slice();
  a.push(hit);
  a.sort((a, b) => a.f - b.f);
  return hit;
}

export function removeKey(l: Layer, k: string, f: number) {
  let t = prop(l, k);
  if (t.keys.length === 1 && t.keys[0].f === f) t.v = t.keys[0].v;
  t.keys = t.keys.filter((a) => a.f !== f);
}
