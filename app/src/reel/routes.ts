import { ownerOf, moveLayers, blankGraph, createNode, connect, MAX_NODES, removeNodes } from '@/nodes/graph';
import type { GraphNode, NodeGraph } from '@/nodes/types';
import type { Layer, Scene } from '@/model/types';
import { makeLayer } from '@/model/factory';
import { uid } from '@/model/math';
import { processors, fxKey } from './specs';
import type { Domain } from './types';
import { routed } from './guard';

export interface PathTag {
  clip: string;
  path: string;
  domain: Domain;
  linked: boolean;
  pos: number;
}
export function inserts(l: Layer, domain: Domain) {
  return l.reel?.rack?.filter((u) => processors[u.kind].type === domain) ?? [];
}
export function branches(sc: Scene, l: Layer, domain: Domain) {
  const owner = ownerOf(sc, l.id);
  if (!owner) return [];
  const g = owner.nodeGraph;
  return g.nodes
    .filter((n) => n.kind === 'clipInput' && n.av?.clip === l.id && n.av.domain === domain)
    .map((n) => {
      const path = n.av!.path;
      const items = g.nodes.filter((node) => node.av?.path === path).sort((a, b) => a.av!.pos - b.av!.pos);
      const out = items.find((n) => n.av?.pos === -1),
        tail = items.at(-1)!;
      const live = routed(sc, owner.id, n.id);
      return { id: path, owner, linked: !!n.av?.linked, items, live, out, tail, head: n };
    });
}
export function attachGraph(sc: Scene, l: Layer) {
  const current = ownerOf(sc, l.id);
  if (current) return current;
  const group = makeLayer('group', l.name + ' · FX', '', sc, '#5ac7ae');
  group.folder = l.folder;
  group.open = true;
  group.icon = 'Workflow';
  group.nodeGraph = blankGraph();
  sc.layers.splice(sc.layers.indexOf(l), 0, group);
  moveLayers(sc, [l.id], group);
  return group as Layer & { nodeGraph: NodeGraph };
}
/** Preserve all non-stream sockets, IDs and positions on a linked rack update.
 * Only the generated signal spine is managed; third-party branches are not. */
export function buildPath(sc: Scene, l: Layer, domain: Domain, linked: boolean, withInput = false) {
  const units = inserts(l, domain),
    prior = linked ? branches(sc, l, domain).find((t) => t.linked) : undefined;
  if (!units.length && !prior && !withInput) return;
  const owner = attachGraph(sc, l),
    g = owner.nodeGraph;
  if (owner.lock || g.nodes.length + 2 + units.length - (prior?.items.length ?? 0) > MAX_NODES) return;
  const path = prior?.id ?? uid(),
    top = prior?.head.y ?? (g.nodes.length ? Math.max(...g.nodes.map((n) => n.y)) + 470 : 0);
  function build<T extends GraphNode>(node: T, pos: number) {
    node.av = { path, clip: l.id, domain, linked, pos };
    if (!g.nodes.includes(node)) g.nodes.push(node);
    return node;
  }
  const head = build(prior?.head ?? createNode('clipInput', 0, top), 0);
  head.values.layer = l.id;
  head.label = (linked ? 'Linked · ' : 'Copy · ') + l.name;
  const end = build(
    prior?.out ?? createNode(domain === 'audio' ? 'audioOut' : 'imageOut', 300 * (units.length + 1), top),
    -1
  );
  // Follow the generated spacing only for untouched cards. Appending an
  // insert to a linked chain must not hide it under the old Output card.
  const oldSize = (prior?.items.length ?? 2) - 2;
  const at = (i: number) => head.x + i * 300;
  if (!prior?.out || (end.y === top && end.x === at(oldSize + 1))) end.x = at(units.length + 1);
  const stream = [head];
  for (const [index, u] of units.entries()) {
    const previous = prior?.items.find((n) => n.clipFx?.unit === u.id && n.kind === u.kind);
    if (previous && previous.y === top && previous.x === at(previous.av!.pos)) previous.x = at(index + 1);
    const node = build(previous ?? createNode(u.kind, at(index + 1), top), index + 1);
    if (linked) node.clipFx = { layer: l.id, unit: u.id };
    for (const k of Object.keys(processors[u.kind].params)) {
      if (!g.links.some((w) => w.to === node.id && w.input === k)) node.values[k] = l.props[fxKey(u, k)].v;
    }
    stream.push(node);
  }
  const prev = prior?.items ?? [];
  const oldEnd = g.links.some((w) => w.to === end.id && w.from === prior?.tail.id && w.input === domain);
  const retire = prev.filter((n) => n !== end && !stream.includes(n));
  if (retire.length)
    removeNodes(
      g,
      retire.map((t) => t.id)
    );
  g.links = g.links.filter(
    (w) =>
      !(
        w.input === domain &&
        prev.some((n) => n.id === w.from) &&
        prev.some((n) => n.id === w.to) &&
        w.to !== end.id
      )
  );
  for (let i = 1; i < stream.length; i++) {
    const to = stream[i].id;
    if (!g.links.some((w) => w.input === domain && w.to === to))
      connect(g, { from: stream[i - 1].id, output: domain, to, input: domain });
  }
  if (oldEnd) connect(g, { from: stream.at(-1)!.id, output: domain, to: end.id, input: domain });
  return path;
}
export function routeOutput(sc: Scene, l: Layer, domain: Domain, id: string, enabled: boolean) {
  const list = branches(sc, l, domain),
    item = list.find((b) => b.id === id);
  if (!item?.out || item.owner.lock) return;
  const g = item.owner.nodeGraph;
  // Disconnect only cables created for this clip's output. Do not rewrite a
  // user-built mixer, control wire or an unrelated output elsewhere in the graph.
  for (const b of list) {
    if (!enabled && b !== item) continue;
    g.links = g.links.filter((w) => !(w.to === b.out?.id && w.from === b.tail.id && w.input === domain));
  }
  if (enabled && !g.links.some((w) => w.to === item.out?.id && w.input === domain))
    return connect(g, { from: item.tail.id, output: domain, to: item.out.id, input: domain });
}
export function drivenPort(sc: Scene, l: Layer, unit: string, key: string) {
  const owner = ownerOf(sc, l.id),
    g = owner?.nodeGraph;
  if (!owner || !g) return false;
  const n = g.nodes.find((t) => t.clipFx?.layer === l.id && t.clipFx.unit === unit);
  return !!n && g.links.some((w) => w.to === n.id && w.input === key) && routed(sc, owner.id, n.id);
}
