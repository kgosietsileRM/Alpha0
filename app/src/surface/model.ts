import type { Box, Layer, Point, Project, Scene } from '@/model/types';
import { uid } from '@/model/math';
import { prop } from '@/model/tracks';
import { makeLayer } from '@/model/factory';
import { settings } from '@/studio/settings';
export const channels = {
  base: 'Base color',
  alpha: 'Opacity',
  normal: 'Normal',
  height: 'Height / bump',
  rough: 'Roughness',
  metal: 'Metalness',
  ao: 'Ambient occlusion',
  emit: 'Emission',
} as const;
export type MapID = keyof typeof channels;
export const ids = Object.keys(channels) as MapID[];
export const sources = [
  'Color',
  'Artwork',
  'Image',
  'Layer',
  'Composition',
  'Weave',
  'Checks',
  'Stripes',
  'Dots',
  'Grain',
  'Marble',
  'Tiles',
  'Gradient',
  'Radial',
  'Clouds',
  'Wood',
  'Bricks',
  'Waves',
  'Cells',
  'Rings',
] as const;
export const modes = ['Repeat', 'Clamp', 'Mirror'] as const;
export const styles = ['Soft', 'Cel', 'Unlit'] as const;
export type Style = (typeof styles)[number];
export const tips = ['Round', 'Square', 'Star', 'Ring', 'Image', 'Erase'] as const;
export type Dab = {
  tip: (typeof tips)[number];
  size: number;
  opacity: number;
  softness?: number;
  spacing?: number;
  mirror?: 'X' | 'Y' | 'Both';
  color: string;
  ref?: string;
  points: Point[];
};
export const blends = {
  Normal: 'source-over',
  Multiply: 'multiply',
  Screen: 'screen',
  Overlay: 'overlay',
  'Soft light': 'soft-light',
  'Hard light': 'hard-light',
  Add: 'lighter',
  Lighten: 'lighten',
  Darken: 'darken',
  'Color dodge': 'color-dodge',
  'Color burn': 'color-burn',
  Difference: 'difference',
  Exclusion: 'exclusion',
  Hue: 'hue',
  Saturation: 'saturation',
  Color: 'color',
  Luminosity: 'luminosity',
  Erase: 'destination-out',
} as const satisfies Record<string, GlobalCompositeOperation>;
export type Blend = keyof typeof blends;
export const maskModes = ['Luminance', 'Alpha', 'Red', 'Green', 'Blue'] as const;
export const maxLayers = 16;
/** A source is evaluated in its own UV domain. A mask is in the same
 * coordinate space as its source, with a second, independent transform. */
export interface TextureSource {
  seed?: number;
  contrast?: number;
  brightness?: number;
  stretch?: number;
  flipX?: boolean;
  flipY?: boolean;
  src: (typeof sources)[number];
  color: string;
  other: string;
  strength: number;
  enabled: boolean;
  density: number;
  ref?: string;
  paint?: Dab[];
  scale: number;
  angle: number;
  u: number;
  v: number;
  tiling: (typeof modes)[number];
}
export interface LayerMask extends TextureSource {
  mode: (typeof maskModes)[number];
  invert: boolean;
}
export interface Coat extends TextureSource {
  key: string;
  name: string;
  blend: Blend;
  mask?: LayerMask;
  clip?: boolean;
}
/** The original channel is the foundation. Existing projects stay valid;
 * its UV controls and strength still operate on the complete channel. */
export interface MapLayer extends TextureSource {
  layers?: Coat[];
  mask?: LayerMask;
  hidden?: boolean;
}
export const materialInputs = (m: Material): TextureSource[] =>
  ids.flatMap((k) => [m.maps[k], ...(m.maps[k].layers ?? [])].flatMap((a) => (a.mask ? [a, a.mask] : [a])));
