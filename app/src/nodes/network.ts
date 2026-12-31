import { uid } from '@/model/math';
import { isBoundary, specFor, subcategoryFor, type NodeKind } from './catalog';
import { connect, compatible, createNode, removeNodes, validateGraph, MAX_NODES } from './graph';
import { cablePoints, cardHeight, cardWidth, portAt, relayWidth, WIDTH, placeNode, type Socket, type XY } from './layout';
import { mainRank } from './schema';
import type { PageMap } from './appearance';
import type { FrameGroup, GraphMode, NodeGraph, GraphNode, NodeSpec, PortType, Wire } from './types';

export const modes: GraphMode[] = ['Complete', 'Geometry', 'Compositing', 'Material', 'Audio'];
export const modeIcons = ['Workflow', 'Shapes', 'Layers', 'SwatchBook', 'AudioLines'];
export function belongs(spec: NodeSpec, mode: GraphMode, kind?: string) {
  if (
    mode === 'Complete' ||
    ['Flow & Time', 'Math', 'Input', 'Custom'].includes(spec.category)
  )
    return true;
  const ports = [...spec.inputs, ...spec.outputs].map((p) => p.type);
  if (spec.category === 'Output' && (spec.title === 'Set Property' || spec.title === 'Viewer')) return true;
  if (mode === 'Audio') return ports.includes('audio') || spec.category === 'Audio';
  if (mode === 'Compositing')
    return (
      spec.category === 'Video & Image' ||
      (kind !== undefined && subcategoryFor(kind) === 'Drawing Tools') ||
      ports.includes('image')
    );
  if (mode === 'Material')
    return (
      spec.category === 'Material' ||
      spec.category === 'Video & Image' ||
      ports.some((p) => p === 'surface' || p === 'image')
    );
  return (
    ['Material', 'Create', 'Vector FX', 'Rig', 'Simulate', '3D Scene', 'Video & Image'].includes(spec.category) ||
    ports.some(
      (p) => p === 'geometry' || p === 'space' || p === 'rig' || (p === 'image' && spec.category === 'Output')
    )
  );
}
export const shownIn = (n: GraphNode, m: GraphMode) =>
  m === 'Complete' || (n.lane ? n.lane === m : belongs(specFor(n), m, n.kind));
export const frameColor = ['#51c9ae', '#889bef', '#f6aa58', '#d190e6', '#f07882', '#65bdda'];
export type Region = XY & { width: number; height: number };
export function insideBox(nodes: GraphNode[], rect: Region, contained: boolean, pages?: PageMap) {
  const { x, y, width, height } = rect;
  return nodes
    .filter((n) => {
      const right = n.x + cardWidth(n),
        bottom = n.y + cardHeight(n, pages);
      return contained
        ? n.x >= x && n.y >= y && right <= x + width && bottom <= y + height
        : n.x <= x + width && right >= x && n.y <= y + height && bottom >= y;
    })
    .map((n) => n.id);
}
export function bounds(nodes: GraphNode[], pages?: PageMap) {
  if (!nodes.length) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.min(...nodes.map((n) => n.x)),
    y = Math.min(...nodes.map((n) => n.y));
  return {
    x,
    y,
    width: Math.max(...nodes.map((n) => n.x + cardWidth(n))) - x,
    height: Math.max(...nodes.map((n) => n.y + cardHeight(n, pages))) - y,
  };
}
export function release(g: NodeGraph, ids: string[]) {
  g.frames = g.frames
    ?.map((f) => ({ ...f, members: f.members.filter((id) => !ids.includes(id)) }))
    .filter((f) => f.members.length);
}
export function enclose(g: NodeGraph, ids: string[], title: string, color: string) {
  const fresh: FrameGroup = { id: uid(), members: ids.slice(), title, color };
  release(g, ids);
  (g.frames ??= []).push(fresh);
  return fresh;
}
export function shiftNotes(g: NodeGraph, id: string, dx: number, dy: number) {
  for (const a of g.notes || [])
    if (a.anchor === id) {
      a.x += dx;
      a.y += dy;
    }
}
export const byID = (g: NodeGraph, id: string) => g.nodes.find((n) => n.id === id)!;
export const portType = (g: NodeGraph, w: Wire) =>
  specFor(byID(g, w.from)).outputs.find((p) => p.id === w.output)!.type;
