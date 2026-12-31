import { newSession, type RigSession } from '@/puppet/options';
import { defaults as artDefaults } from '@/art/types';
import { initial, type ToolPicks } from '@/ink/tools';
import type {
  Box,
  Breadcrumb,
  CelRef,
  Curve,
  Easing,
  EffectSettings,
  FrameRange,
  KeyRef,
  Mode,
  Tool,
} from '@/model/types';

export interface GraphOptions {
  channels: string[];
  normalized: boolean;
  speed: boolean;
  handle: boolean;
  grid: boolean;
}
export type Focus = 'layers' | 'key' | 'cel' | 'range' | 'marker' | 'scrub';
export interface Selection {
  sel: string[];
  keys: KeyRef[];
  cels: CelRef[];
  range: FrameRange | null;
  mark: string | null;
  prop: string;
  focus: Focus;
}
export interface EditorUI extends Selection {
  scene: string;
  frame: number;
  stack: Breadcrumb[];
  mode: Mode;
  nodeOwner?: string;
  graphLens?: { owner: string; mode: import('@/nodes/types').GraphMode };
  nodeReveal?: { owner: string; node: string };
  nodeInspect?: { group: string; node: string };
  spaceOpen?: boolean;
  tool: Tool;
  artMode: import('@/model/types').InkMode;
  art: import('@/art/types').Settings;
  artPicks: import('@/art/types').Preferences;
  viewAngle: number;
  inkPicks: ToolPicks;
  clipTool: 'select' | 'range' | 'razor';
  ink: string;
  pen: number;
  options2: import('@/ink/tools').Preferences;
  trace2?: import('@/ink/types').InkTrace;
  join2?: import('@/ink/types').Location;
  anchor2?: import('@/ink/types').Location;
  brushOpacity: number;
  shape?: string;
  grid: boolean;
  rulers: boolean;
  safe: boolean;
  bg: boolean;
  handles: boolean;
  timelinePreview: boolean;
  roi: Box | null;
  zoom: number;
  panX: number;
  panY: number;
  canvasZoom: number;
  fitScale: number;
  /** Incremented by Fit actions; the stage refits only then (or on scene
   * change), so panel layout changes never resize/reposition the canvas. */
  fitNonce: number;
  lib: 'assets' | 'fx' | 'scene' | 'tools';
  layout: 'grid' | 'list';
  assetTab: 'project' | 'drawing' | '3d' | 'audio' | 'items' | 'leftover' | 'files';
  asset?: string;
  /** Ids multi-selected in the asset browser (Ctrl/Cmd-click, Shift ranges). */
  assetMany: string[];
  assetQ: string;
  favOnly?: boolean;
  layerQ: string;
  layerFilter: string;
  searching: boolean;
  hideShy: boolean;
  compCol: 'blend' | 'parent' | 'matte';
  mute: boolean;
  loop: 'loop' | 'once' | 'ping';
  speed: number;
  volume: number;
  autoScroll: boolean;
  scrub: boolean;
  frameDrop: boolean;
  showFPS: boolean;
  prevQuality: string;
  autosave: boolean;
  saveFailed?: boolean;
  snap: boolean;
  snapKeys: boolean;
  snapPlayhead: boolean;
  snapMarkers: boolean;
  snapEdges: boolean;
  onion: boolean;
  before: number;
  after: number;
  fade: number;
  past: string;
  future: string;
  falloff: boolean;
  skinScope: string;
  byDrawing: boolean;
  traceX: number;
  traceY: number;
  pinned: number | null;
  auto: boolean;
  units: string;
  height: number;
  showMini: boolean;
  showMarkers: boolean;
  showWave: boolean;
  showThumbnails: boolean;
  showSolo: boolean;
  showLabels: boolean;
  showLayerIcons: boolean;
  showNumbers: boolean;
  mag: number;
  exposure: number;
  ripple: boolean;
  ease: string;
  customCurve?: Curve;
  copiedEase?: Easing;
  copiedExpression?: string;
  section: string;
  leftOpen: boolean;
  mobile: boolean;
  rightOpen: boolean;
  rigLayer?: string;
  bone2?: string;
  puppet: RigSession;
  rigTool: keyof typeof import('@/flat/tools').rigTools;
  bendSide: import('@/flat/reach').BendSide;
  brushRadius: number;
  drawAs?: import('@/model/types').InkMode;
  profile?: string;
  graph: GraphOptions;
  xZoom: number;
  showNotes: boolean;
  drawer: 'library' | 'inspector' | null;
  uiMode: 'studio' | 'monitor' | 'time';
  timelineOpen: boolean;
  split: number;
  left: number;
  right: number;
  col: number;
  layerHeights: Record<string, number>;
  shortcutMap: Record<string, string>;
  shortcutCapture: string | null;
  isolate: string[] | null;
  batchText?: string;
  fxCopy?: EffectSettings;
  lastFormat?: string;
  morphTarget?: string;
}

