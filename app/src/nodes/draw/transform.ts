import { pixelNode } from './pixels';
import { distort } from '@/art/distort';
import type { ArtTool } from '@/art/catalog';
import { center, convex, extent, projector, resample, walk } from '@/art/geometry';
import { shapeOf } from '@/art/shapes';
import { tint } from '@/art/color';
import { dist, lerp, minus, plus, rotate, scale } from '@/ink/curves';
import { clamp, seedRand } from '@/model/math';
import type { Point } from '@/model/types';
import { pathPaint } from '../appearance';
import { mapping, radians } from '../geometry';
import type { PathPaint, Polyline, Signals } from '../types';
import {
  bounds,
  boundedGeometry,
  check,
  fromInk,
  inkLine,
  local,
  mapPath,
  pass,
  poly,
  visual,
  type Flow,
} from './flow';

/** Evaluate an affine map on paths and on the sampled input, using actual
 * basis vectors for the image so the pivot and shear agree on both sockets. */
export function affine(q: Flow): Signals {
  const { t, x, xy, paths, images, str } = q;
  // A wired Pan vector replaces the Move X/Y offset for the Hand tool, in
  // both the moved geometry and the reported Pan X/Y signals.
  const pv = t === 'hand' ? q.vec2('position') : undefined;
  const delta: Point = pv ? [pv.x, pv.y] : q.delta;
  const pivot = xy('pivotX', 'pivotY'),
    rotation = radians(x('rotation')),
    mul = x('scale', 100) / 100;
  const fn = (p: Point) => {
    const d = minus(p, pivot);
    if (t === 'reflect') {
      const [x, y] = rotate(d, -rotation);
      return plus(pivot, rotate([x, -y], rotation));
    }
    const a = (d[0] * mul * x('sx', 100)) / 100,
      b = (d[1] * mul * x('sy', 100)) / 100;
    const skew = Math.tan(radians(x('shear')));
    const v: Point = str('axis') === 'Y' ? [a, b + skew * a] : [a + b * skew, b];
    return plus(plus(pivot, delta), rotate(v, rotation));
  };
  const signals: Signals = {};
  if (t === 'hand') {
    signals.x = delta[0];
    signals.y = delta[1];
    signals.position = { type: 'vec2' as const, x: delta[0], y: delta[1] };
  } else if (t === 'viewRotate') signals.angle = x('rotation');
  else if (t === 'zoomTool') signals.factor = mul;
  else if (!images.image && !paths.geometry) {
    if (t === 'select' || t === 'free') check(false, 'Connect Geometry or Image to transform');
    q.source();
  }
  if (paths.geometry) {
    const moved = paths.geometry.paths.map(mapping(fn));
    Object.assign(signals, visual(x('copy') ? [...paths.geometry.paths, ...moved] : moved));
  }
  if (t === 'select' && images.image) Object.assign(signals, pixelNode(q));
  else if (images.image) {
    const o = fn([0, 0]),
      u = minus(fn([1, 0]), o),
      v = minus(fn([0, 1]), o);
    signals.image = pass((f) => {
      const c = local(f),
        a = f.read('image')!;
      c.transform(...u, ...v, ...o);
      c.drawImage(a, -f.width / 2, -f.height / 2, f.width, f.height);
    }, images);
  }
  return signals;
}
export function deform(q: Flow) {
  const { t, x, xy, start, delta } = q,
    src = q.source();
  const k = x('power') / 100,
    radius = x('radius');
  if (!k) return visual(src);
  const points = t === 'warp' ? [start, plus(start, delta)] : [start];
  const hold = xy('holdX', 'holdY');
  let capacity = 36000;
  const paths = src.paths.map((p) => {
    if (capacity <= 0) return p;
    if (t === 'reshape' || t === 'puppet') {
      const n = Math.max(8, Math.min(512, Math.floor(8192 / src.paths.length)));
      // Add samples along long straight runs, retaining every corner.
      const count = p.points.length,
        more = Math.max(1, Math.ceil(n / count));
      const pts: Point[] = [];
      for (let i = 0; i < count; i++) {
        const a = p.points[i],
          b = p.points[(i + 1) % count];
        const m =
          !p.closed && i === count - 1
            ? 1
            : Math.min(more, Math.max(1, Math.ceil((dist(a, b) * 16) / radius)));
        for (let j = 0; j < m; j++) pts.push(lerp(a, b, j / m));
      }
      capacity -= pts.length;
      return {
        ...p,
        points: pts.map((v) => {
          const d = dist(v, start),
            fixed = dist(v, hold);
          const falloff = Math.max(0, 1 - (d / radius) ** 2) ** 2;
          return plus(v, scale(delta, k * falloff * (t === 'puppet' ? fixed / (fixed + d || 1) : 1)));
        }),
      };
    }
    const a = distort(inkLine(p), t as ArtTool, points, radius, Math.abs(k), k < 0);
    capacity -= a.knots.length;
    return fromInk(a, p.paint);
  });
  return visual(paths);
}
export function perspective(q: Flow): Signals {
  const { x, t, str, start } = q;
  if (t === 'perspGrid') {
    const base: Point = [start[0], start[1] + x('height') / 2],
      top: Point = [start[0], start[1] - x('height') / 2];
    const grid: Polyline[] = [],
      n = x('lines'),
      ink: PathPaint = { stroke: q.color, width: 2 };
    const face = (side: 'left' | 'right') => {
      const van: Point = [x(side), x('horizon')],
        r = x('reach') / 100;
      const a = lerp(top, van, r),
        b = lerp(base, van, r);
      const quad = side === 'left' ? [a, top, base, b] : [top, a, b, base];
      check(convex(quad), 'Separate the vanishing points or adjust Reach');
      const map = projector(quad);
      for (let i = 0; i <= n; i++) {
        const d = i / n;
        grid.push(poly([map(0, d), map(1, d)], false, ink), poly([map(d, 0), map(d, 1)], false, ink));
      }
      return boundedGeometry([poly(quad, true, ink)]);
    };
    const leftFace = face('left'),
      rightFace = face('right');
    return visual(grid, { leftFace, rightFace });
  }
  const paths = q.source().paths,
    [a, b, w, h] = bounds(paths),
    depth = x('depth') / 100;
  const l = str('side') === 'Left' ? depth : 0,
    r = str('side') !== 'Left' ? depth : 0;
  const face: Point[] = q.paths.plane?.paths[0]?.points ?? [
    [a, b + h * l * 0.5],
    [a + w, b + h * r * 0.5],
    [a + w, b + h - h * r * 0.5],
    [a, b + h - h * l * 0.5],
  ];
  check(face.length === 4 && convex(face), 'Use a convex, four-corner plane');
  const project = projector(face);
  return visual(paths.map(mapping((v) => project((v[0] - a) / (w || 1), (v[1] - b) / (h || 1)))));
}