/** Prefer exact type, name and vacant socket, with a deterministic catalog-order tie break. */
export function matches(g: NodeGraph, a: GraphNode, b: GraphNode) {
  if (a.id === b.id) return [];
  const choices = specFor(a).outputs.flatMap((o) =>
    specFor(b).inputs.flatMap((p) => {
      if (!compatible(o.type, p.type)) return [];
      const busy = g.links.some((w) => w.to === b.id && w.input === p.id);
      const wire = { from: a.id, output: o.id, to: b.id, input: p.id };
      const cost =
        Number(busy) * 20 +
        Number(o.type !== p.type) * 5 +
        Number(o.id !== p.id) * 3 +
        Number(o.title !== p.title);
      return [{ from: o, to: p, busy, cost, wire }];
    })
  );
  return choices.sort((a, b) => a.cost - b.cost);
}
export function attach(g: NodeGraph, w: Wire) {
  const problem = connect(g, w);
  if (problem) throw Error(problem);
}
export function spawn(g: NodeGraph, kind: NodeKind, at: XY, free = true) {
  if (g.nodes.length >= MAX_NODES) throw Error('Graph is full');
  const n = createNode(kind, at.x, at.y);
  if (free) placeNode(g, n, at);
  g.nodes.push(n);
  return n;
}
export function linkPair(
  g: NodeGraph,
  a: GraphNode,
  b: GraphNode,
  mode: 'best' | 'names' | 'all' = 'best',
  replace = false
) {
  const list = matches(g, a, b).filter((t) => replace || !t.busy);
  const used = new Set<string>(),
    sources = new Set<string>();
  for (const t of list) {
    if (
      used.has(t.to.id) ||
      sources.has(t.from.id) ||
      (mode === 'names' && t.to.id !== t.from.id && t.to.title !== t.from.title)
    )
      continue;
    attach(g, t.wire);
    used.add(t.to.id);
    sources.add(t.from.id);
    if (mode === 'best') break;
  }
  return used.size;
}
export function mergeNodes(g: NodeGraph, nodes: GraphNode[], op = 'Mix') {
  if (nodes.length < 2) throw Error('Select two or more compatible sources');
  const options: Partial<Record<PortType, NodeKind>> = {
    geometry: 'join',
    space: 'merge3D',
    value: op === 'Mix' ? 'mix' : 'math',
    boolean: op === 'Mix' ? 'mix' : 'math',
    field: op === 'Mix' ? 'mixField' : 'calcField',
    color: 'mixColor',
    image: 'composite',
    audio: 'mixer',
    surface: 'mixSurface',
  };
  const type = specFor(nodes[0]).outputs.find(
    (p) => options[p.type] && nodes.every((n) => specFor(n).outputs.some((q) => q.type === p.type))
  )?.type;
  if (!type) throw Error('No common mixable output');
  const kind = options[type]!;
  const output = (n: GraphNode) => specFor(n).outputs.find((p) => p.type === type) ?? specFor(n).outputs[0];
  const first = nodes[0];
  const wires = g.links.filter(
    (w) => w.from === first.id && w.output === output(first).id && !nodes.some((n) => w.to === n.id)
  );
  let prev = first;
  for (const other of nodes.slice(1)) {
    const t = spawn(g, kind, { x: Math.max(prev.x, other.x) + WIDTH + 90, y: (prev.y + other.y) * 0.5 });
    if (kind === 'math' || kind === 'calcField') t.values.op = op;
    if (kind === 'mixer' && op === 'Add') t.values.mode = 'Sum';
    if (kind === 'composite' && op !== 'Mix') {
      const blend = specFor(t).controls[0].options!.find((s) => s.toLowerCase() === op.toLowerCase());
      if (blend) t.values.blend = blend;
      t.values.factor = 1;
    }
    attach(g, { from: prev.id, output: output(prev).id, to: t.id, input: 'a' });
    attach(g, { from: other.id, output: output(other).id, to: t.id, input: 'b' });
    prev = t;
  }
  for (const w of wires) connect(g, { ...w, from: prev.id, output: output(prev).id });
  return prev;
}
/** Wire crossing found by sampling the actual rendered SVG. Works for straight,
 * doubled-back and curved noodles without approximating their control points. */
