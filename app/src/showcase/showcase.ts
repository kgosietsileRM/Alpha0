import { makeLayer, makeScene, newProject } from '@/model/factory';
import { uid } from '@/model/math';
import { insertKey, prop, putCel } from '@/model/tracks';
import type { Layer, Point, Project, Scene, Stroke } from '@/model/types';
import { installSpace, layerEntry, type Spatial } from '@/space/data';
import { frameOf, namedAngle } from '@/space/angles';
import { stagePose } from '@/space/pose';
import { rawValue } from '@/model/interpolate';
import { appendBone, channel as boneChannel, createRig, labelBone } from '@/flat/rig';
import { syncInstance } from '@/flat/assets';
import { registerPart } from '@/puppet/author';
import { surface as makeMaterial } from '@/surface/model';
import { bindMaterial } from '@/surface/uv';
import { factory } from '@/studio/settings';
import { createNode } from '@/nodes/graph';
import type { GraphNode, NodeGraph, Wire } from '@/nodes/types';

/** Aurora — the one shipped showcase. Five short acts, each a normal editable
 * scene (titles, frame-by-frame drawing, a bone-rigged character with linked
 * instances, a lit 3D plaza and a live node graph), nested as compositions in
 * the Finale root scene with crossfades, a grade and synthesized sound.
 * Everything is procedural layer data: no media files, no baked renders. */
export const SHOWCASE_NAME = 'Aurora · Alpha0 Showcase';

const W = 1920,
  H = 1080,
  ACT = 144;

const key = (l: Layer, k: string, at: [number, number][], e = 'Ease In Out') => {
  for (const [f, v] of at) insertKey(l, k, f, v, e);
};
const set = (l: Layer, v: Record<string, number>) => {
  for (const [k, n] of Object.entries(v)) prop(l, k).v = n;
  return l;
};
const add = (sc: Scene, l: Layer) => {
  sc.layers.push(l);
  return l;
};
const poly = (color: string, points: Point[], alpha?: number): Stroke => ({
  w: 0,
  color,
  alpha,
  pts: [],
  art: { kind: 'pen', fill: color, paths: [{ closed: true, knots: points.map((p) => ({ p })) }] },
});
const line = (color: string, w: number, ...pts: Point[]): Stroke => ({ color, w, pts });
function ellipsePts(cx: number, cy: number, rx: number, ry: number, turn = 0, steps = 26): Point[] {
  const a = (turn * Math.PI) / 180;
  return Array.from({ length: steps }, (_, i): Point => {
    const u = (2 * Math.PI * i) / steps,
      x = rx * Math.cos(u),
      y = ry * Math.sin(u);
    return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)];
  });
}
/** Tapered quad between two joints, for limbs and other two-bone shapes. */
function capsule(a: Point, b: Point, w1: number, w2: number): Point[] {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    len = Math.hypot(dx, dy) || 1,
    nx = (-dy / len) * 0.5,
    ny = (dx / len) * 0.5;
  return [
    [a[0] + nx * w1, a[1] + ny * w1],
    [b[0] + nx * w2, b[1] + ny * w2],
    [b[0] - nx * w2, b[1] - ny * w2],
    [a[0] - nx * w1, a[1] - ny * w1],
  ];
}
function shape(sc: Scene, name: string, kind: string, fill: string, x: number, y: number, w: number, h: number) {
  const l = makeLayer('shape', name, '', sc, fill);
  l.shape = kind;
  l.fill = fill;
  set(l, { x, y, width: w, height: h });
  return l;
}
function textL(sc: Scene, name: string, body: string, x: number, y: number, size: number, fill: string) {
  const l = makeLayer('text', name, '', sc, fill);
  l.text = body;
  l.fill = fill;
  l.bold = true;
  l.align = 'center';
  set(l, { x, y, size });
  return l;
}
function skyBands(sc: Scene, colors: [string, string, string, string]) {
  const heights = [302, 262, 252, 286];
  let top = -2;
  colors.forEach((c, i) => {
    const h = heights[i];
    add(sc, shape(sc, 'Sky ' + (i + 1), 'Rectangle', c, sc.w / 2, top + h / 2, sc.w + 8, h + 4));
    top += h;
  });
}
function marks(sc: Scene, list: [number, string, string][]) {
  sc.markers = list.map(([f, name, color], i) => ({ id: 'm' + i + '-' + f, f, name, color }));
}
function fx(l: Layer, id: string, type: string, v: number, color?: string) {
  l.fx.push(color ? { id, type, color } : { id, type });
  prop(l, id).v = v;
  return l;
}

// ---------------------------------------------------------------- Act 1 · Dawn
function actDawn(): Scene {
  const sc = makeScene('01 · Dawn Title', W, H, 24, ACT);
  const cam = add(sc, makeLayer('camera', 'Camera 01', '', sc, '#838eee'));
  key(cam, 'zoom', [
    [0, 100],
    [72, 110],
    [143, 104],
  ]);
  key(cam, 'y', [
    [0, 556],
    [143, 532],
  ]);
  // Title letters rise and settle, staggered.
  'AURORA'.split('').forEach((ch, i) => {
    const l = textL(sc, 'Letter ' + ch, ch, 960 + (i - 2.5) * 242, 540, 215, '#fff3d6');
    set(l, { size: 215 });
    key(l, 'y', [
      [i * 6, 868],
      [i * 6 + 34, 540],
    ]);
    key(l, 'opacity', [
      [i * 6, 0],
      [i * 6 + 20, 100],
    ]);
    key(l, 'rot', [
      [i * 6, -7],
      [i * 6 + 34, 0],
    ]);
    add(sc, l);
  });
  const sub = textL(sc, 'Subtitle', 'A N I M A T I O N   S T U D I O', 960, 714, 36, '#ffd9a0');
  key(sub, 'opacity', [
    [30, 0],
    [70, 100],
    [130, 100],
    [143, 55],
  ]);
  key(sub, 'x', [
    [30, 896],
    [143, 960],
  ]);
  add(sc, sub);
  // Birds cross the sky on cycling drawings.
  const birds = add(sc, makeLayer('vector', 'Birds', '', sc, '#2a2140'));
  birds.drawings = {};
  for (let d = 1; d <= 4; d++) {
    const flap = d % 2 ? -16 : 14;
    const spots: Point[] = [
      [-350, 40],
      [-150, -44],
      [60, 26],
      [310, -30],
    ];
    birds.drawings[d] = {
      strokes: spots.map(([x, y]) => line('#2a2140', 11, [x - 40, y - flap * 0.4], [x, y + flap], [x + 40, y - flap * 0.4])),
      variant: d,
    };
  }
  birds.cels = [];
  for (let f = 0; f < ACT; f += 6) putCel(birds, f, ((f / 6) % 4) + 1);
  set(birds, { y: 300 });
  key(
    birds,
    'x',
    [
      [0, -280],
      [143, 2180],
    ],
    'Linear'
  );
  key(birds, 'y', [
    [0, 302],
    [36, 258],
    [72, 314],
    [108, 266],
    [143, 298],
  ]);
  // Sun with a soft halo, rising behind the ridges.
  const halo = shape(sc, 'Sun halo', 'Ellipse', '#ffb35c', 960, 470, 660, 660);
  halo.blend = 'Screen';
  set(halo, { opacity: 30 });
  key(halo, 'y', [
    [0, 706],
    [143, 470],
  ]);
  add(sc, halo);
  const sun = shape(sc, 'Sun', 'Ellipse', '#ffd76e', 960, 470, 400, 400);
  fx(sun, 'dawnGlow', 'glow', 55, '#ffbe6e');
  key(sun, 'dawnGlow', [
    [0, 52],
    [143, 82],
  ]);
  key(sun, 'y', [
    [0, 706],
    [143, 470],
  ]);
  add(sc, sun);
  // Parallax ridges.
  const farPts: Point[] = [
    [-1250, 150],
    [-980, -46],
    [-760, 58],
    [-520, -92],
    [-300, 18],
    [-90, -62],
    [140, 28],
    [360, -82],
    [580, 8],
    [820, -52],
    [1050, 38],
    [1250, -22],
    [1250, 230],
    [-1250, 230],
  ];
  const far = add(sc, makeLayer('vector', 'Far ridges', '', sc, '#5b3a6e'));
  set(far, { y: 646 });
  far.drawings![1].strokes = [poly('#5b3a6e', farPts)];
  key(
    far,
    'x',
    [
      [0, 1020],
      [143, 900],
    ],
    'Linear'
  );
  const nearPts: Point[] = [
    [-1250, 70],
    [-700, -32],
    [-200, 52],
    [300, -22],
    [800, 42],
    [1250, -12],
    [1250, 210],
    [-1250, 210],
  ];
  const near = add(sc, makeLayer('vector', 'Near hills', '', sc, '#33224a'));
  set(near, { y: 806 });
  near.drawings![1].strokes = [poly('#33224a', nearPts)];
  key(
    near,
    'x',
    [
      [0, 1080],
      [143, 840],
    ],
    'Linear'
  );
  const mist = shape(sc, 'Mist', 'Rectangle', '#ffcf9e', 960, 908, 2200, 150);
  mist.blend = 'Screen';
  set(mist, { opacity: 24 });
  add(sc, mist);
  // Early stars fade as the sun climbs.
  [
    [240, 170, 16],
    [520, 90, 12],
    [1420, 130, 18],
    [1680, 240, 13],
    [760, 200, 10],
    [1180, 80, 11],
  ].forEach(([x, y, s], i) => {
    const st = shape(sc, 'Star ' + (i + 1), 'Ellipse', '#fff6d9', x, y, s, s);
    key(st, 'opacity', i % 2 ? [[0, 88], [80, 30], [143, 62]] : [[0, 45], [66, 100], [143, 38]]);
    add(sc, st);
  });
  skyBands(sc, ['#1b1440', '#4a2a72', '#c74b6d', '#ff9e5e']);
  marks(sc, [
    [0, 'Sunrise', '#ffd76e'],
    [64, 'Title lock', '#ff9e5e'],
    [124, 'Crossfade', '#c74b6d'],
  ]);
  sc.notes = { 0: { action: 'Sunrise' }, 64: { action: 'Title lock' } };
  sc.guides = [{ id: 'dawn-centre', axis: 'y', position: 540 }];
  return sc;
}

