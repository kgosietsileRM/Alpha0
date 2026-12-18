import Constrainautor from '@kninnug/constrainautor';
import Delaunator from 'delaunator';
import { clamp } from '@/model/math';
import type { Box, Point } from '@/model/types';
import { canPin, closedContour, contourBounds, inside, pointBounds } from './contours';
import type { DynamicsContext } from './fields';
import { pathLimit, rectangle } from './geometry';
import type { Geometry, Setting } from './types';

type Edge = [number, number, number];
export interface Topology {
  contour: Geometry;
  box: Box;
  rest: Point[];
  faces: number[];
  fixed: Set<number>;
  ignored: number[];
  outlines: number[][];
  lines: number[][];
  links: Edge[];
}
export const meshSide = (n: number) => clamp(Math.round(n), 2, 32);
export const passes = (n: number) => clamp(Math.round(n), 1, 10);
export const atPin = ([x, y, w, h]: Box, [u, v]: Point): Point => [x + u * w, y + v * h];
export function pinAt(g: Geometry, x: number, y: number): Point | undefined {
  if (!canPin(g, x, y)) return;
  const [l, t, w, h] = contourBounds(g);
  if (w <= 0 || h <= 0) return;
  return [clamp((x - l) / w, 0, 1), clamp((y - t) / h, 0, 1)];
}
function axial(g: Geometry) {
  const points = g.paths[0].points;
  return (
    g.paths.length === 1 &&
    points.length === 4 &&
    points.every(([x, y], i) => {
      const [u, v] = points[(i + 1) % 4];
      return (x === u) !== (y === v);
    })
  );
}
/** Keep the regular warp/weft grid (and original order of constraints) for
 * rectangular panels. Its triangles are also the artwork's texture atlas. */
function panel(m: Topology, cols: number, rows: number, shear: number, pins: Setting) {
  const {
    box: [l, t, w, h],
    lines,
    faces,
    rest,
    links,
    fixed,
  } = m;
  for (let j = 0; j < rows; j++) {
    const row: number[] = [];
    for (let i = 0; i < cols; i++) {
      const id = j * cols + i;
      rest.push([(i / (cols - 1) - 0.5) * w + (l + w / 2), (j / (rows - 1) - 0.5) * h + (t + h / 2)]);
      if (
        pins === 'Left edge'
          ? !i
          : pins === 'Top edge'
            ? !j
            : pins === 'Top corners' && !j && (!i || i === cols - 1)
      )
        fixed.add(id);
      if (i) links.push([id - 1, id, 1]);
      if (j) links.push([id - cols, id, 1]);
      if (i && j) {
        links.push([id - cols - 1, id, shear], [id - cols, id - 1, shear]);
        faces.push(id - cols - 1, id - cols, id, id - cols - 1, id, id - 1);
      }
      row.push(id);
    }
    lines.push(row);
  }
  for (let i = 0; i < cols; i++) lines.push(Array.from({ length: rows }, (_, j) => j * cols + i));
  m.outlines.push([
    ...lines[0],
    ...lines[rows + cols - 1].slice(1),
    ...lines[rows - 1].slice(0, -1).reverse(),
    ...lines[rows].slice(1, -1).reverse(),
  ]);
}
/** Stitch edges into trails instead of silently dropping everything after
 * 128 segments. For a dense mesh, a depth-first walk retraces existing edges
 * within one stroke; it never adds a shortcut through a hole. */
