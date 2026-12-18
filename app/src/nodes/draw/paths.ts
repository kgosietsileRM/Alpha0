import C from 'clipper-lib';
import { initial } from '@/ink/tools';
import { box, ellipse, generate, recognize } from '@/ink/figures';
import { dist, flatten, identity, lerp, minus, plus, rotate, scale, setSmooth, unit } from '@/ink/curves';
import { erasePath } from '@/ink/sweep';
import { outline } from '@/ink/blob';
import { center, extent, resample, walk } from '@/art/geometry';
import { tint } from '@/art/color';
import { clamp, mix } from '@/model/math';
import type { Point } from '@/model/types';
import { pathPaint } from '../appearance';
import { radians } from '../geometry';
import type { PathPaint, Polyline, Signals } from '../types';
import {
  boundedGeometry,
  check,
  closedPoints,
  fromInk,
  inkLine,
  mapPath,
  outlinePaint,
  poly,
  selectedPath,
  visual,
  type Flow,
} from './flow';

function shape(q: Flow, p: Polyline) {
  const b = extent(p.points),
    mid = center(b),
    x = b[2] / 2,
    y = b[3] / 2;
  let points: Point[];
  switch (q.str('mode')) {
    case 'Line':
      return poly([p.points[0], p.points.at(-1)!], false, outlinePaint(p.paint));
    case 'Rectangle':
      points = flatten(box(x, y, q.x('round')));
      break;
    case 'Ellipse':
      points = flatten(ellipse(x, y));
      break;
    case 'Triangle':
      points = [
        [0, -y],
        [x, y],
        [-x, y],
      ];
      break;
    default: {
      const { form, at } = recognize(closedPoints(p), { ...initial, round: q.x('round') });
      const path = generate(form)[0];
      return poly(
        flatten(path).map((v) => plus(v, at)),
        path.closed,
        path.closed ? p.paint : outlinePaint(p.paint)
      );
    }
  }
  return poly(
    points.map((v) => plus(v, mid)),
    true,
    p.paint
  );
}
function fair(q: Flow, p: Polyline) {
  let a = p.points;
  for (let i = 0; i < q.x('passes'); i++) {
    const len = a.length;
    a = a.map((v, j) =>
      !p.closed && (!j || j === len - 1)
        ? v
        : lerp(v, lerp(a[(j + len - 1) % len], a[(j + 1) % len], 0.5), q.x('smooth') * 0.004)
    );
  }
  return { ...p, points: a };
}
function split(p: Polyline, t: number, gap: number) {
  const pts = closedPoints(p),
    w = walk(pts);
  check(w.length > 1e-6, 'Choose a nonzero path');
  const s = clamp(t, 0.0001, 0.9999) * w.length;
  const a: Point[] = [pts[0]],
    b: Point[] = [];
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    const next = d + dist(pts[i], pts[i - 1]);
    if (next < s) a.push(pts[i]);
    else {
      if (!b.length) {
        const v = w.at(s).p;
        a.push(v);
        b.push(v);
      }
      if (next > s) b.push(pts[i]);
    }
    d = next;
  }
  const angle = w.at(s).angle;
  const part = (a: Point[], k: number) =>
    poly(
      a.map((v) => plus(v, rotate([k * gap * 0.5, 0], angle))),
      false,
      outlinePaint(p.paint)
    );
  return [part(a, -1), part(b, 1)];
}
function edit(q: Flow, p: Polyline) {
  const pts = p.points.slice(),
    k = q.x('point') - 1,
    n = pts.length;
  check(k >= 0 && k < n, `Anchor index must be between 1 and ${n}`);
  if (q.t === 'insert') {
    check(k < n - 1 || p.closed, 'Choose an edge before the final anchor');
    pts.splice(k + 1, 0, plus(lerp(pts[k], pts[(k + 1) % n], q.x('amount') / 100), q.delta));
  } else if (q.t === 'remove') {
    check(n > (p.closed ? 3 : 2), 'This path already has the minimum number of anchors');
    pts.splice(k, 1);
  } else if (q.t === 'anchor') {
    const a = inkLine(p);
    setSmooth(a, k, !!q.x('smooth'), q.x('smooth') / 100);
    for (const h of ['i', 'o'] as const) {
      const v = a.knots[k][h];
      if (v) a.knots[k][h] = rotate(v, radians(q.x('angle')));
    }
    return fromInk(a, p.paint);
  } else pts[k] = plus(pts[k], q.delta);
  return { ...p, points: pts };
}

/** Fill operations use integer clipping as in the vector editor. They return
 * closed paths rather than a picture of a cut, so further Booleans work. */
