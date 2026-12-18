import type { MediaItem } from '@/model/types';
import type { GraphNode, NodeGraph } from './types';
import type { MapID } from '@/surface/model';
import type { XY } from './layout';
import { specFor } from './catalog';
import { attach, spawn } from './network';
export function directXNormal(name: string) {
  return /(?:normal|nrm|nor)[ ._-]*(?:dx|directx)(?:[ ._-]|$)/i.test(name);
}
export function textureSlot(name: string): MapID | 'gloss' | 'orm' | undefined {
  const s = name
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/[ _\-.]+/g, ' ');
  if (/\b(?:orm|arm)\b|occlusion ?roughness ?metal/.test(s)) return 'orm';
  if (/normal|nrm|nor\b/.test(s) || directXNormal(name)) return 'normal';
  if (/rough|rgh/.test(s)) return 'rough';
  if (/gloss|smoothness/.test(s)) return 'gloss';
  if (/metal|mtl/.test(s)) return 'metal';
  if (/ambient.?occlusion|\bao\b|occl/.test(s)) return 'ao';
  if (/displace|height|bump|disp\b/.test(s)) return 'height';
  if (/emiss|emit|glow/.test(s)) return 'emit';
  if (/alpha|opacity|transparent|transparen/.test(s)) return 'alpha';
  if (/base.?col|\bcol\b|albedo|diffuse|diff\b|color|colour/.test(s)) return 'base';
}
const receivers = ['materialMaps', 'pbrSurface', 'material3D'];
export function textureSetup(g: NodeGraph, at: XY, active?: GraphNode, assets?: MediaItem[]) {
  const texture =
    active && ['imageMap', 'tileField', 'noiseField', 'separateMap'].includes(active.kind)
      ? active
      : undefined;
  const target = active && receivers.includes(active.kind) ? active : undefined;
  const input = target?.kind === 'material3D' ? 'image' : 'base';
  const free = (id: string, key: string) => !g.links.some((w) => w.to === id && w.input === key);
  const nodes: GraphNode[] = [];
  const add = (k: GraphNode['kind'], x: number, y: number) => {
    const n = spawn(g, k, { x, y });
    nodes.push(n);
    return n;
  };
  const wire = (a: GraphNode, output: string, b: GraphNode, input: string) => {
    if (free(b.id, input)) attach(g, { from: a.id, output, to: b.id, input });
  };
  const pair = (a: GraphNode, b: GraphNode) => {
    wire(a, 'u', b, b.kind === 'noiseField' ? 'x' : 'u');
    wire(a, 'v', b, b.kind === 'noiseField' ? 'y' : 'v');
  };
  const direct = !assets ? texture : undefined;
  const destination = direct ?? target ?? add('pbrSurface', at.x + 420, at.y - 190);
  const { x, y } = destination;
  const supportsNormal = specFor(destination).inputs.some((p) => p.id === 'normal');
  const baseFree = free(destination.id, input),
    normalFree = supportsNormal && free(destination.id, 'normal');
  if (!assets) {
    const channels = direct ? (direct.kind === 'noiseField' ? ['x', 'y'] : ['u', 'v']) : [];
    if (direct ? !channels.some((k) => free(direct.id, k)) : !baseFree && !normalFree)
      throw Error('Mapping is already connected. Existing cables were kept.');
  }
  const start = x - (direct ? 0 : assets ? 350 : 565),
    uv = add('uvField', start - 575, y + 22),
    mapping = add('mappingField', start - 290, y + 22);
  pair(uv, mapping);
  if (direct) {
    pair(mapping, direct);
    return nodes;
  }
  if (!assets) {
    const pattern = add('tileField', x - 560, y);
    pattern.values.pattern = 'Marble';
    pair(mapping, pattern);
    if (baseFree) {
      const ramp = add('rampMap', x - 280, y);
      wire(pattern, 'field', ramp, 'field');
      wire(ramp, 'image', destination, input);
    }
    if (normalFree) {
      const normal = add('normalMap', x - 280, y + (baseFree ? 462 : 0));
      wire(pattern, 'field', normal, 'field');
      wire(normal, 'image', destination, 'normal');
    }
    return nodes;
  }
  // Ignore unlabelled reference renders if a named base map is available.
  const namedBase = assets.some((item) => textureSlot(item.name) === 'base');
  const used = new Set<string>();
  let row = 0;
  for (const item of assets) {
    const label = textureSlot(item.name);
    if (!label && namedBase) continue;
    const tag = label ?? 'base',
      slot = tag === 'gloss' ? 'rough' : tag;
    if (used.has(slot) || (destination.kind === 'material3D' && slot !== 'base')) continue;
    const key = slot === 'base' ? input : slot;
    if (slot !== 'orm' && !free(destination.id, key)) continue;
    used.add(slot);
    const channels = slot === 'orm' ? ['ao', 'rough', 'metal'] : [key];
    for (const s of channels) {
      if (!free(destination.id, s)) continue;
      const n = add('imageMap', start, y + row++ * 537);
      n.values.asset = item.id;
      n.label = item.name.slice(0, 55);
      if (tag === 'gloss') n.values.channel = 'Invert';
      else if (tag === 'normal' && directXNormal(item.name)) n.values.channel = 'Normal flip Y';
      else if (slot === 'orm') n.values.channel = s === 'ao' ? 'Red' : s === 'rough' ? 'Green' : 'Blue';
      pair(mapping, n);
      wire(n, 'image', destination, s);
    }
  }
  if (!row) throw Error('No vacant matching map sockets. Existing connections were kept.');
  return nodes;
}
