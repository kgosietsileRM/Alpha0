import type { Control, NodeSpec, Port, PortType, SocketShape } from './types';
import { inferredRange } from './units';

export const categories = {
  Input: ['ArrowRightToLine', '#365773'],
  Create: ['Shapes', '#a95336'],
  'Vector FX': ['Waves', '#2e7d6b'],
  Math: ['Calculator', '#52518d'],
  Material: ['SwatchBook', '#256c72'],
  Simulate: ['Orbit', '#365d93'],
  'Flow & Time': ['GitBranch', '#794977'],
  Audio: ['AudioWaveform', '#28796d'],
  'Video & Image': ['Clapperboard', '#41699e'],
  Rig: ['Bone', '#33776c'],
  '3D Scene': ['Box', '#315b96'],
  Output: ['ArrowUpRight', '#87454d'],
  Custom: ['Component', '#61549b'],
} as const;
export const portColors: Record<PortType, string> = {
  field: '#64d1f7',
  space: '#7daeff',
  rig: '#87e4d1',
  surface: '#ffb47d',
  value: '#c9ced8',
  force: '#ffb667',
  collider: '#ff9988',
  fluid: '#39c5ff',
  volume: '#e990f2',
  boolean: '#ed93ba',
  layer: '#78b9ff',
  geometry: '#60dba4',
  image: '#d2a0ff',
  audio: '#55dbda',
  color: '#f3cb62',
  text: '#a6dd82',
  vec2: '#7fe0c3',
  vec3: '#4fc3d9',
  points: '#ffb35c',
  table: '#8fb8dd',
  enum: '#d9c27f',
  menu: '#c9a86a',
  collection: '#8fb8dd',
  list: '#a5c98f',
  bundle: '#c9a227',
  closure: '#84b06a',
  any: '#8a8f98',
};
/** Wire types that carry the node's main payload, in preference order. Used
 * for drop-on-wire insertion, Alt-drag detach/bridge, muted pass-through and
 * frame membership decisions. Geometry leads, then texture/image, fluids and
 * volume, followed by the remaining payload families. */
export const mainTypes: PortType[] = [
  'geometry',
  'image',
  'fluid',
  'volume',
  'surface',
  'field',
  'force',
  'space',
  'layer',
  'rig',
  'audio',
  'color',
  'vec3',
  'vec2',
  'points',
  'text',
  'enum',
  'menu',
  'list',
  'collection',
  'table',
  'value',
  'boolean',
  'collider',
  'bundle',
  'closure',
  'any',
];
export const mainRank = (type: PortType) => {
  const i = mainTypes.indexOf(type);
  return i < 0 ? mainTypes.length : i;
};

export const socket = (id: string, title: string, type: PortType = 'value', shape?: SocketShape): Port => ({
  id,
  title,
  type,
  ...(shape ? { shape } : {}),
});
/** Glyph for a socket: an authored shape wins, then dynamic extras are
 * squares, field diamonds, geometry vertical rectangles, fluids triangles,
 * volume/points/table a 2x2 grid, and everything else stays a circle. */
export const socketShapeOf = (p: Port, dynamic = false): SocketShape =>
  p.shape ??
  (dynamic
    ? 'square'
    : p.type === 'field'
      ? 'diamond'
      : p.type === 'geometry'
        ? 'rectangle'
        : p.type === 'fluid'
          ? 'triangle'
          : p.type === 'volume' || p.type === 'points' || p.type === 'table'
            ? 'grid'
            : 'circle');
export const socketShapes: SocketShape[] = ['circle', 'diamond', 'rectangle', 'square', 'triangle', 'grid'];
export const socketShapeNames: Record<SocketShape, string> = {
  circle: 'Circle',
  diamond: 'Diamond',
  rectangle: 'Vertical rectangle',
  square: 'Square',
  triangle: 'Triangle',
  grid: '2×2 grid',
};
export const number = (id: string, title: string, initial = 0, unit?: string): Port => {
  const range = inferredRange({ id, title, unit, initial });
  return {
    ...socket(id, title),
    initial,
    ...(unit ? { unit } : {}),
    ...(range ? { range } : {}),
  };
};
/** Stamp a divider/accordion section onto a run of ports (or controls), which
 * the card and inspector render under one collapsible text header. */
export const sectioned = <T extends Port | Control>(items: T[], section: string): T[] =>
  items.map((p) => ({ ...p, section }));
/** Float slot: a `value` port with the float flavour (stored canonical unit). */
export const float = (id: string, title: string, initial = 0, unit?: string): Port => ({
  ...number(id, title, initial, unit),
  slot: 'float',
});
/** String slot: free text on a `text` port. */
export const string = (id: string, title: string, initial = ''): Port => ({
  ...socket(id, title, 'text'),
  slot: 'string',
  initial,
});
/** Menu slot: a dropdown choice stored as the chosen option string. */
export const menuPort = (id: string, title: string, options: string[], initial = options[0]): Port => ({
  ...socket(id, title, 'menu'),
  slot: 'menu',
  options,
  initial,
});
/** Collection slot: an ordered set of layers, stored as comma-joined layer ids. */
export const collection = (id: string, title: string, initial = ''): Port => ({
  ...socket(id, title, 'collection'),
  slot: 'collection',
  initial,
});
/** List slot: multi-line text, one entry per line (carried as a string signal). */
export const list = (id: string, title: string, initial = ''): Port => ({
  ...socket(id, title, 'list'),
  slot: 'list',
  initial,
});
/** Layer group slot: a group layer (even nested); evaluation works through
 * its contained leaf layers and rejects wrong-type contents. */
export const layerGroup = (id: string, title: string, initial = ''): Port => ({
  ...socket(id, title, 'layer'),
  slot: 'layerGroup',
  initial,
});
/** XY vector slot: stored as `<id>X` / `<id>Y` numeric settings, wired as one vec2. */
export const vec2 = (id: string, title: string, x = 0, y = 0, unit?: string): Port => ({
  ...socket(id, title, 'vec2'),
  slot: 'vec2',
  axes: [x, y],
  ...(unit ? { unit } : {}),
});
export const vec3 = (id: string, title: string, x = 0, y = 0, z = 0, unit?: string): Port => ({
  ...socket(id, title, 'vec3'),
  slot: 'vec3',
  axes: [x, y, z],
  ...(unit ? { unit } : {}),
});
export const enumPort = (id: string, title: string, options: string[], initial = options[0]): Port => ({
  ...socket(id, title, 'enum'),
  slot: 'enum',
  options,
  initial,
});
export const int = (id: string, title: string, initial = 0, unit?: string): Port => ({
  ...number(id, title, Math.round(initial), unit),
  slot: 'integer',
});
export const color = (id: string, title: string, initial = '#ff8356'): Port => ({
  ...socket(id, title, 'color'),
  initial,
});
export const option = (id: string, title: string, options: string[]): Control => ({
  id,
  title,
  type: 'select',
  options,
  initial: options[0],
});
export const field = (id: string, title: string, type: Control['type'], initial = ''): Control => ({
  id,
  title,
  type,
  initial,
});
export const spec = (
  category: keyof typeof categories,
  title: string,
  description: string,
  inputs: Port[],
  outputs: Port[],
  controls: Control[] = [],
  icon?: string,
  hidden = false
): NodeSpec => ({
  category,
  title,
  icon: icon || categories[category][0],
  ...(hidden ? { hidden: true } : {}),
  description,
  inputs,
  outputs,
  controls,
});
