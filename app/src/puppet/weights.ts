import type { Bone2, Point, Skeleton2 } from '@/model/types';
import { clamp, mix } from '@/model/math';
import type { Surface, WeightKey, BrushOp, Pin, Factor } from './types';
import { coverage } from './coverage';
export const unit = (v: number) => clamp(v, 0, 1);
export function normalized(row: number[]) {
  const s = row.reduce((a, b) => a + b, 0);
  return s > 1e-14 ? row.map((v) => v / s) : row.map(() => 0);
}
export function withInfluence(row: number[], i: number, value: number) {
  const v = unit(value),
    others = row.reduce((s, n, j) => (i === j ? s : s + n), 0);
  if (others < 1e-12) return row.map((_, j) => (j === i && v > 0 ? 1 : 0));
  return row.map((n, j) => (j === i ? v : (n * (1 - v)) / others));
}
export function remap(value: number, factor?: Factor) {
  if (!factor) return value;
  const { shape, power, strength } = factor,
    x = unit(value);
  let y = x;
  if (shape === 'Sine') y = Math.sin((x * Math.PI) / 2);
  if (shape === 'Ease in') y = x * x;
  if (shape === 'Ease out') y = x * (2 - x);
  if (shape === 'Ease in-out') y = x * x * (3 - 2 * x);
  if (shape === 'Curve') y = x ** power / (x ** power + (1 - x) ** power);
  if (shape === 'Falloff') y = x ** power;
  return mix(x, y, strength);
}
export const factorWeights = (weights: number[][], factor?: Factor) =>
  factor?.on === 'Weights'
    ? weights.map((row) => normalized(row.map((n) => remap(n, factor))))
    : weights.map((row) => [...row]);
/** Isolated sparse tracks. Two keys on different bones (or different vertices)
 * must not insert phantom samples on each other's curves. */
export function interpolateWeights(s: Surface, bones: Bone2[]) {
  const ids = new Map(bones.map((b, i) => [b.id, i])),
    tracks = new Map<number, { f: number; n: number; hold?: boolean }[]>();
  for (const k of s.keys) {
    const j = ids.get(k.bone);
    if (j === undefined) continue;
    for (const [i, n] of k.samples) {
      const key = i * bones.length + j,
        list = tracks.get(key) ?? [];
      list.push({ f: k.f, n, hold: k.hold });
      tracks.set(key, list);
    }
  }
  for (const list of tracks.values()) list.sort((a, b) => a.f - b.f);
  return (i: number, j: number, f: number) => {
    const list = tracks.get(i * bones.length + j);
    if (!list) return s.weights[i][j];
    let lo = 0,
      hi = list.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (list[m].f > f) hi = m;
      else lo = m + 1;
    }
    const a = list[lo - 1],
      b = list[lo];
    if (!a) return b.n;
    if (a.hold || !b) return a.n;
    return mix(a.n, b.n, (f - a.f) / (b.f - a.f));
  };
}
export function sampleWeights(s: Surface, bones: Bone2[], f: number) {
  const rows = s.weights.map((r) => [...r]);
  if (!s.keys.length) return rows;
  const ids = new Map(bones.map((b, i) => [b.id, i]));
  const curves = new Map<number, { p?: [number, number, boolean]; n?: Point }>();
  for (const key of s.keys) {
    const j = ids.get(key.bone);
    if (j === undefined) continue;
    for (const [i, value] of key.samples) {
      const id = i * bones.length + j,
        track = curves.get(id) ?? {};
      if (key.f <= f && (!track.p || key.f > track.p[0])) track.p = [key.f, value, !!key.hold];
      if (key.f > f && (!track.n || key.f < track.n[0])) track.n = [key.f, value];
      curves.set(id, track);
    }
  }
  const touched = new Map<number, Map<number, number>>();
  for (const [index, { p, n }] of curves) {
    const i = Math.floor(index / bones.length),
      j = index % bones.length;
    const at = touched.get(i) ?? new Map<number, number>();
    at.set(j, p ? (n && !p[2] ? mix(p[1], n[1], (f - p[0]) / (n[0] - p[0])) : p[1]) : n![1]);
    touched.set(i, at);
  }
  for (const [i, set] of touched) {
    const row = rows[i],
      sum = [...set.values()].reduce((a, b) => a + b, 0),
      other = row.reduce((a, b, j) => (set.has(j) ? a : a + b), 0);
    const next = row.map((n, j) => set.get(j) ?? (other > 1e-12 ? (n * Math.max(0, 1 - sum)) / other : 0));
    rows[i] = normalized(next);
  }
  return rows;
}
export function writeWeights(
  s: Surface,
  bones: Bone2[],
  bone: string,
  f: number | undefined,
  rows: number[][],
  touched: Set<number>,
  hold = false
) {
  const index = bones.findIndex((b) => b.id === bone);
  if (index < 0 || !touched.size) return;
  if (f === undefined) {
    for (const i of touched) s.weights[i] = withInfluence(s.weights[i], index, rows[i][index]);
    return;
  }
  let key = s.keys.find((k) => k.f === f && k.bone === bone);
  if (!key) {
    s.keys.push((key = { f, bone, samples: [] }));
    s.keys.sort((a, b) => a.f - b.f);
  }
  const entries = new Map(key.samples);
  for (const i of touched) entries.set(i, rows[i][index]);
  key.samples = [...entries];
  key.hold = hold;
}
export function validPins(pins: Pin[], size: number) {
  const used = new Set<number>();
  return pins.every(
    (p) =>
      !!p &&
      Number.isInteger(p.index) &&
      p.index >= 0 &&
      p.index < size &&
      Number.isFinite(p.strength) &&
      p.strength > 0 &&
      p.strength <= 1 &&
      !used.has(p.index) &&
      used.add(p.index)
  );
}
export function setPin(pins: Pin[], index: number, strength: number) {
  const next = pins.filter((p) => p.index !== index);
  if (strength > 0) next.push({ index, strength: unit(strength) });
  return next;
}
/** Copy only changed weight entries into a transfer. The earlier keyframes
 * remain shared during the transient brush session. */
