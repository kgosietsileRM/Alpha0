import { clamp, mix, mod, seedRand } from '@/model/math';
import type { Point } from '@/model/types';
import Delaunator from 'delaunator';
import { fractal } from './fields';
import { geometry, mapping, radians } from './geometry';
import { alignedUV, averageUV, lerpUV, uvAtDistance } from './uv';
import type { Geometry, PathPaint, Polyline } from './types';

/**
 * Pure 2D vector effects and array/instance placement. Every function takes
 * and returns the shared Geometry stream, preserves path paint where the
 * point mapping allows it, and stays inside the global point budget.
 */
export const centroid = (points: Point[]): Point => {
  if (!points.length) return [0, 0];
  let x = 0,
    y = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
  }
  return [x / points.length, y / points.length];
};
export const geoBounds = (src: Geometry) => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const path of src.paths)
    for (const p of path.points) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
  return x0 === Infinity
    ? { x: 0, y: 0, width: 0, height: 0 }
    : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};
const rotate = (p: Point, c: Point, a: number): Point => {
  const co = Math.cos(a),
    si = Math.sin(a),
    x = p[0] - c[0],
    y = p[1] - c[1];
  return [c[0] + x * co - y * si, c[1] + x * si + y * co];
};

export function twistGeometry(src: Geometry, degrees: number, cx: number, cy: number, radius: number) {
  const total = radians(degrees);
  if (!total) return src;
  return geometry(
    src.paths.map(
      mapping(([x, y]) => {
        const d = Math.hypot(x - cx, y - cy);
        const fall = radius > 0 ? clamp(1 - d / radius, 0, 1) : 1;
        return rotate([x, y], [cx, cy], total * fall);
      })
    )
  );
}
export function bendGeometry(src: Geometry, degrees: number, cx: number, cy: number) {
  const total = radians(degrees),
    b = geoBounds(src);
  if (!total || b.width <= 0) return src;
  return geometry(
    src.paths.map(
      mapping(([x, y]) => rotate([x, y], [cx, cy], (total * (x - b.x)) / b.width))
    )
  );
}
export function taperGeometry(src: Geometry, from: number, to: number) {
  const b = geoBounds(src),
    midY = b.y + b.height / 2;
  if (b.width <= 0) return src;
  return geometry(
    src.paths.map(
      mapping(([x, y]) => {
        const t = clamp((x - b.x) / b.width, 0, 1),
          s = mix(clamp(from, -10, 10), clamp(to, -10, 10), t);
        return [x, midY + (y - midY) * s];
      })
    )
  );
}
export function waveGeometry(src: Geometry, amplitude: number, wavelength: number, degrees: number, phase: number) {
  const a = radians(degrees),
    dx = Math.cos(a),
    dy = Math.sin(a),
    len = Math.max(1, Math.abs(wavelength));
  return geometry(
    src.paths.map(
      mapping(([x, y]) => {
        const s = amplitude * Math.sin(((x * dx + y * dy) * Math.PI * 2) / len + phase);
        return [x - dy * s, y + dx * s];
      })
    )
  );
}
export function noiseDisplace(src: Geometry, amount: number, scale: number, seed: number) {
  const k = Math.max(0.0001, scale) * 0.01;
  return geometry(
    src.paths.map(
      mapping(([x, y]) => [
        x + fractal(x * k, y * k, seed, seed) * amount,
        y + fractal(x * k + 40, y * k - 40, seed + 7, seed) * amount,
      ])
    )
  );
}
export function jitterGeometry(src: Geometry, amount: number, seed: number) {
  return geometry(
    src.paths.map(
      mapping(([x, y]) => {
        const r = seedRand(Math.round(x * 13.7 + y * 7.3) * 7919 + Math.round(seed) * 104729);
        return [x + (r() * 2 - 1) * amount, y + (r() * 2 - 1) * amount];
      })
    )
  );
}
export function mirrorGeometry(src: Geometry, axis: 'X' | 'Y', offset: number, both: boolean) {
  const mirrored = geometry(
    src.paths.map(
      mapping(axis === 'X' ? ([x, y]) => [2 * offset - x, y] : ([x, y]) => [x, 2 * offset - y])
    )
  );
  return both ? geometry([...src.paths, ...mirrored.paths]) : mirrored;
}
export function scalePaths(src: Geometry, percent: number, dx: number, dy: number) {
  const s = clamp(percent, -1000, 1000) / 100;
  return geometry(
    src.paths.map((path) => {
      const c = centroid(path.points),
        m = mapping(([x, y]) => [c[0] + (x - c[0]) * s + dx, c[1] + (y - c[1]) * s + dy]);
      return m(path);
    })
  );
}
export function smoothGeometry(src: Geometry, iterations: number) {
  const rounds = Math.round(clamp(iterations, 0, 6));
  let paths = src.paths;
  for (let r = 0; r < rounds; r++)
    paths = paths.map((path) => {
      const pts = path.points,
        uv = alignedUV(path),
        out: Point[] = [],
        outUV: Point[] = [];
      const seg = (a: Point, b: Point, ua?: Point, ub?: Point) => {
        out.push([(3 * a[0] + b[0]) / 4, (3 * a[1] + b[1]) / 4], [(a[0] + 3 * b[0]) / 4, (a[1] + 3 * b[1]) / 4]);
        if (ua && ub) outUV.push(lerpUV(ua, ub, 0.25), lerpUV(ua, ub, 0.75));
      };
      const n = path.closed ? pts.length : pts.length - 1;
      if (path.closed && pts.length > 2)
        for (let i = 0; i < n; i++)
          seg(pts[i]!, pts[(i + 1) % pts.length]!, uv?.[i], uv?.[(i + 1) % pts.length]);
      else {
        out.push(pts[0]!);
        if (uv) outUV.push(uv[0]!);
        for (let i = 0; i < n; i++) seg(pts[i]!, pts[i + 1]!, uv?.[i], uv?.[i + 1]);
        out.push(pts.at(-1)!);
        if (uv) outUV.push(uv.at(-1)!);
      }
      // Chaikin points ride their segment at 1/4 and 3/4, so their UVs
      // interpolate the same way and the texture follows the smoothing.
      return {
        ...path,
        points: out.length > 1 ? out : pts,
        uv: out.length > 1 ? (uv ? outUV : undefined) : uv,
      };
    });
  return geometry(paths);
}
function douglas(points: Point[], tolerance: number, keep: boolean[]): void {
  if (points.length < 3) {
    points.forEach((_, i) => (keep[i] = true));
    return;
  }
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [x1, y1] = points[a],
      [x2, y2] = points[b];
    const dx = x2 - x1,
      dy = y2 - y1,
      len = Math.hypot(dx, dy) || 1e-12;
    let worst = -1,
      at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((points[i][0] - x1) * dy - (points[i][1] - y1) * dx) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at > 0 && worst > tolerance) {
      keep[at] = true;
      stack.push([a, at], [at, b]);
    }
  }
}
export function simplifyGeometry(src: Geometry, tolerance: number) {
  const tol = Math.max(0, tolerance);
  if (!tol) return src;
  return geometry(
    src.paths.map((path) => {
      const keep = path.points.map(() => false);
      douglas(path.points, tol, keep);
      const points = path.points.filter((_, i) => keep[i]),
        uv = alignedUV(path),
        keptUV = uv?.filter((_, i) => keep[i]);
      return {
        ...path,
        points: points.length > 1 ? points : path.points,
        uv: points.length > 1 ? keptUV : uv,
      };
    })
  );
}
function measure(path: Polyline) {
  const line = path.closed ? [...path.points, path.points[0]] : path.points;
  const distances = [0];
  for (let i = 1; i < line.length; i++)
    distances.push(distances[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const length = distances.at(-1) ?? 0;
  const at = (d: number): Point => {
    if (!line.length) return [0, 0];
    if (d <= 0) return line[0];
    if (d >= length) return line.at(-1)!;
    let a = 0,
      b = line.length - 1;
    while (b - a > 1) {
      const mid = (a + b) >> 1;
      if (distances[mid] < d) a = mid;
      else b = mid;
    }
    const t = (d - distances[a]) / (distances[b] - distances[a] || 1e-12);
    return [mix(line[a][0], line[b][0], t), mix(line[a][1], line[b][1], t)];
  };
  return { length, at };
}
export function resampleGeometry(src: Geometry, count: number) {
  const n = Math.round(clamp(count, 2, 4096));
  return geometry(
    src.paths.map((path) => {
      const { length, at } = measure(path);
      if (!length) return path;
      const steps = path.closed ? n : n - 1,
        uv = alignedUV(path);
      return {
        ...path,
        points: Array.from({ length: n }, (_, i) => at((i / steps) * length)),
        uv: uv
          ? Array.from({ length: n }, (_, i) => uvAtDistance(path.points, uv, path.closed, (i / steps) * length)!)
          : undefined,
      };
    })
  );
}
export function sliceGeometry(src: Geometry, start: number, end: number) {
  const a = clamp(start, 0, 1),
    b = clamp(end, 0, 1);
  if (b <= a) return geometry([]);
  return geometry(
    src.paths.flatMap((path) => {
      const { length, at } = measure(path);
      if (!length) return [];
      const lo = a * length,
        hi = b * length,
        points = [at(lo)],
        distances = [lo];
      const line = path.closed ? [...path.points, path.points[0]] : path.points;
      let acc = 0;
      for (let i = 1; i < line.length; i++) {
        acc += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
        if (acc > lo + 1e-9 && acc < hi - 1e-9) {
          points.push(line[i]!);
          distances.push(acc);
        }
      }
      points.push(at(hi));
      distances.push(hi);
      const uv = alignedUV(path);
      return [
        {
          ...path,
          closed: path.closed && a === 0 && b === 1,
          points,
          uv: uv ? distances.map((d) => uvAtDistance(path.points, uv, path.closed, d)!) : undefined,
        },
      ];
    })
  );
}
export const reverseGeometry = (src: Geometry) =>
  geometry(
    src.paths.map((p) => {
      const uv = alignedUV(p);
      return { ...p, points: [...p.points].reverse(), uv: uv ? [...uv].reverse() : undefined };
    })
  );

/** Instance placement shared by the array nodes: copies of `src` centred on
 * each placement, optionally rotated to a heading. */
function place(src: Geometry, spots: { at: Point; angle: number }[], scale = 1) {
  const b = geoBounds(src),
    c: Point = [b.x + b.width / 2, b.y + b.height / 2],
    out: Polyline[] = [];
  for (const spot of spots) {
    const m = mapping(([x, y]) => {
      const p = rotate([(x - c[0]) * scale, (y - c[1]) * scale], [0, 0], spot.angle);
      return [p[0] + spot.at[0], p[1] + spot.at[1]];
    });
    for (const path of src.paths) out.push(m(path));
    if (out.length > 128) break;
  }
  return geometry(out);
}
export function arrayPolar(src: Geometry, count: number, spanDegrees: number, radius: number, cx: number, cy: number) {
  const n = Math.round(clamp(count, 1, 512)),
    span = radians(spanDegrees);
  return place(
    src,
    Array.from({ length: n }, (_, i) => {
      const a = n === 1 ? 0 : (span * i) / n;
      return { at: [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius] as Point, angle: a };
    })
  );
}
export function arrayGrid(src: Geometry, cols: number, rows: number, stepX: number, stepY: number) {
  const c = Math.round(clamp(cols, 1, 64)),
    r = Math.round(clamp(rows, 1, 64)),
    spots: { at: Point; angle: number }[] = [];
  for (let y = 0; y < r; y++)
    for (let x = 0; x < c; x++) spots.push({ at: [x * stepX, y * stepY], angle: 0 });
  const b = geoBounds(src),
    spots2 = spots.map((s) => ({
      ...s,
      at: [s.at[0] - ((c - 1) * stepX) / 2 + b.x + b.width / 2, s.at[1] - ((r - 1) * stepY) / 2 + b.y + b.height / 2] as Point,
    }));
  return place(src, spots2);
}
function pointAt(path: Polyline, t: number): { at: Point; angle: number } {
  const { length, at } = measure(path);
  const d = clamp(t, 0, 1) * length,
    e = 0.01;
  const p = at(d),
    q = at(Math.min(length, d + e));
  return { at: p, angle: Math.atan2(q[1] - p[1], q[0] - p[0]) };
}
export function arrayOnPath(src: Geometry, along: Geometry, count: number, align: boolean) {
  const path = along.paths[0];
  if (!path) return geometry([]);
  const n = Math.round(clamp(count, 1, 512));
  return place(
    src,
    Array.from({ length: n }, (_, i) => {
      const s = pointAt(path, n === 1 ? 0 : i / (n - 1));
      return { at: s.at, angle: align ? s.angle : 0 };
    })
  );
}
export function instancesOnPoints(src: Geometry, points: Geometry, every: number, align: boolean) {
  const step = Math.max(1, Math.round(every));
  const all = points.paths.flatMap((p) => p.points);
  const spots: { at: Point; angle: number }[] = [];
  spacedPoints(points).forEach((s, i) => {
    if (i % step === 0) spots.push({ at: s.at, angle: align ? s.angle : 0 });
  });
  void all;
  return place(src, spots.slice(0, 512));
}
/** Every vertex with the heading of its outgoing segment. */
export function spacedPoints(src: Geometry): { at: Point; angle: number }[] {
  const spots: { at: Point; angle: number }[] = [];
  for (const path of src.paths) {
    const pts = path.points;
    for (let i = 0; i < pts.length; i++) {
      const next = pts[(i + 1) % pts.length];
      spots.push({
        at: pts[i],
        angle: path.closed || i + 1 < pts.length ? Math.atan2(next[1] - pts[i][1], next[0] - pts[i][0]) : 0,
      });
    }
  }
  return spots;
}
export function instancesOnFaces(src: Geometry, faces: Geometry, every: number, align: boolean) {
  const step = Math.max(1, Math.round(every));
  const spots: { at: Point; angle: number }[] = [];
  let k = 0;
  for (const path of faces.paths) {
    const pts = path.points,
      n = path.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length];
      if (k++ % step === 0)
        spots.push({
          at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          angle: align ? Math.atan2(b[1] - a[1], b[0] - a[0]) : 0,
        });
    }
  }
  return place(src, spots.slice(0, 512));
}
/** Fan-triangulate closed contours into a triangle-soup vector mesh; open
 * paths pass through as edges. */
