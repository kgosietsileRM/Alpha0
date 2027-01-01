import type { Set3, Surface3 } from '@/space/data';
import type { Force, Fluid, Volume, Raster } from './fields';
import type { Box, Keyframe, Point } from '@/model/types';
import type { NodeKind } from './catalog';

/** Only this small data model lives in the project. No canvases, callbacks or handles. */
export type Setting = string | number;
export type GraphMode = 'Complete' | 'Geometry' | 'Compositing' | 'Material' | 'Audio';
export type GraphPoint = { x: number; y: number };
export type FrameGroup = { id: string; title: string; color: string; members: string[]; folded?: boolean };
export type GuideMark = GraphPoint & {
  id: string;
  title: string;
  color: string;
  /** X/Y/XY are canvas bookmarks; FX/FY/FXY are field markers (◇ pins that
   * align to field rows and report the world coordinate as a field value). */
  axis: 'X' | 'Y' | 'XY' | 'FX' | 'FY' | 'FXY';
  /** Field markers may span to a second coordinate; the band between the
   * pair is tinted across the whole graph. Absent means a single line. */
  x2?: number;
  y2?: number;
};
/** Normalized span ends of a field marker; an axis stays undefined when the
 * marker has no span on it. */
export const guideSpan = (m: GuideMark) => ({
  x1: m.x2 === undefined ? undefined : Math.min(m.x, m.x2),
  x2: m.x2 === undefined ? undefined : Math.max(m.x, m.x2),
  y1: m.y2 === undefined ? undefined : Math.min(m.y, m.y2),
  y2: m.y2 === undefined ? undefined : Math.max(m.y, m.y2),
});
export type GraphNote = GraphPoint & {
  id: string;
  text: string;
  color: string;
  width: number;
  anchor?: string;
  ink?: Point[];
};
/** The public slots belong to this definition. Group Input / Output use their
 * stable IDs on the inside, every linked placement uses them on the outside. */
