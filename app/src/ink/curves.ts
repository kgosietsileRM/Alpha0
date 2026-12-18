import type { Box, Point } from '@/model/types';
import { clamp, copy, last, mix, rnd } from '@/model/math';
import type { Knot, Path } from './types';

export type Cubic = [Point, Point, Point, Point];
export type Projector = (p: Point) => Point;
export const identity: Projector = (p) => p;
export const plus = ([x, y]: Point, [u, v]: Point): Point => [x + u, y + v];
export const minus = ([x, y]: Point, [u, v]: Point): Point => [x - u, y - v];
export const scale = ([x, y]: Point, k: number): Point => [x * k, y * k];
export const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mag = (a: Point) => Math.hypot(...a);
export const unit = (a: Point) => scale(a, 1 / (mag(a) || 1));
export const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
export const lerp = (a: Point, b: Point, t: number): Point => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
export const roundPoint = (p: Point): Point => [rnd(p[0], 4), rnd(p[1], 4)];
export const rotate = ([x, y]: Point, t: number): Point => [
  x * Math.cos(t) - y * Math.sin(t),
  x * Math.sin(t) + y * Math.cos(t),
];
export function line(points: Point[], closed = false): Path {
  return { closed, knots: points.map((p) => ({ p })) };
}
export const segments = (path: Path) => Math.max(0, path.knots.length - (path.closed ? 0 : 1));
export function mapKnot(k: Knot, fn: Projector): Knot {
  const p = fn(k.p);
  return { ...k, p, i: k.i && minus(fn(plus(k.p, k.i)), p), o: k.o && minus(fn(plus(k.p, k.o)), p) };
}
export function mapPath(path: Path, fn: Projector): Path {
  return { ...path, knots: path.knots.map((k) => mapKnot(k, fn)) };
}
export function flip(path: Path): Path {
  return {
    ...path,
    knots: path.knots
      .slice()
      .reverse()
      .map((k) => ({ ...k, i: k.o, o: k.i })),
  };
}
export function edge(path: Path, j: number): [Knot, Knot] {
  const a = path.knots;
  return [a[j], a[(j + 1) % a.length]];
}
export function bezier(a: Knot, b: Knot): Cubic {
  const from = a.p,
    to = b.p;
  if (!a.o && !b.i) return [from, lerp(from, to, 1 / 3), lerp(from, to, 2 / 3), to];
  return [from, a.o ? plus(from, a.o) : from, b.i ? plus(to, b.i) : to, to];
}
export function point(c: Cubic, t: number): Point {
  const u = 1 - t,
    s = u * u * u,
    v = 3 * u * u * t,
    w = 3 * u * t * t,
    r = t * t * t;
  return [
    s * c[0][0] + v * c[1][0] + w * c[2][0] + r * c[3][0],
    s * c[0][1] + v * c[1][1] + w * c[2][1] + r * c[3][1],
  ];
}
export function split([a, b, c, d]: Cubic, t: number): [Cubic, Cubic] {
  const ab = lerp(a, b, t),
    bc = lerp(b, c, t),
    cd = lerp(c, d, t),
    l = lerp(ab, bc, t),
    r = lerp(bc, cd, t),
    m = lerp(l, r, t);
  return [
    [a, ab, l, m],
    [m, r, cd, d],
  ];
}
export function section(c: Cubic, a: number, b: number) {
  const left = b === 1 ? c : split(c, b)[0];
  return a === 0 ? left : split(left, a / b)[1];
}
/** Split even the wrapping edge of a closed contour without changing the curve. */
export function addAnchor(path: Path, index: number, t: number): number {
  const [a, b] = edge(path, index),
    [left, right] = split(bezier(a, b), clamp(t, 0.0001, 0.9999));
  const p = left[3],
    n: Knot = { p };
  if (a.o || b.i) {
    a.o = minus(left[1], a.p);
    b.i = minus(right[2], b.p);
    n.i = minus(left[2], p);
    n.o = minus(right[1], p);
    n.smooth = true;
  }
  path.knots.splice(index + 1, 0, n);
  return index + 1;
}
export function removeAnchor(path: Path, index: number) {
  if (!path.knots[index] || path.knots.length < 3) return false;
  path.knots.splice(index, 1);
  if (path.knots.length === 2) path.closed = false;
  return true;
}
/** Set a tangent from neighboring points. Limit each side independently so
 * close-spaced corners don't get an oversized handle from a longer segment. */