// ---------------------------------------------------------------- Act 2 · Fox
function foxStrokes(p: number): Stroke[] {
  const s = Math.sin,
    c = Math.cos,
    t = 2 * Math.PI * p,
    oy = 9 * s(t);
  const body: Point[] = [
    [172, -44],
    [92, -78],
    [-80, -74],
    [-186, -38],
    [-216, 6],
    [-162, 48],
    [-40, 72],
    [112, 68],
    [176, 24],
  ].map(([x, y]) => [x, y + oy]);
  const saddle = poly('#d95f2a', [
    [150, -52 + oy],
    [70, -76 + oy],
    [-110, -68 + oy],
    [-180, -34 + oy],
    [-60, -38 + oy],
    [90, -40 + oy],
  ]);
  const belly = poly('#ffe8c9', [
    [-150, 34 + oy],
    [-30, 62 + oy],
    [110, 56 + oy],
    [150, 22 + oy],
    [40, 40 + oy],
    [-90, 44 + oy],
  ]);
  const head: Point[] = [
    [118, -92 + oy],
    [184, -118 + oy],
    [238, -94 + oy],
    [286, -52 + oy],
    [302, -36 + oy],
    [252, -16 + oy],
    [192, -24 + oy],
    [140, -46 + oy],
  ];
  const ear = (pts: Point[], col: string) => poly(col, pts.map(([x, y]) => [x, y + oy] as Point));
  const cheek = poly('#ffe8c9', [
    [176, -38 + oy],
    [250, -22 + oy],
    [216, 2 + oy],
    [168, -8 + oy],
  ]);
  const nose = poly('#40241c', [
    [284, -48 + oy],
    [304, -34 + oy],
    [280, -20 + oy],
  ]);
  const eye = poly('#40241c', ellipsePts(216, -72 + oy, 9, 6, -18, 10));
  const tailWave = 26 * s(t + 0.7);
  const tail = poly('#f2813f', [
    [-198, -18 + oy],
    [-300, -34 + tailWave],
    [-386, 8 + tailWave * 1.5],
    [-332, 58 + tailWave],
    [-238, 42 + oy],
    [-202, 22 + oy],
  ]);
  const tailTip = poly('#ffe8c9', [
    [-386, 8 + tailWave * 1.5],
    [-336, -16 + tailWave * 1.2],
    [-292, -6 + tailWave],
    [-332, 58 + tailWave],
  ]);
  const leg = (hip: Point, phase: number, col: string) => {
    const knee: Point = [hip[0] + 58 * s(t + phase), hip[1] + 68 + 14 * c(t + phase)],
      foot: Point = [knee[0] + 66 * s(t + phase + 1.1), hip[1] + 132 + 20 * s(t + phase + 1.9)];
    return [poly(col, capsule(hip, knee, 27, 19)), poly(col, capsule(knee, foot, 18, 11))];
  };
  const front: Point = [128, 34 + oy],
    hind: Point = [-142, 32 + oy];
  return [
    ...leg([front[0] - 16, front[1] + 6], 0.5, '#c65a28'),
    ...leg([hind[0] - 16, hind[1] + 6], Math.PI + 0.5, '#c65a28'),
    tail,
    tailTip,
    poly('#f2813f', body),
    saddle,
    belly,
    ...leg(front, 0, '#f2813f'),
    ...leg(hind, Math.PI, '#f2813f'),
    ear(
      [
        [148, -104],
        [164, -176],
        [202, -112],
      ],
      '#f2813f'
    ),
    ear(
      [
        [204, -116],
        [236, -168],
        [256, -102],
      ],
      '#e8742f'
    ),
    ear(
      [
        [164, -176],
        [178, -146],
        [158, -140],
      ],
      '#40241c'
    ),
    poly('#f2813f', head),
    cheek,
    nose,
    eye,
  ];
}
function ribbonStrokes(p: number): Stroke[] {
  const w = Math.sin(2 * Math.PI * p) * 22;
  return [
    poly('#2fd4c4', [
      [0, -16],
      [-118, -34 + w * 0.4],
      [-232, -8 + w],
      [-214, 28 + w],
      [-108, 22 + w * 0.5],
      [-4, 18],
    ]),
    poly('#ffe8c9', [
      [-196, -14 + w * 0.8],
      [-232, -8 + w],
      [-214, 28 + w],
      [-182, 16 + w * 0.8],
    ]),
  ];
}
function actFox(): Scene {
  const sc = makeScene('02 · Fox Run', W, H, 24, ACT);
  const cam = add(sc, makeLayer('camera', 'Camera 01', '', sc, '#838eee'));
  key(cam, 'x', [
    [0, 640],
    [72, 820],
    [143, 920],
  ]);
  key(cam, 'zoom', [
    [0, 102],
    [143, 112],
  ]);
  // Foreground grass whip-pans past.
  const grassPts: Point[] = [];
  for (let x = -1500; x <= 1500; x += 100) grassPts.push([x, (x / 100) % 2 === 0 ? -118 : -34]);
  grassPts.push([1500, 140], [-1500, 140]);
  const grass = makeLayer('vector', 'Foreground grass', '', sc, '#1f2b1e');
  set(grass, { y: 1008 });
  grass.drawings![1].strokes = [poly('#1f2b1e', grassPts)];
  key(
    grass,
    'x',
    [
      [0, 1440],
      [143, 480],
    ],
    'Linear'
  );
  add(sc, grass);
  // Fox: twelve drawings on twos, gallop cycle, decelerating run.
  const fox = makeLayer('drawing', 'Fox', '', sc, '#f2813f');
  fox.drawings = {};
  for (let d = 1; d <= 12; d++) fox.drawings[d] = { strokes: foxStrokes((d - 1) / 12), variant: d };
  fox.cels = [];
  for (let f = 0; f < ACT; f += 2) putCel(fox, f, ((f / 2) % 12) + 1);
  key(fox, 'x', [
    [0, 470],
    [48, 760],
    [96, 915],
    [143, 962],
  ]);
  const bob: [number, number][] = [];
  for (let f = 0; f <= 120; f += 6) bob.push([f, 618 + ((f / 6) % 2 ? -24 : 8)]);
  bob.push([132, 630], [143, 640]);
  key(fox, 'y', bob);
  const pitch: [number, number][] = [];
  for (let f = 0; f <= 120; f += 12) pitch.push([f, (f / 12) % 2 ? 3 : -3.5]);
  pitch.push([143, 0]);
  key(fox, 'rot', pitch);
  set(fox, { y: 618 });
  // Ribbon parented to the fox; its turn is linked to the fox with a delay.
  const ribbon = makeLayer('drawing', 'Ribbon', '', sc, '#2fd4c4');
  ribbon.parent = fox.id;
  set(ribbon, { x: 196, y: -34 });
  ribbon.drawings = {};
  for (let d = 1; d <= 4; d++) ribbon.drawings[d] = { strokes: ribbonStrokes((d - 1) / 4), variant: d };
  ribbon.cels = [];
  for (let f = 0; f < ACT; f += 6) putCel(ribbon, f, ((f / 6) % 4) + 1);
  prop(ribbon, 'rot').link = { id: fox.id, k: 'rot', delay: 6, mul: 1, offset: 0 };
  add(sc, ribbon);
  add(sc, fox);
  // Dust puffs at the gallop beats.
  [
    [640, 806, 12],
    [830, 822, 44],
    [930, 812, 78],
    [1010, 826, 106],
  ].forEach(([x, y, f0], i) => {
    const puff = shape(sc, 'Dust ' + (i + 1), 'Ellipse', '#e8b98a', x, y, 58, 30);
    set(puff, { opacity: 0 });
    key(puff, 'opacity', [
      [f0, 0],
      [f0 + 5, 52],
      [f0 + 14, 0],
    ]);
    add(sc, puff);
  });
  // Speed-line bursts.
  const lines = makeLayer('vector', 'Speed lines', '', sc, '#fff3d0');
  lines.blend = 'Screen';
  set(lines, { x: 1080, y: 420, opacity: 85 });
  lines.drawings = {};
  for (let d = 1; d <= 3; d++) {
    const strokes: Stroke[] = [];
    for (let i = 0; i < 7; i++) {
      const y = -190 + i * 62 + ((i * 37 + d * 19) % 24),
        len = 220 + ((i * 53 + d * 71) % 320),
        x = -420 + ((i * 97 + d * 43) % 520);
      strokes.push(poly(i % 3 ? '#fff3d0' : '#ffb166', [[x, y], [x + len, y - 6], [x + len, y + 5], [x, y + 8]], 0.85));
    }
    lines.drawings[d] = { strokes, variant: d };
  }
  lines.cels = [];
  for (const [a, b, d] of [
    [13, 56, 1],
    [63, 98, 2],
    [105, 130, 3],
  ] as [number, number, number][]) {
    for (let f = a, i = 0; f < b; f += 9, i++) putCel(lines, f, (i % 3) + 1 === d ? d : ((i + d) % 3) + 1);
    if (b !== 130) putCel(lines, b, 0);
  }
  add(sc, lines);
  // Parallax meadow and hills.
  const meadowPts: Point[] = Array.from({ length: 13 }, (_, i): Point => [
    -1500 + i * 250,
    i % 2 ? -18 : 22,
  ]);
  meadowPts.push([1500, 170], [-1500, 170]);
  const meadow = makeLayer('vector', 'Meadow', '', sc, '#6e4468');
  set(meadow, { y: 792 });
  meadow.drawings![1].strokes = [poly('#6e4468', meadowPts)];
  key(
    meadow,
    'x',
    [
      [0, 1500],
      [143, 420],
    ],
    'Linear'
  );
  add(sc, meadow);
  const hillPts: Point[] = [
    [-1500, 120],
    [-1150, -30],
    [-820, 60],
    [-480, -70],
    [-140, 30],
    [220, -50],
    [560, 40],
    [900, -40],
    [1230, 30],
    [1500, -10],
    [1500, 200],
    [-1500, 200],
  ];
  const hills = makeLayer('vector', 'Far hills', '', sc, '#452a52');
  set(hills, { y: 612 });
  hills.drawings![1].strokes = [poly('#452a52', hillPts)];
  key(
    hills,
    'x',
    [
      [0, 1400],
      [143, 520],
    ],
    'Linear'
  );
  add(sc, hills);
  const sun = shape(sc, 'Sun', 'Ellipse', '#ffcf87', 330, 300, 230, 230);
  fx(sun, 'foxGlow', 'glow', 42, '#ffbe6e');
  add(sc, sun);
  skyBands(sc, ['#12324a', '#2a5a6e', '#e88ca0', '#ffc46b']);
  marks(sc, [
    [0, 'Gallop', '#ffb35c'],
    [84, 'Leap', '#ff8a8a'],
    [120, 'Crossfade', '#e88ca0'],
  ]);
  sc.notes = { 0: { action: 'Gallop cycle' }, 84: { action: 'Final leap' } };
  return sc;
}

