import type { Box, Point } from '@/model/types';

/** Authored rest coordinates always live in the rig layer's plane. A target in
 * Scene space is converted into that plane at the frame being evaluated. */
export interface JointRules {
  limits?: Point;
  pivot?: Point;
  centre?: Point;
  softness?: number;
  swing?: 'Hard' | 'Soft';
  driver?: 'Protect' | 'Offset';
}
export interface Magnet {
  id: string;
  bone: string;
  kind: 'Tip' | 'Weld';
  space: 'Rig' | 'Scene' | 'Bone';
  follow?: string;
  mode: 'Hard' | 'Soft';
  target: Point;
  offset: Point;
  strength: number;
  priority: number;
  enabled: boolean;
  locked?: boolean;
  free?: boolean;
  bend?: 'Auto' | 'Clockwise' | 'Counterclockwise';
  /** Ordered distal-to-proximal set. Non-members are never adjusted. */
  group: string[];
  /** Scene anchor, independent of the ordinary (possibly animated) target. */
  plant?: Point;
  span?: ContactWindow;
}
export interface ContactWindow {
  start: number;
  end: number;
  attack?: number;
  release: number;
}
export interface PoseLoop {
  start: number;
  end: number;
  cycles: number;
  pause: number;
  /** Number of frames over which continuous joint channels return to the first pose. */
  blend?: number;
}
export type Values = Record<string, number>;
export interface Pose {
  id: string;
  name: string;
  values: Values;
}
export interface TurnView extends Pose {
  hidden: string[];
  swaps: Record<string, string>;
}
export const expressions = ['Neutral', 'Happy', 'Sad', 'Angry', 'Surprised', 'Blink'] as const;
export const features = ['Left eye', 'Right eye', 'Left brow', 'Right brow', 'Mouth', 'Jaw'] as const;
export type Feature = (typeof features)[number];
export interface FacePoint {
  bone: string;
  feature: Feature;
  amount: number;
}
export interface Texture {
  asset: string;
  bounds: Box;
  rotation: number;
}
export interface Part {
  layer: string;
  bone: string;
  kind: 'Cutout' | 'Mesh';
  registration: Point;
  symbol?: string;
  opacity?: number;
  hidden?: boolean;
  fill?: string;
  texture?: Texture;
}
/** Linked art only, never transforms or references to a second skeleton. */
export interface SymbolArt {
  id: string;
  name: string;
  layer: string;
  registration: Point;
  frame: number;
}
export interface Coverage {
  w: number;
  h: number;
  runs: number[];
}
export type BrushOp = 'Add' | 'Subtract' | 'Replace' | 'Smooth';
export const shapes = ['Linear', 'Sine', 'Ease in', 'Ease out', 'Ease in-out', 'Curve', 'Falloff'] as const;
export type Factor = {
  shape: (typeof shapes)[number];
  strength: number;
  power: number;
  on: 'Weights' | 'Deformation';
};
export interface Pin {
  index: number;
  strength: number;
}
/** Store changes only for vertices that receive a stroke on this frame. */
export interface WeightKey {
  bone: string;
  f: number;
  samples: Point[];
  hold?: boolean;
}
export interface Surface {
  id: string;
  layer?: string;
  symbol?: string;
  box: Box;
  kind: 'Grid' | 'Silhouette';
  steps: number;
  rest: Point[];
  faces: number[];
  mask?: Coverage;
  weights: number[][];
  pins: Pin[];
  keys: WeightKey[];
  factor?: Factor;
  /** Optional hinge-volume correction after normalized weight evaluation. */
  volume?: number;
}
export interface RigFeatures {
  magnets?: Magnet[];
  loop?: PoseLoop;
  poses?: Pose[];
  views?: TurnView[];
  face?: FacePoint[];
  faceTiming?: 'Stepped' | 'Blend' | 'Independent';
  parts?: Part[];
  symbols?: SymbolArt[];
  surfaces?: Surface[];
}
export interface LocalMotion {
  layer: string;
  channels: Record<string, string>;
  /** These detached target slots are absolute scene positions. */
  plants?: string[];
  weights: { id: string; keys: WeightKey[]; mapping?: { count: number; stamp: number } }[];
}
export const faceKey = 'j2_face',
  blinkKey = 'j2_blink',
  viewKey = 'j2_view';
export const magnetKey = (m: Magnet, k: 'x' | 'y' | 'gain' | 'on') => `j2_m_${m.id}_${k}`;
export const offsetKey = (b: { id: string }) => `j2_${b.id}_trim`;