export function seedBone(s: Surface, bones: Bone2[], newBone: Bone2) {
  const mask = coverage(s.box, s.mask),
    j = bones.indexOf(newBone);
  const gain = s.rest.map((v, i) => {
    if (!mask.accepts(v, newBone)) return 0;
    const [a, b] = newBone.a,
      dx = newBone.b[0] - a,
      dy = newBone.b[1] - b;
    const t = unit(((v[0] - a) * dx + (v[1] - b) * dy) / (dx * dx + dy * dy || 1));
    const w = Math.exp(-((v[0] - a - t * dx) ** 2 + (v[1] - b - t * dy) ** 2) / newBone.radius ** 2);
    return w < 0.004 ? 0 : s.weights[i].some(Boolean) ? w * 0.55 : 1;
  });
  s.weights = s.weights.map((row, i) => {
    const r = row.map((n) => n * (1 - gain[i]));
    r.splice(j, 0, gain[i]);
    return r;
  });
  s.keys = s.keys.map((k) => ({ ...k, samples: k.samples.map(([i, v]) => [i, v * (1 - gain[i])] as Point) }));
}
export function withoutBone(s: Surface, bones: Bone2[], id: string) {
  const j = bones.findIndex((b) => b.id === id);
  const samples = new Map<number, number[][]>();
  for (const key of s.keys)
    if (key.bone !== id && !samples.has(key.f)) samples.set(key.f, sampleWeights(s, bones, key.f));
  s.keys = s.keys
    .filter((k) => k.bone !== id)
    .map((k) => ({
      ...k,
      samples: k.samples.map(
        ([i]) =>
          [
            i,
            normalized(samples.get(k.f)![i].filter((_, n) => n !== j))[
              bones.filter((b) => b.id !== id).findIndex((b) => b.id === k.bone)
            ],
          ] as Point
      ),
    }));
  s.weights = s.weights.map((row) => normalized(row.filter((_, i) => i !== j)));
}
/** An index in the posed plane keeps brush radii circular even for long,
 * thin surfaces. Coverage and smoothing are checked in the rest plane. */
export function brushIndex(
  s: Surface,
  rig: Skeleton2,
  bone: Bone2,
  posed: Point[],
  radius: number,
  axis: Point = [1, 1],
  hardness = 0
) {
  const mask = coverage(s.box, s.mask),
    j = rig.bones.indexOf(bone);
  const cells = new Map<string, number[]>(),
    adjacency = Array.from({ length: posed.length }, () => new Set<number>());
  const bin = (v: number, k: number) => Math.floor((v * axis[k]) / radius);
  posed.forEach(([x, y], i) => {
    const k = bin(x, 0) + ',' + bin(y, 1),
      a = cells.get(k) ?? [];
    a.push(i);
    cells.set(k, a);
  });
  for (let k = 0; k < s.faces.length; k += 3)
    for (let p = 0; p < 3; p++)
      for (const q of [1, 2]) adjacency[s.faces[k + p]].add(s.faces[k + ((p + q) % 3)]);
  return (
    rows: number[][],
    touched: Set<number>,
    p: Point,
    rest: Point,
    op: BrushOp,
    pressure: number,
    replace = 1
  ) => {
    if (j < 0 || !mask.group(rest)) return 0;
    const change = new Map<number, number>();
    const x = bin(p[0], 0),
      y = bin(p[1], 1);
    for (let a = x - 1; a <= x + 1; a++)
      for (let b = y - 1; b <= y + 1; b++)
        for (const i of cells.get(a + ',' + b) ?? []) {
          const v = s.rest[i],
            q = posed[i];
          const d = Math.hypot((q[0] - p[0]) * axis[0], (q[1] - p[1]) * axis[1]) / radius;
          if (d >= 1 || !mask.connected(rest, v) || !mask.accepts(v, bone)) continue;
          const edge = d <= hardness ? 0 : (d - hardness) / (1 - hardness);
          const gain = unit((1 - edge * edge) ** 2 * pressure),
            start = rows[i][j];
          let n = op === 'Replace' ? mix(start, replace, gain) : start + (op === 'Subtract' ? -gain : gain);
          if (op === 'Smooth') {
            const local = [...adjacency[i]].filter(
              (h) => mask.connected(v, s.rest[h]) && mask.accepts(s.rest[h], bone)
            );
            n = local.length
              ? mix(start, local.reduce((sum, h) => sum + rows[h][j], 0) / local.length, gain)
              : start;
          }
          if (Math.abs(unit(n) - start) > 1e-8) change.set(i, n);
        }
    for (const [i, n] of change) {
      rows[i] = withInfluence(rows[i], j, n);
      touched.add(i);
    }
    return change.size;
  };
}
export function keyAtFrame(keys: WeightKey[], f: number) {
  return keys.filter((k) => k.f === f);
}
