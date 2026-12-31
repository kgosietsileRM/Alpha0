import { copy, uid } from '@/model/math';
import type { Project } from '@/model/types';
import { isBoundary, specFor } from './catalog';
import { placeNode, WIDTH } from './layout';
import { type GraphLayer, createNode, loadGraph, MAX_NODES, safeKey, validateGraph, zoneLeftKind, zoneMembers, zonePartner } from './graph';
import type {
  GraphResult,
  GraphNode,
  NodeFace,
  NodeGraph,
  NodeType,
  Wire,
  Setting,
  Port,
  Signal,
} from './types';

import {
  ends,
  bindSlots,
  isTitle,
  terminal,
  addTerminals,
  portLimit,
  inferredPort,
  slotWire,
  upgradeSlots,
  type End,
} from './groupSlots';

export const typeLimit = 96,
  expandedLimit = 1536;
const depthLimit = 8;
const error = (message = 'Invalid custom node'): never => {
  throw Error(message);
};
export const nodeName = (n: GraphNode) => n.label || specFor(n).title;
/** Custom definitions shown in the Add Node library (hidden ones stay project data). */
export const visibleTypes = (types: NodeType[]) => types.filter((t) => !t.hidden);
export function face(d: NodeType): NodeFace {
  return {
    id: d.id,
    title: d.name,
    inputs: d.inputs.map((p) => ({ ...p })),
    outputs: d.outputs.map((p) => ({ ...p })),
    ...(d.color ? { color: d.color } : {}),
    ...(d.subcategory ? { subcategory: d.subcategory } : {}),
    ...(d.width ? { width: d.width } : {}),
  };
}
export function instance(d: NodeType, x = 0, y = 0): GraphNode {
  const n: GraphNode = { ...createNode('component', x, y), component: face(d) };
  if (d.width) n.w = Math.round(d.width);
  return n;
}
export function uses(project: Project) {
  return [
    ...Object.values(project.scenes).flatMap((s) =>
      s.layers.flatMap((l) => (l.nodeGraph ? [l.nodeGraph] : []))
    ),
    ...(project.nodeTypes ?? []).map((d) => d.body),
  ];
}
/** Bind dependencies bottom up. Definitions are project data, never registered as executable code.
 * The socket snapshot in a file is not authoritative. Check depth and total expanded size
 * including repeated branches, not just the number of distinct types. */
