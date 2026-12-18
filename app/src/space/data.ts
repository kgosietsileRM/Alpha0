import type { Picture } from '@/nodes/types';
import type { Layer, Scene, PropertyTrack } from '@/model/types';
import { prop } from '@/model/tracks';
import { clamp, copy } from '@/model/math';

export const shapes = [
  'Box',
  'Sphere',
  'Cylinder',
  'Cone',
  'Plane',
  'Floor',
  'Wall',
  'Capsule',
  'Torus',
  'Wedge',
] as const;
export const lights = ['Directional', 'Point', 'Spot', 'Ambient', 'Hemisphere'] as const;
export const modes = ['Wireframe', 'Solid', 'Unlit', 'Lit', 'Cinematic'] as const;
export const skies = ['Transparent', 'Solid', 'Gradient', 'Sky', 'Sunset', 'Night'] as const;
export const views = ['Camera', 'Perspective', 'Front', 'Top', 'Right', 'Left', 'Back'] as const;
export const roles = ['Block', 'Model', 'Card', 'Light', 'Camera', 'World', 'Control', 'Joint'] as const;
export type Role = (typeof roles)[number];
export type ViewName = (typeof views)[number];
export type RenderMode = (typeof modes)[number];
export type Triple = [number, number, number];
export interface BoneIK {
  end: number;
  target: string;
  pole?: string;
}
export interface Swatch3 {
  color?: string;
  rough?: number;
  metal?: number;
  glow?: number;
  mute?: boolean;
}
export interface FKPose {
  name: string;
  offsets: Record<string, number>;
}
export interface Spatial {
  focusTarget?: string;
  slots?: Record<string, Swatch3>;
  poses?: FKPose[];
  lighting?: 'Key' | 'Fill' | 'Rim' | 'Sky';
  role: Role;
  shape?: (typeof shapes)[number];
  light?: (typeof lights)[number];
  projection?: 'Perspective' | 'Orthographic';
  targetMode?: 'Free' | 'Target';
  billboard?: 'Off' | 'Full' | 'Upright';
  keepSize?: boolean;
  /** Unmodified legacy-camera depth to restore if a card is made flat again. */
  flatDepth?: PropertyTrack;
  shading?: 'Standard' | 'Unlit' | 'Original';
  sky?: (typeof skies)[number];
  ground?: string;
  cast?: boolean;
  receive?: boolean;
  constraint?: 'None' | 'Aim' | 'Follow' | 'Copy transform';
  target?: string;
  socket?: number;
  linked?: boolean;
  ikTarget?: string;
  pole?: string;
  clip?: number;
  clipB?: number;
  loop?: 'Loop' | 'Once' | 'Ping-pong';
  chains?: BoneIK[];
}
export interface SpaceSettings {
  mode?: RenderMode;
  output?: RenderMode | 'Match preview';
  shadows?: boolean;
  quality?: number;
  aa?: boolean;
  shadowSize?: number;
}
/** A sampled scene is an immutable description, never an actual WebGL object. Coordinates
 * in the renderer are relative to the scene centre, in px, down and away positive. */
export interface Entry {
  finish?: Surface3;
  offsets?: import('@/nodes/element').OffsetField[];
  id: string;
  name: string;
  o: Spatial;
  v: Record<string, number>;
  color: string;
  parent?: string;
  layer?: Layer;
  src?: string;
  texture?: Picture;
  generated?: { group: string; node: string; render?: string };
  hidden?: boolean;
}
export interface Set3 {
  type: 'space';
  items: Entry[];
  stage?: import('./stageLink').StageLink;
  renderer?: string;
  mode?: RenderMode;
}
export interface Surface3 {
  owner?: string;
  maps?: Partial<Record<import('@/surface/model').MapID, Picture>>;
  radiance?: string;
  normalScale?: number;
  bump?: number;
  occlusion?: number;
  coat?: number;
  polish?: number;
  sheen?: number;
  ior?: number;
  transmit?: number;
  thickness?: number;
  type: 'surface';
  texture?: Picture;
  color: string;
  rough: number;
  metal: number;
  glow: number;
  opacity: number;
  unlit: boolean;
}
export const isSpatial = (l?: Layer) => !!l?.space;
export const canCard = (l: Layer) =>
  ['image', 'drawing', 'video', 'shape', 'solid', 'vector', 'text', 'comp', 'guide'].includes(l.type);
