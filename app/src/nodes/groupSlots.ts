import { clamp, uid } from '@/model/math';
import { isBoundary, portColors, specFor } from './catalog';
import { socketShapes } from './schema';
import { compatible, connect, createNode, safeKey } from './graph';
import { cardHeight, cardWidth, WIDTH } from './layout';
import type { GraphNode, NodeGraph, NodeType, Port, PortType, Setting, SlotKind, Wire } from './types';

export const ends = ['inputs', 'outputs'] as const;
export type End = (typeof ends)[number];
export const portLimit = 32;
export const boundarySide = (n: GraphNode): End => (n.kind === 'groupInput' ? 'inputs' : 'outputs');
export const boundaryKind = (side: End) => (side === 'inputs' ? 'groupInput' : 'groupOutput');
export const slotNames: Record<PortType, string> = {
  value: 'Value',
  boolean: 'Boolean',
  color: 'Color',
  text: 'Text',
  field: 'Field',
  layer: 'Layer',
  geometry: 'Geometry',
  image: 'Image',
  audio: 'Audio',
  surface: 'Surface',
  space: '3D Scene',
  rig: 'Rig',
  force: 'Force',
  collider: 'Collider',
  fluid: 'Fluid',
  volume: 'Volume',
  points: 'Points',
  table: 'Table',
  vec2: 'Vector XY',
  vec3: 'Vector XYZ',
  enum: 'Enum',
  menu: 'Menu',
  collection: 'Collection',
  list: 'List',
  bundle: 'Bundle',
  closure: 'Closure',
  any: 'Any',
};
export const slotKindNames: Record<SlotKind, string> = {
  float: 'Float',
  integer: 'Integer',
  string: 'String',
  enum: 'Enum',
  menu: 'Menu',
  collection: 'Collection',
  list: 'List',
  layerGroup: 'Layer group',
  vec2: 'Vector XY',
  vec3: 'Vector XYZ',
};
/** The wire type each slot flavour rides on. */
export const slotKindType: Record<SlotKind, PortType> = {
  float: 'value',
  integer: 'value',
  string: 'text',
  enum: 'enum',
  menu: 'menu',
  collection: 'collection',
  list: 'list',
  layerGroup: 'layer',
  vec2: 'vec2',
  vec3: 'vec3',
};
export const slotKinds: NonNullable<Port['slot']>[] = [
  'float',
  'integer',
  'string',
  'enum',
  'menu',
  'collection',
  'list',
  'layerGroup',
  'vec2',
  'vec3',
];
const defaults: Partial<Record<PortType, Setting>> = {
  value: 0,
  boolean: 0,
  color: '#ffffff',
  text: '',
  field: 0,
  layer: '',
  enum: '',
  menu: '',
  collection: '',
  list: '',
  points: '',
  table: '',
};
export const isTitle = (s: unknown, max = 64): s is string =>
  typeof s === 'string' && s.length <= max && !!s.trim();
export function terminal(g: NodeGraph, side: End) {
  const n = g.nodes.find((n) => n.kind === boundaryKind(side));
  if (!n) throw Error('A group needs one Group Input and one Group Output');
  return n;
}
/** Leave room for a frame and its wiring gutters. These are real, movable cards,
 * not a fixed overlay. Only grouping and the one-time v1 upgrade position them. */
export function addTerminals(t: NodeType) {
  const nodes = t.body.nodes;
  if (nodes.some(isBoundary)) throw Error('This group already has an interface');
  const left = nodes.length ? Math.min(...nodes.map((n) => n.x)) : 0,
    right = nodes.length ? Math.max(...nodes.map((n) => n.x + cardWidth(n))) : WIDTH,
    y = nodes.length
      ? (Math.min(...nodes.map((n) => n.y)) + Math.max(...nodes.map((n) => n.y + cardHeight(n)))) / 2
      : 80;
  for (const side of ends) {
    const n = createNode(boundaryKind(side));
    n.slots = t[side];
    n.x = clamp(Math.round(side === 'inputs' ? left - WIDTH - 100 : right + 100), -1e7, 1e7);
    n.y = clamp(Math.round(y - cardHeight(n) / 2), -1e7, 1e7);
    nodes.push(n);
  }
}
/** The group and its placements must agree on the keys even when a socket is
 * disconnected. Stored card mirrors are disposable; always bind by definition. */
