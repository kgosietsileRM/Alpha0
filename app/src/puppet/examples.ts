import { rawValue } from '@/model/interpolate';
import { solve } from './kinematics';
import { coverage } from './coverage';
import { appendBone, channel, createRig, labelBone } from '@/flat/rig';
import { makeLayer, makeScene } from '@/model/factory';
import { prop, insertKey } from '@/model/tracks';
import { uid } from '@/model/math';
import type { Layer, Bone2, Point, Scene, Stroke } from '@/model/types';
import { createMagnet, installMagnet, registerPart, faceChannels } from './author';
import { faceKey, blinkKey, magnetKey } from './types';
import { makeSurface } from './mesh';
import { artworkMask } from '@/engine/compositor';
import { writeWeights, sampleWeights, withInfluence } from './weights';

/** Small original puppet scenes made entirely out of standard vector layers,
 * keyed channels and authored rig data. Coordinates here are stage pixels. */
const ink = '#20213b',
  white = '#fff6dd',
  gold = '#ffbf4f',
  red = '#f3543e',
  ice = '#92e6d8';
const local = ([x, y]: Point): Point => [x - 480, y - 300];
const polygon = (c: string, points: Point[], stroke = 0, color = ink): Stroke => ({
  w: stroke,
  pts: [],
  color,
  art: { kind: 'pen', fill: c, paths: [{ closed: true, knots: points.map((p) => ({ p: local(p) })) }] },
});
const line = (color: string, w: number, ...points: Point[]): Stroke => ({ color, w, pts: points.map(local) });
function oval(c: string, x: number, y: number, w: number, h = w, stroke = 0, color = ink, angle = 0) {
  const a = (angle * Math.PI) / 180,
    points = Array.from({ length: 48 }, (_, i): Point => {
      const u = (2 * Math.PI * i) / 48,
        b = w * Math.cos(u),
        d = h * Math.sin(u);
      return [x + b * Math.cos(a) - d * Math.sin(a), y + b * Math.sin(a) + d * Math.cos(a)];
    });
  return polygon(c, points, stroke, color);
}
const rect = (c: string, x: number, y: number, w: number, h: number) =>
  polygon(c, [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]);
