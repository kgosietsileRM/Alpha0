import { inputDefaults } from '@/draw/trail';
import type { Point, Box } from '@/model/types';
import type { Path } from '@/ink/types';
import type { ArtTool } from './catalog';
export const gradients = ['Linear', 'Radial', 'Angular', 'Reflected', 'Diamond'] as const;
export const patterns = ['Dots', 'Stripes', 'Checks'] as const;
export const silhouettes = [
  'Heart',
  'Bolt',
  'Flower',
  'Leaf',
  'Drop',
  'Arrow',
  'Speech',
  'Burst',
  'Fish',
  'Moon',
] as const;
export const styles = ['Flat', 'Outline', 'Ink', 'Sticker', 'Shadow'] as const;
export type Pattern = (typeof patterns)[number];
export type Gradient = (typeof gradients)[number];
export type SymbolShape = (typeof silhouettes)[number];
export interface Pigment {
  type: Gradient | Pattern;
  a: Point;
  b: Point;
  first: string;
  last: string;
  nodes?: { p: Point; color: string }[];
}
export interface Ornament {
  center: Point;
  size: number;
  turn: number;
  base: string;
  style: (typeof styles)[number];
  name: string;
}
export interface Chart {
  kind: ArtTool;
  table: string;
  w: number;
  h: number;
  labels: boolean;
  palette: string;
  accent: string;
}
export interface Page {
  kind: 'artboard' | 'slice' | 'printTile';
  name: string;
  box: Box;
}
export interface Mark {
  kind: 'note' | 'count' | 'sample';
  p: Point;
  text: string;
}
export interface Desk {
  areas?: Page[];
  marks?: Mark[];
  grid?: { show: boolean; origin: Point; left: number; right: number; horizon: number; lines: number };
  symbols?: { name: string; paths: Path[] }[];
}
export interface Layout {
  vertical?: boolean;
  box?: Box;
  boundary?: Point[];
  path?: Point[];
  letters?: Record<number, { x: number; y: number; r: number; scale: number }>;
}
export interface Photo {
  shape: 'Rectangle' | 'Ellipse';
  w: number;
  h: number;
  asset?: string;
  fit: 'Cover' | 'Contain';
}
export interface Bitmap {
  x: number;
  y: number;
  w: number;
  h: number;
  data: string;
}
export interface WarpPlane {
  box: Box;
  corners: Point[];
}
export const blends = ['Normal', 'Multiply', 'Screen', 'Overlay', 'Darken', 'Lighten'] as const;
export const tips = ['Round', 'Chisel', 'Square', 'Diamond', 'Oval', 'Cross', 'Triangle'] as const;
export const actions = ['Auto', 'Replace', 'Add', 'Subtract', 'Intersect'] as const;
export const defaults = {
  ...inputDefaults,
  mixMode: 'Normal' as (typeof blends)[number],
  nib: 'Round' as (typeof tips)[number],
  tilt: -35,
  lockAlpha: false,
  dabGap: 16,
  tone: 'All' as 'All' | 'Highlights' | 'Midtones' | 'Shadows',
  blurSize: 0,
  maskMode: 'Auto' as (typeof actions)[number],
  refine: 3,
  showMask: false,
  fromCenter: false,
  snapStep: 10,
  snapPoints: false,
  snapNearby: true,
  pickRange: 10,
  feedback: true,
  sampleSize: 1,
  mirror: 'Off' as 'Off' | 'Left / right' | 'Top / bottom' | 'Both',
  aspect: 'Free' as 'Free' | '1 : 1' | '3 : 2' | '4 : 3' | '16 : 9' | '9 : 16',
  smoothingLimit: 2,
  secondary: '#fae1ab',
  gradient: 'Linear' as Gradient,
  pattern: 'Dots' as Pattern,
  fill: 'Color',
  tolerance: 32,
  contiguous: true,
  magnetRadius: 8,
  hard: 72,
  flow: 65,
  match: 'Fill',
  panel: 'Heart' as SymbolShape,
  symbol: 'Heart',
  symbolSize: 68,
  density: 4,
  sprayStyle: 'Flat' as Ornament['style'],
  style: 'Sticker' as Ornament['style'],
  radius: 95,
  steps: 5,
  dimension: 'Distance',
  face: 'Rectangle' as Photo['shape'],
  fontSize: 64,
  angle: 0,
  series: 'Studio',
  labels: true,
  plane: 'Right',
  align: true,
  patch: 'Sample',
  source: false,
  board: -1,
  marker: -1,
  glyph: 0,
  pivot: undefined as { id: string; p: Point } | undefined,
  pair: '',
  paintPick: undefined as { layer: string; stroke: number; drawing: number; edge: boolean } | undefined,
  showMarks: true,
};
export type Settings = typeof defaults;
export type Preferences = { [id: string]: string | undefined };
