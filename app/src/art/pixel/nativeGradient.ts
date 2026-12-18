import { invoke, isTauri } from '@tauri-apps/api/core';
import { channels } from '../color';
import { blends, gradients } from '../types';
import type { Operation } from './filters';
import type { Plane } from './regions';

/** Native gradient on bounded planes, preserving selections and blend modes. */
export function nativeGradient(
  image: Plane,
  op: Operation
): Promise<Uint8ClampedArray | undefined> | undefined {
  const { width, height, data } = image,
    n = width * height,
    mask = op.mask;
  const blend = blends.indexOf(op.opt.mixMode),
    kind = gradients.indexOf(op.opt.gradient);
  const a = op.points[0],
    end = op.points.at(-1);
  if (
    !isTauri() ||
    op.tool !== 'gradient' ||
    !a ||
    !end ||
    ![...a, ...end].every((v) => Number.isFinite(v) && Math.abs(v) <= 1_000_000) ||
    !/^#[0-9a-f]{6}$/i.test(op.ink) ||
    !/^#[0-9a-f]{6}$/i.test(op.opt.secondary) ||
    blend < 0 ||
    kind < 0 ||
    !Number.isFinite(op.opacity) ||
    op.opacity < 0 ||
    op.opacity > 1 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    n > 4_000_000 ||
    data.length !== n * 4 ||
    (mask && mask.length !== n) ||
    72 + n * (mask ? 5 : 4) > 64 * 1024 * 1024
  )
    return;
  const b = Math.hypot(end[0] - a[0], end[1] - a[1]) < 1 ? [a[0] + width * 0.5, a[1]] : end;
  if (!b.every((v) => Number.isFinite(v) && Math.abs(v) <= 1_000_000)) return;
  const bytes = new Uint8Array(72 + n * (mask ? 5 : 4)),
    view = new DataView(bytes.buffer);
  [width, height, blend, op.opt.lockAlpha ? 1 : 0, mask ? 1 : 0, kind].forEach((v, i) =>
    view.setUint32(i * 4, v, true)
  );
  [op.opacity, ...a, ...b].forEach((v, i) => view.setFloat64(24 + i * 8, v, true));
  bytes.set(channels(op.ink), 64);
  bytes.set(channels(op.opt.secondary), 67);
  bytes.set(data, 72);
  if (mask) bytes.set(mask, 72 + n * 4);
  return Promise.resolve()
    .then(() => invoke<ArrayBuffer>('paint_pixel_gradient', bytes))
    .then((result) => {
      if (!(result instanceof ArrayBuffer) || result.byteLength !== data.length)
        throw Error('Invalid native gradient response');
      return new Uint8ClampedArray(result);
    })
    .catch((error) => {
      console.warn('Native gradient unavailable; using browser processor.', error);
      return undefined;
    });
}
