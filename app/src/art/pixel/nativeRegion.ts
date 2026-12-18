import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Point } from '@/model/types';
import { index, type Mask, type Plane } from './regions';

/** Return undefined when the native path cannot be used. On rejection, the
 * caller decides whether the request is still current before falling back. */
export function nativeRegion(
  img: Plane,
  seeds: Point[],
  tolerance: number,
  connected = true,
  adaptive = false
): Promise<Mask | undefined> | undefined {
  const n = img.width * img.height,
    size = 24 + seeds.length * 4 + n * 4;
  if (
    !isTauri() ||
    !Number.isInteger(img.width) ||
    !Number.isInteger(img.height) ||
    img.width < 1 ||
    img.height < 1 ||
    n > 4_000_000 ||
    img.data.length !== n * 4 ||
    seeds.length < 1 ||
    seeds.length > 65536 ||
    seeds.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1])) ||
    !Number.isFinite(tolerance) ||
    size > 64 * 1024 * 1024
  )
    return;
  const input = new Uint8Array(size),
    view = new DataView(input.buffer);
  view.setUint32(0, img.width, true);
  view.setUint32(4, img.height, true);
  view.setUint32(8, seeds.length, true);
  view.setUint32(12, (connected ? 1 : 0) | (adaptive ? 2 : 0), true);
  view.setFloat64(16, tolerance, true);
  seeds.forEach((p, i) => view.setUint32(24 + i * 4, index(img, p), true));
  input.set(img.data, 24 + seeds.length * 4);
  return Promise.resolve()
    .then(() => invoke<ArrayBuffer>('select_pixel_region', input))
    .then((result) => {
      if (!(result instanceof ArrayBuffer) || result.byteLength !== n)
        throw Error('Invalid native selection response');
      const mask = new Uint8Array(result);
      if (mask.some((x) => x !== 0 && x !== 255)) throw Error('Invalid native selection response');
      return mask;
    })
    .catch((error) => {
      console.warn('Native pixel selection unavailable; using browser processor.', error);
      return undefined;
    });
}