export type NodeType = {
  version: 2;
  id: string;
  name: string;
  category: string;
  description: string;
  /** Hidden definitions stay in the project but leave the Add Node library. */
  hidden?: boolean;
  /** Card-header / library tint for this definition (`#rrggbb`). */
  color?: string;
  /** Add Node subcategory below the category (defaults to 'Custom'). */
  subcategory?: string;
  /** Default card width for new placements (scene units). */
  width?: number;
  /** Exported copies are frozen: their metadata cannot be changed. Set by
   * the exporter on packed copies; project originals stay editable. */
  exported?: boolean;
  metadata?: {
    author?: string;
    version?: string;
    license?: string;
    website?: string;
    tags?: string;
    dependencies?: string;
    compatibility?: string;
  };
  body: NodeGraph;
  inputs: Port[];
  outputs: Port[];
};
export type NodeFace = {
  id: string;
  title: string;
  inputs: Port[];
  outputs: Port[];
  color?: string;
  subcategory?: string;
  width?: number;
};
/** One point-field operation on a geometry-carrying node. */
export interface FieldOp {
  /** Attribute name written (or deleted) on the output. */
  name: string;
  /** Unit the field belongs to: per point (default), per edge, or per shape. */
  domain?: 'points' | 'edges' | 'shapes';
  mode: 'direct' | 'indirect' | 'delete';
  /** Direct expression over the point sample: constant|x|y|z|nx|ny|index|
   * count|factor|part|local|u|v|radius|angle|noise. */
  expr?: string;
  /** Constant value, or noise scale when expr is 'noise'. */
  value?: number;
  /** Indirect: attribute name copied from the point's existing fields. */
  source?: string;
}
export interface GraphNode {
  /** Small socket snapshot for layout and type checking. Rebuilt from the project definition on load. */
  component?: NodeFace;
  /** Internal mirror of the definition's slots. Refreshed by bindTypes, never trusted on load. */
  slots?: Port[];
  /** Keyframed numeric port values (gizmo animation), each list sorted by frame. Applied by the evaluator when the port is unwired. */
  keys?: Partial<Record<string, Keyframe[]>>;
  /** Extra generated inputs for dynamic-input nodes (see dynamicInputs in catalog). Count only; specFor generates the ports. */
  dyn?: number;
  /** Adopted type/shape per dyn extra, parallel to dyn: a wire dropped on
   * the open dotted socket stamps its type and shape onto the socket it
   * grows. Absent entries fall back to the node's meta type. */
  dynTypes?: PortType[];
  dynShapes?: (SocketShape | undefined)[];
  /** Adopted socket names per dyn extra, parallel to dynTypes: set from
   * the connected socket (and editable); the bundle pair carries these
   * names from Bundle Input's inputs to Bundle Output's outputs. */
  dynTitles?: string[];
  /** Evaluate Closure only: adopted types/shapes of the result extras,
   * mirrored from the Output half alongside the synced count. */
  resTypes?: PortType[];
  resShapes?: (SocketShape | undefined)[];
  resTitles?: string[];
  /** Point-field operations applied to this node's geometry output after it
   * computes: direct (built-in expression per point), indirect (copy a field
   * already on the data), or delete. See applyFieldOps in element.ts. */
  fieldOps?: FieldOp[];
  pipe?: PortType;
  lane?: Exclude<GraphMode, 'Complete'>;
  av?: import('@/reel/routes').PathTag;
  clipFx?: { layer: string; unit: string };
  id: string;
  kind: NodeKind;
  x: number;
  y: number;
  /** User-set card width in scene units (horizontal-only resize); height stays derived from the rows. */
  w?: number;
  values: Record<string, Setting>;
  muted?: boolean;
  collapsed?: boolean;
  /** Section headers (Port.section / Control.section names) the user folded
   * on this card; their rows stay hidden until reopened. */
  secClosed?: string[];
  label?: string;
  samples?: number[];
  /** Cloth pins are normalized to the undeformed contour's bounding box. */
  pins?: Point[];
}
export interface Wire {
  from: string;
  output: string;
  to: string;
  input: string;
}
export interface NodeGraph {
  frames?: FrameGroup[];
  guides?: GuideMark[];
  notes?: GraphNote[];
  version: 1;
  nodes: GraphNode[];
  links: Wire[];
  disabled?: boolean;
}
export type PortType =
  | 'rig'
  | 'field'
  | 'value'
  | 'boolean'
  | 'layer'
  | 'geometry'
  | 'image'
  | 'audio'
  | 'color'
  | 'text'
  | 'collider'
  | 'force'
  | 'fluid'
  | 'space'
  | 'surface'
  | 'volume'
  | 'vec2'
  | 'vec3'
  | 'points'
  | 'table'
  | 'enum'
  | 'menu'
  | 'collection'
  | 'list'
  | 'bundle'
  | 'closure'
  | 'any';
/** Editor slot flavour layered on a port type (custom-node slots and a few
 * regular nodes). Float/integer ride on `value`, string on `text`, and a
 * layer-group slot rides on `layer`. */
export type SlotKind =
  | 'float'
  | 'integer'
  | 'string'
  | 'enum'
  | 'menu'
  | 'collection'
  | 'list'
  | 'layerGroup'
  | 'vec2'
  | 'vec3';
/** Socket glyphs on node cards. `field` sockets are diamonds, `geometry`
 * vertical rectangles, dynamic extras squares, `fluid` triangles, `volume`
 * a 2x2 grid, and everything else a circle unless a port pins its shape. */
