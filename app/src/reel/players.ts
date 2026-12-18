import { videoTime } from './timing';
/** Keep timeline decoders apart from thumbnail and offline sampling. Seeking
 * invalidates readyState synchronously. Retain the last decoded picture
 * until the fresh frame arrives instead of painting an empty layer. */
interface Player {
  source: HTMLVideoElement;
  video: HTMLVideoElement;
  last: HTMLCanvasElement;
  ready: boolean;
  time: number;
  seek: number;
}
const players = new Map<string, Player>();
// Do not evict and re-open a decoder used earlier in this same paint: a
// deep composite would otherwise keep invoking itself via `loadeddata`.
const busy = new Set<string>();
const samples = new Set<() => void>();
export function watchSample(fn: () => void) {
  samples.add(fn);
  return () => {
    samples.delete(fn);
  };
}
let update = 0;
function free(id: string) {
  const p = players.get(id);
  if (!p) return;
  p.video.onloadeddata = p.video.onseeked = null;
  p.video.removeAttribute('src');
  p.video.load();
  players.delete(id);
}
export function clearPlayers() {
  busy.clear();
  for (const id of players.keys()) free(id);
  if (update) cancelAnimationFrame(update);
  update = 0;
}
function remember(p: Player, from: HTMLVideoElement) {
  if (from.readyState < 2 || !from.videoWidth || from.seeking) return;
  const c = p.last;
  if (!p.ready || Math.abs(p.time - from.currentTime) > 1e-5) {
    c.getContext('2d')!.drawImage(from, 0, 0, c.width, c.height);
    p.time = from.currentTime;
    p.ready = true;
  }
}
export function previewSample(
  src: HTMLVideoElement,
  id: string,
  seconds: number,
  fps: number,
  paint: () => void
) {
  if (!busy.size) queueMicrotask(() => busy.clear());
  const first = !busy.has(id);
  busy.add(id);
  let slot = players.get(id);
  if (slot?.source !== src) {
    if (slot) free(id);
    // Cap decoder and bitmap memory even after many splits and undo steps.
    if (players.size >= 12) {
      const idle = Array.from(players.keys()).find((key) => !busy.has(key));
      if (!idle) return src.readyState >= 2 ? src : undefined;
      free(idle);
    }
    const video = document.createElement('video'),
      last = document.createElement('canvas');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const factor = Math.min(1, Math.sqrt(1280000 / Math.max(1, src.videoWidth * src.videoHeight)));
    last.width = Math.max(1, Math.round(src.videoWidth * factor));
    last.height = Math.max(1, Math.round(src.videoHeight * factor));
    const entry: Player = { source: src, video, last, ready: false, time: -1, seek: -1 };
    slot = entry;
    remember(slot, src);
    const arrived = () => {
      remember(entry, video);
      if (!update)
        update = requestAnimationFrame(() => {
          update = 0;
          paint();
          samples.forEach((fn) => fn());
        });
    };
    video.onloadeddata = video.onseeked = arrived;
    video.src = src.src;
  }
  players.delete(id);
  players.set(id, slot);
  const v = slot.video;
  const t = videoTime(seconds * fps, fps, v.duration || src.duration);
  if (v.readyState >= 1 && !v.seeking && Number.isFinite(t)) {
    remember(slot, v);
    if (first && Math.abs(v.currentTime - t) > 0.42 / fps && Math.abs(slot.seek - t) > 1e-6) {
      slot.seek = t;
      v.currentTime = t;
    } else if (v.readyState >= 2) return v;
  }
  return slot.ready ? slot.last : undefined;
}
