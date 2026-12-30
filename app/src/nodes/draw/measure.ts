import { angle, center, degrees, extent, inPolygon, signedArea, walk } from '@/art/geometry';
import { channels, hex, sampler } from '@/art/color';
import { dist, lerp, minus, plus, rotate } from '@/ink/curves';
import { rnd } from '@/model/math';
import type { Point } from '@/model/types';
import { pathPaint } from '../appearance';
import type { Picture, Signals } from '../types';
import { check, local, pass, pictureOf, poly, visual, type Flow, type SampleColor } from './flow';

/** In a data-only evaluator, a vector color can still drive other nodes.
 * In the studio the compositor samples AA edges, alpha and effects too. */
function flatSample(picture: Picture, p: Point) {
  for (const part of picture.parts.slice().reverse()) {
    const found = part.geometry?.paths.findLast((a) => a.closed && inPolygon(p, a.points));
    if (found) {
      const paint = pathPaint(found);
      return {
        color: paint.pigment ? hex(sampler(paint.pigment)(...p)) : (paint.fill ?? '#000000'),
        alpha: paint.fill ? (paint.fillOpacity ?? 1) * (paint.opacity ?? 1) * 100 : 0,
      };
    }
  }
  return { color: '#000000', alpha: 0 };
}
export function measure(q: Flow, read?: SampleColor): Signals {
  const { t, x, start, end, str, inputPath, color } = q;
  // Wired Position/End vectors override the paired X/Y endpoint ports.
  const pv = q.vec2('position'),
    ev = q.vec2('end');
  const from: Point = pv ? [pv.x, pv.y] : start,
    to: Point = ev ? [ev.x, ev.y] : end;
  if (t === 'directColor' || t === 'sample') {
    const picture = check(
      q.images.image ?? (inputPath ? pictureOf(q.source()) : undefined),
      'Connect Image or Geometry to sample'
    );
    const result = (read ?? flatSample)(picture, from, x('size'));
    const [r, g, b] = channels(result.color);
    return t === 'sample' ? { ...result, r, g, b } : result;
  }
  if (t === 'measure') {
    const p = inputPath ?? poly([from, to], false),
      pts = p.points;
    const { length } = walk(pts, p.closed),
      [, , width, height] = extent(pts);
    const area = p.closed ? Math.abs(signedArea(pts)) : 0,
      turn = degrees(angle(pts[0], pts[p.closed ? 1 : pts.length - 1]));
    const first = pts[0] ?? start,
      last = pts[pts.length - 1] ?? end;
    return {
      length,
      angle: turn,
      area,
      width,
      height,
      text: `${rnd(length)} px`,
      position: { type: 'vec2' as const, x: first[0], y: first[1] },
      end: { type: 'vec2' as const, x: last[0], y: last[1] },
    };
  }
  if (t === 'dimension') {
    const mode = str('mode'),
      turn = angle(from, to),
      length = dist(from, to),
      a = rnd(degrees(turn));
    const value = mode === 'Angle' ? a : length;
    const text = mode === 'Angle' ? `${a}°` : `${mode === 'Radius' ? 'R ' : ''}${rnd(length)} px`;
    const paint = { stroke: color, width: x('weight') };
    const line = (v: Point[]) => poly(v, false, paint),
      tick = (p: Point) => line([-1, 1].map((d) => plus(p, rotate([0, d * 11], turn))));
    const lines = [line([from, to]), tick(to)];
    if (mode === 'Distance') lines.push(tick(from));
    if (mode === 'Radius')
      lines.push(
        line(Array.from({ length: 65 }, (_, i) => plus(from, rotate([length, 0], (i * Math.PI) / 32))))
      );
    if (mode === 'Angle')
      lines.push(
        line([from, plus(from, [length, 0])]),
        line(Array.from({ length: 33 }, (_, i) => plus(from, rotate([length * 0.28, 0], (turn * i) / 32))))
      );
    const result = visual(lines, { text, value });
    const label = pass((f) => {
      const c = local(f);
      c.translate(...lerp(from, to, 0.5));
      c.rotate(turn + (Math.cos(turn) < 0 ? Math.PI : 0));
      c.font = `600 ${x('size')}px Inter,sans-serif`;
      c.fillStyle = color;
      c.textAlign = 'center';
      c.fillText(text, 0, -8);
    });
    return {
      ...result,
      image: { type: 'image', parts: [...(result.image as Picture).parts, ...label.parts] },
    };
  }
  const size = x('size');
  const spots =
    t === 'note'
      ? [start]
      : q.source().paths.flatMap((p) => (str('mode') === 'Paths' ? [center(extent(p.points))] : p.points));
  const count = spots.length,
    text = t === 'note' ? str('text') : String(count);
  const image = pass((f) => {
    const c = local(f);
    c.font = `650 ${size}px Inter,sans-serif`;
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    for (const [i, pt] of spots.slice(0, 512).entries()) {
      const label = t === 'note' ? text : String(x('start') + i);
      const w = Math.max(size * 1.6, c.measureText(label).width + size * 0.9),
        h = size * 1.6;
      c.fillStyle = '#181b29';
      c.lineWidth = Math.max(1, size * 0.07);
      c.strokeStyle = color;
      c.beginPath();
      c.roundRect(...minus(pt, [w / 2, h / 2]), w, h, t === 'note' ? size * 0.25 : h / 2);
      c.fill();
      c.stroke();
      c.fillStyle = color;
      c.fillText(label, ...pt);
    }
  });
  return t === 'note' ? { image, text } : { image, count, text };
}
