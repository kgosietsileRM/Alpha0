import C from 'clipper-lib';
import type { Point } from '@/model/types';
import { flatten, line, simplify } from './curves';
import { ellipse } from './figures';
import type { Path } from './types';

/** Integer clipping keeps coincident edges and holes stable when repeatedly
 * building up a silhouette. No raster mask or union operation is saved. */
const S = 1024;
function fixed([x, y]: Point): C.IntPoint {
  if (!Number.isFinite(x + y) || Math.max(Math.abs(x), Math.abs(y)) > 1e8)
    throw new RangeError('Invalid vector extent');
  return { X: Math.round(x * S), Y: Math.round(y * S) };
}
const encode = (paths: Path[]) => paths.filter((p) => p.closed).map((p) => flatten(p, 0.2).map(fixed));
const decode = (polys: C.Paths) =>
  C.Clipper.CleanPolygons(polys, 0.035 * S)
    .filter((p) => p.length >= 3)
    .map((p) =>
      line(
        p.map(({ X, Y }) => [X / S, Y / S]),
        true
      )
    );
export function outline(pts: Point[], radius: number): Path[] {
  if (!pts.length || radius <= 0) return [];
  const path = simplify(pts, Math.min(0.45, radius / 16)).map(fixed);
  if (path.length < 2 || path.every((q) => q.X === path[0].X && q.Y === path[0].Y)) {
    const dot = ellipse(radius);
    dot.knots.forEach((k) => {
      k.p = [k.p[0] + pts[0][0], k.p[1] + pts[0][1]];
    });
    return [dot];
  }
  const offset = new C.ClipperOffset(2, Math.max(0.02, Math.min(0.24, radius * 0.018)) * S);
  offset.AddPath(path, C.JoinType.jtRound, C.EndType.etOpenRound);
  const solution: C.Paths = [];
  offset.Execute(solution, radius * S);
  return decode(solution);
}
export function combine(a: Path[], b: Path[], subtract = false): Path[] | undefined {
  const clipper = new C.Clipper();
  if (
    !clipper.AddPaths(encode(a), C.PolyType.ptSubject, true) ||
    !clipper.AddPaths(encode(b), C.PolyType.ptClip, true)
  )
    return;
  const overlap: C.Paths = [],
    result: C.Paths = [];
  const fill = C.PolyFillType.pftEvenOdd;
  if (!clipper.Execute(C.ClipType.ctIntersection, overlap, fill, fill) || !overlap.length) return;
  if (!clipper.Execute(subtract ? C.ClipType.ctDifference : C.ClipType.ctUnion, result, fill, fill)) return;
  return decode(result);
}

/** Unite round dabs and their common tangents, not a stack of translucent
 * strokes. Variable-pressure blobs remain ordinary editable closed paths. */
export function pressureOutline(pts: Point[], r: number, widths?: number[]) {
  if (!widths || !widths.some((x) => x < 0.9999)) return outline(pts, r);
  if (!pts.length) return [];
  if (pts.length === 1) return outline(pts, r * widths[0]);
  const c = new C.Clipper();
  const add = (path: Point[]) => {
    const v = path.map(fixed);
    if (!C.Clipper.Orientation(v)) v.reverse();
    c.AddPath(v, C.PolyType.ptSubject, true);
  };
  let a = pts[0],
    rad = r * widths[0];
  const disc = (q: Point, size: number) => {
    const count = Math.max(10, Math.min(48, Math.ceil(Math.sqrt(size) * 5)));
    add(
      Array.from({ length: count }, (_, i) => {
        const theta = (Math.PI * 2 * i) / count;
        return [q[0] + size * Math.cos(theta), q[1] + size * Math.sin(theta)];
      })
    );
  };
  disc(a, rad);
  for (let j = 1; j < pts.length; j++) {
    const b = pts[j],
      next = r * widths[j],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      len = Math.hypot(dx, dy);
    if (j + 1 < pts.length && len < Math.min(1.2, rad * 0.18) && Math.abs(rad - next) < 0.18) continue;
    disc(b, next);
    if (len > Math.abs(rad - next)) {
      const ang = Math.atan2(dy, dx),
        q = Math.acos((rad - next) / len);
      const point = (p: Point, d: number, t: number): Point => [
        p[0] + d * Math.cos(t),
        p[1] + d * Math.sin(t),
      ];
      add([point(a, rad, ang + q), point(a, rad, ang - q), point(b, next, ang - q), point(b, next, ang + q)]);
    }
    a = b;
    rad = next;
  }
  const solution: C.Paths = [];
  c.Execute(C.ClipType.ctUnion, solution, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return decode(solution);
}
