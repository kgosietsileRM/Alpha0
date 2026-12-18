import { invoke, isTauri } from '@tauri-apps/api/core';
import { blends } from '../types';
import { channels } from '../color';
import { index, type Plane } from './regions';
import type { Operation } from './filters';

/** Offload bounded flat-color fills and magic erase; other tools stay portable. */
export function nativeFill(image: Plane, op: Operation): Promise<Uint8ClampedArray | undefined> | undefined {
  const { width, height, data } = image,
    n = width * height,
    mask = op.mask;
  const size = 52 + data.length + (mask?.length ?? 0),
    mode = blends.indexOf(op.opt.mixMode);
  if (
    !isTauri() ||
    (op.tool !== 'bucket' && op.tool !== 'magicErase') ||
    (op.tool === 'bucket' && op.opt.fill !== 'Color') ||
    !/^#[0-9a-f]{6}$/i.test(op.ink) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    n > 4_000_000 ||
    data.length !== n * 4 ||
    (mask && mask.length !== n) ||
    size > 64 * 1024 * 1024 ||
    !op.points[0] ||
    !op.points[0].every(Number.isFinite) ||
    !Number.isFinite(op.opt.tolerance) ||
    !Number.isFinite(op.opacity) ||
    op.opacity < 0 ||
    op.opacity > 1 ||
    mode < 0
  )
    return;
  const input = new Uint8Array(size),
    v = new DataView(input.buffer);
  v.setUint32(0, width, true);
  v.setUint32(4, height, true);
  v.setUint32(8, index(image, op.points[0]), true);
  v.setUint32(12, op.opt.contiguous ? 1 : 0, true);
  v.setFloat64(16, op.opt.tolerance, true);
  v.setFloat64(24, op.opacity, true);
  v.setUint32(32, op.tool === 'magicErase' ? 1 : 0, true);
  v.setUint32(36, mode, true);
  v.setUint32(40, op.opt.lockAlpha ? 1 : 0, true);
  v.setUint32(44, mask ? 1 : 0, true);
  input.set(channels(op.ink), 48);
  input.set(data, 52);
  if (mask) input.set(mask, 52 + data.length);
  return Promise.resolve()
    .then(() => invoke<ArrayBuffer>('fill_pixel_region', input))
    .then((result) => {
      if (!(result instanceof ArrayBuffer) || result.byteLength !== data.length)
        throw Error('Invalid native fill response');
      return new Uint8ClampedArray(result);
    })
    .catch((error) => {
      console.warn('Native pixel fill unavailable; using browser processor.', error);
      return undefined;
    });
}
