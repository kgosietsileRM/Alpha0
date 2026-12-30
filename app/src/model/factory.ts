import { palette, types } from './constants';
import { uid } from './math';
import { prop } from './tracks';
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
  if (type === 'text') l.text = 'Alpha0';
  if (type === 'shape') l.shape = 'Rectangle';
  if (type === 'guide') l.guide = true;
  if (type !== 'audio') {
    prop(l, 'x').v = sc.w / 2;
    prop(l, 'y').v = sc.h / 2;
  }
  return l;
}
export function newProject(): Project {
  const sc = makeScene();
  sc.id = 'main';
  return {
    kinetic: 1,
    uid: uid(),
    name: 'Untitled',
    root: 'main',
    scenes: { main: sc },
    media: [],
    presets: {},
    poses: {},
    favorites: [],
  };
}