// ------------------------------------------------------- Act 3 · Koi rig/pond
function koiSource(): Scene {
  const sc = makeScene('Koi · Source', 640, 400, 24, ACT);
  const rig = makeLayer('group', 'Koi Rig', '', sc, '#ff8a3d');
  rig.open = true;
  set(rig, { x: 320, y: 202 });
  createRig(rig);
  const body = appendBone(rig, [-150, 0], [35, 0])!;
  body.name = 'Body';
  labelBone(rig, body);
  const tail = appendBone(rig, [35, 0], [175, 0], body.id)!;
  tail.name = 'Tail';
  labelBone(rig, tail);
  rig.skeleton!.loop = { start: 0, end: 143, cycles: 1, pause: 0 };
  rig.skeleton!.poses = [
    { id: uid(), name: 'Glide', values: { [boneChannel(tail)]: 0, [boneChannel(body)]: 0 } },
    { id: uid(), name: 'Sway', values: { [boneChannel(tail)]: 30, [boneChannel(body)]: -9 } },
  ];
  // Swim cycle on the bone channels.
  for (let f = 0; f <= 144; f += 8) {
    insertKey(rig, boneChannel(tail), Math.min(f, 143), Math.round(26 * Math.sin((2 * Math.PI * f) / 36) * 10) / 10, 'Linear');
    insertKey(rig, boneChannel(body), Math.min(f, 143), Math.round(8 * Math.sin((2 * Math.PI * f) / 36 + 0.9) * 10) / 10, 'Linear');
  }
  key(rig, 'x', [
    [0, 302],
    [72, 344],
    [143, 316],
  ]);
  add(sc, rig);
  const ink = (name: string, strokes: Stroke[], boneId: string) => {
    const l = makeLayer('vector', name, '', sc, '#ff8a3d');
    l.folder = rig.id;
    l.parent = rig.id;
    l.socket2 = boneId;
    l.inkPath = true;
    set(l, { x: 0, y: 0 });
    l.drawings![1].strokes = strokes;
    registerPart(rig, l, boneId, 'Cutout');
    return l;
  };
  const bodyPts: Point[] = [
    [-172, -10],
    [-152, -54],
    [-90, -76],
    [10, -70],
    [72, -36],
    [98, 0],
    [72, 36],
    [10, 70],
    [-90, 76],
    [-152, 54],
  ];
  const fins = ink(
    'Tail fin',
    [
      poly('#ffab63', [[30, 0], [118, -60], [186, -42], [206, 0], [186, 44], [118, 60]], 0.82),
      poly('#ffd9a8', [[60, -6], [130, -34], [168, -10], [120, 6]], 0.7),
    ],
    tail.id
  );
  const bodyL = ink(
    'Body',
    [
      poly('#ff8a3d', bodyPts),
      poly('#fff1dd', ellipsePts(-58, -18, 56, 30, -8)),
      poly('#fff1dd', ellipsePts(34, 26, 30, 18, 12)),
      poly('#e8742f', [[-120, -58], [-20, -66], [40, -44], [-60, -36]]),
      line('#c65a28', 7, [-150, -30], [-190, -44], [-214, -40]),
      line('#c65a28', 7, [-150, -2], [-188, 6], [-210, 2]),
    ],
    body.id
  );
  add(sc, bodyL);
  add(sc, fins);
  const fin = ink('Pectoral fin', [poly('#ffab63', [[-70, 44], [-34, 92], [6, 76], [-24, 40]], 0.9)], body.id);
  add(sc, fin);
  const head = ink(
    'Head detail',
    [
      poly('#40241c', ellipsePts(-126, -26, 10, 8, 0, 12)),
      poly('#fff1dd', ellipsePts(-130, -30, 4, 3, 0, 8)),
    ],
    body.id
  );
  add(sc, head);
  // Expression layers: three eye drawings the Mood control swaps between.
  const eyeHappy = ink('Eyes · Happy', [line('#40241c', 8, [-142, -14], [-128, -28], [-112, -14])], body.id);
  const eyeCurious = ink(
    'Eyes · Curious',
    [
      poly('#40241c', ellipsePts(-128, -28, 9, 11, 0, 12)),
      poly('#fff1dd', ellipsePts(-131, -32, 3, 4, 0, 8)),
    ],
    body.id
  );
  const eyeSleepy = ink('Eyes · Sleepy', [line('#40241c', 8, [-142, -22], [-112, -22])], body.id);
  eyeCurious.hidden = eyeSleepy.hidden = true;
  add(sc, eyeHappy);
  add(sc, eyeCurious);
  add(sc, eyeSleepy);
  const sparkles = ink(
    'Tail sparkles',
    [
      line('#ffd76e', 6, [96, -84], [120, -60], [96, -84], [72, -60], [96, -84]),
      line('#ffd76e', 5, [160, 62], [178, 80], [160, 62], [142, 80], [160, 62]),
      line('#fff3d0', 4, [40, 84], [54, 96], [40, 84], [26, 96], [40, 84]),
    ],
    tail.id
  );
  add(sc, sparkles);
  // Character controls: instances override these without touching the source.
  const slider = (name: string, k: string, v: number, min: number, max: number) => ({
    key: 'a2_' + uid(),
    name,
    kind: 'Slider' as const,
    min,
    max,
    initial: v,
    animate: true,
    states: [],
    target: { id: rig.id, channel: k },
  });
  sc.character = {
    controls: [
      slider('Swim', boneChannel(tail), 0, -38, 38),
      {
        key: 'a2_' + uid(),
        name: 'Mood',
        kind: 'Variants' as const,
        min: 0,
        max: 2,
        initial: 0,
        animate: true,
        states: [
          { label: 'Happy', ids: [eyeHappy.id] },
          { label: 'Curious', ids: [eyeCurious.id] },
          { label: 'Sleepy', ids: [eyeSleepy.id] },
        ],
      },
      {
        key: 'a2_' + uid(),
        name: 'Sparkle',
        kind: 'Switch' as const,
        min: 0,
        max: 1,
        initial: 1,
        animate: true,
        states: [
          { label: 'Off', ids: [] },
          { label: 'On', ids: [sparkles.id] },
        ],
      },
      slider('Drift', boneChannel(body), 0, -14, 14),
    ],
  };
  // Pond dressing behind the fish.
  const lotus = add(sc, makeLayer('vector', 'Lotus', '', sc, '#ff9ec7'));
  set(lotus, { x: 150, y: 332 });
  lotus.drawings![1].strokes = [
    poly('#ff9ec7', ellipsePts(-24, -6, 20, 34, -32)),
    poly('#ffb7d9', ellipsePts(0, -14, 22, 38, 0)),
    poly('#ff9ec7', ellipsePts(26, -6, 20, 34, 32)),
    poly('#ffd76e', ellipsePts(0, -4, 9, 12, 0, 12)),
  ];
  const pad1 = add(sc, makeLayer('vector', 'Lily pad', '', sc, '#2e9e6b'));
  set(pad1, { x: 500, y: 318 });
  pad1.drawings![1].strokes = [poly('#2e9e6b', ellipsePts(0, 0, 86, 30))];
  const pad2 = add(sc, makeLayer('vector', 'Lily pad far', '', sc, '#1d7a52'));
  set(pad2, { x: 448, y: 96 });
  pad2.drawings![1].strokes = [poly('#1d7a52', ellipsePts(0, 0, 58, 21))];
  ([['#0d4a63', 70], ['#12708c', 208], ['#1b93ad', 352]] as [string, number][]).forEach(([c, y], i) => {
    const band = shape(sc, 'Water ' + (i + 1), 'Rectangle', c, 320, y, 648, 146);
    add(sc, band);
  });
  sc.libraryOnly = true;
  return sc;
}

