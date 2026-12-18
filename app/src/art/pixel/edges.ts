import type { Mask } from './regions';
import type { Settings } from '../types';
import { clamp } from '@/model/math';
export type Combine = 'add' | 'remove' | 'replace' | 'intersect';
export function intent(mode: Settings['maskMode'], shift: boolean, alt: boolean, quick = false): Combine {
  if (alt && shift) return 'intersect';
  if (alt) return 'remove';
  if (shift) return 'add';
  return mode === 'Intersect'
    ? 'intersect'
    : mode === 'Subtract'
      ? 'remove'
      : mode === 'Add' || (quick && mode === 'Auto')
        ? 'add'
        : 'replace';
}
/** Separable running sums and min/max queues. Two linear passes, regardless
 * of radius. The choice of a soft edge changes the real mask, not its bounds. */
export function refineMask(mask: Mask, w: number, amount: number, mode: 'expand' | 'contract' | 'feather') {
  const r = clamp(Math.round(amount), 1, 100),
    h = mask.length / w;
  const horizontal = new Uint8Array(mask.length),
    out = new Uint8Array(mask.length);
  const pass = (src: Mask, dst: Mask, len: number, lines: number, step: number, advance: number) => {
    const queue = new Int32Array(len);
    for (let l = 0, off = 0; l < lines; l++, off += advance) {
      if (mode === 'feather') {
        let sum = 0;
        for (let j = -r; j < len; j++) {
          if (j + r < len) sum += src[off + (j + r) * step];
          if (j > r) sum -= src[off + (j - r - 1) * step];
          if (j >= 0)
            dst[off + j * step] = Math.round(sum / (Math.min(j + r, len - 1) - Math.max(0, j - r) + 1));
        }
      } else {
        let start = 0,
          tail = 0;
        for (let j = -r; j < len; j++) {
          if (start < tail && queue[start] < j - r) start++;
          if (j + r < len) {
            const v = src[off + (j + r) * step];
            while (tail > start) {
              const last = src[off + queue[tail - 1] * step];
              if (mode === 'expand' ? last > v : last < v) break;
              tail--;
            }
            queue[tail++] = j + r;
          }
          if (j >= 0)
            dst[off + j * step] =
              mode === 'contract' && (j < r || j + r >= len) ? 0 : src[off + queue[start] * step];
        }
      }
    }
  };
  pass(mask, horizontal, w, h, 1, w);
  pass(horizontal, out, h, w, w, 1);
  return out;
}
