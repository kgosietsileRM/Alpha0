import { ShapeUtils, Vector2 } from 'three';
import type { Point } from '@/model/types';
import { clamp, mod } from '@/model/math';
import type { Geometry, Polyline } from './types';
import { geometry } from './geometry';

/** Pure UV math shared by the Generate UVs / Texture Fill nodes and the
 * geometry renderer. An affine maps world XY to UV:
 * u = a*x + b*y + c, v = d*x + e*y + f. Planar/bounds UVs are affine, so a
 * least-squares fit over a path's stored UVs reproduces them exactly while
 * still honouring UVs that were generated before a transform. */
export type UVAffine = readonly [number, number, number, number, number, number];

export const boundsOf = (points: readonly Point[]): [number, number, number, number] => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return points.length ? [x0, y0, x1, y1] : [0, 0, 0, 0];
};

export const applyUV = (m: UVAffine, x: number, y: number): Point => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];

/** Bounds-normalized mapping for one point list (0–1 across its bounds). */
export function boundsAffine(points: readonly Point[]): UVAffine {
  const [x0, y0, x1, y1] = boundsOf(points);
  const w = x1 - x0,
    h = y1 - y0;
  return [w > 0 ? 1 / w : 0, 0, w > 0 ? -x0 / w : 0.5, 0, h > 0 ? 1 / h : 0, h > 0 ? -y0 / h : 0.5];
}

/** Least-squares affine fit world→UV from stored per-point UVs. Returns
 * undefined for degenerate input (fewer than 3 points, collinear points or
 * misaligned UVs) so callers can fall back to the bounds mapping. */
export function uvAffine(points: readonly Point[], uv?: readonly Point[]): UVAffine | undefined {
  if (!uv || uv.length !== points.length || points.length < 3) return undefined;
  // Normal equations for [x y 1] coefficients, shared by u and v.
  let sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0,
    syy = 0,
    su = 0,
    sv = 0,
    sxu = 0,
    syu = 0,
    sxv = 0,
    syv = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [x, y] = points[i]!,
      [u, v] = uv[i]!;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
    syy += y * y;
    su += u;
    sv += v;
    sxu += x * u;
    syu += y * u;
    sxv += x * v;
    syv += y * v;
  }
  const solve = (rhsX: number, rhsY: number, rhs1: number): [number, number, number] | undefined => {
    // Cramer's rule on the 3x3 normal matrix [[sxx,sxy,sx],[sxy,syy,sy],[sx,sy,n]].
    const det =
      sxx * (syy * n - sy * sy) - sxy * (sxy * n - sy * sx) + sx * (sxy * sy - syy * sx);
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return undefined;
    const a = (rhsX * (syy * n - sy * sy) - sxy * (rhsY * n - sy * rhs1) + sx * (rhsY * sy - syy * rhs1)) / det;
    const b = (sxx * (rhsY * n - sy * rhs1) - rhsX * (sxy * n - sy * sx) + sx * (sxy * rhs1 - rhsY * sx)) / det;
    const c = (sxx * (syy * rhs1 - rhsY * sy) - sxy * (sxy * rhs1 - rhsY * sx) + rhsX * (sxy * sy - syy * sx)) / det;
    return Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c) ? [a, b, c] : undefined;
  };
  const rowU = solve(sxu, syu, su),
    rowV = solve(sxv, syv, sv);
  return rowU && rowV ? [...rowU, ...rowV] : undefined;
}

export const wrapUVValue = (v: number, wrap: 'Repeat' | 'Mirror' | 'Clamp'): number =>
  wrap === 'Clamp' ? clamp(v, 0, 1) : wrap === 'Mirror' ? 1 - Math.abs(mod(v, 2) - 1) : mod(v, 1);

export interface UVTransform {
  scale: number;
  rotation: number;
  offsetU: number;
  offsetV: number;
  flipV: boolean;
}