export function threads(rest: Point[], edges: Edge[]) {
  const around = rest.map(() => new Set<number>());
  const connect = () => {
    for (const [a, b] of edges) {
      around[a].add(b);
      around[b].add(a);
    }
  };
  const cut = (a: number, b: number) => {
    around[a].delete(b);
    around[b].delete(a);
  };
  connect();
  const lines: number[][] = [];
  for (const odd of [true, false]) {
    for (let i = 0; i < around.length; i++) {
      while (around[i].size && (!odd || around[i].size % 2)) {
        const line = [i];
        let prev = i,
          id = i;
        while (around[id].size) {
          let best = -Infinity,
            next = -1;
          const [x, y] = rest[id];
          for (const j of around[id]) {
            const dx = rest[j][0] - x,
              dy = rest[j][1] - y;
            const score =
              (dx * (x - rest[prev][0]) + dy * (y - rest[prev][1])) / (Math.sqrt(dx * dx + dy * dy) || 1);
            if (score > best) {
              best = score;
              next = j;
            }
          }
          cut(id, next);
          line.push(next);
          prev = id;
          id = next;
        }
        lines.push(line);
      }
    }
  }
  if (lines.length <= pathLimit) return lines;
  connect();
  const walks: number[][] = [];
  for (let i = 0; i < around.length; i++) {
    if (!around[i].size) continue;
    const line = [i],
      stack = [i];
    while (stack.length) {
      const id = stack.at(-1)!;
      const next = around[id].values().next().value;
      if (next === undefined) stack.pop();
      else {
        cut(id, next);
        stack.push(next);
      }
      if (stack.length) line.push(stack.at(-1)!);
    }
    walks.push(line);
  }
  return walks;
}
function automatic(m: Topology, loop: number[], mode: Setting, cols: number, rows: number) {
  const [x, y, w, h] = pointBounds(loop.map((i) => m.rest[i]));
  if (mode === 'Top edge' || mode === 'Left edge') {
    for (const i of loop) {
      const p = m.rest[i];
      if (mode === 'Top edge' ? p[1] - y < (h * 0.5) / (rows - 1) : p[0] - x < (w * 0.5) / (cols - 1))
        m.fixed.add(i);
    }
  } else if (mode === 'Top corners') {
    for (const side of [x, x + w]) {
      let best = Infinity,
        at = loop[0];
      for (const i of loop) {
        const [u, v] = m.rest[i];
        const d = ((u - side) / w) ** 2 + ((v - y) / h) ** 2;
        if (d < best) {
          at = i;
          best = d;
        }
      }
      m.fixed.add(at);
    }
  }
}
const tooDense = 'Use a simpler cloth contour or lower Mesh rows and columns (1,280 vertices max)';
const invalid = 'Use closed, non-intersecting contours for Cloth';
/** Boundary and pin positions are actual vertices, not a mask laid over a
 * rectangular simulation. Constraint edges preserve concavities and cutouts. */
