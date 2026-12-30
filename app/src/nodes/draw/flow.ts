import type { Point, Box } from '@/model/types';
import { clamp, num } from '@/model/math';
import { extent, resample, walk } from '@/art/geometry';
import { flatten, plus, rotate, line } from '@/ink/curves';
import type { Path } from '@/ink/types';
import { pathLimit, geometry, pointLimit, radians, mapping } from '../geometry';
import type { DrawingFrame, Geometry, GraphNode, Picture, Polyline, PathPaint, Signals, TableRow } from '../types';
import { formatRows, parseRows } from '@/art/charts';
import { formatStrokes, pointsOf } from './sketch';
import { drawNumber, type DrawSpec } from './catalog';

export type SampleColor = (picture: Picture, p: Point, size: number) => { color: string; alpha: number };
export class DrawError extends Error {}
export function check<T>(value: T | null | undefined | false, reason: string): T {
  if (value === undefined || value === null || value === false) throw new DrawError(reason);
  return value;
}
/** Copy scalars and immutable socket values, not the graph or editor. A lazy
 * pixel pass can outlive the evaluate call and still represent this frame. */
export function tableOf(v: unknown): TableRow[] {
  if (typeof v === 'string') {
    try {
      return parseRows(v.replaceAll('|', '\n'));
    } catch {
      return [];
    }
  }
  if (v && typeof v === 'object') {
    const o = v as { type?: string; rows?: unknown };
    if (o.type === 'table' && Array.isArray(o.rows)) return o.rows as TableRow[];
  }
  return [];
}
export function context(
  spec: DrawSpec,
  node: GraphNode,
  input: Signals,
  width: number,
  height: number,
  wired?: (id: string) => boolean
) {
  const numbers: Record<string, number> = {},
    strings: Record<string, string> = {},
    images: Record<string, Picture> = {},
    paths: Record<string, Geometry> = {},
    pointLists: Record<string, Point[][]> = {},
    tables: Record<string, TableRow[]> = {},
    vectors: Record<string, { x: number; y: number }> = {};
  for (const p of spec.controls) strings[p.id] = String(node.values[p.id] ?? p.initial);
  for (const p of spec.inputs) {
    const v = input[p.id] ?? node.values[p.id] ?? p.initial;
    if (p.type === 'points') {
      const strokes = pointsOf(v);
      pointLists[p.id] = strokes;
      // Canonical text for string consumers; keep the raw literal when the
      // structured parse found no stroke (e.g. '|' used as a pair separator).
      strings[p.id] = strokes.some((s) => s.length >= 2)
        ? formatStrokes(strokes)
        : typeof v === 'string'
          ? v.slice(0, 4096)
          : formatStrokes(strokes);
    } else if (p.type === 'table') {
      const rows = tableOf(v);
      tables[p.id] = rows;
      strings[p.id] = rows.length ? formatRows(rows) : typeof v === 'string' ? v.slice(0, 4096) : '';
    } else if (typeof v === 'object') {
      if (v.type === 'image') images[p.id] = v;
      if (v.type === 'geometry') paths[p.id] = v;
      if ((v.type === 'vec2' || v.type === 'vec3') && (!wired || wired(p.id)))
        vectors[p.id] = { x: v.x, y: v.y };
    } else if (p.type === 'color')
      strings[p.id] = /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : String(p.initial || '#ffffff');
    else if (p.type === 'text') strings[p.id] = String(v ?? '').slice(0, 4096);
    else if (v !== undefined) numbers[p.id] = drawNumber(p, num(v, Number(p.initial ?? 0)));
  }
  const x = (k: string, fallback = 0) => numbers[k] ?? fallback;
  const str = (k: string, fallback = '') => strings[k] ?? fallback;
  const xy = (a = 'x', b = 'y'): Point => [x(a), x(b)];
  const start = xy(),
    end = xy('endX', 'endY'),
    delta = xy('dx', 'dy');
  const source = (key = 'geometry', title = 'Geometry') =>
    check((paths[key]?.paths.length && paths[key]) || undefined, `Connect ${title} with at least one path`);
  const photo = (key = 'image', title = 'Image') =>
    check((images[key]?.parts.length && images[key]) || undefined, `Connect ${title} to process pixels`);
  const color = str('color', '#ff8053'),
    opacity = x('opacity', 100) / 100;
  const position = (p: Point) => plus(start, rotate(p, radians(x('rotation'))));
  const inputPath = paths.geometry?.paths[0];
  return {
    t: spec.tool,
    width,
    height,
    x,
    str,
    xy,
    start,
    end,
    delta,
    position,
    color,
    opacity,
    paths,
    images,
    vec2: (id: string) => vectors[id],
    pointStrokes: (key = 'points') => pointLists[key] ?? [],
    tableRows: (key = 'table') => tables[key] ?? [],
    source,
    photo,
    inputPath,
  };
}
export type Flow = ReturnType<typeof context>;
export const pictureOf = (src: Geometry): Picture => ({ type: 'image', parts: [{ geometry: src }] });
export const pass = (render: (f: DrawingFrame) => void, sources: Record<string, Picture> = {}): Picture => ({
  type: 'image',
  parts: [{ drawing: { render, sources } }],
});
export const visual = (data: Geometry | Polyline[], extra: Signals = {}): Signals => {
  const g = Array.isArray(data) ? boundedGeometry(data) : data;
  return { geometry: g, image: pictureOf(g), ...extra };
};
export const poly = (points: Point[], closed = true, paint?: PathPaint): Polyline => ({
  points,
  closed,
  paint,
});
export const fromInk = (p: Path, paint?: PathPaint): Polyline => poly(flatten(p, 0.28), p.closed, paint);
export const inkLine = (p: Polyline) => line(p.points, p.closed);
export const outlinePaint = (paint: PathPaint | undefined): PathPaint =>
  paint?.stroke ? paint : { stroke: paint?.fill ?? '#ff8053', opacity: paint?.opacity, width: 3 };
