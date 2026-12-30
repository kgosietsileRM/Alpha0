import type { Ctx } from '@/engine/types';
import type { Layer, Point, Box } from '@/model/types';
import { walk, extent } from './geometry';
import { plus, rotate, scale } from '@/ink/curves';
import { fontStack } from '@/model/fonts';
type TypeStyle = Pick<
  Layer,
  'italic' | 'bold' | 'font' | 'layout' | 'text' | 'align' | 'strokeColor' | 'fill'
> & {
  tracking?: number;
  heavy?: boolean;
  pathStart?: number;
};
export interface Glyph {
  index: number;
  char: string;
  at: Point;
  angle: number;
  size: number;
  advance: number;
}
/** Touch Type addresses rendered glyphs, not code units. Newlines and
 * overflow may leave gaps in source indices. When switching text layers,
 * keep the selected glyph on a real, visible character. */
export function glyphPosition(list: Glyph[], index: number) {
  const at = list.findIndex((g) => g.index >= index);
  return at < 0 ? list.length - 1 : at;
}
export function font(l: TypeStyle, size: number) {
  return `${l.italic ? 'italic ' : ''}${l.heavy ? '900' : l.bold ? '750' : '500'} ${Math.max(1, size)}px ${fontStack(l.font)}`;
}
/** Find the longest interior span of a concave boundary, line by line. */
function span(pts: Point[], across: number, vertical: boolean): [number, number] {
  const a = vertical ? 0 : 1,
    b = 1 - a,
    hits: number[] = [];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    if (p[a] > across !== q[a] > across) hits.push(p[b] + ((across - p[a]) * (q[b] - p[b])) / (q[a] - p[a]));
  });
  hits.sort((a, b) => a - b);
  let s = 0,
    w = 0;
  for (let i = 1; i < hits.length; i += 2)
    if (hits[i] - hits[i - 1] > w) {
      s = hits[i - 1];
      w = hits[i] - s;
    }
  return [s, w];
}
export function layout(c: Ctx, l: TypeStyle, size: number): Glyph[] {
  const spec = l.layout || {},
    vertical = !!spec.vertical,
    box = spec.box,
    chars = Array.from((l.text || '').slice(0, 16000)),
    lineH = size * 1.18;
  c.font = font(l, size);
  const widths = chars.map((a) =>
      Math.max(0.1, (vertical ? lineH : c.measureText(a).width) + (l.tracking || 0))
    ),
    list: Glyph[] = [];
  function add(i: number, p: Point, r = 0) {
    const v = spec.letters?.[i];
    list.push({
      index: i,
      char: chars[i],
      at: v ? plus(p, [v.x, v.y]) : p,
      angle: r + (v?.r || 0),
      size: size * (v?.scale || 1),
      advance: widths[i],
    });
  }
  if (spec.path?.length) {
    const rail = walk(spec.path);
    const margin = Math.max(0, rail.length - widths.reduce((a, b) => a + b, 0));
    let s =
      l.pathStart != null
        ? l.pathStart * rail.length
        : margin * (l.align === 'right' ? 1 : l.align === 'center' ? 0.5 : 0);
    for (let i = 0; i < chars.length; i++) {
      const step = widths[i];
      if (s + step / 2 > rail.length) break;
      const sample = rail.at(s + step / 2);
      add(i, sample.p, vertical ? 0 : sample.angle);
      s += step;
    }
    return list;
  }
  const initial = box
    ? vertical
      ? box[0] + box[2] - lineH / 2
      : box[1] + lineH / 2
    : -((chars.filter((a) => a === '\n').length * lineH) / 2) * (vertical ? -1 : 1);
  let i = 0;
  for (let j = 0; i < chars.length && j < 16000; j++) {
    const across = initial + j * lineH * (vertical ? -1 : 1);
    if (box && j * lineH + size > box[vertical ? 2 : 3] + 1) break;
    let start = box ? box[vertical ? 1 : 0] : 0,
      available = box ? box[vertical ? 3 : 2] : Infinity;
    if (spec.boundary) {
      const [a, b] = span(spec.boundary, across - size * 0.36, vertical),
        [u, v] = span(spec.boundary, across + size * 0.36, vertical);
      start = Math.max(a, u);
      available = Math.min(a + b, u + v) - start;
    }
    let k = i,
      length = 0,
      gap = -1,
      gapLength = 0;
    while (k < chars.length && chars[k] !== '\n' && length + widths[k] <= available) {
      length += widths[k];
      if (chars[k] === ' ') {
        gap = k;
        gapLength = length;
      }
      k++;
    }
    if (k < chars.length && chars[k] !== '\n' && gap > i) {
      k = gap + 1;
      length = gapLength;
    }
    const offset = (box ? available : 0) - length;
    let at = start + offset * (l.align === 'left' || (!l.align && box) ? 0 : l.align === 'right' ? 1 : 0.5);
    for (; i < k; i++) {
      add(i, vertical ? [across, at + widths[i] / 2] : [at + widths[i] / 2, across]);
      at += widths[i];
    }
    if (chars[i] === '\n') i++;
  }
  return list;
}
export function typeBounds(c: Ctx, l: TypeStyle, size: number): Box {
  // Glyphs, outlines and per-letter transforms can extend beyond the layout box.
  const box = l.layout?.box;
  const pts: Point[] = box
    ? [
        [box[0], box[1]],
        [box[0] + box[2], box[1] + box[3]],
      ]
    : [];
  for (const g of layout(c, l, size))
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        pts.push(plus(g.at, rotate(scale([a, b], Math.max(g.size, g.advance) * 0.58), g.angle)));
  return pts.length ? extent(pts) : l.layout?.box || [-size / 2, -size / 2, size, size];
}
export function paintType(c: Ctx, l: TypeStyle, size: number, stroke: number) {
  const glyphs = layout(c, l, size);
  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = l.fill || '#fff4de';
  c.strokeStyle = l.strokeColor || '#151520';
  c.lineWidth = stroke || 1;
  for (const g of glyphs) {
    c.save();
    c.translate(...g.at);
    c.rotate(g.angle);
    if (g.size !== size) c.font = font(l, g.size);
    if (stroke > 0) c.strokeText(g.char, 0, 0);
    c.fillText(g.char, 0, 0);
    c.restore();
  }
  c.restore();
}
