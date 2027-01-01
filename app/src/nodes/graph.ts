import { clamp, uid } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import {
  portColors,
  catalog,
  specFor,
  isBoundary,
  dynamicInputs,
  dynamicExtraId,
  operationVisibleInputs,
  MAX_DYNAMIC_INPUTS,
  type NodeKind,
} from './catalog';
import { socketShapeOf } from './schema';
import type { GraphNode, NodeGraph, PortType, SocketShape, Wire } from './types';
import { inferredUnit } from './units';
import { cardHeight, cardWidth } from './layout';

export const MAX_NODES = 768;
const maxInputs = Math.max(32, ...Object.values(catalog).map((spec) => spec.inputs.length));
/** instancePath exists only on editor views into a shared definition, never on saved layers. */
export type GraphLayer = Layer & { nodeGraph: NodeGraph; instancePath?: string };
export const isGraph = (layer?: Layer): layer is GraphLayer => !!layer?.nodeGraph && layer.type === 'group';

export function ancestors(layer: Layer, sc: Scene) {
  const list: Layer[] = [];
  const seen = new Set([layer.id]);
  let id = layer.folder;
  while (id && !seen.has(id)) {
    const parent = sc.layers.find((l) => l.id === id);
    if (!parent || parent.type !== 'group') break;
    list.push(parent);
    seen.add(id);
    id = parent.folder;
  }
  return list;
}
/** Seeds plus every node reachable along wires in one direction:
 * 'up' follows inputs back to their producers, 'down' follows outputs
 * to their consumers. Powers Select linked upstream/downstream. */
export function linkedNodes(g: NodeGraph, ids: string[], dir: 'up' | 'down'): string[] {
  const present = new Set(g.nodes.map((n) => n.id));
  const next = new Map<string, string[]>();
  for (const l of g.links) {
    const [from, to] = dir === 'up' ? [l.to, l.from] : [l.from, l.to];
    const list = next.get(from);
    if (list) list.push(to);
    else next.set(from, [to]);
  }
  const seen = new Set<string>(),
    out: string[] = [],
    queue: string[] = [];
  for (const id of ids)
    if (present.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
      queue.push(id);
    }
  for (let i = 0; i < queue.length; i++)
    for (const id of next.get(queue[i]!) ?? [])
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
        queue.push(id);
      }
  return out;
}

/** Nodes of the same kind (custom-node placements: same definition). */
export function similarNodes(g: NodeGraph, n: GraphNode): string[] {
  const type = n.kind === 'component' ? n.component?.id : undefined;
  return g.nodes
    .filter((t) => t.kind === n.kind && (type === undefined || t.component?.id === type))
    .map((t) => t.id);
}

export function members(sc: Scene, id: string) {
  return sc.layers.filter(
    (l) =>
      l.id !== id && (l.folder === id || (l.folder && ancestors(l, sc).some((parent) => parent.id === id)))
  );
}
export function ownerOf(sc: Scene, id?: string): GraphLayer | undefined {
  const layer = sc.layers.find((l) => l.id === id);
  if (!layer) return;
  return isGraph(layer) ? layer : ancestors(layer, sc).find(isGraph);
}
export function activeGraph(sc: Scene, id?: string, selected?: string) {
  return (
    sc.layers.find((l): l is GraphLayer => l.id === id && isGraph(l)) ??
    ownerOf(sc, selected) ??
    sc.layers.find(isGraph)
  );
}

/** Preserve the stack order and never duplicate a descendant selected with its parent. */
export function withDescendants(sc: Scene, ids: string[]) {
  const selected = new Set(ids);
  return sc.layers.filter((l) => selected.has(l.id) || ancestors(l, sc).some((p) => selected.has(p.id)));
}

/** Stack commands work among siblings. A group moves as a single unit, and
 * moving a member to the front does not lift it out of the group's stack. */
export function arrangeLayers(sc: Scene, ids: string[], direction: string) {
  const selected = new Set(ids);
  const branch = new Map<string, Layer[]>();
  for (const l of sc.layers) {
    const parent = l.folder || '';
    const siblings = branch.get(parent) ?? [];
    siblings.push(l);
    branch.set(parent, siblings);
  }
  const order: Layer[] = [];
  function visit(id: string, moved: boolean) {
    const siblings = branch.get(id);
    if (!siblings) return;
    const picked = (l: Layer) => selected.has(l.id);
    if (!moved && siblings.some(picked)) {
      const reversed = direction === 'back' || direction === 'down';
      if (reversed) siblings.reverse();
      if (direction === 'front' || direction === 'back')
        siblings.sort((a, b) => Number(picked(b)) - Number(picked(a)));
      else
        for (let i = 1; i < siblings.length; i++) {
          if (picked(siblings[i]) && !picked(siblings[i - 1]))
            [siblings[i - 1], siblings[i]] = [siblings[i], siblings[i - 1]];
        }
      if (reversed) siblings.reverse();
    }
    for (const l of siblings) {
      order.push(l);
      visit(l.id, moved || picked(l));
    }
  }
  visit('', false);
  if (order.length === sc.layers.length) sc.layers = order;
}

/** A folder and its subtree always move together. Dropping on a folder inserts
 * into it; dropping on a regular layer inserts directly before that sibling. */
