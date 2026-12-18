import { makeLayer, makeScene } from '@/model/factory';
import type { Layer, Point, Scene } from '@/model/types';
import { prop } from '@/model/tracks';
import { copy, uid } from '@/model/math';
import { workingProject } from '@/state/editor';
import { installSpace } from '@/space/data';
import { createNode, connect, ownerOf } from '@/nodes/graph';
import { factory } from '@/studio/settings';
import { surface, lightLayer, type Material } from './model';
import { bindMaterial, pull, lattice } from './uv';
import { materialPath } from './branch';
import { Pen, printDesign, key, horizon, deck, waves } from './engraving';
import { tideScore } from './score';

// One shared print, three uses: an animated cut sail, a cloth simulation and
// a relightable card. No serialized meshes or prerendered frames are required.
function params(l: Layer, v: Record<string, number>) {
  for (const [k, n] of Object.entries(v)) prop(l, k).v = n;
  return l;
}
function piece(
  sc: Scene,
  m: Material,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  points?: Point[],
  pose?: Point[]
) {
  const l = makeLayer('shape', name, '', sc, '#ff8057');
  l.fill = '#ffc279';
  params(l, { x, y, width: w, height: h });
  const point = ([u, v]: Point): Point => [(u - x) / w, (v - y) / h];
  if (points) {
    l.shape = 'Path';
    l.points = points.map(point);
    l.morphTo = pose?.map(point);
  }
  sc.layers.unshift(l);
  bindMaterial(l, m.id, sc, 0);
  l.surface!.n = 16;
  return l;
}
function dyes(print: Scene) {
  const cloth = surface('Denim', factory),
    silk = surface('Denim', factory);
  Object.assign(cloth, {
    name: 'Sun & sea · cotton',
    size: 256,
    ambient: 46,
    edge: 23,
    emboss: 31,
    spec: 17,
    curvature: 32,
  });
  Object.assign(cloth.maps.base, {
    src: 'Composition',
    ref: print.id,
    tiling: 'Clamp',
    paint: [
      {
        tip: 'Star',
        color: '#fff9cd',
        points: [
          [0.84, 0.27],
          [0.39, 0.48],
          [0.75, 0.635],
        ],
        opacity: 99,
        size: 5.3,
      },
    ],
  });
  Object.assign(cloth.maps.height, { color: '#bdc6cc', other: '#727478', density: 26, tiling: 'Repeat' });
  Object.assign(cloth.maps.emit, {
    enabled: true,
    paint: [
      {
        tip: 'Star',
        color: '#ffd990',
        points: [
          [0.84, 0.27],
          [0.39, 0.48],
          [0.75, 0.635],
        ],
        opacity: 100,
        size: 5.5,
      },
    ],
  });
  Object.assign(silk, {
    name: 'Honey · ribbed silk',
    style: 'Cel',
    bands: 5,
    size: 256,
    edge: 27,
    ambient: 56,
    spec: 18,
    emboss: 30,
    curvature: 44,
  });
  Object.assign(silk.maps.base, {
    src: 'Stripes',
    density: 6,
    angle: -27,
    tiling: 'Repeat',
    color: '#ffe6a2',
    other: '#ffad42',
  });
  Object.assign(silk.maps.height, { src: 'Stripes', angle: -27, tiling: 'Repeat', density: 6 });
  for (const m of [cloth, silk])
    for (const map of Object.values(m.maps)) if (map.tiling !== 'Repeat') map.tiling = 'Clamp';
  const metal = copy(cloth);
  metal.id = uid();
  metal.name = 'Sun & sea · enamel';
  metal.curvature = 6;
  metal.maps.metal.color = '#585858';
  metal.maps.rough.color = '#828282';
  Object.assign(metal.maps.height, { src: 'Composition', ref: print.id, tiling: 'Clamp' });
  metal.emboss = 56;
  return { cloth, silk, metal };
}
function sail(sc: Scene, cloth: Material, silk: Material) {
  horizon(sc);
  const hull = deck(sc);
  const red: Point[] = [
    [555, 88],
    [453, 109],
    [374, 133],
    [337, 164],
    [311, 203],
    [296, 247],
    [295, 283],
    [307, 309],
    [330, 328],
    [388, 330],
    [462, 330],
    [553, 331],
    [550, 281],
    [549, 237],
    [550, 176],
  ];
  const bent: Point[] = [
    [555, 88],
    [436, 100],
    [349, 132],
    [322, 161],
    [302, 193],
    [297, 226],
    [304, 259],
    [325, 291],
    [357, 312],
    [412, 317],
    [483, 324],
    [553, 331],
    [554, 270],
    [551, 226],
    [553, 147],
  ];
  const main = piece(sc, cloth, 'Mainsail · print', 425, 210, 264, 246, red, bent);
  const b = main.surface!;
  b.warp = pull(lattice(b.box, b.n), b.n, ((b.n + 1) * b.n) / 2 + b.n / 2, 27, -17, 0.52);
  key(main, 'mt_warp', [
    [0, 5],
    [23, 84],
    [46, 18],
    [75, 100],
    [98, 6],
    [118, 87],
    [143, 13],
  ]);
  key(main, 'morph', [
    [0, 0],
    [27, 100],
    [53, 3],
    [76, 88],
    [103, 8],
    [121, 92],
    [143, 0],
  ]);
  key(main, 'mt_glow', [
    [0, 65],
    [36, 400],
    [50, 140],
    [70, 290],
    [118, 74],
    [143, 65],
  ]);
  prop(main, 'morph').label = 'Path morph';
  main.open = true;
  main.show = ['morph', 'mt_warp'];
  const front = piece(
    sc,
    silk,
    'Jib · gold',
    643,
    225,
    174,
    210,
    [
      [573, 119],
      [636, 185],
      [687, 242],
      [724, 305],
      [657, 319],
      [575, 327],
      [592, 276],
      [600, 231],
      [596, 183],
    ],
    [
      [573, 119],
      [641, 189],
      [700, 258],
      [723, 307],
      [650, 304],
      [575, 327],
      [606, 268],
      [609, 215],
      [593, 165],
    ]
  );
  key(front, 'morph', [
    [0, 100],
    [23, 13],
    [55, 87],
    [76, 0],
    [100, 94],
    [132, 8],
    [143, 86],
  ]);
  const rig = makeLayer('group', 'Boat · motion', '', sc, '#e8905f');
  rig.open = true;
  sc.layers.unshift(rig);
  for (const l of [front, main, hull]) l.folder = rig.id;
  key(
    rig,
    'x',
    [
      [0, 411],
      [143, 549],
    ],
    'Linear'
  );
  key(rig, 'y', [
    [0, 274],
    [33, 260],
    [66, 274],
    [98, 260],
    [127, 275],
    [143, 268],
  ]);
  key(rig, 'rot', [
    [0, -2.8],
    [32, 1.8],
    [71, -1.4],
    [96, 2.5],
    [143, -2.4],
  ]);
  waves(sc);
  const sun = lightLayer(sc, 'Point');
  sun.name = 'Sun · sweep';
  params(sun, {
    lt_height: 48,
    lt_radius: 343,
    lt_power: 116,
    lt_falloff: 122,
    lt_r: 255,
    lt_g: 223,
    lt_b: 178,
  });
  key(sun, 'x', [
    [0, 218],
    [72, 693],
    [143, 401],
  ]);
  key(sun, 'y', [
    [0, 233],
    [44, 120],
    [97, 234],
    [143, 187],
  ]);
  const rim = lightLayer(sc, 'Directional');
  rim.name = 'Sky · cool edge';
  rim.light2!.color = '#98cfff';
  params(rim, {
    x: 149,
    y: 210,
    lt_r: 152,
    lt_g: 207,
    lt_b: 255,
    lt_power: 58,
    lt_height: 42,
    lt_angle: -136,
  });
  sc.layers.unshift(sun, rim);
  sc.markers = [
    { id: uid(), f: 27, name: 'Billow', color: '#ef7052' },
    { id: uid(), f: 72, name: 'Sunlight', color: '#ffd675' },
    { id: uid(), f: 118, name: 'Swell', color: '#5ce0cd' },
  ];
  sc.notes = {
    27: { action: 'Mainsail · compare Path morph and UV warp.' },
    72: { action: 'Select Sun · sweep and move its X key.' },
    118: { action: 'The cotton print is shared by the tear study.' },
  };
  tideScore(sc);
  return main;
}
function backdrop(sc: Scene) {
  const p = new Pen(sc, 'Map room · backdrop', '#73cfc7');
  p.fade(p.rect('#20506b', -2, -2, 964, 544), '#091429', [480, 233], [898, 358], true);
  for (const r of [213, 225, 266, 327]) p.disc('', 480, 255, r, 0.43, r, 1.1, '#56a6b1');
  for (let i = 0; i < 96; i++) {
    const t = (i * Math.PI) / 48,
      at = (r: number): Point => [480 + Math.cos(t) * r, 255 + Math.sin(t) * r];
    p.line('#ffd282', i % 4 ? 1 : 1.7, [at(225), at(i % 4 ? 230 : 237)], 0.8);
  }
  for (const x of [113, 847]) {
    p.star(x, 255, 12);
    p.line('#c49764', 1, [
      [x - 55, 255],
      [x - 23, 255],
    ]);
    p.line('#c49764', 1, [
      [x + 23, 255],
      [x + 55, 255],
    ]);
  }
}
function stress(sc: Scene, mat: Material) {
  backdrop(sc);
  const p = new Pen(sc, 'Oak rail', '#c39a6c');
  p.rect('#091731', 257, 91, 446, 18);
  p.rect('#c58950', 256, 89, 448, 10);
  p.rect('#ffd485', 256, 89, 448, 2);
  for (const x of [256, 704]) {
    p.disc('#ffdc87', x, 96, 11);
    p.disc('#ab6742', x, 96, 6);
    p.disc('#ffe5ac', x, 96, 3);
  }
  const l = piece(sc, mat, 'Printed fabric', 480, 226, 390, 252);
  materialPath(sc, l, 0, true);
  const group = ownerOf(sc, l.id)!,
    graph = group.nodeGraph;
  group.name = 'Wind · tear test';
  const cloth = graph.nodes.find((n) => n.kind === 'cloth')!,
    gust = createNode('wind', 300, 615);
  Object.assign(cloth.values, {
    pin: 'Top edge',
    tearing: 'Tear',
    gravity: 280,
    strength: 12,
    stiffness: 0.89,
    damping: 1.6,
    columns: 15,
    rows: 10,
  });
  Object.assign(gust.values, { strength: 60, angle: 18, gust: 70 });
  graph.nodes.push(gust);
  connect(graph, { from: gust.id, output: 'force', to: cloth.id, input: 'force' });
  sc.markers = [
    { id: uid(), f: 10, name: 'Strain', color: '#ff9860' },
    { id: uid(), f: 33, name: 'Open seam', color: '#f2c079' },
  ];
}
function relief(sc: Scene, mat: Material) {
  backdrop(sc);
  sc.space = { mode: 'Lit', quality: 1, shadows: false };
  const l = piece(sc, mat, 'Sun & sea · lit card', 480, 255, 342, 342);
  prop(l, 'round').v = 28;
  installSpace(l, sc, { role: 'Card', shading: 'Standard', keepSize: true });
  key(l, 'ry', [
    [0, -39],
    [32, 27],
    [71, -15],
    [95, -39],
  ]);
  key(l, 'rx', [
    [0, -7],
    [44, 18],
    [95, -7],
  ]);
  key(l, 'rot', [
    [0, -6],
    [44, 7],
    [95, -6],
  ]);
  const sun = makeLayer('light', 'Apricot key', '', sc, '#ffa55f');
  installSpace(
    sun,
    sc,
    { role: 'Light', light: 'Directional', targetMode: 'Target' },
    { x: 410, y: 94, z: -380, power3: 3 },
    '#ffead7'
  );
  key(sun, 'x', [
    [0, 160],
    [48, 690],
    [95, 160],
  ]);
  const fill = makeLayer('light', 'Skylight', '', sc, '#56bde0');
  installSpace(fill, sc, { role: 'Light', light: 'Hemisphere' }, { power3: 1.6 }, '#bddeff');
  sc.layers.unshift(sun, fill);
}
/** Create new scenes, never replace a user project. The print and the mix
 * are embedded, so the example still works in the standalone file. */
export function tideglass() {
  const project = workingProject(),
    main = makeScene('Tideglass · Night sail', 960, 540, 24, 144),
    print = makeScene('Tideglass · Block print', 320, 320, 24, 144),
    tear = makeScene('Tideglass · Under strain', 960, 540, 24, 72),
    card = makeScene('Tideglass · Enamel', 960, 540, 24, 96);
  const scenes = [main, print, tear, card];
  for (const sc of scenes) project.scenes[sc.id] = sc;
  const { cloth, silk, metal } = dyes(print);
  (project.materials ??= []).push(cloth, silk, metal);
  printDesign(print);
  const lead = sail(main, cloth, silk);
  stress(tear, cloth);
  relief(card, metal);
  return { scenes, main, lead };
}