export function cross(a: XY, b: XY, c: XY, d: XY): XY | undefined {
  const x = b.x - a.x,
    y = b.y - a.y,
    u = d.x - c.x,
    v = d.y - c.y,
    det = x * v - y * u;
  if (Math.abs(det) < 1e-7) return;
  const t = ((c.x - a.x) * v - (c.y - a.y) * u) / det,
    s = ((c.x - a.x) * y - (c.y - a.y) * x) / det;
  if (t >= 0 && t <= 1 && s >= 0 && s <= 1) return { x: a.x + x * t, y: a.y + y * t };
}
export function intersected(canvas: HTMLElement, trail: XY[], g: NodeGraph, startWire?: string) {
  const hits: { wire: Wire; at: XY }[] = [];
  for (const el of canvas.querySelectorAll<SVGGElement>('[data-wire]')) {
    const key = el.dataset.wire,
      w = g.links.find((w) => w.to + ':' + w.input === key),
      path = el.querySelector('path');
    if (!w || !path) continue;
    // A reroute starts on the wire's full hit stroke. A drag away from it
    // needn't cross its sampled centerline a second time. Count it just once.
    if (startWire && key === startWire && trail.length) {
      hits.push({ wire: w, at: trail[0] });
      continue;
    }
    const len = path.getTotalLength(),
      parts = Math.min(180, Math.max(5, Math.ceil(len / 13)));
    let a = path.getPointAtLength(0);
    loop: for (let k = 1; k <= parts; k++) {
      const b = path.getPointAtLength((k * len) / parts);
      for (let j = 1; j < trail.length; j++) {
        const at = cross(a, b, trail[j - 1], trail[j]);
        if (at) {
          hits.push({ wire: w, at });
          break loop;
        }
      }
      a = b;
    }
  }
  return hits;
}
export interface SnapBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Adjust a move delta by snapping: per axis, alignment to the nearest
 * candidate line (edges/centres of other cards) within the threshold
 * wins; failing that, the selection box snaps onto the 20-unit grid by
 * absolute position. Returns the adjusted delta and the guide lines. */