export function moveLayers(sc: Scene, ids: string[], target: Layer, inside = target.type === 'group') {
  const picked = sc.layers.filter(
    (l) => ids.includes(l.id) && !ancestors(l, sc).some((a) => ids.includes(a.id))
  );
  const moving = withDescendants(sc, ids);
  if (!picked.length || moving.includes(target) || (inside && target.type !== 'group')) return false;
  const dest = inside ? target.id : target.folder;
  const rest = sc.layers.filter((l) => !moving.includes(l));
  const index = rest.indexOf(target);
  if (index < 0) return false;
  for (const l of picked) {
    if (dest) l.folder = dest;
    else delete l.folder;
  }
  if (inside) target.open = true;
  rest.splice(index + Number(inside), 0, ...moving);
  sc.layers = rest;
  const owner = ownerOf(sc, dest);
  if (owner) {
    bindFirstMember(sc, owner);
    for (const parent of ancestors(owner, sc)) if (isGraph(parent)) bindFirstMember(sc, parent);
  }
  return true;
}
export type LayerDropZone = 'before' | 'after' | 'into';
export interface LayerDropIntent {
  kind: LayerDropZone;
  id: string;
}

/** Pointer position over a row -> drop intent. On a group row the middle
 * drops into the group (landing as its topmost member), the top edge is
 * before the group and the bottom edge is after its whole subtree; on any
 * other row the top half is before and the bottom half after. */
export function layerDropZone(frac: number, isGroup: boolean): LayerDropZone {
  if (isGroup) return frac <= 0.25 ? 'before' : frac >= 0.75 ? 'after' : 'into';
  return frac < 0.5 ? 'before' : 'after';
}

/** Move picked subtrees to a drop intent: before a row, after a row's whole
 * subtree, or into a group. The new folder follows the pointed-at row, so
 * dropping below a group's last child stays in the group (its bottom),
 * dropping below the group row itself exits it, and dropping above its
 * first child lands at its top -- the pointer position is the position. */
export function dropLayers(sc: Scene, ids: string[], intent: LayerDropIntent) {
  const target = sc.layers.find((l) => l.id === intent.id);
  if (!target) return false;
  const picked = sc.layers.filter(
    (l) => ids.includes(l.id) && !ancestors(l, sc).some((a) => ids.includes(a.id))
  );
  const moving = withDescendants(sc, ids);
  if (!picked.length || moving.includes(target)) return false;
  if (intent.kind === 'into' && target.type !== 'group') return false;
  const dest = intent.kind === 'into' ? target.id : target.folder;
  const rest = sc.layers.filter((l) => !moving.includes(l));
  let index = -1;
  if (intent.kind === 'into') {
    index = rest.indexOf(target) + 1;
    target.open = true;
  } else if (intent.kind === 'before') {
    index = rest.indexOf(target);
  } else {
    const subtree = new Set(
      withDescendants(sc, [target.id])
        .filter((l) => !moving.includes(l))
        .map((l) => l.id)
    );
    for (let i = rest.length - 1; i >= 0; i--) {
      if (subtree.has(rest[i]!.id)) {
        index = i + 1;
        break;
      }
    }
  }
  if (index < 0) return false;
  for (const l of picked) {
    if (dest) l.folder = dest;
    else delete l.folder;
  }
  rest.splice(index, 0, ...moving);
  sc.layers = rest;
  const owner = ownerOf(sc, dest);
  if (owner) {
    bindFirstMember(sc, owner);
    for (const parent of ancestors(owner, sc)) if (isGraph(parent)) bindFirstMember(sc, parent);
  }
  return true;
}
export function bindFirstMember(sc: Scene, owner: GraphLayer) {
  const g = owner.nodeGraph;
  const first = g.nodes.find((n) => n.kind === 'ref');
  if (first && !first.values.layer) first.values.layer = members(sc, owner.id)[0]?.id ?? '';
}

export function createNode(kind: NodeKind, x = 0, y = 0): GraphNode {
  const spec = catalog[kind];
  const values: GraphNode['values'] = {};
  for (const field of [...spec.controls, ...spec.inputs]) {
    if (field.initial !== undefined) values[field.id] = field.initial;
    if ('type' in field && (field.type === 'vec2' || field.type === 'vec3'))
      for (const [i, axis] of ['X', 'Y', 'Z'].entries())
        values[field.id + axis] = field.axes?.[i] ?? 0;
  }
  const created: GraphNode = { id: uid(), kind, x: Math.round(x), y: Math.round(y), values };
  return created;
}
/** Expand a linked layer to the leaves it works on: a group (even nested)
 * contributes its contained members, anything else is itself. */
export function leafLayers(sc: Scene, layer: Layer): Layer[] {
  if (layer.type !== 'group') return [layer];
  return members(sc, layer.id).filter((l) => l.type !== 'group');
}
export const blankGraph = (): NodeGraph => ({ version: 1, nodes: [], links: [] });
export function starterGraph(layer = ''): NodeGraph {
  const ref = createNode('ref', 0, 0),
    add = createNode('math', 290, 102),
    out = createNode('set', 580, 0);
  ref.values.layer = layer;
  return {
    version: 1,
    nodes: [ref, add, out],
    links: [
      { from: ref.id, output: 'layer', to: out.id, input: 'layer' },
      { from: ref.id, output: 'value', to: add.id, input: 'a' },
      { from: add.id, output: 'value', to: out.id, input: 'value' },
    ],
  };
}
// A collider is an inlet, not a new output signal. A Physics Collider chain
// carries restitution/friction; direct paths and member refs use defaults.
const barriers = ['geometry', 'layer', 'force'];
const textFamily = (t: PortType) => t === 'text' || t === 'enum' || t === 'menu';
export const compatible = (a: PortType, b: PortType) =>
  // Wildcard ('any') sockets take the type of whatever connects to them.
  // Bundle sockets link bundle-to-bundle only (Bundle nodes and
  // user-typed custom slots); the unpacking node decides what each
  // carried slot means.
  a === 'any' ||
  b === 'any' ||
  a === b ||
  (textFamily(a) && textFamily(b)) ||
  // Points/table lists parse from text literals, serialize back to text,
  // and a single vec2 wraps as a one-point list. Geometry never flattens
  // silently into points; it has its own sockets.
  (a === 'text' && (b === 'points' || b === 'table')) ||
  (b === 'text' && (a === 'points' || a === 'table')) ||
  (a === 'vec2' && b === 'points') ||
  (b === 'field' && (a === 'boolean' || a === 'value')) ||
  (a === 'collider' && barriers.includes(b)) ||
  (b === 'collider' && barriers.includes(a)) ||
  (['value', 'boolean'].includes(a) && ['value', 'boolean'].includes(b));