export const focalDistance = (sc: Scene, lens = 32) => (sc.w * lens) / 36;
export const defaultSettings: Required<SpaceSettings> = {
  mode: 'Lit',
  output: 'Match preview',
  quality: 1,
  shadows: true,
  aa: true,
  shadowSize: 0,
};
export function settings(sc: Scene) {
  return { ...defaultSettings, ...sc.space };
}
export function defaultsFor(o: Spatial, sc: Scene): Record<string, number> {
  const h = sc.h;
  const size = Math.max(12, Math.round(h * 0.26));
  const common = {
    x: sc.w / 2,
    y: h / 2,
    z: 0,
    rx: 0,
    ry: 0,
    rot: 0,
    sx: 100,
    sy: 100,
    sz: 100,
    ax: 0,
    ay: 0,
    az: 0,
    opacity: 100,
    weight3: 100,
  };
  const surface = { rough: 48, metal: 10, glow: 0 };
  const target = { tx3: sc.w / 2, ty3: h / 2, tz3: 0 };
  switch (o.role) {
    case 'Camera':
      return {
        ...common,
        z: -focalDistance(sc),
        lens: 32,
        zoom: 100,
        focus: focalDistance(sc),
        focusBias: 0,
        dof: 0,
        shake: 0,
        ...target,
      };
    case 'World':
      return {
        ambient3: 1,
        exposure3: 1,
        reflect3: 0.58,
        bloom3: 30,
        fog3: 0,
        skyAngle: 0,
        contrast3: 100,
        saturation3: 100,
        warmth3: 0,
        vignette3: 0,
      };
    case 'Light':
      return {
        ...common,
        x: sc.w * 0.27,
        y: -h * 0.25,
        z: -h * 0.8,
        power3: o.light === 'Ambient' ? 1 : 3,
        range3: 3 * h,
        spot3: 42,
        ...target,
      };
    case 'Model':
      return {
        ...common,
        ...surface,
        modelSize: Math.round(h * 0.46),
        clipRate: 1,
        clipOffset: 0,
        clipBlend: 0,
        ikMix: 100,
        twist: 0,
      };
    case 'Card':
      return { ...common, parallax: 100 };
    case 'Joint':
      return { ...common, tip: size * 0.65, ikMix: 100, twist: 0 };
    case 'Block':
      return {
        ...common,
        ...surface,
        wide3: o.shape === 'Floor' ? h * 3 : o.shape === 'Wall' ? h * 1.55 : size,
        high3: o.shape === 'Floor' ? 12 : o.shape === 'Wall' ? h * 0.86 : size,
        deep3: o.shape === 'Floor' ? h * 2 : o.shape === 'Wall' ? 12 : size,
      };
    default:
      return common;
  }
}
export function installSpace(
  l: Layer,
  sc: Scene,
  o: Spatial,
  values: Record<string, number> = {},
  color?: string
) {
  const prior = l.space;
  l.space = { ...o };
  if (o.role === 'Card') {
    l.space.flatDepth = prior?.role === 'Card' ? prior.flatDepth : copy(l.props.z);
    // Re-spacing a rigged card must not discard its socket or local parent space.
    if (prior?.linked) Object.assign(l.space, { linked: true, socket: prior.socket });
  }
  const defaults = defaultsFor(o, sc);
  for (const [k, v] of Object.entries(defaults)) {
    // makeLayer centers all new layers. A new key light needs a visible angle.
    if (!l.props[k] || (!prior && o.role === 'Light' && (k === 'x' || k === 'y'))) prop(l, k).v = v;
  }
  for (const [k, v] of Object.entries(values)) prop(l, k).v = v;
  if (color) l.fill = color;
  if (o.role !== 'Card') l.unlink = true;
  return l;
}
export function flattenCard(l: Layer) {
  if (l.space?.role !== 'Card') return;
  if (l.space.flatDepth) l.props.z = l.space.flatDepth;
  else delete l.props.z;
  delete l.space;
}
export const boneKey = (index: number, k: string) => `bone${index}_${k}`;
export const toRad = (deg: number) => (deg * Math.PI) / 180;
export const toDeg = (rad: number) => (rad * 180) / Math.PI;
export const safeSize = (v: number) => clamp(Math.abs(v) || 1, 0.01, 1e6);
export const isVisual3 = (e: Entry) => ['Card', 'Block', 'Model'].includes(e.o.role);
export function layerEntry(
  l: Layer,
  sc: Scene,
  frame: number,
  read: (k: string) => number,
  force?: Role
): Entry {
  const o: Spatial = force && force !== l.space?.role ? { role: force } : { ...l.space! };
  const defaults: Record<string, number> = defaultsFor(o, sc);
  const v: Record<string, number> = {};
  for (const [k, base] of Object.entries(defaults))
    v[k] =
      l.props[k] || ['x', 'y', 'sx', 'sy', 'rot', 'opacity', 'z', 'ax', 'ay'].includes(k) ? read(k) : base;
  for (const k of Object.keys(l.props)) if (/^bone\d+_(?:rx|ry|rot|x|y|z)$/.test(k)) v[k] = read(k);
  const parent = l.parent && sc.layers.find((i) => i.id === l.parent && i.space)?.id;
  if (o.role === 'World') {
    v.x = 0;
    v.y = 0;
    v.z = 0;
  } else if (!parent) {
    v.x -= sc.w / 2;
    v.y -= sc.h / 2;
  }
  if ('tx3' in v) {
    v.tx3 -= sc.w / 2;
    v.ty3 -= sc.h / 2;
  }
  if (o.role === 'Model') {
    const source = l.remap ? read('source') : (l.freeze ?? (frame - l.in) * (l.rate ?? 1) + (l.offset ?? 0));
    v.clipTime = ((l.reverse ? l.out - l.in - 1 - source : source) / sc.fps) * v.clipRate + v.clipOffset;
  }
  return {
    id: l.id,
    name: l.name,
    layer: l,
    src: l.src,
    parent: parent || undefined,
    o,
    v,
    color: l.fill || '#e3eaf7',
  };
}
export function entry(
  sc: Scene,
  id: string,
  o: Spatial,
  values: Record<string, number> = {},
  color = '#ff844c'
): Entry {
  return {
    id,
    name: o.shape || o.role,
    o,
    v: { ...defaultsFor(o, sc), x: 0, y: 0, tx3: 0, ty3: 0, ...values },
    color,
  };
}
const compatibleRoles: Partial<Record<Role, string>> = {
  Block: 'model',
  Model: 'model',
  World: 'environment',
  Camera: 'camera',
  Control: 'null',
  Light: 'light',
  Joint: 'bone',
};
export function validateSpace(l: Layer) {
  const o = l.space;
  if (o === undefined) return;
  const ref = (x: unknown) => typeof x === 'string' && /^[a-zA-Z0-9_-]{0,64}$/.test(x);
  const joint = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= -1 && x <= 4095;
  const optional = (x: unknown, options: readonly string[]) =>
    x === undefined || (typeof x === 'string' && options.includes(x));
  if (
    !o ||
    !roles.includes(o.role) ||
    (o.role === 'Card' ? !canCard(l) : l.type !== compatibleRoles[o.role]) ||
    (o.flatDepth !== undefined &&
      (o.role !== 'Card' ||
        !o.flatDepth ||
        !Number.isFinite(o.flatDepth.v) ||
        !Array.isArray(o.flatDepth.keys))) ||
    !optional(o.shape, shapes) ||
    !optional(o.sky, skies) ||
    !optional(o.light, lights) ||
    !optional(o.projection, ['Perspective', 'Orthographic']) ||
    !optional(o.targetMode, ['Free', 'Target']) ||
    !optional(o.shading, ['Standard', 'Original', 'Unlit']) ||
    !optional(o.billboard, ['Off', 'Upright', 'Full']) ||
    !optional(o.constraint, ['None', 'Aim', 'Follow', 'Copy transform']) ||
    !optional(o.loop, ['Once', 'Loop', 'Ping-pong']) ||
    (o.ground !== undefined && !/^#[\da-f]{6}$/i.test(o.ground)) ||
    !optional(o.lighting, ['Key', 'Fill', 'Rim', 'Sky']) ||
    (o.slots !== undefined &&
      (o.role !== 'Model' ||
        !o.slots ||
        typeof o.slots !== 'object' ||
        Array.isArray(o.slots) ||
        Object.entries(o.slots).some(
          ([key, slot]) =>
            !/^\d{1,5}$/.test(key) ||
            !slot ||
            typeof slot !== 'object' ||
            (slot.color !== undefined && !/^#[\da-f]{6}$/i.test(slot.color)) ||
            (slot.mute !== undefined && typeof slot.mute !== 'boolean') ||
            [slot.rough, slot.metal, slot.glow].some((n) => n !== undefined && !Number.isFinite(n))
        ))) ||
    (o.poses !== undefined &&
      (o.role !== 'Model' ||
        !Array.isArray(o.poses) ||
        o.poses.length > 32 ||
        o.poses.some(
          (p) =>
            !p ||
            typeof p.name !== 'string' ||
            p.name.length > 60 ||
            !p.offsets ||
            typeof p.offsets !== 'object' ||
            Object.entries(p.offsets).some(
              ([key, v]) => !/^bone\d{1,4}_(?:x|y|z|rot|rx|ry)$/.test(key) || !Number.isFinite(v)
            )
        ))) ||
    [o.target, o.ikTarget, o.pole, o.focusTarget].some((x) => x !== undefined && !ref(x)) ||
    [o.clip, o.clipB, o.socket].some((x) => x !== undefined && !joint(x)) ||
    [o.linked, o.cast, o.receive, o.keepSize].some((x) => x !== undefined && typeof x !== 'boolean') ||
    (o.chains !== undefined &&
      (!Array.isArray(o.chains) ||
        o.chains.length > 64 ||
        o.chains.some(
          (c) => !c || !joint(c.end) || !ref(c.target) || (c.pole !== undefined && !ref(c.pole))
        )))
  )
    throw Error('Invalid spatial layer');
}

export function applySurface(e: Entry, mat?: Surface3, live = false) {
  if (mat && isVisual3(e)) {
    e.texture = mat.texture;
    e.color = mat.color;
    e.finish = mat;
    e.o.shading = mat.unlit ? 'Unlit' : 'Standard';
    Object.assign(e.v, {
      metal: mat.metal,
      rough: mat.rough,
      glow: mat.glow,
      opacity: live ? ((e.v.opacity ?? 100) * mat.opacity) / 100 : mat.opacity,
    });
  }
  return e;
}
