import { isTauri } from '@tauri-apps/api/core';
import { curve } from '@/model/interpolate';
import { clearRawSamples, installRawSamples } from '@/model/timelineCache';
import type { Layer, PropertyTrack, Scene } from '@/model/types';
import { workingProject } from '@/state/editor';
import { invokeNative } from './native';

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_FRAMES = 100_000;
const MAX_TRACKS = 4096;
const KEY_BYTES = 49;

const BEFORE: Record<string, number> = {
  Cycle: 1,
  'Ping-pong': 2,
  Continue: 3,
};

const EASE: Record<string, number> = {
  Hold: 1,
  Spring: 2,
  Elastic: 3,
  Bounce: 4,
  Linear: 5,
};

function tracksIn(sc: Scene): PropertyTrack[] {
  const tracks = new Set<PropertyTrack>();
  const scenes = workingProject().scenes;
  const seen = new Set<string>();
  const queue: Scene[] = [sc];
  while (queue.length) {
    const current = queue.shift()!;
    if (seen.has(current.id)) continue;
    seen.add(current.id);
    for (const layer of current.layers as Layer[]) {
      for (const track of Object.values(layer.props ?? {})) {
        if (!track || typeof track !== 'object') continue;
        tracks.add(track);
        if (track.bake?.original) tracks.add(track.bake.original);
      }
      if (layer.child && scenes[layer.child]) queue.push(scenes[layer.child]);
    }
  }
  return [...tracks];
}

function encodable(track: PropertyTrack) {
  if (!track.keys || track.keys.length < 2 || track.control === 'fixed') return false;
  if (!Number.isFinite(track.v)) return false;
  return track.keys.every((key) => Number.isFinite(key.f) && Number.isFinite(key.v));
}

function serializedBytes(tracks: PropertyTrack[], frames: number) {
  let size = 4 + frames * 8 + 4;
  for (const track of tracks) size += 15 + track.keys.length * KEY_BYTES;
  return size;
}

/** Sample plain keyframe tracks in Rust. Returns per-track maps for the exact
 * requested frames, or `undefined` when the native command is unavailable. */
export async function nativeSampleTracks(
  tracks: PropertyTrack[],
  frames: number[],
): Promise<[PropertyTrack, Map<number, number>][] | undefined> {
  if (!frames.length || frames.length > MAX_FRAMES || tracks.length > MAX_TRACKS) return undefined;
  const eligible = tracks.filter(encodable);
  if (!eligible.length) return [];
  const size = serializedBytes(eligible, frames.length);
  if (size > MAX_BYTES) return undefined;
  const input = new Uint8Array(size);
  const view = new DataView(input.buffer);
  let at = 0;
  view.setUint32(at, frames.length, true);
  at += 4;
  for (const frame of frames) {
    view.setFloat64(at, frame, true);
    at += 8;
  }
  view.setUint32(at, eligible.length, true);
  at += 4;
  for (const track of eligible) {
    view.setFloat64(at, track.v, true);
    at += 8;
    view.setUint8(at++, track.control === 'discrete' ? 2 : 0);
    view.setUint8(at++, BEFORE[track.before ?? ''] ?? 0);
    view.setUint8(at++, BEFORE[track.after ?? ''] ?? 0);
    view.setUint32(at, track.keys.length, true);
    at += 4;
    for (const key of track.keys) {
      const ease = EASE[key.e] ?? 0;
      const b = ease === 0 ? curve(key) : [0, 0, 0, 0];
      view.setUint8(at++, ease);
      view.setFloat64(at, key.f, true);
      at += 8;
      view.setFloat64(at, key.v, true);
      at += 8;
      for (let i = 0; i < 4; i++) {
        view.setFloat64(at, b[i] ?? 0, true);
        at += 8;
      }
    }
  }
  const output = await invokeNative('sample_timeline_tracks', input);
  if (!output || output.byteLength !== eligible.length * frames.length * 8) return undefined;
  const out = new DataView(output.buffer, output.byteOffset, output.byteLength);
  let offset = 0;
  return eligible.map((track) => {
    const values = new Map<number, number>();
    for (const frame of frames) {
      values.set(frame, out.getFloat64(offset, true));
      offset += 8;
    }
    return [track, values] as [PropertyTrack, Map<number, number>];
  });
}

/** Prefetch raw keyframe samples for an export frame range. During the export
 * `rawValue` reads these values instead of interpolating them in TypeScript. */
export async function prewarmNativeTimeline(sc: Scene, frames: number[]) {
  clearRawSamples();
  if (!isTauri() || frames.length < 2) return 0;
  const tracks = tracksIn(sc);
  if (!tracks.length) return 0;
  const samples = await nativeSampleTracks(tracks, frames);
  if (!samples?.length) return 0;
  installRawSamples(samples);
  return samples.length;
}

export function clearNativeTimelineCache() {
  clearRawSamples();
}
