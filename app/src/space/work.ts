import type { Optic } from './optics';
import { create } from 'zustand';
import type { Tool3 } from './guides';
import type { ViewName } from './data';
import type { ObjectFilter } from './editing';
import type { Nav } from './pose';
export const compositionGuides = ['Off', 'Thirds', 'Safe frame', 'Both'] as const;
export type CompositionGuide = (typeof compositionGuides)[number];
export interface WorkState {
  optic: Optic | 'Off';
  blur: number;
  rackFrames: number;
  holdSize: boolean;
  scope: boolean;
  gate: boolean;
  tool: Tool3;
  layout: number;
  grid: boolean;
  rigs: boolean;
  paths: boolean;
  views: ViewName[];
  local: boolean;
  snap: boolean;
  increment: number;
  angle: number;
  guides: CompositionGuide;
  clean: boolean;
  pane: number | null;
  filter: ObjectFilter;
  isolate: string[];
}
export const useWork = create<WorkState>(() => ({
  optic: 'Off',
  blur: 18,
  rackFrames: 16,
  holdSize: true,
  scope: false,
  gate: false,
  tool: 'Move',
  layout: 2,
  grid: true,
  rigs: true,
  paths: true,
  local: false,
  snap: false,
  increment: 10,
  angle: 15,
  guides: 'Off',
  clean: false,
  pane: null,
  filter: 'All objects',
  isolate: [],
  views: ['Camera', 'Perspective', 'Top', 'Right'],
}));
export const update = useWork.setState;
export const viewMemory = new Map<string, Nav[]>();
export type ViewAction = 'focus' | 'all' | 'match' | 'reset' | 'ground' | 'cutView';
let request: ((action: ViewAction) => void) | undefined;
export function bindNavigation(handler: (action: ViewAction) => void) {
  request = handler;
  return () => {
    if (request === handler) request = undefined;
  };
}
export function navigate(action: ViewAction) {
  request?.(action);
}

/** The Director can ask the last working pane for its current framing, even
 * on phones where only one viewport is mounted. */
export type ScoutView = { title: string; angle: import('./angles').Framing };
let scout: (() => ScoutView | undefined) | undefined;
export function bindScout(read: () => ScoutView | undefined) {
  scout = read;
  return () => {
    if (scout === read) scout = undefined;
  };
}
export function scoutView() {
  return scout?.();
}