/** Encapsule boundary pairs: left-hand nodes own the zone, their partner
 * (linked by values.partner) is the right-hand boundary. A node belongs
 * to a zone when its card overlaps the rectangle spanning the pair
 * (height from the left node's Height setting) — so a card half inside
 * still counts — or when it sits in the zone's wire tree: downstream of
 * the Input half (Input -> node -> node -> ...) or upstream of the
 * Output half, no matter how far it has been moved. Chain membership
 * stops at every boundary node, so results flowing out of the Output
 * half never pull external consumers in. Deleting either boundary
 * deletes both. */
export const zoneLeftKind = (k: GraphNode['kind']) =>
  k === 'closureIn' || k === 'repeatIn' || k === 'forEachIn';
export const zoneRightKind = (k: NodeKind) =>
  k === 'closureOut' || k === 'repeatOut' || k === 'forEachOut';
export const isZoneNode = (n: GraphNode) => zoneLeftKind(n.kind);
export const zonePartner = (g: NodeGraph, n: GraphNode): GraphNode | undefined => {
  const pid = n.values.partner;
  const byId = pid ? g.nodes.find((x) => x.id === String(pid)) : undefined;
  return byId ?? g.nodes.find((x) => String(x.values.partner ?? '') === n.id && x.id !== n.id);
};
export const zoneRect = (g: NodeGraph, zone: GraphNode) => {
  const partner = zonePartner(g, zone);
  const right = partner
    ? partner.x + 210
    : zone.x + Math.max(80, Number(zone.values.zoneW ?? 340) || 340);
  return {
    x: zone.x,
    y: partner ? Math.min(zone.y, partner.y) : zone.y,
    w: Math.max(80, right - zone.x),
    h: Math.max(60, Number(zone.values.zoneH ?? 260) || 260),
  };
};
const zoneEligible = (zone: GraphNode, n: GraphNode) =>
  !(
    n.id === zone.id ||
    zoneLeftKind(n.kind) ||
    zoneRightKind(n.kind) ||
    n.kind === 'closureEval' ||
    n.kind === 'groupInput' ||
    n.kind === 'groupOutput' ||
    n.kind === 'assetInput' ||
    n.kind === 'assetOutput'
  );
/** Any-overlap test: the card counts as inside while any part of it
 * crosses the zone rectangle, not only its top-left corner. */
const overlapsZone = (g: NodeGraph, zone: GraphNode, n: GraphNode) => {
  const r = zoneRect(g, zone);
  return n.x < r.x + r.w && n.x + cardWidth(n) > r.x && n.y < r.y + r.h && n.y + cardHeight(n) > r.y;
};
/** Ids in the zone's wire tree: everything downstream of the Input half
 * plus everything upstream of the Output half, stopping at boundaries. */
const zoneChain = (g: NodeGraph, zone: GraphNode) => {
  const partner = zonePartner(g, zone),
    byId = new Map(g.nodes.map((n) => [n.id, n])),
    ids = new Set<string>();
  const blocked = (n: GraphNode) =>
    zoneLeftKind(n.kind) || zoneRightKind(n.kind) || n.kind === 'closureEval';
  // A chain never claims a node that geometrically sits in another
  // zone: that zone owns it, and wires to it stay boundary crossings.
  const sitsElsewhere = (node: GraphNode) =>
    g.nodes.some(
      (z) => zoneLeftKind(z.kind) && z.id !== zone.id && zoneEligible(z, node) && overlapsZone(g, z, node)
    );
  const walk = (start: string | undefined, dir: 'down' | 'up') => {
    if (!start) return;
    const seen = new Set([start]),
      stack = [start];
    while (stack.length) {
      const id = stack.pop()!;
      for (const l of g.links) {
        const nxt = dir === 'down' ? (l.from === id ? l.to : undefined) : l.to === id ? l.from : undefined;
        if (!nxt || seen.has(nxt)) continue;
        seen.add(nxt);
        const node = byId.get(nxt);
        if (!node || blocked(node) || sitsElsewhere(node)) continue;
        ids.add(nxt);
        stack.push(nxt);
      }
    }
  };
  walk(zone.id, 'down');
  if (partner) walk(partner.id, 'up');
  return ids;
};
export const inZone = (g: NodeGraph, zone: GraphNode, n: GraphNode) =>
  zoneEligible(zone, n) && (overlapsZone(g, zone, n) || zoneChain(g, zone).has(n.id));
export const zoneMembers = (g: NodeGraph, zone: GraphNode) => {
  const chain = zoneChain(g, zone);
  return g.nodes.filter((n) => zoneEligible(zone, n) && (chain.has(n.id) || overlapsZone(g, zone, n)));
};
/** The first zone (in graph order) enclosing a node, if any. */
export const zoneOfNode = (g: NodeGraph, node: GraphNode) =>
  g.nodes.find((z) => zoneLeftKind(z.kind) && inZone(g, z, node));
/** Evaluate Closure nodes mirror the sockets of the closure they select
 * (by Closure Input id): parameter inputs count from the Input half's
 * outputs, result outputs from the Output half's inputs. Runs after every
 * graph edit so the mirror never lags socket additions on either half. */