export function coat(k: MapID, src: TextureSource['src'] = 'Color', name = 'New layer'): Coat {
  return { ...mapLayer(k, src), enabled: true, key: uid(), name, blend: 'Normal' };
}
export function layerMask(k: MapID, white = true): LayerMask {
  return {
    ...mapLayer(k, 'Color', white ? '#ffffff' : '#000000', white ? '#000000' : '#ffffff'),
    enabled: true,
    mode: 'Luminance',
    invert: false,
  };
}
export type LightType = 'Point' | 'Directional' | 'Ambient';
export type Light2 = { kind: LightType; color: string };
export type Material = {
  id: string;
  name: string;
  maps: Record<MapID, MapLayer>;
  size: number;
  smooth: boolean;
  style: Style;
  bands: number;
  shadow: string;
  rimColor: string;
  ambient: number;
  edge: number;
  spec: number;
  emboss: number;
  curvature: number;
  glow: number;
};
export interface Binding {
  id: string;
  box: Box;
  n: number;
  anchors: Point[];
  grid?: Point[];
  /** Optional second lattice in the same rest domain, mixed by mt_warp. */
  warp?: Point[];
  receiver: 'Scene' | 'Only' | 'Local' | 'Scene + local' | 'Off';
  light?: string;
  local: Light2;
  style?: Style;
  origin?: 'Center' | 'Top left';
}
export interface SurfacePass {
  target: string;
  flags?: Partial<Material>;
  params?: Record<string, number>;
  images?: Partial<Record<MapID, import('@/nodes/types').Picture>>;
  owner?: Layer;
  light?: Light2;
}
export type Capture = { map: 'albedo' | 'normal' | 'orm' | 'emit'; layer: string };
export type Maps3 = Partial<Record<'orm' | 'normal' | 'emit', HTMLCanvasElement>>;
export const baseColor: Record<MapID, string> = {
  base: '#f36e44',
  alpha: '#ffffff',
  normal: '#8080ff',
  height: '#808080',
  rough: '#8c8c8c',
  metal: '#090909',
  ao: '#ffffff',
  emit: '#000000',
};
export const swatches = ['Ink', 'Denim', 'Copper', 'Limestone', 'Check', 'Neon', 'Ceramic'] as const;
export type Swatch = (typeof swatches)[number];
export function mapLayer(
  id: MapID,
  src: MapLayer['src'] = 'Color',
  color = baseColor[id],
  other = '#15263b'
): MapLayer {
  return {
    src,
    color,
    other,
    enabled: src !== 'Color' || ['base', 'rough', 'metal'].includes(id),
    strength: 100,
    density: 8,
    scale: 100,
    u: 0,
    v: 0,
    angle: 0,
    tiling: settings().mapMode as MapLayer['tiling'],
  };
}
export function surface(name: Swatch = 'Ink', config = settings()): Material {
  const m: Material = {
    id: uid(),
    name,
    maps: Object.fromEntries(ids.map((id) => [id, mapLayer(id)])) as Material['maps'],
    size: +config.mapSize,
    smooth: config.filter === 'Smooth',
    style: config.lightStyle as Style,
    bands: +config.bands,
    shadow: '#211932',
    rimColor: '#ffcf9c',
    ambient: 28,
    edge: 17,
    spec: 42,
    emboss: 48,
    curvature: 62,
    glow: 80,
  };
  const a = m.maps;
  switch (name) {
    case 'Ink':
      a.base.src = 'Artwork';
      m.spec = 12;
      break;
    case 'Denim':
      a.base = mapLayer('base', 'Weave', '#66acce', '#192e59');
      a.height = mapLayer('height', 'Weave', '#d8d8d8', '#343434');
      a.rough.color = '#bebebe';
      m.curvature = 50;
      m.edge = 23;
      break;
    case 'Copper':
      a.base = mapLayer('base', 'Grain', '#ed995a', '#8f411e');
      a.rough = mapLayer('rough', 'Grain', '#2d2d2d', '#797979');
      a.metal.color = '#e8e8e8';
      m.spec = 82;
      m.edge = 32;
      break;
    case 'Limestone':
      a.base = mapLayer('base', 'Marble', '#efe8d5', '#866856');
      a.height = mapLayer('height', 'Marble', '#909090', '#585858');
      m.emboss = 20;
      break;
    case 'Check':
      a.base = mapLayer('base', 'Checks', '#f45b4b', '#ffe6ab');
      a.height = mapLayer('height', 'Weave', '#c0c0c0', '#515151');
      m.emboss = 17;
      m.spec = 20;
      break;
    case 'Neon':
      a.base = mapLayer('base', 'Tiles', '#181f33', '#44edca');
      a.emit = mapLayer('emit', 'Tiles', '#000000', '#27ddb2');
      a.height = mapLayer('height', 'Tiles', '#c0c0c0', '#272727');
      m.edge = 30;
      m.rimColor = '#8ffff1';
      break;
    case 'Ceramic':
      a.base = mapLayer('base', 'Dots', '#ff9466', '#247c78');
      a.height = mapLayer('height', 'Dots', '#aaaaaa', '#515151');
      a.rough.color = '#2c2c2c';
      m.spec = 76;
      break;
  }
  for (const map of Object.values(a)) map.tiling = config.mapMode as MapLayer['tiling'];
  return m;
}
export const overrides = {
  mt_scale: ['UV scale', 100, 1, 1000],
  mt_u: ['Offset U', 0, -300, 300],
  mt_v: ['Offset V', 0, -300, 300],
  mt_turn: ['Rotation', 0, -360, 360],
  mt_mix: ['Surface mix', 100, 0, 100],
  mt_warp: ['UV warp', 100, 0, 100],
  mt_normal: ['Normals', 100, 0, 300],
  mt_rough: ['Roughness bias', 0, -100, 100],
  mt_metal: ['Metalness bias', 0, -100, 100],
  mt_glow: ['Emission gain', 100, 0, 500],
  mt_rim: ['Rim gain', 100, 0, 300],
  mt_receive: ['Light response', 100, 0, 300],
} as const;
export const lightKeys = {
  lt_power: ['Intensity', 115, 0, 600],
  lt_angle: ['Direction', -133, -180, 180],
  lt_height: ['Elevation', 48, 1, 90],
  lt_radius: ['Falloff radius', 720, 1, 6000],
  lt_falloff: ['Falloff', 120, 0, 500],
  lt_r: ['Red', 255, 0, 255],
  lt_g: ['Green', 229, 0, 255],
  lt_b: ['Blue', 193, 0, 255],
} as const;
export const localKeys = {
  lt_x: ['Local X', -40, -200, 200],
  lt_y: ['Local Y', -35, -200, 200],
  ...lightKeys,
} as const;
export const definitions = {
  ...overrides,
  ...localKeys,
  x: ['Position X', 0, -5000, 5000],
  y: ['Position Y', 0, -5000, 5000],
} as const;
export type Channel = keyof typeof definitions;
export function addTracks(l: Layer, defs: Partial<typeof definitions>) {
  for (const [id, def] of Object.entries(defs)) {
    if (!l.props[id]) prop(l, id).v = def[1];
    prop(l, id).label = (id.startsWith('mt_') ? 'Surface · ' : 'Light · ') + def[0];
  }
}
export function lightLayer(sc: Scene, kind: LightType = 'Point') {
  const l = makeLayer('light', '2D ' + kind.toLowerCase() + ' light', '', sc, '#ffd380');
  l.light2 = { kind, color: '#ffe5c1' };
  l.icon = 'Sun';
  addTracks(l, lightKeys);
  prop(l, 'x').v = sc.w * 0.35;
  prop(l, 'y').v = sc.h * 0.26;
  prop(l, 'lt_radius').v = Math.round(0.66 * sc.w);
  return l;
}
export const accepts = (l: Layer) =>
  ['shape', 'vector', 'drawing', 'image', 'text', 'solid', 'comp'].includes(l.type) &&
  (!l.space || l.space.role === 'Card');
