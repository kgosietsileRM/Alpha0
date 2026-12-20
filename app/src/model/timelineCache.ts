import type { PropertyTrack } from './types';

let copies: WeakMap<PropertyTrack, Map<number, number>> | undefined;

export function cachedRaw(track: PropertyTrack, frame: number) {
  return copies?.get(track)?.get(frame);
}

export function installRawSamples(entries: [PropertyTrack, Map<number, number>][]) {
  copies = new WeakMap(entries);
}

export function clearRawSamples() {
  copies = undefined;
}
