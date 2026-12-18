import { invoke, isTauri } from '@tauri-apps/api/core';
import { clamp } from '@/model/math';

/** Block matching used by slow-motion footage. Inputs are the downsampled RGBA frames. */
export function matchMotion(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, ht: number) {
  const block = 8,
    cols = Math.ceil(w / block) + 1,
    rows = Math.ceil(ht / block) + 1;
  const lum = (pixels: Uint8ClampedArray) => {
    const out = new Uint8Array(w * ht);
    for (let i = 0; i < out.length; i++)
      out[i] = (pixels[i * 4] * 3 + pixels[i * 4 + 1] * 6 + pixels[i * 4 + 2]) / 10;
    return out;
  };
  const A = lum(a),
    B = lum(b),
    X = new Int8Array(cols * rows),
    Y = new Int8Array(cols * rows);
  for (let row = 0, i = 0; row < rows; row++)
    for (let col = 0; col < cols; col++, i++) {
      const x = clamp(col * block, 10, w - 11),
        y = clamp(row * block, 10, ht - 11);
      let best = Infinity;
      for (let dy = -6; dy <= 6; dy++)
        for (let dx = -6; dx <= 6; dx++) {
          let score = 2 * (dx * dx + dy * dy),
            off = dy * w + dx;
          for (let v = -4; v <= 4 && score < best; v += 2)
            for (let u = -4; u <= 4; u += 2) {
              const p = (v + y) * w + x + u;
              score += Math.abs(A[p] - B[p + off]);
            }
          if (score < best) {
            best = score;
            X[i] = dx;
            Y[i] = dy;
          }
        }
    }
  return { X, Y, cols, block, w, ht };
}

/** Run bounded matching on the desktop worker; leave compositing in the browser. */
export async function motionField(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, ht: number) {
  const block = 8,
    cols = Math.ceil(w / block) + 1,
    rows = Math.ceil(ht / block) + 1;
  if (
    isTauri() &&
    Number.isInteger(w) &&
    Number.isInteger(ht) &&
    w >= 32 &&
    ht >= 32 &&
    w <= 176 &&
    ht <= 176 &&
    a.length === w * ht * 4 &&
    b.length === a.length
  ) {
    try {
      const input = new Uint8Array(8 + a.length + b.length),
        view = new DataView(input.buffer);
      view.setUint32(0, w, true);
      view.setUint32(4, ht, true);
      input.set(a, 8);
      input.set(b, 8 + a.length);
      const result = await invoke<ArrayBuffer>('estimate_footage_motion', input);
      const count = cols * rows;
      if (!(result instanceof ArrayBuffer) || result.byteLength !== count * 2)
        throw Error('Invalid native motion response');
      const values = new Int8Array(result);
      if (values.some((v) => v < -6 || v > 6)) throw Error('Invalid native motion response');
      return { X: values.slice(0, count), Y: values.slice(count), cols, block, w, ht };
    } catch (error) {
      console.warn('Native motion estimation unavailable; using browser processor.', error);
    }
  }
  return matchMotion(a, b, w, ht);
}

export type MotionField = ReturnType<typeof matchMotion>;

/** The portable reference implementation of motion-compensated blending. */
export function warpMotionPixels(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  w: number,
  h: number,
  t: number,
  field: MotionField
) {
  const out = new Uint8ClampedArray(w * h * 4),
    { X, Y, cols, block } = field;
  const scaleX = w / field.w,
    scaleY = h / field.ht;
  const mix = (a: number, b: number, f: number) => a + (b - a) * f;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const xx = x / scaleX / block,
        yy = y / scaleY / block,
        u = xx % 1,
        v = yy % 1,
        i = (yy | 0) * cols + (xx | 0);
      const dx = scaleX * mix(mix(X[i], X[i + 1], u), mix(X[i + cols], X[i + cols + 1], u), v),
        dy = scaleY * mix(mix(Y[i], Y[i + 1], u), mix(Y[i + cols], Y[i + cols + 1], u), v);
      const i1 = 4 * (clamp(Math.round(y - dy * t), 0, h - 1) * w + clamp(Math.round(x - dx * t), 0, w - 1));
      const i2 =
        4 *
        (clamp(Math.round(y + dy * (1 - t)), 0, h - 1) * w + clamp(Math.round(x + dx * (1 - t)), 0, w - 1));
      for (let j = 0; j < 4; j++) out[(y * w + x) * 4 + j] = mix(a[i1 + j], b[i2 + j], t);
    }
  return out;
}

/** Warp full-resolution frames off the UI thread when they fit the IPC limit. */
export async function warpMotion(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  w: number,
  h: number,
  t: number,
  field: MotionField
) {
  const { X, Y } = field,
    cols = Math.ceil(field.w / 8) + 1,
    rows = Math.ceil(field.ht / 8) + 1;
  const size = 24 + X.length + Y.length + a.length + b.length;
  if (
    isTauri() &&
    Number.isInteger(w) &&
    Number.isInteger(h) &&
    w > 0 &&
    h > 0 &&
    Number.isInteger(field.w) &&
    Number.isInteger(field.ht) &&
    field.w >= 32 &&
    field.w <= 176 &&
    field.ht >= 32 &&
    field.ht <= 176 &&
    field.block === 8 &&
    field.cols === cols &&
    X.length === cols * rows &&
    Y.length === X.length &&
    a.length === w * h * 4 &&
    b.length === a.length &&
    Number.isFinite(t) &&
    t >= 0 &&
    t <= 1 &&
    size <= 64 * 1024 * 1024 &&
    X.every((v) => v >= -6 && v <= 6) &&
    Y.every((v) => v >= -6 && v <= 6)
  ) {
    try {
      const input = new Uint8Array(size),
        view = new DataView(input.buffer);
      view.setUint32(0, w, true);
      view.setUint32(4, h, true);
      view.setUint32(8, field.w, true);
      view.setUint32(12, field.ht, true);
      view.setFloat64(16, t, true);
      input.set(new Uint8Array(X.buffer, X.byteOffset, X.byteLength), 24);
      input.set(new Uint8Array(Y.buffer, Y.byteOffset, Y.byteLength), 24 + X.length);
      input.set(a, 24 + X.length + Y.length);
      input.set(b, 24 + X.length + Y.length + a.length);
      const result = await invoke<ArrayBuffer>('warp_footage_frame', input);
      if (!(result instanceof ArrayBuffer) || result.byteLength !== a.length)
        throw Error('Invalid native motion frame');
      return new Uint8ClampedArray(result);
    } catch (error) {
      console.warn('Native motion warping unavailable; using browser processor.', error);
    }
  }
  return warpMotionPixels(a, b, w, h, t, field);
}
