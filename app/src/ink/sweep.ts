import { clamp, copy, last } from '@/model/math';
import type { Point } from '@/model/types';
import {
  bezier,
  dist,
  dot,
  edge,
  lerp,
  mag,
  minus,
  onLine,
  point,
  scale,
  section,
  segments,
  setSmooth,
  steps,
  type Cubic,
  type Projector,
} from './curves';
import type { Knot, Path } from './types';

type Interval = [number, number];
/** Intersect a line with a swept disc, including end caps. Sampling just
 * vertices would miss a crossing in the middle of a long straight line. */
function sweepIntervals(
  a: Point,
  b: Point,
  stroke: Point[],
  radius: number,
  emit: (x: number, y: number) => void
) {
  const v = minus(b, a),
    len = dot(v, v);
  if (len < 1e-10) return;
  const range = (t: number, h: number) => {
    if (t + h > 0 && t - h < 1) emit(Math.max(0, t - h), Math.min(1, t + h));
  };
  for (let i = 0; i < stroke.length; i++) {
    const origin = stroke[i],
      u = minus(a, origin),
      tc = -dot(u, v) / len;
    const r2 = radius * radius - (dot(u, u) - tc * tc * len);
    if (r2 > 0) range(tc, Math.sqrt(r2 / len));
    if (i === stroke.length - 1) continue;
    const axis = minus(stroke[i + 1], origin),
      l = mag(axis);
    if (l < 1e-7) continue;
    const normal: Point = [-axis[1], axis[0]];
    let lo = 0,
      hi = 1;
    const window = (dir: Point, min: number, max: number) => {
      const p = dot(u, dir),
        s = dot(v, dir);
      if (Math.abs(s) < 1e-9) return p >= min && p <= max;
      const a = (min - p) / s,
        b = (max - p) / s;
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
      return hi > lo;
    };
    if (window(axis, 0, l * l) && window(normal, -radius * l, radius * l)) emit(lo, hi);
  }
}
function eraseIntervals(c: Cubic, stroke: Point[], r: number, project: Projector) {
  const n = steps(c.map(project) as Cubic, 0.24),
    pieces: Interval[] = [];
  let prev = project(c[0]);
  for (let i = 0; i < n; i++) {
    const q = project(point(c, (i + 1) / n));
    sweepIntervals(prev, q, stroke, r, (a, b) => {
      if (b - a > 0.000001) pieces.push([(i + a) / n, (i + b) / n]);
    });
    prev = q;
  }
  const joined: Interval[] = [];
  for (const part of pieces.sort((a, b) => a[0] - b[0])) {
    const tail = last(joined);
    if (tail && tail[1] >= part[0] - 1e-6) tail[1] = Math.max(tail[1], part[1]);
    else joined.push(part);
  }
  return joined;
}
/** Return open fragments. Cut only the affected cubics; untouched sections
 * retain their original controls. The cutting brush is in view coordinates. */
export function erasePath(path: Path, stroke: Point[], r: number, project: Projector) {
  if (path.knots.length === 1) {
    const p = project(path.knots[0].p);
    if (stroke.some((a, i) => (i ? onLine(p, stroke[i - 1], a).d <= r : dist(p, a) <= r))) return [];
    return [path];
  }
  const out: Path[] = [];
  let chain: Knot[] = [],
    changed = false;
  const finish = () => {
    if (chain.length >= 2) out.push({ closed: false, knots: chain });
    chain = [];
  };
  for (let j = 0; j < segments(path); j++) {
    const [a, b] = edge(path, j),
      c = bezier(a, b),
      cuts = eraseIntervals(c, stroke, r, project);
    const keep = (lo: number, hi: number) => {
      if (hi - lo < 1e-6) return;
      const [p, u, v, q] = section(c, lo, hi);
      if (!chain.length) chain.push({ p, smooth: lo === 0 && a.smooth });
      const knot: Knot = { p: q, smooth: hi === 1 && b.smooth };
      if (a.o || b.i) {
        last(chain).o = minus(u, p);
        knot.i = minus(v, q);
      }
      chain.push(knot);
    };
    let t = 0;
    for (const [lo, hi] of cuts) {
      changed = true;
      keep(t, lo);
      finish();
      t = hi;
    }
    keep(t, 1);
  }
  if (!changed) return [path];
  finish();
  if (path.closed && out.length > 1) {
    const tail = last(out).knots,
      head = out[0].knots;
    if (dist(last(tail).p, head[0].p) < 1e-6) {
      last(tail).o = head[0].o;
      tail.push(...head.slice(1));
      out.shift();
    }
  }
  return out;
}
export function smoothPath(path: Path, stroke: Point[], r: number, power: number, project: Projector) {
  const a = path.knots,
    n = a.length;
  if (n < 3 || !stroke.length) return path;
  const strengths = a.map((k, j) => {
    if (!path.closed && (j === 0 || j === n - 1)) return 0;
    const p = project(k.p);
    let d = dist(p, stroke[0]);
    for (let i = 1; i < stroke.length; i++) d = Math.min(d, onLine(p, stroke[i - 1], stroke[i]).d);
    return (clamp(1 - d / r, 0, 1) * power) / 100;
  });
  if (!strengths.some((t) => t > 0)) return path;
  const result = copy(path);
  for (let pass = 0; pass < 2; pass++) {
    const previous = result.knots.map((k) => k.p);
    strengths.forEach((v, i) => {
      if (v) {
        const midpoint = lerp(previous[(i + n - 1) % n], previous[(i + 1) % n], 0.5);
        result.knots[i].p = lerp(previous[i], midpoint, 0.56 * v);
      }
    });
  }
  strengths.forEach((v, i) => {
    if (!v) return;
    setSmooth(result, i);
    const k = result.knots[i];
    for (const s of ['i', 'o'] as const)
      if (k[s]) k[s] = a[i][s] ? lerp(a[i][s]!, k[s]!, v) : scale(k[s]!, Math.min(1, v * 2));
  });
  return result;
}
