import type { JointRules, RigFeatures, LocalMotion } from '@/puppet/types';
import type { Spatial, SpaceSettings } from '@/space/data';
import type { NodeGraph } from '@/nodes/types';

/** The portable file format stores only plain data. All frame positions are zero-based,
 * work ranges and layer spans are half open, and cel d = 0 means an empty exposure. */
export type LayerType =
  | 'drawing'
  | 'vector'
  | 'image'
  | 'video'
  | 'audio'
  | 'text'
  | 'shape'
  | 'solid'
  | 'adjust'
  | 'null'
  | 'camera'
  | 'group'
  | 'comp'
  | 'bone'
  | 'model'
  | 'light'
  | 'environment'
  | 'guide';
export type Mode = 'timeline' | 'comp' | 'dope' | 'graph' | 'sheet' | 'nodes' | 'edit';
export type Tool =
  | 'select'
  | 'hand'
  | 'brush'
  | 'eraser'
  | 'text'
  | 'shape'
  | 'path'
  | 'roi'
  | 'mask'
  | 'morph'
  | import('@/art/catalog').ArtTool
  | import('@/ink/tools').InkTool;
export type Point = [number, number];
export type Box = [number, number, number, number];
export type Curve = number[];
export interface Easing {
  e: string;
  b?: Curve;
}
export interface Keyframe extends Easing {
  arc?: { base: number; applied: number };
  f: number;
  v: number;
  color?: string;
}
export interface Cel {
  f: number;
  d: number;
}
export interface Stroke {
  art?: import('@/ink/types').Art;
  w: number;
  color: string;
  eraser?: boolean;
  alpha?: number;
  pts: Point[];
}
export interface Drawing {
  pixels?: import('@/art/types').Bitmap;
  chart?: import('@/art/types').Chart;
  strokes: Stroke[];
  variant?: number;
  src?: string;
}
export interface PropertyTrack {
  v: number;
  keys: Keyframe[];
  label?: string;
  control?: 'fixed' | 'discrete' | 'smooth';
  custom?: string | boolean;
  /** Original curve and inclusive ranges where timeline keys take priority over live nodes. */
  bake?: { original: PropertyTrack | null; ranges: [number, number][] };
  expr?: string;
  off?: boolean;
  before?: string;
  after?: string;
  link?: { id: string; k: string; delay: number; mul: number; offset: number } | null;
}
export interface Contour {
  points?: Point[];
  morphTo?: Point[];
}
export interface Mask extends Contour {
  id: string;
  kind: string;
  mode: string;
  off?: boolean;
  inverse?: boolean;
}
interface Finish {
  blend?: string;
  light?: string;
  vertical?: boolean;
  color?: string;
}
export interface Effect extends Finish {
  id: string;
  type: string;
  off?: boolean;
}
export interface EffectSettings extends Finish {
  extra?: Record<string, PropertyTrack>;
  type: string;
  t: PropertyTrack;
}
export type InkMode = 'vector' | 'pixel';
/** Rest coordinates are local to the rig layer, even for a drawing container. */
export interface Bone2 extends JointRules {
  id: string;
  name: string;
  a: Point;
  b: Point;
  parent?: string;
  radius: number;
}
export interface Skeleton2 extends RigFeatures {
  bones: Bone2[];
  skin: boolean;
  /** Painted samples supplement the automatic distance field. */
  weights?: { bone: string; point: Point; radius: number; strength: number }[];
}
export type AssetConditionOp = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte';
export interface AssetCondition {
  /** Key of another asset property on the same asset. */
  property: string;
  op: AssetConditionOp;
  value: number;
}
/** A rule fired by an asset property's value: show/hide layers, or replace a
 * channel on one layer, whenever the condition on the named property holds. */
export interface AssetControlAction extends AssetCondition {
  show?: string[];
  hide?: string[];
  target?: { id: string; channel: string; value: number };
}
export interface AssetControl {
  key: string;
  name: string;
  kind: 'Switch' | 'Variants' | 'Slider';
  animate: boolean;
  /** Expose a value to a node graph without changing source layers directly. */
  graphOnly?: boolean;
  initial: number;
  states: { label: string; ids: string[] }[];
  min: number;
  max: number;
  target?: { id: string; channel: string };
  /** This property only takes effect (and is editable) while the condition
   * on another property holds. */
  when?: AssetCondition;
  actions?: AssetControlAction[];
}
/** A named color palette. Predefined palettes ship with the app; user and
 * project palettes are stored separately (device library vs. the project). */