function actPond(source: Scene, mediaId: string): Scene {
  const sc = makeScene('03 · Koi Pond', W, H, 24, ACT);
  const cam = add(sc, makeLayer('camera', 'Camera 01', '', sc, '#838eee'));
  key(cam, 'zoom', [
    [0, 100],
    [143, 106],
  ]);
  // Light rays from the surface.
  const rays = makeLayer('vector', 'Light rays', '', sc, '#9fe8ff');
  rays.blend = 'Screen';
  set(rays, { x: 960, y: 400, opacity: 42 });
  rays.drawings![1].strokes = [
    poly('#9fe8ff', [[-700, -420], [-480, -420], [-220, 420], [-460, 420]], 0.5),
    poly('#9fe8ff', [[-80, -420], [140, -420], [420, 420], [240, 420]], 0.42),
    poly('#9fe8ff', [[620, -420], [800, -420], [1040, 420], [900, 420]], 0.5),
  ];
  key(
    rays,
    'x',
    [
      [0, 900],
      [143, 1030],
    ],
    'Linear'
  );
  add(sc, rays);
  // Rising bubbles with expression drift.
  for (let i = 0; i < 6; i++) {
    const s = 12 + i * 4,
      x = 320 + i * 260 + (i % 2) * 90;
    const b = shape(sc, 'Bubble ' + (i + 1), 'Ellipse', '#cfeeff', x, 900, s * 2, s * 2);
    b.blend = 'Screen';
    set(b, { opacity: 52 });
    prop(b, 'x').expr = 'value + sin(time * 1.4 + ' + (i * 1.1).toFixed(1) + ') * 14';
    key(
      b,
      'y',
      [
        [i * 9, 1120],
        [143, 130],
      ],
      'Linear'
    );
    add(sc, b);
  }
  // Two linked instances of the same rigged source, animated independently.
  const [swim, mood, sparkle, drift] = source.character!.controls.map((c) => c.key);
  const lead = makeLayer('comp', 'Koi · Lead', mediaId, sc, '#ff9e57');
  lead.child = source.id;
  lead.src = mediaId;
  lead.cycle = 'Loop';
  lead.unlink = true;
  set(lead, { x: 740, y: 500, sx: 152, sy: 152 });
  syncInstance(lead, source);
  key(
    lead,
    swim,
    [
      [0, -32],
      [24, -8],
      [48, -36],
      [72, -12],
      [96, -30],
      [120, -10],
      [143, -26],
    ],
    'Linear'
  );
  key(
    lead,
    mood,
    [
      [0, 0],
      [40, 1],
      [104, 2],
      [128, 0],
    ],
    'Hold'
  );
  key(lead, drift, [
    [0, -6],
    [72, 7],
    [143, -4],
  ]);
  key(lead, 'y', [
    [0, 512],
    [36, 468],
    [72, 520],
    [108, 475],
    [143, 505],
  ]);
  key(lead, 'rot', [
    [0, -4],
    [72, 3],
    [143, -3],
  ]);
  prop(lead, sparkle).v = 1;
  add(sc, lead);
  const echo = makeLayer('comp', 'Koi · Echo', mediaId, sc, '#57c8ff');
  echo.child = source.id;
  echo.src = mediaId;
  echo.cycle = 'Loop';
  echo.unlink = true;
  set(echo, { x: 1330, y: 680, sx: -122, sy: 122 });
  syncInstance(echo, source);
  key(
    echo,
    swim,
    [
      [0, 18],
      [30, 34],
      [60, 6],
      [90, 30],
      [120, 10],
      [143, 22],
    ],
    'Linear'
  );
  key(
    echo,
    mood,
    [
      [0, 1],
      [56, 0],
      [112, 2],
      [143, 1],
    ],
    'Hold'
  );
  key(
    echo,
    sparkle,
    [
      [0, 1],
      [48, 0],
      [96, 1],
      [143, 1],
    ],
    'Hold'
  );
  key(echo, drift, [
    [0, 8],
    [72, -7],
    [143, 5],
  ]);
  key(echo, 'y', [
    [0, 692],
    [48, 648],
    [96, 696],
    [143, 660],
  ]);
  key(echo, 'rot', [
    [0, 3],
    [143, -4],
  ]);
  add(sc, echo);
  // Reeds swaying at the edges.
  const reeds = makeLayer('vector', 'Reeds', '', sc, '#0d5c46');
  set(reeds, { x: 960, y: 760 });
  const blades: Stroke[] = [];
  for (let i = 0; i < 9; i++) {
    const lx = i < 5 ? -880 + i * 46 : 700 + (i - 5) * 52,
      top = -520 + ((i * 67) % 130);
    blades.push(poly(i % 2 ? '#0d5c46' : '#11755c', [[lx, 320], [lx + 14, top], [lx + 30, 320]]));
    if (i % 3 === 1) blades.push(poly('#8a5a33', [[lx + 4, top + 60], [lx + 9, top + 130], [lx + 22, top + 130], [lx + 25, top + 60]]));
  }
  reeds.drawings![1].strokes = blades;
  key(reeds, 'rot', [
    [0, -1.4],
    [72, 1.7],
    [143, -1.1],
  ]);
  add(sc, reeds);
  // Foreground lily pads.
  const padA = shape(sc, 'Lily pad', 'Ellipse', '#177a5b', 300, 946, 340, 80);
  add(sc, padA);
  const padB = shape(sc, 'Lily pad', 'Ellipse', '#0f6449', 1620, 992, 420, 96);
  add(sc, padB);
  const bloom = shape(sc, 'Lotus bloom', 'Ellipse', '#ffb7d9', 300, 912, 74, 52);
  add(sc, bloom);
  skyBands(sc, ['#062f42', '#0a4a63', '#10748f', '#2aa7b8']);
  marks(sc, [
    [0, 'Drift', '#57c8ff'],
    [72, 'Sway', '#2fd4c4'],
    [120, 'Crossfade', '#ff9ec7'],
  ]);
  sc.notes = { 0: { action: 'Koi drift' }, 72: { action: 'Tail sway' } };
  return sc;
}

