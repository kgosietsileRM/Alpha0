import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Operation } from './filters';
import type { Mask, Plane } from './regions';

export type MoveResult = { data: Uint8ClampedArray; mask: Mask };
/** Bounded selected moves, content-aware moves, and sampled patches. */
export function nativeMove(image: Plane, op: Operation): Promise<MoveResult | undefined> | undefined {
  const { width, height, data } = image,
    n = width * height,
    mask = op.mask;
  const a = op.points[0],
    b = op.points.at(-1),
    mode = ['select', 'aware', 'patch'].indexOf(op.tool);
  if (
    !isTauri() ||
    mode < 0 ||
    (op.tool === 'patch' && op.opt.patch === 'Pattern') ||
    !mask ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    n > 4_000_000 ||
    data.length !== n * 4 ||
    mask.length !== n ||
    !a ||
    !b ||
    ![...a, ...b].every(Number.isFinite) ||
    !Number.isFinite(op.opacity) ||
    op.opacity < 0 ||
    op.opacity > 1 ||
    32 + n * 5 > 64 * 1024 * 1024
  )
    return;
  const dx = Math.round(b[0] - a[0]),
    dy = Math.round(b[1] - a[1]);
  if (![dx, dy].every((v) => Number.isInteger(v) && v >= -2147483648 && v <= 2147483647)) return;
  const bytes = new Uint8Array(32 + n * 5),
    view = new DataView(bytes.buffer);
  view.setUint32(0, width, true);
  view.setUint32(4, height, true);
  view.setInt32(8, dx, true);
  view.setInt32(12, dy, true);
  view.setUint32(16, mode, true);
  view.setUint32(20, op.alt ? 1 : 0, true);
  view.setFloat64(24, op.opacity, true);
  bytes.set(data, 32);
  bytes.set(mask, 32 + 4 * n);
  return Promise.resolve()
    .then(() => invoke<ArrayBuffer>('move_pixel_selection', bytes))
    .then((output) => {
      if (!(output instanceof ArrayBuffer) || output.byteLength !== n * 5)
        throw Error('Invalid native move response');
      return { data: new Uint8ClampedArray(output, 0, n * 4), mask: new Uint8Array(output, n * 4, n) };
    })
    .catch((error) => {
      console.warn('Native pixel move unavailable; using browser processor.', error);
      return undefined;
    });
}
