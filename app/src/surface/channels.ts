import { clamp, mix } from '@/model/math';

export const passes = ['RGBA', 'Red', 'Green', 'Blue', 'Alpha', 'Luminance', 'Normal', 'ORM'] as const;
export interface Lab {
  pass: (typeof passes)[number];
  repeat: boolean;
  relief: number;
  directX: boolean;
}
export const regular: Lab = { pass: 'RGBA', repeat: false, relief: 3, directX: false };
export const labelFor = (pass: Lab['pass']) =>
  pass === 'Normal' ? 'Height → Normal' : pass === 'ORM' ? 'Packed ORM' : pass;
export interface RangeInfo {
  bins: number[];
  low: number;
  high: number;
  average: number;
  coverage: number;
}
const lum = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
export function histogram(d: Uint8ClampedArray): RangeInfo {
  const bins = Array<number>(64).fill(0);
  let low = 255,
    high = 0,
    sum = 0,
    coverage = 0;
  for (let i = 0; i < d.length; i += 4) {
    const x = Math.round(lum(d, i)),
      a = d[i + 3] / 255;
    if (!a) continue;
    bins[x >> 2] += a;
    low = Math.min(low, x);
    high = Math.max(high, x);
    sum += x * a;
    coverage += a;
  }
  return {
    bins,
    low: coverage ? low : 0,
    high,
    average: Math.round(sum / Math.max(0.001, coverage)),
    coverage: Math.round((400 * coverage) / Math.max(1, d.length)),
  };
}
/** Convert in place on a disposable copy. Viewing alpha must reveal holes,
 * rather than leaving the transparent parts invisible. */
export function isolate(d: Uint8ClampedArray, pass: Lab['pass']) {
  if (pass === 'RGBA' || pass === 'Normal' || pass === 'ORM') return;
  const channel = passes.indexOf(pass) - 1;
  for (let i = 0; i < d.length; i += 4) {
    const v = pass === 'Luminance' ? lum(d, i) : d[i + channel];
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
}
/** Periodic Sobel stencil on luminance. Coordinates go down the image, so
 * an increasing +V height has positive green in a green-up tangent space. */
export function normals(d: Uint8ClampedArray, w: number, strength: number, directX: boolean) {
  const n = d.length / 4,
    h = n / w;
  const heights = new Float32Array(n);
  for (let i = 0; i < n; i++) heights[i] = (lum(d, i * 4) * d[4 * i + 3]) / 65025;
  const scale = strength * 0.25;
  for (let y = 0; y < h; y++) {
    const top = ((y + h - 1) % h) * w,
      mid = y * w,
      bottom = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const l = (x + w - 1) % w,
        r = (x + 1) % w,
        o = (mid + x) * 4;
      const a = heights[top + l],
        b = heights[top + x],
        c = heights[top + r],
        u = heights[mid + l],
        v = heights[mid + r],
        k = heights[bottom + l],
        m = heights[bottom + x],
        t = heights[bottom + r];
      const dx = (a + 2 * u + k - c - 2 * v - t) * scale,
        dy = (k + 2 * m + t - a - 2 * b - c) * scale * (directX ? -1 : 1);
      const z = 127 / Math.sqrt(1 + dx * dx + dy * dy);
      d[o] = 128 + z * dx;
      d[o + 1] = 128 + z * dy;
      d[o + 2] = 128 + z;
      d[o + 3] = 255;
    }
  }
}
/** Map coverage and strength blend into the same neutral values used by the
 * card shader. Write one scalar at a time, never repack sRGB components. */
export function packScalar(
  out: Uint8ClampedArray,
  channel: 0 | 1 | 2,
  src: Uint8ClampedArray | undefined,
  strength: number,
  bias = 0
) {
  const fallback = [1, 0.55, 0][channel];
  for (let i = 0; i < out.length; i += 4) {
    const v = src ? mix(fallback, lum(src, i) / 255, (src[i + 3] * strength) / 25500) : fallback;
    out[i + channel] = 255 * clamp(v + bias * 0.01, channel === 1 ? 0.03 : 0, 1);
    out[i + 3] = 255;
  }
}
