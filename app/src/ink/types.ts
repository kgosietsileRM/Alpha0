import type { Point } from '@/model/types';
import type { Figure, InkTool, Tip } from './tools';
/** Handles are deltas from the anchor. Absent handles end at the point. */
export interface Knot {
  p: Point;
  i?: Point;
  o?: Point;
  smooth?: boolean;
}
export interface Path {
  knots: Knot[];
  closed: boolean;
}
/** A primitive stays parameterized until its first topology edit. */
export interface Form {
  type: Figure;
  width: number;
  height: number;
  angle: number;
  sides?: number;
  tips?: number;
  inner?: number;
  round?: number;
  rows?: number;
  cols?: number;
  rings?: number;
  spokes?: number;
  turns?: number;
  spacing?: number;
  clockwise?: boolean;
  bend?: number;
  rays?: number;
  halo?: number;
  ghosts?: number;
}
export interface Art {
  face?: boolean;
  paint?: import('@/art/types').Pigment;
  symbol?: import('@/art/types').Ornament;
  widths?: { t: number; scale: number }[];
  kind: InkTool;
  paths: Path[];
  live?: Form;
  fill?: string;
  profile?: Tip;
}
export type Location = { id: string; drawing: number; stroke: number; path: number; knot: number };
export type InkTrace = { start: Knot } | { layer: string; drawing: number; resumed?: number };