export type SocketShape = 'circle' | 'diamond' | 'rectangle' | 'square' | 'triangle' | 'grid';
export interface Port {
  id: string;
  title: string;
  type: PortType;
  /** Socket shape override (see SocketShape); authored per custom slot. */
  shape?: SocketShape;
  /** Authored help shown on the socket tooltip and inspector row. */
  description?: string;
  /** Editor step for numeric ports (drag and arrow increments). */
  step?: number;
  /** `field` ports only: attribute read when the port is unwired. */
  defaultAttribute?: string;
  initial?: Setting;
  optional?: boolean;
  /** Drawing controls apply the same limits to hand-entered and wired values. */
  range?: readonly [number, number, boolean];
  slot?: SlotKind;
  /** Canonical unit id for numeric slots (see nodes/units). Free-form custom
   * unit labels are allowed; known families convert, others display as-is. */
  unit?: string;
  /** Divider/accordion heading this slot belongs to; consecutive slots that
   * share a section render under one collapsible header. */
  section?: string;
  /** Choices for enum/menu slots. The stored setting is one of these strings. */
  options?: string[];
  /** Default X/Y/Z components for vec2/vec3 slots (stored as <id>X/Y/Z values). */
  axes?: readonly number[];
}
export interface Control {
  id: string;
  title: string;
  type: 'select' | 'layer' | 'property' | 'colorTarget' | 'text' | 'color';
  options?: string[];
  initial: string;
  unit?: string;
  section?: string;
}
export interface NodeSpec {
  category: string;
  title: string;
  icon: string;
  description: string;
  inputs: Port[];
  outputs: Port[];
  controls: Control[];
  /** Hidden specs leave the Add Node library (excluded from `nodeKinds`) but
   * stay in the catalog, so saved projects using them keep evaluating. Used
   * for exact-duplicate aliases kept only for project compatibility. */
  hidden?: boolean;
}

/** Transient, frame-local values. Image and audio sockets carry render recipes rather
 * than decoded pixels or PCM. This lets the exact same graph serve preview and export. */
export interface Reference {
  type: 'layer';
  id: string;
  channel: string;
}
/** A shared, immutable paint describes one run of paths. It travels with the
 * vertices rather than the renderer so arrays, branches and joins keep it. */
export type TexturePaint = Readonly<{
  /** Procedural pigment or image picture, sampled per pixel inside the shape
   * in UV space (see Polyline.uv). The image form is a picture recipe; the
   * compositor renders it once as the texture source. */
  source: import('@/art/types').Pigment | Picture;
  on: 'Fill' | 'Stroke' | 'Both';
  /** UV uses the geometry's stored UVs (bounds fallback per shape); World
   * re-derives a per-shape bounds mapping at render time. */
  projection: 'UV' | 'World';
  scale: number;
  rotation: number;
  offsetU: number;
  offsetV: number;
  flipV: boolean;
  wrap: 'Repeat' | 'Mirror' | 'Clamp';
}>;
export type PathPaint = Readonly<{
  fill?: string;
  fillOpacity?: number;
  fillRule?: CanvasFillRule;
  pigment?: import('@/art/types').Pigment;
  texture?: TexturePaint;
  stroke?: string;
  strokeOpacity?: number;
  width?: number;
  cap?: CanvasLineCap;
  join?: CanvasLineJoin;
  miter?: number;
  dash?: number;
  gap?: number;
  dashOffset?: number;
  strokeFirst?: boolean;
  opacity?: number;
}>;
export interface Polyline {
  attributes?: Map<string, number>[];
  /** Per-edge fields: entry i belongs to the edge from point i to point i+1
   * (a closed path also carries the closing edge as its last entry). */
  edgeAttributes?: Map<string, number>[];
  /** Per-shape fields for the whole path. */
  shapeAttributes?: Map<string, number>;
  /** Per-point texture coordinates, aligned with points when present. UVs
   * stick to points under transforms (unlike a bounds re-derivation), so a
   * texture stays registered to the artwork it was generated for. */
  uv?: Point[];
  points: Point[];
  closed: boolean;
  paint?: PathPaint;
}
export interface Geometry {
  type: 'geometry';
  paths: Polyline[];
}
/** The viewport edits the rest mesh, never the moving output vertices. */
export interface ClothSurface {
  tears?: number;
  contour: Geometry;
  box: Box;
  rest: Point[];
  vertices: Point[];
  faces: number[];
  fixed: number[];
  ignored: number[];
}
export type ImageWarp = { fluid: Fluid; amount: number } | { cloth: ClothSurface; uv: Point[] };
/** A graph drawing is a recipe, never a saved canvas or an edit of a member
 * layer. Sources are explicit so final routing, file export and previews can
 * share work without flattening the graph or duplicating source layers. */