export function snapMoveDelta(
  box: SnapBox,
  candX: readonly number[],
  candY: readonly number[],
  delta: XY,
  opts: {
    /** Grid spacing in graph units; 0 disables grid snapping. */
    grid: number;
    align: boolean;
    thresh: number;
    /** Also try the box's own edge/centre lines (default true). */
    boxLines?: boolean;
    /** Extra moving lines as offsets from the box's top-left — e.g.
     * socket-row offsets for row alignment. */
    offsetsX?: readonly number[];
    offsetsY?: readonly number[];
  }
) {
  const guides = { x: [] as number[], y: [] as number[] };
  const axis = (which: 'x' | 'y', lines: number[], cands: readonly number[]) => {
    if (opts.align)
      for (const line of lines) {
        let best: number | undefined,
          ad = Infinity;
        for (const c of cands) {
          const d = Math.abs(c - line);
          if (d < ad) {
            ad = d;
            best = c;
          }
        }
        if (best !== undefined && ad <= opts.thresh) {
          delta[which] += best - line;
          guides[which].push(best);
          return;
        }
      }
    if (opts.grid > 0) {
      const anchor = (which === 'x' ? box.x : box.y) + delta[which],
        snapped = Math.round(anchor / opts.grid) * opts.grid;
      delta[which] += snapped - anchor;
      if (snapped !== anchor) guides[which].push(snapped);
    }
  };
  const midX = box.x + box.w / 2,
    midY = box.y + box.h / 2;
  const lines = (which: 'x' | 'y', edge: number, mid: number, far: number, offsets?: readonly number[]) => {
    const base = which === 'x' ? box.x : box.y;
    return [
      ...(opts.boxLines === false ? [] : [edge + delta[which], mid + delta[which], far + delta[which]]),
      ...(offsets ?? []).map((o) => base + delta[which] + o),
    ];
  };
  axis('x', lines('x', box.x, midX, box.x + box.w, opts.offsetsX), candX);
  axis('y', lines('y', box.y, midY, box.y + box.h, opts.offsetsY), candY);
  return { delta, guides };
}
export function insertRelay(g: NodeGraph, wire: Wire, center: XY) {
  const q = spawn(g, 'relay', { x: center.x - relayWidth / 2, y: center.y - 16 }, false);
  q.pipe = portType(g, wire);
  q.collapsed = true;
  attach(g, { ...wire, to: q.id, input: 'in' });
  attach(g, { ...wire, from: q.id, output: 'out' });
  return q;
}
export function reroutes(g: NodeGraph, nodes: GraphNode[], which = 'Connected') {
  const list: GraphNode[] = [];
  for (const n of nodes)
    for (const [i, p] of specFor(n).outputs.entries()) {
      const targets = g.links.filter((w) => w.from === n.id && w.output === p.id);
      if ((which === 'Connected' && !targets.length) || (which === 'Unused' && targets.length)) continue;
      const t = spawn(g, 'relay', { x: n.x + cardWidth(n) + 17, y: n.y + 42 * i }, false);
      t.pipe = p.type;
      t.collapsed = true;
      t.label = p.title;
      attach(g, { from: n.id, output: p.id, to: t.id, input: 'in' });
      for (const w of targets) attach(g, { ...w, from: t.id, output: 'out' });
      list.push(t);
    }
  return list;
}
export function chain(g: NodeGraph, ids: string[], up: boolean, deep = true) {
  const seen = new Set(ids),
    next = [...ids];
  for (const id of next)
    for (const w of g.links) {
      const [start, end] = up ? [w.to, w.from] : [w.from, w.to];
      if (start === id && !seen.has(end)) {
        seen.add(end);
        if (deep) next.push(end);
      }
    }
  return Array.from(seen);
}
export function spareNodes(g: NodeGraph, exposed: string[] = []) {
  const sinks = g.nodes.filter(
    (n) =>
      isBoundary(n) ||
      n.component ||
      n.av ||
      n.clipFx ||
      ['Output'].includes(specFor(n).category) ||
      ['set3D', 'writeBone', 'surfaceOut', 'file', 'rigOut2', 'render3D', 'fluidOut', 'volumeOut'].includes(
        n.kind
      ) ||
      !specFor(n).outputs.length
  );
  const alive = new Set(chain(g, [...exposed, ...sinks.map((n) => n.id)], true));
  return g.nodes.filter((n) => !alive.has(n.id));
}
export function bypassNodes(g: NodeGraph, ids: string[]) {
  for (const id of ids) {
    const n = byID(g, id);
    if (!n || isBoundary(n)) continue;
    const ahead = g.links.filter((w) => w.from === id),
      incoming = g.links.filter((w) => w.to === id);
    const bridges = ahead.flatMap((w) => {
      const t = specFor(byID(g, w.to)).inputs.find((p) => p.id === w.input)!;
      const suitable = incoming.filter((i) => compatible(portType(g, i), t.type));
      const from =
        suitable.find((i) => i.input === w.output) ??
        suitable.find((i) => portType(g, i) === t.type) ??
        suitable[0];
      return from ? [{ ...w, from: from.from, output: from.output }] : [];
    });
    removeNodes(g, [id]);
    for (const w of bridges) attach(g, w);
  }
}
export function swap(g: NodeGraph, items: GraphNode[]) {
  if (items.length === 2) {
    const [a, b] = items;
    g.links = g.links.map((w) => {
      if (w.from !== a.id && w.from !== b.id) return w;
      const old = byID(g, w.from),
        other = old.id === a.id ? b : a,
        ports = specFor(other).outputs;
      const p =
        ports.find((p) => p.id === w.output && p.type === portType(g, w)) ??
        ports.find((p) => p.type === portType(g, w));
      if (!p) throw Error('Both nodes need matching output types');
      return { ...w, from: other.id, output: p.id };
    });
  } else if (items.length === 1) {
    const n = items[0],
      ports = specFor(n).inputs,
      links = g.links.filter((w) => w.to === n.id);
    for (const p of ports) {
      const list = ports.filter((q) => q.type === p.type),
        active = list.filter((q) => links.some((w) => w.input === q.id));
      if (list.length < 2 || !active.length) continue;
      const pool = active.length === 1 ? list : active;
      for (const w of links) {
        const index = pool.findIndex((q) => q.id === w.input);
        if (index !== -1) w.input = pool[(index + 1) % pool.length].id;
      }
      return;
    }
    throw Error('Choose a node with two compatible inputs');
  } else throw Error('Choose one node to cycle inputs, or two to swap outputs');
  try {
    validateGraph(g);
  } catch {
    throw Error('Swapping would make a cycle or an invalid link');
  }
}
export function replaceKind(g: NodeGraph, n: GraphNode, replacement: GraphNode) {
  if (isBoundary(n)) throw Error('Group Input and Group Output stay with the group');
  if (n.av || n.clipFx) throw Error('Unlink this effect from its clip first');
  const before = specFor(n),
    after = specFor(replacement);
  for (const key of Object.keys(replacement.values)) {
    const v = n.values[key],
      ctl = after.controls.find((c) => c.id === key);
    if (
      typeof v === typeof replacement.values[key] &&
      (!ctl?.options || ctl.options.includes(String(v))) &&
      (ctl
        ? before.controls.some((c) => c.id === key && c.type === ctl.type)
        : before.inputs.some(
            (p) => p.id === key && after.inputs.some((q) => q.id === key && q.type === p.type)
          ))
    )
      replacement.values[key] = v;
  }
  const remap = (side: 'inputs' | 'outputs', keys: string[]) => {
    const used = new Set<string>(),
      ids = new Map<string, string>();
    for (const key of new Set(keys)) {
      const from = before[side].find((p) => p.id === key)!;
      const ports = after[side].filter((p) => p.type === from.type && !used.has(p.id));
      const to = ports.find((p) => p.id === from.id) ?? ports[0];
      if (!to) throw Error('Replacement has no matching ' + from.type + ' socket');
      used.add(to.id);
      ids.set(key, to.id);
    }
    return ids;
  };
  const into = remap(
      'inputs',
      g.links.filter((w) => w.to === n.id).map((w) => w.input)
    ),
    out = remap(
      'outputs',
      g.links.filter((w) => w.from === n.id).map((w) => w.output)
    );
  for (const w of g.links) {
    if (w.to === n.id) w.input = into.get(w.input)!;
    if (w.from === n.id) w.output = out.get(w.output)!;
  }
  g.nodes[g.nodes.indexOf(n)] = { ...replacement, id: n.id, label: n.label, x: n.x, y: n.y, lane: n.lane };
}
export function arrange(
  g: NodeGraph,
  items: GraphNode[],
  mode: 'Layout' | 'Align' | 'Row' | 'Column',
  pages?: PageMap
) {
  const box = bounds(items, pages),
    pool = new Set(items.map((n) => n.id)),
    levels = new Map<string, number>();
  const level = (id: string): number => {
    if (levels.has(id)) return levels.get(id)!;
    const parents = g.links.filter((w) => w.to === id && pool.has(w.from));
    const rank = parents.length ? 1 + Math.max(...parents.map((w) => level(w.from))) : 0;
    levels.set(id, rank);
    return rank;
  };
  const place = (n: GraphNode, x: number, y: number) => {
    const a = Math.round(x),
      b = Math.round(y);
    shiftNotes(g, n.id, a - n.x, b - n.y);
    n.x = a;
    n.y = b;
  };
  const column = mode === 'Column' || (mode === 'Align' && box.height > box.width);
  if (mode !== 'Layout') {
    let cursor = column ? box.y : box.x;
    for (const n of [...items].sort((a, b) => (column ? a.y - b.y : a.x - b.x))) {
      place(n, column ? box.x : cursor, column ? cursor : box.y);
      cursor += column ? cardHeight(n, pages) + 42 : WIDTH + 72;
    }
    return;
  }
  const cols = new Map<number, GraphNode[]>();
  for (const n of items) {
    const rank = level(n.id);
    const col = cols.get(rank) ?? [];
    col.push(n);
    cols.set(rank, col);
  }
  for (const [rank, col] of cols) {
    const h = col.reduce((s, n) => s + cardHeight(n, pages) + 52, -52);
    let y = box.y + (box.height - h) / 2;
    for (const n of col.sort((a, b) => a.y - b.y)) {
      place(n, box.x + rank * (WIDTH + 106), y);
      y += cardHeight(n, pages) + 52;
    }
  }
}

