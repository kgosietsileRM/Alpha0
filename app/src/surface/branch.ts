import { MAX_NODES, connect, createNode, ownerOf } from '@/nodes/graph';
import { attachGraph } from '@/reel/routes';
import type { Layer, Scene } from '@/model/types';
import type { GraphNode } from '@/nodes/types';
import { val } from '@/model/interpolate';

/** Add a normal, editable signal path. Never take ownership of an existing
 * compositor output in a user's graph, or build a second path by accident. */
export function materialPath(sc: Scene, l: Layer, f: number, cloth = false) {
  const prior = ownerOf(sc, l.id)?.nodeGraph;
  if (
    prior?.nodes.some(
      (n) =>
        n.kind === 'materialMaps' &&
        prior.links.some(
          (w) =>
            w.to === n.id &&
            w.input === 'layer' &&
            prior.nodes.some((ref) => ref.id === w.from && ref.values.layer === l.id)
        )
    )
  )
    return 'Opened the existing material path';
  if (prior && prior.nodes.length + 4 > MAX_NODES) return 'This graph is full';
  const group = attachGraph(sc, l),
    g = group.nodeGraph;
  if (!prior) group.name = l.name + ' · Surface';
  const y = g.nodes.length ? Math.max(...g.nodes.map((n) => n.y)) + 820 : 0;
  const ref = createNode('ref', 0, y),
    maps = createNode('materialMaps', 300, y),
    effect = createNode(cloth ? 'cloth' : 'materialUV', 610, y),
    out = createNode('imageOut', 920, y);
  ref.values.layer = l.id;
  const read = (k: string) => val(l, k, f, sc);
  maps.values.amount = read('mt_mix');
  out.values.route = 'Replace sources';
  if (cloth)
    Object.assign(effect.values, {
      columns: 14,
      rows: 10,
      gravity: 275,
      stiffness: 0.85,
      damping: 1.6,
      pin: 'Top corners',
    });
  else
    Object.assign(effect.values, {
      scale: read('mt_scale'),
      angle: read('mt_turn'),
      u: read('mt_u'),
      v: read('mt_v'),
    });
  const live = !g.nodes.some((n) => n.kind === 'imageOut');
  g.nodes.push(ref, maps, effect, out);
  const link = (a: GraphNode, b: GraphNode, k = 'image') =>
    connect(g, { from: a.id, output: k, to: b.id, input: k });
  link(ref, maps, 'layer');
  link(maps, effect);
  if (live) link(effect, out);
  return live
    ? 'Live material path · Image Output replaces the source'
    : 'Added branch · Wire Image Output when ready';
}
