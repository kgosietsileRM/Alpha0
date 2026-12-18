import { makeLayer } from '@/model/factory';
import type { Layer, Scene, Point, Stroke } from '@/model/types';
import { insertKey } from '@/model/tracks';
import { rnd, seedRand } from '@/model/math';

// Construction tools for Tideglass. All of these shapes remain ordinary pen
// paths. Nothing in the compositor or player is specific to the example.
const { sin, cos, PI } = Math;
const TAU = 2 * PI;
const gold = '#ffcf77',
  shell = '#ffefbe',
  pink = '#fb7b60',
  deep = '#102541',
  ink = '#091934';
export function key(l: Layer, k: string, points: [number, number][], e = 'Ease In Out') {
  for (const [f, v] of points) insertKey(l, k, f, v, e);
}
const rounded = ([x, y]: Point): Point => [rnd(x), rnd(y)];
export class Pen {
  layer: Layer;
  strokes: Stroke[];
  constructor(sc: Scene, name: string, color = '#61bfb5') {
    this.layer = makeLayer('vector', name, '', sc, color);
    this.layer.inkPath = true;
    this.strokes = this.layer.drawings![1].strokes;
    sc.layers.unshift(this.layer);
  }
  xy([x, y]: Point): Point {
    return [rnd(x - this.layer.props.x.v), rnd(y - this.layer.props.y.v)];
  }
  poly(fill: string, points: Point[], alpha = 1, w = 0, stroke = fill) {
    const art: Stroke = {
      color: stroke,
      pts: [],
      w,
      alpha,
      art: {
        fill: fill || undefined,
        kind: 'pen',
        paths: [{ closed: !!fill, knots: points.map((p) => ({ p: this.xy(p) })) }],
      },
    };
    this.strokes.push(art);
    return art;
  }
  line(c: string, w: number, p: Point[], alpha = 1) {
    return this.poly('', p, alpha, w, c);
  }
  rect(c: string, x: number, y: number, w: number, h: number, alpha = 1) {
    return this.poly(
      c,
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      alpha
    );
  }
  disc(c: string, x: number, y: number, r: number, alpha = 1, height = r, w = 0, stroke = c) {
    const oval = this.poly(c, [], alpha, w, stroke),
      path = oval.art!.paths[0];
    path.closed = true;
    for (let i = 0; i < 4; i++) {
      const t = (i * PI) / 2,
        X = cos(t),
        Y = sin(t),
        q = 0.55228475;
      path.knots.push({
        p: this.xy([x + r * X, y + height * Y]),
        i: rounded([q * r * Y, -q * height * X]),
        o: rounded([-q * r * Y, q * height * X]),
      });
    }
    return oval;
  }
  fade(stroke: Stroke, last: string, a: Point, b: Point, radial = false) {
    const h = stroke.art!;
    h.paint = { type: radial ? 'Radial' : 'Linear', a: this.xy(a), b: this.xy(b), first: h.fill!, last };
  }
  star(x: number, y: number, r: number, c = shell, k = 1) {
    this.poly(
      c,
      Array.from({ length: 8 }, (_, i): Point => {
        const t = (i * PI) / 4,
          s = r * (i % 2 ? 0.255 : 1);
        return [x + cos(t) * s, y + sin(t) * s * 1.33];
      }),
      k
    );
  }
}
function arc(x: number, y: number, r: number, a = -PI, b = 0): Point[] {
  return Array.from({ length: 18 }, (_, i) => [
    x + r * cos(a + ((b - a) * i) / 17),
    y + r * sin(a + ((b - a) * i) / 17),
  ]);
}
function gannet(p: Pen, x: number, y: number, s: number, tilt: number, color: string) {
  const points: Point[] = [
    [-31, -9],
    [-17, -8],
    [-7, -5],
    [0, 1],
    [6, -4],
    [20, -8],
    [30, -6],
    [18, -5],
    [9, -1],
    [1, 6],
    [-3, 6],
    [-14, -3],
  ];
  p.poly(
    color,
    points.map(([u, v]): Point => [x + s * (u - tilt * v), y + s * (v + tilt * u)])
  );
}
/** The red sail's albedo is a real composition. Open it in Assets and edit
 * the block print to change the sail, the tension test and the 3D card. */