/** Node mapping in UV space: optional V flip, then scale/rotate about the
 * (0.5, 0.5) centre, then offset. Wrapping is applied by the caller. */
export function mapUV(u: number, v: number, t: UVTransform): Point {
  if (t.flipV) v = 1 - v;
  const s = Number.isFinite(t.scale) ? t.scale : 1;
  const a = (t.rotation * Math.PI) / 180,
    co = Math.cos(a),
    si = Math.sin(a),
    du = (u - 0.5) * s,
    dv = (v - 0.5) * s;
  return [0.5 + du * co - dv * si + t.offsetU, 0.5 + du * si + dv * co + t.offsetV];
}

export type UVProjection = 'Per Shape' | 'Whole Geometry' | 'World Planar';

/** Generate stored per-point UVs. Per Shape / Whole Geometry normalize into
 * 0–1 (per path / over all paths); World Planar uses geometry units with
 * 100 units per tile. Scale multiplies the result (repeat count); Flip V
 * mirrors V within the generated range (negates it for World Planar). The
 * UVs are stored on the paths, so later transforms carry the texture with
 * the artwork instead of re-deriving it from moved bounds. */
export function generateUVs(src: Geometry, projection: UVProjection, scale: number, flipV: boolean): Geometry {
  const s = Number.isFinite(scale) ? clamp(scale, -1000, 1000) : 1;
  const all = src.paths.flatMap((p) => p.points);
  const [gx0, gy0, gx1, gy1] = boundsOf(all);
  const at = (x: number, y: number, b: [number, number, number, number]): Point => {
    let u: number, v: number;
    if (projection === 'World Planar') {
      u = x / 100;
      v = flipV ? -y / 100 : y / 100;
    } else {
      const w = b[2] - b[0],
        h = b[3] - b[1];
      u = w > 0 ? (x - b[0]) / w : 0.5;
      v = h > 0 ? (y - b[1]) / h : 0.5;
      if (flipV) v = 1 - v;
    }
    return [u * s + 0, v * s + 0];
  };
  return geometry(
    src.paths.map((line) => ({
      ...line,
      uv: line.points.map(([x, y]) =>
        at(x, y, projection === 'Whole Geometry' ? [gx0, gy0, gx1, gy1] : boundsOf(line.points))
      ),
    }))
  );
}

/** The path's UVs when they align with its points, else undefined. Ops that
 * rewrite points use this to decide whether texture coordinates can follow. */
export const alignedUV = (path: Polyline): Point[] | undefined =>
  path.uv && path.uv.length === path.points.length ? path.uv : undefined;

export const lerpUV = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export const averageUV = (uv: readonly Point[]): Point | undefined =>
  uv.length ? [uv.reduce((s2, p) => s2 + p[0], 0) / uv.length, uv.reduce((s2, p) => s2 + p[1], 0) / uv.length] : undefined;

/** UV at an arc-length distance along a path, interpolating between the
 * surrounding points' UVs. Closed paths wrap; open paths clamp. This is how
 * resampling, slicing and dash-splitting keep texture registered to the
 * material even though every output point is newly computed. */
export function uvAtDistance(
  points: readonly Point[],
  uv: readonly Point[] | undefined,
  closed: boolean,
  distance: number
): Point | undefined {
  if (!uv || uv.length !== points.length || points.length < 2) return undefined;
  const n = points.length,
    spans = closed ? n : n - 1;
  let total = 0;
  const lengths: number[] = [];
  for (let i = 0; i < spans; i++) {
    const a = points[i]!,
      b = points[(i + 1) % n]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    lengths.push(len);
    total += len;
  }
  if (!(total > 0)) return uv[0];
  let d = closed ? mod(distance, total) : clamp(distance, 0, total);
  for (let i = 0; i < spans; i++) {
    const len = lengths[i]!;
    if (d <= len || i === spans - 1) {
      const t = len > 0 ? clamp(d / len, 0, 1) : 0;
      return lerpUV(uv[i]!, uv[(i + 1) % n]!, t);
    }
    d -= len;
  }
  return uv[n - 1];
}