const col = (v: string) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const id = (v: string) =>
  typeof v === 'string' &&
  !['__proto__', 'constructor', 'prototype'].includes(v) &&
  /^[a-zA-Z0-9_-]{1,64}$/.test(v);
const nums = (vals: number[]) => vals.every((x) => Number.isFinite(x) && Math.abs(x) < 1e8);
const points = (p: Point[], max: number) =>
  Array.isArray(p) && p.length <= max && p.every((q) => Array.isArray(q) && q.length === 2 && nums(q));
const light = (o: Light2) => o && ['Point', 'Directional', 'Ambient'].includes(o.kind) && col(o.color);
const optionalFlag = (v: unknown) => v === undefined || typeof v === 'boolean';
const within = (v: number | undefined, lo: number, hi: number) =>
  v === undefined || (Number.isFinite(v) && v >= lo && v <= hi);
function sourceIssue(a: TextureSource) {
  if (
    !sources.includes(a.src) ||
    !col(a.color) ||
    !col(a.other) ||
    !modes.includes(a.tiling) ||
    !nums([a.strength, a.scale, a.angle, a.u, a.v, a.density]) ||
    a.scale < 0.01 ||
    a.scale > 1e5 ||
    a.strength < 0 ||
    a.strength > 100 ||
    a.density < 1 ||
    a.density > 128 ||
    typeof a.enabled !== 'boolean' ||
    (a.ref !== undefined && a.ref !== '' && !id(a.ref)) ||
    !optionalFlag(a.flipX) ||
    !optionalFlag(a.flipY) ||
    !within(a.stretch, 1, 1000) ||
    !within(a.seed, 0, 65535) ||
    !within(a.contrast, 0, 400) ||
    !within(a.brightness, -100, 100)
  )
    return 'Invalid texture';
  if (
    a.paint !== undefined &&
    (!Array.isArray(a.paint) ||
      a.paint.length > 2000 ||
      a.paint.some(
        (d) =>
          !tips.includes(d.tip) ||
          !col(d.color) ||
          !nums([d.size, d.opacity]) ||
          d.size <= 0 ||
          d.size > 200 ||
          d.opacity < 0 ||
          d.opacity > 100 ||
          !points(d.points, 4096) ||
          !within(d.softness, 0, 100) ||
          !within(d.spacing, 1, 200) ||
          (d.mirror !== undefined && !['X', 'Y', 'Both'].includes(d.mirror)) ||
          (d.ref && !id(d.ref))
      ))
  )
    return 'Invalid texture paint';
}
const validMask = (mask: LayerMask | undefined) =>
  mask === undefined ||
  (!!mask &&
    typeof mask === 'object' &&
    typeof mask.invert === 'boolean' &&
    maskModes.includes(mask.mode) &&
    !('mask' in mask) &&
    !('layers' in mask) &&
    !sourceIssue(mask));
