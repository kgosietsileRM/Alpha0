import type { Kind } from './specs';
/** A clip is still a normal, selectable layer. Lanes are an editorial view of
 * those layers, not a second clock, media store or copy of the artwork. */
export type Domain = 'audio' | 'image';
export type Settings = Record<string, number>;
export interface Unit {
  id: string;
  kind: Kind;
  off?: boolean;
  settings?: Settings;
  /** Channel inserts only; legacy and clip chains remain dense. */
  slot?: number;
  wet?: number;
  sync?: number;
  bpm?: number;
}
export interface Pass {
  id: string;
  kind: Kind;
  values: Settings;
  wet?: number;
}
export const wipes = ['Dissolve', 'Wipe right', 'Wipe left', 'Iris', 'Dip to black'] as const;
export const bands = ['Full', 'Bass', 'Mid', 'Treble'] as const;
export type Band = (typeof bands)[number];
export interface Cut {
  from: string;
  via: 'Overlap' | 'Handles';
  kind: (typeof wipes)[number];
  picture: number;
  sound: number;
  curve: 'Linear' | 'Equal power';
}
export interface Reaction {
  source: string;
  band: Band;
  low: number;
  high: number;
  smooth: number;
  gain: number;
  key: string;
  off?: boolean;
}
export interface Clip {
  lane?: string;
  pair?: string;
  silent?: boolean;
  reference?: boolean;
  cut?: Cut;
  rack?: Unit[];
  takes?: string[];
  /** Clip-local origin of each cropped retake, relative to the first recording. */
  takeStarts?: Record<string, number>;
  react?: Reaction;
}
export type Channel = 'video' | 'audio' | 'bus' | 'return' | 'master';
export interface Strip {
  id: string;
  kind: Channel;
  name: string;
  level: number;
  pan: number;
  mute?: boolean;
  solo?: boolean;
  route?: string;
  sends?: Record<string, number>;
  rack?: Unit[];
  bypassRack?: boolean;
  capacity?: number;
  duck?: { source: string; depth: number };
}
export type Placement = 'Combined' | 'Linked rows' | 'Picture only' | 'Sound only';
export interface Place {
  frame: number;
  lane?: string;
  at?: string;
  reference?: boolean;
  mode: Placement;
  start?: number;
  end?: number;
}