function star(x: number, y: number, size: number, c = white) {
  return polygon(
    c,
    Array.from({ length: 8 }, (_, i): Point => [
      x + Math.cos((Math.PI * i) / 4) * size * (i % 2 ? 0.25 : 1),
      y + Math.sin((Math.PI * i) / 4) * size * (i % 2 ? 0.25 : 1),
    ])
  );
}
function key(l: Layer, k: string, at: [number, number][], e = 'Ease In Out') {
  for (const [f, v] of at) insertKey(l, k, f, v, e);
}
function studio(name: string) {
  const sc = makeScene(name, 960, 600, 24, 120);
  const add = (title: string, items: Stroke[], group?: Layer, bone?: Bone2) => {
    const part = makeLayer('vector', title, '', sc, '#59c8b4');
    part.inkPath = true;
    part.drawings![1].strokes = items;
    if (group) part.folder = group.id;
    if (group && bone) {
      part.parent = group.id;
      part.socket2 = bone.id;
      prop(part, 'x').v = prop(part, 'y').v = 0;
      registerPart(group, part, bone.id, 'Cutout');
    }
    sc.layers.splice(group ? sc.layers.indexOf(group) + 1 : 0, 0, part);
    return part;
  };
  const backdrop = (items: Stroke[]) => {
    const t = add('Backdrop', items);
    t.lock = true;
    t.color = '#6a7081';
    return t;
  };
  const group = (title: string) => {
    const t = makeLayer('group', title, '', sc, '#ff965d');
    t.drawGroup = { mode: 'vector' };
    t.icon = 'Bone';
    createRig(t);
    sc.layers.unshift(t);
    return t;
  };
  const joint = (l: Layer, name: string, a: Point, b: Point, parent?: Bone2, limits?: Point) => {
    const t = appendBone(l, local(a), local(b), parent?.id)!;
    t.name = name;
    t.limits = limits;
    labelBone(l, t);
    return t;
  };
  const part = (g: Layer, b: Bone2, name: string, ...strokes: Stroke[]) => add(name, strokes, g, b);
  return { sc, add, backdrop, group, part, joint };
}
function walk() {
  const { sc, part, group, backdrop, joint } = studio('Rook · walk cycle');
  const sky = rect('#ffb985', 0, 0, 960, 600);
  sky.art!.paint = {
    type: 'Linear',
    a: local([0, 0]),
    b: local([0, 470]),
    first: '#ffae7f',
    last: '#ffe9af',
  };
  backdrop([
    sky,
    oval('#fff5c7', 690, 185, 105),
    line('#ffdb9e', 8, [583, 210], [796, 210]),
    line('#ffdb9e', 9, [582, 232], [796, 232]),
    ...[
      [106, 134],
      [276, 72],
      [840, 270],
      [802, 70],
      [83, 328],
    ].map(([x, y]) => star(x, y, 12)),
    polygon('#e87963', [
      [0, 390],
      [133, 245],
      [275, 391],
      [369, 298],
      [584, 434],
      [740, 284],
      [851, 383],
      [960, 330],
      [960, 600],
      [0, 600],
    ]),
    polygon('#fff1bf', [
      [92, 290],
      [133, 245],
      [187, 301],
      [151, 284],
      [130, 299],
      [125, 281],
    ]),
    polygon('#a34a63', [
      [0, 363],
      [201, 435],
      [354, 347],
      [544, 411],
      [635, 354],
      [738, 390],
      [960, 251],
      [960, 600],
      [0, 600],
    ]),
    oval('#573959', 280, 572, 660, 156),
    oval('#503456', 770, 583, 550, 173),
    rect('#292741', 0, 509, 960, 91),
    ...Array.from({ length: 12 }, (_, i) =>
      line('#514565', 4, [i * 93 - 40, 536 + (i % 2) * 23], [i * 93, 536 + (i % 2) * 23])
    ),
    oval('#17182e', 482, 524, 155, 12),
    line('#ffd594', 3, [66, 478], [159, 478]),
    line('#ffd594', 3, [790, 452], [871, 452]),
  ]);
  const l = group('Rook · skeleton'),
    r = l.skeleton!;
  const hips = joint(l, 'Hips', [470, 353], [470, 312], undefined, [-24, 24]),
    body = joint(l, 'Coat', [470, 312], [472, 209], hips, [-32, 32]);
  const head = joint(l, 'Head', [472, 209], [482, 122], body, [-48, 48]);
  const shoulder = joint(l, 'Far shoulder', [503, 245], [528, 294], body, [-98, 98]),
    far = joint(l, 'Far hand', [528, 294], [564, 333], shoulder, [-125, 72]);
  part(
    l,
    shoulder,
    'Far sleeve',
    line(ink, 47, [503, 245], [528, 294]),
    line('#c7443e', 33, [503, 245], [528, 294])
  );
  part(
    l,
    far,
    'Far glove',
    line(ink, 40, [528, 294], [564, 333]),
    line('#c7443e', 28, [528, 294], [564, 333]),
    oval('#383454', 564, 333, 23, 24, 5)
  );
  for (const side of [1, -1]) {
    const a = 467 + side * 11,
      t = side === 1 ? 'Far' : 'Near',
      color = side === 1 ? '#393454' : '#525678';
    const hip = joint(l, t + ' thigh', [a, 350], [a + 18, 429], hips, [-90, 90]);
    const shin = joint(l, t + ' shin', [a + 18, 429], [a + 8, 498], hip, [0, 120]);
    const toe = joint(l, t + ' boot', [a + 8, 498], [a + 45, 510], shin, [-75, 75]);
    part(
      l,
      hip,
      t + ' upper leg',
      line(ink, 46, [a, 350], [a + 18, 429]),
      line(color, 33, [a, 350], [a + 18, 429])
    );
    part(
      l,
      shin,
      t + ' lower leg',
      line(ink, 43, [a + 18, 429], [a + 8, 498]),
      line(color, 30, [a + 18, 429], [a + 8, 498]),
      line(ice, 8, [a - 3, 465], [a + 27, 469])
    );
    part(
      l,
      toe,
      t + ' boot',
      line(ink, 36, [a + 5, 500], [a + 39, 506]),
      line(side === 1 ? '#d6814d' : gold, 24, [a + 4, 497], [a + 38, 503]),
      line(white, 8, [a - 12, 516], [a + 54, 516]),
      line(ink, 5, [a - 12, 522], [a + 54, 522])
    );
    const target = createMagnet(r, shin, 'Tip', local([a + 8, 498]));
    target.space = 'Scene';
    target.target = [a + 8, 498];
    target.bend = 'Clockwise';
    target.span = { start: side === 1 ? 0 : 12, end: side === 1 ? 11 : 23, release: 2 };
    installMagnet(l, target);
    const tr = (nums: number[]) => nums.map((v, i): [number, number] => [i * 6, v]);
    key(l, channel(hip), tr(side === 1 ? [-28, 1, 21, -14, -28] : [21, -14, -28, 1, 21]));
    key(l, channel(shin), tr(side === 1 ? [16, 9, 18, 57, 16] : [18, 57, 16, 9, 18]));
    key(
      l,
      magnetKey(target, 'x'),
      [
        [target.span.start, a + 37],
        [target.span.end, a - 24],
      ],
      'Linear'
    );
  }
  part(
    l,
    body,
    'Pack',
    line(ink, 66, [409, 234], [404, 314]),
    line('#419e9d', 54, [409, 234], [404, 314]),
    line('#8ddccc', 16, [386, 249], [382, 292]),
    line(ink, 5, [379, 265], [420, 269])
  );
  part(
    l,
    body,
    'Anorak',
    polygon(
      red,
      [
        [435, 213],
        [508, 211],
        [532, 248],
        [541, 355],
        [503, 372],
        [404, 364],
        [411, 259],
      ],
      7
    ),
    line('#ff9652', 28, [491, 242], [507, 334]),
    line(ink, 5, [500, 240], [516, 360]),
    line(gold, 13, [425, 339], [515, 344]),
    oval(white, 495, 275, 12, 12, 5)
  );
  part(
    l,
    head,
    'Hood',
    oval(ink, 480, 163, 103, 94),
    oval(red, 480, 162, 95, 86),
    oval('#ffc06b', 474, 143, 86, 62),
    oval('#342c4c', 505, 164, 72, 63, 8),
    oval('#55466b', 511, 169, 61, 48),
    line('#fffae4', 9, [401, 137], [428, 99], [466, 94]),
    oval('#268e92', 395, 171, 22, 35, 6),
    oval(ice, 397, 171, 11, 19),
    star(440, 82, 19)
  );
  const lp = joint(l, 'Left eye', [492, 155], [492, 144], head, [-90, 90]),
    rp = joint(l, 'Right eye', [546, 155], [546, 144], head, [-90, 90]);
  const eye = (b: Bone2, x: number) =>
    part(l, b, b.name, oval(white, x, 155, 6, 13), oval('#92e6d8', x, 149, 4));
  const left = eye(lp, 492);
  eye(rp, 546);
  const mouth = joint(l, 'Smile', [519, 186], [528, 186], head);
  part(l, mouth, 'Smile', line(ice, 5, [509, 182], [519, 192], [529, 182]));
  part(
    l,
    body,
    'Scarf',
    line(ink, 31, [421, 221], [509, 227]),
    line(ice, 21, [421, 221], [509, 227]),
    line('#39aaa4', 6, [456, 215], [455, 232])
  );
  const upper = joint(l, 'Near shoulder', [434, 248], [421, 299], body, [-116, 116]),
    hand = joint(l, 'Near glove', [421, 299], [434, 339], upper, [-149, 111]);
  part(
    l,
    upper,
    'Near sleeve',
    line(ink, 51, [434, 248], [421, 299]),
    line('#f97049', 38, [434, 248], [421, 299]),
    line('#ffad63', 9, [426, 243], [415, 276])
  );
  part(
    l,
    hand,
    'Glove',
    line(ink, 44, [421, 299], [434, 339]),
    line('#fb7949', 32, [421, 299], [434, 339]),
    oval('#595577', 435, 345, 23, 24, 6),
    line(gold, 9, [413, 334], [449, 323])
  );
  key(l, channel(hips, 'y'), [
    [0, 1],
    [6, 7],
    [12, 1],
    [18, 7],
    [24, 1],
  ]);
  key(l, channel(body), [
    [0, -1],
    [12, 5],
    [24, -1],
  ]);
  key(l, channel(head), [
    [0, 1],
    [12, -7],
    [24, 1],
  ]);
  key(l, channel(shoulder), [
    [0, 54],
    [12, -23],
    [24, 54],
  ]);
  key(l, channel(upper), [
    [0, -51],
    [12, 30],
    [24, -51],
  ]);
  key(l, channel(hand), [
    [0, -15],
    [12, 5],
    [24, -15],
  ]);
  faceChannels(l);
  r.face = [
    { bone: lp.id, feature: 'Left eye', amount: 10 },
    { bone: rp.id, feature: 'Right eye', amount: 10 },
    { bone: mouth.id, feature: 'Mouth', amount: 10 },
  ];
  r.faceTiming = 'Independent';
  prop(l, faceKey).v = 1;
  key(l, blinkKey, [
    [0, 0],
    [14, 0],
    [16, 1],
    [18, 0],
    [24, 0],
  ]);
  // Counter-rotate each boot through contact. These are editable sparse
  // FK keys; the example needs no special playback or rendering path.
  for (const f of [0, 3, 6, 9, 11, 12, 15, 18, 21, 23, 24]) {
    const q = solve(r, (k) => (l.props[k] ? rawValue(l.props[k], f) : undefined), {
      frame: f % 24,
      sceneToRig: local,
    });
    for (const t of q.filter((t) => t.bone.name.endsWith(' boot'))) {
      const phase = (f + (t.bone.name.startsWith('Far') ? 0 : 12)) % 24;
      const heel = phase < 10 ? 0 : phase < 16 ? (phase - 10) * 3 : (18 * (24 - phase)) / 8;
      insertKey(
        l,
        channel(t.bone),
        f,
        Math.round((heel - (Math.atan2(t.basis.s, t.basis.c) * 180) / Math.PI) * 100) / 100,
        'Linear'
      );
    }
  }
  r.loop = { start: 0, end: 23, cycles: 5, pause: 0 };
  r.poses = [
    { id: uid(), name: 'Wave', values: { [channel(upper)]: -85, [channel(hand)]: -47, [faceKey]: 1 } },
    { id: uid(), name: 'Reach', values: { [channel(upper)]: -48, [channel(hand)]: -29, [faceKey]: 4 } },
  ];
  r.views = [
    { id: uid(), name: 'Three-quarter', values: { [channel(head)]: 1, [faceKey]: 1 }, hidden: [], swaps: {} },
    {
      id: uid(),
      name: 'Profile',
      values: { [channel(head)]: 11, [faceKey]: 0 },
      hidden: [left.id],
      swaps: {},
    },
  ];
  return { sc, l, b: r.bones.find((b) => b.name === 'Near shin')! };
}
function arm() {
  const { sc, part, group, backdrop, joint } = studio('Relay · magnetic arm');
  const light = '#9edfcf',
    metal = '#4ca6a4',
    shadow = '#2b4052',
    paint = '#ff8556';
  const sky = rect('#183244', 0, 0, 960, 600);
  sky.art!.paint = { type: 'Linear', a: [0, -300], b: [0, 300], first: '#172439', last: '#294f58' };
  backdrop([
    sky,
    ...Array.from({ length: 18 }, (_, i) => rect(shadow, 18 + i * 55, 0, 1, 600)),
    ...Array.from({ length: 12 }, (_, i) => rect(shadow, 0, i * 55, 960, 1)),
    ...[1, 2, 3].map((i) => line('#427781', 5, [51, 35 + i * 20], [106, 35 + i * 20])),
    ...Array.from({ length: 4 }, (_, i) => oval(i === 2 ? gold : '#40747d', 801 + i * 28, 61, 7)),
    rect(ink, 0, 502, 960, 98),
    rect('#597481', 0, 504, 960, 3),
    rect('#172032', 0, 541, 960, 59),
    ...Array.from({ length: 28 }, (_, i) => line('#344154', 5, [34 * i, 566], [15 + 34 * i, 552])),
    line(ink, 54, [110, 476], [361, 476]),
    line(metal, 41, [110, 476], [361, 476]),
    line(light, 7, [103, 465], [184, 465]),
    polygon(
      '#496279',
      [
        [174, 480],
        [193, 398],
        [273, 398],
        [294, 480],
      ],
      7
    ),
    line(ink, 35, [579, 490], [859, 490]),
    line('#8fddd0', 9, [569, 481], [870, 481]),
    ...[0, 1, 2].flatMap((i) => [
      rect(metal, 608 + 74 * i, 429, 56, 46),
      rect(light, 608 + 74 * i, 429, 56, 9),
      rect('#195363', 630 + i * 74, 432, 12, 19),
    ]),
  ]);
  const l = group('Relay · skeleton'),
    r = l.skeleton!;
  const a = joint(l, 'Base', [232, 397], [411, 140], undefined, [-65, 85]),
    b = joint(l, 'Elbow', [411, 140], [679, 225], a, [-75, 105]),
    c = joint(l, 'Wrist', [679, 225], [679, 299], b, [-138, 138]);
  const bolt = (x: number, y: number) => [
    oval(ink, x, y, 42),
    oval('#475c71', x, y, 34),
    oval('#132333', x, y, 22),
    oval(ice, x, y, 13),
    line('#488484', 4, [x - 6, y + 6], [x + 6, y - 6]),
  ];
  part(
    l,
    a,
    'Lift column',
    line(ink, 92, [232, 397], [411, 140]),
    line(gold, 78, [232, 397], [411, 140]),
    line('#e16a32', 18, [266, 382], [429, 155]),
    line(white, 8, [235, 344], [356, 174]),
    line('#293e4c', 24, [286, 319], [365, 209]),
    line('#5c8085', 8, [287, 316], [366, 206]),
    ...bolt(232, 397)
  );
  part(
    l,
    b,
    'Forearm',
    line(ink, 83, [411, 140], [679, 225]),
    line(paint, 70, [411, 140], [679, 225]),
    line('#ffbe63', 20, [429, 128], [670, 204]),
    line('#e15b38', 13, [434, 169], [640, 234]),
    ...Array.from({ length: 4 }, (_, i) =>
      line(ink, 9, [535 + 19 * i, 164 + 6 * i], [525 + 19 * i, 189 + 6 * i])
    ),
    ...bolt(411, 140)
  );
  part(
    l,
    c,
    'Swivel',
    line(ink, 52, [679, 225], [679, 299]),
    line(metal, 38, [679, 225], [679, 299]),
    line(light, 7, [667, 236], [667, 283]),
    line(ink, 35, [640, 296], [717, 296]),
    line('#6b8b96', 21, [640, 296], [717, 296]),
    ...bolt(679, 225)
  );
  for (const d of [-1, 1]) {
    const p = joint(
      l,
      d === 1 ? 'Right jaw' : 'Left jaw',
      [679 + d * 34, 298],
      [679 + d * 29, 362],
      c,
      [-46, 46]
    );
    part(
      l,
      p,
      p.name,
      line(ink, 23, [679 + d * 34, 299], [679 + d * 51, 337], [679 + d * 26, 366]),
      line(gold, 12, [679 + d * 34, 299], [679 + d * 51, 337], [679 + d * 26, 366]),
      oval(white, 679 + d * 34, 298, 8, 8, 4)
    );
    key(l, channel(p), [
      [0, 0],
      [18, -d * 14],
      [29, d * 23],
      [47, d * 22],
      [57, 0],
    ]);
  }
  const tip = createMagnet(r, b, 'Tip', b.b);
  tip.bend = 'Clockwise';
  tip.span = { start: 0, end: 59, release: 5 };
  installMagnet(l, tip);
  key(l, magnetKey(tip, 'x'), [
    [0, 197],
    [16, 231],
    [36, 120],
    [59, 197],
  ]);
  key(l, magnetKey(tip, 'y'), [
    [0, -79],
    [16, -19],
    [31, -92],
    [45, -137],
    [59, -79],
  ]);
  const weld = createMagnet(r, c, 'Weld', b.b);
  installMagnet(l, weld);
  key(l, channel(c), [
    [0, 0],
    [15, -9],
    [30, -26],
    [46, -7],
    [59, 0],
  ]);
  r.loop = { start: 0, end: 59, cycles: 2, pause: 0 };
  r.poses = [
    { name: 'Unfold', id: uid(), values: { [magnetKey(tip, 'x')]: 290, [magnetKey(tip, 'y')]: -52 } },
    { name: 'Inspect', id: uid(), values: { [magnetKey(tip, 'x')]: 87, [magnetKey(tip, 'y')]: -163 } },
  ];
  return { sc, l, b };
}
function puppet() {
  const { sc, add, backdrop, joint } = studio('Saffron · painted puppet');
  const lake = '#105a70',
    blue = '#13647b',
    light = '#429699';
  const sky = rect(lake, 0, 0, 960, 600);
  sky.art!.paint = {
    type: 'Linear',
    a: local([300, 0]),
    b: local([610, 558]),
    first: '#123652',
    last: '#198889',
  };
  const leaves = (x: number, y: number, w: number, turn: number) => [
    oval(blue, x, y, w, w * 0.69, 5, blue, turn),
    line(light, 4, [x - w * 0.58, y - 6], [x + 12, y + 8], [x + w * 0.38, y + 27]),
  ];
  backdrop([
    sky,
    ...leaves(92, 65, 163, 15),
    ...leaves(912, 517, 158, -24),
    ...leaves(63, 520, 135, -46),
    ...leaves(848, -5, 188, 150),
    ...Array.from({ length: 13 }, (_, i) =>
      oval(
        '#f68f66',
        135 + 49 * Math.cos((i * 6.28) / 13),
        505 + 33 * Math.sin((i * 6.28) / 13),
        36,
        12,
        2,
        '#ffb494',
        (i * 360) / 13
      )
    ),
    oval(gold, 135, 505, 27, 18),
    ...[
      [87, 243],
      [122, 183],
      [848, 151],
      [304, 463],
      [843, 375],
      [588, 116],
      [608, 88],
      [712, 460],
      [752, 438],
      [185, 221],
    ].flatMap(([x, y], i) => [
      oval(lake, x, y, 5 + i, 5 + i, 3, light),
      oval(ice, x + i * 0.35, y - 3, 2 + i * 0.18),
    ]),
    ...[
      [331, 80],
      [839, 266],
      [753, 490],
      [459, 513],
      [199, 150],
      [78, 385],
    ].map(([x, y]) => star(x, y, 12, ice)),
    line('#08384f', 8, [38, 170], [142, 146], [269, 179]),
    line('#75c9bb', 5, [609, 535], [770, 516], [964, 359]),
    line('#75c9bb', 4, [589, 555], [860, 525], [968, 408]),
  ]);
  const body = oval('#ffd994', 472, 295, 242, 119, 6);
  body.art!.paint = {
    type: 'Linear',
    a: local([404, 174]),
    b: local([405, 416]),
    first: '#ffb654',
    last: '#ff6641',
  };
  const fin = (dir: number) =>
    polygon(
      '#ff8e4b',
      dir === 1
        ? [
            [423, 392],
            [346, 461],
            [454, 446],
            [509, 410],
            [529, 382],
          ]
        : [
            [359, 202],
            [413, 126],
            [511, 139],
            [583, 205],
          ],
      6
    );
  const l = add('Saffron · fins', [
    polygon(
      red,
      [
        [324, 301],
        [157, 173],
        [169, 248],
        [185, 282],
        [216, 300],
        [174, 332],
        [151, 418],
      ],
      7
    ),
    polygon(gold, [
      [157, 181],
      [207, 256],
      [280, 305],
      [213, 353],
      [151, 412],
      [185, 335],
      [218, 300],
      [182, 274],
    ]),
    ...[-1, 1].map((d) => line(ink, 5, [247, 298], [215, 302 + d * 29], [181, 298 + d * 67])),
    fin(1),
    fin(-1),
    line(white, 7, [408, 172], [454, 152], [502, 167]),
    body,
    oval('#ffeec5', 557, 299, 106, 97),
    oval('#ff9353', 537, 292, 81, 105),
    oval('#ff7c48', 555, 287, 67, 90),
    polygon('#ffe0a2', [
      [585, 217],
      [602, 266],
      [607, 311],
      [571, 382],
      [607, 370],
      [668, 324],
      [654, 271],
    ]),
    ...[0, 1, 2, 3].flatMap((i) =>
      [-1, 1].map((d) =>
        line(
          '#e65639',
          5,
          [321 + i * 43, 288 + d * 65],
          [350 + i * 43, 284 + d * 50],
          [329 + i * 43, 285 + d * 35]
        )
      )
    ),
    oval('#ed6037', 435, 310, 92, 45, 5, ink, -17),
    oval(gold, 431, 310, 64, 26, 0, ink, -17),
    line(white, 7, [397, 317], [425, 309], [467, 292]),
    oval(ink, 635, 274, 30),
    oval(white, 635, 274, 25),
    oval(ink, 640, 274, 16),
    oval(white, 646, 268, 5),
    oval('#fb6060', 636, 323, 23, 12),
    line(ink, 6, [668, 311], [684, 326], [708, 306]),
    ...[
      [328, 249],
      [369, 218],
      [462, 201],
      [530, 221],
      [543, 354],
      [471, 384],
      [351, 331],
    ].map(([x, y]) => oval(white, x, y, 7)),
    line(white, 9, [493, 193], [562, 193], [601, 217]),
  ]);
  createRig(l);
  const r = l.skeleton!;
  const head = joint(l, 'Head', [669, 297], [505, 297], undefined, [-22, 22]);
  const mid = joint(l, 'Body', [505, 297], [324, 297], head, [-22, 22]);
  const tail = joint(l, 'Tail', [324, 297], [229, 297], mid, [-47, 47]);
  mid.softness = 0.42;
  tail.softness = 0.28;
  key(l, channel(head), [
    [0, 0],
    [14, 3],
    [31, -1],
    [47, 0],
  ]);
  key(l, channel(mid), [
    [0, 0],
    [12, 12],
    [29, -13],
    [47, 0],
  ]);
  key(l, channel(tail), [
    [0, 17],
    [13, 32],
    [29, -32],
    [47, 17],
  ]);
  r.loop = { start: 0, end: 47, cycles: 3, pause: 0 };
  return { sc, l, b: tail };
}
export function makeExample(name: string) {
  return name === 'arm' ? arm() : name === 'fish' ? puppet() : walk();
}
export function bindPuppet(sc: Scene, l: Layer, b: Bone2) {
  const r = l.skeleton!,
    { box, mask } = artworkMask(l, sc, 0),
    s = makeSurface(r, box, 'Grid', 16, mask);
  const i = s.rest.reduce(
    (best, q, i) =>
      Math.hypot(q[0] - 162, q[1] + 23) < Math.hypot(s.rest[best][0] - 162, s.rest[best][1] + 23) ? i : best,
    0
  );
  s.volume = 0.75;
  s.pins = [{ index: i, strength: 1 }];
  // Hand-paint a soft transition at each hinge so both tips of the forked
  // tail follow the joint. The guard band supports edge triangles only; the
  // sampled alpha still clips every brush dab and display pixel.
  const touched = new Set<number>(),
    coverageMap = coverage(box, mask);
  const ramp = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  s.weights = s.rest.map((p, i) => {
    const x = p[0] + 480,
      tail = 1 - ramp((x - 237) / 174),
      head = ramp((x - 418) / 170);
    if (tail > 0.05 && tail < 0.94 && coverageMap.accepts(p, b)) touched.add(i);
    return [head, 1 - tail - head, tail];
  });
  const rows = sampleWeights(s, r.bones, 0);
  writeWeights(s, r.bones, b.id, 0, rows, touched);
  writeWeights(
    s,
    r.bones,
    b.id,
    23,
    rows.map((row) => withInfluence(row, 2, row[2] + 0.16)),
    touched
  );
  writeWeights(s, r.bones, b.id, 47, rows, touched);
  r.surfaces = [s];
}