export function triangulate(src: Geometry) {
  const soup: Polyline[] = [];
  for (const path of src.paths) {
    if (!path.closed || path.points.length < 3) {
      soup.push(path);
      continue;
    }
    const c = centroid(path.points),
      uv = alignedUV(path),
      cUV = uv ? averageUV(uv) : undefined;
    for (let i = 0; i < path.points.length; i++)
      soup.push({
        closed: true,
        points: [c, path.points[i]!, path.points[(i + 1) % path.points.length]!],
        ...(uv && cUV ? { uv: [cUV, uv[i]!, uv[(i + 1) % path.points.length]!] as Point[] } : {}),
        ...(path.paint ? { paint: path.paint } : {}),
      });
  }
  return geometry(soup);
}

/** Rotate every point around a pivot by whole degrees. */
export function rotatePaths(src: Geometry, degrees: number, cx: number, cy: number) {
  const a = radians(degrees);
  return geometry(src.paths.map((p) => ({ ...p, points: p.points.map((q) => rotate(q, [cx, cy], a)) })));
}
/** Skew: X shears x by tan(angle)·y, Y shears y by tan(angle)·x. */
export function shearPaths(src: Geometry, degrees: number, axis: 'X' | 'Y') {
  const k = Math.tan(radians(degrees));
  return geometry(
    src.paths.map((p) => ({
      ...p,
      points: p.points.map(([x, y]): Point => (axis === 'X' ? [x + k * y, y] : [x, y + k * x])),
    }))
  );
}
/** Mirror-scale across a vertical/horizontal line through `offset` (replace only). */
export function flipPaths(src: Geometry, axis: 'X' | 'Y', offset: number) {
  return geometry(
    src.paths.map((p) => ({
      ...p,
      points: p.points.map(([x, y]): Point => (axis === 'X' ? [2 * offset - x, y] : [x, 2 * offset - y])),
    }))
  );
}
/** Inflate/deflate by moving each vertex along its averaged edge normal.
 * Positive grows open paths to their left and clockwise loops outward. */
export function offsetPaths(src: Geometry, amount: number) {
  return geometry(
    src.paths.map((path) => {
      const pts = path.points,
        n = pts.length;
      if (n < 2) return path;
      const out = pts.map((p, i) => {
        const prev = pts[(i - 1 + n) % n],
          next = pts[path.closed ? (i + 1) % n : Math.min(n - 1, i + 1)],
          back = path.closed ? prev : pts[Math.max(0, i - 1)];
        const nrm = (a: Point, b: Point): Point => {
          const dx = b[0] - a[0],
            dy = b[1] - a[1],
            l = Math.hypot(dx, dy) || 1;
          return [-dy / l, dx / l];
        };
        const n1 = nrm(back, p),
          n2 = nrm(p, next);
        let mx = n1[0] + n2[0],
          my = n1[1] + n2[1];
        const l = Math.hypot(mx, my);
        if (l < 1e-6) {
          mx = n1[0];
          my = n1[1];
        } else {
          mx /= l;
          my /= l;
        }
        return [p[0] + mx * amount, p[1] + my * amount] as Point;
      });
      return { ...path, points: out };
    })
  );
}
/** Replace sharp corners with quadratic arcs of the given radius. */
export function roundCorners(src: Geometry, radius: number, segments: number) {
  const r = Math.max(0, radius),
    segs = Math.max(1, Math.round(segments));
  if (!r) return src;
  return geometry(
    src.paths.map((path) => {
      const pts = path.points,
        uv = alignedUV(path),
        n = pts.length;
      if (n < 3) return path;
      const idx = path.closed ? pts.map((_, i) => i) : pts.map((_, i) => i).filter((i) => i > 0 && i < n - 1);
      const replaced = new Map<number, Point[]>(),
        replacedUV = new Map<number, Point[]>();
      for (const i of idx) {
        const prev = pts[(i - 1 + n) % n],
          p = pts[i],
          next = pts[(i + 1) % n];
        const d1 = Math.hypot(p[0] - prev[0], p[1] - prev[1]),
          d2 = Math.hypot(next[0] - p[0], next[1] - p[1]),
          cut = Math.min(r, d1 / 2, d2 / 2);
        if (cut <= 0) continue;
        const a: Point = [p[0] + ((prev[0] - p[0]) / d1) * cut, p[1] + ((prev[1] - p[1]) / d1) * cut],
          b: Point = [p[0] + ((next[0] - p[0]) / d2) * cut, p[1] + ((next[1] - p[1]) / d2) * cut];
        const arc: Point[] = [],
          arcUV: Point[] = [];
        // Arc endpoints sit on the incoming/outgoing edges; their UVs
        // interpolate toward the corner UV, and the arc blends through it.
        const ua = uv ? lerpUV(uv[(i - 1 + n) % n]!, uv[i]!, 1 - cut / d1) : undefined,
          ub = uv ? lerpUV(uv[i]!, uv[(i + 1) % n]!, cut / d2) : undefined;
        for (let s = 0; s <= segs; s++) {
          const t = s / segs,
            mt = 1 - t;
          arc.push([
            mt * mt * a[0] + 2 * mt * t * p[0] + t * t * b[0],
            mt * mt * a[1] + 2 * mt * t * p[1] + t * t * b[1],
          ]);
          if (ua && ub) arcUV.push(t < 0.5 ? lerpUV(ua, uv![i]!, t * 2) : lerpUV(uv![i]!, ub, (t - 0.5) * 2));
        }
        replaced.set(i, arc);
        if (arcUV.length) replacedUV.set(i, arcUV);
      }
      if (!replaced.size) return path;
      const out: Point[] = [],
        outUV: Point[] = [];
      for (let i = 0; i < n; i++) {
        const arc = replaced.get(i);
        if (arc) {
          out.push(...arc);
          if (uv) outUV.push(...(replacedUV.get(i) ?? arc.map(() => uv[i]!)));
        } else {
          out.push(pts[i]!);
          if (uv) outUV.push(uv[i]!);
        }
      }
      return { ...path, points: out, uv: uv ? outUV : undefined };
    })
  );
}
/** Cut paths into dash subpaths following a dash/gap pattern along arc length. */
export function dashSplit(src: Geometry, dash: number, gap: number, offset: number) {
  const d = Math.max(0.01, dash),
    g = Math.max(0, gap),
    period = d + g;
  const out: Polyline[] = [];
  for (const path of src.paths) {
    const pts = path.points,
      uv = alignedUV(path);
    if (pts.length < 2) continue;
    const segs: [Point, Point, Point | undefined, Point | undefined][] = [];
    for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i]!, pts[i + 1]!, uv?.[i], uv?.[i + 1]]);
    if (path.closed && pts.length > 2) segs.push([pts[pts.length - 1]!, pts[0]!, uv?.[pts.length - 1], uv?.[0]]);
    let travelled = mod(offset, period),
      current: Point[] = [],
      currentUV: Point[] = [];
    const flush = () => {
      if (current.length > 1)
        out.push({
          closed: false,
          points: current,
          ...(uv ? { uv: currentUV } : {}),
          ...(path.paint ? { paint: path.paint } : {}),
        });
      current = [];
      currentUV = [];
    };
    for (const [a, b, ua, ub] of segs) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!len) continue;
      let done = 0;
      while (done < len) {
        const inDash = travelled < d,
          room = inDash ? d - travelled : period - travelled,
          step = Math.min(room, len - done);
        const p0: Point = [a[0] + ((b[0] - a[0]) * done) / len, a[1] + ((b[1] - a[1]) * done) / len],
          p1: Point = [a[0] + ((b[0] - a[0]) * (done + step)) / len, a[1] + ((b[1] - a[1]) * (done + step)) / len];
        if (inDash) {
          if (!current.length) {
            current.push(p0);
            if (ua && ub) currentUV.push(lerpUV(ua, ub, done / len));
          }
          current.push(p1);
          if (ua && ub) currentUV.push(lerpUV(ua, ub, (done + step) / len));
        } else if (current.length) flush();
        travelled = mod(travelled + step, period);
        done += step;
        if (travelled === 0 && current.length && !inDash) flush();
      }
    }
    flush();
  }
  return geometry(out);
}
const pointInPolygon = (pt: Point, poly: Point[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i],
      [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
/** Parallel hatch lines clipped inside the closed paths (even-odd per path). */
export function hatchFill(src: Geometry, spacing: number, degrees: number) {
  const closed = src.paths.filter((p) => p.closed && p.points.length > 2);
  if (!closed.length) return geometry([]);
  const a = radians(-degrees),
    rot = (p: Point): Point => rotate(p, [0, 0], a),
    back = (p: Point): Point => rotate(p, [0, 0], -a);
  const rotated = closed.map((p) => ({ ...p, points: p.points.map(rot) }));
  let yMin = Infinity,
    yMax = -Infinity;
  for (const p of rotated) for (const q of p.points) {
    yMin = Math.min(yMin, q[1]);
    yMax = Math.max(yMax, q[1]);
  }
  const step = Math.max(0.5, spacing),
    lines = Math.min(1024, Math.floor((yMax - yMin) / step) + 1);
  const out: Polyline[] = [];
  for (let li = 0; li < lines; li++) {
    const y = yMin + li * step + step / 2;
    if (y > yMax) break;
    for (const path of rotated) {
      const pts = path.points,
        xs: number[] = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [x1, y1] = pts[i],
          [x2, y2] = pts[j];
        if (y1 > y !== y2 > y && y2 !== y1) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2)
        out.push({
          closed: false,
          points: [back([xs[i], y]), back([xs[i + 1], y])],
          ...(path.paint ? { paint: path.paint } : {}),
        });
    }
  }
  return geometry(out);
}
/** Scatter plus marks inside the closed paths (seeded rejection sampling). */
export function scatterInside(src: Geometry, count: number, seed: number, size: number) {
  const closed = src.paths.filter((p) => p.closed && p.points.length > 2);
  if (!closed.length || count <= 0) return geometry([]);
  const b = geoBounds({ type: 'geometry', paths: closed });
  const rng = seedRand(Math.round(seed));
  const half = Math.max(0.5, size) / 2,
    out: Polyline[] = [];
  let placed = 0,
    tries = 0;
  const wanted = Math.min(4096, Math.round(count));
  while (placed < wanted && tries < wanted * 40 + 100) {
    tries++;
    const pt: Point = [b.x + rng() * b.width, b.y + rng() * b.height];
    if (!closed.some((p) => pointInPolygon(pt, p.points))) continue;
    placed++;
    out.push(
      { closed: false, points: [[pt[0] - half, pt[1]], [pt[0] + half, pt[1]]] },
      { closed: false, points: [[pt[0], pt[1] - half], [pt[0], pt[1] + half]] }
    );
  }
  return geometry(out);
}
/** Signed area (shoelace), perimeter and area-weighted centroid over all paths. */
export function geometryMeasure(src: Geometry) {
  let area = 0,
    perimeter = 0,
    cx = 0,
    cy = 0,
    vx = 0,
    vy = 0,
    vn = 0;
  for (const path of src.paths) {
    const pts = path.points,
      n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i],
        q = pts[(i + 1) % n];
      vx += p[0];
      vy += p[1];
      vn++;
      if (path.closed || i < n - 1) perimeter += Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (path.closed && n > 2) {
        const cross = p[0] * q[1] - q[0] * p[1];
        area += cross;
        cx += (p[0] + q[0]) * cross;
        cy += (p[1] + q[1]) * cross;
      }
    }
  }
  area /= 2;
  const centroidPt: Point =
    Math.abs(area) > 1e-9 ? [cx / (6 * area), cy / (6 * area)] : vn ? [vx / vn, vy / vn] : [0, 0];
  return { area: Math.abs(area), perimeter, centroid: centroidPt };
}
const circlePoints = (cx: number, cy: number, r: number, steps: number): Point[] =>
  Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as Point;
  });
