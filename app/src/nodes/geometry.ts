import { pathsFor } from '@/ink/figures';
import { flatten } from '@/ink/curves';
import { clamp, mix } from '@/model/math';
import { preceding } from '@/model/tracks';
import type { Layer, Point } from '@/model/types';
import type { Geometry, PathPaint, Polyline } from './types';

export const TAU = 2 * Math.PI;
export const radians = (degrees: number) => (degrees * Math.PI) / 180;
export const pathLimit = 128,
  pointLimit = 8192;
/** What bounding dropped, reported to the active listener (if any) so the
 * evaluation layer can surface it as a node diagnostic instead of keeping
 * the truncation silent (plan 2A). */
export interface GeometryLimit {
  requestedPaths: number;
  requestedPoints: number;
  keptPaths: number;
  keptPoints: number;
  cutContours: number;
}
/** evaluateGraph registers a listener per node; geometry built elsewhere
 * (tools, thumbnails) has no listener and simply bounds as before. */
export let geometryLimitListener: ((limit: GeometryLimit) => void) | undefined;
export const setGeometryLimitListener = (fn: ((limit: GeometryLimit) => void) | undefined) => {
  geometryLimitListener = fn;
};
export const geometry = (paths: Polyline[] = []): Geometry => {
  let budget = pointLimit;
  const bounded: Polyline[] = [];
  const requestedPaths = paths.reduce((n, p) => n + (p.points.length >= 1 ? 1 : 0), 0);
  const requestedPoints = paths.reduce((n, p) => n + (p.points.length >= 1 ? p.points.length : 0), 0);
  let cutContours = 0;
  for (const path of paths) {
    // A single point is a valid path (the smallest geometry unit); only
    // empty paths are dropped. Attributes slice alongside their points.
    if (path.points.length < 1) continue;
    if (bounded.length >= pathLimit || budget < 1) break;
    if (path.points.length > budget) cutContours++;
    const points = path.points.length > budget ? path.points.slice(0, budget) : path.points;
    bounded.push({
      ...path,
      // Misaligned UVs (points rewritten wholesale downstream) are dropped
      // rather than trusted; aligned UVs slice with their points.
      ...(path.uv && path.uv.length === path.points.length
        ? { uv: path.uv.length > points.length ? path.uv.slice(0, points.length) : path.uv }
        : { uv: undefined }),
      points,
      ...(path.attributes ? { attributes: path.attributes.slice(0, points.length) } : {}),
      ...(path.edgeAttributes
        ? {
            edgeAttributes: path.edgeAttributes.slice(
              0,
              path.closed ? points.length : Math.max(0, points.length - 1)
            ),
          }
        : {}),
    });
    budget -= points.length;
  }
  const keptPoints = pointLimit - budget;
  if (bounded.length < requestedPaths || keptPoints < requestedPoints)
    geometryLimitListener?.({
      requestedPaths,
      requestedPoints,
      keptPaths: bounded.length,
      keptPoints,
      cutContours,
    });
  return { type: 'geometry', paths: bounded };
};
export const line = (points: Point[], closed = true) => geometry([{ points, closed }]);
export function radial(
  kind: 'ellipse' | 'spiral' | 'polygon',
  a: number,
  b: number,
  n: number,
  rotation = 0
) {
  const spiral = kind === 'spiral',
    star = kind === 'polygon' && b !== 100;
  const count = Math.round(clamp(n, 3, 512)) * (star ? 2 : 1);
  return line(
    Array.from({ length: count + Number(spiral) }, (_, i): Point => {
      const t = i / count,
        theta = TAU * t * (spiral ? b : 1) + radians(rotation);
      const r = (spiral ? t : star && i % 2 ? b / 100 : 1) * a;
      return [Math.sin(theta) * r, -Math.cos(theta) * (kind === 'ellipse' ? b : r)];
    }),
    !spiral
  );
}
export function rectangle(w: number, h: number) {
  return line([
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ]);
}
/** Tangent circular fillets, sampled into real vertices so sampling, volumes and
 * Set Path see the same curves as the canvas. Never round an open endpoint. */
