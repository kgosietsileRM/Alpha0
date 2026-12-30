import type { Ctx } from '@/engine/types';
import { ellipse } from '@/ink/figures';
import { line, mapPath, plus } from '@/ink/curves';
import type { Path } from '@/ink/types';
import type { Box, Point, Stroke } from '@/model/types';
import { corners } from './geometry';
import type { Chart } from './types';
import { tint } from './color';

export const palettes = {
  Studio: ['#ff8c58', '#53d8c1', '#9780ff', '#f1ca61', '#e56d8a', '#78b5fc'],
  Ocean: ['#3f99fc', '#55d9d1', '#2f62ba', '#72d59a', '#7dc5ff', '#3ab19d'],
  Orchard: ['#f19363', '#f3ca61', '#e35f7f', '#ad77ec', '#b6d35b', '#eab2ed'],
};
export const exampleData = 'Jan, 20, 32\nFeb, 42, 36\nMar, 35, 50\nApr, 56, 42\nMay, 51, 67';
export function parseRows(text: string, xy = false) {
  const raw = text
    .trim()
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter(Boolean)
    .map((row) => row.split(/[,;\t]/).map((a) => a.trim()));
  if (!raw.length || raw.length > 100) throw Error('Enter 1–100 rows.');
  const n = raw[0].length;
  if (n < 2 || n > 13) throw Error('Add a name or X value and up to 12 values per row, separated by commas.');
  return raw.map((row, i) => {
    if (
      row.length !== n ||
      !row[0] ||
      row[0].length > 48 ||
      row.slice(xy ? 0 : 1).some((v) => !v || !Number.isFinite(+v) || Math.abs(+v) > 1e10)
    )
      throw Error(
        `Check row ${i + 1}. ${xy ? 'Use numbers for X and Y.' : 'Every row needs a label and the same number of numeric values.'}`
      );
    return { name: row[0], v: row.slice(1).map(Number) };
  });
}
/** Canonical CSV form of parsed rows, inverse of parseRows. */
export function formatRows(rows: { name: string; v: number[] }[]) {
  return rows.map((r) => [r.name, ...r.v].join(',')).join(' | ');
}
export function plot(chart: Chart) {
  const { kind: k, w, h, labels, table, palette, accent } = chart,
    scatter = k === 'scatter';
  const rows = parseRows(table, scatter),
    n = rows.length,
    m = rows[0].v.length;
  const colors =
    palette === 'Ink'
      ? Array.from({ length: 7 }, (_, i) => tint(accent, '#ffffff', i / 8))
      : palettes[palette as keyof typeof palettes] || palettes.Studio;
  const color = (j: number) => colors[j % colors.length];
  const strokes: Stroke[] = [],
    texts: { v: string; p: Point; align: CanvasTextAlign; max: number }[] = [];
  const font = Math.max(6, Math.min(48, w * 0.043, h * 0.065, (w / Math.min(n, 9)) * 0.33)),
    r = Math.min(w, h) * (labels ? 0.35 : 0.47),
    unit = Math.max(0.25, Math.min(w, h) * 0.006);
  function label(v: string, p: Point, max = font * 5, align: CanvasTextAlign = 'center') {
    if (labels) texts.push({ v, p, align, max: Math.max(1, max) });
  }
  function shape(path: Path, c: string, fill = false, alpha = 1, width = unit) {
    strokes.push({
      pts: [],
      w: fill ? 0 : width,
      alpha,
      color: c,
      art: { kind: 'pen', paths: [path], fill: fill ? c : undefined },
    });
  }
  const poly = (p: Point[], c: string, fill = false, a = 1) => shape(line(p, fill), c, fill, a);
  function dot(p: Point, c: string) {
    shape(
      mapPath(ellipse(unit * 2.4), (a) => plus(p, a)),
      c,
      true
    );
  }
  const arc = (a: number, d = r): Point => [Math.sin(a) * d, -Math.cos(a) * d],
    turn = Math.PI * 2;
  if (k === 'pie') {
    const total = rows.reduce((s, a) => s + a.v[0], 0);
    if (total <= 0 || rows.some((a) => a.v[0] < 0))
      throw Error('Pie values must be non-negative and total more than zero.');
    let a = 0;
    rows.forEach(({ v, name }, i) => {
      if (!v[0]) return;
      const b = a + (turn * v[0]) / total,
        count = Math.ceil((b - a) * 32);
      poly(
        [[0, 0], ...Array.from({ length: count + 1 }, (_, j) => arc(a + (j * (b - a)) / count))],
        color(i),
        true
      );
      label(`${name} ${Math.round((v[0] / total) * 100)}%`, arc((a + b) * 0.5, r + font * 0.77), font * 4.1);
      a = b;
    });
  } else if (k === 'radar') {
    if (n < 3 || rows.some((a) => a.v.some((v) => v < 0)))
      throw Error('Radar needs at least 3 rows of non-negative values.');
    const max = Math.max(...rows.flatMap((a) => a.v), 1e-8);
    for (let g = 1; g <= 4; g++)
      shape(
        line(
          rows.map((_, i) => arc((turn * i) / n, (g * r) / 4)),
          true
        ),
        '#adb6ca',
        false,
        0.65,
        unit * 0.5
      );
    rows.forEach(({ name }, i) => {
      poly([[0, 0], arc((turn * i) / n)], '#adb6ca', false, 0.55);
      label(name, arc((turn * i) / n, r + font), w * 0.22);
    });
    for (let j = 0; j < m; j++) {
      const p = rows.map((a, i) => arc((turn * i) / n, (r * a.v[j]) / max));
      poly(p, color(j), true, 0.22);
      shape(line(p, true), color(j));
      p.forEach((q) => dot(q, color(j)));
    }
  } else {
    const stacked = k === 'stackBars' || k === 'stackColumns',
      horizontal = k === 'bars' || k === 'stackBars';
    const x0 = -w / 2 + (labels ? font * (horizontal ? 3.1 : 2.2) : unit),
      y0 = -h / 2 + font * 0.35,
      W = w / 2 - x0 - font * 0.7,
      H = h / 2 - y0 - (labels ? font * 1.5 : unit),
      values = rows.flatMap(({ v }) =>
        stacked ? [v.reduce((s, x) => s + Math.min(0, x), 0), v.reduce((s, x) => s + Math.max(0, x), 0)] : v
      ),
      lo = Math.min(0, ...values),
      hi = Math.max(0, ...values),
      range = hi - lo || 1;
    const point = (t: number, v: number): Point =>
      horizontal ? [x0 + ((v - lo) * W) / range, y0 + t * H] : [x0 + t * W, y0 + H - ((v - lo) * H) / range];
    for (let j = 0; j <= 4; j++) {
      const v = lo + (range * j) / 4;
      shape(line([point(0, v), point(1, v)]), '#c0c8db', false, 0.3, unit * 0.48);
      const a = point(horizontal ? 1 : 0, v);
      label(
        String(+v.toPrecision(3)),
        plus(a, horizontal ? [0, font * 0.8] : [-font * 0.38, 0]),
        font * 1.95,
        horizontal ? 'center' : 'right'
      );
    }
    poly([point(0, 0), point(1, 0)], '#bac3d5');
    const xs = rows.map((a) => +a.name),
      xMin = Math.min(...xs),
      xMax = Math.max(...xs);
    const tAt = (i: number) =>
      scatter ? (xMin === xMax ? 0.5 : (xs[i] - xMin) / (xMax - xMin)) : (i + 0.5) / n;
    rows.forEach(({ name }, i) => {
      const p = point(tAt(i), lo);
      label(
        name,
        plus(p, horizontal ? [-font * 0.3, 0] : [0, font * 0.79]),
        horizontal ? font * 2.7 : W / (n + 0.2),
        horizontal ? 'right' : 'center'
      );
    });
    if (['areaPlot', 'linePlot', 'scatter'].includes(k)) {
      for (let j = 0; j < m; j++) {
        const pts = rows.map((a, i) => point(tAt(i), a.v[j]));
        if (k === 'areaPlot' && n > 1)
          poly([point(tAt(0), 0), ...pts, point(tAt(n - 1), 0)], color(j), true, 0.32);
        if (!scatter && n > 1) poly(pts, color(j));
        pts.forEach((p) => dot(p, color(j)));
      }
    } else
      rows.forEach(({ v }, i) => {
        let pos = 0,
          neg = 0;
        v.forEach((a, j) => {
          const t = (i + 0.12) / n + (0.76 * (stacked ? 0 : j / m)) / n,
            u = t + 0.76 / (n * (stacked ? 1 : m)),
            b = stacked ? (a >= 0 ? pos : neg) : 0;
          if (a >= 0) pos += a;
          else neg += a;
          const p = point(t, b),
            q = point(u, b + a),
            box: Box = [p[0], p[1], q[0] - p[0], q[1] - p[1]];
          if (a) poly(corners(box), color(m === 1 ? i : j), true);
        });
      });
  }
  return { strokes, texts, font };
}
const legendCache = new WeakMap<Chart, ReturnType<typeof plot>>();
export function paintLegend(ctx: Ctx, chart: Chart) {
  if (!chart.labels) return;
  let data = legendCache.get(chart);
  if (!data) {
    data = plot(chart);
    legendCache.set(chart, data);
  }
  ctx.save();
  ctx.font = `550 ${data.font}px Inter,sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f5f4fa';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#12131acc';
  ctx.lineWidth = data.font * 0.17;
  for (const { v, p, align, max } of data.texts) {
    ctx.textAlign = align;
    ctx.strokeText(v, ...p, max);
    ctx.fillText(v, ...p, max);
  }
  ctx.restore();
}