export function printDesign(sc: Scene) {
  const p = new Pen(sc, '01 · Persimmon', pink);
  p.fade(p.rect('#ffbf53', -2, -2, 324, 324), '#dc3044', [170, 0], [210, 300]);
  for (let j = 0; j < 8; j++) {
    const y = 44 * j;
    p.poly(
      '#bd2145',
      [
        [-2, y + 12],
        [322, y - 40],
        [322, y - 25],
        [-2, y + 28],
      ],
      0.28
    );
    p.line(
      '#ffe1a0',
      1.6,
      [
        [-2, y + 30],
        [322, y - 22],
      ],
      0.26
    );
  }
  const q = new Pen(sc, '02 · Sun seal', gold);
  const x = 201,
    y = 159;
  for (let j = 0; j < 48; j++) {
    const t = (j * TAU) / 48;
    const at = (d: number): Point => [x + d * cos(t), y + d * sin(t)];
    q.line(shell, j % 4 ? 1.7 : 3.7, [at(76), at(j % 4 ? 81 : 89)], 0.92);
  }
  q.disc('', x, y, 70, 1, 70, 2.4, shell);
  q.disc(shell, x, y, 63);
  q.disc('#ff9062', x - 11, y - 6, 35);
  q.disc(shell, x - 21, y - 15, 35);
  const flock = new Pen(sc, '03 · Flock', deep);
  gannet(flock, 195, 153, 1.08, -0.25, deep);
  gannet(flock, 227, 170, 0.59, -0.06, deep);
  gannet(flock, 169, 183, 0.39, 0.2, deep);
  const water = new Pen(sc, '04 · Overlapping waves');
  for (let j = 0; j < 5; j++)
    for (let i = -1; i < 5; i++) {
      const cx = i * 81 + (j % 2) * 40.5,
        cy = 256 + j * 24;
      water.poly(j % 2 ? deep : '#174261', [...arc(cx, cy, 41), [cx + 41, cy + 43], [cx - 41, cy + 43]]);
      for (const r of [40, 33, 26, 19, 12])
        water.line(r > 39 ? shell : '#61d8c7', r > 39 ? 2.3 : 1.5, arc(cx, cy, r));
    }
  for (const [x, w] of [
    [296, 3],
    [302, 1.4],
    [311, 1.5],
  ] as const)
    water.rect(gold, x, 0, w, 320);
  for (let i = 0; i < 24; i++)
    water.poly(shell, [
      [304, i * 14],
      [309, i * 14 + 4],
      [304, i * 14 + 8],
    ]);
}
function stars(sc: Scene) {
  const p = new Pen(sc, 'North star · sparkle', gold),
    r = seedRand(278);
  for (let j = 0; j < 72; j++) {
    const x = r() * 962,
      y = r() * 188;
    if (Math.hypot(x - 719, y - 248) < 158) continue;
    if (j % 7 === 0) p.star(x, y, r() * 3 + 1.9, shell, r() * 0.5 + 0.5);
    else p.disc(shell, x, y, 0.6 + r(), r() * 0.6 + 0.3);
  }
  p.star(178, 97, 11);
  p.disc('', 178, 97, 9, 0.46, 9, 0.9, gold);
  key(p.layer, 'opacity', [
    [0, 70],
    [30, 100],
    [51, 57],
    [78, 100],
    [111, 45],
    [143, 72],
  ]);
}
export function horizon(sc: Scene) {
  const p = new Pen(sc, 'Evening · atmosphere', '#a591e6');
  p.fade(p.rect('#0f2350', -2, -2, 964, 366), '#348790', [100, 8], [100, 269]);
  p.fade(p.rect('#348790', -2, 235, 964, 160), '#ffbf81', [320, 235], [320, 352]);
  p.fade(p.disc('#ffd990', 716, 264, 301, 0.58), '#3f8993', [716, 264], [970, 264], true);
  p.disc('', 716, 248, 167, 0.43, 167, 1.2, shell);
  p.disc('', 716, 248, 175, 0.27, 175, 0.8, gold);
  for (let j = 0; j < 64; j++) {
    const t = (TAU * j) / 64;
    const r = j % 4 ? 171 : 178;
    p.line(
      shell,
      j % 4 ? 0.8 : 1.4,
      [
        [716 + 167 * cos(t), 248 + 167 * sin(t)],
        [716 + r * cos(t), 248 + r * sin(t)],
      ],
      0.58
    );
  }
  p.fade(p.disc(shell, 716, 248, 148), '#ffb77b', [717, 101], [717, 352]);
  stars(sc);
  const wind = new Pen(sc, 'Long clouds', '#8abfd8');
  for (const [x, y, w] of [
    [75, 149, 170],
    [178, 173, 201],
    [231, 228, 84],
    [85, 247, 152],
    [916, 113, 106],
    [887, 197, 180],
    [956, 219, 136],
    [644, 260, 91],
  ]) {
    wind.poly(
      '#ffdba3',
      [
        [x - w, y],
        [x - 0.36 * w, y - 4],
        [x - 0.18 * w, y - 9],
        [x + 0.08 * w, y - 9],
        [x + 0.32 * w, y - 5],
        [x + 0.57 * w, y - 6],
        [x + w, y],
        [x + 0.4 * w, y + 1],
      ],
      0.6
    );
    wind.line(
      gold,
      1.4,
      [
        [x - w * 0.57, y + 5],
        [x - w * 0.08, y + 5],
      ],
      0.7
    );
  }
  key(
    wind.layer,
    'x',
    [
      [0, 540],
      [143, 390],
    ],
    'Linear'
  );
  const birds = new Pen(sc, 'Returning birds', ink);
  for (const [x, y, s, a] of [
    [775, 159, 0.68, 0.1],
    [818, 161, 0.51, -0.26],
    [808, 181, 0.28, 0.15],
    [158, 215, 0.39, 0.06],
    [202, 205, 0.53, -0.08],
    [241, 193, 0.32, -0.14],
  ])
    gannet(birds, x, y, s, a, deep);
  key(
    birds.layer,
    'x',
    [
      [0, 563],
      [143, 353],
    ],
    'Linear'
  );
  key(birds.layer, 'y', [
    [0, 278],
    [43, 259],
    [100, 283],
    [143, 242],
  ]);
  const hills = new Pen(sc, 'Islands · distance', '#6577a3');
  const r = seedRand(2586);
  for (const [i, c] of ['#607c94', '#324f70', '#133c58', '#0e2e4e'].entries()) {
    const points: Point[] = [];
    for (let j = -7; j < 68; j++) {
      const x = j * 17;
      const scale = 1 - 0.91 * Math.exp(-(((x - 654) / 237) ** 2));
      const ridge =
        sin(j * 0.36 + i * 3.5) * 16 +
        sin(j * 0.81 - i * 2.6) * 7 +
        sin(j * 0.2) * 26 +
        cos(j * 0.08) * 18 +
        r() * 9;
      const y = 357 - (108 - 20 * i + ridge) * scale + 11 * i;
      points.push([x, y]);
      if (i < 3 && j % 5 === 0) points.push([x + 5, y + 1]);
    }
    hills.poly(c, [...points, [1165, 386], [-124, 386]]);
  }
  key(
    hills.layer,
    'x',
    [
      [0, 498],
      [143, 453],
    ],
    'Linear'
  );
  const sea = new Pen(sc, 'Sea · sun path');
  sea.fade(sea.rect('#489696', -3, 348, 966, 195), ink, [400, 348], [400, 517]);
  for (let i = 0; i < 92; i++) {
    const x = 960 * r(),
      y = 349 + r() * 140;
    sea.line(
      i % 3 ? '#67c5b4' : '#082e51',
      0.6 + r() * 2.2,
      [
        [x, y],
        [x + r() * 65, y],
      ],
      r() * 0.55
    );
  }
  const path = new Pen(sc, 'Sun glitter', gold);
  for (let i = 0; i < 61; i++) {
    const y = 350 + i * 1.95,
      x = 719 + (r() - 0.5) * (1 + i / 20) * 40,
      w = (138 - i * 1.95) * (0.27 + 0.65 * r());
    path.line(
      i % 3 ? shell : '#ff994e',
      0.9 + r() * 2.2,
      [
        [x - w * 0.5, y],
        [x + w * 0.5, y],
      ],
      0.27 + r() * 0.7
    );
  }
  key(path.layer, 'sx', [
    [0, 103],
    [33, 91],
    [64, 106],
    [98, 98],
    [129, 107],
    [143, 100],
  ]);
}
export function deck(sc: Scene) {
  const a = new Pen(sc, 'Mahogany hull', pink);
  const keel: Point[] = [
    [293, 342],
    [378, 361],
    [600, 360],
    [684, 349],
    [744, 323],
    [719, 360],
    [690, 390],
    [640, 407],
    [402, 414],
    [338, 397],
    [320, 366],
  ];
  a.fade(a.poly(ink, keel, 1, 4, ink), '#31445c', [490, 362], [490, 402]);
  a.poly('#cb4350', [
    [298, 346],
    [378, 361],
    [600, 360],
    [684, 349],
    [739, 327],
    [709, 360],
    [597, 374],
    [368, 373],
    [326, 362],
  ]);
  a.line(gold, 3.2, keel.slice(0, 6));
  a.line('#ffae68', 2, [
    [328, 368],
    [370, 379],
    [594, 380],
    [691, 370],
    [708, 362],
  ]);
  for (let j = 0; j < 9; j++) {
    const x = 387 + j * 30;
    a.disc(gold, x, 389, 5, 1, 5, 1.4, '#bc6441');
    a.disc(shell, x - 1, 388, 2.5);
  }
  a.star(714, 349, 6);
  a.poly('#ff9145', [
    [311, 348],
    [289, 315],
    [293, 308],
    [304, 320],
    [322, 349],
  ]);
  a.disc(shell, 293, 311, 4);
  a.line(ink, 7, [
    [563, 72],
    [558, 365],
  ]);
  a.line('#ce7242', 2.5, [
    [565, 73],
    [560, 363],
  ]);
  a.line(ink, 2.2, [
    [296, 345],
    [563, 77],
    [739, 326],
  ]);
  a.line(ink, 4, [
    [323, 331],
    [565, 332],
  ]);
  a.line(gold, 1.7, [
    [325, 330],
    [563, 331],
  ]);
  a.poly(pink, [
    [560, 71],
    [508, 63],
    [481, 69],
    [451, 58],
    [472, 79],
    [502, 82],
    [515, 75],
    [560, 83],
  ]);
  a.disc(gold, 563, 70, 6, 1, 6, 2, ink);
  a.rect(ink, 438, 337, 102, 27);
  a.poly('#ce4b48', [
    [424, 337],
    [445, 322],
    [532, 322],
    [550, 337],
  ]);
  a.rect(gold, 426, 335, 121, 3);
  for (let j = 0; j < 6; j++) a.rect(j % 3 ? gold : shell, 446 + 15 * j, 343, 10, 11);
  for (const [x, y] of [
    [337, 308],
    [685, 306],
  ]) {
    a.line(ink, 1.6, [
      [x, y - 16],
      [x, y + 22],
    ]);
    a.disc('#ed5036', x, y + 23, 7, 1, 11);
    a.disc(shell, x, y + 22, 3, 1, 9);
    a.rect(ink, x - 4, y + 11, 8, 4);
    a.rect(gold, x - 4, y + 32, 8, 3);
  }
  return a.layer;
}
export function waves(sc: Scene) {
  const wake = new Pen(sc, 'Wake · flecks', shell);
  const r = seedRand(4567);
  wake.disc(ink, 517, 411, 224, 0.74, 14);
  for (let q = 0; q < 55; q++) {
    const x = q % 2 ? 638 + 87 * r() : 240 + 154 * r(),
      y = 390 + 24 * r();
    wake.line(
      shell,
      1 + r() * 2,
      [
        [x, y],
        [x + 5 + r() * 23, y - 2 * r()],
      ],
      0.79
    );
  }
  for (let j = 0; j < 20; j++) wake.disc(shell, 658 + r() * 78, 380 + r() * 25, r() * 1.9 + 0.47, 0.76);
  key(
    wake.layer,
    'x',
    [
      [0, 411],
      [143, 549],
    ],
    'Linear'
  );
  key(wake.layer, 'y', [
    [0, 273],
    [35, 265],
    [67, 274],
    [97, 265],
    [128, 275],
    [143, 270],
  ]);
  for (let j = 0; j < 4; j++) {
    const t = new Pen(sc, ['Tide · foam', 'Tide · jade', 'Tide · cobalt', 'Tide · foreground'][j]);
    const y = 415 + j * 39,
      scale = 0.8 + j * 0.21;
    const bank = (x: number) =>
      y + scale * (10 * sin(0.022 * x + 2.4 * j) + 6 * cos(0.045 * x + j) + 1.6 * cos(0.108 * x));
    const pts: Point[] = Array.from({ length: 305 }, (_, i) => {
      const x = i * 6 - 447;
      return [x, bank(x)];
    });
    const c = ['#1c7e8a', '#144b6a', '#102e53', '#0a1936'][j];
    t.fade(
      t.poly(c, [...pts, [1390, 680], [-447, 680]]),
      j === 3 ? '#071730' : '#122744',
      [480, y - 14],
      [480, y + 48]
    );
    t.line(j === 0 ? '#92e6d4' : '#2c8b99', j === 0 ? 3 : 1.4, pts, 0.87);
    for (let k = 0; k < 42; k++) {
      const x = -300 + r() * 1520,
        dy = 4 + r() * 23;
      t.line(
        k % 4 ? '#6bd1bd' : gold,
        1 + r() * 1.4,
        Array.from({ length: 4 + Math.floor(r() * 9) }, (_, i) => [x + i * 5, bank(x + i * 5) + dy]),
        k % 4 ? 0.35 : 0.61
      );
    }
    for (let k = 0; k < 12; k++) {
      const x = -206 + r() * 1430;
      t.star(x, bank(x) + r() * 13, 1.5 + r() * 3.1, k % 2 ? shell : '#7de8dc', 0.83);
    }
    key(
      t.layer,
      'x',
      [
        [0, 570 + j * 47],
        [143, 390 - j * 62],
      ],
      'Linear'
    );
    key(t.layer, 'y', [
      [0, 274],
      [28, 266],
      [67, 274],
      [106, 266],
      [143, 274],
    ]);
  }
}