function triangulate(m: Topology, cols: number, rows: number, shear: number, mode: Setting, pins: Point[]) {
  const { rest, contour, links, faces, box, fixed } = m;
  const [l, t, w, h] = box;
  const stepX = w / (cols - 1),
    stepY = h / (rows - 1);
  const eps = Math.min(stepX, stepY) * 1e-6;
  const cuts: [number, number][] = [];
  const unique = new Map<string, number>();
  function add(p: Point) {
    const key = Math.round((p[0] - l) / eps) + ':' + Math.round((p[1] - t) / eps);
    const hit = unique.get(key);
    if (hit !== undefined) return hit;
    const id = rest.length;
    if (id >= 1280) throw Error(tooDense);
    rest.push(p);
    unique.set(key, id);
    return id;
  }
  const custom = mode === 'Custom' ? pins.map((p) => atPin(box, p)) : [];
  for (const [index, [x, y]] of custom.entries()) {
    if (!canPin(contour, x, y)) m.ignored.push(index);
    else fixed.add(add([x, y]));
  }
  for (const path of contour.paths) {
    const loop: number[] = [],
      pts = path.points;
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i],
        [u, v] = pts[(i + 1) % pts.length];
      const dx = u - x,
        dy = v - y,
        d2 = dx * dx + dy * dy;
      if (d2 <= eps * eps) continue;
      const count = Math.max(1, Math.ceil(Math.max(Math.abs(dx) / stepX, Math.abs(dy) / stepY) - 1e-7));
      const parts = Array.from({ length: count }, (_, k) => k / count);
      // Split a boundary edge if the user pinned a point on it.
      for (const id of fixed) {
        if (mode !== 'Custom') break;
        const [a, b] = rest[id],
          k = ((a - x) * dx + (b - y) * dy) / d2;
        if (k > 0 && k < 1 && (x + k * dx - a) ** 2 + (y + k * dy - b) ** 2 <= eps ** 2) parts.push(k);
      }
      parts.sort((a, b) => a - b);
      for (const k of parts) {
        const id = add([x + k * dx, y + k * dy]);
        if (id !== loop.at(-1)) loop.push(id);
      }
    }
    if (loop.length > 1 && loop[0] === loop.at(-1)) loop.pop();
    if (loop.length < 3 || new Set(loop).size !== loop.length) throw Error(invalid);
    for (let i = 0; i < loop.length; i++) cuts.push([loop[i], loop[(i + 1) % loop.length]]);
    m.outlines.push(loop);
    automatic(m, loop, mode, cols, rows);
  }
  const boundary = rest.length;
  const separation = Math.min(stepX, stepY) * 0.12;
  for (let row = 1; row < rows - 1; row++)
    for (let col = 1; col < cols - 1; col++) {
      const x = l + col * stepX,
        y = t + row * stepY;
      if (!inside(contour, x, y)) continue;
      let close = false;
      for (let i = 0; i < boundary && !close; i++)
        close = (rest[i][0] - x) ** 2 + (rest[i][1] - y) ** 2 < separation ** 2;
      if (!close)
        for (const [a, b] of cuts) {
          const [u, v] = rest[a],
            dx = rest[b][0] - u,
            dy = rest[b][1] - v;
          const s = clamp(((x - u) * dx + (y - v) * dy) / (dx * dx + dy * dy), 0, 1);
          if ((x - u - dx * s) ** 2 + (y - v - dy * s) ** 2 < separation ** 2) {
            close = true;
            break;
          }
        }
      if (!close) add([x, y]);
    }
  const del = Delaunator.from(rest);
  new Constrainautor(del, cuts);
  const seen = new Set<number>();
  function join(a: number, b: number) {
    const key = Math.min(a, b) * rest.length + Math.max(a, b);
    if (seen.has(key)) return;
    seen.add(key);
    const dx = Math.abs(rest[a][0] - rest[b][0]) / stepX,
      dy = Math.abs(rest[a][1] - rest[b][1]) / stepY;
    const diagonal = Math.min(dx, dy) / Math.max(dx, dy);
    links.push([a, b, 1 - (1 - shear) * diagonal]);
  }
  const ids = del.triangles;
  for (let k = 0; k < ids.length; k += 3) {
    const a = ids[k],
      b = ids[k + 1],
      c = ids[k + 2];
    const [x, y] = rest[a],
      [u, v] = rest[b],
      [p, q] = rest[c];
    if (
      Math.abs((u - x) * (q - y) - (v - y) * (p - x)) <= eps * eps ||
      !inside(contour, (x + u + p) / 3, (y + v + q) / 3)
    )
      continue;
    faces.push(a, b, c);
    join(a, b);
    join(b, c);
    join(c, a);
  }
  if (!faces.length) throw Error(invalid);
  m.lines = threads(rest, links);
}
export function clothTopology({ source, n, x }: DynamicsContext): Topology | string {
  const contour = source ?? rectangle(380, 210);
  if (!closedContour(contour)) return 'Cloth needs closed geometry with an interior';
  const columns = meshSide(x('columns')),
    rows = meshSide(x('rows')),
    shear = clamp(x('shear'), 0, 1);
  const mode = n.values.pin ?? 'Top corners';
  const m: Topology = {
    contour,
    box: contourBounds(contour),
    rest: [],
    faces: [],
    fixed: new Set(),
    ignored: [],
    outlines: [],
    lines: [],
    links: [],
  };
  if (axial(contour) && !(mode === 'Custom' && n.pins?.length)) panel(m, columns, rows, shear, mode);
  else {
    try {
      triangulate(m, columns, rows, shear, mode, n.pins ?? []);
    } catch (err) {
      return err instanceof Error && err.message === tooDense ? tooDense : invalid;
    }
  }
  return m;
}
