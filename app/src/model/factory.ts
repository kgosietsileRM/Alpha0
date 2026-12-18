import { palette, types } from './constants';
import { uid } from './math';
import { insertKey, prop, putCel } from './tracks';
import type { Layer, LayerType, Project, Scene } from './types';
export function makeScene(name = 'Scene 01', w = 1920, he = 816, fps = 24, n = 144): Scene {
  return { id: uid(), name, w, h: he, fps, n, start: 0, work: [0, n], layers: [], markers: [], notes: {} };
}
export function makeLayer(type: LayerType, name: string, src: string, sc: Scene, color?: string): Layer {
  let row = types[type],
    id = uid();
  const l: Layer = {
    id,
    type,
    name: name || row[0] + ' 01',
    src,
    color: color || palette[row[2]],
    in: 0,
    out: sc.n,
    offset: 0,
    rate: 1,
    props: {},
    fx: [],
    masks: [],
    blend: 'Normal',
    pins: [],
  };
  if (['drawing', 'vector'].includes(type)) {
    l.drawings = { 1: { strokes: [] } };
    l.cels = [{ f: 0, d: 1 }];
  }
  if (['text', 'shape', 'solid', 'guide'].includes(type)) l.fill = type === 'text' ? '#fff4de' : '#ff784a';
  if (type === 'text') l.text = 'Kinetic';
  if (type === 'shape') l.shape = 'Rectangle';
  if (type === 'guide') l.guide = true;
  if (type !== 'audio') {
    prop(l, 'x').v = sc.w / 2;
    prop(l, 'y').v = sc.h / 2;
  }
  return l;
}
export function newProject(demo = false): Project {
  let sc = makeScene();
  sc.id = 'main';
  let project: Project = {
    kinetic: 1,
    uid: uid(),
    name: demo ? 'Sunset Run' : 'Untitled',
    root: 'main',
    scenes: { main: sc },
    media: [],
    presets: {},
    poses: {},
    favorites: [],
  };
  if (!demo) return project;
  project.media = [
    { id: 'rider', name: 'Rider', type: 'image', w: 1376, h: 768, builtin: true },
    { id: 'scarf', name: 'Scarf cycle', type: 'drawing', count: 8, builtin: true },
    { id: 'lines', name: 'Speed lines', type: 'vector', count: 6, builtin: true },
    { id: 'road', name: 'Highway', type: 'image', w: 1632, h: 141, builtin: true },
    { id: 'city', name: 'Sunset city', type: 'image', w: 1632, h: 456, builtin: true },
    { id: 'pulse', name: 'Night drive.wav', type: 'audio', duration: 6, builtin: true },
  ];
  function add(type: LayerType, id: string, name: string, src: string, col: string) {
    let l = makeLayer(type, name, src, sc, col);
    l.id = id;
    sc.layers.push(l);
    return l;
  }
  function keys(l: Layer, k: string, a: [number, number, string?][]) {
    a.forEach(([f, v, kind]) => insertKey(l, k, f, v, kind || 'Ease In Out'));
  }
  let camera = add('camera', 'cam', 'Camera 01', '', palette[8]);
  keys(camera, 'zoom', [
    [0, 100],
    [30, 105],
    [64, 100],
    [96, 108],
    [126, 102],
    [143, 100],
  ]);
  let rider = add('image', 'r', 'Rider', 'rider', palette[0]);
  rider.open = true;
  rider.show = ['x', 'rot'];
  let xs = [0, 22, 48, 72, 98, 121, 143];
  keys(
    rider,
    'x',
    xs.map((f, i) => [f, [652, 784, 930, 865, 1075, 916, 652][i]])
  );
  keys(
    rider,
    'y',
    xs.map((f, i) => [f, [454, 452, 454, 451, 451, 453, 454][i]])
  );
  keys(rider, 'rot', [
    [0, 0],
    [34, -1.2],
    [48, 0],
    [85, 0.6],
    [106, -0.9],
    [143, 0],
  ]);
  let scarf = add('drawing', 's', 'Scarf', 'scarf', palette[1]);
  scarf.parent = 'r';
  prop(scarf, 'x').v = -293;
  prop(scarf, 'y').v = -192;
  scarf.cels = [];
  for (let i = 0; i < 24; i++) putCel(scarf, i * 6, (i % 8) + 1);
  for (let d = 1; d <= 8; d++) scarf.drawings![d] = { variant: d, strokes: [] };
  let fx = add('vector', 'v', 'Speed lines', 'lines', palette[5]);
  fx.in = 13;
  fx.out = 130;
  fx.cels = [];
  for (let d = 1; d <= 6; d++) fx.drawings![d] = { variant: d, strokes: [] };
  for (let [a, b] of [
    [13, 56],
    [63, 98],
    [105, 130],
  ]) {
    let i = 0;
    for (let j = a; j < b; j += 9) putCel(fx, j, (i++ % 6) + 1);
    if (b !== fx.out) putCel(fx, b, 0);
  }
  let road = add('image', 'h', 'Highway', 'road', palette[6]);
  keys(road, 'x', [
    [0, 960, 'Linear'],
    [68, 890],
    [143, 960],
  ]);
  let sky = add('image', 'c', 'Sunset city', 'city', '#838ff2');
  sky.lock = true;
  keys(sky, 'x', [
    [0, 960, 'Linear'],
    [143, 775, 'Linear'],
  ]);
  add('audio', 'a', 'Night drive', 'pulse', '#55d5a0');
  sc.markers = [
    { id: 'm1', f: 9, name: 'Launch', color: '#f3b452' },
    { id: 'm2', f: 62, name: 'Cruise', color: '#ab94fa' },
    { id: 'm3', f: 108, name: 'Boost', color: '#5fd3b2' },
  ];
  sc.notes = { 9: { action: 'Launch' }, 62: { action: 'Cruise' }, 108: { action: 'Boost' } };
  return project;
}
