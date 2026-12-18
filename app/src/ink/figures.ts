import { clamp, last, rnd } from '@/model/math';
import type { Point } from '@/model/types';
import { bounds, dist, lerp, line, mag, mapPath, minus, plus, rotate, scale, simplify } from './curves';
import type { Art, Form, Knot, Path } from './types';
import { type Figure, type Preferences, initial } from './tools';
const tau = Math.PI * 2,
  rad = Math.PI / 180;
const K = (4 * (Math.SQRT2 - 1)) / 3;
export const measures = {
  sides: ['Sides', 3, 1000],
  tips: ['Points', 3, 1000],
  inner: ['Inner radius %', 1, 99],
  round: ['Corner radius', 0, 10000],
  rows: ['Rows', 1, 100],
  cols: ['Columns', 1, 100],
  rings: ['Rings', 1, 100],
  spokes: ['Radial dividers', 0, 180],
  turns: ['Turns', 0.25, 30, 0.25],
  spacing: ['Spacing %', 25, 300],
  bend: ['Bend %', -100, 100],
  rays: ['Rays', 0, 128],
  halo: ['Halo %', 5, 240],
  ghosts: ['Lens rings', 0, 24],
} as const;
export type Setting = keyof typeof measures;
export const options: Record<Figure, Setting[]> = {
  rectangle: [],
  rounded: ['round'],
  ellipse: [],
  polygon: ['sides'],
  star: ['tips', 'inner'],
  grid: ['rows', 'cols'],
  polar: ['rings', 'spokes'],
  line: [],
  arc: ['bend'],
  spiral: ['turns', 'spacing'],
  flare: ['rays', 'halo', 'ghosts'],
};
export const isRadial = (k: Figure) => ['polygon', 'star', 'spiral', 'polar', 'flare'].includes(k);
export const along = (k: Figure) => ['arc', 'line'].includes(k);
export const isBox = (k: Figure) => !isRadial(k) && !along(k);
export const radiusKinds = (k: Figure) => isRadial(k) && k !== 'flare';
export function constrain(a: Point, b: Point, step = Math.PI / 4) {
  const d = minus(b, a);
  return plus(a, rotate([mag(d), 0], Math.round(Math.atan2(d[1], d[0]) / step) * step));
}
export function formAt(
  type: Figure,
  a: Point,
  b: Point,
  opt: Preferences,
  shift = false,
  alt = false
): { at: Point; form: Form } {
  let d = minus(b, a),
    center = a,
    w = 0,
    h = 0,
    t = 0;
  if (isBox(type)) {
    if (shift) {
      const m = Math.max(Math.abs(d[0]), Math.abs(d[1]));
      d = [(d[0] < 0 ? -1 : 1) * m, (d[1] < 0 ? -1 : 1) * m];
    }
    center = alt ? a : plus(a, scale(d, 0.5));
    w = Math.abs(d[0]) * (alt ? 2 : 1);
    h = Math.abs(d[1]) * (alt ? 2 : 1);
  } else {
    if (shift) d = minus(constrain(a, b, along(type) ? opt.stepAngle * rad : Math.PI / 12), a);
    t = Math.atan2(d[1], d[0]) / rad;
    w = mag(d) * (radiusKinds(type) || (alt && along(type)) ? 2 : 1);
    h = w;
    if (along(type) && !alt) center = plus(a, scale(d, 0.5));
  }
  const form: Form = {
    type,
    width: clamp(rnd(w, 4), 0.01, 100000),
    height: clamp(rnd(h, 4), 0.01, 100000),
    angle: rnd(t, 6),
  };
  for (const field of options[type]) form[field] = opt[field];
  if (type === 'spiral') form.clockwise = opt.clockwise;
  return { at: center, form };
}
export function ellipse(rx: number, ry = rx): Path {
  return {
    closed: true,
    knots: [
      { p: [0, -ry], i: [-K * rx, 0], o: [K * rx, 0], smooth: true },
      { p: [rx, 0], i: [0, -K * ry], o: [0, K * ry], smooth: true },
      { p: [0, ry], i: [K * rx, 0], o: [-K * rx, 0], smooth: true },
      { p: [-rx, 0], i: [0, K * ry], o: [0, -K * ry], smooth: true },
    ],
  };
}
export function box(x: number, y: number, r = 0): Path {
  if (!r)
    return line(
      [
        [-x, -y],
        [x, -y],
        [x, y],
        [-x, y],
      ],
      true
    );
  r = clamp(r, 0, Math.min(x, y));
  const s = r * K;
  const knots: Knot[] = [
    { p: [-x + r, -y], i: [-s, 0] },
    { p: [x - r, -y], o: [s, 0] },
    { p: [x, -y + r], i: [0, -s] },
    { p: [x, y - r], o: [0, s] },
    { p: [x - r, y], i: [s, 0] },
    { p: [-x + r, y], o: [-s, 0] },
    { p: [-x, y - r], i: [0, s] },
    { p: [-x, -y + r], o: [0, -s] },
  ];
  return {
    closed: true,
    knots: knots.reduce<Knot[]>((a, k) => {
      if (a.length && dist(last(a).p, k.p) < 1e-8) {
        last(a).o = k.o;
        last(a).smooth = true;
      } else a.push(k);
      return a;
    }, []),
  };
}
/** Circular arc with signed sagitta, using at most four cubic segments. */
function arc(a: number, bend: number): Path {
  if (!bend)
    return line([
      [-a, 0],
      [a, 0],
    ]);
  const h = (Math.abs(bend) * a) / 50,
    c = (a * a - h * h) / (2 * h),
    r = c + h,
    sign = Math.sign(bend);
  const sweep = 4 * Math.atan(h / a),
    n = Math.ceil(sweep / (Math.PI / 2)),
    step = sweep / n,
    L = (4 / 3) * Math.tan(step / 4) * r;
  const knots: Knot[] = [];
  for (let j = 0; j <= n; j++) {
    const t = -Math.PI / 2 - sweep / 2 + j * step;
    const v: Point = [-L * Math.sin(t), sign * L * Math.cos(t)];
    knots.push({
      p: [r * Math.cos(t), sign * (c + r * Math.sin(t))],
      smooth: true,
      i: j ? scale(v, -1) : undefined,
      o: j < n ? v : undefined,
    });
  }
  return { closed: false, knots };
}
function coil(radius: number, turns: number, exponent: number, clockwise: boolean) {
  const n = Math.ceil(turns * 10),
    total = turns * tau * (clockwise ? 1 : -1);
  const knots: Knot[] = [];
  for (let j = 0; j <= n; j++) {
    const f = j / n,
      r = radius * f ** exponent,
      theta = (f - 1) * total;
    const growth = radius * exponent * Math.pow(Math.max(0.5 / n, f), exponent - 1);
    const v = rotate([growth / (3 * n), (r * total) / (3 * n)], theta);
    knots.push({
      p: rotate([r, 0], theta),
      smooth: true,
      i: j ? scale(v, -1) : undefined,
      o: j < n ? v : undefined,
    });
  }
  return { closed: false, knots };
}
export function generate(form: Form): Path[] {
  const x = form.width / 2,
    y = form.height / 2;
  const o = { ...initial, ...form };
  let parts: Path[] = [];
  switch (form.type) {
    case 'line':
      parts = [
        line([
          [-x, 0],
          [x, 0],
        ]),
      ];
      break;
    case 'arc':
      parts = [arc(x, o.bend)];
      break;
    case 'spiral':
      parts = [coil(x, o.turns, o.spacing / 100, o.clockwise)];
      break;
    case 'ellipse':
      parts = [ellipse(x, y)];
      break;
    case 'rectangle':
      parts = [box(x, y)];
      break;
    case 'rounded':
      parts = [box(x, y, o.round)];
      break;
    case 'grid': {
      parts = [box(x, y)];
      for (let j = 1; j < o.cols; j++) {
        const a = x * ((2 * j) / o.cols - 1);
        parts.push(
          line([
            [a, -y],
            [a, y],
          ])
        );
      }
      for (let j = 1; j < o.rows; j++) {
        const b = y * ((2 * j) / o.rows - 1);
        parts.push(
          line([
            [-x, b],
            [x, b],
          ])
        );
      }
      break;
    }
    case 'polar':
      for (let j = 1; j <= o.rings; j++) parts.push(ellipse((x * j) / o.rings));
      for (let j = 0; j < o.spokes; j++) parts.push(line([[0, 0], rotate([x, 0], (tau * j) / o.spokes)]));
      break;
    case 'polygon':
    case 'star': {
      const star = form.type === 'star',
        n = star ? o.tips * 2 : o.sides;
      parts = [
        line(
          Array.from({ length: n }, (_, i) =>
            rotate([x * (star && i % 2 ? o.inner / 100 : 1), 0], (tau * i) / n)
          ),
          true
        ),
      ];
      break;
    }
    case 'flare': {
      // Outline for hit-testing, bounding, rigging, and the Drawing node.
      const radius = 2 * x * (0.12 + (0.34 * o.halo) / 100);
      parts = [ellipse(radius), mapPath(ellipse(x * 0.24), (p) => plus([2 * x, 0], p))];
      break;
    }
  }
  return form.angle ? parts.map((p) => mapPath(p, (q) => rotate(q, form.angle * rad))) : parts;
}
// Forms in the document are immutable. A settings change replaces the recipe.
const cache = new WeakMap<Form, Path[]>();
export function pathsFor(art: Art) {
  const live = art.live;
  if (!live) return art.paths;
  let paths = cache.get(live);
  if (!paths) {
    paths = generate(live);
    cache.set(live, paths);
  }
  return paths;
}
/** Recognize a stroke in its own oriented frame. Re-sample by arclength so
 * lingering over a corner does not bias the result toward a rectangle. */