export interface TriangulatedPath {
  points: Point[];
  uv?: Point[];
  triangles: [number, number, number][];
}
/** Triangulate a closed ring (earcut via three's ShapeUtils), dropping
 * consecutive duplicate points. Returned indices address the returned
 * (cleaned) points/uvs. Undefined for open, degenerate or unusable rings —
 * callers fall back to affine/segment sampling. */
export function triangulatePath(
  points: readonly Point[],
  uv?: readonly Point[],
  closed = true
): TriangulatedPath | undefined {
  if (!closed || points.length < 3) return undefined;
  const aligned = !!uv && uv.length === points.length;
  const cleanPoints: Point[] = [],
    cleanUV: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const prev = cleanPoints[cleanPoints.length - 1];
    if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 1e-9) continue;
    cleanPoints.push(p);
    if (aligned) cleanUV.push(uv[i]!);
  }
  if (cleanPoints.length > 1) {
    const first = cleanPoints[0]!,
      last = cleanPoints[cleanPoints.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9) {
      cleanPoints.pop();
      if (aligned) cleanUV.pop();
    }
  }
  if (cleanPoints.length < 3) return undefined;
  let faces: number[][] | undefined;
  try {
    faces = ShapeUtils.triangulateShape(
      cleanPoints.map((p) => new Vector2(p[0], p[1])),
      []
    );
  } catch {
    return undefined;
  }
  const triangles = (faces ?? []).filter(
    (f): f is [number, number, number] =>
      f.length === 3 && f.every((i) => Number.isInteger(i) && i >= 0 && i < cleanPoints.length)
  );
  return triangles.length
    ? { points: cleanPoints, uv: aligned ? cleanUV : undefined, triangles }
    : undefined;
}

export const barycentricWeights = (
  x: number,
  y: number,
  a: Point,
  b: Point,
  c: Point
): [number, number, number] | null => {
  const denom = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-12) return null;
  const wa = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / denom,
    wb = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / denom;
  return [wa, wb, 1 - wa - wb];
};

export interface ConformingUVField {
  bounds: [number, number, number, number];
  /** UV at a world point inside the shape, interpolated barycentrically
   * within the containing triangle (closed) or along the nearest segment
   * (open). Undefined outside the searched neighbourhood. */
  sample: (x: number, y: number) => Point | undefined;
  /** UV extrapolated from the nearest triangle/segment (weights clamped),
   * for textured strokes whose ink extends past the boundary. */
  nearest: (x: number, y: number) => Point | undefined;
}
/** A deformation-conforming UV field over one path: closed shapes are
 * triangulated so interior texture follows bends, twists, melts and tears
 * piecewise-affinely with the material instead of one global affine fit;
 * open paths sample along their segments. Triangles/segments are bucketed
 * into a coarse grid so per-pixel lookup stays local. */