/** Spiral array: each copy steps outward while rotating by a fixed angle. */
export function arraySpiral(src: Geometry, count: number, growth: number, angleStepDegrees: number, cx: number, cy: number) {
  const n = Math.max(0, Math.round(count)),
    step = radians(angleStepDegrees);
  const spots = Array.from({ length: n }, (_, i) => {
    const a = i * step,
      r = i * growth;
    return { at: [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as Point, angle: a };
  });
  return place(src, spots);
}
/** Scatter copies randomly inside a width × height box (seeded). */
export function arrayScatter(src: Geometry, count: number, width: number, height: number, seed: number, randomRotation: boolean) {
  const rng = seedRand(Math.round(seed)),
    n = Math.max(0, Math.round(count));
  const spots = Array.from({ length: n }, () => ({
    at: [(rng() - 0.5) * width, (rng() - 0.5) * height] as Point,
    angle: randomRotation ? rng() * Math.PI * 2 : 0,
  }));
  return place(src, spots);
}
/** Open arc path from centre/radius angles. */
export function arcGeometry(cx: number, cy: number, radius: number, startDegrees: number, sweepDegrees: number) {
  const steps = Math.max(2, Math.min(256, Math.round(Math.abs(sweepDegrees) / 3))),
    start = radians(startDegrees);
  const pts = Array.from({ length: steps + 1 }, (_, i) => {
    const a = start + radians((sweepDegrees * i) / steps);
    return [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius] as Point;
  });
  return geometry([{ closed: false, points: pts }]);
}
/** Donut outline: outer and inner circles as closed paths. */
export function ringGeometry(cx: number, cy: number, inner: number, outer: number) {
  return geometry([
    { closed: true, points: circlePoints(cx, cy, Math.max(0.1, outer), 64) },
    { closed: true, points: circlePoints(cx, cy, Math.max(0.1, inner), 64) },
  ]);
}
/** Organic closed blob: seeded radius wobble smoothed over neighbouring vertices. */
export function blobGeometry(cx: number, cy: number, radius: number, irregularity: number, seed: number, points: number) {
  const n = Math.max(5, Math.min(256, Math.round(points))),
    rng = seedRand(Math.round(seed)),
    amt = clamp(irregularity, 0, 1);
  let radii = Array.from({ length: n }, () => radius * (1 + amt * (rng() * 2 - 1)));
  for (let pass = 0; pass < 2; pass++)
    radii = radii.map((r, i) => (radii[(i - 1 + n) % n] + r * 2 + radii[(i + 1) % n]) / 4);
  const pts = radii.map((r, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * Math.max(0.1, r), cy + Math.sin(a) * Math.max(0.1, r)] as Point;
  });
  return geometry([{ closed: true, points: pts }]);
}
/** Rectangular line grid. */
export function gridGeometry(x: number, y: number, width: number, height: number, cols: number, rows: number) {
  const c = Math.max(1, Math.min(256, Math.round(cols))),
    r = Math.max(1, Math.min(256, Math.round(rows))),
    out: Polyline[] = [];
  for (let i = 0; i <= c; i++) {
    const px = x + (width * i) / c;
    out.push({ closed: false, points: [[px, y], [px, y + height]] });
  }
  for (let i = 0; i <= r; i++) {
    const py = y + (height * i) / r;
    out.push({ closed: false, points: [[x, py], [x + width, py]] });
  }
  return geometry(out);
}

const ringPoints = (path: Polyline): Point[] => {
  const pts = path.points;
  if (path.closed && pts.length > 1) {
    const first = pts[0],
      last = pts[pts.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) return pts.slice(0, -1);
  }
  return pts;
};
const polylineLength = (points: Point[], closed: boolean) => {
  let total = 0;
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
};
const polygonArea = (points: Point[]) => {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
};
/** Cut every corner flat by a distance along both edges. */
export function chamferGeometry(src: Geometry, distance: number) {
  const d = Math.max(0, distance);
  if (!d) return src;
  return geometry(
    src.paths.map((path) => {
      const pts = path.closed ? ringPoints(path) : path.points,
        n = pts.length;
      if (n < 3) return path;
      const idx = path.closed ? pts.map((_, i) => i) : pts.map((_, i) => i).filter((i) => i > 0 && i < n - 1);
      const uv = alignedUV(path),
        replaced = new Map<number, Point[]>(),
        replacedUV = new Map<number, Point[]>();
      for (const i of idx) {
        const prev = pts[(i - 1 + n) % n],
          p = pts[i],
          next = pts[(i + 1) % n];
        const d1 = Math.hypot(p[0] - prev[0], p[1] - prev[1]),
          d2 = Math.hypot(next[0] - p[0], next[1] - p[1]);
        if (!d1 || !d2) continue;
        const cut = Math.min(d, d1 / 2, d2 / 2);
        replaced.set(i, [
          [p[0] + ((prev[0] - p[0]) / d1) * cut, p[1] + ((prev[1] - p[1]) / d1) * cut],
          [p[0] + ((next[0] - p[0]) / d2) * cut, p[1] + ((next[1] - p[1]) / d2) * cut],
        ]);
        if (uv)
          replacedUV.set(i, [
            lerpUV(uv[(i - 1 + n) % n]!, uv[i]!, 1 - cut / d1),
            lerpUV(uv[i]!, uv[(i + 1) % n]!, cut / d2),
          ]);
      }
      if (!replaced.size) return path;
      const out: Point[] = [],
        outUV: Point[] = [];
      for (let i = 0; i < n; i++) {
        const pair = replaced.get(i);
        if (pair) {
          out.push(...pair);
          if (uv) outUV.push(...(replacedUV.get(i) ?? pair.map(() => uv[i]!)));
        } else {
          out.push(pts[i]!);
          if (uv) outUV.push(uv[i]!);
        }
      }
      return { ...path, points: out, uv: uv ? outUV : undefined };
    })
  );
}
/** Move each path away from (or, with a negative amount, toward) the stream centre. */
export function explodeGeometry(src: Geometry, amount: number) {
  if (!amount || !src.paths.length) return src;
  const centre = centroid(src.paths.flatMap((p) => p.points));
  return geometry(
    src.paths.map((path) => {
      const c = centroid(path.points),
        dx = c[0] - centre[0],
        dy = c[1] - centre[1],
        len = Math.hypot(dx, dy);
      if (len < 1e-6) return path;
      const ox = (dx / len) * amount,
        oy = (dy / len) * amount;
      return {
        ...path,
        points: path.points.map(([x, y]): Point => [x + ox, y + oy]),
      };
    })
  );
}
/** Order paths by centre position, area magnitude or arc length. */
export function sortGeometry(src: Geometry, key: 'cx' | 'cy' | 'area' | 'length', descending: boolean) {
  const metric = (path: Polyline) => {
    if (key === 'area') return Math.abs(polygonArea(ringPoints(path)));
    if (key === 'length') return polylineLength(path.points, path.closed);
    const c = centroid(path.points);
    return key === 'cx' ? c[0] : c[1];
  };
  return geometry(src.paths.slice().sort((a, b) => (metric(a) - metric(b)) * (descending ? -1 : 1)));
}
/** Snap nearby points onto shared representatives so loose ends meet. */
export function weldGeometry(src: Geometry, tolerance: number) {
  if (tolerance <= 0) return src;
  const seen = new Map<string, Point>();
  const snap = (p: Point): Point => {
    const key = `${Math.round(p[0] / tolerance)},${Math.round(p[1] / tolerance)}`;
    const hit = seen.get(key);
    if (hit) return hit;
    seen.set(key, p);
    return p;
  };
  return geometry(src.paths.map((path) => ({ ...path, points: path.points.map(snap) })));
}
/** Break paths wherever the direction turns by more than the angle. */
export function splitCornersGeometry(src: Geometry, minTurnDegrees: number) {
  const limit = radians(clamp(minTurnDegrees, 1, 179));
  const turnAt = (prev: Point, v: Point, next: Point) => {
    const a1 = Math.atan2(v[1] - prev[1], v[0] - prev[0]),
      a2 = Math.atan2(next[1] - v[1], next[0] - v[0]);
    let turn = Math.abs(a2 - a1) % (Math.PI * 2);
    if (turn > Math.PI) turn = Math.PI * 2 - turn;
    return turn;
  };
  const out: Polyline[] = [];
  for (const path of src.paths) {
    const ring = path.closed ? ringPoints(path) : path.points,
      // ringPoints strips a duplicated closing point; slice UVs to match.
      ringUV = alignedUV(path)?.slice(0, ring.length),
      n = ring.length;
    if (n < 3) {
      out.push(path);
      continue;
    }
    const cuts: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!path.closed && (i === 0 || i === n - 1)) continue;
      if (turnAt(ring[(i - 1 + n) % n], ring[i], ring[(i + 1) % n]) > limit) cuts.push(i);
    }
    if (!cuts.length) {
      out.push(path);
      continue;
    }
    if (!path.closed) {
      let start = 0;
      for (const i of cuts) {
        out.push({
          ...path,
          points: ring.slice(start, i + 1),
          ...(ringUV ? { uv: ringUV.slice(start, i + 1) } : {}),
          closed: false,
        });
        start = i;
      }
      out.push({ ...path, points: ring.slice(start), ...(ringUV ? { uv: ringUV.slice(start) } : {}), closed: false });
    } else {
      const cutSet = new Set(cuts);
      let cur: Point[] = [ring[cuts[0]!]!],
        curUV: Point[] = ringUV ? [ringUV[cuts[0]!]!] : [];
      for (let k = 1; k <= n; k++) {
        const i = (cuts[0]! + k) % n;
        cur.push(ring[i]!);
        if (ringUV) curUV.push(ringUV[i]!);
        if (k < n && cutSet.has(i)) {
          out.push({ ...path, points: cur, ...(ringUV ? { uv: curUV } : {}), closed: false });
          cur = [ring[i]!];
          curUV = ringUV ? [ringUV[i]!] : [];
        }
      }
      if (cur.length > 1) out.push({ ...path, points: cur, ...(ringUV ? { uv: curUV } : {}), closed: false });
    }
  }
  return geometry(out);
}
/** Connect every point of the stream, in order, into a single open path. */
export function pointsToPath(src: Geometry) {
  const points: Point[] = [],
    uvs: Point[] = [];
  let allUV = true;
  for (const path of src.paths) {
    const uv = alignedUV(path);
    if (!uv) allUV = false;
    path.points.forEach((p, i) => {
      const last = points[points.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) {
        points.push(p);
        if (uv) uvs.push(uv[i]!);
      }
    });
  }
  return points.length > 1
    ? geometry([{ points, closed: false, ...(allUV && uvs.length === points.length ? { uv: uvs } : {}) }])
    : src;
}

