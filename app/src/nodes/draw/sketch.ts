import { clamp } from '@/model/math';
import type { Point } from '@/model/types';
import type { PathPaint, Polyline } from '../types';

/** Pure helpers shared by the visual sketch editors (pen, points, drawable
 * canvas, curve graph) and their evaluators. Stored forms are compact
 * strings in node values: point lists as "x,y x,y", canvas strokes as
 * "x,y x,y|x,y …" in normalized 0..1 space, curves likewise normalized. */

const num = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};
const trim = (v: number, digits: number) => {
  const r = Math.round(v * 10 ** digits) / 10 ** digits;
  return `${Object.is(r, -0) ? 0 : r}`;
};

/** Tolerant pair parser for editor use (the evaluator's stricter
 * `coordinates()` in flow.ts still guards saved graphs). */
export function parsePairs(raw: string): Point[] {
  const values = raw.trim().split(/[\s,;|]+/).filter(Boolean).map(num);
  const out: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) {
    const x = values[i]!,
      y = values[i + 1]!;
    if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
  }
  return out;
}

export function formatPairs(points: Point[], digits = 1): string {
  return points.map(([x, y]) => `${trim(x, digits)},${trim(y, digits)}`).join(' ');
}

export function parseStrokes(raw: string): Point[][] {
  return raw
    .split('|')
    .map((part) => parsePairs(part))
    .filter((stroke) => stroke.length >= 2);
}

/** Coerce any signal or literal into point strokes: structured points pass
 * through, a vec2 wraps as a single point, and text parses as pair lists
 * with '|' stroke breaks (the canonical storage form in node values). */
export function pointsOf(v: unknown): Point[][] {
  if (typeof v === 'string') return parseStrokes(v);
  if (v && typeof v === 'object') {
    const o = v as { type?: string; strokes?: unknown; x?: unknown; y?: unknown };
    if (o.type === 'points' && Array.isArray(o.strokes))
      return (o.strokes as Point[][]).filter((s) => Array.isArray(s));
    if (o.type === 'vec2' && typeof o.x === 'number' && typeof o.y === 'number')
      return [[[o.x, o.y]]];
  }
  return [];
}

export function formatStrokes(strokes: Point[][], digits = 3): string {
  return strokes
    .filter((s) => s.length >= 2)
    .map((s) => formatPairs(s.map(([x, y]) => [clamp(x, 0, 1), clamp(y, 0, 1)]), digits))
    .join('|');
}

export function strokesToGeometry(
  strokes: Point[][],
  width: number,
  height: number,
  closed: boolean,
  paint?: PathPaint
): Polyline[] {
  const w = Math.max(1, Math.abs(width) || 320),
    h = Math.max(1, Math.abs(height) || 220);
  // Normalized v is y-up (pad space); geometry coordinates are y-down.
  return strokes
    .filter((s) => s.length >= 2)
    .map((stroke) => ({
      points: stroke.map(([u, v]): Point => [(u - 0.5) * w, (0.5 - v) * h]),
      closed: closed && stroke.length > 2,
      paint,
    }));
}

export interface CurvePoint {
  x: number;
  y: number;
}

export const DEFAULT_CURVE: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 0.5, y: 0.5 },
  { x: 1, y: 1 },
];

/** Clamp to the unit square, sort by x, merge duplicates (averaging y). */
export function normalizeCurve(points: CurvePoint[]): CurvePoint[] {
  const sorted = points
    .map((p) => ({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  const out: CurvePoint[] = [];
  for (const p of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-6) last.y = (last.y + p.y) / 2;
    else out.push({ ...p });
  }
  return out.length >= 2 ? out : DEFAULT_CURVE.map((p) => ({ ...p }));
}

export function parseCurve(raw: string): CurvePoint[] {
  return normalizeCurve(parsePairs(raw).map(([x, y]) => ({ x, y })));
}

export function formatCurve(points: CurvePoint[], digits = 3): string {
  return normalizeCurve(points)
    .map((p) => `${trim(p.x, digits)},${trim(p.y, digits)}`)
    .join(' ');
}

/** Fritsch–Carlson monotone cubic tangents (weighted harmonic mean of
 * neighbouring slopes): smooth through every point, never overshoots. */
function tangents(pts: CurvePoint[]): number[] {
  const slopes: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1]!.x - pts[i]!.x;
    slopes.push(dx > 0 ? (pts[i + 1]!.y - pts[i]!.y) / dx : 0);
  }
  return pts.map((_, i) => {
    if (i === 0) return slopes[0]!;
    if (i === pts.length - 1) return slopes[slopes.length - 1]!;
    const d0 = slopes[i - 1]!,
      d1 = slopes[i]!;
    if (d0 * d1 <= 0) return 0;
    const h0 = pts[i]!.x - pts[i - 1]!.x,
      h1 = pts[i + 1]!.x - pts[i]!.x,
      w1 = 2 * h1 + h0,
      w2 = h1 + 2 * h0,
      total = w1 + w2;
    return total > 0 ? total / (w1 / d0 + w2 / d1) : 0;
  });
}

/** Evaluate the smooth curve at x (clamped to the point range). */
export function sampleCurve(points: CurvePoint[], x: number): number {
  const pts = normalizeCurve(points);
  if (x <= pts[0]!.x) return pts[0]!.y;
  if (x >= pts[pts.length - 1]!.x) return pts[pts.length - 1]!.y;
  let i = 0;
  while (i + 1 < pts.length && pts[i + 1]!.x < x) i++;
  const p0 = pts[i]!,
    p1 = pts[i + 1]!,
    m = tangents(pts),
    h = p1.x - p0.x,
    t = h > 0 ? (x - p0.x) / h : 0,
    t2 = t * t,
    t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * p0.y +
    (t3 - 2 * t2 + t) * h * m[i]! +
    (-2 * t3 + 3 * t2) * p1.y +
    (t3 - t2) * h * m[i + 1]!
  );
}

/** Evenly sampled points along the curve in normalized space. */
export function curveSamples(points: CurvePoint[], count = 48): Point[] {
  const pts = normalizeCurve(points),
    out: Point[] = [];
  for (let i = 0; i < count; i++) {
    const x = pts[0]!.x + ((pts[pts.length - 1]!.x - pts[0]!.x) * i) / (count - 1);
    out.push([x, sampleCurve(pts, x)]);
  }
  return out;
}

/** Fixed pixel heights of the sketch editor rows on node cards. `layout.ts`
 * mirrors these for cable alignment, so editors and layout share one table. */
export const SKETCH_HEIGHTS: Record<string, number> = {
  drawPen: 168,
  drawPencil: 168,
  drawCurvature: 168,
  drawCanvas: 194,
  curveGraph: 168,
  drawLasso: 168,
  drawPolyLasso: 168,
  drawMagnet: 168,
  drawCropPlane: 168,
  pointFromStrokes: 168,
};

export const sketchKinds = new Set(Object.keys(SKETCH_HEIGHTS));