export const closedPoints = (p: Polyline) => (p.closed ? [...p.points, p.points[0]] : p.points);
export const bounds = (paths: Polyline[]): Box => extent(paths.flatMap((p) => p.points));
export function coordinates(raw: string, min = 2) {
  const values = raw
    .trim()
    .split(/[\s,;|]+/)
    .map(Number);
  check(
    values.length >= min * 2 &&
      values.length <= 1024 &&
      !(values.length % 2) &&
      values.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6),
    `Enter ${min}–512 points as x,y pairs`
  );
  return Array.from({ length: values.length / 2 }, (_, i): Point => [values[2 * i], values[2 * i + 1]]);
}
/** Avoid clipping the tails of wide outlines or dropping the last symbols.
 * Existing limits on a geometry socket apply to the entire collection. */
export function boundedGeometry(raw: Polyline[]) {
  const paths = raw.filter((p) => p.points.length >= 2).slice(0, pathLimit);
  const total = paths.reduce((v, p) => v + p.points.length, 0);
  const factor = total > pointLimit ? (pointLimit - 3 * paths.length) / total : 1;
  return geometry(
    paths.map((p) => {
      const len = Math.max(p.closed ? 3 : 2, Math.floor(factor * p.points.length));
      let points = p.points;
      if (points.some(([x, y]) => !Number.isFinite(x + y) || Math.max(Math.abs(x), Math.abs(y)) > 1e7))
        points = points.map(([x, y]) => [clamp(num(x), -1e7, 1e7), clamp(num(y), -1e7, 1e7)]);
      if (len < points.length) points = resample(points, len, p.closed);
      return { ...p, points };
    })
  );
}
export const mapPath = (p: Polyline, fn: (p: Point) => Point) => mapping(fn)(p);
export function selectedPath(q: Flow, paths = q.source().paths) {
  return check(paths[q.x('index', 1) - 1], `Path index must be between 1 and ${paths.length}`);
}
export const wave = (len = 350, bend = 68): Polyline =>
  poly(
    Array.from({ length: 81 }, (_, i): Point => [(i / 80 - 0.5) * len, -Math.sin((i * Math.PI) / 40) * bend]),
    false
  );
export function taper(points: Point[], a: number, b: number) {
  const w = walk(points);
  let d = 0;
  return points.map((p, i) => {
    if (i) d += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]);
    return a + ((b - a) * d) / (w.length || 1);
  });
}
export function mirror(paths: Polyline[], axis: string) {
  const one = (p: Polyline, sx: number, sy: number) => mapPath(p, ([x, y]) => [x * sx, y * sy]);
  const a = paths.slice();
  if (axis === 'Left / right' || axis === 'Both') a.push(...paths.map((p) => one(p, -1, 1)));
  if (axis === 'Top / bottom' || axis === 'Both') a.push(...a.map((p) => one(p, 1, -1)));
  return a;
}
export function local(frame: DrawingFrame) {
  const { canvas, width, height } = frame,
    c = canvas.getContext('2d')!;
  c.translate(canvas.width / 2, canvas.height / 2);
  c.scale(canvas.width / width, canvas.height / height);
  return c;
}