export const syncClosureEvals = (g: NodeGraph) => {
  for (const ev of g.nodes) {
    if (ev.kind !== 'closureEval') continue;
    const zone = g.nodes.find(
      (n) => n.id === String(ev.values.closureId ?? '') && n.kind === 'closureIn'
    );
    if (!zone) continue;
    const params = Math.max(0, Math.floor(zone.dyn ?? 0) || 0);
    if (params) ev.dyn = params;
    else delete ev.dyn;
    // Adopted types/shapes ride along with the counts, so the mirror
    // sockets look like the closure's own.
    if (zone.dynTypes) ev.dynTypes = [...zone.dynTypes];
    else delete ev.dynTypes;
    if (zone.dynShapes) ev.dynShapes = [...zone.dynShapes];
    else delete ev.dynShapes;
    if (zone.dynTitles) ev.dynTitles = [...zone.dynTitles];
    else delete ev.dynTitles;
    const partner = zonePartner(g, zone);
    ev.values.results = partner ? Math.max(0, Math.floor(partner.dyn ?? 0) || 0) : 0;
    if (partner?.dynTypes) ev.resTypes = [...partner.dynTypes];
    else delete ev.resTypes;
    if (partner?.dynShapes) ev.resShapes = [...partner.dynShapes];
    else delete ev.resShapes;
    if (partner?.dynTitles) ev.resTitles = [...partner.dynTitles];
    else delete ev.resTitles;
  }
};
/** The type a reroute presents: 'bundle' when either end wires to a
 * bundle port (the carrier keeps its own type through the pass-through),
 * otherwise the resolved wire type. */
export function relayDominantType(g: NodeGraph, n: GraphNode): PortType {
  for (const l of g.links) {
    const into = l.to === n.id;
    if (!into && l.from !== n.id) continue;
    const other = g.nodes.find((q) => q.id === (into ? l.from : l.to));
    const p =
      other &&
      specFor(other)[into ? 'outputs' : 'inputs'].find(
        (q) => q.id === (into ? l.output : l.input)
      );
    if (p?.type === 'bundle') return 'bundle';
  }
  return resolvedPortType(g, n.id, 'in', 'in');
}
/** Grow a real socket from a dynamic node's open dotted socket: the new
 * port adopts the type and shape of the wire being connected, so dynamic
 * inputs (and bundle contents) take the look of what they carry.
 * Returns the new port id, or undefined when the node cannot grow on
 * that side — Bundle Output included: its outputs are generated from
 * the bundle (see syncBundleOuts), never added by hand. */
export function growDynamicSocket(
  g: NodeGraph,
  nodeId: string,
  side: 'in' | 'out',
  type: PortType,
  shape?: SocketShape,
  title?: string
) {
  const n = g.nodes.find((x) => x.id === nodeId);
  const meta = n && dynamicInputs[n.kind];
  if (!n || !meta || n.kind === 'bundleOut') return undefined;
  if (!!meta.outputs !== (side === 'out')) return undefined;
  const count = Math.max(0, Math.min(MAX_DYNAMIC_INPUTS, Math.floor(n.dyn ?? 0) || 0));
  if (count >= MAX_DYNAMIC_INPUTS) return undefined;
  n.dyn = count + 1;
  (n.dynTypes ??= [])[count] = type;
  if (shape) (n.dynShapes ??= [])[count] = shape;
  if (title) (n.dynTitles ??= [])[count] = title;
  return dynamicExtraId(meta, count);
}
/** A plain wire onto an existing dynamic extra takes the connected
 * socket's name too — until a name is set (by adoption or the user via
 * Field names), after which it sticks. */
export function adoptExtraTitle(
  g: NodeGraph,
  nodeId: string,
  side: 'in' | 'out',
  portId: string,
  title: string
) {
  const n = g.nodes.find((x) => x.id === nodeId);
  const meta = n && dynamicInputs[n.kind];
  if (!n || !meta || !!meta.outputs !== (side === 'out') || !title) return;
  const count = Math.max(0, Math.min(MAX_DYNAMIC_INPUTS, Math.floor(n.dyn ?? 0) || 0));
  const at = Array.from({ length: count }, (_, i) => dynamicExtraId(meta, i)).indexOf(portId);
  if (at < 0) return;
  (n.dynTitles ??= []);
  if (n.dynTitles[at] == null) n.dynTitles[at] = title;
}
/** Bundle Output generates its outputs from the connected Bundle
 * Input's inputs — one output per packed slot, with that slot's type
 * and shape — mirrored here after every edit. Unwired, the generated
 * set stays behind as plain legacy wildcard outputs so existing wires
 * keep their sockets. */
export function syncBundleOuts(g: NodeGraph) {
  for (const out of g.nodes) {
    if (out.kind !== 'bundleOut') continue;
    const wire = g.links.find((l) => l.to === out.id && l.input === 'bundle');
    const src = wire && g.nodes.find((n) => n.id === wire.from);
    if (src?.kind === 'bundleIn') {
      const ports = specFor(src).inputs;
      out.dynTypes = ports.map((p) => p.type);
      out.dynShapes = ports.map((p) => socketShapeOf(p));
      out.dynTitles = ports.map((p) => p.title);
      // A shrunk bundle retires its last outputs; drop wires that
      // pointed at them rather than leaving them hanging.
      g.links = g.links.filter((l) => {
        if (l.from !== out.id) return true;
        const m = /^out(\d+)$/.exec(l.output);
        return !m || Number(m[1]) <= ports.length;
      });
    } else if (out.dynTypes) {
      out.dyn = Math.min(MAX_DYNAMIC_INPUTS, out.dynTypes.length);
      if (!out.dyn) delete out.dyn;
      delete out.dynTypes;
      delete out.dynShapes;
      delete out.dynTitles;
    }
  }
}
/** Drop wires into inputs the selected operation hides (see
 * operationVisibleInputs): the sockets are gone from the spec, so their
 * wires would dangle. Stored values and keyframes are kept. Runs after
 * every edit and at load, so projects saved with a wired B under Sine
 * open clean. */
