import { invoke, isTauri } from '@tauri-apps/api/core';
import { dist, lerp } from '@/ink/curves';
import { clamp } from '@/model/math';
import type { Point } from '@/model/types';
import { rect } from '../geometry';
import { index, type Mask, type Plane } from './regions';
import { nativeRegion } from './nativeRegion';

/** Grow object-selection backgrounds on a bounded desktop worker. */
export function nativeSubject(
  img: Plane,
  a: Point,
  b: Point,
  tolerance: number
): Promise<Mask | undefined> | undefined {
  if (dist(a, b) < 3) return nativeRegion(img, [a], tolerance, true, true);
  const { width: w, height: h, data } = img,
    n = w * h;
  if (
    !isTauri() ||
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 1 ||
    h < 1 ||
    n > 4_000_000 ||
    data.length !== n * 4 ||
    ![...a, ...b, tolerance].every(Number.isFinite) ||
    36 + data.length > 64 * 1024 * 1024
  )
    return;
  const [x, y, r, s] = rect(a, b),
    values = [
      w,
      h,
      clamp(Math.floor(x), 0, w - 1),
      clamp(Math.ceil(x + r), 0, w - 1),
      clamp(Math.floor(y), 0, h - 1),
      clamp(Math.ceil(y + s), 0, h - 1),
      index(img, lerp(a, b, 0.5)),
    ];
  if (!values.every(Number.isFinite)) return;
  const bytes = new Uint8Array(36 + data.length),
    v = new DataView(bytes.buffer);
  values.forEach((value, i) => v.setUint32(i * 4, value, true));
  v.setFloat64(28, tolerance, true);
  bytes.set(data, 36);
  return Promise.resolve()
    .then(() => invoke<ArrayBuffer>('select_pixel_subject', bytes))
    .then((result) => {
      if (!(result instanceof ArrayBuffer) || result.byteLength !== n)
        throw Error('Invalid native subject response');
      const mask = new Uint8Array(result);
      if (mask.some((value) => value !== 0 && value !== 255)) throw Error('Invalid native subject response');
      return mask;
    })
    .catch((error) => {
      console.warn('Native object selection unavailable; using browser processor.', error);
      return undefined;
    });
}
