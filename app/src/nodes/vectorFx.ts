import { clamp, mix, seedRand } from '@/model/math';
import type { Point } from '@/model/types';
import { fractal } from './fields';
import { geometry, mapping, radians } from './geometry';
import type { Geometry, Polyline } from './types';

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
        out: Point[] = [];
      const seg = (a: Point, b: Point) => {
        out.push([(3 * a[0] + b[0]) / 4, (3 * a[1] + b[1]) / 4], [(a[0] + 3 * b[0]) / 4, (a[1] + 3 * b[1]) / 4]);
      };
      const n = path.closed ? pts.length : pts.length - 1;
      if (path.closed && pts.length > 2) for (let i = 0; i < n; i++) seg(pts[i], pts[(i + 1) % pts.length]);
      else {
        out.push(pts[0]);
        for (let i = 0; i < n; i++) seg(pts[i], pts[i + 1]);
        out.push(pts.at(-1)!);
      }
      return { ...path, points: out.length > 1 ? out : pts };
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
      const points = path.points.filter((_, i) => keep[i]);
      return { ...path, points: points.length > 1 ? points : path.points };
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
      const steps = path.closed ? n : n - 1;
      return { ...path, points: Array.from({ length: n }, (_, i) => at((i / steps) * length)) };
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
        points = [at(lo)];
      const line = path.closed ? [...path.points, path.points[0]] : path.points;
      let acc = 0;
      for (let i = 1; i < line.length; i++) {
        acc += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
        if (acc > lo + 1e-9 && acc < hi - 1e-9) points.push(line[i]);
      }
      points.push(at(hi));
      return [{ ...path, closed: path.closed && a === 0 && b === 1, points }];
    })
  );
}
export const reverseGeometry = (src: Geometry) =>
  geometry(src.paths.map((p) => ({ ...p, points: [...p.points].reverse() })));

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
    const c = centroid(path.points);
    for (let i = 0; i < path.points.length; i++)
      soup.push({
        closed: true,
        points: [c, path.points[i], path.points[(i + 1) % path.points.length]],
        ...(path.paint ? { paint: path.paint } : {}),
      });
  }
  return geometry(soup);
}