export function setSmooth(path: Path, j: number, enabled = true, tension = 1) {
  const a = path.knots,
    k = a[j],
    n = a.length;
  delete k.i;
  delete k.o;
  k.smooth = enabled;
  if (!enabled || n < 2) return;
  const prev = !j && !path.closed ? undefined : a[(j + n - 1) % n];
  const next = j === n - 1 && !path.closed ? undefined : a[(j + 1) % n];
  const left = prev ? minus(k.p, prev.p) : undefined,
    right = next ? minus(next.p, k.p) : undefined;
  let d = left && right ? plus(unit(left), unit(right)) : left || right!;
  if (mag(d) < 1e-6) d = right || left!;
  const tangent = scale(unit(d), tension / 3);
  if (left) k.i = scale(tangent, -mag(left));
  if (right) k.o = scale(tangent, mag(right));
}
export function flow(path: Path, strength = 1, all = false) {
  path.knots.forEach((k, i) => {
    if (all || k.smooth) setSmooth(path, i, true, strength);
  });
  return path;
}
export function moveHandle(k: Knot, side: 'i' | 'o', delta: Point, separate: boolean) {
  const opposite = side === 'i' ? 'o' : 'i';
  const partner = k[opposite];
  k[side] = delta;
  if (separate) k.smooth = false;
  else if (k.smooth) k[opposite] = scale(unit(delta), -mag(partner || delta));
}
/** Fit a cubic to a pointer dragging the curve, keeping the endpoints fixed. */
export function bendEdge(path: Path, j: number, t: number, delta: Point) {
  const [a, b] = edge(path, j),
    c = bezier(a, b),
    d = scale(delta, 1 / (3 * t * (1 - t) || 1));
  a.o = plus(minus(c[1], a.p), d);
  b.i = plus(minus(c[2], b.p), d);
  a.smooth = b.smooth = false;
}

/** Limit the sampling error by bounding the second derivative. Straight
 * segments always use one step, even on 1,000-point stars. */