export interface SpliceHit {
  wire: Wire;
  /** Port the dropped node receives the wire's source on. */
  input: string;
  /** Port the dropped node feeds the wire's target from. */
  output: string;
}
/**
 * Drop-on-wire targeting: given the node's graph position and the exact
 * cursor point it was dropped with, find the wire passing under the
 * cursor (within 10 graph units of the curve) that the node can splice
 * into — it needs an input compatible with the wire source's output type
 * and an output compatible with the wire target's input type, preferring
 * exact type matches, then the most desirable main type. The node's own
 * centre never triggers a splice: only the cursor over the wire counts.
 * Wires touching any moved node are excluded. Returns undefined when
 * nothing fits, in which case the node simply lands unconnected.
 */
export function spliceForNode(args: {
  links: Wire[];
  movedIds: ReadonlySet<string>;
  node: GraphNode;
  /** Cursor position in graph coordinates at drop time. */
  point: XY;
  nodeOf: (id: string) => GraphNode | undefined;
  pages: PageMap;
}): SpliceHit | undefined {
  const { links, movedIds, node, point, nodeOf, pages } = args;
  const id = node.id;
  const portType = (nid: string, port: string, side: 'in' | 'out') => {
    const t = nodeOf(nid);
    if (!t) return undefined;
    const list = side === 'in' ? specFor(t).inputs : specFor(t).outputs;
    return list.find((p) => p.id === port)?.type;
  };
  const distToWire = (wire: Wire, px: number, py: number) => {
    const A = nodeOf(wire.from),
      B = nodeOf(wire.to);
    if (!A || !B) return Infinity;
    const a = portAt(A, { id: A.id, port: wire.output, side: 'out' } satisfies Socket, pages),
      b = portAt(B, { id: B.id, port: wire.input, side: 'in' } satisfies Socket, pages);
    const [p0, c1, c2, p1] = cablePoints(a, b, A.kind === 'relay', B.kind === 'relay');
    let best = Infinity;
    for (let i = 0; i <= 24; i++) {
      const u = i / 24,
        v = 1 - u,
        x = v ** 3 * p0.x + 3 * v * v * u * c1.x + 3 * v * u * u * c2.x + u ** 3 * p1.x,
        y = v ** 3 * p0.y + 3 * v * v * u * c1.y + 3 * v * u * u * c2.y + u ** 3 * p1.y;
      best = Math.min(best, Math.hypot(px - x, py - y));
    }
    return best;
  };
  const spec = specFor(node);
  let bestWire: Wire | undefined,
    bestDist = 10;
  for (const wire of links) {
    if (wire.from === id || wire.to === id || movedIds.has(wire.from) || movedIds.has(wire.to)) continue;
    const dd = distToWire(wire, point.x, point.y);
    if (dd < bestDist) {
      bestDist = dd;
      bestWire = wire;
    }
  }
  if (!bestWire) return undefined;
  const outT = portType(bestWire.from, bestWire.output, 'out'),
    inT = portType(bestWire.to, bestWire.input, 'in');
  if (!outT || !inT) return undefined;
  const pickIn = [...spec.inputs]
    .filter((p) => compatible(outT, p.type))
    .sort((a, b) => Number(a.type !== outT) - Number(b.type !== outT) || mainRank(a.type) - mainRank(b.type))[0];
  const pickOut = [...spec.outputs]
    .filter((p) => compatible(p.type, inT))
    .sort((a, b) => Number(a.type !== inT) - Number(b.type !== inT) || mainRank(a.type) - mainRank(b.type))[0];
  if (!pickIn || !pickOut) return undefined;
  return { wire: bestWire, input: pickIn.id, output: pickOut.id };
}
/** The first unfolded frame whose rect contains the point and that none of
 * `exclude` already belongs to — the frame a drop there would join. */
export function frameAt(
  groups: readonly { f: FrameGroup; rect: { x: number; y: number; width: number; height: number } }[],
  x: number,
  y: number,
  exclude: readonly string[]
): string | undefined {
  for (const { f, rect } of groups) {
    if (f.folded || exclude.some((id) => f.members.includes(id))) continue;
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) return f.id;
  }
  return undefined;
}