export function recognize(raw: Point[], opt: Preferences, shift = false) {
  const a = raw[0],
    b = last(raw);
  let length = 0;
  const lengths = raw.map((p, i) => (length += i ? dist(raw[i - 1], p) : 0));
  const [, , ww, hh] = bounds([line(raw)]),
    long = Math.hypot(ww, hh);
  if (!long || dist(a, b) > 0.47 * long || length < 1.65 * long) {
    return formAt('line', a, b, opt, shift);
  }
  const points: Point[] = [];
  let j = 1;
  for (let i = 0; i < 72; i++) {
    const l = (length * i) / 72;
    while (j < raw.length - 1 && lengths[j] < l) j++;
    points.push(lerp(raw[j - 1], raw[j], (l - lengths[j - 1]) / (lengths[j] - lengths[j - 1] || 1)));
  }
  const corner = points.reduce((k, p, i) => (dist(p, a) > dist(points[k], a) ? i : k), 0);
  const loop = points.slice(corner).concat(points.slice(0, corner + 1));
  const corners = simplify(loop, long * 0.082).slice(0, -1);
  if (corners.length === 3) {
    const center = scale(plus(plus(corners[0], corners[1]), corners[2]), 1 / 3);
    const tip = corners.reduce((p, q) => (q[1] < p[1] ? q : p));
    const arm = minus(tip, center);
    return formAt(
      'polygon',
      center,
      plus(
        center,
        rotate([corners.reduce((s, p) => s + dist(p, center), 0) / 3, 0], Math.atan2(arm[1], arm[0]))
      ),
      { ...opt, sides: 3 }
    );
  }
  let score = Infinity,
    best = formAt('ellipse', a, b, opt);
  for (let deg = -44; deg <= 45; deg += 1) {
    const t = deg * rad,
      local = points.map((p) => rotate(p, -t)),
      [x, y, w, h] = bounds([line(local)]);
    if (w < 0.01 || h < 0.01) continue;
    const center: Point = [x + w / 2, y + h / 2];
    let oval = 0,
      rect = 0;
    for (const p of local) {
      const u = (2 * (p[0] - center[0])) / w,
        v = (2 * (p[1] - center[1])) / h;
      oval += (Math.hypot(u, v) - 1) ** 2;
      rect += (Math.max(Math.abs(u), Math.abs(v)) - 1) ** 2;
    }
    const cost = Math.min(oval, rect) / points.length + (0.00072 * Math.abs(deg)) / 45;
    if (cost >= score) continue;
    score = cost;
    const size = Math.max(w, h),
      square = shift || Math.abs(w - h) / size < 0.06;
    best = {
      at: rotate(center, t),
      form: {
        type: oval < rect ? 'ellipse' : 'rectangle',
        width: rnd(square ? size : w),
        height: rnd(square ? size : h),
        angle: Math.abs(deg) < 5 ? 0 : deg,
      },
    };
  }
  return best;
}
