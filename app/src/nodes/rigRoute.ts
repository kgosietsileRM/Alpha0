import { activePaintPort } from './appearance';
import { specFor } from './catalog';
import type { GraphNode, GraphResult, NodeGraph, Wire } from './types';
import type { Layer } from '@/model/types';

export const graphName = (n: GraphNode) => n.label || specFor(n).title;
export function rigMember(n: GraphNode, result: GraphResult) {
  const layer = result.inputs.get(n.id)?.layer;
  return typeof layer === 'object' && layer.type === 'layer' ? layer.id : n.values.layer;
}
export function rigDestinations(g: NodeGraph, result: GraphResult, members: Layer[], source?: string) {
  const used = new Set(g.nodes.filter((n) => n.kind === 'rigOut2').map((n) => rigMember(n, result)));
  return members.filter(
    (l) =>
      !used.has(l.id) &&
      !l.lock &&
      !['audio', 'camera', 'adjust', 'model', 'null'].includes(l.type) &&
      (source ? l.id === source : !l.skeleton?.bones.length)
  );
}
interface Path {
  end: GraphNode;
  blocked?: GraphNode;
}
const sink = (n: GraphNode) =>
  (specFor(n).category === 'Output' && n.kind !== 'viewer') ||
  ['rigOut2', 'set3D', 'writeBone'].includes(n.kind) ||
  (['render3D', 'fluidOut', 'volumeOut'].includes(n.kind) && n.values.route !== 'Image only');
/** Follow the inspected socket only. A wired joint number or layer reference
 * on a sibling output does not, by itself, apply the rig. Prefer a working
 * branch when several routes reconverge. A muted output remains discoverable. */
export function routeFor(g: NodeGraph, result: GraphResult, source: GraphNode, port?: string) {
  const byId = new Map(g.nodes.map((n) => [n.id, n])),
    edges = new Map<string, Wire[]>();
  for (const w of g.links) {
    const list = edges.get(w.from) ?? [];
    list.push(w);
    edges.set(w.from, list);
  }
  const fail = (n: GraphNode) => (n.muted || result.issues.has(n.id) ? n : undefined);
  const paths: Path[] = [{ end: source, blocked: fail(source) }];
  let broken: Path | undefined;
  const seen = new Set<string>();
  for (const path of paths) {
    const { end, blocked } = path;
    const key = end.id + ':' + !!blocked;
    if (seen.has(key)) continue;
    seen.add(key);
    if (sink(end)) {
      if (!blocked) return path;
      broken ??= path;
      continue;
    }
    for (const w of edges.get(end.id) ?? []) {
      if (end === source && port && w.output !== port) continue;
      const target = byId.get(w.to);
      if (!target || !activePaintPort(target, w.input)) continue;
      const miss = result.values.get(end.id)?.[w.output] === undefined;
      paths.push({ end: target, blocked: blocked ?? (miss ? end : fail(target)) });
    }
  }
  return broken;
}
/** Find the first broken producer rather than a string of downstream
 * “no value” warnings. Never rewire anything from a diagnostic. */
export function problemSource(g: NodeGraph, result: GraphResult, n: GraphNode) {
  const nodes = new Map(g.nodes.map((t) => [t.id, t])),
    seen = new Set<string>();
  function walk(t: GraphNode): GraphNode | undefined {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    if (!t.muted)
      for (const link of g.links) {
        if (link.to !== t.id || result.values.get(link.from)?.[link.output] !== undefined) continue;
        const parent = nodes.get(link.from);
        if (parent) return walk(parent) ?? parent;
      }
    return t === n ? undefined : t;
  }
  return walk(n);
}