export interface StylePreset {
  id: string;
  name: string;
  colors: string[];
  source: 'predefined' | 'user' | 'project';
}
export interface Layer extends Contour {
  surface?: import('@/surface/model').Binding;
  light2?: import('@/surface/model').Light2;
  reel?: import('@/reel/types').Clip;
  layout?: import('@/art/types').Layout;
  photo?: import('@/art/types').Photo;
  plane?: import('@/art/types').WarpPlane;
  cut?: Point[][];
  placement?: { guide: string; t: number; align: boolean; stroke?: number; path?: number };
  pixelPlane?: boolean;
  inkPath?: boolean;
  drawGroup?: { mode: InkMode; paint?: string };
  skeleton?: Skeleton2;
  localMotion?: LocalMotion[];
  flatOffset?: number[];
  socket2?: string;
  space?: Spatial;
  id: string;
  type: LayerType;
  name: string;
  color: string;
  src: string;
  in: number;
  out: number;
  offset: number;
  rate: number;
  srcLength?: number;
  props: Record<string, PropertyTrack>;
  fx: Effect[];
  masks: Mask[];
  pins: { id: string; x: number; y: number; r: number }[];
  blend: string;
  icon?: string;
  label?: string;
  guide?: boolean;
  open?: boolean;
  dopeClosed?: boolean;
  show?: string[];
  favs?: string[];
  reveal?: string;
  hidden?: boolean;
  solo?: boolean;
  lock?: boolean;
  muted?: boolean;
  shy?: boolean;
  separate?: boolean;
  extra?: boolean;
  unlink?: boolean;
  continuous?: boolean;
  cels?: Cel[];
  drawings?: Record<number, Drawing>;
  visemes?: Record<string, number>;
  fill?: string;
  noFill?: boolean;
  strokeColor?: string;
  shape?: string;
  text?: string;
  font?: string;
  align?: CanvasTextAlign;
  bold?: boolean;
  italic?: boolean;
  child?: string;
  overrides?: { key: string; id: string; k: string }[];
  collapse?: boolean;
  folder?: string;
  nodeGraph?: NodeGraph;
  pluginDependency?: { id: string; version: string };
  parent?: string;
  offsetMatrix?: number[];
  inherit?: string;
  constraint?: string;
  target?: string;
  ikLength?: number;
  flipIK?: boolean;
  orient?: boolean;
  path?: Point[];
  matte?: string;
  matteMode?: string;
  blending?: boolean;
  blur?: boolean;
  motionSamples?: number;
  draft?: boolean;
  bypass?: boolean;
  fadeIn?: number;
  fadeOut?: number;
  cycle?: string;
  remap?: boolean;
  timeLink?: string;
  sample?: string;
  reverse?: boolean;
  freeze?: number | null;
}
export type DrawingLayer = Layer & { cels: Cel[]; drawings: Record<number, Drawing> };
export interface MediaItem {
  tone?: import('@/reel/synth').Tone;
  linked?: { bytes: number; mime: string };
  soundTags?: string;
  soundOrigin?: 'Synth' | 'Voice';
  id: string;
  type: LayerType;
  name: string;
  builtin?: boolean;
  scene?: string;
  w?: number;
  h?: number;
  duration?: number;
  count?: number;
  fps?: number;
  proxy?: string;
}
export interface Marker {
  sync?: 'Beat' | 'Tap' | 'Cue';
  id: string;
  f: number;
  name: string;
  color: string;
  dur?: number;
  note?: string;
  layer?: string;
}
export type NoteField = 'dialogue' | 'phoneme' | 'action' | 'notes';
export type FrameNotes = Partial<Record<NoteField, string>>;
export interface SceneGuide {
  id: string;
  axis: 'x' | 'y';
  position: number;
}
export interface Scene {
  /** Transient per-instance asset property values, attached only to the
   * frame-local clone rendered for one composition instance. Never saved. */
  assetValues?: Record<string, number | string>;
  guides?: SceneGuide[];
  /** An imported reusable composition: present in the project, but not an active scene. */
  libraryOnly?: boolean;
  mix?: import('@/reel/types').Strip[];
  desk?: import('@/art/types').Desk;
  character?: { controls: AssetControl[] };
  views?: import('@/space/angles').SavedAngle[];
  space?: SpaceSettings;
  id: string;
  name: string;
  w: number;
  h: number;
  fps: number;
  n: number;
  start: number;
  work: [number, number];
  layers: Layer[];
  markers: Marker[];
  notes: Record<number, FrameNotes>;
}
export interface StoryShot {
  id: string;
  title: string;
  description: string;
  sceneId: string;
}
export interface StoryComment {
  id: string;
  source: 'script' | 'notes';
  quote: string;
  line: number;
  body: string;
  resolved: boolean;
  createdAt: number;
}
export interface StoryDocument {
  script: string;
  notes: string;
  shots: StoryShot[];
  comments?: StoryComment[];
}
export interface Project {
  story?: StoryDocument;
  nodeTypes?: import('@/nodes/types').NodeType[];
  materials?: import('@/surface/model').Material[];
  kinetic: 1;
  uid: string;
  name: string;
  root: string;
  scenes: Record<string, Scene>;
  media: MediaItem[];
  presets: Record<string, Curve>;
  stylePresets?: StylePreset[];
  favorites: string[];
  effectPresets?: (EffectSettings & { id: string; name: string })[];
  poses: Record<string, { id: string; name: string; channels: Record<string, number> }[]>;
}
export type AppMode = 'Artist' | 'Writer' | 'Marketplace' | 'Developer';
export interface ProjectFile {
  project: Project;
  scene: string;
  frame: number;
  time: number;
  files: Record<string, string>;
  /** The Alpha mode the project was last saved in. Missing on older files. */
  mode?: AppMode;
}
export interface CelRef {
  l: string;
  f: number;
}
export interface KeyRef extends CelRef {
  p: string;
}
export interface FrameRange {
  a: number;
  b: number;
  ids: string[];
}
export interface Breadcrumb {
  mode?: Mode;
  id: string;
  frame: number;
  sel: string[];
}
export type EditorClipboard =
  | { type: 'layers'; data: Layer[] }
  | { type: 'keys'; first: number; data: { l: string; p: string; k: Keyframe }[] }
  | { type: 'cels'; first: number; data: (CelRef & { c: Cel; drawing: Drawing | null; dur: number })[] }
  | {
      type: 'range';
      first: number;
      d: number;
      data: {
        id: string;
        keys: Record<string, Keyframe[]>;
        cels?: Cel[];
        drawings?: Record<number, Drawing>;
      }[];
    };
