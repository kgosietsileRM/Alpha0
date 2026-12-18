import { clamp } from '@/model/math';
import type { Box, Point } from '@/model/types';
import type { Collider, Current, Effector, Inlet } from './fields';
import type { Geometry, Polyline } from './types';

/** Only the paths travel with a recipe. The spatial index stays out of the
 * project, the solver cache key and the frame's public signals. */
interface Segment {
  x: number;
  y: number;
  dx: number;
  dy: number;
  len2: number;
  extent: number;
  closed: boolean;
  radius: number;
}
interface Ring {
  path: Polyline;
  box: Box;
  bands: Segment[][];
}
interface Index {
  box: Box;
  rings: Ring[];
  edges: Segment[];
  open: boolean;
  length: number;
  padding: number;
  bins?: { size: number; side: number; cells: Segment[][] } | null;
}
const spatial = new WeakMap<Geometry, Index>();
export function pointBounds(points: Point[]): Box {
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const [x, y] of points) {
    l = Math.min(l, x);
    t = Math.min(t, y);
    r = Math.max(r, x);
    b = Math.max(b, y);
  }
  return points.length ? [l, t, r - l, b - t] : [0, 0, 0, 0];
}
function band(y: number, top: number, h: number, size: number) {
  return clamp(Math.floor(((y - top) / (h || 1)) * size), 0, size - 1);
}
function prepare(g: Geometry): Index {
  const cached = spatial.get(g);
  if (cached) return cached;
  const rings: Ring[] = [],
    edges: Segment[] = [];
  let length = 0,
    open = false,
    padding = 0;
  for (const path of g.paths) {
    const { points, closed } = path;
    const box = pointBounds(points);
    const bands = Array.from({ length: Math.min(64, Math.ceil(points.length / 12)) }, (): Segment[] => []);
    const radius = closed ? 0 : clamp((path.paint?.width ?? 2) / 2, 0.5, 2048);
    if (!closed) open = true;
    padding = Math.max(padding, radius);
    for (let i = 0; i < points.length - Number(!closed); i++) {
      const [x, y] = points[i],
        [u, v] = points[(i + 1) % points.length];
      const dx = u - x,
        dy = v - y,
        len2 = dx * dx + dy * dy;
      length += Math.sqrt(len2);
      const edge = { x, y, dx, dy, len2, closed, extent: length, radius };
      edges.push(edge);
      if (!closed || !dy) continue;
      const start = band(Math.min(y, v), box[1], box[3], bands.length),
        end = band(Math.max(y, v), box[1], box[3], bands.length);
      for (let k = start; k <= end; k++) bands[k].push(edge);
    }
    if (closed) rings.push({ path, box, bands });
  }
  const index = { box: pointBounds(g.paths.flatMap((p) => p.points)), rings, edges, length, open, padding };
  spatial.set(g, index);
  return index;
}
export const contourBounds = (g: Geometry) => prepare(g).box;
export function usable(g: Geometry) {
  return (
    g.paths.length > 0 &&
    g.paths.every((p) =>
      p.points.every(
        ([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.max(Math.abs(x), Math.abs(y)) <= 1e7
      )
    )
  );
}
export function closedContour(g: Geometry) {
  return (
    usable(g) &&
    g.paths.every((p) => p.closed && p.points.length >= 3) &&
    contourBounds(g)
      .slice(2)
      .every((v) => v > 1e-6)
  );
}
/** Use the same contiguous paint groups and fill rules as drawGeometry.
 * A collection of independent paths is a union, not an XOR. */
export function inside(g: Geometry, x: number, y: number) {
  const { rings } = prepare(g);
  let winding = 0;
  for (let i = 0; i < rings.length; i++) {
    const {
      box: [l, t, w, h],
      bands,
      path,
    } = rings[i];
    if (x >= l && y >= t && x <= l + w && y <= t + h) {
      for (const e of bands[band(y, t, h, bands.length)]) {
        if (e.y > y !== e.y + e.dy > y && x < e.x + ((y - e.y) * e.dx) / e.dy) winding += e.dy > 0 ? 1 : -1;
      }
    }
    const rule = path.paint?.fillRule;
    if (rule && rings[i + 1]?.path.paint === path.paint) continue;
    if (rule === 'evenodd' ? winding % 2 !== 0 : winding !== 0) return true;
    winding = 0;
  }
  return false;
}
// Curves can have thousands of edges. For small swept distances a padded
// cell contains every possible contact, in original path order. Long sweeps
// and projections back from the wrong side still use the full edge list.
function bins({ box: [x, y, w, h], edges }: Index) {
  const side = clamp(Math.ceil(Math.sqrt(edges.length)), 4, 32);
  const size = Math.max(w / side, h / side, 1);
  const cells = Array.from({ length: side * side }, (): Segment[] => []);
  let entries = 0;
  for (const e of edges) {
    const a = (e.x - x) / size,
      b = (e.y - y) / size;
    const c = a + e.dx / size,
      d = b + e.dy / size;
    const left = Math.max(0, Math.floor(Math.min(a, c)) - 1),
      right = Math.min(side - 1, Math.floor(Math.max(a, c)) + 1);
    const top = Math.max(0, Math.floor(Math.min(b, d)) - 1),
      bottom = Math.min(side - 1, Math.floor(Math.max(b, d)) + 1);
    entries += (1 + right - left) * (1 + bottom - top);
    if (entries > 32 * edges.length) return null;
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++) cells[row * side + col].push(e);
  }
  return { side, size, cells };
}
function nearby(index: Index, x: number, y: number, r: number) {
  if (index.edges.length <= 24) return index.edges;
  if (index.bins === undefined) index.bins = bins(index);
  if (!index.bins || r >= index.bins.size) return index.edges;
  const { side, size, cells } = index.bins;
  const i = clamp(Math.floor((x - index.box[0]) / size), 0, side - 1);
  const j = clamp(Math.floor((y - index.box[1]) / size), 0, side - 1);
  return cells[j * side + i];
}
function near(g: Geometry, x: number, y: number, margin: number, openOnly = false) {
  const index = prepare(g);
  for (const e of nearby(index, x, y, Math.max(index.padding, margin))) {
    if (openOnly && e.closed) continue;
    const dx = x - e.x,
      dy = y - e.y;
    const k = e.len2 ? clamp((e.dx * dx + e.dy * dy) / e.len2, 0, 1) : 0;
    if ((dx - k * e.dx) ** 2 + (dy - k * e.dy) ** 2 <= Math.max(e.radius, margin) ** 2) return true;
  }
  return false;
}
/** Exact closed-contour test for pin placement, including the edge itself.
 * Mesh density, stroke width, zoom and pointer hit tolerance do not expand it. */
export function canPin(g: Geometry, x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const {
    open,
    box: [l, t, w, h],
  } = prepare(g);
  return !open && x >= l && x <= l + w && y >= t && y <= t + h && (inside(g, x, y) || near(g, x, y, 1e-7));
}
export function covers(g: Geometry, x: number, y: number, cell = 0, outline = false) {
  const {
      open,
      padding,
      box: [l, t, w, h],
    } = prepare(g),
    r = Math.max(padding, cell);
  if (x < l - r || x > l + w + r || y < t - r || y > t + h + r) return false;
  if (outline) return near(g, x, y, cell);
  return inside(g, x, y) || ((open || cell > 0) && near(g, x, y, cell, !cell));
}
/** Seeded rejection sampling keeps an areal emitter uniform on concave shapes.
 * Thin/open paths use length-weighted edge selection with a bounded fallback. */
export function emitPoint(g: Geometry, outline: boolean, random: () => number): Point {
  const {
    box: [l, t, w, h],
    rings,
    edges,
    length,
  } = prepare(g);
  if (!outline && rings.length && w > 0 && h > 0) {
    for (let i = 0; i < 48; i++) {
      const x = l + w * random(),
        y = t + h * random();
      if (inside(g, x, y)) return [x, y];
    }
  }
  const along = random() * length;
  let lo = 0,
    hi = edges.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (edges[m].extent < along) lo = m + 1;
    else hi = m;
  }
  const e = edges[lo];
  if (!e) return [0, 0];
  const u = e.len2 ? 1 - (e.extent - along) / Math.sqrt(e.len2) : 0;
  return [e.x + e.dx * u, e.y + e.dy * u];
}