export function steps([a, b, c, d]: Cubic, error = 0.4) {
  const m = (x: Point, y: Point, z: Point) => Math.hypot(x[0] - 2 * y[0] + z[0], x[1] - 2 * y[1] + z[1]);
  return clamp(
    Math.ceil(Math.sqrt((0.75 * Math.max(m(a, b, c), m(b, c, d))) / Math.max(0.01, error))),
    1,
    128
  );
}
export function flatten(path: Path, error = 0.45) {
  const out: Point[] = [];
  if (path.knots.length) out.push(path.knots[0].p);
  for (let j = 0; j < segments(path); j++) {
    const [a, b] = edge(path, j);
    if (a.o || b.i) {
      const curve = bezier(a, b),
        n = steps(curve, error);
      for (let i = 1; i < n; i++) out.push(point(curve, i / n));
    }
    if (!path.closed || j < segments(path) - 1) out.push(b.p);
  }
  return out;
}
export function onLine(p: Point, a: Point, b: Point) {
  const v = minus(b, a);
  const t = clamp(dot(minus(p, a), v) / (dot(v, v) || 1), 0, 1);
  return { t, d: dist(p, lerp(a, b, t)) };
}
export function onCubic(p: Point, c: Cubic, fn: Projector = identity) {
  const n = steps(c.map(fn) as Cubic, 0.35);
  let t = 0,
    d = Infinity,
    prev = fn(c[0]);
  for (let i = 1; i <= n; i++) {
    const q = fn(point(c, i / n)),
      r = onLine(p, prev, q);
    if (r.d < d) {
      d = r.d;
      t = (i - 1 + r.t) / n;
    }
    prev = q;
  }
  if (n === 1 || d > 30) return { t, d };
  let lo = Math.max(0, t - 1 / n),
    hi = Math.min(1, t + 1 / n);
  const distance = (u: number) => dist(p, fn(point(c, u)));
  for (let i = 0; i < 18; i++) {
    const s = (2 * lo + hi) / 3,
      r = (lo + 2 * hi) / 3;
    if (distance(s) < distance(r)) hi = r;
    else lo = s;
  }
  t = (lo + hi) / 2;
  return { t, d: distance(t) };
}
export function bounds(paths: Path[], pad = 0): Box {
  let x = Infinity,
    y = Infinity,
    u = -Infinity,
    v = -Infinity;
  const add = ([a, b]: Point) => {
    x = Math.min(x, a);
    y = Math.min(y, b);
    u = Math.max(u, a);
    v = Math.max(v, b);
  };
  for (const path of paths) {
    for (const k of path.knots) add(k.p);
    for (let j = 0; j < segments(path); j++) {
      const [a, b] = edge(path, j);
      if (!a.o && !b.i) continue;
      const c = bezier(a, b);
      for (const i of [0, 1]) {
        const [f, g, h, w] = c.map((p) => p[i]);
        const A = -f + 3 * g - 3 * h + w,
          B = 2 * (f - 2 * g + h),
          C = g - f;
        const inner = (t: number) => {
          if (t > 0 && t < 1) add(point(c, t));
        };
        if (Math.abs(A) < 1e-9) {
          if (Math.abs(B) > 1e-9) inner(-C / B);
          continue;
        }
        const det = B * B - 4 * A * C;
        if (det >= 0) {
          inner((-B + Math.sqrt(det)) / (2 * A));
          inner((-B - Math.sqrt(det)) / (2 * A));
        }
      }
    }
  }
  return Number.isFinite(x + y + u + v) ? [x - pad, y - pad, u - x + 2 * pad, v - y + 2 * pad] : [0, 0, 0, 0];
}
/** Iterative Douglas–Peucker; a long stylus gesture must not exhaust the call stack. */
export function simplify(pts: Point[], eps: number): Point[] {
  if (pts.length < 3) return pts.slice();
  const marks = new Set([0, pts.length - 1]);
  const ranges = [[0, pts.length - 1]];
  while (ranges.length) {
    const [i, j] = ranges.pop()!;
    let k = -1,
      far = eps;
    for (let u = i + 1; u < j; u++) {
      const d = onLine(pts[u], pts[i], pts[j]).d;
      if (d > far) {
        far = d;
        k = u;
      }
    }
    if (k < 0) continue;
    marks.add(k);
    ranges.push([i, k], [k, j]);
  }
  return pts.filter((_, i) => marks.has(i));
}
export function freehand(pts: Point[], smoothing: number, scale = 1, closed = false) {
  const reduced = simplify(pts, (0.2 + smoothing * 0.026) / scale);
  if (closed && reduced.length > 2 && dist(reduced[0], last(reduced)) * scale < 8) reduced.pop();
  const path = line(reduced.map(roundPoint), closed && reduced.length > 2);
  if (smoothing) flow(path, 0.45 + smoothing * 0.008, true);
  return path;
}
/** Convert older quadratic-smoothed ink to exactly matching cubic handles. */
export function upgradeStroke(pts: Point[]) {
  const path = line(pts.slice(0, 1));
  if (pts.length <= 1) return path;
  for (let j = 1; j < pts.length - 1; j++) {
    const a = last(path.knots),
      p = lerp(pts[j], pts[j + 1], 0.5);
    a.o = scale(minus(pts[j], a.p), 2 / 3);
    path.knots.push({ p, i: scale(minus(pts[j], p), 2 / 3), smooth: true });
  }
  path.knots.push({ p: last(pts) });
  return path;
}
export function connect(a: Path, start: boolean, b: Path, end: boolean) {
  const first = copy(start ? flip(a) : a),
    second = copy(end ? flip(b) : b);
  const tail = last(first.knots),
    head = second.knots[0];
  delete tail.o;
  delete head.i;
  if (dist(tail.p, head.p) < 0.05) {
    tail.o = head.o;
    second.knots.shift();
  }
  first.knots.push(...second.knots);
  return first;
}