const meanRadius = (path: Polyline) => {
  const c = centroid(path.points);
  return path.points.reduce((s, q) => s + Math.hypot(q[0] - c[0], q[1] - c[1]), 0) / Math.max(1, path.points.length);
};
const growPath = (path: Polyline, grow: number, dx: number, dy: number): Polyline => {
  const c = centroid(path.points),
    r = meanRadius(path),
    k = r > 0 ? (r + grow) / r : 1;
  return {
    ...path,
    points: path.points.map(([x, y]): Point => [c[0] + (x - c[0]) * k + dx, c[1] + (y - c[1]) * k + dy]),
  };
};
/** Blur the vector stream: repeated Laplacian smoothing toward neighbours. */
export function softenGeometry(src: Geometry, passes: number, tension = 0.5, corners = 0) {
  const rounds = Math.round(clamp(passes, 0, 40)),
    t = clamp(tension, 0, 1),
    keepCorners = clamp(corners, 0, 1);
  let out = src;
  for (let p = 0; p < rounds; p++) {
    out = geometry(
      out.paths.map((path) => {
        const pts = path.points,
          m = pts.length;
        if (m < 3) return path;
        return {
          ...path,
          points: pts.map((pt, i): Point => {
            if (!path.closed && (i === 0 || i === m - 1)) return pt;
            const a = pts[(i - 1 + m) % m],
              b = pts[(i + 1) % m];
            // Corner preservation: the sharper the turn at this point,
            // the less this pass pulls it, so authored corners survive
            // rounds of smoothing that would otherwise melt them.
            let pull = t;
            if (keepCorners > 0) {
              const v1x = pt[0] - a[0],
                v1y = pt[1] - a[1],
                v2x = b[0] - pt[0],
                v2y = b[1] - pt[1],
                l1 = Math.hypot(v1x, v1y),
                l2 = Math.hypot(v2x, v2y);
              if (l1 > 1e-9 && l2 > 1e-9) {
                const cos = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1),
                  turn = Math.acos(cos) * (180 / Math.PI),
                  sharp = clamp((turn - 20) / 70, 0, 1);
                pull = t * (1 - keepCorners * sharp * sharp * (3 - 2 * sharp));
              }
            }
            return [pt[0] * (1 - pull) + (a[0] + b[0]) * 0.5 * pull, pt[1] * (1 - pull) + (a[1] + b[1]) * 0.5 * pull];
          }),
        };
      })
    );
  }
  return out;
}
/**
 * Paint for a shadow copy of `path`: recoloured to `color` at `alpha` of
 * the path's own opacity, preserving its fill/stroke structure (a
 * stroke-only path casts a stroke shadow) and stroke styling. Texture
 * and pigment fills become flat colour. Alpha rides on `opacity` alone —
 * the channel opacities keep the source values, so the shadow lands at
 * exactly the requested opacity instead of its square.
 */
const shadowPaint = (path: Polyline, color: string, alpha: number): PathPaint => {
  const src: PathPaint = path.paint ?? {};
  const tex = src.texture;
  const hasFill = (!!src.fill || (!!tex && tex.on !== 'Stroke')) && (src.fillOpacity ?? 1) > 0;
  const hasStroke =
    (!!src.stroke || (!!tex && tex.on === 'Stroke')) && (src.strokeOpacity ?? 1) > 0 && (src.width ?? 2) > 0;
  const { texture: _tex, pigment: _pigment, fill: _fill, stroke: _stroke, opacity: ownOpacity, ...rest } = src;
  return {
    ...rest,
    opacity: (ownOpacity ?? 1) * alpha,
    ...(hasFill || !hasStroke ? { fill: color } : {}),
    ...(hasStroke ? { stroke: color } : {}),
  };
};
/** A softened coloured copy offset behind the stream: a cast shadow.
 * Blur builds a layered penumbra (grown, fading copies under a solid
 * core) so the edge falls off softly instead of ending at a hard,
 * corner-rounded silhouette. Spread grows (+)/contracts (−) the shadow
 * shape before the falloff. */
export function dropShadowGeometry(
  src: Geometry,
  dx: number,
  dy: number,
  blur: number,
  opacity: number,
  color = '#000000',
  spread = 0
) {
  const a = clamp(opacity, 0, 100) / 100,
    b = clamp(blur, 0, 200),
    growBase = clamp(spread, -100, 200);
  const layer = (grow: number, alpha: number, softenPasses: number): Polyline[] => {
    const moved = geometry(
      src.paths.map((path) => ({
        ...growPath(path, Math.max(growBase + grow, -meanRadius(path) * 0.85), dx, dy),
        paint: shadowPaint(path, color, alpha),
      }))
    );
    return softenGeometry(moved, softenPasses).paths;
  };
  const out: Polyline[] = [];
  if (b > 0) {
    out.push(...layer(b * 1.1, a * 0.1, Math.round(b / 2)));
    out.push(...layer(b * 0.65, a * 0.24, Math.round(b / 3)));
    out.push(...layer(b * 0.3, a * 0.5, Math.round(b / 4)));
  }
  out.push(...layer(0, a, Math.round(b)));
  return geometry([...out, ...src.paths]);
}
/** Frosted-glass treatment of the stream. Bottom to top: a tinted halo
 * grown toward the light and a dark shade grown away from it (both
 * frosted by softening passes), bright/dark rim strokes peeking past
 * the light/shadow edges, the original artwork, then a translucent
 * tinted face wash — the milky pane that makes the shape read as glass
 * rather than a sticker with a halo. The light angle steers every
 * offset; 45° is the classic diagonal. Rim 0 / Face 0 reproduces the
 * plain two-layer backing. */
export function glassGeometry(
  src: Geometry,
  size: number,
  offset: number,
  angle = 45,
  strength = 100,
  softness = 2,
  tint = '#ffffff',
  face = 12,
  rim = 2
) {
  const s = clamp(strength, 0, 100) / 100,
    a = radians(angle),
    reach = offset * Math.SQRT2,
    ox = Math.cos(a) * reach,
    oy = Math.sin(a) * reach,
    rimW = clamp(rim, 0, 24),
    faceA = (clamp(face, 0, 100) / 100) * s;
  const layer = (grow: number, colour: string, alpha: number, dx: number, dy: number) =>
    src.paths.map((path) => ({
      ...growPath(path, grow, dx, dy),
      paint: { ...path.paint, fill: colour, stroke: colour, opacity: (path.paint?.opacity ?? 1) * alpha * s },
    }));
  const rimLayer = (colour: string, alpha: number, dx: number, dy: number) =>
    src.paths.map((path) => {
      const { fill: _fill, texture: _tex, pigment: _pigment, stroke: _stroke, opacity: own, ...rest } =
        path.paint ?? {};
      const moved = growPath(path, 0, dx, dy);
      return { ...moved, paint: { ...rest, stroke: colour, width: rimW, opacity: (own ?? 1) * alpha * s } };
    });
  const backing: Polyline[] = [...layer(size, tint, 0.16, -ox, -oy), ...layer(size * 0.55, '#000000', 0.07, ox, oy)];
  if (rimW > 0) {
    // Rim strokes sit a fraction of the halo offset toward each side, so
    // the inner half hides under the artwork and a bright/dark edge line
    // remains visible past the silhouette.
    const rox = Math.cos(a) * Math.max(rimW * 0.75, offset * 0.25),
      roy = Math.sin(a) * Math.max(rimW * 0.75, offset * 0.25);
    backing.push(...rimLayer(tint, 0.55, -rox, -roy), ...rimLayer('#000000', 0.3, rox, roy));
  }
  const frosted = softenGeometry(geometry(backing), Math.round(clamp(softness, 0, 12))).paths;
  const wash = faceA > 0 ? src.paths.map((path) => ({ ...path, paint: shadowPaint(path, tint, faceA) })) : [];
  return geometry([...frosted, ...src.paths, ...wash]);
}
/** Layered translucent expansions behind the stream: a soft halo. */
export function glowGeometry(src: Geometry, spread: number, strength: number, color = '#ffb37a', mixTint = 0, soften = 2) {
  const layers: [number, number][] = [
    [1, 0.45],
    [0.65, 0.28],
    [0.35, 0.15],
  ];
  const s = clamp(strength, 0, 100) / 100,
    m = clamp(mixTint, 0, 100) / 100;
  // Tint mix grades the source colours toward the tint; at 100% even
  // unpainted paths glow in the tint colour.
  const tinted = (base: string | undefined) => (base ? lerpColor(base, color, m) : m >= 1 ? color : undefined);
  const out: Polyline[] = [];
  for (const [frac, alpha] of layers) {
    const k = alpha * s;
    const grownPaths = src.paths.map((path) => {
      const fill = tinted(path.paint?.fill),
        stroke = tinted(path.paint?.stroke);
      return {
        ...growPath(path, spread * frac, 0, 0),
        paint: {
          ...path.paint,
          ...(fill !== undefined ? { fill } : {}),
          ...(stroke !== undefined ? { stroke } : {}),
          opacity: (path.paint?.opacity ?? 1) * k,
        },
      };
    });
    out.push(...softenGeometry(geometry(grownPaths), Math.round(clamp(soften, 0, 12))).paths);
  }
  return geometry([...out, ...src.paths]);
}
/** Concentric inset contours stepping inward by the spacing, each
 * ring fainter than the last when fade is below 100%. */
export function contourGeometry(src: Geometry, count: number, spacing: number, fade = 100) {
  const out: Polyline[] = [];
  const n = Math.round(clamp(count, 1, 24)),
    f = clamp(fade, 0, 100) / 100;
  for (let i = 1; i <= n; i++) {
    const k = Math.pow(f, i);
    out.push(
      ...offsetPaths(src, i * spacing).paths.map((path) => ({
        ...path,
        paint: { ...path.paint, opacity: (path.paint?.opacity ?? 1) * k },
      }))
    );
  }
  return geometry(out);
}
/** Snap every point onto a coarse grid for a chunky, stepped vector look. */
export function pixelateGeometry(src: Geometry, grid: number) {
  const g = Math.max(1, grid);
  return geometry(
    src.paths.map((path) => ({
      ...path,
      points: path.points.map(([x, y]): Point => [Math.round(x / g) * g, Math.round(y / g) * g]),
    }))
  );
}
/** Scale by a factor that grades from Start to End across the stream's extent along a direction. */
export function gradientScaleGeometry(src: Geometry, degrees: number, from: number, to: number, cx: number, cy: number) {
  const a = radians(degrees),
    dir: Point = [Math.cos(a), Math.sin(a)],
    b = geoBounds(src),
    proj = (x: number, y: number) => (x - cx) * dir[0] + (y - cy) * dir[1],
    vals = [proj(b.x, b.y), proj(b.x + b.width, b.y), proj(b.x, b.y + b.height), proj(b.x + b.width, b.y + b.height)],
    lo = Math.min(...vals),
    span = Math.max(1e-6, Math.max(...vals) - lo);
  return geometry(
    src.paths.map((path) => ({
      ...path,
      points: path.points.map(([x, y]): Point => {
        const t = (from + (to - from) * clamp((proj(x, y) - lo) / span, 0, 1)) / 100;
        return [cx + (x - cx) * t, cy + (y - cy) * t];
      }),
    }))
  );
}
/** Split paths into arc-length segments whose stroke width grades from Start to End. */
export function variableStrokeGeometry(src: Geometry, fromW: number, toW: number, segments: number) {
  const count = Math.max(1, Math.round(segments));
  const out: Polyline[] = [];
  for (const path of src.paths) {
    const pts = path.closed ? ringPoints(path) : path.points,
      m = path.closed ? pts.length : pts.length - 1;
    if (m < 1 || pts.length < 2) continue;
    const lens: number[] = [];
    let total = 0;
    for (let i = 0; i < m; i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      lens.push(l);
      total += l;
    }
    if (!total) continue;
    const at = (d: number): Point => {
      let rem = path.closed ? ((d % total) + total) % total : clamp(d, 0, total);
      for (let i = 0; i < lens.length; i++) {
        if (rem <= lens[i] || i === lens.length - 1) {
          const a = pts[i],
            b = pts[(i + 1) % pts.length],
            t = clamp(rem / Math.max(1e-9, lens[i]), 0, 1);
          return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        }
        rem -= lens[i];
      }
      return pts[pts.length - 1];
    };
    for (let s = 0; s < count; s++) {
      const d0 = (total * s) / count,
        d1 = (total * (s + 1)) / count,
        seg: Point[] = [];
      for (let j = 0; j <= 6; j++) seg.push(at(d0 + ((d1 - d0) * j) / 6));
      const t = count > 1 ? s / (count - 1) : 0;
      out.push({ ...path, closed: false, points: seg, paint: { ...path.paint, width: fromW + (toW - fromW) * t } });
    }
  }
  return geometry(out.length ? out : src.paths);
}
/** Trailing copies stepping away and fading: a motion echo. */
export function echoGeometry(src: Geometry, copies: number, dx: number, dy: number, fade: number, size = 0, blur = 0) {
  const n = Math.round(clamp(copies, 1, 24));
  const out: Polyline[] = [];
  for (let i = n; i >= 1; i--) {
    const k = Math.pow(clamp(fade, 0, 100) / 100, i);
    const moved = src.paths.map((path) => {
      const grown = size
        ? growPath(path, meanRadius(path) * (clamp(size, -50, 200) / 100) * i, dx * i, dy * i)
        : { ...path, points: path.points.map(([x, y]): Point => [x + dx * i, y + dy * i]) };
      return { ...grown, paint: { ...path.paint, opacity: (path.paint?.opacity ?? 1) * k } };
    });
    out.push(...softenGeometry(geometry(moved), Math.round(clamp(blur, 0, 12) * (i / n))).paths);
  }
  return geometry([...out, ...src.paths]);
}

