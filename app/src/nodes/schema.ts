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
};

export const socket = (id: string, title: string, type: PortType = 'value'): Port => ({ id, title, type });
export const number = (id: string, title: string, initial = 0): Port => ({ ...socket(id, title), initial });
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
