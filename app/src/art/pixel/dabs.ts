import type { Point } from '@/model/types';
import { dist, lerp } from '@/ink/curves';
import { clamp } from '@/model/math';
import type { Settings } from '../types';

/** Keep a continuous distance-to-next-dab over event boundaries. Width and
 * spacing are evaluated at the actual dab, not at an arbitrary event's end. */
export function dabs(
  points: Point[],
  widths: number[] | undefined,
  step: number,
  visit: (q: Point, prev: Point, k: number) => void,
  minimum = 0.4
) {
  if (!points.length) return;
  const strength = (j: number) => widths?.[j] ?? 1;
  let prev = points[0],
    left = Math.max(minimum, step * strength(0));
  visit(prev, prev, strength(0));
  let count = 0;
  for (let j = 1; j < points.length; j++) {
    const a = points[j - 1],
      b = points[j],
      length = dist(a, b);
    if (length < 1e-6) continue;
    while (left <= length) {
      if (++count > 400000) throw new RangeError('Try a shorter stroke or a larger spacing.');
      const t = left / length,
        k = strength(j - 1) + (strength(j) - strength(j - 1)) * t,
        q = lerp(a, b, t);
      visit(q, prev, k);
      prev = q;
      left += Math.max(minimum, step * k);
    }
    left -= length;
  }
  const end = points.at(-1)!,
    scale = strength(points.length - 1);
  if (dist(prev, end) > Math.max(0.14, step * 0.35 * scale)) visit(end, prev, scale);
}
/** Hard one-pixel pencil, including steep diagonals. Clipping before the
 * integer walk bounds work for points far outside a transformed surface. */
export function pencilLine(points: Point[], w: number, h: number, stamp: (x: number, y: number) => void) {
  const one = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < w && y < h) stamp(x, y);
  };
  if (points.length === 1) one(Math.floor(points[0][0]), Math.floor(points[0][1]));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    let first = 0,
      end = 1;
    for (let k = 0; k <= 1; k++) {
      const d = b[k] - a[k],
        max = k ? h : w;
      if (!d) {
        if (a[k] < 0 || a[k] >= max) end = -1;
        continue;
      }
      const p = -a[k] / d,
        q = (max - a[k]) / d;
      first = Math.max(first, Math.min(p, q));
      end = Math.min(end, Math.max(p, q));
    }
    if (end < first) continue;
    let [x, y] = lerp(a, b, first).map(Math.floor);
    const [u, v] = lerp(a, b, end).map(Math.floor),
      dx = Math.abs(u - x),
      dy = -Math.abs(v - y),
      sx = u > x ? 1 : -1,
      sy = v > y ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      one(x, y);
      if (x === u && y === v) break;
      const t = err * 2;
      if (t >= dy) {
        err += dy;
        x += sx;
      }
      if (t <= dx) {
        err += dx;
        y += sy;
      }
    }
  }
}
export function component(base: number, color: number, mode: Settings['mixMode']) {
  switch (mode) {
    case 'Multiply':
      return (base * color) / 255;
    case 'Screen':
      return 255 - ((255 - base) * (255 - color)) / 255;
    case 'Overlay':
      return base < 128 ? (2 * base * color) / 255 : 255 - (2 * (255 - base) * (255 - color)) / 255;
    case 'Darken':
      return Math.min(base, color);
    case 'Lighten':
      return Math.max(base, color);
    default:
      return color;
  }
}
/** Non-premultiplied canvas storage. Source-over color is mixed against the
 * painted fraction of the backdrop only; alpha lock never fills clear pixels. */
export function layColor(
  d: Uint8ClampedArray,
  i: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
  opt: Settings
) {
  const backdrop = d[i + 3] / 255;
  if (opt.lockAlpha && !backdrop) return;
  const out = alpha + (1 - alpha) * backdrop;
  if (!out) return;
  const weight = opt.lockAlpha ? alpha : alpha / out;
  for (let j = 0; j < 3; j++) {
    const src = j === 0 ? r : j === 1 ? g : b,
      base = d[i + j];
    const tint = component(base, src, opt.mixMode);
    const brush = opt.lockAlpha ? tint : src + (tint - src) * backdrop;
    d[i + j] = base + (brush - base) * weight;
  }
  if (!opt.lockAlpha) d[i + 3] = 255 * out;
}
export function rangeWeight(tone: Settings['tone'], light: number) {
  const l = clamp(light / 255, 0, 1);
  return tone === 'Shadows'
    ? (1 - l) ** 2
    : tone === 'Highlights'
      ? l * l
      : tone === 'Midtones'
        ? 4 * l * (1 - l)
        : 1;
}
