import type { Point } from '@/model/types';
import { clamp, mod } from '@/model/math';
import type { Geometry } from './types';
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