// Maximizing either panel only temporarily overrides the saved studio layout.
export function timelineVisible({ uiMode, timelineOpen }: EditorUI) {
  return uiMode === 'time' || (uiMode === 'studio' && timelineOpen);
}

export const defaults: EditorUI = {
  frame: 48,
  sel: ['r'],
  scene: 'main',
  mode: 'timeline',
  prop: 'x',
  keys: [],
  cels: [],
  range: null,
  mark: null,
  stack: [],
  focus: 'layers',
  tool: 'select',
  art: artDefaults,
  artPicks: {},
  artMode: 'vector',
  viewAngle: 0,
  inkPicks: {},
  clipTool: 'select',
  ink: '#ff7346',
  pen: 12,
  options2: initial,
  brushOpacity: 100,
  grid: false,
  rulers: false,
  safe: false,
  bg: false,
  handles: false,
  timelinePreview: false,
  roi: null,
  zoom: 1,
  panX: 0,
  panY: 0,
  canvasZoom: 1,
  lib: 'assets',
  layout: 'list',
  assetTab: 'project',
  assetQ: '',
  assetMany: [],
  layerQ: '',
  layerFilter: 'all',
  searching: false,
  hideShy: true,
  compCol: 'blend',
  mute: false,
  loop: 'loop',
  speed: 1,
  volume: 0.72,
  autoScroll: true,
  scrub: true,
  frameDrop: true,
  showFPS: false,
  prevQuality: 'full',
  autosave: true,
  snap: true,
  snapKeys: true,
  snapPlayhead: true,
  snapMarkers: true,
  snapEdges: true,
  onion: false,
  before: 2,
  after: 2,
  fade: 0.26,
  past: '#54c9ed',
  future: '#fa6c84',
  falloff: true,
  skinScope: 'current',
  byDrawing: true,
  traceX: 0,
  traceY: 0,
  pinned: null,
  auto: false,
  units: 'time',
  height: 0,
  showMini: true,
  showMarkers: true,
  showWave: true,
  showThumbnails: true,
  showSolo: true,
  showLabels: true,
  showLayerIcons: true,
  showNumbers: false,
  mag: 1,
  exposure: 2,
  ripple: false,
  ease: 'Ease In Out',
  section: 'transform',
  leftOpen: true,
  mobile: false,
  rightOpen: true,
  puppet: newSession(),
  rigTool: 'pose',
  bendSide: 'Auto',
  brushRadius: 64,
  graph: { channels: ['x'], normalized: false, speed: false, handle: true, grid: true },
  xZoom: 1,
  showNotes: true,
  drawer: null,
  uiMode: 'studio',
  timelineOpen: true,
  split: 0.48,
  left: 0,
  right: 0,
  col: 0,
  layerHeights: {},
  fitScale: 1,
  fitNonce: 0,
  shortcutMap: {},
  shortcutCapture: null,
  isolate: null,
};
