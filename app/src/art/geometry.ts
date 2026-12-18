import type { Box, Point } from '@/model/types';
import { dist, lerp, minus, plus, scale } from '@/ink/curves';
import { clamp } from '@/model/math';
export const corners = ([x, y, w, h]: Box): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
export const rect = (a: Point, b: Point): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.abs(a[0] - b[0]),
  Math.abs(a[1] - b[1]),
];
export const center = ([x, y, w, h]: Box): Point => [x + w / 2, y + h / 2];
export const inside = ([x, y, w, h]: Box, p: Point, r = 0) =>
  p[0] >= x - r && p[1] >= y - r && p[0] <= x + w + r && p[1] <= y + h + r;
export function extent(pts: Point[]): Box {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const [u, v] of pts) {
    x = Math.min(x, u);
    y = Math.min(y, v);
    r = Math.max(r, u);
    b = Math.max(b, v);
  }
  return [x, y, r - x, b - y];
}
export function inPolygon([x, y]: Point, pts: Point[]) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i],
      b = pts[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
export const angle = (a: Point, b: Point) => Math.atan2(b[1] - a[1], b[0] - a[0]);
export const degrees = (v: number) => (v * 180) / Math.PI;
export const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
export const signedArea = (pts: Point[]) =>
  pts.reduce((n, p, i) => n + cross(p, pts[(i + 1) % pts.length]), 0) / 2;
export function walk(pts: Point[], closed = false) {
  const a = closed ? [...pts, pts[0]] : pts;
  let length = 0;
  const marks = a.map((p, j) => (length += j ? dist(a[j - 1], p) : 0));
  const at = (s: number) => {
    let i = 1,
      r = a.length - 1;
    while (i < r) {
      const k = (i + r) >> 1;
      if (marks[k] < s) i = k + 1;
      else r = k;
    }
    const p = a[i - 1],
      q = a[i] || p;
    return {
      p: lerp(p, q, clamp((s - marks[i - 1]) / (marks[i] - marks[i - 1] || 1), 0, 1)),
      angle: angle(p, q),
    };
  };
  return { length, at };
}
export function resample(pts: Point[], count: number, closed = false) {
  const path = walk(pts, closed);
  return Array.from(
    { length: count },
    (_, i) => path.at((i * path.length) / Math.max(1, count - (closed ? 0 : 1))).p
  );
}
/** Unit square to quadrilateral homography. Shared by crop and plane projection. */
export function projector([a, b, c, d]: Point[]) {
  const u = minus(b, c),
    v = minus(d, c),
    z = minus(plus(a, c), plus(b, d)),
    den = cross(u, v);
  const g = den ? cross(z, v) / den : 0,
    h = den ? cross(u, z) / den : 0;
  const x = minus(scale(b, 1 + g), a),
    y = minus(scale(d, 1 + h), a);
  return (s: number, t: number): Point => {
    const w = 1 + g * s + h * t;
    return [(a[0] + x[0] * s + y[0] * t) / w, (a[1] + x[1] * s + y[1] * t) / w];
  };
}
export function convex(pts: Point[]) {
  const signs = pts.map((p, i) => cross(minus(pts[(i + 1) % 4], p), minus(pts[(i + 2) % 4], p)));
  return signs.every((n) => n > 1) || signs.every((n) => n < -1);
}
