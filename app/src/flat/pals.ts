import { makeLayer, makeScene } from '@/model/factory';
import { prop, insertKey } from '@/model/tracks';
import { uid } from '@/model/math';
import type { Layer, LayerType, Scene, Point, Project, AssetControl, Stroke } from '@/model/types';
import { syncInstance } from './assets';
import { createRig, appendBone, channel, labelBone } from './rig';

// An original starter assembled from ordinary editable layers. No render-time
// preset, image URLs or special-case character logic are needed to open it.
function artist(sc: Scene) {
  function add(type: LayerType, label: string, g?: Layer) {
    const l = makeLayer(type, label, '', sc);
    l.folder = g?.id;
    sc.layers.splice(g ? sc.layers.indexOf(g) + 1 : 0, 0, l);
    return l;
  }
  function group(label: string, g?: Layer) {
    return add('group', label, g);
  }
  function paint(l: Layer, d: Record<string, number>) {
    for (const [k, v] of Object.entries(d)) prop(l, k).v = v;
    return l;
  }
  function shape(
    g: Layer,
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    c: string,
    r = 0,
    stroke = 0,
    angle = 0
  ) {
    const l = add('shape', label, g);
    l.shape = r < 0 ? 'Ellipse' : 'Rectangle';
    l.fill = c;
    l.strokeColor = night;
    return paint(l, { x, y, width: w, height: h, round: Math.max(0, r), stroke, rot: angle });
  }
  function path(g: Layer, label: string, color: string, points: Point[]) {
    const l = shape(g, label, sc.w / 2, sc.h / 2, sc.w, sc.h, color);
    l.shape = 'Path';
    l.points = points.map(([x, y]) => [x / sc.w - 0.5, y / sc.h - 0.5]);
    return l;
  }
  function ink(g: Layer, label: string, ...strokes: Stroke[]) {
    const l = add('vector', label, g);
    l.drawings![1].strokes = strokes.map((t) => ({
      ...t,
      pts: t.pts.map(([x, y]) => [x - sc.w / 2, y - sc.h / 2]),
    }));
    l.inkPath = true;
    return l;
  }
  return { add, group, paint, shape, path, ink };
}
const night = '#222044',
  foam = '#ffefd3',
  cream = '#fff9e4',
  apricot = '#ff723d',
  peach = '#ffbc70',
  glass = '#22284d',
  mint = '#8cf8dd';