export function syncOperationInputs(g: NodeGraph) {
  const hidden = new Map<string, Set<string>>();
  for (const n of g.nodes) {
    const visible = operationVisibleInputs(n);
    if (!visible) continue;
    // allInputs = the kind's full catalog input list
    const keep = new Set(visible);
    for (const p of catalog[n.kind]?.inputs ?? [])
      if (!keep.has(p.id)) {
        if (!hidden.has(n.id)) hidden.set(n.id, new Set());
        hidden.get(n.id)!.add(p.id);
      }
  }
  if (!hidden.size) return;
  g.links = g.links.filter((l) => !hidden.get(l.to)?.has(l.input));
}
/** The effective type of a wildcard/bundle socket for display: follow the
 * wire (through bundle carriers if needed) to the first concrete port
 * type. Unconnected wildcards report their own type. */
export const resolvedPortType = (
  g: NodeGraph,
  nodeId: string,
  portId: string,
  side: 'in' | 'out',
  seen: Set<string> = new Set()
): PortType => {
  const node = g.nodes.find((n) => n.id === nodeId);
  const port = node && specFor(node)[side === 'in' ? 'inputs' : 'outputs'].find((p) => p.id === portId);
  if (!node || !port) return 'value';
  if (port.type !== 'any' && port.type !== 'bundle') return port.type;
  const key = `${side}:${nodeId}:${portId}`;
  if (seen.has(key)) return port.type;
  seen.add(key);
  const wire =
    side === 'in'
      ? g.links.find((l) => l.to === nodeId && l.input === portId)
      : g.links.find((l) => l.from === nodeId && l.output === portId);
  if (!wire) return port.type;
  const otherId = side === 'in' ? wire.from : wire.to;
  const otherPortId = side === 'in' ? wire.output : wire.input;
  const other = g.nodes.find((n) => n.id === otherId);
  const otherPort =
    other && specFor(other)[side === 'in' ? 'outputs' : 'inputs'].find((p) => p.id === otherPortId);
  if (!other || !otherPort) return port.type;
  if (otherPort.type !== 'any' && otherPort.type !== 'bundle') return otherPort.type;
  // Both ends are wild carriers: step through the far node to its wild
  // ports on the opposite side (Bundle Output's outputs, Bundle Input's
  // inputs, zone echoes) and take the first concrete type found.
  for (const p of specFor(other)[side === 'in' ? 'inputs' : 'outputs']) {
    if (p.type !== 'any' && p.type !== 'bundle') continue;
    const t = resolvedPortType(g, otherId, p.id, side, seen);
    if (t !== p.type) return t;
  }
  // A bundle carrier also previews its content: fall back to this node's
  // own opposite-side wild ports (Bundle Input's inputs, for instance).
  if (port.type === 'bundle')
    for (const p of specFor(node)[side === 'in' ? 'outputs' : 'inputs']) {
      if (p.type !== 'any' && p.type !== 'bundle') continue;
      const t = resolvedPortType(g, nodeId, p.id, side === 'in' ? 'out' : 'in', seen);
      if (t !== p.type) return t;
    }
  return port.type;
};
export const MAX_PINS = 32;
export function connectionIssue(graph: NodeGraph, wire: Wire) {
  const a = graph.nodes.find((n) => n.id === wire.from),
    b = graph.nodes.find((n) => n.id === wire.to);
  if (!a || !b) return 'This node no longer exists';
  const out = specFor(a).outputs.find((p) => p.id === wire.output);
  const input = specFor(b).inputs.find((p) => p.id === wire.input);
  if (!out || !input) return 'Unknown socket';
  if (!compatible(out.type, input.type)) return `Cannot connect ${out.type} to ${input.type}`;
  // Zone boundary wires are compile-time expansion, not runtime flow:
  // enclosed nodes may only talk to their own zone's sockets, and the
  // echo/result pair must not read as a cycle.
  const memberZone = new Map<string, string>();
  for (const n of graph.nodes) {
    const z = zoneOfNode(graph, n);
    if (z) memberZone.set(n.id, z.id);
  }
  const crossZone =
    'This wire crosses a zone boundary — route it through the zone’s parameter and result sockets';
  // A zone's boundary ends are its Input node and its Output partner.
  const zoneEnds = new Map<string, string>();
  for (const n of graph.nodes)
    if (zoneLeftKind(n.kind)) {
      zoneEnds.set(n.id, n.id);
      const partner = zonePartner(graph, n);
      if (partner) zoneEnds.set(partner.id, n.id);
    }
  const za = memberZone.get(a.id),
    zb = memberZone.get(b.id);
  // Wires between a zone member and the outside world are welcome —
  // expansion supplies/consumes them directly, and a node wired into
  // the zone's tree joins the zone (see zoneChain). What still crosses
  // a boundary is member-to-member between two zones, and member to
  // another zone's boundary ends: leave through your own Output half
  // and enter through the other's Input half instead. (The reverse —
  // a boundary end feeding a member — is fine: copies are supplied
  // straight from the boundary node, which always survives expansion.)
  if (za && zb && za !== zb) return crossZone;
  if (za && zoneEnds.get(b.id) && zoneEnds.get(b.id) !== za) return crossZone;
  const boundary = (l: Wire) =>
    (memberZone.has(l.from) && zoneEnds.get(l.to) === memberZone.get(l.from)) ||
    (memberZone.has(l.to) && zoneEnds.get(l.from) === memberZone.get(l.to));
  const seen = new Set<string>(),
    next = [wire.to];
  while (next.length) {
    const id = next.pop()!;
    if (id === wire.from) return 'That connection would create a cycle';
    if (seen.has(id)) continue;
    seen.add(id);
    for (const l of graph.links) if (l.from === id && !boundary(l)) next.push(l.to);
  }
}
export function connect(graph: NodeGraph, wire: Wire) {
  const problem = connectionIssue(graph, wire);
  if (problem) return problem;
  graph.links = graph.links.filter((l) => l.to !== wire.to || l.input !== wire.input);
  graph.links.push(wire);
}
/** Drop wires a move left hanging: result wires into an Output half from
 * nodes that are no longer members (expansion would silently drop
 * them), member-to-member wires between two zones, and member wires to
 * another zone's boundary ends. Chain members keep their wires no
 * matter how far they moved. Runs after every node move commit. */