export function surfaceIssue(p: Project) {
  try {
    const list = p.materials ?? [];
    if (!Array.isArray(list) || list.length > 256 || new Set(list.map((m) => m.id)).size !== list.length)
      return 'Invalid material library';
    for (const m of list) {
      if (
        !id(m.id) ||
        typeof m.name !== 'string' ||
        m.name.length > 96 ||
        ![128, 256, 512, 1024].includes(m.size) ||
        !styles.includes(m.style) ||
        !col(m.shadow) ||
        !col(m.rimColor) ||
        !nums([m.bands, m.edge, m.spec, m.emboss, m.ambient, m.curvature, m.glow]) ||
        m.bands < 2 ||
        m.bands > 10 ||
        typeof m.smooth !== 'boolean'
      )
        return 'Invalid material';
      for (const k of ids) {
        const a = m.maps[k];
        const error = sourceIssue(a);
        if (error) return error;
        if (!optionalFlag(a.hidden) || !validMask(a.mask)) return 'Invalid texture mask';
        if (a.layers !== undefined) {
          if (
            !Array.isArray(a.layers) ||
            a.layers.length > maxLayers ||
            new Set(a.layers.map((t) => t.key)).size !== a.layers.length
          )
            return 'Invalid texture stack';
          for (const t of a.layers) {
            if (
              !id(t.key) ||
              typeof t.name !== 'string' ||
              t.name.length > 64 ||
              !Object.hasOwn(blends, t.blend) ||
              !optionalFlag(t.clip) ||
              'layers' in t ||
              sourceIssue(t) ||
              !validMask(t.mask)
            )
              return 'Invalid texture layer';
          }
        }
      }
    }
    for (const sc of Object.values(p.scenes))
      for (const l of sc.layers) {
        if (l.light2 !== undefined && (!light(l.light2) || l.type !== 'light' || l.space))
          return 'Invalid 2D light';
        const a = l.surface;
        if (a === undefined) continue;
        if (
          !a ||
          !id(a.id) ||
          !list.some((m) => m.id === a.id) ||
          !Array.isArray(a.box) ||
          a.box.length !== 4 ||
          !nums(a.box) ||
          Math.min(a.box[2], a.box[3]) <= 0 ||
          !Number.isInteger(a.n) ||
          a.n < 2 ||
          a.n > 48 ||
          !points(a.anchors, 512) ||
          (a.grid !== undefined && (!points(a.grid, 2500) || a.grid.length !== (a.n + 1) ** 2)) ||
          (a.warp !== undefined && (!points(a.warp, 2500) || a.warp.length !== (a.n + 1) ** 2)) ||
          (a.origin !== undefined && !['Center', 'Top left'].includes(a.origin)) ||
          (a.light && !id(a.light)) ||
          !light(a.local) ||
          !['Off', 'Scene', 'Scene + local', 'Local', 'Only'].includes(a.receiver) ||
          (a.style && !styles.includes(a.style))
        )
          return 'Invalid material binding';
      }
  } catch {
    return 'Invalid surface data';
  }
}
