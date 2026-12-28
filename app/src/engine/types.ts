import type { Stage } from '@/space/scene';
import type { RenderMode } from '@/space/data';
/** These heavy browser objects never go into Zustand snapshots or project files. */
export interface Sound {
  channels: Float32Array[];
  sr: number;
  peaks: Float32Array;
  duration: number;
}
export interface Source extends Partial<Sound> {
  img?: HTMLImageElement;
  video?: HTMLVideoElement;
  w?: number;
  h?: number;
}
export type Samples = Map<string, HTMLCanvasElement>;
export interface PaintOptions {
  surf?: import('@/surface/model').SurfacePass;
  captureMap?: import('@/surface/model').Capture;
  textureStack?: string[];
  depth?: number;
  renderer3?: RenderMode;
  capture3?: (stage: Stage) => void;
  only?: string[] | null;
  /** Internal group-isolation recursion, not persisted in projects. */
  groupEffects?: boolean;
  skipGroups?: string[];
  groupOpacityStop?: string;
  output?: boolean;
  proof?: boolean;
  noSky?: boolean;
  videoFrames?: Samples;
  // Two simultaneous instances of a nested video can have different clocks.
  monitorPath?: string;
  // Only the monitor's A pass can bypass clip processors. Neither side is cached.
  compareInput?: string;
  throughUnit?: string;
  // The floating effect monitor samples the isolated layer just before an insert.
  inputStage?: { layer: string; unit: string };
}
export type Ctx = CanvasRenderingContext2D;
export type RenderTask = { cancel: boolean };