export function bindTypes(types: NodeType[], roots: NodeGraph[], load = false) {
  if (!Array.isArray(types) || types.length > typeLimit) error(`Use up to ${typeLimit} project node types`);
  const all = new Map<string, NodeType>();
  for (const t of types) {
    if (
      !t ||
      !safeKey(t.id) ||
      all.has(t.id) ||
      !isTitle(t.name) ||
      !isTitle(t.category, 32) ||
      typeof t.description !== 'string' ||
      t.description.length > 420 ||
      !t.body
    )
      error();
    if (t.hidden !== undefined && typeof t.hidden !== 'boolean') error();
    if (t.exported !== undefined && typeof t.exported !== 'boolean') error();
    if (t.color !== undefined && (typeof t.color !== 'string' || !/^#[\da-f]{6}$/i.test(t.color))) error();
    if (t.subcategory !== undefined && (typeof t.subcategory !== 'string' || !isTitle(t.subcategory, 32)))
      error();
    if (t.width !== undefined && (!Number.isFinite(t.width) || t.width < 120 || t.width > 800)) error();
    if (
      t.metadata !== undefined &&
      (!t.metadata ||
        typeof t.metadata !== 'object' ||
        Array.isArray(t.metadata) ||
        Object.entries(t.metadata).some(
          ([key, value]) =>
            !['author', 'version', 'license', 'website', 'tags', 'dependencies', 'compatibility'].includes(
              key
            ) ||
            typeof value !== 'string' ||
            value.length > 500
        ))
    )
      error();
    all.set(t.id, t);
  }
  const visiting = new Set<string>(),
    done = new Map<string, { width: number; depth: number; face: NodeFace }>();
  function visit(g: NodeGraph, owner?: NodeType) {
    if (
      !g ||
      !Array.isArray(g.nodes) ||
      g.nodes.length > MAX_NODES + (owner ? 2 : 0) ||
      !Array.isArray(g.links)
    )
      return error('Invalid node graph');
    if (!owner && g.nodes.some(isBoundary))
      return error('Group Input and Group Output belong inside a custom node');
    let width = g.nodes.filter((n) => !isBoundary(n)).length,
      depth = 0;
    for (const n of g.nodes) {
      if (n?.kind !== 'component') continue;
      const key = n.component?.id;
      const t = key && all.get(key);
      if (!t) return error('Missing custom node definition');
      const def = resolve(t);
      width += def.width;
      depth = Math.max(depth, def.depth + 1);
      if (width > expandedLimit || depth > depthLimit)
        error(`Limit the expanded graph to ${expandedLimit} nodes and ${depthLimit} levels`);
      n.component = def.face;
      if (!load)
        for (const k of Object.keys(n.values))
          if (!def.face.inputs.some((p) => p.id === k)) delete n.values[k];
    }
    if (owner) {
      if (load && owner.version === undefined) {
        loadGraph(g);
        upgradeSlots(owner);
      }
      bindSlots(owner);
    }
    if (load) loadGraph(g);
    else if (owner || g.nodes.some((n) => n.component)) {
      const faces = new Map(g.nodes.flatMap((n) => (n.component ? [[n.id, n.component] as const] : [])));
      if (faces.size)
        g.links = g.links.filter(
          (w) =>
            (!faces.has(w.from) || faces.get(w.from)!.outputs.some((p) => p.id === w.output)) &&
            (!faces.has(w.to) || faces.get(w.to)!.inputs.some((p) => p.id === w.input))
        );
      validateGraph(g);
    }
    return { width, depth };
  }
  function resolve(t: NodeType): { width: number; depth: number; face: NodeFace } {
    const saved = done.get(t.id);
    if (saved) return saved;
    if (visiting.has(t.id) || visiting.size >= depthLimit)
      return error('That would create recursive or overly deep custom nodes');
    visiting.add(t.id);
    const summary = { ...visit(t.body, t), face: face(t) };
    visiting.delete(t.id);
    done.set(t.id, summary);
    return summary;
  }
  for (const t of types) resolve(t);
  for (const g of roots) visit(g);
}
export function syncTypes(project: Project, load = false) {
  try {
    const roots = Object.values(project.scenes).flatMap((s) =>
      s.layers.flatMap((l) => (l.nodeGraph ? [l.nodeGraph] : []))
    );
    if (
      load ||
      project.nodeTypes !== undefined ||
      roots.some((g) => g.nodes.some((n) => n.component || isBoundary(n)))
    )
      bindTypes(project.nodeTypes ?? [], roots, load);
    if (!load)
      for (const g of roots)
        if ((g.frames || g.notes || g.guides) && !g.nodes.some((n) => n.component)) validateGraph(g);
  } catch (e) {
    return e instanceof Error ? e.message : 'Invalid custom nodes';
  }
}
/** Only crossing cables become public slots. Fan-out from a single output
 * keeps one public socket. Internal links and all unconnected pins stay private. */
export function suggestType(g: NodeGraph, ids: string[], name = 'Custom node'): NodeType {
  const selected = new Set(g.nodes.filter((n) => !isBoundary(n) && ids.includes(n.id)).map((n) => n.id));
  if (!selected.size) return error('Select nodes inside the graph first');
  const crossing = { inputs: new Set<string>(), outputs: new Set<string>() };
  for (const w of g.links) {
    if (selected.has(w.from) === selected.has(w.to)) continue;
    if (selected.has(w.to)) crossing.inputs.add(w.to + ':' + w.input);
    else crossing.outputs.add(w.from + ':' + w.output);
  }
  if (ends.some((k) => crossing[k].size > portLimit))
    return error(`Group at most ${portLimit} connected sockets on each side`);
  const body: NodeGraph = copy({
    version: 1,
    nodes: g.nodes.filter((n) => selected.has(n.id)),
    links: g.links.filter((w) => selected.has(w.to) && selected.has(w.from)),
  });
  const frames = g.frames?.filter((f) => f.members.every((id) => selected.has(id)));
  if (frames?.length) body.frames = copy(frames);
  const notes = g.notes?.filter((a) => a.anchor && selected.has(a.anchor));
  if (notes?.length) body.notes = copy(notes);
  const type: NodeType = {
    version: 2,
    id: uid(),
    name,
    description: '',
    category: 'Custom',
    body,
    inputs: [],
    outputs: [],
  };
  const cables: { side: End; id: string; node: string; port: string }[] = [];
  for (const n of body.nodes)
    for (const k of ends)
      for (const p of specFor(n)[k]) {
        if (!crossing[k].has(n.id + ':' + p.id)) continue;
        const slot = inferredPort(n, p, k, type[k]);
        type[k].push(slot);
        cables.push({ side: k, id: slot.id, node: n.id, port: p.id });
      }
  addTerminals(type);
  for (const w of cables) body.links.push(slotWire(type, w.side, w.id, w.node, w.port));
  return type;
}
/** A selection can straddle an unselected part of a chain. Reject that case
 * instead of silently forming an external cycle or dropping a cable. */
export function encapsulate(g: NodeGraph, d: NodeType): GraphNode {
  const picked = new Set(d.body.nodes.filter((n) => !isBoundary(n)).map((n) => n.id));
  const items = g.nodes.filter((n) => picked.has(n.id));
  if (!picked.size || picked.size !== items.length) return error('Select nodes on this graph first');
  const avg = (k: 'x' | 'y') => items.reduce((sum, n) => sum + n[k], 0) / items.length;
  const shell = instance(d, avg('x'), avg('y'));
  const start = terminal(d.body, 'inputs'),
    end = terminal(d.body, 'outputs');
  const inlet = (w: Wire) =>
    d.body.links.find((t) => t.from === start.id && t.to === w.to && t.input === w.input)?.output ??
    error('Keep all connected sockets');
  const outlet = (w: Wire) =>
    d.body.links.find((t) => t.to === end.id && t.from === w.from && t.output === w.output)?.input ??
    error('Keep all connected sockets');
  const links: Wire[] = [];
  for (const w of g.links) {
    if (picked.has(w.to) && picked.has(w.from)) continue;
    links.push(
      picked.has(w.to)
        ? { ...w, input: inlet(w), to: shell.id }
        : picked.has(w.from)
          ? { ...w, output: outlet(w), from: shell.id }
          : w
    );
  }
  const nodes = g.nodes.flatMap((n) => (!picked.has(n.id) ? [n] : items[0].id === n.id ? [shell] : []));
  const frames = g.frames?.flatMap((f) => {
    const members = f.members.filter((k) => !picked.has(k));
    return !members.length
      ? []
      : [{ ...f, members: items.every((n) => f.members.includes(n.id)) ? [...members, shell.id] : members }];
  });
  const notes = g.notes?.filter((n) => !n.anchor || !picked.has(n.anchor));
  const next = { ...g, nodes, links, frames, notes };
  try {
    validateGraph(next);
  } catch {
    return error('Include the intervening nodes to avoid a cycle.');
  }
  Object.assign(g, next);
  return shell;
}
type Outlet = Pick<Wire, 'from' | 'output'>;
type Supply = Outlet | { port: Port; value?: Setting };
type Assignment = { node: GraphNode; input: string; port: Port; value: Setting };
/** The two interface nodes are routing, not processors. Expand each slot
 * separately so an audio-only render doesn't acquire unrelated inputs, and
 * a disconnected optional port keeps its native fallback (frame, time, etc.).
 * Unpack and the compiler use the exact same wiring rules. */
function route(g: NodeGraph, n: GraphNode, d: NodeType, ids: Map<string, string>) {
  const start = terminal(d.body, 'inputs'),
    end = terminal(d.body, 'outputs');
  const nodes = d.body.nodes
    .filter((t) => ids.has(t.id))
    .map((t) => ({ ...t, id: ids.get(t.id)!, values: { ...t.values } }));
  const byId = new Map(nodes.map((t) => [t.id, t]));
  const incoming = new Map(g.links.filter((w) => w.to === n.id).map((w) => [w.input, w]));
  const outputs = new Map<string, Supply>();
  const assigned: Assignment[] = [];
  const links: Wire[] = [];
  for (const w of d.body.links) {
    let src: Supply;
    if (w.from === start.id) {
      const wire = incoming.get(w.output),
        port = d.inputs.find((p) => p.id === w.output)!;
      src = wire
        ? { from: wire.from, output: wire.output }
        : { port, value: n.values[w.output] ?? port.initial };
    } else src = { from: ids.get(w.from)!, output: w.output };
    if (w.to === end.id) {
      outputs.set(w.input, src);
      continue;
    }
    const to = ids.get(w.to)!;
    if ('from' in src) links.push({ ...src, to, input: w.input });
    else if (src.value !== undefined)
      assigned.push({ node: byId.get(to)!, input: w.input, port: src.port, value: src.value });
  }
  return { nodes, links, outputs, assigned };
}
export function unpack(g: NodeGraph, n: GraphNode, d: NodeType) {
  const body = copy(d.body);
  const ids = new Map(body.nodes.filter((t) => !isBoundary(t)).map((t) => [t.id, uid()]));
  const { nodes, links, outputs, assigned } = route(g, n, { ...d, body }, ids);
  const dx = n.x - nodes.reduce((a, t) => a + t.x, 0) / Math.max(1, nodes.length),
    dy = n.y - nodes.reduce((a, t) => a + t.y, 0) / Math.max(1, nodes.length);
  for (const t of nodes) {
    t.x += dx;
    t.y += dy;
    if (n.muted) t.muted = true;
  }
  // Wire-only inlets (e.g. Set Property) and pass-through outputs need
  // actual sources once the group is gone. Use one editable source per slot.
  const sources = new Map<string, Outlet>();
  function literal(port: Port, value: Setting) {
    const cached = sources.get(port.id);
    if (cached) return cached;
    const output =
      port.type === 'layer' || port.type === 'color' || port.type === 'text' ? port.type : 'value';
    const source = createNode(output === 'layer' ? 'ref' : output);
    source.values[output === 'value' ? 'number' : output] = value;
    source.label = port.title;
    if (n.muted) source.muted = true;
    placeNode({ ...g, nodes: [...g.nodes.filter((t) => t.id !== n.id), ...nodes] }, source, {
      x: n.x - WIDTH - 70,
      y: n.y,
    });
    nodes.push(source);
    const result = { from: source.id, output };
    sources.set(port.id, result);
    return result;
  }
  for (const { node, input, port, value } of assigned) {
    const p = specFor(node).inputs.find((p) => p.id === input)!;
    if (node.kind !== 'relay' && (p.initial !== undefined || p.type === 'boolean' || p.type === 'layer'))
      node.values[input] = value;
    else if (port.type !== 'layer' || value) links.push({ ...literal(port, value), to: node.id, input });
  }
  for (const w of g.links) {
    if (w.to === n.id) continue;
    if (w.from !== n.id) {
      links.push(w);
      continue;
    }
    const source = outputs.get(w.output);
    if (!source) continue;
    if ('from' in source) links.push({ ...w, ...source });
    else if (source.value !== undefined && (source.port.type !== 'layer' || source.value))
      links.push({ ...w, ...literal(source.port, source.value) });
  }
  if (g.nodes.length - 1 + nodes.length > MAX_NODES + (g.nodes.some(isBoundary) ? 2 : 0))
    return error('Not enough room for the group and its input values');
  const frame = g.frames?.find((f) => f.members.includes(n.id));
  if (frame) {
    frame.members = frame.members.flatMap((k) => (k === n.id ? nodes.map((t) => t.id) : [k]));
    if (!frame.members.length) g.frames = g.frames?.filter((f) => f !== frame);
  } else
    for (const f of body.frames ?? []) {
      const members = f.members.flatMap((k) => ids.get(k) ?? []);
      if (members.length) (g.frames ??= []).push({ ...f, id: uid(), members });
    }
  for (const a of g.notes ?? []) if (a.anchor === n.id) a.anchor = nodes[0]?.id;
  for (const a of body.notes ?? [])
    (g.notes ??= []).push({
      ...a,
      id: uid(),
      x: a.x + dx,
      y: a.y + dy,
      anchor: a.anchor && ids.get(a.anchor),
    });
  g.nodes = g.nodes.flatMap((t) => (t.id === n.id ? nodes : [t]));
  g.links = links;
  validateGraph(g);
  return nodes;
}
/** Compile linked definitions into a namespaced DAG. Group Input may feed
 * multiple sockets. Each Group Output inlet contributes one result to the
 * component, even when connected straight to a Group Input. */
export function expand(
  g: NodeGraph,
  types: NodeType[],
  includeMuted = false
): Pick<NodeGraph, 'nodes' | 'links'> & {
  literals?: Map<string, Map<string, Signal>>;
  groupStrict?: Set<string>;
  defaultAttrs?: Map<string, string>;
} {
  if (
    !g.nodes.some(
      (n) =>
        n.component ||
        n.kind === 'closureIn' ||
        n.kind === 'closureEval' ||
        n.kind === 'repeatIn' ||
        n.kind === 'forEachIn'
    )
  )
    return { nodes: g.nodes, links: g.links };
  // Explicit defaults are still signals on real internal wires. Keep them
  // separate from node settings so e.g. Set Property can distinguish a
  // wired zero from a disconnected inlet. This map is never serialized.
  const literals = new Map<string, Map<string, Signal>>();
  // Inner nodes fed by an outer layer-group slot: their evaluation must
  // reject wrong-type group contents just like a direct layer-group link.
  const groupStrict = new Set<string>();
  // Inner field ports fed by an outer slot with a default attribute: the
  // attribute name they should read when the slot is unwired.
  const defaultAttrs = new Map<string, string>();
  function supply(id: string, key: string, port: Port, value: Setting) {
    if (port.type === 'layer' && !value) return;
    const signals = literals.get(id) ?? new Map<string, Signal>();
    if (port.type === 'field' && port.defaultAttribute) defaultAttrs.set(id + ':' + key, port.defaultAttribute);
    signals.set(key, port.type === 'layer' ? { type: 'layer', id: String(value), channel: '' } : value);
    literals.set(id, signals);
  }
  const defs = new Map(types.map((d) => [d.id, d]));
  const nodes: GraphNode[] = [],
    links: Wire[] = [];
  // --- Zones -------------------------------------------------------------
  // A Closure / For Loop zone node wraps the enclosed nodes (top-left
  // corner inside its rectangle). Compilation replaces their evaluation
  // with namespaced copies: parameter echoes rewire to the sources feeding
  // the zone, result inlets report back through '$resN' wires, and loop
  // passes chain result i of pass k into parameter i of pass k+1 with the
  // Index socket supplied as a literal. Evaluate Closure inlines another
  // copy set bound to its own parameters, falling back to the values
  // captured at the Closure.
  type ZoneSupply = { from: string; output: string } | { port: Port; value: Setting };
  const loopIterations = (z: GraphNode) => {
    const c = Number(z.values.count);
    return Math.max(0, Math.min(64, Number.isFinite(c) ? Math.round(c) : 3));
  };
  const paramIdsOf = (n: GraphNode) =>
    specFor(n).inputs.filter((p) => /^in\d+$/.test(p.id)).map((p) => p.id);
  function paramSupply(
    host: GraphNode,
    hostParamId: string | undefined,
    fallback: GraphNode | undefined,
    fallbackParamId: string | undefined,
    chunk: NodeGraph
  ): ZoneSupply | undefined {
    const wire =
      hostParamId && chunk.links.find((w) => w.to === host.id && w.input === hostParamId);
    if (wire) return { from: wire.from, output: wire.output };
    const fw =
      fallback &&
      fallbackParamId &&
      chunk.links.find((w) => w.to === fallback.id && w.input === fallbackParamId);
    if (fw) return { from: fw.from, output: fw.output };
    const port =
      (hostParamId && specFor(host).inputs.find((p) => p.id === hostParamId)) ||
      (fallback &&
        fallbackParamId &&
        specFor(fallback).inputs.find((p) => p.id === fallbackParamId)) ||
      undefined;
    const value =
      (hostParamId ? host.values[hostParamId] : undefined) ??
      (fallback && fallbackParamId ? fallback.values[fallbackParamId] : undefined) ??
      port?.initial;
    return port && value !== undefined ? { port, value } : undefined;
  }
  function applyAssigned(list: { node: GraphNode; input: string; port: Port; value: Setting }[]) {
    for (const { node, input, port, value } of list) {
      if (port.type !== 'layer' || node.component || input === 'layer') node.values[input] = value;
      supply(node.id, input, port, value);
    }
  }
  function zoneCopySet(
    inNode: GraphNode,
    outNode: GraphNode,
    members: GraphNode[],
    chunk: NodeGraph,
    ns: string,
    paramAt: (i: number) => ZoneSupply | undefined,
    opts: {
      indexValue?: number;
      mainSource?: ZoneSupply;
      boundaryPassthrough?: boolean;
      /** Emit member-to-outside wires from the copies. Repeat passes
       * emit only from the final pass; closure evaluations never emit
       * (results flow through the host's result sockets). */
      emitExternal?: boolean;
    } = {}
  ) {
    const memberIds = new Set(members.map((m) => m.id));
    const ids = new Map(members.map((m) => [m.id, `${ns}/${m.id}`]));
    const copies = members.map((m) => ({ ...m, id: ids.get(m.id)!, values: { ...m.values } }));
    const byId = new Map(copies.map((c) => [c.id, c]));
    const setLinks: Wire[] = [];
    const assigned: { node: GraphNode; input: string; port: Port; value: Setting }[] = [];
    const res = new Map<number, { from: string; output: string }>();
    let main: { from: string; output: string } | undefined;
    const supplyInput = (toId: string, input: string, src: ZoneSupply) => {
      if ('from' in src) setLinks.push({ from: src.from, output: src.output, to: toId, input });
      else assigned.push({ node: byId.get(toId)!, input, port: src.port, value: src.value });
    };
    // Closure halves carry bare dyn ids (outN parameters / inN results);
    // Repeat uses echoN/toN. Anything else on a boundary is dropped.
    const echoRe = inNode.kind === 'closureIn' ? /^out(\d+)$/ : /^echo(\d+)$/;
    const sinkRe = outNode.kind === 'closureOut' ? /^in(\d+)$/ : /^to(\d+)$/;
    for (const w of chunk.links) {
      if (memberIds.has(w.from) && memberIds.has(w.to)) {
        setLinks.push({ from: ids.get(w.from)!, output: w.output, to: ids.get(w.to)!, input: w.input });
      } else if (w.from === inNode.id && memberIds.has(w.to)) {
        const echo = echoRe.exec(w.output);
        if (echo) {
          const src = paramAt(Number(echo[1]!) - 1);
          if (src) supplyInput(ids.get(w.to)!, w.input, src);
        } else if ((w.output === 'index' || w.output === 'iteration') && opts.indexValue !== undefined) {
          const node = byId.get(ids.get(w.to)!)!;
          const port = specFor(node).inputs.find((p) => p.id === w.input);
          if (port) assigned.push({ node, input: w.input, port, value: opts.indexValue });
        } else if (w.output === 'main' && opts.mainSource) {
          supplyInput(ids.get(w.to)!, w.input, opts.mainSource);
        } else if (opts.boundaryPassthrough) {
          setLinks.push({ from: inNode.id, output: w.output, to: ids.get(w.to)!, input: w.input });
        }
      } else if (w.to === outNode.id && memberIds.has(w.from)) {
        const sink = sinkRe.exec(w.input);
        if (sink) res.set(Number(sink[1]!) - 1, { from: ids.get(w.from)!, output: w.output });
        else if (w.input === 'main' || w.input === 'generated')
          main = { from: ids.get(w.from)!, output: w.output };
      } else if (memberIds.has(w.to) && !memberIds.has(w.from) && w.from !== outNode.id) {
        // Outside -> member: the copy is supplied straight from the
        // external source, in every pass/evaluation.
        supplyInput(ids.get(w.to)!, w.input, { from: w.from, output: w.output });
      } else if (
        opts.emitExternal !== false &&
        memberIds.has(w.from) &&
        !memberIds.has(w.to) &&
        w.to !== inNode.id
      ) {
        // Member -> outside: the copy feeds the external target
        // directly (Repeat emits this only from its final pass).
        setLinks.push({ from: ids.get(w.from)!, output: w.output, to: w.to, input: w.input });
      }
    }
    return { copies, links: setLinks, assigned, sinks: { res, main } };
  }
  const emitResults = (
    host: GraphNode,
    sinks: {
      res: Map<number, { from: string; output: string }>;
      main?: { from: string; output: string };
    }
  ) => {
    for (const [j, src] of sinks.res) links.push({ ...src, to: host.id, input: '$res' + (j + 1) });
    if (sinks.main) links.push({ ...sinks.main, to: host.id, input: '$main' });
  };
  function expandSelfZone(
    left: GraphNode,
    right: GraphNode,
    members: GraphNode[],
    chunk: NodeGraph,
    depth: number
  ) {
    const paramIds = paramIdsOf(left);
    const external = (i: number) => paramSupply(left, paramIds[i], undefined, undefined, chunk);
    if (left.kind === 'closureIn') {
      // A Closure is a definition only: enclosed originals are consumed
      // (planned) and never run in place. Evaluate Closure nodes that
      // select this closure expand their own copy sets (below).
    } else if (left.kind === 'repeatIn') {
      const total = loopIterations(left);
      const externalMain = (): ZoneSupply | undefined => {
        const w = chunk.links.find((w) => w.to === left.id && w.input === 'main');
        return w ? { from: w.from, output: w.output } : undefined;
      };
      let prevRes: Map<number, { from: string; output: string }> | undefined;
      let prevMain: ZoneSupply | undefined;
      for (let k = 0; k < total; k++) {
        const set = zoneCopySet(
          left,
          right,
          members,
          chunk,
          `${left.id}#${k}`,
          (i) => prevRes?.get(i) ?? external(i),
          { indexValue: k, mainSource: prevMain ?? externalMain(), emitExternal: k === total - 1 }
        );
        applyAssigned(set.assigned);
        add({ version: 1, nodes: set.copies, links: set.links }, depth + 1);
        prevRes = set.sinks.res;
        if (set.sinks.main) prevMain = set.sinks.main;
        if (k === total - 1) {
          emitResults(right, set.sinks);
          if (!set.sinks.main) {
            const em = externalMain();
            if (em && 'from' in em)
              links.push({ from: em.from, output: em.output, to: right.id, input: '$main' });
          }
        }
      }
      if (total === 0) {
        const em = externalMain();
        if (em && 'from' in em)
          links.push({ from: em.from, output: em.output, to: right.id, input: '$main' });
      }
    } else {
      // For Each: one copy set; the For Each Output node re-runs it once
      // per element at evaluation time (see evaluate.ts).
      const set = zoneCopySet(left, right, members, chunk, left.id, external, {
        boundaryPassthrough: true,
      });
      applyAssigned(set.assigned);
      add({ version: 1, nodes: set.copies, links: set.links }, depth + 1);
      emitResults(right, set.sinks);
    }
    nodes.push(left, right);
  }
  function expandClosureEval(ev: GraphNode, chunk: NodeGraph, depth: number): boolean {
    // Selection is by name/id (values.closureId), not by wire: the closure's
    // halves have no sockets facing the Evaluate node.
    const zone = chunk.nodes.find(
      (n) => n.id === String(ev.values.closureId ?? '') && n.kind === 'closureIn'
    );
    if (!zone) return false;
    const outNode = zonePartner(chunk, zone);
    if (!outNode || outNode.kind !== 'closureOut') return false;
    const members = zoneMembers(chunk, zone);
    if (nodes.length + members.length > expandedLimit) return false;
    // Mirror the closure's current socket counts onto the compiled host so
    // its spec matches the halves even if the saved graph predates syncing.
    const host: GraphNode = {
      ...ev,
      values: {
        ...ev.values,
        results: Math.max(0, Math.floor(outNode.dyn ?? 0) || 0),
      },
    };
    const ndyn = Math.max(0, Math.floor(zone.dyn ?? 0) || 0);
    if (ndyn) host.dyn = ndyn;
    else delete host.dyn;
    const set = zoneCopySet(zone, outNode, members, chunk, ev.id, (i) =>
      paramSupply(host, paramIdsOf(host)[i], undefined, undefined, chunk), { emitExternal: false }
    );
    applyAssigned(set.assigned);
    add({ version: 1, nodes: set.copies, links: set.links }, depth + 1);
    emitResults(host, set.sinks);
    nodes.push(host);
    return true;
  }
  function add(chunk: NodeGraph, depth: number) {
    if (depth > depthLimit || nodes.length + chunk.nodes.length > expandedLimit)
      return error('Custom network is too large');
    links.push(...chunk.links);
    // Zones expand only in the top-level graph: pre-plan the ones that fit
    // and consume their enclosed originals (copies replace them below).
    const planned = new Map<string, { members: GraphNode[]; partner: GraphNode }>();
    const consumed = new Set<string>();
    if (depth === 0)
      for (const z of chunk.nodes) {
        if (!zoneLeftKind(z.kind)) continue;
        const partner = zonePartner(chunk, z);
        if (!partner) continue;
        const members = zoneMembers(chunk, z);
        const copies = z.kind === 'repeatIn' ? members.length * loopIterations(z) : members.length;
        if (nodes.length + copies > expandedLimit) continue;
        planned.set(z.id, { members, partner });
        for (const m of members) consumed.add(m.id);
        consumed.add(partner.id);
      }
    for (const n of chunk.nodes) {
      if (consumed.has(n.id)) continue;
      if (depth === 0 && planned.has(n.id)) {
        expandSelfZone(n, planned.get(n.id)!.partner, planned.get(n.id)!.members, chunk, depth);
        continue;
      }
      if (depth === 0 && n.kind === 'closureEval' && expandClosureEval(n, chunk, depth)) continue;
      const d = n.component && defs.get(n.component.id);
      if (!d || (!includeMuted && n.muted)) {
        nodes.push(n);
        continue;
      }
      const ids = new Map(d.body.nodes.filter((t) => !isBoundary(t)).map((t) => [t.id, n.id + '/' + t.id]));
      const child = route(chunk, n, d, ids);
      for (const { node, input, port, value } of child.assigned) {
        // Keep settings in sync on the compiled copy as well. Nested
        // placements need them while expanding their own children.
        if (port.type !== 'layer' || node.component || input === 'layer') node.values[input] = value;
        if (port.slot === 'layerGroup') groupStrict.add(node.id);
        supply(node.id, input, port, value);
      }
      add({ version: 1, nodes: child.nodes, links: child.links }, depth + 1);
      for (const [slot, src] of child.outputs) {
        if ('from' in src) links.push({ ...src, to: n.id, input: '$' + slot });
        else if (src.value !== undefined) supply(n.id, '$' + slot, src.port, src.value);
      }
      nodes.push(n);
    }
  }
  add(g, 0);
  return { nodes, links, literals, groupStrict, defaultAttrs };
}
export function bundled(types: NodeType[], ids: string[]) {
  const chosen = new Set<string>();
  function include(id: string) {
    if (chosen.has(id)) return;
    chosen.add(id);
    const t = types.find((d) => d.id === id);
    if (!t) return error('Missing custom node');
    for (const n of t.body.nodes) if (n.component) include(n.component.id);
  }
  ids.forEach(include);
  return types.filter((t) => chosen.has(t.id));
}
export const dependencies = (g: NodeGraph) => g.nodes.flatMap((n) => (n.component ? [n.component.id] : []));
export function cloneTypes(types: NodeType[], roots: NodeGraph[] = []) {
  const list = copy(types);
  bindTypes(list, roots, true);
  const ids = new Map(list.map((t) => [t.id, uid()]));
  for (const t of list) t.id = ids.get(t.id)!;
  for (const g of [...roots, ...list.map((t) => t.body)])
    for (const n of g.nodes) if (n.component) n.component = { ...n.component, id: ids.get(n.component.id)! };
  return { list, ids };
}
export function makeUnique(project: Project, n: GraphNode) {
  if (!n.component) return error();
  const types = project.nodeTypes ?? [];
  const { list, ids } = cloneTypes(bundled(types, [n.component.id]));
  const d = list.find((t) => t.id === ids.get(n.component!.id))!;
  if (types.length + list.length > typeLimit) return error('Project node library is full');
  const names = new Set(types.map((t) => t.name));
  for (const child of list) {
    const base = child.name.slice(0, 52) + ' · Copy';
    let name = base,
      k = 2;
    while (names.has(name)) name = base + ' ' + k++;
    names.add(name);
    child.name = name;
  }
  project.nodeTypes = [...types, ...list];
  n.component = face(d);
  return d;
}

/** The current instance is just a view into the expanded run. Keep the full
 * Eval result (including inputs coming from ancestors) and strip only this
 * breadcrumb prefix. Edits go to a single definition, never this evaluation. */
/** Results are immutable once evaluation (and the runtime's override
 * notes) finish, so the prefixed views can be memoized per result object:
 * the node editor asks on every render, scoped editing included. */
const innerCache = new WeakMap<GraphResult, Map<string, GraphResult>>();
export function innerSignals(root: GraphResult, prefix: string, scope?: NodeType): GraphResult {
  if (!prefix) return root;
  let seen = innerCache.get(root);
  if (!seen) innerCache.set(root, (seen = new Map()));
  const cacheKey = prefix + '|' + (scope?.id ?? '');
  const hit = seen.get(cacheKey);
  if (hit) return hit;
  const local = <T>(m: Map<string, T>) =>
    new Map([...m].flatMap(([k, t]) => (k.startsWith(prefix) ? [[k.slice(prefix.length), t] as const] : [])));
  const values = local(root.values),
    inputs = local(root.inputs);
  if (scope) {
    const key = prefix.slice(0, -1);
    values.set(terminal(scope.body, 'inputs').id, root.inputs.get(key) ?? {});
    inputs.set(terminal(scope.body, 'outputs').id, root.values.get(key) ?? {});
  }
  const out: GraphResult = {
    ...root,
    values,
    inputs,
    issues: local(root.issues),
    cloth: local(root.cloth),
  };
  seen.set(cacheKey, out);
  return out;
}
export type Place = { id: string; type: string };
/** Resolve a stable breadcrumb or an evaluated slash-qualified node ID.
 * Never let an old breadcrumb silently switch definitions after undo/redo. */
export function directoryAt(root: GraphLayer, definitions: NodeType[], steps: (Place | string)[]) {
  let group = root;
  const path: Place[] = [],
    line: NodeType[] = [];
  for (const place of steps) {
    const id = typeof place === 'string' ? place : place.id;
    const n = group.nodeGraph.nodes.find((n) => n.id === id);
    if (!n?.component || (typeof place !== 'string' && n.component.id !== place.type)) break;
    const t = definitions.find((t) => t.id === n.component!.id);
    if (!t) break;
    group = {
      ...root,
      id: root.id + ':' + t.id,
      name: t.name,
      nodeGraph: t.body,
      instancePath: (group.instancePath ?? '') + id + '/',
    };
    line.push(t);
    path.push({ id, type: t.id });
  }
  return { group, path, line, scope: line.at(-1), prefix: group.instancePath ?? '' };
}