/** One contour per instance for a built-in symbol. A path input may replace
 * the motif; the independent guide controls where the instances land. */
function copies(q: Flow) {
  const { t, x, str, start } = q;
  const count = x('count'),
    rng = seedRand(x('seed'));
  const raw = q.paths.geometry?.paths ?? shapeOf(str('shape')).map((p) => fromInk(p, { fill: q.color }));
  check(raw.length > 0, 'Connect a nonempty motif');
  const b = bounds(raw),
    mid = center(b),
    size = x('size') / Math.max(b[2], b[3], 0.001);
  const guide = q.paths.guide?.paths[0];
  if (t === 'along') check(guide, 'Connect a Guide path for the copies');
  const track = guide && walk(guide.points, guide.closed);
  const result: Polyline[] = [],
    turn = radians(x('rotation')),
    jitter = x('jitter') / 100;
  let remaining = 24576;
  for (let i = 0; i < count && remaining > 0 && result.length < 128; i++) {
    const u = i / Math.max(1, guide?.closed ? count : count - 1),
      along = t === 'along' ? (x('start') + (x('end') - x('start')) * u) / 100 : rng();
    const here = track?.at(track.length * along),
      rad = x('radius') * Math.sqrt(rng());
    const position =
      t === 'along' ? here!.p : plus(plus(here?.p ?? [0, 0], start), rotate([rad, 0], rng() * Math.PI * 2));
    const s = size * (1 + jitter * (rng() * 2 - 1) * 0.8),
      angle = turn + (x('align') ? (here?.angle ?? 0) : (rng() - 0.5) * Math.PI * jitter);
    for (const p of raw) {
      if (result.length >= 128 || remaining <= 0) break;
      const a = p.points.length > 512 ? { ...p, points: resample(p.points, 512, p.closed) } : p;
      result.push(mapPath(a, (v) => plus(position, rotate(scale(minus(v, mid), s), angle))));
      remaining -= a.points.length;
    }
  }
  return visual(result);
}
export function symbolNode(q: Flow): Signals {
  const { t, x, str, start, delta } = q;
  if (t === 'spray' || t === 'along') return copies(q);
  const k = x('power') / 100;
  return visual(
    q.source().paths.map((p) => {
      const mid = center(extent(p.points)),
        a = k * Math.max(0, 1 - dist(mid, start) / x('radius'));
      if (!a) return p;
      const style = pathPaint(p),
        amount = clamp(Math.abs(a), 0, 1),
        paint = style.fill || style.stroke || q.color;
      switch (t) {
        case 'stain': {
          const color = (v?: string) => (v ? tint(v, q.color, amount) : undefined);
          return {
            ...p,
            paint: { ...style, pigment: undefined, fill: color(style.fill), stroke: color(style.stroke) },
          };
        }
        case 'screenSymbols':
          return { ...p, paint: { ...style, opacity: clamp((style.opacity ?? 1) * (1 - a), 0, 1) } };
        case 'styleSymbols': {
          const mode = str('style'),
            outline = mode === 'Outline';
          const width = mode === 'Sticker' ? 7 : mode === 'Ink' ? 4 : mode === 'Flat' ? 0 : 3;
          const color =
            mode === 'Sticker'
              ? '#fff6e8'
              : mode === 'Ink'
                ? '#201c32'
                : mode === 'Shadow'
                  ? '#1a182c'
                  : paint;
          return {
            ...p,
            paint: {
              ...style,
              pigment: undefined,
              fill: outline ? undefined : paint,
              stroke: color,
              width: width * amount,
              strokeFirst: mode === 'Shadow',
              opacity: style.opacity,
            },
          };
        }
        case 'shiftSymbols':
          return mapPath(p, (v) => plus(v, scale(delta, a)));
        case 'scrunch':
          return mapPath(p, (v) => plus(v, scale(minus(start, mid), a)));
        case 'spinSymbols':
          return mapPath(p, (v) => plus(mid, rotate(minus(v, mid), a * radians(x('rotation')))));
        default:
          return mapPath(p, (v) => plus(mid, scale(minus(v, mid), Math.max(0.01, 1 + a))));
      }
    })
  );
}