const parseColor = (c: string): [number, number, number] | undefined => {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(c.trim());
  if (!m) return undefined;
  const h = m[1].length === 3 ? m[1].split('').map((ch) => ch + ch).join('') : m[1];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const lerpColor = (a: string, b: string, t: number) => {
  const ca = parseColor(a),
    cb = parseColor(b);
  if (!ca || !cb) return t < 0.5 ? a : b;
  const [r1, g1, b1] = ca,
    [r2, g2, b2] = cb,
    mx = (u: number, v: number) => Math.round(clamp(u + (v - u) * t, 0, 255)).toString(16).padStart(2, '0');
  return `#${mx(r1, r2)}${mx(g1, g2)}${mx(b1, b2)}`;
};
/** Light and shade copies offset to either side: a chiselled bevel
 * edge. The light angle steers the pair; 45° is the classic diagonal. */
export function bevelGeometry(src: Geometry, depth: number, strength: number, angle = 45) {
  const s = clamp(strength, 0, 100) / 100,
    a = radians(angle),
    reach = depth * Math.SQRT2,
    ox = Math.cos(a) * reach,
    oy = Math.sin(a) * reach;
  const layer = (tint: string, alpha: number, dx: number, dy: number) =>
    src.paths.map((path) => ({
      ...path,
      paint: { ...path.paint, fill: tint, stroke: tint, opacity: (path.paint?.opacity ?? 1) * alpha * s },
      points: path.points.map(([x, y]): Point => [x + dx, y + dy]),
    }));
  return geometry([...layer('#ffffff', 0.3, -ox, -oy), ...layer('#000000', 0.2, ox, oy), ...src.paths]);
}
/** Copies stepping away while their colour grades from one stop to
 * the other, fading and softening along the trail. */
export function gradientTrailGeometry(
  src: Geometry,
  copies: number,
  dx: number,
  dy: number,
  from: string,
  to: string,
  fade = 100,
  blur = 0
) {
  const n = Math.round(clamp(copies, 1, 24)),
    f = clamp(fade, 0, 100) / 100;
  const out: Polyline[] = [];
  for (let i = n; i >= 1; i--) {
    const c = lerpColor(from, to, i / n),
      k = Math.pow(f, i);
    const moved = src.paths.map((path) => ({
      ...path,
      paint: { ...path.paint, fill: c, stroke: c, opacity: (path.paint?.opacity ?? 1) * k },
      points: path.points.map(([x, y]): Point => [x + dx * i, y + dy * i]),
    }));
    out.push(...softenGeometry(geometry(moved), Math.round(clamp(blur, 0, 12) * (i / n))).paths);
  }
  return geometry([...out, ...src.paths]);
}
/** Smeared, softening copies trailing along a direction: vector motion blur. */
export function motionBlurGeometry(src: Geometry, degrees: number, distance: number, copies: number, blur: number, fade = 100) {
  const a = radians(degrees),
    dir: Point = [Math.cos(a), Math.sin(a)],
    n = Math.round(clamp(copies, 1, 24)),
    fadeMix = clamp(fade, 0, 100) / 100;
  const out: Polyline[] = [];
  for (let i = n; i >= 1; i--) {
    const f = i / n;
    const moved = geometry(
      src.paths.map((path) => ({
        ...path,
        // Fade blends between a uniform trail (0%) and the classic
        // 1/(i+1) falloff (100%), which stays the default.
        paint: { ...path.paint, opacity: (path.paint?.opacity ?? 1) * mix(1, 1 / (i + 1), fadeMix) },
        points: path.points.map(([x, y]): Point => [x + dir[0] * distance * f, y + dir[1] * distance * f]),
      }))
    );
    out.push(...softenGeometry(moved, Math.round(blur * f)).paths);
  }
  return geometry([...out, ...src.paths]);
}
/** Copies scaling up from a centre and fading: a radial zoom burst,
 * with optional per-copy softening that grows with distance. */
export function zoomBurstGeometry(src: Geometry, copies: number, growth: number, fade: number, cx: number, cy: number, blur = 0) {
  const n = Math.round(clamp(copies, 1, 24));
  const out: Polyline[] = [];
  for (let i = n; i >= 1; i--) {
    const k = 1 + (growth / 100) * i,
      alpha = Math.pow(clamp(fade, 0, 100) / 100, i);
    const moved = src.paths.map((path) => ({
      ...path,
      paint: { ...path.paint, opacity: (path.paint?.opacity ?? 1) * alpha },
      points: path.points.map(([x, y]): Point => [cx + (x - cx) * k, cy + (y - cy) * k]),
    }));
    out.push(...softenGeometry(geometry(moved), Math.round(clamp(blur, 0, 12) * (i / n))).paths);
  }
  return geometry([...out, ...src.paths]);
}
/** Convert strokes to filled bands: outer edge forward, inner edge back. */
export function strokeToFillGeometry(src: Geometry, width: number) {
  const w = Math.max(0.1, width) / 2;
  const out: Polyline[] = [];
  for (const path of src.paths) {
    if (path.points.length < 2) continue;
    const one = geometry([path]),
      outer = offsetPaths(one, w).paths[0],
      inner = offsetPaths(one, -w).paths[0];
    if (!outer || !inner) continue;
    const { stroke: _stroke, strokeOpacity: _strokeOpacity, ...rest } = path.paint ?? {};
    const paint: PathPaint = {
      ...rest,
      fill: path.paint?.stroke ?? path.paint?.fill ?? '#000000',
      fillOpacity: path.paint?.strokeOpacity ?? path.paint?.fillOpacity ?? 1,
    };
    out.push({ ...path, closed: true, paint, points: [...outer.points, ...inner.points.slice().reverse()] });
  }
  return geometry(out.length ? out : src.paths);
}
/** Radial magnification falloff around a centre: bulge out or pinch in. */
export function bulgeGeometry(src: Geometry, amount: number, radius: number, cx: number, cy: number) {
  const r = Math.max(1, radius);
  return geometry(
    src.paths.map((path) => ({
      ...path,
      points: path.points.map(([x, y]): Point => {
        const dx = x - cx,
          dy = y - cy,
          f = 1 + (amount / 100) * Math.exp(-(dx * dx + dy * dy) / (r * r));
        return [cx + dx * f, cy + dy * f];
      }),
    }))
  );
}
/** Concentric sine displacement radiating from a centre. */
export function rippleGeometry(src: Geometry, amplitude: number, wavelength: number, phase: number, cx: number, cy: number) {
  const wl = Math.max(1, wavelength),
    ph = radians(phase);
  return geometry(
    src.paths.map((path) => ({
      ...path,
      points: path.points.map(([x, y]): Point => {
        const dx = x - cx,
          dy = y - cy,
          d = Math.hypot(dx, dy);
        if (d < 1e-6) return [x, y];
        const off = amplitude * Math.sin((2 * Math.PI * d) / wl + ph);
        return [x + (dx / d) * off, y + (dy / d) * off];
      }),
    }))
  );
}
/** Replace closed outlines with a grid of dots sized by the Radius. */
export function halftoneGeometry(src: Geometry, spacing: number, radius: number, degrees: number) {
  const s = Math.max(2, spacing),
    r = Math.max(0.5, radius),
    a = radians(degrees),
    cos = Math.cos(a),
    sin = Math.sin(a);
  const dots: Polyline[] = [];
  for (const path of src.paths) {
    if (!path.closed) continue;
    const ring = ringPoints(path),
      b = geoBounds(geometry([path])),
      centre: Point = [b.x + b.width / 2, b.y + b.height / 2],
      diag = Math.hypot(b.width, b.height);
    const inside = (x: number, y: number) => {
      let found = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i],
          [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) found = !found;
      }
      return found;
    };
    for (let gy = -diag / 2; gy <= diag / 2; gy += s)
      for (let gx = -diag / 2; gx <= diag / 2; gx += s) {
        const x = centre[0] + gx * cos - gy * sin,
          y = centre[1] + gx * sin + gy * cos;
        if (!inside(x, y)) continue;
        const dot: Point[] = [];
        for (let k = 0; k < 8; k++) dot.push([x + r * Math.cos((k * Math.PI) / 4), y + r * Math.sin((k * Math.PI) / 4)]);
        dots.push({
          points: dot,
          closed: true,
          paint: {
            fill: path.paint?.fill ?? path.paint?.stroke ?? '#000000',
            fillOpacity: path.paint?.fillOpacity ?? path.paint?.strokeOpacity ?? path.paint?.opacity ?? 1,
          },
        });
      }
  }
  const stride = Math.max(1, Math.ceil(dots.length / 128));
  return geometry(dots.filter((_, i) => i % stride === 0));
}
const arcSplitter = (path: Polyline) => {
  const pts = path.closed ? ringPoints(path) : path.points,
    m = path.closed ? pts.length : pts.length - 1;
  if (m < 1 || pts.length < 2) return undefined;
  const lens: number[] = [];
  let total = 0;
  for (let i = 0; i < m; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    lens.push(l);
    total += l;
  }
  if (!total) return undefined;
  const at = (d: number): Point => {
    let rem = path.closed ? ((d % total) + total) % total : clamp(d, 0, total);
    for (let i = 0; i < lens.length; i++) {
      if (rem <= lens[i] || i === lens.length - 1) {
        const a = pts[i],
          b = pts[(i + 1) % pts.length],
          t = clamp(rem / Math.max(1e-9, lens[i]), 0, 1);
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      }
      rem -= lens[i];
    }
    return pts[pts.length - 1];
  };
  return { total, at };
};
/** Split paths into segments whose stroke colour grades from one stop to the other. */
export function gradientStrokeGeometry(src: Geometry, from: string, to: string, segments: number) {
  const count = Math.max(1, Math.round(segments));
  const out: Polyline[] = [];
  for (const path of src.paths) {
    const split = arcSplitter(path);
    if (!split) continue;
    for (let sIdx = 0; sIdx < count; sIdx++) {
      const d0 = (split.total * sIdx) / count,
        d1 = (split.total * (sIdx + 1)) / count,
        seg: Point[] = [];
      for (let j = 0; j <= 4; j++) seg.push(split.at(d0 + ((d1 - d0) * j) / 4));
      const c = lerpColor(from, to, count > 1 ? sIdx / (count - 1) : 0);
      out.push({
        ...path,
        closed: false,
        points: seg,
        paint: { ...path.paint, stroke: c, ...(path.paint?.fill ? { fill: c } : {}) },
      });
    }
  }
  return geometry(out.length ? out : src.paths);
}
/** A long extruded shadow: many softened black steps reaching to the offset. */
export function longShadowGeometry(
  src: Geometry,
  dx: number,
  dy: number,
  steps: number,
  opacity: number,
  color = '#000000',
  fade = 0,
  blur = 1
) {
  const n = Math.round(clamp(steps, 1, 64)),
    a = clamp(opacity, 0, 100) / 100,
    f = clamp(fade, 0, 100) / 100,
    passes = Math.round(clamp(blur, 0, 12));
  const out: Polyline[] = [];
  for (let i = n; i >= 1; i--) {
    // Fade runs linearly along the extrusion: full strength at the
    // source, `fade`% weaker at the far end. Blur softens each step.
    const alpha = a * (1 - f * (i / n));
    const moved = geometry(
      src.paths.map((path) => ({
        ...path,
        paint: shadowPaint(path, color, alpha),
        points: path.points.map(([x, y]): Point => [x + (dx * i) / n, y + (dy * i) / n]),
      }))
    );
    out.push(...softenGeometry(moved, passes).paths);
  }
  return geometry([...out, ...src.paths]);
}
const hullPoints = (pts: Point[]): Point[] => {
  const sorted = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const uniq = sorted.filter((p, i) => i === 0 || p[0] !== sorted[i - 1][0] || p[1] !== sorted[i - 1][1]);
  if (uniq.length < 3) return uniq;
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [],
    upper: Point[] = [];
  for (const p of uniq) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = uniq.length - 1; i >= 0; i--) {
    const p = uniq[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
};
/** Convex hull outline of the stream, or of each path on its own. */
export function convexHullGeometry(src: Geometry, perPath: boolean) {
  if (perPath) {
    return geometry(
      src.paths.map((path) => {
        const h = hullPoints(path.points);
        return h.length > 1 ? { ...path, points: h, closed: true } : path;
      })
    );
  }
  const h = hullPoints(src.paths.flatMap((p) => p.points));
  return h.length > 1 ? geometry([{ points: h, closed: true, paint: src.paths[0]?.paint }]) : src;
}

/** Force a flat fill surface colour and opacity over the whole stream. */
export function surfaceFillGeometry(src: Geometry, fill: string, opacity: number) {
  const a = clamp(opacity, 0, 100) / 100;
  return geometry(src.paths.map((path) => ({ ...path, paint: { ...path.paint, fill, fillOpacity: a } })));
}
const clipHalfY = (poly: Point[], y: number, keepAbove: boolean): Point[] => {
  if (!poly.length) return poly;
  const inside = (p: Point) => (keepAbove ? p[1] >= y : p[1] <= y);
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i],
      prev = poly[(i - 1 + poly.length) % poly.length];
    const ci = inside(cur),
      pi = inside(prev);
    if (ci !== pi) {
      const t = (y - prev[1]) / ((cur[1] - prev[1]) || 1e-9);
      out.push([prev[0] + (cur[0] - prev[0]) * t, y]);
    }
    if (ci) out.push(cur);
  }
  return out;
};
/** Slice closed outlines into horizontal bands coloured along a gradient. */
export function gradientBandsGeometry(src: Geometry, from: string, to: string, bands: number, degrees: number) {
  const n = Math.round(clamp(bands, 1, 64)),
    a = radians(degrees),
    b = geoBounds(src),
    centre: Point = [b.x + b.width / 2, b.y + b.height / 2];
  const rot = (p: Point, ang: number): Point => {
    const c = Math.cos(ang),
      s = Math.sin(ang),
      dx = p[0] - centre[0],
      dy = p[1] - centre[1];
    return [centre[0] + dx * c - dy * s, centre[1] + dx * s + dy * c];
  };
  const out: Polyline[] = [];
  for (const path of src.paths) {
    if (!path.closed || path.points.length < 3) continue;
    const ring = ringPoints(path).map((p) => rot(p, -a)),
      ys = ring.map((p) => p[1]),
      y0 = Math.min(...ys),
      span = Math.max(1e-6, Math.max(...ys) - y0);
    for (let i = 0; i < n; i++) {
      const lo = y0 + (span * i) / n,
        hi = y0 + (span * (i + 1)) / n,
        band = clipHalfY(clipHalfY(ring, lo, true), hi, false);
      if (band.length < 3) continue;
      out.push({
        ...path,
        closed: true,
        points: band.map((p) => rot(p, a)),
        paint: { ...path.paint, fill: lerpColor(from, to, (i + 0.5) / n), fillOpacity: path.paint?.fillOpacity ?? 1, strokeOpacity: 0 },
      });
    }
  }
  return geometry(out.length ? out : src.paths);
}
/** Delaunay triangulation of every point in the stream. */
export function delaunayMesh(src: Geometry) {
  let entries = src.paths.flatMap((p) => {
    const uv = alignedUV(p);
    return p.points.map((pt, i) => ({ pt, uv: uv?.[i] }));
  });
  if (entries.length < 3) return src;
  if (entries.length > 3000)
    entries = entries.filter((_, i) => i % Math.ceil(entries.length / 3000) === 0);
  const pts = entries.map((e) => e.pt);
  const del = Delaunator.from(pts),
    paint = src.paths[0]?.paint,
    out: Polyline[] = [];
  for (let i = 0; i < del.triangles.length; i += 3) {
    const a = entries[del.triangles[i]!],
      b = entries[del.triangles[i + 1]!],
      c = entries[del.triangles[i + 2]!];
    if (!a || !b || !c) continue;
    const triUV = a.uv && b.uv && c.uv ? [a.uv, b.uv, c.uv] as Point[] : undefined;
    out.push({
      points: [a.pt, b.pt, c.pt],
      closed: true,
      ...(triUV ? { uv: triUV } : {}),
      ...(paint ? { paint } : {}),
    });
  }
  return geometry(out);
}
const vertexKey = (p: Point) => `${p[0]},${p[1]}`,
  edgeKey = (a: Point, b: Point) => {
    const ka = vertexKey(a),
      kb = vertexKey(b);
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  },
  meshVertices = (src: Geometry) => {
    const verts = new Map<string, Point>();
    for (const path of src.paths)
      for (const p of path.points) if (!verts.has(vertexKey(p))) verts.set(vertexKey(p), p);
    return verts;
  };