export function roundCorners(
  points: Point[],
  closed: boolean,
  radius: number,
  steps: number,
): Point[] {
  const count = points.length;
  if (radius <= 0 || steps < 1 || count < 3) {
    const result = points.map((p) => [p[0], p[1]] as Point);
    // Synchronous ownership (node-plan 1B): `result` is published into
    // cached geometry on return — never refilled asynchronously.
    return result;
  }
  const rounded: Point[] = [];
  const add = (p: Point) => {
    const prev = rounded.at(-1);
    if (!prev || Math.hypot(prev[0] - p[0], prev[1] - p[1]) > 1e-7) rounded.push(p);
  };
  for (let i = 0; i < count; i++) {
    const p = points[i];
    if (!closed && (!i || i === count - 1)) {
      add(p);
      continue;
    }
    const before = points[(i + count - 1) % count],
      after = points[(i + 1) % count];
    const dx = p[0] - before[0],
      dy = p[1] - before[1],
      ex = after[0] - p[0],
      ey = after[1] - p[1];
    const a = Math.hypot(dx, dy),
      b = Math.hypot(ex, ey);
    const turn = Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey);
    if (a < 1e-7 || b < 1e-7 || Math.abs(turn) < 1e-6 || Math.abs(turn) > Math.PI - 1e-6) {
      add(p);
      continue;
    }
    const tangent = Math.tan(Math.abs(turn) / 2);
    const reach = Math.min(radius * tangent, a / 2, b / 2),
      r = reach / tangent;
    const start: Point = [p[0] - (dx * reach) / a, p[1] - (dy * reach) / a];
    const sign = Math.sign(turn),
      cx = start[0] - (sign * dy * r) / a,
      cy = start[1] + (sign * dx * r) / a;
    const angle = Math.atan2(start[1] - cy, start[0] - cx);
    add(start);
    for (let k = 1; k < steps; k++) {
      const t = angle + (turn * k) / steps;
      add([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
    add([p[0] + (ex * reach) / b, p[1] + (ey * reach) / b]);
  }
  if (
    closed &&
    rounded.length > 2 &&
    Math.hypot(rounded[0][0] - rounded.at(-1)![0], rounded[0][1] - rounded.at(-1)![1]) < 1e-7
  )
    rounded.pop();
  const result = rounded.length >= 2 ? rounded : points.map((p) => [p[0], p[1]] as Point);
  return result;
}
export function fromLayer(l: Layer, source: string, f: number, read: (key: string) => number) {
  if (source === 'Motion path') return line(l.path ?? [], false);
  const opacity = clamp(read('opacity') / 100, 0, 1);
  if (source === 'Drawing') {
    const d = l.cels && preceding(l.cels, f)?.d;
    const strokes = d ? l.drawings?.[d]?.strokes : undefined;
    return geometry(
      (strokes || [])
        .filter((s) => !s.eraser)
        .flatMap((s): Polyline[] => {
          const paint = { stroke: s.color, width: s.w, strokeOpacity: clamp(s.alpha ?? 1, 0, 1), opacity };
          if (s.art)
            return pathsFor(s.art).map((p) => ({
              closed: p.closed,
              points: flatten(p),
              paint: {
                ...paint,
                stroke: s.w ? s.color : undefined,
                fill: p.closed ? (s.art?.fill ?? s.art?.paint?.first) : undefined,
                fillOpacity: paint.strokeOpacity,
                // Gradient/pattern artwork keeps its pigment as geometry
                // paint (world-space, like the ink renderer) instead of
                // flattening to the fallback colour at the layer boundary.
                ...(s.art?.paint ? { pigment: s.art.paint } : {}),
              },
            }));
          return [{ closed: false, points: s.pts.length === 1 ? [s.pts[0], s.pts[0]] : s.pts, paint }];
        })
    );
  }
  const src = layerOutline(l, source, read);
  if (!src.paths.length) return src;
  const fill = l.fill || '#ff784a',
    width = read('stroke');
  const paint: PathPaint =
    source === 'First mask'
      ? { fill: '#ffffff', opacity: clamp(read(l.masks[0].id + 'op') / 100, 0, 1) }
      : {
          fill: l.noFill || l.guide ? undefined : fill,
          stroke: l.guide ? fill : width > 0 ? l.strokeColor || '#100e20' : undefined,
          width: l.guide ? width || 3 : width,
          dash: l.guide ? 12 : 0,
          gap: 8,
          join: 'miter',
          cap: 'butt',
          opacity,
        };
  return geometry(src.paths.map((p) => ({ ...p, paint })));
}
function layerOutline(l: Layer, source: string, read: (key: string) => number) {
  const mask = source === 'First mask' ? l.masks[0] : undefined;
  if (source === 'First mask' && !mask) return geometry();
  const w = read(mask ? mask.id + 'w' : 'width'),
    h = read(mask ? mask.id + 'h' : 'height');
  const shape = mask?.kind ?? l.shape;
  const points = mask ? mask.points : l.points;
  const position = (g: Geometry) =>
    mask ? transformGeometry(g, read(mask.id + 'x'), read(mask.id + 'y'), read(mask.id + 'rot'), 1) : g;
  if (points?.length) {
    const target = mask ? mask.morphTo : l.morphTo,
      u = target ? read((mask?.id ?? '') + 'morph') * 0.01 : 0;
    return position(
      line(
        points.map(([x, y], i) => {
          const to = target?.[i];
          return [mix(x, to?.[0] ?? x, u) * w, mix(y, to?.[1] ?? y, u) * h];
        })
      )
    );
  }
  if (shape === 'Ellipse') return position(radial('ellipse', w / 2, h / 2, 64));
  if (shape === 'Star' || shape === 'Triangle') {
    const g = radial('polygon', w / 2, shape === 'Star' ? 44 : 100, shape === 'Star' ? 5 : 3);
    for (const p of g.paths[0].points) p[1] *= h / (w || 1);
    return position(g);
  }
  const rect = rectangle(w, h);
  if (!mask && read('round') > 0) return line(roundCorners(rect.paths[0].points, true, read('round'), 10));
  return position(rect);
}
/** A geometric change should carry the fill coordinates too. Reusing a
 * single mapped paint per source keeps compound contours (holes) together. */
export function mapping(fn: (p: Point) => Point) {
  const paints = new Map<PathPaint, PathPaint>();
  return (p: Polyline): Polyline => {
    const points = p.points.map((v) => fn(v)),
      paint = p.paint,
      a = paint?.pigment;
    if (!paint || !a) return { ...p, points };
    let ink = paints.get(paint);
    if (!ink) {
      const safe = (v: Point) => {
        const u = fn(v);
        return u.every(Number.isFinite) ? u : v;
      };
      ink = {
        ...paint,
        pigment: { ...a, a: safe(a.a), b: safe(a.b), nodes: a.nodes?.map((n) => ({ ...n, p: safe(n.p) })) },
      };
      paints.set(paint, ink);
    }
    return { ...p, points, paint: ink };
  };
}
export function transformGeometry(
  src: Geometry,
  x: number,
  y: number,
  degrees: number,
  scale: number,
  copies?: number
) {
  const paths: Polyline[] = [];
  let pointsLeft = pointLimit;
  const iterations = Math.round(clamp(copies ?? 1, 0, pathLimit));
  // The request as asked, before the work clamp above: copies past the
  // path cap are dropped by that clamp, not by the loop, so the loop's own
  // early return would never see the loss. Report the true totals (2A).
  const requestedCopies = Math.round(clamp(copies ?? 1, 0, 1_000_000));
  const srcPoints = src.paths.reduce((n, p) => n + p.points.length, 0);
  const reportDropped = () =>
    geometryLimitListener?.({
      requestedPaths: requestedCopies * src.paths.length,
      requestedPoints: requestedCopies * srcPoints,
      keptPaths: paths.length,
      keptPoints: pointLimit - pointsLeft,
      cutContours: 0,
    });
  for (let i = 0; i < iterations; i++) {
    const step = copies == null ? 1 : i;
    const k = clamp(scale, -100, 100) ** step;
    const co = Math.cos(radians(degrees * step)) * k,
      si = Math.sin(radians(degrees * step)) * k;
    if (!Number.isFinite(k) || Math.abs(k) > 1e5) break;
    const transform = mapping(([u, v]) => [u * co - v * si + x * step, u * si + v * co + y * step]);
    for (const path of src.paths) {
      if (paths.length >= pathLimit || pointsLeft < path.points.length) {
        // Remaining copies are dropped here, before geometry() can see them:
        // report the full request so the loss is diagnosable (plan 2A).
        reportDropped();
        return geometry(paths);
      }
      pointsLeft -= path.points.length;
      paths.push(transform(path));
    }
  }
  if (requestedCopies * src.paths.length > paths.length || requestedCopies * srcPoints > pointLimit - pointsLeft)
    reportDropped();
  return geometry(paths);
}
export function samplePath(src: Geometry, t: number) {
  const path = src.paths[0];
  if (!path) return { x: 0, y: 0, length: 0, angle: 0 };
  const points = path.closed ? [...path.points, path.points[0]] : path.points;
  const lengths = [0];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    lengths.push(length);
  }
  const dist = clamp(t, 0, 1) * length;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < dist) i++;
  const [x, y] = points[i - 1],
    [u, v] = points[i];
  const part = (dist - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
  return {
    x: mix(x, u, part),
    y: mix(y, v, part),
    length,
    angle: (Math.atan2(v - y, u - x) * 180) / Math.PI,
  };
}

/** Motion paths use the editor's per-segment progress convention. The same
 * offsets are sampled for rendering and for baking editable motion channels. */
export function motionAt(points: Point[] | undefined, progress: number, orient = false) {
  if (!points || points.length < 2) return { motionX: 0, motionY: 0, motionAngle: 0 };
  const u = clamp(progress / 100, 0, 1) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(u)),
    a = points[i],
    b = points[i + 1];
  return {
    motionX: mix(a[0], b[0], u - i),
    motionY: mix(a[1], b[1], u - i),
    motionAngle: orient ? (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI : 0,
  };
}
