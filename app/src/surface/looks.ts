import { copy } from '@/model/math';
import { createNode, removeNodes, validateGraph } from '@/nodes/graph';
import { attach, byID, chain, spawn } from '@/nodes/network';
import type { NodeGraph, GraphNode, Setting } from '@/nodes/types';
import { ids, type MapID, type Material } from './model';

export type Grade = { name: string; sample: string; params: Record<string, Setting> };
export const grades: Grade[] = [
  { name: 'Porcelain', sample: '#f6eee6', params: { roughness: 22, coat: 82, polish: 11 } },
  { name: 'Brass', sample: '#eab365', params: { roughness: 25, metallic: 95, coat: 18 } },
  {
    name: 'Jade',
    sample: '#37c3a1',
    params: { roughness: 30, metallic: 7, coat: 92, ior: 1.61, transmit: 10, thickness: 0.4 },
  },
  { name: 'Graphite', sample: '#394350', params: { roughness: 59, metallic: 72, coat: 18, polish: 64 } },
  { name: 'Velvet', sample: '#7b314c', params: { roughness: 80, sheen: 100 } },
  {
    name: 'Glass',
    sample: '#bddeef',
    params: { roughness: 7, ior: 1.52, transmit: 92, thickness: 0.45, coat: 40 },
  },
  { name: 'Clay', sample: '#d67b5b', params: { roughness: 92 } },
  { name: 'Neon', sample: '#55beca', params: { roughness: 35, radiance: '#50d4ef', glow: 164 } },
  { name: 'Chrome', sample: '#dde2ee', params: { roughness: 8, metallic: 100, coat: 24, polish: 7 } },
  { name: 'Rose gold', sample: '#ffb399', params: { roughness: 28, metallic: 93, coat: 30, polish: 11 } },
  {
    name: 'Frost',
    sample: '#c9dfe8',
    params: { roughness: 49, transmit: 76, ior: 1.38, thickness: 0.6, coat: 5 },
  },
  { name: 'Midnight', sample: '#142060', params: { roughness: 32, metallic: 54, coat: 100, polish: 9 } },
  {
    name: 'Amber',
    sample: '#ff9f27',
    params: { roughness: 13, ior: 1.54, transmit: 52, coat: 64, thickness: 1.25 },
  },
  { name: 'Canvas', sample: '#eadcc3', params: { roughness: 89, sheen: 62, polish: 58 } },
  { name: 'Ruby vinyl', sample: '#e33157', params: { roughness: 38, coat: 94, polish: 14 } },
  { name: 'Ember', sample: '#fe5816', params: { roughness: 66, radiance: '#ff3e17', glow: 109 } },
];
export function applyGrade(n: GraphNode, grade: Grade) {
  const defaults = createNode('pbrSurface').values;
  Object.assign(n.values, defaults, { color: grade.sample }, grade.params);
}
export const patterns = [
  'Marble',
  'Wood',
  'Cells',
  'Weave',
  'Clouds',
  'Rings',
  'Dots',
  'Checks',
  'Waves',
  'Stripes',
  'Gradient',
  'Radial',
  'Bricks',
  'Tiles',
  'Grain',
  'Noise',
];
export function feeding(g: NodeGraph, id: string, socket: string) {
  const w = g.links.find((w) => w.to === id && w.input === socket);
  return w && g.nodes.find((t) => t.id === w.from);
}
export function disconnectMap(g: NodeGraph, id: string, key: string) {
  g.links = g.links.filter((w) => w.to !== id || w.input !== key);
}
/** Only prune temporary, unpublished helper cards. Replacing a texture never
 * deletes a user's own branch, even if there are currently no other readers. */
export function pruneDraft(g: NodeGraph, stable: Set<string>) {
  const live = new Set(chain(g, [...stable], true));
  const extras = g.nodes.filter((n) => !live.has(n.id));
  if (extras.length)
    removeNodes(
      g,
      extras.map((n) => n.id)
    );
}
export function updateDraft(
  graph: NodeGraph,
  stable: Set<string>,
  id: string,
  fn: (g: NodeGraph, t: GraphNode) => void
) {
  const next = copy(graph);
  fn(next, byID(next, id));
  pruneDraft(next, stable);
  validateGraph(next);
  return next;
}
const wire = (g: NodeGraph, a: GraphNode, b: GraphNode, slot: string, output = slot) =>
  attach(g, { from: a.id, output, to: b.id, input: slot });
export function useSwatch(g: NodeGraph, n: GraphNode, m: Material, only?: MapID) {
  const node = spawn(g, 'libraryMap', { x: n.x - 302, y: n.y });
  node.values.material = m.id;
  node.values.uvmode = 'Use map UV';
  node.label = m.name.slice(0, 55);
  const slots = only ? [only] : ids.filter((key) => m.maps[key].enabled);
  for (const key of slots) wire(g, node, n, key);
  if (!only && slots.includes('base')) n.values.color = '#ffffff';
  return node;
}
/** Create ordinary typed nodes, not a procedural material private to a dialog. */
export function addPattern(g: NodeGraph, n: GraphNode, slot: MapID, source: string, linked = false) {
  const x = n.x - 285,
    y = n.y;
  const map = spawn(
    g,
    slot === 'normal' ? 'normalMap' : slot === 'base' || slot === 'emit' ? 'rampMap' : 'monoMap',
    { x, y }
  );
  const noise = source === 'Noise';
  const pattern = spawn(g, noise ? 'noiseField' : 'tileField', { x: x - 292, y: map.y });
  if (!noise) pattern.values.pattern = source;
  const uv = spawn(g, 'mappingField', { x: pattern.x - 286, y: pattern.y });
  wire(g, uv, pattern, noise ? 'x' : 'u', 'u');
  wire(g, uv, pattern, noise ? 'y' : 'v', 'v');
  wire(g, pattern, map, 'field');
  wire(g, map, n, slot, 'image');
  if (slot === 'base' && linked) {
    const normal = spawn(g, 'normalMap', { x, y: map.y + 441 });
    normal.values.strength = 0.68;
    wire(g, pattern, normal, 'field');
    wire(g, normal, n, 'normal', 'image');
    n.values.color = '#ffffff';
  }
}
export function addImage(g: NodeGraph, n: GraphNode, slot: MapID, id: string) {
  const image = spawn(g, 'imageMap', { x: n.x - 306, y: n.y });
  image.values.asset = id;
  const uv = spawn(g, 'mappingField', { x: image.x - 281, y: image.y });
  wire(g, uv, image, 'u');
  wire(g, uv, image, 'v');
  wire(g, image, n, slot, 'image');
}