// ------------------------------------------------------------ Act 4 · 3D plaza
function actPlaza(): Scene {
  const sc = makeScene('04 · Orbit Plaza · 3D', W, H, 24, ACT);
  const unit = H,
    origin = W / 2;
  sc.space = { mode: 'Cinematic', shadows: true, shadowSize: 512 };
  const add3 = (type: Layer['type'], name: string, space: Spatial, v: Record<string, number>, color?: string) => {
    const l = installSpace(makeLayer(type, name, '', sc), sc, space, v, color);
    sc.layers.push(l);
    return l;
  };
  const block = (
    shp: Spatial['shape'],
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    values: Record<string, number> = {},
    parent?: Layer
  ) => {
    const l = add3(
      'model',
      name,
      { role: 'Block', shape: shp },
      { x: x * unit + (parent ? 0 : origin), y: y * unit, z: z * unit, wide3: w * unit, high3: h * unit, deep3: d * unit, ...values },
      color
    );
    if (parent) {
      l.parent = parent.id;
      l.space!.linked = true;
    }
    return l;
  };
  add3('environment', 'Dusk', { role: 'World', sky: 'Sunset', ground: '#f7a57f' }, { ambient3: 0.8, exposure3: 0.95, reflect3: 0.8, bloom3: 52, fog3: 12, vignette3: 24 }, '#101930');
  const cam = add3(
    'camera',
    'Camera 01',
    { role: 'Camera', projection: 'Perspective', targetMode: 'Target' },
    { x: origin - 0.52 * unit, y: 0.3 * unit, z: -1.75 * unit, lens: 38, ty3: 0.46 * unit, focus: 1.6 * unit, dof: 5 }
  );
  key(
    cam,
    'x',
    [
      [0, origin - 0.52 * unit],
      [72, origin + 0.05 * unit],
      [143, origin + 0.55 * unit],
    ]
  );
  key(cam, 'lens', [
    [0, 38],
    [143, 47],
  ]);
  key(cam, 'focus', [
    [0, 1.6 * unit],
    [143, 1.95 * unit],
  ]);
  const beacon = block('Sphere', 'Beacon', 0, 0.4, 0, 0.27, 0.27, 0.27, '#ff925f', { metal: 65, rough: 24, glow: 130 });
  key(beacon, 'y', [
    [0, 0.4 * unit],
    [36, 0.345 * unit],
    [72, 0.415 * unit],
    [108, 0.35 * unit],
    [143, 0.405 * unit],
  ]);
  const rig = add3('null', 'Orbit rig', { role: 'Control' }, { x: origin, y: 0.4 * unit, z: 0 }, '#57c5d8');
  key(
    rig,
    'rot',
    [
      [0, 0],
      [143, 260],
    ],
    'Linear'
  );
  block('Box', 'Satellite', 0.62, 0, 0, 0.34, 0.2, 0.24, '#284b64', { metal: 60, rough: 30, ry: -18 }, rig);
  block('Sphere', 'Satellite light', -0.5, 0.1, 0, 0.09, 0.09, 0.09, '#8eeaff', { glow: 95 }, rig);
  const ringA = block('Torus', 'Orbit ring A', 0, 0.4, 0, 0.7, 0.7, 0.16, '#ffa55d', { glow: 110, metal: 70, rough: 24, rx: 55, ry: 30 });
  key(ringA, 'rot', [
    [0, -24],
    [143, 52],
  ]);
  const ringB = block('Torus', 'Orbit ring B', 0, 0.4, 0.18, 0.5, 0.5, 0.12, '#8eeaff', { glow: 80, metal: 60, rough: 28, rx: 70, ry: -20 });
  key(ringB, 'rot', [
    [0, 30],
    [143, -40],
  ]);
  block('Cylinder', 'Dais 1', 0, 0.755, 0, 0.44, 0.05, 0.44, '#172534', { metal: 50, rough: 32 });
  block('Cylinder', 'Dais 2', 0, 0.705, 0, 0.35, 0.05, 0.35, '#ff925f', { metal: 55, rough: 28, glow: 42 });
  block('Cylinder', 'Dais 3', 0, 0.655, 0, 0.27, 0.05, 0.27, '#172534', { metal: 50, rough: 32 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 7 - 0.5) * 1.9,
      px = Math.sin(a) * 2.4,
      pz = Math.cos(a) * 2.1 - 0.5,
      ph = 0.55 + 0.4 * Math.abs(Math.sin(i * 1.7));
    block('Box', 'Pillar ' + (i + 1), px, 0.79 - ph / 2, pz, 0.2, ph, 0.2, i % 2 ? '#487a97' : '#284b64', { ry: -a * 24, metal: 26, rough: 30 });
    block('Box', 'Pillar light', px, 0.775 - ph, pz, 0.21, 0.03, 0.21, i % 2 ? '#8eeaff' : '#ff925f', { ry: -a * 24, glow: 175 });
  }
  block('Cylinder', 'Sun disc', -0.85, 0.2, 1.5, 0.6, 0.03, 0.6, '#ffe2a3', { rx: 90, glow: 140 });
  block('Floor', 'Plaza floor', 0, 0.805, 0, 7, 0.05, 5, '#203c51', { metal: 56, rough: 28 });
  add3('light', 'Key · warm', { role: 'Light', light: 'Directional', targetMode: 'Target' }, { x: origin - 0.9 * unit, y: -0.5 * unit, z: -0.45 * unit, power3: 2.4 }, '#fff1dc');
  add3('light', 'Rim · cool', { role: 'Light', light: 'Point', cast: false }, { x: origin + 0.4 * unit, y: 0.25 * unit, z: 0.3 * unit, power3: 0.7, range3: 1.2 * unit }, '#69baff');
  // Saved views for Director, captured from the camera itself.
  sc.views = [
    [0, 'Opening wide'],
    [72, 'Orbit pass'],
    [143, 'Pullback'],
  ].map(([f, name]) => {
    const list = [cam].map((src) => layerEntry(src, sc, f as number, (k) => rawValue(src.props[k], f as number)));
    return namedAngle(frameOf(sc, stagePose(sc, list, f as number)), name as string, f as number);
  });
  marks(sc, [
    [0, 'Push in', '#ffd76e'],
    [72, 'Orbit pass', '#8eeaff'],
    [118, 'Pullback', '#ffa55d'],
  ]);
  sc.notes = { 0: { action: 'Push in' }, 72: { action: 'Orbit pass' } };
  return sc;
}