/** Every unique mesh edge once, as open line paths. */
export function meshEdgesGeometry(src: Geometry) {
  const seen = new Map<string, Polyline>();
  for (const path of src.paths) {
    const pts = path.points,
      uv = alignedUV(path),
      m = path.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < m; i++) {
      const a = pts[i]!,
        b = pts[(i + 1) % pts.length]!,
        k = edgeKey(a, b);
      if (!seen.has(k))
        seen.set(k, {
          points: [a, b],
          closed: false,
          ...(uv ? { uv: [uv[i]!, uv[(i + 1) % pts.length]!] as Point[] } : {}),
          ...(path.paint ? { paint: path.paint } : {}),
        });
    }
  }
  return geometry([...seen.values()]);
}
/** Only the edges belonging to a single face: the mesh boundary. */
export function meshOutlineGeometry(src: Geometry) {
  const counts = new Map<string, { a: Point; b: Point; ua?: Point; ub?: Point; paint?: PathPaint; n: number }>();
  for (const path of src.paths) {
    const pts = path.points,
      uv = alignedUV(path),
      m = path.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < m; i++) {
      const a = pts[i]!,
        b = pts[(i + 1) % pts.length]!,
        k = edgeKey(a, b),
        hit = counts.get(k);
      if (hit) hit.n++;
      else
        counts.set(k, {
          a,
          b,
          ua: uv?.[i],
          ub: uv?.[(i + 1) % pts.length],
          paint: path.paint,
          n: 1,
        });
    }
  }
  const out: Polyline[] = [];
  for (const e of counts.values())
    if (e.n === 1)
      out.push({
        points: [e.a, e.b],
        closed: false,
        ...(e.ua && e.ub ? { uv: [e.ua, e.ub] as Point[] } : {}),
        ...(e.paint ? { paint: e.paint } : {}),
      });
  return geometry(out);
}
/** Split every triangle into four by edge midpoints, pass by pass. */
export function subdivideMeshGeometry(src: Geometry, passes: number) {
  let out = src;
  const rounds = Math.round(clamp(passes, 0, 3)),
    mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (let r = 0; r < rounds; r++) {
    const next: Polyline[] = [];
    for (const path of out.paths) {
      if (!path.closed || path.points.length !== 3) {
        next.push(path);
        continue;
      }
      const [a, b, c] = path.points as [Point, Point, Point],
        ab = mid(a, b),
        bc = mid(b, c),
        ca = mid(c, a),
        uv = alignedUV(path),
        muv = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const tri = (pts: Point[], uvs?: Point[]): Polyline => ({
        ...path,
        points: pts,
        uv: uvs,
      });
      next.push(
        tri([a, ab, ca], uv ? [uv[0]!, muv(uv[0]!, uv[1]!), muv(uv[2]!, uv[0]!)] : undefined),
        tri([ab, b, bc], uv ? [muv(uv[0]!, uv[1]!), uv[1]!, muv(uv[1]!, uv[2]!)] : undefined),
        tri([ca, bc, c], uv ? [muv(uv[2]!, uv[0]!), muv(uv[1]!, uv[2]!), uv[2]!] : undefined),
        tri([ab, bc, ca], uv ? [muv(uv[0]!, uv[1]!), muv(uv[1]!, uv[2]!), muv(uv[2]!, uv[0]!)] : undefined)
      );
    }
    out = geometry(next);
  }
  return out;
}
/** Laplacian smoothing over shared mesh vertices (crack-free). */
export function smoothMeshGeometry(src: Geometry, passes: number) {
  let out = src;
  const rounds = Math.round(clamp(passes, 0, 24));
  for (let r = 0; r < rounds; r++) {
    const neighbours = new Map<string, Set<string>>();
    const link = (a: Point, b: Point) => {
      const ka = vertexKey(a),
        kb = vertexKey(b);
      if (!neighbours.has(ka)) neighbours.set(ka, new Set());
      if (!neighbours.has(kb)) neighbours.set(kb, new Set());
      neighbours.get(ka)!.add(kb);
      neighbours.get(kb)!.add(ka);
    };
    for (const path of out.paths) {
      const pts = path.points,
        m = path.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < m; i++) link(pts[i], pts[(i + 1) % pts.length]);
    }
    const verts = meshVertices(out),
      moved = new Map<string, Point>();
    for (const [k, p] of verts) {
      const ns = neighbours.get(k);
      if (!ns?.size) continue;
      let x = 0,
        y = 0;
      for (const nk of ns) {
        const q = verts.get(nk);
        if (q) {
          x += q[0];
          y += q[1];
        }
      }
      moved.set(k, [p[0] + (x / ns.size - p[0]) * 0.5, p[1] + (y / ns.size - p[1]) * 0.5]);
    }
    out = geometry(out.paths.map((path) => ({ ...path, points: path.points.map((p) => moved.get(vertexKey(p)) ?? p) })));
  }
  return out;
}
/** Seeded jitter applied per shared vertex, so the mesh stays watertight. */
export function displaceMeshGeometry(src: Geometry, amount: number, seed: number) {
  if (!amount) return src;
  const rand = seedRand(Math.round(seed)),
    offsets = new Map<string, Point>();
  for (const key of meshVertices(src).keys())
    offsets.set(key, [(rand() * 2 - 1) * amount, (rand() * 2 - 1) * amount]);
  return geometry(
    src.paths.map((path) => ({
      ...path,
      points: path.points.map(([x, y]): Point => {
        const o = offsets.get(vertexKey([x, y]));
        return o ? [x + o[0], y + o[1]] : [x, y];
      }),
    }))
  );
}
/** Colour every triangle by a gradient across the mesh; Bands posterizes it. */
export function meshGradientGeometry(src: Geometry, from: string, to: string, degrees: number, bands: number) {
  const tris = src.paths.length && src.paths.every((p) => p.closed && p.points.length === 3) ? src : triangulate(src),
    a = radians(degrees),
    dir: Point = [Math.cos(a), Math.sin(a)],
    b = geoBounds(tris),
    proj = (p: Point) => p[0] * dir[0] + p[1] * dir[1],
    corners = [proj([b.x, b.y]), proj([b.x + b.width, b.y]), proj([b.x, b.y + b.height]), proj([b.x + b.width, b.y + b.height])],
    lo = Math.min(...corners),
    span = Math.max(1e-6, Math.max(...corners) - lo),
    n = Math.round(clamp(bands, 0, 64));
  return geometry(
    tris.paths.map((path) => {
      let t = clamp((proj(centroid(path.points)) - lo) / span, 0, 1);
      if (n > 1) t = Math.round(t * (n - 1)) / (n - 1);
      const col = lerpColor(from, to, t);
      return { ...path, paint: { ...path.paint, fill: col, stroke: col } };
    })
  );
}
const pointInRing = (x: number, y: number, ring: Point[]) => {
  let found = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) found = !found;
  }
  return found;
};
const stampPaths = (src: Geometry, around: Point, k: number, rotRad: number, at: Point): Polyline[] => {
  const cos = Math.cos(rotRad),
    sin = Math.sin(rotRad);
  return src.paths.map((path) => ({
    ...path,
    points: path.points.map(([x, y]): Point => {
      const dx = (x - around[0]) * k,
        dy = (y - around[1]) * k;
      return [at[0] + dx * cos - dy * sin, at[1] + dx * sin + dy * cos];
    }),
  }));
};
const sampleStamps = (stamps: Polyline[][], perStamp: number): Polyline[] => {
  const maxStamps = Math.max(1, Math.floor(128 / Math.max(1, perStamp))),
    stride = Math.max(1, Math.ceil(stamps.length / maxStamps));
  return stamps.filter((_, i) => i % stride === 0).flat();
};
/** Stamp the source in a regular lattice inside closed area outlines. Scale 100 fills the cell. */
export function instanceFillGeometry(src: Geometry, area: Geometry, spacing: number, scalePct: number) {
  const s = Math.max(2, spacing),
    sb = geoBounds(src),
    srcCentre: Point = [sb.x + sb.width / 2, sb.y + sb.height / 2],
    srcSize = Math.max(1e-6, Math.max(sb.width, sb.height)),
    k = (s * (scalePct / 100)) / srcSize,
    ab = geoBounds(area),
    rings = area.paths.filter((p) => p.closed).map((p) => ringPoints(p));
  if (!rings.length || !src.paths.length) return src;
  const stamps: Polyline[][] = [];
  for (let gy = ab.y + s / 2; gy < ab.y + ab.height; gy += s)
    for (let gx = ab.x + s / 2; gx < ab.x + ab.width; gx += s)
      if (rings.some((ring) => pointInRing(gx, gy, ring))) stamps.push(stampPaths(src, srcCentre, k, 0, [gx, gy]));
  return geometry(sampleStamps(stamps, src.paths.length));
}
/** Seeded scatter of instances inside closed area outlines. */
export function instancesInShapeGeometry(
  src: Geometry,
  area: Geometry,
  count: number,
  seed: number,
  scalePct: number,
  randomRotation: boolean
) {
  const sb = geoBounds(src),
    srcCentre: Point = [sb.x + sb.width / 2, sb.y + sb.height / 2],
    rings = area.paths.filter((p) => p.closed).map((p) => ringPoints(p));
  if (!rings.length || !src.paths.length) return src;
  const ab = geoBounds(area),
    rand = seedRand(Math.round(seed)),
    want = Math.round(clamp(count, 1, 512)),
    k = scalePct / 100,
    stamps: Polyline[][] = [];
  let tries = 0;
  while (stamps.length < want && tries < want * 40) {
    tries++;
    const x = ab.x + rand() * ab.width,
      y = ab.y + rand() * ab.height;
    if (!rings.some((ring) => pointInRing(x, y, ring))) continue;
    stamps.push(stampPaths(src, srcCentre, k, randomRotation ? rand() * Math.PI * 2 : 0, [x, y]));
  }
  return geometry(sampleStamps(stamps, src.paths.length));
}
/** A grid of copies where alternate columns are mirrored. */
export function instanceMirrorGridGeometry(src: Geometry, cols: number, rows: number, stepX: number, stepY: number) {
  const b = geoBounds(src),
    cx = b.x + b.width / 2,
    out: Polyline[] = [],
    cN = Math.round(clamp(cols, 1, 64)),
    rN = Math.round(clamp(rows, 1, 64));
  for (let rI = 0; rI < rN; rI++)
    for (let cI = 0; cI < cN; cI++) {
      const dx = cI * stepX,
        dy = rI * stepY,
        flip = cI % 2 === 1;
      for (const path of src.paths) {
        out.push({
          ...path,
          points: path.points.map(([x, y]): Point => [x + dx + (flip ? 2 * (cx - x) : 0), y + dy]),
        });
      }
    }
  const stride = Math.max(1, Math.ceil(out.length / 128));
  return geometry(out.filter((_, i) => i % stride === 0));
}
/** Chain open paths whose endpoints meet within the tolerance. */
export function joinPathsGeometry(src: Geometry, tolerance: number) {
  const tol = Math.max(0, tolerance),
    pools = src.paths.filter((p) => !p.closed && p.points.length > 1).map((path) => ({ path, used: false })),
    out: Polyline[] = src.paths.filter((p) => p.closed),
    near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  for (const start of pools) {
    if (start.used) continue;
    start.used = true;
    let pts = [...start.path.points],
      puv = alignedUV(start.path),
      grew = true;
    while (grew) {
      grew = false;
      const head = pts[0]!,
        tail = pts[pts.length - 1]!;
      for (const cand of pools) {
        if (cand.used) continue;
        const cp = cand.path.points,
          cuv = alignedUV(cand.path),
          joinUV = puv && cuv ? cuv : undefined,
          cHead = cp[0]!,
          cTail = cp[cp.length - 1]!;
        if (near(tail, cHead)) {
          pts.push(...cp.slice(1));
          if (joinUV) puv = [...puv!, ...joinUV.slice(1)];
        } else if (near(tail, cTail)) {
          pts.push(...cp.slice(0, -1).reverse());
          if (joinUV) puv = [...puv!, ...joinUV.slice(0, -1).reverse()];
        } else if (near(head, cTail)) {
          pts.unshift(...cp.slice(0, -1));
          if (joinUV) puv = [...joinUV.slice(0, -1), ...puv!];
        } else if (near(head, cHead)) {
          pts.unshift(...cp.slice(1).reverse());
          if (joinUV) puv = [...joinUV.slice(1).reverse(), ...puv!];
        } else continue;
        if (!joinUV) puv = undefined;
        cand.used = true;
        grew = true;
        break;
      }
    }
    out.push({
      ...start.path,
      points: pts,
      uv: puv && puv.length === pts.length ? puv : undefined,
      closed: pts.length > 2 && near(pts[0]!, pts[pts.length - 1]!),
    });
  }
  return geometry(out);
}
/** Split every path into single-segment paths. */
export function breakPathsGeometry(src: Geometry) {
  const out: Polyline[] = [];
  for (const path of src.paths) {
    const pts = path.points,
      uv = alignedUV(path),
      m = path.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < m; i++)
      out.push({
        ...path,
        closed: false,
        points: [pts[i]!, pts[(i + 1) % pts.length]!],
        uv: uv ? [uv[i]!, uv[(i + 1) % pts.length]!] : undefined,
      });
  }
  return geometry(out);
}
/** Catmull-Rom spline interpolating every point of each path. */
export function splineThroughGeometry(src: Geometry, samples: number) {
  const per = Math.round(clamp(samples, 1, 32));
  return geometry(
    src.paths.map((path) => {
      const pts = path.closed ? ringPoints(path) : path.points,
        n = pts.length;
      if (n < 3) return path;
      const get = (i: number): Point => (path.closed ? pts[((i % n) + n) % n]! : pts[clamp(i, 0, n - 1)]!);
      const uv = alignedUV(path)?.slice(0, n),
        getUV = (i: number): Point | undefined =>
          uv ? (path.closed ? uv[((i % n) + n) % n] : uv[clamp(i, 0, n - 1)]) : undefined;
      const out: Point[] = [],
        outUV: Point[] = [],
        spans = path.closed ? n : n - 1;
      for (let sIdx = 0; sIdx < spans; sIdx++) {
        const p0 = get(sIdx - 1),
          p1 = get(sIdx),
          p2 = get(sIdx + 1),
          p3 = get(sIdx + 2),
          ua = getUV(sIdx),
          ub = getUV(sIdx + 1);
        for (let j = 0; j < per; j++) {
          const t = j / per,
            t2 = t * t,
            t3 = t2 * t;
          out.push([
            0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
            0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
          ]);
          if (ua && ub) outUV.push(lerpUV(ua, ub, t));
        }
      }
      if (!path.closed) {
        out.push(pts[n - 1]!);
        if (uv) outUV.push(uv[n - 1]!);
      }
      return { ...path, points: out, uv: uv ? outUV : undefined };
    })
  );
}
/** Close every open path. */
export function closePathsGeometry(src: Geometry) {
  return geometry(src.paths.map((path) => (path.closed ? path : { ...path, closed: true })));
}
/** Sampled sine wave path. */
export function sineGeometry(length: number, amplitude: number, wavelength: number, phase: number, x: number, y: number) {
  const wl = Math.max(1, wavelength),
    ph = radians(phase),
    pts: Point[] = [],
    steps = 160;
  for (let i = 0; i <= steps; i++) {
    const px = x + (length * i) / steps;
    pts.push([px, y + amplitude * Math.sin((2 * Math.PI * (px - x)) / wl + ph)]);
  }
  return geometry([{ points: pts, closed: false }]);
}
/** Sawtooth polyline between -Amplitude and +Amplitude. */
export function zigzagGeometry(length: number, amplitude: number, teeth: number, x: number, y: number) {
  const n = Math.max(1, Math.round(teeth)) * 2,
    pts: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const px = x + (length * i) / n;
    pts.push([px, i === 0 || i === n ? y : y + (i % 2 ? amplitude : -amplitude)]);
  }
  return geometry([{ points: pts, closed: false }]);
}
/** Cubic Bézier curve sampled to a polyline. */
export function bezierGeometry(
  x1: number,
  y1: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  x2: number,
  y2: number,
  segments: number
) {
  const steps = Math.round(clamp(segments, 2, 256)),
    pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      u = 1 - t;
    pts.push([
      u * u * u * x1 + 3 * u * u * t * cx1 + 3 * u * t * t * cx2 + t * t * t * x2,
      u * u * u * y1 + 3 * u * u * t * cy1 + 3 * u * t * t * cy2 + t * t * t * y2,
    ]);
  }
  return geometry([{ points: pts, closed: false }]);
}
/** Rectangle outline with rounded corners. */
export function roundedRectGeometry(x: number, y: number, width: number, height: number, radius: number) {
  const w = Math.max(0, width),
    h = Math.max(0, height),
    r = clamp(radius, 0, Math.min(w, h) / 2);
  if (r <= 0)
    return geometry([
      {
        points: [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
        ],
        closed: true,
      },
    ]);
  const pts: Point[] = [],
    corners: [number, number, number][] = [
      [x + w - r, y + r, -90],
      [x + w - r, y + h - r, 0],
      [x + r, y + h - r, 90],
      [x + r, y + r, 180],
    ];
  for (const [ccx, ccy, start] of corners)
    for (let i = 0; i <= 4; i++) {
      const a = radians(start + (90 * i) / 4);
      pts.push([ccx + r * Math.cos(a), ccy + r * Math.sin(a)]);
    }
  return geometry([{ points: pts, closed: true }]);
}
/** Concentric ellipses stepping outward by the radius step. */
export function ringsGeometry(cx: number, cy: number, count: number, startRadius: number, step: number, squash: number) {
  const n = Math.round(clamp(count, 1, 64)),
    out: Polyline[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.max(0.1, startRadius + i * step),
      ry = Math.max(0.1, r * squash),
      pts: Point[] = [];
    for (let k = 0; k < 48; k++) {
      const a = (k * Math.PI * 2) / 48;
      pts.push([cx + r * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    out.push({ points: pts, closed: true });
  }
  return geometry(out);
}

/** Crosshatch fill: the hatch pattern in two perpendicular directions. */
export function crosshatchGeometry(src: Geometry, spacing: number, degrees: number) {
  return geometry([...hatchFill(src, spacing, degrees).paths, ...hatchFill(src, spacing, degrees + 90).paths]);
}
/** Concentric filled surfaces stepping inward, faintest at the deepest step. */
export function layeredFillGeometry(src: Geometry, fill: string, count: number, spacing: number) {
  const n = Math.round(clamp(count, 1, 16));
  const out: Polyline[] = [];
  for (let i = n; i >= 1; i--) {
    for (const path of offsetPaths(src, i * spacing).paths) {
      if (!path.closed) continue;
      out.push({
        ...path,
        paint: {
          ...path.paint,
          fill,
          fillOpacity: (path.paint?.fillOpacity ?? 1) * (0.25 + 0.75 * (i / n)),
          strokeOpacity: 0,
        },
      });
    }
  }
  return geometry(out.length ? out : src.paths);
}
/** Voronoi cells (the Delaunay dual) clipped to the stream bounds plus padding. */
export function voronoiGeometry(src: Geometry, pad: number) {
  const pts = src.paths.flatMap((p) => p.points);
  if (pts.length < 2) return src;
  const b = geoBounds(src),
    box: Point[] = [
      [b.x - pad, b.y - pad],
      [b.x + b.width + pad, b.y - pad],
      [b.x + b.width + pad, b.y + b.height + pad],
      [b.x - pad, b.y + b.height + pad],
    ],
    del = Delaunator.from(pts),
    nbrs = new Map<number, Set<number>>();
  const link = (i: number, j: number) => {
    if (!nbrs.has(i)) nbrs.set(i, new Set());
    nbrs.get(i)!.add(j);
  };
  for (let t = 0; t < del.triangles.length; t += 3) {
    const i = del.triangles[t],
      j = del.triangles[t + 1],
      k = del.triangles[t + 2];
    link(i, j);
    link(j, i);
    link(j, k);
    link(k, j);
    link(k, i);
    link(i, k);
  }
  const clipBisector = (poly: Point[], a: Point, other: Point): Point[] => {
    const mid: Point = [(a[0] + other[0]) / 2, (a[1] + other[1]) / 2],
      dir: Point = [other[0] - a[0], other[1] - a[1]],
      side = (p: Point) => (p[0] - mid[0]) * dir[0] + (p[1] - mid[1]) * dir[1],
      out: Point[] = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i],
        prev = poly[(i - 1 + poly.length) % poly.length],
        ci = side(cur) <= 1e-9,
        pi = side(prev) <= 1e-9;
      if (ci !== pi) {
        const dc = side(cur),
          dp = side(prev),
          t = dp / ((dp - dc) || 1e-9);
        out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
      if (ci) out.push(cur);
    }
    return out;
  };
  const paint = src.paths[0]?.paint,
    out: Polyline[] = [];
  pts.forEach((p, i) => {
    let cell = box;
    for (const j of nbrs.get(i) ?? []) {
      cell = clipBisector(cell, p, pts[j]);
      if (!cell.length) break;
    }
    if (cell.length >= 3) out.push({ points: cell, closed: true, ...(paint ? { paint } : {}) });
  });
  return geometry(out);
}
/** Structured triangulated grid, optionally sine-displaced across its width. */
export function gridMeshGeometry(
  cols: number,
  rows: number,
  width: number,
  height: number,
  wave: number,
  wavelength: number,
  x: number,
  y: number
) {
  const cN = Math.round(clamp(cols, 1, 64)),
    rN = Math.round(clamp(rows, 1, 64)),
    pt = (i: number, j: number): Point => {
      const px = x + (width * i) / cN,
        py = y + (height * j) / rN;
      return [px, py + wave * Math.sin((2 * Math.PI * px) / Math.max(1, wavelength))];
    },
    out: Polyline[] = [];
  for (let j = 0; j < rN; j++)
    for (let i = 0; i < cN; i++) {
      const a = pt(i, j),
        b = pt(i + 1, j),
        c = pt(i + 1, j + 1),
        d = pt(i, j + 1);
      out.push({ points: [a, b, c], closed: true }, { points: [a, c, d], closed: true });
    }
  return geometry(out);
}
/** The dual graph: lines joining neighbouring triangle centroids. */
export function meshDualGeometry(src: Geometry) {
  const tris = src.paths.filter((p) => p.closed && p.points.length === 3),
    edges = new Map<string, { a: Point; b: Point; owners: number[] }>();
  tris.forEach((p, ti) => {
    for (let i = 0; i < 3; i++) {
      const a = p.points[i],
        b = p.points[(i + 1) % 3],
        k = edgeKey(a, b),
        hit = edges.get(k);
      if (hit) hit.owners.push(ti);
      else edges.set(k, { a, b, owners: [ti] });
    }
  });
  const out: Polyline[] = [];
  for (const e of edges.values()) {
    if (e.owners.length === 2) {
      out.push({ points: [centroid(tris[e.owners[0]].points), centroid(tris[e.owners[1]].points)], closed: false });
    } else if (e.owners.length === 1) {
      const mid: Point = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
      out.push({ points: [centroid(tris[e.owners[0]].points), mid], closed: false });
    }
  }
  return geometry(out);
}
/** Triangulate possibly concave outlines, keeping faces inside the ring. */
export function polygonTriangulateGeometry(src: Geometry) {
  const out: Polyline[] = [];
  for (const path of src.paths) {
    if (!path.closed || path.points.length < 3) {
      out.push(path);
      continue;
    }
    const ring = ringPoints(path),
      ringUV = alignedUV(path)?.slice(0, ring.length),
      cUV = ringUV ? averageUV(ringUV) : undefined,
      entries = [...ring.map((pt, i) => ({ pt, uv: ringUV?.[i] })), { pt: centroid(ring), uv: cUV }],
      pts = entries.map((e) => e.pt);
    let made = 0;
    if (pts.length >= 3) {
      const del = Delaunator.from(pts);
      for (let i = 0; i < del.triangles.length; i += 3) {
        const triEntries = [entries[del.triangles[i]!], entries[del.triangles[i + 1]!], entries[del.triangles[i + 2]!]];
        if (triEntries.some((e) => !e?.pt)) continue;
        const tri = triEntries.map((e) => e!.pt);
        const tc = centroid(tri);
        if (pointInRing(tc[0], tc[1], ring)) {
          const triUV = triEntries.every((e) => e!.uv) ? triEntries.map((e) => e!.uv!) : undefined;
          out.push({ ...path, points: tri, uv: triUV, closed: true });
          made++;
        }
      }
    }
    if (!made) out.push(...triangulate(geometry([path])).paths);
  }
  return geometry(out);
}
/** A small cross marker at every triangle centroid. */
export function meshCentroidsGeometry(src: Geometry, size: number) {
  const s = Math.max(0.5, size) / 2;
  const out: Polyline[] = [];
  for (const path of src.paths) {
    if (path.points.length < 3) continue;
    const c = centroid(path.points),
      paint = path.paint ? { paint: path.paint } : {};
    out.push(
      { points: [[c[0] - s, c[1]], [c[0] + s, c[1]]], closed: false, ...paint },
      { points: [[c[0], c[1] - s], [c[0], c[1] + s]], closed: false, ...paint }
    );
  }
  return geometry(out.length ? out : src.paths);
}
/** Instances along a path, flipping every other stamp. */
export function instancesAlternatingGeometry(src: Geometry, along: Geometry, count: number, align: boolean) {
  const path = along.paths[0];
  if (!path) return geometry([]);
  const b = geoBounds(src),
    c: Point = [b.x + b.width / 2, b.y + b.height / 2],
    n = Math.round(clamp(count, 1, 512)),
    out: Polyline[] = [];
  for (let i = 0; i < n; i++) {
    const spot = pointAt(path, n === 1 ? 0 : i / (n - 1)),
      flip = i % 2 === 1 ? -1 : 1;
    for (const p of src.paths) {
      out.push({
        ...p,
        points: p.points.map(([x, y]): Point => {
          const q = rotate([(x - c[0]) * flip, y - c[1]], [0, 0], align ? spot.angle : 0);
          return [q[0] + spot.at[0], q[1] + spot.at[1]];
        }),
      });
    }
    if (out.length > 128) break;
  }
  return geometry(out);
}
/** Instances orbiting a centre, alternate stamps mirrored. */
export function mirroredRingGeometry(src: Geometry, count: number, radius: number, cx: number, cy: number) {
  const b = geoBounds(src),
    c: Point = [b.x + b.width / 2, b.y + b.height / 2],
    n = Math.round(clamp(count, 1, 512)),
    out: Polyline[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * Math.PI * 2) / n,
      at: Point = [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius],
      flip = i % 2 === 1 ? -1 : 1;
    for (const p of src.paths) {
      out.push({
        ...p,
        points: p.points.map(([x, y]): Point => {
          const q = rotate([(x - c[0]) * flip, y - c[1]], [0, 0], a);
          return [q[0] + at[0], q[1] + at[1]];
        }),
      });
    }
    if (out.length > 128) break;
  }
  return geometry(out);
}
/** Copies stepping away while shrinking toward the source centre: a tapered stack. */
export function instanceExtrudeGeometry(src: Geometry, copies: number, dx: number, dy: number, shrink: number) {
  const b = geoBounds(src),
    c: Point = [b.x + b.width / 2, b.y + b.height / 2],
    n = Math.round(clamp(copies, 0, 64)),
    out: Polyline[] = [...src.paths];
  for (let i = 1; i <= n; i++) {
    const k = Math.max(0.05, 1 - (shrink / 100) * i);
    for (const p of src.paths) {
      out.push({
        ...p,
        points: p.points.map(([x, y]): Point => [c[0] + dx * i + (x - c[0]) * k, c[1] + dy * i + (y - c[1]) * k]),
      });
    }
  }
  return geometry(out);
}
/** Draw one continuous line through every path, bridging between them. */
export function bridgePathsGeometry(src: Geometry) {
  const pts: Point[] = [];
  let paint: PathPaint | undefined;
  for (const path of src.paths) {
    if (!paint) paint = path.paint;
    const ring = path.closed ? ringPoints(path) : path.points;
    for (const p of ring) {
      const last = pts[pts.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
    }
  }
  return pts.length > 1 ? geometry([{ points: pts, closed: false, ...(paint ? { paint } : {}) }]) : src;
}
/** Extend open path ends along their tangents; negative trims inward. */
export function extendPathsGeometry(src: Geometry, amount: number) {
  if (!amount) return src;
  const shiftEnd = (end: Point, neighbour: Point, amt: number): Point => {
    const dx = end[0] - neighbour[0],
      dy = end[1] - neighbour[1],
      l = Math.hypot(dx, dy) || 1;
    return [end[0] + (dx / l) * amt, end[1] + (dy / l) * amt];
  };
  return geometry(
    src.paths.map((path) => {
      if (path.closed || path.points.length < 2) return path;
      const pts = [...path.points],
        first = pts[0],
        second = pts[1],
        last = pts[pts.length - 1],
        prev = pts[pts.length - 2],
        lenF = Math.hypot(first[0] - second[0], first[1] - second[1]),
        lenL = Math.hypot(last[0] - prev[0], last[1] - prev[1]);
      pts[0] =
        amount >= 0
          ? shiftEnd(first, second, amount)
          : shiftEnd(first, second, -Math.min(-amount, lenF * 0.9));
      pts[pts.length - 1] =
        amount >= 0 ? shiftEnd(last, prev, amount) : shiftEnd(last, prev, -Math.min(-amount, lenL * 0.9));
      return { ...path, points: pts };
    })
  );
}
/** Clip every path to a rectangle; runs outside are cut away. */
export function clipBoxGeometry(src: Geometry, x: number, y: number, width: number, height: number) {
  const x0 = x,
    y0 = y,
    x1 = x + width,
    y1 = y + height;
  const clipSeg = (a: Point, b: Point): [Point, Point, number, number] | null => {
    let t0 = 0,
      t1 = 1;
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      ps = [-dx, dx, -dy, dy],
      qs = [a[0] - x0, x1 - a[0], a[1] - y0, y1 - a[1]];
    for (let i = 0; i < 4; i++) {
      if (Math.abs(ps[i]) < 1e-12) {
        if (qs[i] < 0) return null;
      } else {
        const r = qs[i] / ps[i];
        if (ps[i] < 0) {
          if (r > t1) return null;
          t0 = Math.max(t0, r);
        } else {
          if (r < t0) return null;
          t1 = Math.min(t1, r);
        }
      }
    }
    return t1 < t0
      ? null
      : [
          [a[0] + dx * t0, a[1] + dy * t0],
          [a[0] + dx * t1, a[1] + dy * t1],
          t0,
          t1,
        ];
  };
  const out: Polyline[] = [];
  for (const path of src.paths) {
    const pts = path.points,
      uv = alignedUV(path),
      m = path.closed ? pts.length : pts.length - 1;
    let run: Point[] = [],
      runUV: Point[] = [];
    const flush = () => {
      if (run.length > 1) out.push({ ...path, closed: false, points: run, uv: uv ? runUV : undefined });
      run = [];
      runUV = [];
    };
    for (let i = 0; i < m; i++) {
      const seg = clipSeg(pts[i]!, pts[(i + 1) % pts.length]!);
      if (!seg) {
        flush();
        continue;
      }
      const lastPt = run[run.length - 1];
      if (lastPt && Math.hypot(lastPt[0] - seg[0][0], lastPt[1] - seg[0][1]) > 1e-6) flush();
      const ua = uv?.[i],
        ub = uv?.[(i + 1) % pts.length];
      if (!run.length) {
        run.push(seg[0]);
        if (ua && ub) runUV.push(lerpUV(ua, ub, seg[2]));
      }
      run.push(seg[1]);
      if (ua && ub) runUV.push(lerpUV(ua, ub, seg[3]));
    }
    flush();
  }
  return geometry(out.length ? out : src.paths);
}
/** Replace the stream with its bounding rectangle outline. */
export function boundsPathGeometry(src: Geometry, pad: number) {
  const b = geoBounds(src),
    paint = src.paths[0]?.paint;
  return geometry([
    {
      points: [
        [b.x - pad, b.y - pad],
        [b.x + b.width + pad, b.y - pad],
        [b.x + b.width + pad, b.y + b.height + pad],
        [b.x - pad, b.y + b.height + pad],
      ],
      closed: true,
      ...(paint ? { paint } : {}),
    },
  ]);
}
/** Lissajous parametric curve. */
export function lissajousGeometry(a: number, b: number, size: number, phase: number, cx: number, cy: number) {
  const pts: Point[] = [],
    ph = radians(phase),
    steps = 360;
  for (let i = 0; i <= steps; i++) {
    const t = (i * Math.PI * 2) / steps;
    pts.push([cx + size * Math.sin(a * t + ph), cy + size * Math.sin(b * t)]);
  }
  return geometry([{ points: pts, closed: false }]);
}
/** Rose (rhodonea) curve with the given petal count. */
export function roseGeometry(petals: number, radius: number, x: number, y: number) {
  const k = Math.max(0.5, petals),
    pts: Point[] = [],
    steps = 720;
  for (let i = 0; i <= steps; i++) {
    const t = (i * Math.PI * 2) / steps,
      r = radius * Math.cos(k * t);
    pts.push([x + r * Math.cos(t), y + r * Math.sin(t)]);
  }
  return geometry([{ points: pts, closed: true }]);
}
/** Seeded random walk polyline. */
export function randomWalkGeometry(steps: number, stepLength: number, spread: number, seed: number, x: number, y: number) {
  const rand = seedRand(Math.round(seed)),
    pts: Point[] = [[x, y]],
    n = Math.round(clamp(steps, 1, 2048));
  let px = x,
    py = y,
    ang = -Math.PI / 2;
  for (let i = 0; i < n; i++) {
    ang += (rand() * 2 - 1) * radians(spread);
    px += stepLength * Math.cos(ang);
    py += stepLength * Math.sin(ang);
    pts.push([px, py]);
  }
  return geometry([{ points: pts, closed: false }]);
}