function boolean(a: Polyline[], b: Polyline[], op: string, paint: PathPaint) {
  const fixed = (set: Polyline[]) =>
    set
      .filter((p) => p.closed && p.points.length >= 3)
      .map((p) =>
        p.points.map(([x, y]) => ({
          X: Math.round(clamp(x, -1e7, 1e7) * 1024),
          Y: Math.round(clamp(y, -1e7, 1e7) * 1024),
        }))
      );
  const c = new C.Clipper();
  check(
    c.AddPaths(fixed(a), C.PolyType.ptSubject, true) && c.AddPaths(fixed(b), C.PolyType.ptClip, true),
    'Connect closed paths to both inputs'
  );
  const style =
    op === 'Union'
      ? C.ClipType.ctUnion
      : op === 'Intersect'
        ? C.ClipType.ctIntersection
        : op === 'Exclude'
          ? C.ClipType.ctXor
          : C.ClipType.ctDifference;
  const raw: C.Paths = [];
  check(
    c.Execute(style, raw, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftEvenOdd),
    'Could not combine these paths'
  );
  const compound: PathPaint = { ...paint, fillRule: 'evenodd' };
  return C.Clipper.CleanPolygons(raw, 0.02 * 1024)
    .filter((p) => p.length > 2)
    .map((points) =>
      poly(
        points.map(({ X, Y }) => [X / 1024, Y / 1024]),
        true,
        compound
      )
    );
}
function cutting(q: Flow, paths: Polyline[]) {
  if (q.t === 'builder')
    return boolean(paths, q.source('other', 'Shape B').paths, q.str('mode'), pathPaint(paths[0]));
  const guide = q.paths.guide?.paths[0];
  const trail = guide ? closedPoints(guide) : [q.start, q.end];
  const limited = trail.length > 192 ? resample(trail, 192) : trail;
  const cut = q.x('size') * 0.5;
  const segments = (p: Polyline) => {
    const line = inkLine(p);
    const pieces = erasePath(line, limited, cut, identity);
    return pieces.map((a) => (a === line ? p : fromInk(a, outlinePaint(p.paint))));
  };
  if (q.t === 'pathEraser') return paths.flatMap(segments);
  const area = paths.filter((p) => p.closed),
    mask = outline(limited, cut).map((p) => fromInk(p));
  const out = area.length ? boolean(area, mask, 'Subtract', pathPaint(area[0])) : [];
  out.push(...paths.filter((p) => !p.closed).flatMap(segments));
  if (q.t !== 'knife' || !q.x('gap') || out.length < 2) return out;
  const [a, b] = unit(minus(limited.at(-1)!, limited[0])),
    normal: Point = [-b, a];
  return out.map((p) => {
    const [x, y] = minus(center(extent(p.points)), limited[0]);
    const v = scale(normal, Math.sign(x * normal[0] + y * normal[1]) * q.x('gap') * 0.5);
    return mapPath(p, (v0) => plus(v0, v));
  });
}
function blend(q: Flow, a: Polyline, b: Polyline) {
  const count = q.x('count'),
    samples = q.x('samples'),
    closed = a.closed && b.closed;
  const A = resample(a.points, samples, closed),
    B = resample(b.points, samples, closed);
  if (q.x('reverse')) B.reverse();
  const pa = pathPaint(a),
    pb = pathPaint(b);
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    const color = tint(pa.fill || pa.stroke || q.color, pb.fill || pb.stroke || q.color, t);
    return poly(
      A.map((p, k) => lerp(p, B[k], t)),
      closed,
      {
        fill: closed ? color : undefined,
        stroke: !closed ? color : undefined,
        width: mix(pa.width || 2, pb.width || 2, t),
        opacity: mix(pa.opacity ?? 1, pb.opacity ?? 1, t),
      }
    );
  });
}
export function pathEdit(q: Flow): Signals {
  const { t, x, str, delta } = q,
    paths = q.source().paths;
  switch (t) {
    case 'smooth':
      return visual(paths.map((p) => fair(q, p)));
    case 'shaper':
      return visual(paths.map((p) => shape(q, p)));
    case 'blendArt':
      return visual(blend(q, paths[0], q.source('other', 'End').paths[0]));
    case 'groupPick': {
      const a = x('index') - 1,
        b = x('count') + a;
      return visual(paths.filter((_, i) => (i >= a && i < b) !== !!x('exclude')));
    }
    case 'join': {
      const other = q.paths.other?.paths ?? paths.slice(1);
      const p = paths[0],
        b = check(other[0], 'Connect a second path or two contours');
      const next = x('reverse') ? b.points.slice().reverse() : b.points;
      const points = p.points.concat(dist(p.points.at(-1)!, next[0]) < 0.0001 ? next.slice(1) : next);
      return visual([
        poly(points, !!x('closed'), x('closed') ? p.paint : outlinePaint(p.paint)),
        ...paths.slice(q.paths.other ? 1 : 2),
        ...(q.paths.other ? other.slice(1) : []),
      ]);
    }
    case 'builder':
    case 'pathEraser':
    case 'knife':
    case 'subtract':
      return visual(cutting(q, paths));
  }
  const p = selectedPath(q, paths);
  if (t === 'scissors') {
    const [first, last] = split(p, x('amount') / 100, x('gap'));
    return visual(
      paths.flatMap((a) => (a === p ? [first, last] : [a])),
      { first: boundedGeometry([first]), last: boundedGeometry([last]) }
    );
  }
  if (t === 'pathSelect') {
    const moved = mapPath(p, (v) => plus(v, delta));
    return visual(str('mode') === 'Isolate' ? [moved] : paths.map((v) => (v === p ? moved : v)));
  }
  const edited = edit(q, p);
  return visual(paths.map((a) => (a === p ? edited : a)));
}