// ------------------------------------------------------------ Act 5 · Node graph
function actNodes(copperId: string, neonId: string): Scene {
  const sc = makeScene('05 · Node Playground', W, H, 24, ACT);
  const title = textL(sc, 'Title', 'NODE PLAYGROUND', 430, 122, 46, '#9fe8ff');
  key(title, 'opacity', [
    [0, 0],
    [20, 100],
  ]);
  add(sc, title);
  const sub = textL(sc, 'Subtitle', 'time → noise → math → set property', 430, 172, 26, '#7fd8ff');
  sub.bold = false;
  key(sub, 'opacity', [
    [8, 0],
    [30, 95],
  ]);
  add(sc, sub);
  // Orbit dots pulsing around the centre.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    const d = shape(sc, 'Orbit dot ' + (i + 1), 'Ellipse', '#8eeaff', 960 + Math.cos(a) * 340, 540 + Math.sin(a) * 250, 18, 18);
    key(d, 'opacity', i % 2 ? [[0, 90], [72, 32], [143, 85]] : [[0, 34], [72, 96], [143, 38]]);
    add(sc, d);
  }
  const moon = shape(sc, 'Moon (expression)', 'Ellipse', '#e8f4ff', 360, 320, 150, 150);
  fx(moon, 'moonGlow', 'glow', 22, '#bfe3ff');
  prop(moon, 'y').expr = 'value + sin(time * 1.7) * 34';
  prop(moon, 'x').expr = 'value + cos(time * 0.9) * 22';
  add(sc, moon);
  // The graph group and its driven members.
  const groupL = makeLayer('group', 'Node Rig', '', sc, '#41f2d5');
  groupL.open = true;
  add(sc, groupL);
  const member = (l: Layer) => {
    l.folder = groupL.id;
    add(sc, l);
    return l;
  };
  const star = shape(sc, 'Star (driven)', 'Star', '#ffd166', 960, 540, 300, 300);
  fx(star, 'starGlow', 'glow', 34, '#ffb347');
  member(star);
  const echo = shape(sc, 'Echo (linked)', 'Ellipse', '#41f2d5', 960, 540, 210, 210);
  echo.blend = 'Screen';
  set(echo, { opacity: 38 });
  prop(echo, 'x').link = { id: star.id, k: 'x', delay: 9, mul: 1, offset: 0 };
  prop(echo, 'y').link = { id: star.id, k: 'y', delay: 9, mul: 1, offset: 0 };
  member(echo);
  const comet = shape(sc, 'Comet (driven)', 'Ellipse', '#ff8a5c', 960, 540, 84, 84);
  fx(comet, 'cometGlow', 'glow', 40, '#ff9a62');
  member(comet);
  const panelFrame = shape(sc, 'Panel frame', 'Rectangle', '#12233d', 1445, 775, 660, 400);
  member(panelFrame);
  const panel = shape(sc, 'Panel · Aurora copper', 'Rectangle', '#ffffff', 1445, 775, 620, 360);
  bindMaterial(panel, copperId, sc, 0);
  panel.surface!.n = 16;
  member(panel);
  const panel2 = shape(sc, 'Panel glow', 'Rectangle', '#27ddb2', 1445, 775, 620, 360);
  panel2.blend = 'Screen';
  set(panel2, { opacity: 14 });
  member(panel2);
  void neonId;
  const caption = textL(sc, 'Panel caption', 'COPPER · PROCEDURAL MATERIAL', 1470, 618, 22, '#ffd9a0');
  add(sc, caption);
  // Floor grid and backdrop.
  const grid = makeLayer('vector', 'Floor grid', '', sc, '#1d2b4a');
  set(grid, { x: 960, y: 920 });
  const gridStrokes: Stroke[] = [];
  for (let i = 0; i < 6; i++) gridStrokes.push(line('#22355c', 3, [-1040, -160 + i * 64], [1040, -160 + i * 64]));
  for (let i = -4; i <= 4; i++) gridStrokes.push(line('#1b2c4e', 3, [i * 120, 160], [i * 300, -160]));
  grid.drawings![1].strokes = gridStrokes;
  add(sc, grid);
  const aura = shape(sc, 'Aura', 'Ellipse', '#1b3a5c', 960, 540, 920, 920);
  aura.blend = 'Screen';
  set(aura, { opacity: 50 });
  add(sc, aura);
  const bg = makeLayer('solid', 'Backdrop', '', sc, '#0d1226');
  bg.fill = '#0d1226';
  add(sc, bg);
  // The graph itself.
  const nodes: GraphNode[] = [],
    links: Wire[] = [];
  const N = (kind: Parameters<typeof createNode>[0], x: number, y: number, values: GraphNode['values'] = {}) => {
    const n = createNode(kind, x, y);
    Object.assign(n.values, values);
    nodes.push(n);
    return n;
  };
  const link = (from: GraphNode, output: string, to: GraphNode, input: string) =>
    links.push({ from: from.id, output, to: to.id, input });
  const t = N('time', 60, 80);
  const nz = N('noise', 320, 80, { frequency: 0.35, amplitude: 1, seed: 7 });
  const rl = N('relay', 560, 80);
  rl.pipe = 'value';
  const mMul = N('math', 760, 80, { op: 'Multiply', b: 380 });
  const vX = N('value', 760, 230, { number: 960 });
  const mAddX = N('math', 980, 120, { op: 'Add' });
  const setX = N('set', 1220, 120, { layer: star.id, key: 'x', mode: 'Replace', influence: 100 });
  const mCX = N('math', 760, 0, { op: 'Multiply', b: 540 });
  const mAddCX = N('math', 980, 30, { op: 'Add' });
  const setCX = N('set', 1220, 30, { layer: comet.id, key: 'x', mode: 'Replace', influence: 100 });
  const mTM = N('math', 320, 340, { op: 'Multiply', b: 1.7 });
  const mSin = N('math', 560, 340, { op: 'Sine' });
  const mAmpY = N('math', 760, 340, { op: 'Multiply', b: 150 });
  const vY = N('value', 760, 470, { number: 525 });
  const mAddY = N('math', 980, 370, { op: 'Add' });
  const setY = N('set', 1220, 370, { layer: star.id, key: 'y', mode: 'Replace', influence: 100 });
  const mCY = N('math', 760, 240, { op: 'Multiply', b: 210 });
  const mAddCY = N('math', 980, 250, { op: 'Add' });
  const setCY = N('set', 1220, 250, { layer: comet.id, key: 'y', mode: 'Replace', influence: 100 });
  const beat = N('beat', 60, 540, { bpm: 96 });
  const mPh = N('math', 320, 540, { op: 'Multiply', b: 0.45 });
  const vS = N('value', 320, 670, { number: 86 });
  const mAddS = N('math', 560, 580, { op: 'Add' });
  const setSX = N('set', 1220, 540, { layer: star.id, key: 'sx', mode: 'Replace', influence: 100 });
  const setSY = N('set', 1220, 670, { layer: star.id, key: 'sy', mode: 'Replace', influence: 100 });
  const vPanel = N('value', 60, 800, { number: 0 });
  vPanel.keys = {
    number: [
      { f: 0, v: 0, e: 'Linear' },
      { f: 24, v: 100, e: 'Linear' },
      { f: 110, v: 100, e: 'Linear' },
      { f: 143, v: 35, e: 'Linear' },
    ],
  };
  const setPanel = N('set', 320, 800, { layer: panelFrame.id, key: 'opacity', mode: 'Replace', influence: 100 });
  const gc = N('getColor', 560, 800, { layer: star.id, target: 'fill' });
  const sp = N('split', 760, 800);
  const vG = N('value', 760, 940, { number: 235 });
  const cb = N('combine', 980, 840);
  const setC = N('setColor', 1220, 840, { layer: comet.id, target: 'fill' });
  const cc = N('constColor', 60, 940, { color: '#41f2d5' });
  const setFrame = N('setColor', 320, 940, { layer: panelFrame.id, target: 'fill' });
  const viewer = N('viewer', 980, 470);
  link(t, 'time', nz, 'time');
  link(nz, 'value', rl, 'in');
  link(rl, 'out', mMul, 'a');
  link(rl, 'out', mCX, 'a');
  link(mMul, 'value', mAddX, 'b');
  link(vX, 'value', mAddX, 'a');
  link(mAddX, 'value', setX, 'value');
  link(mCX, 'value', mAddCX, 'b');
  link(vX, 'value', mAddCX, 'a');
  link(mAddCX, 'value', setCX, 'value');
  link(t, 'time', mTM, 'a');
  link(mTM, 'value', mSin, 'a');
  link(mSin, 'value', mAmpY, 'a');
  link(mSin, 'value', mCY, 'a');
  link(mAmpY, 'value', mAddY, 'b');
  link(vY, 'value', mAddY, 'a');
  link(mAddY, 'value', setY, 'value');
  link(mCY, 'value', mAddCY, 'b');
  link(vY, 'value', mAddCY, 'a');
  link(mAddCY, 'value', setCY, 'value');
  link(t, 'time', beat, 'time');
  link(beat, 'phase', mPh, 'a');
  link(mPh, 'value', mAddS, 'b');
  link(vS, 'value', mAddS, 'a');
  link(mAddS, 'value', setSX, 'value');
  link(mAddS, 'value', setSY, 'value');
  link(vPanel, 'value', setPanel, 'value');
  link(gc, 'color', sp, 'color');
  link(sp, 'r', cb, 'r');
  link(vG, 'value', cb, 'g');
  link(sp, 'b', cb, 'b');
  link(cb, 'color', setC, 'color');
  link(cc, 'color', setFrame, 'color');
  link(mMul, 'value', viewer, 'value');
  const graph: NodeGraph = {
    version: 1,
    nodes,
    links,
    frames: [
      {
        id: 'aurora-motion',
        title: 'Motion chain',
        color: '#41f2d5',
        members: [t.id, nz.id, rl.id, mMul.id, mAddX.id, setX.id, setY.id],
      },
      {
        id: 'aurora-color',
        title: 'Color chain',
        color: '#ffd166',
        members: [gc.id, sp.id, cb.id, setC.id],
      },
    ],
    notes: [
      {
        id: uid(),
        x: 80,
        y: 1040,
        text: 'Star = noise × 380 + 960, sine × 150 + 525. The teal dot is a reroute: cables bend any way. The comet fans out from the same chain and borrows the star’s red/blue with a new green.',
        color: '#ffd166',
        width: 380,
      },
    ],
    guides: [{ id: uid(), x: 660, y: 0, title: 'Multiply out', color: '#41f2d5', axis: 'X' }],
  };
  groupL.nodeGraph = graph;
  marks(sc, [
    [0, 'Signal flow', '#41f2d5'],
    [72, 'Pulse', '#ffd166'],
    [120, 'Fade', '#ff8a5c'],
  ]);
  sc.notes = { 0: { action: 'Signal flow' }, 72: { action: 'Beat pulse' } };
  return sc;
}