export interface DrawingFrame {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  read: (name: string) => HTMLCanvasElement | undefined;
}
export interface DrawingPass {
  sources: Record<string, Picture>;
  render: (frame: DrawingFrame) => void;
}
export type ImageOperation =
  | { kind: 'processor'; pass: import('@/reel/types').Pass }
  | { kind: 'filter'; name: string; amount: number }
  | {
      kind: 'layerEffect';
      effect: import('@/model/types').Effect;
      amount: number;
      mix: number;
      details: Record<string, number>;
    };

export interface PicturePart {
  operations?: ImageOperation[];
  surf?: import('@/surface/model').SurfacePass;
  rack?: import('@/reel/types').Pass[];
  dry?: boolean;
  drawing?: DrawingPass;
  space?: Set3;
  id?: string;
  geometry?: Geometry;
  raster?: Raster;
  warps?: ImageWarp[];
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  filters?: { name: string; amount: number }[];
  blend?: string;
  opacity?: number;
}
export interface Picture {
  type: 'image';
  parts: PicturePart[];
}
export interface SoundPart {
  rack?: import('@/reel/types').Pass[];
  dry?: boolean;
  id?: string;
  frequency?: number;
  wave?: string;
  gain: number;
  pan: number;
}
export interface SoundBus {
  type: 'audio';
  parts: SoundPart[];
}
export interface BundleSignal {
  type: 'bundle';
  values: Signal[];
}
/** A wrapped subgraph produced by a Closure zone: the zone node's id.
 * Evaluate Closure resolves it back to the enclosed nodes at compile time. */
export interface ClosureSignal {
  type: 'closure';
  zone: string;
}
export interface Vec2Signal { type: 'vec2'; x: number; y: number }
export interface Vec3Signal { type: 'vec3'; x: number; y: number; z: number }
/** An ordered list of point sequences (strokes). A single curve or polygon
 * is one stroke; a drawable canvas carries several. Stored literals in node
 * values remain canonical "x,y x,y|…" strings (see draw/sketch.ts). */
export interface PointsSignal {
  type: 'points';
  strokes: Point[][];
}
export interface TableRow {
  name: string;
  v: number[];
}
/** Labelled numeric rows (charts). Stored literals remain CSV text. */
export interface TableSignal {
  type: 'table';
  rows: TableRow[];
}
export type Signal =
  | BundleSignal
  | ClosureSignal
  | Vec2Signal
  | Vec3Signal
  | PointsSignal
  | TableSignal
  | import('./element').ElementField
  | import('./rigFlow').RigSignal
  | Set3
  | Surface3
  | number
  | string
  | Reference
  | Geometry
  | Picture
  | SoundBus
  | Force
  | Fluid
  | Volume;
export type Signals = Partial<Record<string, Signal>>;
export interface Driver {
  motion?: boolean;
  owner: string;
  layer: string;
  key: string;
  value: number;
  node: string;
}
export interface GraphResult {
  surfaces?: Map<string, Surface3>;
  rigs?: Map<string, import('@/model/types').Skeleton2>;
  cloth: Map<string, ClothSurface>;
  values: Map<string, Signals>;
  inputs: Map<string, Signals>;
  issues: Map<string, string>;
  drivers: Driver[];
  patches: Map<string, Record<string, string | Point[]>>;
  images: Picture[];
  audio: SoundBus[];
  replaceImage: Set<string>;
  replaceAudio: Set<string>;
  /** Per-node evaluation milliseconds; only filled when the program was
   * compiled with `{ timing: true }` (the Profile graph action). */
  times?: Map<string, number>;
}
