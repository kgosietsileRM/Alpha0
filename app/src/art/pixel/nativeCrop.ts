import { invoke, isTauri } from '@tauri-apps/api/core';
import { rect } from '../geometry';
import type { Operation } from './filters';
import type { Plane } from './regions';

/** Bounded crop and clear operations. Unsupported input keeps the JS path. */
export function nativeCrop(image: Plane, op: Operation): Promise<Uint8ClampedArray | undefined> | undefined {
  const { width, height, data } = image,
    n = width * height,
    mask = op.mask;
  if (
    !isTauri() ||
    !['crop', 'clear'].includes(op.tool) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    n > 4_000_000 ||
    data.length !== n * 4 ||
    (mask && mask.length !== n) ||
    !op.points[0] ||
    !op.points.at(-1) ||
    !op.points[0].every(Number.isFinite) ||
    !op.points.at(-1)!.every(Number.isFinite)
  )
    return;
  const box = rect(op.points[0], op.points.at(-1)!);
  if (!box.every(Number.isFinite)) return;
  const size = 48 + data.length + (mask?.length ?? 0);
  if (size > 64 * 1024 * 1024) return;
  const payload = new Uint8Array(size),
    v = new DataView(payload.buffer);
  v.setUint32(0, width, true);
  v.setUint32(4, height, true);
  v.setUint32(8, op.tool === 'crop' ? 1 : 0, true);
  v.setUint32(12, mask ? 1 : 0, true);
  box.forEach((n, i) => v.setFloat64(16 + i * 8, n, true));
  payload.set(data, 48);
  if (mask) payload.set(mask, 48 + data.length);
  return Promise.resolve()
    .then(() => invoke<ArrayBuffer>('crop_or_clear_pixels', payload))
    .then((result) => {
      if (!(result instanceof ArrayBuffer) || result.byteLength !== data.length)
        throw Error('Invalid native pixel response');
      return new Uint8ClampedArray(result);
    })
    .catch((error) => {
      console.warn('Native pixel operation unavailable; using browser processor.', error);
      return undefined;
    });
}
