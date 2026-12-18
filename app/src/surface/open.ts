import { expand } from '@/nodes/modules';
import { closePop, say } from '@/app/overlays';
import type { Layer, Scene } from '@/model/types';
import { val } from '@/model/interpolate';
import { MAX_NODES, connect, createNode, ownerOf } from '@/nodes/graph';
import { attachGraph } from '@/reel/routes';
import { scene, L } from '@/state/access';
import { workingProject, readUI, patchUI, selectLayer } from '@/state/editor';
import { mutate } from '@/state/history';
import { setMode } from '@/timeline/viewport';
import { surface, accepts } from './model';
import { materialPath } from './branch';
import { bindMaterial } from './uv';

export const hasFinish = (l?: Layer) =>
  !!l && (accepts(l) || (!!l.space && ['Card', 'Block', 'Model'].includes(l.space.role)));
/** Trace through reroutes and nested interfaces, including muted instances.
 * A user opening the material a second time should not add a parallel output. */
export function existing(sc: Scene, l: Layer, definitions = workingProject().nodeTypes ?? []) {
  const g = ownerOf(sc, l.id)?.nodeGraph;
  if (!g) return;
  const { nodes, links } = expand(g, definitions, true);
  const byID = new Map(nodes.map((t) => [t.id, t]));
  const inputs = new Map(links.map((w) => [w.to + ':' + w.input, w]));
  function source(node: string, key: string) {
    let w = inputs.get(node + ':' + key);
    for (let i = 0; w && i < nodes.length; i++) {
      const t = byID.get(w.from);
      if (!t || (t.kind !== 'relay' && !t.component)) return t;
      w = inputs.get(t.id + ':' + (t.component ? '$' + w.output : 'in'));
    }
  }
  const found = nodes.find((n) => {
    if (n.kind !== (l.space ? 'surfaceOut' : 'materialMaps')) return false;
    let t = n;
    for (let i = 0; i < nodes.length; i++) {
      if (!inputs.has(t.id + ':layer')) return t.values.layer === l.id;
      const before = source(t.id, 'layer');
      if (!before) return false;
      t = before;
    }
    return false;
  });
  return found?.kind === 'surfaceOut' ? (source(found.id, 'surface') ?? found) : found;
}
/** Keep scene objects in their native render pass. One normal graph output
 * drives the finish without cutting the object out of shadows or its rig. */
export function objectPath(sc: Scene, l: Layer, f: number) {
  const prior = ownerOf(sc, l.id);
  const old = existing(sc, l);
  if (old) return old;
  if (prior?.lock || (prior && prior.nodeGraph.nodes.length + 2 > MAX_NODES)) return;
  const owner = attachGraph(sc, l);
  if (!prior) owner.name = l.name + ' · Shading';
  return shadePair(owner.nodeGraph, l, sc, f);
}
export function shadePair(g: import('@/nodes/types').NodeGraph, l: Layer, sc: Scene, f: number) {
  const y = g.nodes.length ? Math.max(...g.nodes.map((t) => t.y)) + 890 : 0;
  const surface = createNode('pbrSurface', 0, y),
    out = createNode('surfaceOut', 320, y + 84);
  const from = (key: string, fallback: number) => (l.props[key] ? val(l, key, f, sc) : fallback);
  Object.assign(surface.values, {
    color: l.space?.role === 'Card' ? '#ffffff' : l.fill || '#ffffff',
    roughness: from('rough', 48),
    metallic: from('metal', 10),
    glow: from('glow', 0),
    radiance: l.fill || '#ffffff',
    shading: l.space?.shading === 'Unlit' ? 'Unlit' : 'Standard',
  });
  out.values.layer = l.id;
  if ((l.space?.role === 'Model' && l.space?.shading !== 'Standard') || l.space?.role === 'Card')
    out.values.route = 'Original';
  g.nodes.push(surface, out);
  connect(g, { from: surface.id, output: 'surface', to: out.id, input: 'surface' });
  return surface;
}
export function openMaterialGraph(layer: Layer) {
  const l = L(layer.id),
    sc = scene(),
    f = readUI().frame;
  if (!l || !hasFinish(l)) return say('Select artwork or a 3D object', 'Info');
  const prior = ownerOf(sc, l.id),
    old = existing(sc, l);
  if (!old) {
    if (l.lock || prior?.lock) return say('Unlock the layer and graph first', 'Lock');
    if (prior && prior.nodeGraph.nodes.length + (l.space ? 2 : 4) > MAX_NODES)
      return say('This graph is full', 'Info');
    if (!l.space && !l.surface && (workingProject().materials?.length ?? 0) >= 256)
      return say('Choose an existing material first', 'Info');
  }
  closePop();
  let message = 'Opened the existing material path';
  if (!old)
    mutate(() => {
      if (l.space) {
        objectPath(sc, l, f);
        message =
          ownerOf(sc, l.id)?.nodeGraph.nodes.at(-1)?.values.route === 'Original'
            ? 'Original preserved · Choose Apply to object on Material Output'
            : 'Live 3D material · Use Lit or Cinematic to see shading';
      } else {
        if (!l.surface) {
          const m = surface('Ink');
          (workingProject().materials ??= []).push(m);
          bindMaterial(l, m.id, sc, f);
        }
        message = materialPath(sc, l, f);
      }
    });
  const group = ownerOf(sc, l.id),
    node = existing(sc, l);
  if (!group) return;
  selectLayer(l.id);
  patchUI({
    uiMode: 'studio',
    timelineOpen: true,
    tool: 'select',
    drawer: null,
    spaceOpen: !!l.space,
    nodeOwner: group.id,
    graphLens: { owner: group.id, mode: 'Material' },
    nodeReveal: node ? { owner: group.id, node: node.id } : undefined,
  });
  setMode('nodes');
  say(message, 'SwatchBook');
}
