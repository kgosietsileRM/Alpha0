import type { Control, NodeSpec, Port, PortType } from './types';

export const categories = {
  Input: ['ArrowRightToLine', '#365773'],
  Output: ['ArrowUpRight', '#87454d'],
  Drawing: ['PencilRuler', '#a95336'],
  Fields: ['Waypoints', '#345a84'],
  Materials: ['SwatchBook', '#256c72'],
  'Audio FX': ['AudioWaveform', '#28796d'],
  'Video FX': ['Clapperboard', '#41699e'],
  '2D Rig': ['Bone', '#33776c'],
  Time: ['Timer', '#856032'],
  Math: ['Calculator', '#52518d'],
  Logic: ['Binary', '#70508e'],
  'Flow Control': ['GitBranch', '#794977'],
  Physics: ['Orbit', '#365d93'],
  Fluids: ['Droplets', '#166b89'],
  Volume: ['Box', '#744e89'],
  '3D Scene': ['Box', '#315b96'],
  '3D Rig': ['Bone', '#995443'],
  Instances: ['Boxes', '#396b65'],
  Geometry: ['Shapes', '#286556'],
  Color: ['Palette', '#79602e'],
  Audio: ['AudioLines', '#246b72'],
  Video: ['Film', '#3e6890'],
  Custom: ['Component', '#61549b'],
  'Import / Export': ['FileInput', '#895339'],
  'Vector FX': ['Waves', '#2e7d6b'],
  Convert: ['ArrowLeftRight', '#6b5a8e'],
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
  enum: '#d9c27f',
  menu: '#c9a86a',
  collection: '#8fb8dd',
  list: '#a5c98f',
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
  'text',
  'enum',
  'menu',
  'list',
  'collection',
  'value',
  'boolean',
  'collider',
];
export const mainRank = (type: PortType) => {
  const i = mainTypes.indexOf(type);
  return i < 0 ? mainTypes.length : i;
};

export const socket = (id: string, title: string, type: PortType = 'value'): Port => ({ id, title, type });
export const number = (id: string, title: string, initial = 0, unit?: string): Port => ({
  ...socket(id, title),
  initial,
  ...(unit ? { unit } : {}),
});
/** Stamp a divider/accordion section onto a run of ports (or controls), which
 * the card and inspector render under one collapsible text header. */
export const sectioned = <T extends Port | Control>(items: T[], section: string): T[] =>
  items.map((p) => ({ ...p, section }));
/** XY vector slot: stored as `<id>X` / `<id>Y` numeric settings, wired as one vec2. */
export const vec2 = (id: string, title: string, x = 0, y = 0): Port => ({
  ...socket(id, title, 'vec2'),
  slot: 'vec2',
  axes: [x, y],
});
export const vec3 = (id: string, title: string, x = 0, y = 0, z = 0): Port => ({
  ...socket(id, title, 'vec3'),
  slot: 'vec3',
  axes: [x, y, z],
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
  icon?: string
): NodeSpec => ({
  category,
  title,
  icon: icon || categories[category][0],
  description,
  inputs,
  outputs,
  controls,
});
