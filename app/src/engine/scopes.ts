import type { AudioTap } from './audio';
import type { Scope, Stereo } from '@/reel/mix';

interface Reading {
  input: Stereo;
  output: Stereo;
  gain: number;
  frame: number;
}
type Listener = (frame: number) => void;
const scopes = new Map<string, { listeners: Set<Listener>; frames: Map<number, Reading> }>();
const key = (tap: AudioTap) =>
  'strip' in tap
    ? `bus:${tap.strip}:${tap.unit}`
    : 'group' in tap
      ? `node:${tap.group}:${tap.node}`
      : `clip:${tap.clip}:${tap.unit}`;

/** Only copy the two channels of an insert while its scope is on screen.
 * The display picks the block closest to the playhead, not the end of the
 * lookahead queue. Nothing is connected to the speakers here. */
export function watchScope(tap: AudioTap, notify: Listener = () => {}) {
  const id = key(tap),
    scope = scopes.get(id) ?? { listeners: new Set<Listener>(), frames: new Map<number, Reading>() };
  scope.listeners.add(notify);
  scopes.set(id, scope);
  return () => {
    scope.listeners.delete(notify);
    if (!scope.listeners.size) scopes.delete(id);
  };
}
export function readScope(tap: AudioTap, frame: number) {
  const frames = scopes.get(key(tap))?.frames;
  return frames?.get(frame);
}
export function clearScopes() {
  for (const entry of scopes.values()) entry.frames.clear();
}
export function scopeAt(frame: number): Scope | undefined {
  if (!scopes.size) return;
  for (const store of scopes.values()) store.frames.delete(frame);
  return (where, id, buf, n) => {
    const store = scopes.get(where + ':' + id);
    if (!store) return;
    const input = buf.map((v) => v.slice(0, n)),
      { frames } = store;
    return (after, gain) => {
      if (frames.size >= 128) frames.delete(frames.keys().next().value!);
      frames.set(frame, { frame, input, output: after.map((v) => v.slice(0, n)), gain });
    };
  };
}
export function scopesReady(frame: number) {
  for (const store of scopes.values()) for (const notify of store.listeners) notify(frame);
}
