import { flatten } from '@/ink/curves';
import { pathsFor } from '@/ink/figures';
import type { Point, Stroke } from '@/model/types';
import { clamp, mix } from '@/model/math';
import type { SkinMesh } from '@/flat/rig';
import type { Surface } from './types';
import { warpPoint } from './mesh';
import { coverage } from './coverage';

type Field = Pick<SkinMesh, 'rest' | 'vertices' | 'faces'>;
/** A rest-plane triangle index keeps vector cost proportional to path length.
 * Ink outlines can run just outside the last opaque pixel centre. For these
 * boundary samples continue the displacement of the closest visible edge,
 * never reach across an alpha hole into a remote part of the mesh. */
export function warpSampler(s: Surface, field: Field) {
  const [x, y, w, h] = s.box,
    n = s.steps,
    cells = new Map<number, number[]>();
  const bin = (v: number, a: number, size: number) => clamp(Math.floor(((v - a) / size) * n), 0, n - 1);
  const { rest, faces, vertices } = field;
  const mask = coverage(s.box, s.mask);
  for (let i = 0; i < faces.length; i += 3) {
    const p = rest[faces[i]],
      q = rest[faces[i + 1]],
      r = rest[faces[i + 2]];
    const x1 = bin(Math.min(p[0], q[0], r[0]), x, w),
      x2 = bin(Math.max(p[0], q[0], r[0]), x, w);
    const y1 = bin(Math.min(p[1], q[1], r[1]), y, h),
      y2 = bin(Math.max(p[1], q[1], r[1]), y, h);
    for (let j = y1; j <= y2; j++)
      for (let k = x1; k <= x2; k++) {
        const id = j * n + k,
          indices = cells.get(id) ?? [];
        indices.push(faces[i], faces[i + 1], faces[i + 2]);
        cells.set(id, indices);
      }
  }
  return (p: Point): Point => {
    const a = bin(p[0], x, w),
      b = bin(p[1], y, h);
    const hit = warpPoint(p, { rest, vertices, faces: cells.get(b * n + a) ?? [] });
    if (hit !== p || s.kind !== 'Silhouette' || !s.mask) return hit;
    const step = Math.max(w / s.mask.w, h / s.mask.h);
    const sample = mask.near(p, step * 2.5);
    if (!sample) return p;
    let best = (Math.max(w, h) / n) ** 2,
      delta: Point | undefined;
    for (let j = Math.max(0, b - 1); j <= Math.min(n - 1, b + 1); j++)
      for (let k = Math.max(0, a - 1); k <= Math.min(n - 1, a + 1); k++) {
        const slots = cells.get(j * n + k) ?? [];
        for (let i = 0; i < slots.length; i++) {
          const u = slots[i],
            v = slots[i % 3 === 2 ? i - 2 : i + 1],
            start = rest[u],
            end = rest[v];
          const dx = end[0] - start[0],
            dy = end[1] - start[1];
          const t = clamp(((p[0] - start[0]) * dx + (p[1] - start[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
          const near: Point = [start[0] + dx * t, start[1] + dy * t];
          const d = (near[0] - p[0]) ** 2 + (near[1] - p[1]) ** 2;
          if (d >= best || !mask.connected(sample, near)) continue;
          best = d;
          delta = [
            mix(vertices[u][0], vertices[v][0], t) - near[0],
            mix(vertices[u][1], vertices[v][1], t) - near[1],
          ];
        }
      }
    return delta ? [p[0] + delta[0], p[1] + delta[1]] : p;
  };
}
/** Return temporary draw instructions. Dense artwork and procedural effects
 * that can't be moved as points use the premultiplied image path instead. */
export function warpInk(strokes: Stroke[], s: Surface, mesh: Field) {
  if (strokes.some((a) => a.art?.live?.type === 'flare')) return;
  const warp = warpSampler(s, mesh),
    spacing = Math.max(1, Math.min(s.box[2], s.box[3]) / s.steps / 2);
  let budget = 32000;
  const path = (ps: Point[], closed: boolean) => {
    const points: Point[] = [];
    for (let i = 0; i < ps.length && budget > 0; i++) {
      const a = ps[i],
        b = ps[(i + 1) % ps.length];
      const count =
        !closed && i === ps.length - 1
          ? 1
          : clamp(Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / spacing), 1, 128);
      for (let j = 0; j < count && budget > 0; j++, budget--)
        points.push(warp([mix(a[0], b[0], j / count), mix(a[1], b[1], j / count)]));
    }
    return points;
  };
  const output: Stroke[] = [];
  for (const stroke of strokes) {
    const a = stroke.art;
    if (a) {
      const paint = a.paint
        ? {
            ...a.paint,
            a: warp(a.paint.a),
            b: warp(a.paint.b),
            nodes: a.paint.nodes?.map((n) => ({ ...n, p: warp(n.p) })),
          }
        : undefined;
      const paths = pathsFor(a).map((p) => ({
        closed: p.closed,
        knots: path(flatten(p, 0.22), p.closed).map((p) => ({ p })),
      }));
      output.push({ ...stroke, art: { ...a, live: undefined, paths, paint } });
    } else {
      const ps = stroke.pts,
        points: Point[] = [];
      // Preserve the drawing tool's midpoint-quadratic smoothing.
      if (ps.length) points.push(ps[0]);
      for (let i = 1; i < ps.length - 1 && points.length < budget; i++) {
        const a = points.at(-1)!,
          b = ps[i],
          z = ps[i + 1];
        const count = clamp(
          Math.ceil(Math.sqrt(Math.hypot(a[0] - b[0], a[1] - b[1]) + Math.hypot(b[0] - z[0], b[1] - z[1]))),
          2,
          24
        );
        for (let j = 1; j <= count; j++) {
          const t = j / count;
          const coord = (k: number) => mix(mix(a[k], b[k], t), mix(b[k], mix(b[k], z[k], 0.5), t), t);
          points.push([coord(0), coord(1)]);
        }
      }
      if (ps.length > 1) points.push(ps.at(-1)!);
      output.push({ ...stroke, pts: path(points, false) });
    }
    if (budget <= 0) return;
  }
  return output;
}
