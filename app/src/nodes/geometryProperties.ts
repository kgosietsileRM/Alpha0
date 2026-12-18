import { clamp, mix, mod } from '@/model/math';
import type { Point } from '@/model/types';
import { paintNumber } from './appearance';
import { geometry, mapping, pointLimit, radians, roundCorners } from './geometry';
import type { NumericInput } from './signals';
import type { Geometry, GraphNode, Polyline } from './types';

/** A length index shares its search between trim endpoints and resampling.
 * Each closed contour includes its closing segment exactly once. */
function measure(points: Point[], closed: boolean) {
  const line = closed ? [...points, points[0]] : points;
  const distances = [0];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i];
    distances.push(distances[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = distances.at(-1)!;
  function at(d: number): Point {
    if (d <= 0) return line[0];
    if (d >= length) return line.at(-1)!;
    let a = 0,
      b = line.length - 1;
    while (b - a > 1) {
      const mid = (a + b) >> 1;
      if (distances[mid] < d) a = mid;
      else b = mid;
    }
    const t = (d - distances[a]) / (distances[b] - distances[a] || 1);
    return [mix(line[a][0], line[b][0], t), mix(line[a][1], line[b][1], t)];
  }
  return { length, distances, at };
}

/** A closed trim may straddle the path seam. Open paths never acquire a
 * spurious line from their end to their start. An empty interval emits nothing. */
function trim(
  points: Point[],
  closed: boolean,
  start: number,
  end: number,
  offset: number
): Polyline | undefined {
  let from: number, span: number;
  if (closed) {
    from = mod(start + offset, 1);
    span = end < start ? end - start + 1 : end - start;
  } else {
    from = clamp(start + offset, 0, 1);
    span = clamp(end + offset, 0, 1) - from;
  }
  if (span <= 1e-10) return;
  if (!from && span === 1) return { points, closed };
  const { length, distances, at } = measure(points, closed);
  if (!length) return;
  const a = from * length,
    b = (from + span) * length;
  const result = [at(a)];
  const full = closed && span === 1;
  const epsilon = 1e-10 * length;
  // Preserve every corner strictly inside the interval, not just the ends.
  for (let cycle = 0; cycle <= (b > length ? 1 : 0); cycle++) {
    for (let j = 0; j < points.length; j++) {
      const d = distances[j] + cycle * length;
      if (d > a + epsilon && d < b - epsilon) result.push(points[j]);
    }
  }
  if (!full) result.push(at(b > length && closed ? b - length : b));
  return { points: result, closed: full };
}
function resample(path: Polyline, count: number) {
  const { length, at } = measure(path.points, path.closed);
  const steps = path.closed ? count : count - 1;
  return Array.from({ length: count }, (_, i) => at((i / steps) * length));
}

/** Dimensions and pivot use one bounding box for the whole stream, so drawing
 * strokes, joined shapes and particle systems keep their relative positions. */
function transform(src: Geometry, config: GraphNode['values'], x: NumericInput) {
  const tx = x('x'),
    ty = x('y'),
    placed = config.position === 'Place pivot';
  const w = x('sizeX'),
    h = x('sizeY');
  const s = x('scale', 100) / 100,
    sx = (s * x('scaleX', 100)) / 100,
    sy = (s * x('scaleY', 100)) / 100;
  const angle = radians(x('rotation'));
  if (!placed && !tx && !ty && w <= 0 && h <= 0 && sx === 1 && sy === 1 && !angle) return src;
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const path of src.paths)
    for (const [px, py] of path.points) {
      left = Math.min(left, px);
      top = Math.min(top, py);
      right = Math.max(right, px);
      bottom = Math.max(bottom, py);
    }
  const width = right - left,
    height = bottom - top;
  const px = left + (width * x('pivotX', 50)) / 100,
    py = top + (height * x('pivotY', 50)) / 100;
  const dx = tx + (placed ? 0 : px),
    dy = ty + (placed ? 0 : py);
  const kx = clamp(sx * (w > 0 && width > 0 ? w / width : 1), -1e5, 1e5);
  const ky = clamp(sy * (h > 0 && height > 0 ? h / height : 1), -1e5, 1e5);
  const co = Math.cos(angle),
    si = Math.sin(angle);
  return geometry(
    src.paths.map(
      mapping(([u, v]) => {
        const a = (u - px) * kx,
          b = (v - py) * ky;
        return [clamp(dx + a * co - b * si, -1e8, 1e8), clamp(dy + a * si + b * co, -1e8, 1e8)];
      })
    )
  );
}

/** Operate on actual vertices, not just a canvas transform. Downstream path,
 * volume and numeric nodes therefore read exactly the geometry being drawn. */
export function editGeometry(src: Geometry, n: GraphNode, x: NumericInput): Geometry {
  if (!src.paths.length) return src;
  const config = n.values;
  const shaped = transform(src, config, x);
  const radius = paintNumber('round', x('round')),
    steps = paintNumber('steps', x('steps', 6));
  const start = paintNumber('start', x('start')) / 100,
    end = paintNumber('end', x('end', 100)) / 100,
    offset = x('offset') / 100;
  const reverse = config.direction === 'Reverse',
    closure = config.closure;
  const count = clamp(Math.round(x('resample')), 0, Math.floor(pointLimit / shaped.paths.length));
  if (!reverse && !radius && !start && end === 1 && !offset && !count && (!closure || closure === 'Keep'))
    return shaped;
  const total = shaped.paths.reduce((sum, p) => sum + p.points.length, 0);
  const result: Polyline[] = [];
  for (const p of shaped.paths) {
    const closed = closure === 'Closed' || (closure !== 'Open' && p.closed);
    let points = p.points;
    if (reverse) points = closed ? [points[0], ...points.slice(1).reverse()] : [...points].reverse();
    // Reserve each path's share before adding corners. Even a dense array
    // should not lose its last few shapes to the first path's subdivisions.
    const budget = Math.floor((pointLimit * p.points.length) / total);
    if (radius)
      points = roundCorners(points, closed, radius, Math.min(steps, Math.floor(budget / points.length) - 1));
    const section = trim(points, closed, start, end, offset);
    if (!section) continue;
    const size = count ? Math.max(section.closed ? 3 : 2, count) : Math.min(budget, section.points.length);
    result.push({
      ...p,
      closed: section.closed,
      points: count || size < section.points.length ? resample(section, size) : section.points,
    });
  }
  return geometry(result);
}