export function bindSlots(t: NodeType) {
  if (t.version !== 2) throw Error('Unknown group format');
  const seen = new Set<string>();
  for (const side of ends) {
    const slots = t[side];
    if (!Array.isArray(slots) || slots.length > portLimit)
      throw Error(`Use up to ${portLimit} ${side} per group`);
    for (const p of slots) {
      if (
        !p ||
        !safeKey(p.id) ||
        seen.has(p.id) ||
        !isTitle(p.title) ||
        typeof p.type !== 'string' ||
        !Object.hasOwn(portColors, p.type)
      )
        throw Error('Invalid group slot');
      seen.add(p.id);
      if (p.optional !== undefined && typeof p.optional !== 'boolean') throw Error('Invalid group slot');
      if (
        p.range !== undefined &&
        (!Array.isArray(p.range) ||
          p.range.length !== 3 ||
          !Number.isFinite(p.range[0]) ||
          !Number.isFinite(p.range[1]) ||
          typeof p.range[2] !== 'boolean')
      )
        throw Error('Invalid group range');
      if (p.slot !== undefined && !slotKinds.includes(p.slot)) throw Error('Invalid group slot');
      if (p.slot !== undefined && slotKindType[p.slot] !== p.type) throw Error('Invalid group slot');
      if (p.unit !== undefined && (typeof p.unit !== 'string' || p.unit.length > 24))
        throw Error('Invalid group slot');
      if (p.section !== undefined && (typeof p.section !== 'string' || p.section.length > 32))
        throw Error('Invalid group slot');
      if (
        p.options !== undefined &&
        (!Array.isArray(p.options) ||
          p.options.length > 64 ||
          p.options.some((o) => typeof o !== 'string' || !o.length || o.length > 128) ||
          new Set(p.options).size !== p.options.length)
      )
        throw Error('Invalid group slot');
      if ((p.type === 'enum' || p.type === 'menu') && !p.options?.length) throw Error('Invalid group slot');
      if (p.axes !== undefined && (!Array.isArray(p.axes) || p.axes.length > 3 || p.axes.some((a) => !Number.isFinite(a))))
        throw Error('Invalid group slot');
      if (p.description !== undefined && (typeof p.description !== 'string' || p.description.length > 256))
        throw Error('Invalid group slot');
      if (p.step !== undefined && (!Number.isFinite(p.step) || p.step <= 0 || p.step > 1e7))
        throw Error('Invalid group slot');
      if (p.shape !== undefined && !socketShapes.includes(p.shape)) throw Error('Invalid group slot');
      if (
        p.defaultAttribute !== undefined &&
        (typeof p.defaultAttribute !== 'string' ||
          !/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(p.defaultAttribute))
      )
        throw Error('Invalid group slot');
      const v = p.initial;
      if (
        v !== undefined &&
        (side === 'outputs' ||
          !Object.hasOwn(defaults, p.type) ||
          (typeof defaults[p.type] === 'number'
            ? !Number.isFinite(v)
            : typeof v !== 'string' ||
              v.length > 4096 ||
              ['constructor', 'prototype', '__proto__'].includes(v) ||
              ((p.type === 'enum' || p.type === 'menu') && !!p.options?.length && !p.options.includes(v as string)) ||
              (p.type === 'color' && !/^#[\da-f]{6}$/i.test(v))))
      )
        throw Error(`Check the default for “${p.title}”`);
    }
    terminal(t.body, side).slots = slots;
  }
}
export function freshName(ports: Port[], proposed: string) {
  const name = proposed.trim().slice(0, 64) || 'Slot';
  const taken = new Set(ports.map((p) => p.title));
  let title = name,
    i = 2;
  while (taken.has(title)) title = `${name.slice(0, 58)} ${i++}`;
  return title;
}
export function inferredPort(n: GraphNode, p: Port, side: End, list: Port[]): Port {
  const slot: Port = {
    id: 'p' + uid(),
    title: freshName(list, p.title),
    type: p.type,
    ...(p.slot ? { slot: p.slot } : {}),
    ...(p.unit ? { unit: p.unit } : {}),
    ...(p.section ? { section: p.section } : {}),
    ...(p.options ? { options: [...p.options] } : {}),
    ...(p.axes ? { axes: [...p.axes] } : {}),
    ...(p.shape ? { shape: p.shape } : {}),
    ...(p.description ? { description: p.description } : {}),
    ...(p.step !== undefined ? { step: p.step } : {}),
    ...(p.defaultAttribute ? { defaultAttribute: p.defaultAttribute } : {}),
  };
  if (side === 'inputs') {
    const initial = n.values[p.id] ?? p.initial;
    // Frame/time and other implicit sources must retain their native defaults.
    if (initial !== undefined) slot.initial = initial;
    if (p.optional) slot.optional = true;
    if (p.range) slot.range = p.range;
  }
  return slot;
}
export function slotWire(t: NodeType, side: End, slot: string, node: string, port: string): Wire {
  const id = terminal(t.body, side).id;
  return side === 'inputs'
    ? { from: id, output: slot, to: node, input: port }
    : { from: node, output: port, to: id, input: slot };
}
export function appendSlot(t: NodeType, side: End, type: PortType, slot?: Port['slot'], options?: string[]) {
  if (t[side].length >= portLimit) throw Error(`Use up to ${portLimit} ${side} per group`);
  const p: Port = {
    id: 'p' + uid(),
    title: freshName(t[side], slot ? slotKindNames[slot] : slotNames[type]),
    type,
    ...(slot ? { slot } : {}),
    ...((type === 'enum' || type === 'menu')
      ? { options: options?.length ? [...options] : ['Option 1', 'Option 2'] }
      : {}),
    ...((type === 'vec2' || type === 'vec3') ? { axes: type === 'vec2' ? [0, 0] : [0, 0, 0] } : {}),
  };
  if (side === 'inputs' && defaults[type] !== undefined)
    p.initial = (type === 'enum' || type === 'menu') ? p.options![0] : defaults[type];
  t[side].push(p);
  terminal(t.body, side).slots = t[side];
  return p;
}
/** Dropping on the open circle both creates and wires a socket, as one edit.
 * An occupied input is replaced exactly like a normal cable operation. */
export function exposeSlot(t: NodeType, side: End, id: string, key: string) {
  if (t[side].length >= portLimit) throw Error(`Use up to ${portLimit} ${side} per group`);
  const n = t.body.nodes.find((n) => n.id === id);
  const pin = n && specFor(n)[side].find((p) => p.id === key);
  if (!n || !pin) throw Error('Drag an input to Group Input or an output to Group Output');
  const slot = inferredPort(n, pin, side, t[side]);
  t[side].push(slot);
  terminal(t.body, side).slots = t[side];
  const issue = connect(t.body, slotWire(t, side, slot.id, id, key));
  if (issue) {
    t[side].pop();
    throw Error(issue);
  }
  return slot;
}
export function removeSlot(t: NodeType, side: End, id: string) {
  const n = terminal(t.body, side);
  t.body.links = t.body.links.filter((w) =>
    side === 'inputs' ? w.from !== n.id || w.output !== id : w.to !== n.id || w.input !== id
  );
  t[side] = t[side].filter((p) => p.id !== id);
  n.slots = t[side];
}
/** Flavours a port type can carry beyond its plain wire meaning. */
export const slotFlavours: Partial<Record<PortType, [string, string][]>> = {
  value: [
    ['', 'Plain value'],
    ['float', 'Float'],
    ['integer', 'Integer'],
  ],
  text: [
    ['', 'Plain text'],
    ['string', 'String'],
  ],
  layer: [
    ['', 'Plain layer'],
    ['layerGroup', 'Layer group'],
  ],
};
/** Retyping must not silently sever a cable or reinterpret an override. */
export function typeConflict(t: NodeType, side: End, id: string, type: PortType, graphs: NodeGraph[]) {
  const input = side === 'inputs';
  function conflicts(g: NodeGraph, n: GraphNode, out: boolean) {
    return g.links.some((w) => {
      if (out ? w.from !== n.id || w.output !== id : w.to !== n.id || w.input !== id) return false;
      const other = g.nodes.find((n) => n.id === (out ? w.to : w.from));
      const p =
        other &&
        (out
          ? specFor(other).inputs.find((p) => p.id === w.input)
          : specFor(other).outputs.find((p) => p.id === w.output));
      return !p || !(out ? compatible(type, p.type) : compatible(p.type, type));
    });
  }
  if (conflicts(t.body, terminal(t.body, side), input))
    return 'Disconnect incompatible wires inside the group first';
  for (const g of graphs)
    for (const n of g.nodes)
      if (n.component?.id === t.id) {
        if (conflicts(g, n, !input)) return 'Disconnect incompatible wires on the linked instances first';
        if (input && n.values[id] !== undefined) return 'Reset the input override on linked instances first';
      }
}
export function retypeSlot(slot: Port, side: End, type: PortType, kind?: SlotKind) {
  slot.type = type;
  delete slot.range;
  delete slot.optional;
  delete slot.initial;
  delete slot.options;
  delete slot.axes;
  delete slot.slot;
  if (kind) slot.slot = kind;
  else if (['enum', 'menu', 'collection', 'list', 'vec2', 'vec3'].includes(type)) slot.slot = type as SlotKind;
  if (type === 'enum' || type === 'menu') slot.options = ['Option 1', 'Option 2'];
  if (type === 'vec2') slot.axes = [0, 0];
  if (type === 'vec3') slot.axes = [0, 0, 0];
  if (side === 'inputs' && defaults[type] !== undefined)
    slot.initial = (type === 'enum' || type === 'menu') ? slot.options![0] : defaults[type];
}
/** Old files exposed a node/port pair, not a free-standing slot. Resolve
 * the referenced sockets after binding nested definitions, keep their public
 * keys, and replace the pointers with ordinary wires in a single migration. */
export function upgradeSlots(t: NodeType) {
  const g = t.body;
  type Legacy = { id: string; title: string; node: string; port: string };
  const ports: Record<End, Legacy[]> = { inputs: [], outputs: [] };
  for (const k of ends) {
    const items = t[k] as unknown as Legacy[];
    const seen = new Set<string>();
    if (!Array.isArray(items) || items.length > portLimit) throw Error('Invalid group interface');
    t[k] = items.map((a) => {
      if (!a || !safeKey(a.node) || !isTitle(a.port, 100)) throw Error('Invalid group interface');
      const node = g.nodes.find((n) => n.id === a.node);
      const pin = node && specFor(node)[k].find((p) => p.id === a.port);
      const key = a.node + ':' + a.port;
      if (
        !node ||
        !pin ||
        seen.has(key) ||
        (k === 'inputs' && g.links.some((w) => w.to === a.node && w.input === a.port))
      )
        throw Error('Invalid legacy socket');
      seen.add(key);
      ports[k].push(a);
      return { ...inferredPort(node, pin, k, []), id: a.id, title: a.title };
    });
  }
  t.version = 2;
  addTerminals(t);
  for (const k of ends) for (const p of ports[k]) g.links.push(slotWire(t, k, p.id, p.node, p.port));
}
