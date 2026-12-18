import { addArt, makeDrawGroup } from '@/flat/draw';
import { makeScene } from '@/model/factory';
import { seedRand } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import type { Layer, Point } from '@/model/types';
import { flow, line, mapPath, plus, rotate } from './curves';
import { ellipse, formAt } from './figures';
import { initial, type Figure, type Tip } from './tools';
import type { Art, Form, Knot, Path } from './types';

const rad = Math.PI / 180;
/** A band on a circular disc, with a curved latitude and cubic outer rim. */
function latitude(radius: number, height: number, tilt: number): Path {
  const start = Math.asin(height),
    sweep = Math.PI - start * 2;
  const steps = Math.max(2, Math.ceil(sweep / (Math.PI / 2))),
    step = sweep / steps;
  const len = ((radius * 4) / 3) * Math.tan(step / 4),
    x = radius * Math.cos(start),
    sag = radius * (1 - height * height) * 0.24;
  const knots: Knot[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = start + i * step;
    knots.push({
      p: rotate([radius, 0], t),
      i: i ? rotate([0, -len], t) : [-0.61 * x, sag * 0.7],
      o: i < steps ? rotate([0, len], t) : [0.61 * x, sag],
    });
  }
  return mapPath({ closed: true, knots }, (p) => rotate(p, tilt * rad));
}
/** A normal editable scene, not a pre-rendered example or special render path. */
export function garden() {
  const sc = makeScene('Orbit garden', 1696, 776, 24, 120),
    center: Point = [839, 383],
    tilt = -17;
  const sky = '#111634',
    cream = '#fff2cb',
    aqua = '#56ead9',
    coral = '#ff764e';
  const group = (name: string, color: string) => {
    const g = makeDrawGroup(sc, 'vector', 0);
    g.name = name;
    g.color = color;
    return g;
  };
  let g = group('Star chart', '#838eee');
  const place = (name: string, at: Point, art: Art, color: string, width = 0, alpha = 1) => {
    const l = addArt(sc, g, 'vector', 0);
    l.name = name;
    l.color = g.color;
    l.icon = art.live ? 'Shapes' : art.profile ? 'Brush' : 'PenTool';
    prop(l, 'x').v = at[0];
    prop(l, 'y').v = at[1];
    if (!width && art.kind !== 'flare') art.fill = color;
    l.drawings![1].strokes.push({ color, w: width, alpha, art, pts: [] });
    return l;
  };
  const form = (
    name: string,
    at: Point,
    type: Figure,
    w: number,
    h: number,
    color: string,
    width = 0,
    extra: Partial<Form> = {},
    alpha = 1
  ) =>
    place(
      name,
      at,
      {
        kind: type,
        paths: [],
        live: { ...formAt(type, [0, 0], [1, 1], initial).form, width: w, height: h, ...extra },
      },
      color,
      width,
      alpha
    );
  const circle = (name: string, at: Point, r: number, color: string) =>
    form(name, at, 'ellipse', r * 2, r * 2, color);
  const stroke = (
    name: string,
    at: Point,
    points: Point[],
    color: string,
    w: number,
    profile: Tip = 'Round'
  ) => place(name, at, { kind: 'paintbrush', paths: [flow(line(points), 1, true)], profile }, color, w);
  const star = (name: string, at: Point, r: number, color: string, tips = 4, inner = 29, angle = 0) =>
    form(name, at, 'star', r * 2, r * 2, color, 0, { tips, inner, angle });
  const animate = (l: Layer, key: string, values: number[]) =>
    values.forEach((v, i) => insertKey(l, key, Math.round(((sc.n - 1) * i) / (values.length - 1)), v));
  form('Midnight', center, 'rectangle', 1800, 830, sky);
  form('Parallels', center, 'grid', 1760, 800, '#6b71b0', 1.5, { rows: 10, cols: 22 }, 0.15);
  form('Meridian', center, 'polar', 744, 744, '#8791e8', 2, { rings: 1, spokes: 16, angle: 6 }, 0.22);
  for (const [i, h] of [560, 590].entries())
    form('Outer orbit ' + (i + 1), center, 'ellipse', 2110, h, '#6670b2', 2, { angle: tilt }, 0.7);
  const random = seedRand(3546);
  const field = Array.from({ length: 82 }, () => {
    const p: Point = [random() * sc.w, random() * sc.h];
    return mapPath(ellipse(0.9 + random() * 2.5), (q) => plus(q, p));
  });
  place('Stardust', [0, 0], { kind: 'pen', paths: field }, cream, 0, 0.8);
  for (const [j, [x, y, r]] of [
    [122, 338, 18],
    [571, 84, 15],
    [366, 649, 31],
    [1148, 700, 19],
    [1228, 96, 28],
    [1484, 412, 15],
    [1552, 656, 28],
    [254, 443, 12],
  ].entries()) {
    const l = star('Glimmer ' + (j + 1), [x, y], r, j % 3 ? cream : aqua, 4, 20);
    if (j % 2 === 0) animate(l, 'opacity', [100, 34, 100, 52, 100]);
  }
  g.open = false;
  g = group('Satellites', aqua);
  const moon = (name: string, p: Point, r: number, lit: string, mid: string, shade: string) => {
    circle(name, p, r, lit);
    place(name + ' · day', p, { kind: 'pen', paths: [latitude(r, -0.53, -29)] }, mid);
    place(name + ' · night', p, { kind: 'pen', paths: [latitude(r, 0.38, -29)] }, shade);
    form(name + ' · rim', plus(p, [-r * 0.16, -r * 0.12]), 'arc', r * 0.61, r * 0.61, lit, 3, {
      angle: -31,
      bend: 4,
    });
  };
  moon('Ice moon', [378, 194], 70, '#b7ffe8', '#47cfce', '#3e69bf');
  moon('Ember', [1330, 570], 46, '#ffe3a5', '#ff9164', '#cf5077');
  form('Trail', [210, 269], 'spiral', 108, 108, aqua, 5, { turns: 1.42, angle: -2, spacing: 105 });
  stroke(
    'Jet stream',
    [102, 608],
    [
      [-178, 94],
      [17, 12],
      [150, -19],
      [225, -72],
    ],
    aqua,
    13,
    'Bristle'
  );
  stroke(
    'Afterglow',
    [129, 591],
    [
      [-145, 98],
      [34, 14],
      [139, -9],
    ],
    '#9b97fd',
    6,
    'Taper'
  );
  stroke(
    'Meteor',
    [1410, 440],
    [
      [-132, 50],
      [49, -23],
      [241, -87],
    ],
    '#ff9263',
    12,
    'Taper'
  );
  star('Flint', [1279, 490], 27, cream, 4, 28, -21);
  form('Beacon', [1535, 133], 'polygon', 86, 86, '#9389ff', 5, { sides: 6, angle: 16 });
  circle('Pearl', [1535, 133], 11, cream);
  g.open = false;
  g = group('Far rings', '#a8a1fc');
  const rings: [string, number, number, string, number][] = [
    ['Silk', 487, 101, '#ffe2ad', 40],
    ['Filament', 493, 106, coral, 6],
    ['Thread', 452, 70, '#96f0d9', 7],
    ['Track', 529, 136, '#80d9d6', 3],
  ];
  for (const [name, x, y, c, w] of rings)
    form(name + ' · far', center, 'ellipse', x * 2, y * 2, c, w, { angle: tilt });
  g.open = false;
  g = group('Painted planet', coral);
  circle('Planet', center, 257, '#ffe4a6');
  for (const [height, fill] of [
    [-0.83, '#ffb75f'],
    [-0.67, '#ff8352'],
    [-0.55, '#ffb75f'],
    [-0.51, '#ff8451'],
    [-0.26, '#ff6449'],
    [-0.09, '#ee455c'],
    [0.21, '#c23370'],
    [0.49, '#842d7e'],
    [0.65, '#a03b82'],
    [0.79, '#592e75'],
  ] as [number, string][]) {
    place('Latitude ' + height, center, { kind: 'pen', paths: [latitude(257, height, tilt)] }, fill);
  }
  place('Twilight', center, { kind: 'pen', paths: [latitude(257, 0.41, -76)] }, '#371e68', 0, 0.32);
  stroke(
    'Trade winds',
    [723, 319],
    [
      [-83, -2],
      [-24, 3],
      [49, 3],
      [103, -1],
    ],
    '#ffbc72',
    14,
    'Taper'
  );
  stroke(
    'High wind',
    [906, 253],
    [
      [-52, 27],
      [20, 0],
      [98, -39],
    ],
    '#ffe5b1',
    6,
    'Taper'
  );
  stroke(
    'Low wind',
    [884, 537],
    [
      [-71, 26],
      [28, 1],
      [99, -37],
    ],
    '#ff7478',
    7,
    'Bristle'
  );
  g.open = false;
  g = group('Near rings', '#f2c183');
  for (const [name, x, y, c, w] of rings) {
    const arc: Path = { closed: false, knots: ellipse(x, y).knots.slice(1) };
    place(
      name + ' · near',
      center,
      { kind: 'pen', paths: [mapPath(arc, (p) => rotate(p, tilt * rad))] },
      c,
      w
    );
  }
  const bead = circle('Satellite', center, 19, aqua);
  const route = Array.from({ length: 17 }, (_, i) => {
    const a = (132 + 28 * Math.cos((i * Math.PI) / 8)) * rad;
    return plus(center, rotate([529 * Math.cos(a), 136 * Math.sin(a)], tilt * rad));
  });
  for (const [i, p] of route.entries())
    for (const [d, id] of ['x', 'y'].entries())
      insertKey(bead, id, Math.round((i * 119) / 16), p[d], 'Linear');
  g.open = false;
  g = group('Light & motion', '#ffb773');
  const light = form('Sun glint', [691, 172], 'flare', 388, 388, '#ff9a5e', 0, {
    angle: 45,
    rays: 15,
    ghosts: 4,
    halo: 101,
  });
  animate(light, 'opacity', [85, 45, 93, 60, 85]);
  const lead = star('North star', [1408, 230], 76, cream, 4, 26, -8);
  animate(lead, 'rot', [0, 39, 90]);
  for (const id of ['sx', 'sy']) animate(lead, id, [100, 72, 100, 84, 100]);
  return { sc, lead };
}
