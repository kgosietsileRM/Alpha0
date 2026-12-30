import { clamp, mix, seedRand } from '@/model/math';
import type { Box, Point } from '@/model/types';
import type { NumericInput } from './signals';
import type { GraphNode, Signal, Signals, Picture, Geometry, ClothSurface } from './types';

/** No solver buffers or render surfaces are serialized with the document. */
export interface DynamicsContext {
  n: GraphNode;
  input: Signals;
  x: NumericInput;
  color: (key: string) => string;
  read: (key: string, frame?: number) => number;
  /** True when a port is wired (or holds an assigned literal) — distinguishes
   * a real Vector signal from the evaluator's zero default. */
  wired: (key: string) => boolean;
  warn: (reason: string) => Signals;
  time: number;
  frame: number;
  fps: number;
  /** Geometry has priority over the outline extracted from an optional member. */
  source?: Geometry;
  artwork?: Picture;
  artBox?: Box;
  colliders: Collider[];
  onCloth: (surface: ClothSurface) => void;
}
/** Read a vec2/vec3 signal as an XY point, for nodes that accept a whole
 * Position vector beside their legacy X/Y pair. Undefined otherwise. */
export const vecPoint = (v: unknown): { x: number; y: number } | undefined => {
  if (typeof v === 'object' && v !== null) {
    const o = v as { type?: string; x?: unknown; y?: unknown };
    if ((o.type === 'vec2' || o.type === 'vec3') && typeof o.x === 'number' && typeof o.y === 'number')
      return { x: o.x, y: o.y };
  }
  return undefined;
};
export interface Collider {
  kind: 'collider';
  shape: string;
  x: number;
  y: number;
  width: number;
  height: number;
  contour?: Geometry;
  bounce: number;
  friction: number;
}
export type Effector =
  | Collider
  | { kind: 'wind'; x: number; y: number; gust: number; frequency: number }
  | { kind: 'drag'; drag: number; friction: number }
  | { kind: 'radial'; x: number; y: number; radius: number; spin: number; pull: number }
  | { kind: 'turbulence'; size: number; strength: number; rate: number; seed: number };
export interface Force {
  type: 'force';
  fields: Effector[];
}
export interface Inlet {
  contour?: Geometry;
  outline?: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rate: number;
  mode: string;
}
export interface Current {
  kind: 'current';
  x: number;
  y: number;
  radius: number;
  spin: number;
}
/** A fluid socket is an immutable simulation description. A numeric probe or
 * renderer can request its solution without advancing any timeline state. */
export interface FlowRecipe {
  width: number;
  height: number;
  cols: number;
  rows: number;
  open: boolean;
  sources: Inlet[];
  fields: (Effector | Current)[];
  lift: number;
  drift: number;
  viscosity: number;
  decay: number;
  swirl: number;
  pressure: number;
  mode: string;
  duration: number;
  speed: number;
}
export interface Fluid {
  type: 'fluid';
  time: number;
  recipe: FlowRecipe;
}
export type RGB = [number, number, number];
export interface Material {
  light: RGB;
  shadow: RGB;
  angle: number;
  power: number;
  absorption: RGB;
  emission: RGB;
  threshold: number;
}
export interface Bounds3 {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
}
export interface Volume extends Bounds3 {
  type: 'volume';
  size: number;
  material: Material;
  grid: () => Float32Array;
}
export interface Raster {
  cols: number;
  rows: number;
  width: number;
  height: number;
  x: number;
  y: number;
  pixels: () => Uint8ClampedArray;
}
export const objectSignal = <T extends 'fluid' | 'force' | 'volume' | 'geometry' | 'image'>(
  s: Signal | undefined,
  type: T
) => (typeof s === 'object' && s.type === type ? s : undefined) as Extract<Signal, { type: T }> | undefined;
export const gridSide = (n: number) => Math.round(clamp(n, 12, 60));
export const positive = (n: number) => clamp(Math.abs(n), 1, 16000);
export const unit = (n: number) => clamp(n, 0, 1);
export const smooth = (n: number) => {
  const t = unit(n);
  return t * t * (3 - 2 * t);
};
export const colorParts = (color: string): RGB =>
  [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255) as RGB;
/** Per-frame lazy evaluation also keeps audio playback, bypass, and scrubbing
 * through a graph that is not on screen from rasterizing unused 3D volumes. */
export function lazy<T>(create: () => T) {
  let data: T | undefined;
  return () => (data ??= create());
}
export function rasterImage(raster: Raster): Picture {
  return { type: 'image', parts: [{ raster: { ...raster, pixels: lazy(raster.pixels) } }] };
}
export function circlePath(x: number, y: number, r: number, segments = 10): Geometry['paths'][number] {
  return {
    closed: true,
    points: Array.from({ length: segments }, (_, i): Point => {
      const a = (i * 2 * Math.PI) / segments;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    }),
  };
}

// A tile of seeded lattice values is shared, not regenerated for every sample.
const random = seedRand(19417);
const lattice = Float32Array.from({ length: 32 ** 3 }, random);
export function noise3(x: number, y: number, z: number, seed: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z);
  const tx = x - i,
    ty = y - j,
    tz = z - k;
  const a = tx * tx * (3 - 2 * tx),
    b = ty * ty * (3 - 2 * ty),
    c = tz * tz * (3 - 2 * tz);
  const u = (i + Math.imul(seed, 13)) & 31,
    v = ((j + Math.imul(seed, 29)) & 31) << 5,
    w = ((k + (seed >> 2) + Math.imul(seed, 5)) & 31) << 10;
  const p = (u + 1) & 31,
    q = (v + 32) & 992,
    r = (w + 1024) & 31744;
  return mix(
    mix(mix(lattice[u | v | w], lattice[p | v | w], a), mix(lattice[u | q | w], lattice[p | q | w], a), b),
    mix(mix(lattice[u | v | r], lattice[p | v | r], a), mix(lattice[u | q | r], lattice[p | q | r], a), b),
    c
  );
}
export function fractal(x: number, y: number, z: number, seed: number) {
  return (
    noise3(x, y, z, seed) * 0.53 +
    noise3(y * 2.06 + 1, z * 2.06, x * 2.06, seed + 3) * 0.265 +
    noise3(z * 4.13, x * 4.13 - 2, y * 4.13, seed + 7) * 0.14 +
    noise3(x * 8.5, y * 8.5, z * 8.5 + 3, seed + 11) * 0.065
  );
}