const line = (color: string, w: number, ...pts: Point[]): Stroke => ({ pts, color, w });
function animate(l: Layer, k: string, values: number[], ease = 'Ease In Out') {
  values.forEach((v, i) => insertKey(l, k, Math.round((i * 95) / (values.length - 1)), v, ease));
}
function pal() {
  const sc = makeScene('Pico', 880, 780, 24, 96),
    { group, paint, shape, ink } = artist(sc);
  const g = group('Pico · Artwork');
  g.drawGroup = { mode: 'vector' };
  g.icon = 'PencilRuler';
  g.open = true;
  const feet = group('Boots', g);
  for (const d of [-1, 1]) {
    const x = 409 + 63 * d;
    shape(feet, 'Stride', x, 607, 52, 96, glass, 25, 7, -d * 8);
    shape(feet, 'Sole', x + 7 * d, 663, 119, 41, night, 19);
    shape(feet, 'Boot', x + 7 * d, 647, 108, 57, foam, 27, 9);
    shape(feet, 'Toe', x + 25 * d, 638, 39, 13, cream, 6);
  }
  // Single, deformable arm with a rigid mitten on its distal joint.
  const upper: Point = [515, 462],
    elbow: Point = [714, 459],
    wrist: Point = [794, 413];
  const arm = ink(
    g,
    'Waving arm',
    line(night, 68, upper, elbow, wrist),
    line('#535287', 47, upper, elbow, wrist),
    line('#7773b4', 10, [557, 445], [672, 443], [764, 416]),
    line('#373865', 8, [649, 437], [653, 481]),
    line('#373865', 8, [697, 436], [710, 478])
  );
  createRig(arm);
  const local = ([x, y]: Point): Point => [x - 440, y - 390];
  const shoulder = appendBone(arm, local(upper), local(elbow))!,
    fore = appendBone(arm, local(elbow), local(wrist), shoulder.id)!;
  shoulder.name = 'Shoulder';
  fore.name = 'Wrist';
  shoulder.radius = 71;
  fore.radius = 66;
  arm.skeleton!.weights = [{ bone: fore.id, radius: 68, point: local(wrist), strength: 1 }];
  labelBone(arm, shoulder);
  labelBone(arm, fore);
  animate(arm, channel(shoulder), [-10, -16, -9, -16, -10]);
  animate(arm, channel(fore), [-20, -36, -10, -35, -20]);
  const glove = group('Mitten · Wrist', g);
  glove.parent = arm.id;
  glove.socket2 = fore.id;
  glove.offsetMatrix = [1, 0, 0, 1, -440, -390];
  shape(glove, 'Palm', 821, 396, 102, 88, cream, 41, 9, -29);
  shape(glove, 'Thumb', 791, 380, 41, 65, cream, 20, 8, -18);
  shape(glove, 'Palm patch', 825, 404, 72, 52, cream, 24, 0, -33);
  shape(glove, 'Cuff', 781, 420, 32, 81, peach, 15, 8, -27);
  const body = group('Jackets', g);
  shape(body, 'Suit lining', 410, 503, 254, 219, night, 89, 12);
  const jackets = [
    ['Tangerine', apricot],
    ['Lagoon', '#20c1b4'],
    ['Iris', '#9782ff'],
  ].map(([name, c], i) => {
    const l = shape(body, name, 410, 499, 245, 211, c, 84, 6);
    l.hidden = i !== 0;
    return l;
  });
  shape(body, 'Belt', 411, 557, 177, 58, night, 22);
  shape(body, 'Buckle', 411, 557, 72, 58, peach, 15, 7);
  shape(body, 'Panel', 411, 557, 39, 16, night, 5);
  shape(body, 'Lamp', 419, 557, 8, 8, mint, -1);
  shape(body, 'Breast pocket', 437, 487, 113, 29, cream, 14, 7);
  shape(body, 'Pocket trim', 433, 487, 59, 8, '#e9bc94', 4);
  const back = group('Left arm', g);
  shape(back, 'Sleeve', 281, 491, 79, 139, '#535287', 39, 10, 21);
  shape(back, 'Cuff', 263, 524, 91, 31, peach, 15, 8, 13);
  shape(back, 'Left glove', 253, 564, 91, 91, cream, -1, 10);
  shape(back, 'Glove shade', 245, 584, 49, 18, '#f5c492', 9, 0, 12);
  const head = paint(group('Head tilt', g), { x: 411, y: 326, ax: -29, ay: -64 });
  const antenna = group('Antenna', head);
  shape(antenna, 'Stem', 408, 145, 23, 106, night, 10, 0, -13);
  shape(antenna, 'Signal', 398, 95, 64, 64, apricot, -1, 10);
  shape(antenna, 'Beacon light', 390, 85, 18, 15, cream, -1);
  shape(head, 'Left earpiece', 202, 303, 86, 150, apricot, 36, 10, -3);
  shape(head, 'Right earpiece', 620, 303, 84, 150, apricot, 36, 10, 3);
  shape(head, 'Housing', 410, 303, 403, 280, foam, 103, 12);
  shape(head, 'Chin', 410, 373, 348, 108, '#f3c397', 50);
  shape(head, 'Cap', 410, 293, 383, 252, cream, 95);
  shape(head, 'Visor', 420, 302, 333, 198, night, 74, 4);
  shape(head, 'Lens', 420, 309, 314, 169, glass, 69);
  ink(
    head,
    'Glass glint',
    line('#5a5c88', 10, [290, 259], [299, 241], [323, 234], [374, 233]),
    line('#515581', 9, [393, 233], [411, 233])
  );
  shape(head, 'Blush L', 314, 333, 40, 19, '#fd8979', 10);
  shape(head, 'Blush R', 533, 333, 40, 19, '#fd8979', 10);
  const eyes = group('Expressions', head);
  const happy = ink(
    eyes,
    'Joy',
    line(mint, 15, [331, 301], [342, 264], [372, 266], [384, 301]),
    line(mint, 15, [467, 301], [476, 264], [506, 264], [519, 300]),
    line(mint, 12, [396, 321], [406, 344], [439, 344], [452, 321])
  );
  const curious = ink(
    eyes,
    'Curious',
    line(mint, 25, [358, 279], [358, 310]),
    line(mint, 25, [492, 279], [492, 310]),
    line(mint, 14, [416, 336], [424, 327], [434, 336], [424, 345], [416, 336])
  );
  const wink = ink(
    eyes,
    'Wink',
    line(mint, 24, [357, 281], [357, 306]),
    line(mint, 14, [516, 276], [475, 295], [516, 309]),
    line(mint, 12, [396, 321], [411, 343], [441, 339], [452, 318])
  );
  curious.hidden = wink.hidden = true;
  const props = group('Star badge', head);
  shape(props, 'Badge base', 256, 205, 81, 81, apricot, -1, 7);
  const star = shape(props, 'Star', 256, 204, 59, 59, '#ffe878', 0, 0, -14);
  star.shape = 'Star';
  const state = (name: string, layers: Layer[], animate: boolean): AssetControl => ({
    key: 'a2_' + uid(),
    name,
    kind: 'Variants',
    min: 0,
    max: layers.length - 1,
    initial: 0,
    animate,
    states: layers.map((l) => ({ label: l.name, ids: [l.id] })),
  });
  const slider = (name: string, l: Layer, k: string, v: number, min: number, max: number): AssetControl => ({
    key: 'a2_' + uid(),
    name,
    kind: 'Slider',
    min,
    max,
    initial: v,
    animate: true,
    states: [],
    target: { id: l.id, channel: k },
  });
  sc.character = {
    controls: [
      state('Expression', [happy, curious, wink], true),
      slider('Wave', arm, channel(fore), -28, -62, 18),
      state('Jacket', jackets, false),
      {
        key: 'a2_' + uid(),
        name: 'Badge',
        kind: 'Switch',
        initial: 1,
        min: 0,
        max: 1,
        animate: true,
        states: [
          { label: 'Off', ids: [] },
          { label: 'On', ids: [props.id] },
        ],
      },
      slider('Tilt', head, 'rot', 0, -24, 24),
    ],
  };
  return sc;
}
export function makePals(project: Project) {
  const sc = makeScene('Pocket pals', 1536, 816, 24, 96),
    source = pal(),
    { group, shape, path, add, paint, ink } = artist(sc);
  project.scenes[sc.id] = sc;
  project.scenes[source.id] = source;
  const media = {
    id: uid(),
    scene: source.id,
    name: source.name,
    type: 'comp' as const,
    w: source.w,
    h: source.h,
  };
  project.media.unshift(media);
  const bg = group('Apricot pass');
  shape(bg, 'Sky', 768, 408, 1536, 816, '#fca386');
  shape(bg, 'Haze', 768, 477, 1536, 420, '#ffb790');
  shape(bg, 'Horizon', 768, 577, 1536, 395, '#ffd09a');
  shape(bg, 'Sun halo', 817, 254, 448, 448, '#ffcd89', -1);
  shape(bg, 'Sun', 817, 254, 366, 366, '#fff1b3', -1);
  const cloud = (x: number, y: number, w: number) => {
    const l = ink(
      bg,
      'High cloud',
      line('#ffdfb2', 20, [x, y], [x + w, y]),
      line('#ffdfb2', 42, [x + w * 0.2, y - 14], [x + w * 0.73, y - 14]),
      line('#ffdfb2', 78, [x + w * 0.38, y - 30], [x + w * 0.55, y - 30])
    );
    animate(l, 'x', [728, 796], 'Linear');
  };
  cloud(55, 176, 243);
  cloud(958, 213, 227);
  cloud(1319, 124, 260);
  path(bg, 'Far ridgeline', '#e1827b', [
    [0, 302],
    [126, 388],
    [199, 367],
    [433, 498],
    [654, 359],
    [816, 493],
    [1083, 323],
    [1297, 387],
    [1476, 283],
    [1536, 306],
    [1536, 660],
    [0, 660],
  ]);
  path(bg, 'Violet hills', '#935e82', [
    [0, 451],
    [269, 360],
    [567, 501],
    [742, 432],
    [899, 470],
    [1127, 379],
    [1243, 468],
    [1536, 323],
    [1536, 708],
    [0, 708],
  ]);
  path(bg, 'Near ridge', '#514370', [
    [0, 395],
    [95, 474],
    [323, 539],
    [541, 508],
    [919, 574],
    [1220, 471],
    [1390, 532],
    [1536, 465],
    [1536, 700],
    [0, 700],
  ]);
  shape(bg, 'Plateau', 768, 801, 2140, 406, '#332e59', -1);
  shape(bg, 'Trail', 768, 703, 1847, 167, '#c07375', -1);
  shape(bg, 'Sand', 768, 681, 1760, 128, '#ffb866', -1);
  for (const [x, y, w] of [
    [134, 669, 102],
    [1466, 694, 161],
    [810, 722, 88],
    [1033, 638, 146],
    [349, 728, 80],
  ])
    shape(bg, 'Glimmer', x, y, w, 7, '#ffe19a', 3);
  shape(bg, 'Footprint A', 412, 681, 453, 68, '#a85d74', -1);
  shape(bg, 'Footprint B', 1164, 693, 357, 46, '#a85d74', -1);
  for (const [x, y, k] of [
    [87, 280, 36],
    [1280, 193, 35],
    [982, 107, 26],
    [638, 148, 23],
    [1456, 247, 24],
    [188, 359, 21],
  ]) {
    const l = shape(bg, 'Twinkle', x, y, k, k, '#fff3c6');
    l.shape = 'Star';
    animate(l, 'rot', [0, 72], 'Linear');
    animate(l, 'opacity', [38, 100, 38]);
  }
  const layers: Layer[] = [];
  for (const i of [1, 0]) {
    const l = add('comp', i ? 'Pico · Echo' : 'Pico · Lead');
    l.child = source.id;
    l.src = media.id;
    l.color = i ? '#59d6c0' : '#ff8756';
    l.cycle = 'Loop';
    const scale = i ? 82 : 103;
    paint(l, { x: i ? 1147 : 432, y: i ? 453 : 380, sx: i ? -scale : scale, sy: scale });
    l.unlink = true;
    syncInstance(l, source);
    layers.push(l);
    const [face, wave, jacket, badge, tilt] = source.character!.controls.map((c) => c.key);
    prop(l, jacket).v = i;
    prop(l, badge).v = 1 - i;
    animate(l, wave, i ? [-30, 1, -38, -6, -32, -4, -30] : [-14, -41, -12, -37, -11, -42, -14]);
    animate(l, face, i ? [1, 0, 2, 0, 1] : [0, 2, 0, 1, 0], 'Hold');
    animate(l, tilt, i ? [9, -3, 9, 4, 9] : [-8, 0, -11, 1, -8]);
    animate(l, 'y', i ? [453, 426, 453, 430, 453] : [380, 367, 380, 355, 380]);
    if (i) animate(l, badge, [0, 0, 1, 1, 0], 'Hold');
    l.open = !i;
  }
  sc.markers = ['Greeting', 'Wink', 'Swap', 'Encore'].map((name, i) => ({
    id: uid(),
    f: i * 24,
    color: ['#ffbd5d', '#83d6cd', '#c78fff', '#ff8e68'][i],
    name,
  }));
  return { sc, source, lead: layers[1], asset: media };
}
