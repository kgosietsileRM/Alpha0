import { deflateSync, inflateSync } from 'fflate';
import { makeCanvas } from '@/app/dom';
import type { Bitmap } from '../types';
import type { Ctx } from '@/engine/types';

/** Store a cropped lossless tile with the cel, not in an external media cache.
 * Reload/undo and offscreen movie rendering can all decode synchronously. */
export const maxPixels = 16_777_216;
export function encode(bytes: Uint8ClampedArray) {
  const packed = deflateSync(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), { level: 2 });
  let s = '';
  for (let i = 0; i < packed.length; i += 16384) s += String.fromCharCode(...packed.subarray(i, i + 16384));
  return btoa(s);
}
export function decode(tile: Bitmap) {
  const n = tile.w * tile.h * 4;
  if (n > maxPixels * 4 || n < 4 || !Number.isSafeInteger(n) || tile.data.length > n * 2 + 5000)
    throw Error('Invalid pixel data');
  const raw = atob(tile.data);
  const bytes = new Uint8Array(raw.length);
  for (let j = 0; j < raw.length; j++) bytes[j] = raw.charCodeAt(j);
  const out = inflateSync(bytes, { out: new Uint8Array(n + 1) });
  if (out.length !== n) throw Error('Incomplete painting');
  return new Uint8ClampedArray(out.buffer, 0, n);
}
export function tileOf(
  bytes: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number
): Bitmap | undefined {
  let a = w,
    b = h,
    r = -1,
    d = -1;
  for (let j = 0, i = 3; j < h; j++)
    for (let k = 0; k < w; k++, i += 4)
      if (bytes[i]) {
        if (k < a) a = k;
        if (k > r) r = k;
        if (j < b) b = j;
        d = j;
      }
  if (r < 0) return;
  const width = r - a + 1,
    height = d - b + 1;
  const part = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) {
    const i = ((b + j) * w + a) * 4;
    part.set(bytes.subarray(i, i + width * 4), j * width * 4);
  }
  return { x: x + a, y: y + b, w: width, h: height, data: encode(part) };
}
const surfaces = new WeakMap<Bitmap, HTMLCanvasElement>();
export function paintTile(c: Ctx, t: Bitmap) {
  let b = surfaces.get(t);
  if (!b) {
    b = makeCanvas(t.w, t.h);
    const ctx = b.getContext('2d')!;
    const data = ctx.createImageData(t.w, t.h);
    data.data.set(decode(t));
    ctx.putImageData(data, 0, 0);
    surfaces.set(t, b);
  }
  c.drawImage(b, t.x, t.y);
}
