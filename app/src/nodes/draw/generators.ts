import { initial, isSolid, type Figure, type Tip } from '@/ink/tools';
import { generate, isBox, isRadial, options } from '@/ink/figures';
import { brushOutline, paintArt } from '@/ink/render';
import { pressureOutline, combine } from '@/ink/blob';
import { dist, flatten, flow, freehand, lerp, line, minus, plus, rotate } from '@/ink/curves';
import type { Form, Path } from '@/ink/types';
import { angle, degrees, resample, extent } from '@/art/geometry';
import { shapeOf } from '@/art/shapes';
import type { PathPaint, Polyline, Signals } from '../types';
import {
  coordinates,
  fromInk,
  inkLine,
  local,
  mapPath,
  mirror,
  pass,
  poly,
  visual,
  wave,
  taper,
  type Flow,
} from './flow';
import { parsePairs } from './sketch';

function style(q: Flow, solid = false): PathPaint {
  const fill = solid && q.str('style') !== 'Stroke',
    stroke = !fill || q.str('style') === 'Fill & stroke';
  return {
    fill: fill ? q.color : undefined,
    stroke: stroke ? (fill ? q.str('stroke') : q.color) : undefined,
    width: q.x('weight'),
    opacity: q.opacity,
    join: 'miter',
    cap: 'round',
  };
}
export function figure(q: Flow, t: Figure): Signals {
  const { x, start, end } = q,
    between = !isRadial(t) && !isBox(t);
  const pos = between ? lerp(start, end, 0.5) : start;
  const width = between
    ? Math.max(0.01, dist(start, end))
    : isRadial(t)
      ? x('radius') * (t === 'flare' ? 1 : 2)
      : x('width');
  const form: Form = {
    type: t,
    width,
    height: isBox(t) ? x('height') : width,
    angle: between ? degrees(angle(start, end)) : x('rotation'),
    clockwise: !!x('clockwise'),
  };
  for (const key of options[t]) form[key] = x(key, initial[key]);
  if (t === 'flare') {
    const r = x('radius'),
      rays = x('rays'),
      paint = { fill: q.color, opacity: q.opacity };
    const g = generate(form).map((p) => mapPath(fromInk(p, paint), (v) => plus(v, start)));
    for (let i = 0; i < rays; i++)
      g.push(
        poly(
          [start, plus(start, rotate([r * (i % 3 === 0 ? 0.97 : 0.64), 0], (i * 2 * Math.PI) / rays))],
          false,
          { stroke: q.color, width: 1.7, opacity: q.opacity }
        )
      );
    return visual(g, {
      image: pass((f) => {
        const c = local(f);
        c.translate(...start);
        c.globalAlpha = q.opacity;
        paintArt(c, { w: 0, color: q.color, pts: [], art: { kind: 'flare', paths: [], live: form } });
      }),
    });
  }
  const paint = style(q, isSolid(t));
  return visual(generate(form).map((p) => mapPath(fromInk(p, paint), (v) => plus(v, pos))));
}
export function drawingSource(q: Flow): Signals {
  const { t, x, xy, start, end, str, position } = q;
  if (t === 'pen') {
    const strokes = q.pointStrokes('points').filter((s) => s.length >= 2);
    if (strokes.length)
      return visual(
        strokes.map((pts) => fromInk(flow(line(pts, !!x('closed')), 0.85, true), style(q)))
      );
    const listed = str('points').trim() ? parsePairs(str('points')).slice(0, 512) : [];
    if (listed.length >= 2) {
      const p = flow(line(listed, !!x('closed')), 0.85, true);
      return visual([fromInk(p, style(q))]);
    }
    const p = line([start, end], !!x('closed'));
    p.knots[0].o = minus(xy('ax', 'ay'), start);
    p.knots[1].i = minus(xy('bx', 'by'), end);
    return visual([fromInk(p, style(q))]);
  }
  if (t === 'custom') {
    const paint = style(q, true);
    const shapes = shapeOf(str('shape')).map((p) => fromInk(p, paint));
    const [, , w, h] = extent(shapes.flatMap((p) => p.points));
    return visual(
      shapes.map((p) =>
        mapPath(p, ([a, b]) => position([(a * x('width')) / (w || 1), (b * x('height')) / (h || 1)]))
      )
    );
  }
  if (t === 'curvature' || t === 'pencil') {
    const paint = style(q);
    const strokes = q.pointStrokes('points').filter((s) => s.length >= 2);
    const src =
      q.paths.geometry?.paths ??
      (strokes.length ? strokes.map((pts) => poly(pts, false)) : [poly(coordinates(str('points')), false)]);
    const result = src.map((path) => {
      const closed = (!!x('closed') || path.closed) && path.points.length > 2;
      const p =
        t === 'pencil'
          ? freehand(path.points, x('smooth'), 1, closed)
          : flow(line(path.points, closed), x('smooth') / 100, true);
      return mapPath(fromInk(p, paint), position);
    });
    return visual(mirror(result, str('mirror')));
  }
  // Render pressure and shaped nib profiles as real outlines so the path
  // remains available to a Boolean, Geometry Properties or a subsequent cut.
  const paint: PathPaint = {
    fill: q.color,
    opacity: q.opacity,
    fillRule: t === 'blob' ? 'evenodd' : undefined,
  };
  const result: Polyline[] = [],
    blobs: Path[] = [];
  const tracks =
    t === 'width' ? q.source().paths : (q.paths.geometry?.paths ?? [wave(x('length'), x('bend'))]);
  const a = x('pressure', 100) / 100,
    b = x('endPressure', 100) / 100;
  const size = x('size');
  let budget = 24000;
  for (const track of tracks) {
    if (budget <= 0) break;
    const path = mapPath(track, position);
    if (t === 'blob') {
      const pts = path.closed ? [...path.points, path.points[0]] : path.points;
      const compact = pts.length > 400 ? resample(pts, 400) : pts;
      const solid = pressureOutline(compact, size / 2, taper(compact, a, b));
      const merged = x('merge') && blobs.length ? combine(blobs, solid) : undefined;
      if (merged) blobs.splice(0, blobs.length, ...merged);
      else blobs.push(...solid);
      budget -= solid.reduce((s, r) => s + r.knots.length, 0);
    } else {
      const marks = [
        { t: 0, scale: a },
        { t: 1, scale: b },
      ];
      if (t === 'width') marks.splice(1, 0, { t: x('amount') / 100, scale: x('peak') / 100 });
      const shape = brushOutline(inkLine(path), size, str('profile', 'Round') as Tip, marks);
      for (const pts of shape) {
        result.push(poly(pts, true, paint));
        budget -= pts.length;
      }
    }
  }
  if (t === 'blob')
    for (const path of blobs)
      result.push(poly(flatten(path), true, x('merge') ? paint : { ...paint, fillRule: undefined }));
  return visual(mirror(result, str('mirror')));
}