export function pruneZoneWires(graph: NodeGraph) {
  const memberZone = new Map<string, string>();
  for (const n of graph.nodes) {
    const z = zoneOfNode(graph, n);
    if (z) memberZone.set(n.id, z.id);
  }
  const zoneEnds = new Map<string, string>();
  for (const n of graph.nodes)
    if (zoneLeftKind(n.kind)) {
      zoneEnds.set(n.id, n.id);
      const partner = zonePartner(graph, n);
      if (partner) zoneEnds.set(partner.id, n.id);
    }
  const sinkRe = (kind: GraphNode['kind']) =>
    kind === 'closureOut'
      ? /^in\d+$/
      : kind === 'repeatOut'
        ? /^to\d+$/
        : kind === 'forEachOut'
          ? /^generated$/
          : null;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  graph.links = graph.links.filter((l) => {
    const fromZone = memberZone.get(l.from),
      toZone = memberZone.get(l.to);
    if (fromZone && toZone && fromZone !== toZone) return false;
    if (fromZone && zoneEnds.get(l.to) && zoneEnds.get(l.to) !== fromZone) return false;
    const tgt = byId.get(l.to),
      re = tgt && zoneRightKind(tgt.kind) ? sinkRe(tgt.kind) : null;
    if (re && re.test(l.input) && memberZone.get(l.from) !== zoneEnds.get(l.to)) return false;
    return true;
  });
}
export function removeNodes(graph: NodeGraph, ids: string[]) {
  const protectedIds = new Set(graph.nodes.filter(isBoundary).map((n) => n.id));
  ids = ids.filter((k) => !protectedIds.has(k));
  // Encapsules are paired boundary nodes: removing either side removes both.
  const paired = new Set(ids);
  for (const n of graph.nodes) {
    const pid = n.values.partner;
    if (pid && paired.has(n.id)) paired.add(String(pid));
    if (pid && paired.has(String(pid))) paired.add(n.id);
  }
  ids = [...paired].filter((k) => !protectedIds.has(k));
  if (graph.frames)
    graph.frames = graph.frames
      .map((f) => ({ ...f, members: f.members.filter((k) => !ids.includes(k)) }))
      .filter((f) => f.members.length);
  for (const a of graph.notes || []) if (a.anchor && ids.includes(a.anchor)) delete a.anchor;
  graph.nodes = graph.nodes.filter((n) => !ids.includes(n.id));
  graph.links = graph.links.filter((l) => !ids.includes(l.from) && !ids.includes(l.to));
}
export function validateGraph(g: NodeGraph) {
  const fail = () => {
    throw Error('Invalid node graph');
  };
  if (
    !g ||
    g.version !== 1 ||
    !Array.isArray(g.nodes) ||
    !Array.isArray(g.links) ||
    g.nodes.length > MAX_NODES + 2 ||
    g.links.length > g.nodes.length * maxInputs
  )
    fail();
  if (g.disabled !== undefined && typeof g.disabled !== 'boolean') fail();
  const ids = new Set<string>();
  const sides = new Set<string>();
  for (const n of g.nodes) {
    if (
      !n ||
      typeof n.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(n.id) ||
      ids.has(n.id) ||
      typeof n.kind !== 'string' ||
      !Object.hasOwn(catalog, n.kind) ||
      !n.values ||
      typeof n.values !== 'object' ||
      Array.isArray(n.values)
    )
      fail();
    if (isBoundary(n)) {
      if (
        sides.has(n.kind) ||
        n.muted ||
        n.label ||
        !Array.isArray(n.slots) ||
        n.slots.length > 32 ||
        Object.keys(n.values).length
      )
        fail();
      sides.add(n.kind);
    } else if (n.kind === 'assetInput') {
      // Asset property sockets mirror the owning asset's definitions; their
      // ids are property keys and titles/values stay user data.
      if (
        !Array.isArray(n.slots) ||
        n.slots.length > 48 ||
        new Set(n.slots.map((p) => p?.id)).size !== n.slots.length ||
        n.slots.some(
          (p) =>
            !p ||
            !safeKey(p.id) ||
            typeof p.title !== 'string' ||
            !p.title ||
            p.title.length > 64 ||
            !Object.hasOwn(portColors, p.type) ||
            (p.initial !== undefined && typeof p.initial !== 'number' && typeof p.initial !== 'string') ||
            (typeof p.initial === 'number' && !Number.isFinite(p.initial)) ||
            (p.range !== undefined &&
              (!Array.isArray(p.range) || p.range.length !== 3 || !Number.isFinite(p.range[0]) || !Number.isFinite(p.range[1])))
        ) ||
        Object.keys(n.values).some((k) => !(n.slots ?? []).some((p) => p.id === k))
      )
        fail();
    } else if (n.slots !== undefined) fail();
    if (
      n.dyn !== undefined &&
      (!dynamicInputs[n.kind] || !Number.isInteger(n.dyn) || n.dyn < 0 || n.dyn > MAX_DYNAMIC_INPUTS)
    )
      fail();
    if (n.lane !== undefined && !['Geometry', 'Compositing', 'Material', 'Audio'].includes(n.lane)) fail();
    if (
      n.pipe !== undefined &&
      (n.kind !== 'relay' || typeof n.pipe !== 'string' || !Object.hasOwn(portColors, n.pipe))
    )
      fail();
    if (
      n.kind === 'component'
        ? !n.component ||
          !safeKey(n.component.id) ||
          !Array.isArray(n.component.inputs) ||
          !Array.isArray(n.component.outputs)
        : n.component !== undefined
    )
      fail();
    if (
      n.clipFx &&
      ![n.clipFx.layer, n.clipFx.unit].every((x) => typeof x === 'string' && /^[a-zA-Z\d_-]{1,64}$/.test(x))
    )
      fail();
    ids.add(n.id);
    for (const v of [n.x, n.y]) if (!Number.isFinite(v) || Math.abs(v) > 1e7) fail();
    if (n.label !== undefined && (typeof n.label !== 'string' || n.label.length > 512)) fail();
    if ([n.collapsed, n.muted].some((x) => x !== undefined && typeof x !== 'boolean')) fail();
    if (
      n.secClosed !== undefined &&
      (!Array.isArray(n.secClosed) ||
        n.secClosed.length > 64 ||
        n.secClosed.some((x) => typeof x !== 'string' || x.length > 32 || !x.trim()))
    )
      fail();
    if (
      n.pins !== undefined &&
      (n.kind !== 'cloth' ||
        !Array.isArray(n.pins) ||
        n.pins.length > MAX_PINS ||
        !n.pins.every(
          (p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
        ))
    )
      fail();
    const spec = specFor(n);
    // Operations hide the inputs they do not read; their stored values
    // and keyframes remain legal (only their wires are pruned).
    const allInputs =
      operationVisibleInputs(n) && catalog[n.kind] ? catalog[n.kind].inputs : spec.inputs;
    const allowed = new Set<string>([...spec.controls, ...allInputs].map((c) => c.id));
    const unitKeys = new Set<string>();
    for (const p of allInputs) {
      if (p.type === 'vec2' || p.type === 'vec3')
        for (const axis of ['X', 'Y', 'Z']) allowed.add(p.id + axis);
      // Per-node display-unit choices (<id>Unit) for numeric ports that carry
      // a unit (authored or inferred). Stored values stay canonical.
      if (['value', 'field', 'vec2', 'vec3'].includes(p.type) && inferredUnit(p)) {
        allowed.add(p.id + 'Unit');
        unitKeys.add(p.id + 'Unit');
      }
    }
    for (const [key, v] of Object.entries(n.values)) {
      if (!allowed.has(key) || (typeof v === 'string' ? v.length > 4096 : !Number.isFinite(v))) fail();
      if (unitKeys.has(key) && (typeof v !== 'string' || v.length > 24)) fail();
      if (typeof v === 'string' && ['constructor', 'prototype', '__proto__'].includes(v)) fail();
    }
    for (const c of spec.controls) {
      const v = n.values[c.id];
      if (v !== undefined && (typeof v !== 'string' || (c.options && !c.options.includes(v)))) fail();
    }
    if (n.keys !== undefined) {
      if (!n.keys || typeof n.keys !== 'object' || Array.isArray(n.keys)) fail();
      for (const [k, list] of Object.entries(n.keys)) {
        const port = allInputs.find((p) => p.id === k);
        if (
          !port ||
          !['value', 'boolean', 'field'].includes(port.type) ||
          !Array.isArray(list) ||
          !list.length ||
          list.length > 512 ||
          list.some(
            (q, i) =>
              !q ||
              !Number.isInteger(q.f) ||
              q.f < 0 ||
              q.f > 1e6 ||
              !Number.isFinite(q.v) ||
              (i > 0 && q.f <= list[i - 1]!.f)
          )
        )
          fail();
      }
    }
    for (const input of allInputs) {
      const v = n.values[input.id];
      if (input.type === 'vec2' || input.type === 'vec3') {
        for (const axis of input.type === 'vec2' ? ['X', 'Y'] : ['X', 'Y', 'Z']) {
          const av = n.values[input.id + axis];
          if (av !== undefined && !Number.isFinite(av)) fail();
        }
        continue;
      }
      if (v === undefined) continue;
      if (
        input.type === 'color' ||
        input.type === 'layer' ||
        input.type === 'text' ||
        input.type === 'enum' ||
        input.type === 'menu' ||
        input.type === 'collection' ||
        input.type === 'list' ||
        input.type === 'points' ||
        input.type === 'table'
      ) {
        if (typeof v !== 'string' || (input.type === 'color' && !/^#[a-f0-9]{6}$/i.test(v))) fail();
        if (
          (input.type === 'enum' || input.type === 'menu') &&
          input.options?.length &&
          !(input.initial !== undefined && input.options.includes(String(input.initial))) &&
          !input.options.includes(String(v))
        )
          fail();
      } else if (!Number.isFinite(v) || !['boolean', 'value', 'field'].includes(input.type)) fail();
    }
    if (
      n.samples !== undefined &&
      (!Array.isArray(n.samples) || n.samples.length > 36000 || !n.samples.every(Number.isFinite))
    )
      fail();
  }
  if (sides.size === 1 || g.nodes.length - sides.size > MAX_NODES) fail();
  validateBoard(g, ids);
  // Definitions can be shared by many large graphs. Check the whole DAG
  // once instead of running an incremental reachability test per cable.
  const types = new Map(g.nodes.map((n) => [n.id, specFor(n)]));
  const inputs = new Set<string>(),
    next = new Map<string, string[]>(),
    degree = new Map<string, number>();
  for (const w of g.links) {
    if (!w) fail();
    const a = types.get(w.from)?.outputs.find((p) => p.id === w.output),
      b = types.get(w.to)?.inputs.find((p) => p.id === w.input);
    if (!a || !b || !compatible(a.type, b.type)) fail();
    const dest = w.to + ':' + w.input;
    if (inputs.has(dest)) fail();
    inputs.add(dest);
    degree.set(w.to, (degree.get(w.to) ?? 0) + 1);
    if (!next.has(w.from)) next.set(w.from, []);
    next.get(w.from)!.push(w.to);
  }
  const order = [...ids].filter((k) => !degree.has(k));
  for (const id of order)
    for (const child of next.get(id) ?? []) {
      const d = degree.get(child)! - 1;
      degree.set(child, d);
      if (!d) order.push(child);
    }
  if (order.length !== ids.size) fail();
}

export const bounded = (n: number, fallback = 0) => (Number.isFinite(n) ? clamp(n, -1e7, 1e7) : fallback);

/** Early v1 cloth nodes owned the size. Move those values AND their wires to
 * an editable Rectangle before validating against the new socket schema. */
export function loadGraph(g: NodeGraph) {
  if (
    !g ||
    !Array.isArray(g.nodes) ||
    !Array.isArray(g.links) ||
    g.nodes.length > MAX_NODES + 2 ||
    g.links.length > (MAX_NODES + 2) * maxInputs
  )
    throw Error('Invalid node graph');
  for (const cloth of g.nodes.slice()) {
    if (cloth?.kind !== 'cloth' || !cloth.values || typeof cloth.values !== 'object') continue;
    const wires = g.links.filter((w) => w?.to === cloth.id && (w.input === 'width' || w.input === 'height'));
    const { width = 380, height = 210 } = cloth.values;
    if (!('width' in cloth.values || 'height' in cloth.values || wires.length)) continue;
    if (
      !Number.isFinite(cloth.x) ||
      !Number.isFinite(cloth.y) ||
      Math.max(Math.abs(cloth.x), Math.abs(cloth.y)) > 1e7 ||
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      g.links.some((w) => w?.to === cloth.id && w.input === 'geometry')
    )
      throw Error('Invalid legacy cloth');
    delete cloth.values.width;
    delete cloth.values.height;
    if (!wires.length && width === 380 && height === 210) continue;
    const rect = createNode('rectangle', cloth.x - 270, cloth.y);
    rect.values.width = clamp(Math.abs(width), 1, 16000);
    rect.values.height = clamp(Math.abs(height), 1, 16000);
    while (g.nodes.some((n) => n && Math.abs(n.x - rect.x) < 230 && Math.abs(n.y - rect.y) < 530))
      rect.y += 540;
    for (const w of wires) w.to = rect.id;
    g.nodes.push(rect);
    g.links.push({ from: rect.id, output: 'geometry', to: cloth.id, input: 'geometry' });
  }
  syncOperationInputs(g);
  validateGraph(g);
}

export const safeKey = (id: unknown) =>
  typeof id === 'string' &&
  /^[a-zA-Z0-9_-]{1,64}$/.test(id) &&
  !['__proto__', 'constructor', 'prototype'].includes(id);
export const maxFrames = 128,
  maxMarks = 128,
  maxNotes = 300;
function validateBoard(g: NodeGraph, ids: Set<string>) {
  const keys = new Set<string>();
  const finite = (v: number) => Number.isFinite(v) && Math.abs(v) <= 1e7;
  const named = (s: string, l = 64) => typeof s === 'string' && s.length <= l;
  const item = (a: { id: string; color: string }) => {
    if (
      !a ||
      !safeKey(a.id) ||
      keys.has(a.id) ||
      typeof a.color !== 'string' ||
      !/^#[a-f\d]{6}$/i.test(a.color)
    )
      return false;
    keys.add(a.id);
    return true;
  };
  const fail = () => {
    throw Error('Invalid graph annotation, marker or group');
  };
  const seen = new Set<string>();
  if (g.frames !== undefined) {
    if (!Array.isArray(g.frames) || g.frames.length > maxFrames) fail();
    for (const a of g.frames) {
      if (
        !item(a) ||
        !named(a.title) ||
        !Array.isArray(a.members) ||
        !a.members.length ||
        a.members.length > MAX_NODES ||
        (a.folded !== undefined && typeof a.folded !== 'boolean')
      )
        fail();
      for (const id of a.members) {
        if (seen.has(id) || !ids.has(id)) fail();
        seen.add(id);
      }
    }
  }
  if (
    g.guides !== undefined &&
    (!Array.isArray(g.guides) ||
      g.guides.length > maxMarks ||
      g.guides.some(
        (m) =>
          !item(m) || !named(m.title) || !['X', 'Y', 'XY', 'FX', 'FY', 'FXY'].includes(m.axis) || !finite(m.x) || !finite(m.y)
          || (m.x2 !== undefined && !finite(m.x2))
          || (m.y2 !== undefined && !finite(m.y2))
      ))
  )
    fail();
  if (g.notes !== undefined) {
    if (!Array.isArray(g.notes) || g.notes.length > maxNotes) fail();
    for (const a of g.notes)
      if (
        !item(a) ||
        !named(a.text, 2000) ||
        !finite(a.x) ||
        !finite(a.y) ||
        !finite(a.width) ||
        a.width < 1 ||
        a.width > 1000 ||
        (a.anchor !== undefined && !ids.has(a.anchor)) ||
        (a.ink !== undefined &&
          (!Array.isArray(a.ink) ||
            a.ink.length < 2 ||
            a.ink.length > 1500 ||
            a.ink.some((p) => !Array.isArray(p) || p.length !== 2 || !p.every(finite))))
      )
        fail();
  }
}
