import { clamp, rnd } from '@/model/math';
import { celEnd } from '@/model/tracks';
import type { Cel, Layer, Scene } from '@/model/types';
import { ancestors } from '@/nodes/graph';

export const MAX_FRAMES = 36_000;
export const frameLabel = (n: number) => `${n} ${n === 1 ? 'frame' : 'frames'}`;
export const editFrame = (frame: number) => clamp(Math.round(frame), 0, MAX_FRAMES - 1);
export const secondsAt = (n: number, fps: number) => rnd(n / fps, 4);

/** The scene is a window [0,n), not a trim operation on every source. In
 * particular, setting a shorter duration must be reversible after saving. */
export function resizeScene(sc: Scene, n: number, followEnd = true) {
  if (!Number.isInteger(n) || n < 1 || n > MAX_FRAMES) return false;
  const [a, b] = sc.work;
  sc.work = a >= n ? [0, n] : [a, followEnd && b === sc.n ? n : Math.min(b, n)];
  sc.n = n;
  return true;
}

/** Grow from the item being edited, never from a scan of the document: other
 * clips may deliberately extend beyond a manually shortened scene. */
export function growScene(sc: Scene, end: number) {
  return end > sc.n && resizeScene(sc, Math.min(end, MAX_FRAMES));
}

/** Capture the visible hold before moving, pasting or duplicating a cel.
 * A hidden tail outside a shortened scene is not part of the selection. */
export const heldFrames = (sc: Scene, l: Layer, c: Cel) =>
  Math.max(1, Math.min(sc.n, l.out, celEnd(l, c)) - Math.max(l.in, c.f));

/** A key occupies one frame; a moved drawing also carries its hold. Only the
 * edited layer needs to be visible at the new time. End is exclusive. */
export function includeTime(sc: Scene, layer: Layer, end: number) {
  const out = Math.min(end, MAX_FRAMES);
  layer.out = Math.max(layer.out, out);
  growScene(sc, out);
}

/** Explicit append can optionally continue artwork. Automatic growth never
 * uses this option: it leaves all other layers alone. */
export function extendScene(sc: Scene, frames: number, extendWork = true, continueArt = true) {
  const old = sc.n,
    n = old + frames;
  if (!Number.isInteger(frames) || frames < 1 || !resizeScene(sc, n, extendWork)) return false;
  if (continueArt)
    for (const l of sc.layers) {
      if (
        l.out !== old ||
        l.lock ||
        ancestors(l, sc).some((g) => g.lock) ||
        ['video', 'audio', 'comp'].includes(l.type)
      )
        continue;
      if (l.reverse || l.remap || (l.cycle && l.cycle !== 'None')) continue;
      l.out = n;
    }
  return true;
}