/** A cache key must distinguish a compound hole from two independently
 * painted rings, even when the serialized colors and vertices are identical.
 * Conversely a fill color change never alters the physics of a solid. */
export function fieldKey(field: Effector | Current | Inlet) {
  if (!('contour' in field) || !field.contour) return field;
  let previous: Polyline['paint'];
  const contour = field.contour.paths.map(({ points, closed, paint }) => {
    if (!closed) return [false, points, paint?.width];
    const shared = !!paint?.fillRule && previous === paint;
    previous = paint;
    return [true, points, paint?.fillRule, shared];
  });
  return { ...field, contour };
}

export function contourCollider(
  contour: Geometry,
  bounds: boolean,
  bounce = 0.48,
  friction = 0.12
): Collider {
  const [l, t, width, height] = contourBounds(contour);
  return {
    kind: 'collider',
    shape: bounds ? 'Bounds' : 'Contour',
    contour,
    x: l + width / 2,
    y: t + height / 2,
    width,
    height,
    bounce,
    friction,
  };
}
type Resolve = (nx: number, ny: number, depth: number) => boolean;
/** Project against the nearest edge. A swept segment catches fast points
 * that would otherwise jump through a thin wall between simulation ticks. */
export function contact(
  c: Collider,
  x: number,
  y: number,
  r: number,
  ox: number,
  oy: number,
  resolve: Resolve
) {
  const g = c.contour!,
    bounds = c.shape === 'Bounds';
  const index = prepare(g);
  const {
    box: [l, t, w, h],
    padding,
  } = index;
  const margin = r + padding;
  if (
    !bounds &&
    (Math.max(x, ox) < l - margin ||
      Math.min(x, ox) > l + w + margin ||
      Math.max(y, oy) < t - margin ||
      Math.min(y, oy) > t + h + margin)
  )
    return false;
  const forbidden = inside(g, x, y) !== bounds;
  let closest = Infinity,
    dx = 0,
    dy = 0,
    hit: Segment | undefined;
  let first = Infinity,
    crossed: Segment | undefined;
  const mx = x - ox,
    my = y - oy;
  const edges = forbidden ? index.edges : nearby(index, x, y, margin + Math.max(Math.abs(mx), Math.abs(my)));
  for (const e of edges) {
    const a = x - e.x,
      b = y - e.y;
    const u = e.len2 ? clamp((e.dx * a + e.dy * b) / e.len2, 0, 1) : 0;
    const px = a - u * e.dx,
      py = b - u * e.dy;
    const d = px * px + py * py;
    if (d < closest) {
      closest = d;
      dx = px;
      dy = py;
      hit = e;
    }
    const denom = mx * e.dy - my * e.dx;
    if (Math.abs(denom) < 1e-10) continue;
    const s = (e.dx * (oy - e.y) - e.dy * (ox - e.x)) / denom;
    if (s < 1e-8 || s > 1 || s >= first) continue;
    const v = (mx * (oy - e.y) - my * (ox - e.x)) / denom;
    if (v >= 0 && v <= 1) {
      first = s;
      crossed = e;
    }
  }
  if (crossed && inside(g, ox, oy) === bounds) {
    const d = Math.sqrt(crossed.len2),
      nx = crossed.dy / d,
      ny = -crossed.dx / d;
    const dot = nx * mx + ny * my,
      sign = dot > 0 ? -1 : 1;
    return resolve(nx * sign, ny * sign, r + crossed.radius + Math.abs(dot) * (1 - first));
  }
  if (!hit) return false;
  const dist = Math.sqrt(closest),
    depth = r + hit.radius + (forbidden ? dist : -dist);
  if (depth < 0) return false;
  if (dist > 1e-8) {
    const s = (forbidden ? -1 : 1) / dist;
    return resolve(dx * s, dy * s, depth);
  }
  const d = Math.sqrt(hit.len2),
    nx = d ? hit.dy / d : 0,
    ny = d ? -hit.dx / d : -1;
  const flip = hit.closed ? inside(g, x + nx * 1e-5, y + ny * 1e-5) !== bounds : nx * mx + ny * my > 0;
  return resolve(flip ? -nx : nx, flip ? -ny : ny, depth);
}