// ------------------------------------------------------------------- Finale
export function buildShowcase(): Project {
  const project = newProject();
  project.name = SHOWCASE_NAME;
  const root = project.scenes.main;
  root.name = 'Finale';
  root.w = W;
  root.h = H;
  root.n = 624;
  root.work = [0, 624];
  root.start = 0;
  // Materials live in the project and are bound to ordinary shape layers.
  const copper = makeMaterial('Copper', factory);
  copper.name = 'Aurora copper';
  const neon = makeMaterial('Neon', factory);
  neon.name = 'Aurora neon';
  project.materials = [copper, neon];
  // Synthesized sound designs (no audio files needed).
  const pad = { id: 'aurora-pad', name: 'Quiet orbit (synth)', type: 'audio' as const, tone: { preset: 17, pitch: 0.75, seconds: 16 } };
  const whoosh = { id: 'aurora-whoosh', name: 'Quick pass (synth)', type: 'audio' as const, tone: { preset: 12, pitch: 1, seconds: 1.4 } };
  const chime = { id: 'aurora-chime', name: 'Afterglow (synth)', type: 'audio' as const, tone: { preset: 8, pitch: 1, seconds: 2.4 } };
  const dawn = actDawn();
  // The Neon material gives the dawn sun a glowing tiled skin.
  const sunL = dawn.layers.find((l) => l.name === 'Sun')!;
  bindMaterial(sunL, neon.id, dawn, 0);
  const fox = actFox();
  const source = koiSource();
  const koiMedia = { id: 'koi-rig', name: 'Koi Rig', type: 'comp' as const, scene: source.id, w: source.w, h: source.h };
  const pond = actPond(source, koiMedia.id);
  const plaza = actPlaza();
  const nodes = actNodes(copper.id, neon.id);
  const acts = [
    { sc: dawn, start: 0 },
    { sc: fox, start: 120 },
    { sc: pond, start: 240 },
    { sc: plaza, start: 360 },
    { sc: nodes, start: 480 },
  ];
  const actMedia = acts.map(({ sc }) => ({
    id: 'media-' + sc.id,
    name: sc.name,
    type: 'comp' as const,
    scene: sc.id,
    w: sc.w,
    h: sc.h,
  }));
  project.media = [pad, whoosh, chime, koiMedia, ...actMedia];
  for (const { sc } of acts) project.scenes[sc.id] = sc;
  project.scenes[source.id] = source;
  project.favorites = [koiMedia.id, pad.id];
  project.presets = { 'Aurora bounce': [0.25, 1.35, 0.35, 1] };
  project.effectPresets = [{ id: 'aurora-glow', name: 'Aurora glow', type: 'glow', t: { v: 42, keys: [] } }];
  project.stylePresets = [
    {
      id: 'aurora-palette',
      name: 'Aurora',
      colors: ['#ff9e5e', '#ff8a3d', '#ffd76e', '#2fd4c4', '#8eeaff', '#c74b6d'],
      source: 'project' as const,
    },
  ];
  project.story = {
    script:
      'AURORA is Alpha0 in miniature: a sunrise title, a galloping fox, a rigged koi pond, a lit 3D orbit plaza and a living node graph — cut together into one short film.',
    notes:
      'The Finale scene only nests the five acts as compositions. Open any act from the scene list (or Assets), edit it, and the film updates. Sound is synthesized from tone designs on the audio layers.',
    shots: acts.map(({ sc }, i) => ({
      id: 'shot-' + (i + 1),
      title: sc.name,
      description: 'Act ' + (i + 1) + ' of the showcase film.',
      sceneId: sc.id,
    })),
  };
  // Finale grade (front-most adjustment layer).
  const grade = makeLayer('adjust', 'Final grade', '', root);
  fx(grade, 'finaleGlow', 'glow', 16, '#ffb35c');
  fx(grade, 'finaleSat', 'saturation', 112);
  fx(grade, 'finaleVig', 'vignette', 52);
  key(grade, 'finaleGlow', [
    [0, 16],
    [596, 16],
    [616, 44],
    [623, 30],
  ]);
  key(grade, 'finaleSat', [
    [0, 112],
    [623, 124],
  ]);
  add(root, grade);
  // End card.
  const endBig = textL(root, 'End title', 'AURORA', 960, 300, 150, '#fff3d6');
  key(endBig, 'opacity', [
    [596, 0],
    [612, 100],
    [623, 100],
  ]);
  key(endBig, 'y', [
    [596, 344],
    [620, 300],
  ]);
  add(root, endBig);
  const endMid = textL(root, 'End line', 'Made with Alpha0', 960, 470, 92, '#fff3d6');
  key(endMid, 'opacity', [
    [600, 0],
    [618, 100],
  ]);
  key(endMid, 'y', [
    [600, 518],
    [621, 470],
  ]);
  add(root, endMid);
  const endSmall = textL(root, 'End credits', 'One project · every tool — timeline, rigs, 3D, materials and nodes', 960, 562, 34, '#ffd9a0');
  endSmall.bold = false;
  key(endSmall, 'opacity', [
    [606, 0],
    [622, 100],
  ]);
  add(root, endSmall);
  // Act compositions with crossfades and a slow push-in.
  acts.forEach(({ sc, start }, i) => {
    const end = Math.min(start + ACT, 624);
    const l = makeLayer('comp', sc.name, actMedia[i].id, root, '#838eee');
    l.child = sc.id;
    l.src = actMedia[i].id;
    l.in = start;
    l.out = end;
    l.offset = 0;
    set(l, { x: 960, y: 540 });
    const op: [number, number][] =
      i === 0
        ? [
            [0, 0],
            [16, 100],
          ]
        : [
            [start, 0],
            [start + 24, 100],
          ];
    if (i < acts.length - 1) op.push([end - 24, 100], [end, 0]);
    else op.push(
      [606, 100],
      [623, 45]
    );
    key(l, 'opacity', op);
    key(l, 'sx', [
      [start, 104],
      [Math.min(end, 623), 100],
    ]);
    key(l, 'sy', [
      [start, 104],
      [Math.min(end, 623), 100],
    ]);
    add(root, l);
  });
  // Sound: pad bed, a whoosh at every cut, a chime into the end card.
  const padL = makeLayer('audio', 'Score · Quiet orbit', pad.id, root, '#55d5a0');
  padL.in = 0;
  padL.out = 624;
  padL.cycle = 'Loop';
  key(
    padL,
    'level',
    [
      [0, 0],
      [36, 30],
      [588, 30],
      [623, 6],
    ],
    'Linear'
  );
  key(
    padL,
    'pan',
    [
      [0, -16],
      [623, 16],
    ],
    'Linear'
  );
  add(root, padL);
  acts.slice(1).forEach(({ start }, i) => {
    const l = makeLayer('audio', 'Whoosh · cut ' + (i + 1), whoosh.id, root, '#55d5a0');
    l.in = Math.max(0, start - 6);
    l.out = Math.min(start + 26, 624);
    key(
      l,
      'level',
      [
        [l.in, 4],
        [start + 2, 62],
        [l.out - 2, 4],
      ],
      'Linear'
    );
    add(root, l);
  });
  const chimeL = makeLayer('audio', 'Chime · end card', chime.id, root, '#ffd76e');
  chimeL.in = 596;
  chimeL.out = 624;
  key(
    chimeL,
    'level',
    [
      [596, 2],
      [606, 52],
      [623, 22],
    ],
    'Linear'
  );
  add(root, chimeL);
  const black = makeLayer('solid', 'Black', '', root, '#07070f');
  black.fill = '#07070f';
  add(root, black);
  root.markers = [
    [0, 'Sunrise', '#ffd76e'],
    [120, 'Fox Run', '#ff8a3d'],
    [240, 'Koi Pond', '#2fd4c4'],
    [360, 'Orbit Plaza', '#8eeaff'],
    [480, 'Node Playground', '#ffd166'],
    [600, 'End card', '#fff3d6'],
  ].map(([f, name, color]) => ({ id: 'cut-' + f, f: f as number, name: name as string, color: color as string }));
  root.notes = {
    0: { action: 'Sunrise' },
    120: { action: 'Cut — Fox Run' },
    240: { action: 'Cut — Koi Pond' },
    360: { action: 'Cut — Orbit Plaza' },
    480: { action: 'Cut — Node Playground' },
    600: { action: 'End card' },
  };
  root.guides = [
    { id: 'finale-v', axis: 'x', position: 960 },
    { id: 'finale-h', axis: 'y', position: 540 },
  ];
  return project;
}