export function conformingUVField(
  points: readonly Point[],
  uv: readonly Point[] | undefined,
  closed: boolean
): ConformingUVField | undefined {
  if (!uv || uv.length !== points.length || points.length < 2) return undefined;
  const tri = closed ? triangulatePath(points, uv, true) : undefined;
  const primPoints = tri ? tri.points : points,
    primUV = tri?.uv ?? uv;
  if (primUV.length !== primPoints.length) return undefined;
  type Prim = { a: number; b: number; c: number };
  const prims: Prim[] = [];
  if (tri) for (const [a, b, c] of tri.triangles) prims.push({ a, b, c });
  else {
    const spans = closed ? primPoints.length : primPoints.length - 1;
    for (let i = 0; i < spans; i++) prims.push({ a: i, b: (i + 1) % primPoints.length, c: i });
  }
  if (!prims.length) return undefined;
  const bounds = boundsOf(primPoints),
    [x0, y0, x1, y1] = bounds,
    bw = x1 - x0,
    bh = y1 - y0,
    GRID = 32,
    cells = new Map<number, number[]>();
  const cellX = (x: number) => (bw > 0 ? clamp(Math.floor(((x - x0) / bw) * GRID), 0, GRID - 1) : 0),
    cellY = (y: number) => (bh > 0 ? clamp(Math.floor(((y - y0) / bh) * GRID), 0, GRID - 1) : 0);
  const primBounds = prims.map((pr) => {
    const pts = pr.c === pr.a ? [primPoints[pr.a]!, primPoints[pr.b]!] : [primPoints[pr.a]!, primPoints[pr.b]!, primPoints[pr.c]!];
    return boundsOf(pts);
  });
  prims.forEach((_, pi) => {
    const [bx0, by0, bx1, by1] = primBounds[pi]!;
    for (let cy = cellY(by0); cy <= cellY(by1); cy++)
      for (let cx = cellX(bx0); cx <= cellX(bx1); cx++) {
        const key = cy * GRID + cx,
          bucket = cells.get(key) ?? [];
        bucket.push(pi);
        cells.set(key, bucket);
      }
  });
  const stamp = new Int32Array(prims.length).fill(-1);
  let query = 0;
  const candidates = (x: number, y: number, radius: number): number[] => {
    query++;
    if (query > 1e9) {
      stamp.fill(-1);
      query = 1;
    }
    const out: number[] = [],
      cx = cellX(x),
      cy = cellY(y);
    for (let gy = Math.max(0, cy - radius); gy <= Math.min(GRID - 1, cy + radius); gy++)
      for (let gx = Math.max(0, cx - radius); gx <= Math.min(GRID - 1, cx + radius); gx++)
        for (const pi of cells.get(gy * GRID + gx) ?? [])
          if (stamp[pi] !== query) {
            stamp[pi] = query;
            out.push(pi);
          }
    return out;
  };
  const mixUV = (weights: readonly number[], idx: readonly number[]): Point => {
    let u = 0,
      v = 0,
      sum = 0;
    idx.forEach((pi, k) => {
      const w = Math.max(0, weights[k] ?? 0),
        p = primUV[pi]!;
      u += p[0] * w;
      v += p[1] * w;
      sum += w;
    });
    if (!(sum > 0)) {
      const avg = averageUV(idx.map((pi) => primUV[pi]!)) ?? [0.5, 0.5];
      return avg;
    }
    return [u / sum, v / sum];
  };
  const sample = (x: number, y: number): Point | undefined => {
    if (!tri) return nearest(x, y);
    for (const pi of candidates(x, y, 0)) {
      const pr = prims[pi]!;
      const w = barycentricWeights(x, y, primPoints[pr.a]!, primPoints[pr.b]!, primPoints[pr.c]!);
      if (w && w.every((v) => v >= -1e-6)) return mixUV(w, [pr.a, pr.b, pr.c]);
    }
    return undefined;
  };
  const nearest = (x: number, y: number): Point | undefined => {
    let best: Point | undefined,
      bestScore = -Infinity;
    for (const pi of candidates(x, y, 2)) {
      const pr = prims[pi]!;
      if (tri) {
        const w = barycentricWeights(x, y, primPoints[pr.a]!, primPoints[pr.b]!, primPoints[pr.c]!);
        if (!w) continue;
        const score = Math.min(...w);
        if (score > bestScore) {
          bestScore = score;
          best = mixUV(w, [pr.a, pr.b, pr.c]);
          if (score >= 0) break;
        }
      } else {
        const a = primPoints[pr.a]!,
          b = primPoints[pr.b]!,
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / len2, 0, 1) : 0,
          qx = a[0] + dx * t,
          qy = a[1] + dy * t,
          dist2 = (x - qx) ** 2 + (y - qy) ** 2;
        if (-dist2 > bestScore) {
          bestScore = -dist2;
          best = lerpUV(primUV[pr.a]!, primUV[pr.b]!, t);
        }
      }
    }
    return best;
  };
  return { bounds, sample, nearest };
}
