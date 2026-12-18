import { invoke, isTauri } from '@tauri-apps/api/core';
import { convex } from '../geometry';
import type { Operation } from './filters';
import type { Plane } from './regions';

/** Project a bounded convex quadrilateral; retain the portable path otherwise. */
export function nativeProject(
  image: Plane,
  op: Operation
): Promise<Uint8ClampedArray | undefined> | undefined {
  const { width, height, data } = image,
    n = width * height;
  if (
    !isTauri() ||
    op.tool !== 'cropPlane' ||
    op.points.length !== 4 ||
    !op.points.every(
      (p) => p.length === 2 && p.every((v) => Number.isFinite(v) && Math.abs(v) <= 1_000_000)
    ) ||
    !convex(op.points) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    n > 4_000_000 ||
    data.length !== n * 4 ||
    72 + data.length > 64 * 1024 * 1024
  )
    return;
  const payload = new Uint8Array(72 + data.length),
    view = new DataView(payload.buffer);
  view.setUint32(0, width, true);
  view.setUint32(4, height, true);
  op.points.flat().forEach((v, i) => view.setFloat64(8 + i * 8, v, true));
  payload.set(data, 72);
  return Promise.resolve()
    .then(() => invoke<ArrayBuffer>('project_pixel_plane', payload))
    .then((result) => {
      if (!(result instanceof ArrayBuffer) || result.byteLength !== data.length)
        throw Error('Invalid native projection response');
      return new Uint8ClampedArray(result);
    })
    .catch((error) => {
      console.warn('Native pixel projection unavailable; using browser processor.', error);
      return undefined;
    });
}
