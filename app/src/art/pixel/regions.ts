import { dist, lerp } from '@/ink/curves';
import { clamp } from '@/model/math';
import type { Point } from '@/model/types';
import { rect } from '../geometry';
export type Plane = { width: number; height: number; data: Uint8ClampedArray };
export type Mask = Uint8Array;
export const index = (img: Plane, [x, y]: Point) =>
  clamp(Math.floor(y), 0, img.height - 1) * img.width + clamp(Math.floor(x), 0, img.width - 1);
export function contrast(p: Uint8ClampedArray, i: number, j: number) {
  const a = p[i + 3],
    b = p[j + 3];
  return Math.max(
    Math.abs(a - b),
    Math.abs(p[i] - p[j]),
    Math.abs(p[i + 1] - p[j + 1]),
    Math.abs(p[i + 2] - p[j + 2])
  );
}
/** Four-connected growing. Each site enters the queue at most once. Requiring
 * both a small local step and a bounded deviation prevents gradient leaks. */
export function region(
  img: Plane,
  seeds: Point[],
  tolerance: number,
  connected = true,
  adaptive = false
): Mask {
  const { width: w, height: h, data } = img,
    n = w * h,
    out = new Uint8Array(n);
  const first = index(img, seeds[0]) * 4;
  if (!connected) {
    for (let i = 0; i < n; i++) if (contrast(data, first, i * 4) <= tolerance) out[i] = 255;
    return out;
  }
  const queue = new Int32Array(n),
    origin = adaptive ? new Int32Array(n) : undefined;
  let head = 0,
    tail = 0;
  for (const p of seeds) {
    const i = index(img, p);
    if (!out[i]) {
      queue[tail++] = i;
      out[i] = 255;
      if (origin) origin[i] = 4 * i;
    }
  }
  const push = (i: number, p: number) => {
    if (out[i]) return;
    if (origin) {
      if (
        contrast(data, p * 4, i * 4) > tolerance * 0.74 + 8 ||
        contrast(data, origin[p], i * 4) > tolerance * 2 + 12
      )
        return;
      origin[i] = origin[p];
    } else if (contrast(data, first, i * 4) > tolerance) return;
    out[i] = 255;
    queue[tail++] = i;
  };
  while (head < tail) {
    const i = queue[head++],
      x = i % w;
    if (x) push(i - 1, i);
    if (x < w - 1) push(i + 1, i);
    if (i >= w) push(i - w, i);
    if (i < n - w) push(i + w, i);
  }
  return out;
}
/** Estimate a boundary palette, grow only the background from the rectangle
 * perimeter, and retain the foreground components inside the user's box. */
export function subject(img: Plane, a: Point, b: Point, tolerance: number): Mask {
  if (dist(a, b) < 3) return region(img, [a], tolerance, true, true);
  const { width: w, height: h, data } = img,
    [x, y, width, height] = rect(a, b),
    left = clamp(Math.floor(x), 0, w - 1),
    right = clamp(Math.ceil(x + width), 0, w - 1),
    top = clamp(Math.floor(y), 0, h - 1),
    bottom = clamp(Math.ceil(y + height), 0, h - 1);
  const out = new Uint8Array(w * h),
    queue = new Int32Array((right - left + 1) * (bottom - top + 1)),
    palette: number[] = [];
  let head = 0,
    tail = 0;
  for (let j = top; j <= bottom; j++) out.fill(255, j * w + left, j * w + right + 1);
  const add = (i: number, prev?: number) => {
    if (!out[i]) return;
    const d = i * 4;
    if (prev != null) {
      if (
        contrast(data, d, prev * 4) > tolerance + 8 ||
        !palette.some((p) => contrast(data, p, d) < tolerance * 1.5 + 12)
      )
        return;
    } else if (palette.length < 32 && !palette.some((p) => contrast(data, p, d) <= tolerance * 0.65 + 5))
      palette.push(d);
    out[i] = 0;
    queue[tail++] = i;
  };
  for (let i = left; i <= right; i++) {
    add(top * w + i);
    add(bottom * w + i);
  }
  for (let j = top; j <= bottom; j++) {
    add(j * w + left);
    add(j * w + right);
  }
  while (head < tail) {
    const p = queue[head++];
    if (p % w) add(p - 1, p);
    if (p % w < w - 1) add(p + 1, p);
    add(p - w, p);
    add(p + w, p);
  }
  // Tight drags over a flat object have no contrasting border. Select the
  // contiguous center color, constrained to the box, instead of the whole image.
  if (!out.some(Boolean)) {
    const mask = region(img, [lerp(a, b, 0.5)], tolerance);
    for (let j = top; j <= bottom; j++) out.set(mask.subarray(j * w + left, j * w + right + 1), j * w + left);
  }
  return out;
}
export function stamps(pts: Point[], step: number, fn: (p: Point, prev: Point) => void) {
  if (!pts.length) return;
  let prev = pts[0];
  fn(prev, prev);
  let carry = step;
  for (let j = 1; j < pts.length; j++) {
    const a = pts[j - 1],
      b = pts[j],
      n = dist(a, b);
    if (n < 1e-6) continue;
    for (; carry <= n; carry += step) {
      const p = lerp(a, b, carry / n);
      fn(p, prev);
      prev = p;
    }
    carry -= n;
  }
  const end = pts.at(-1)!;
  if (dist(end, prev) > step * 0.35) fn(end, prev);
}
export function magnetic(img: Plane, pts: Point[], radius: number) {
  const { data, width: w, height: h } = img,
    path: Point[] = [];
  stamps(pts, Math.max(2, radius / 3), ([x, y]) => {
    let best = 22,
      found: Point = [x, y];
    for (let j = Math.max(1, Math.round(y) - radius); j <= Math.min(h - 2, Math.round(y) + radius); j++)
      for (let i = Math.max(1, Math.round(x) - radius); i <= Math.min(w - 2, Math.round(x) + radius); i++) {
        const p = 4 * (j * w + i),
          edge = contrast(data, p - 4, p + 4) + contrast(data, p - w * 4, p + w * 4);
        const score =
          edge - 5 * Math.hypot(i - x, j - y) - (path.length ? dist(path.at(-1)!, [i, j]) * 1.5 : 0);
        if (score > best) {
          best = score;
          found = [i, j];
        }
      }
    path.push(found);
  });
  return path;
}
export function combineMasks(
  old: Mask | undefined,
  fresh: Mask,
  mode: 'add' | 'remove' | 'replace' | 'intersect'
) {
  if (old && old.length === fresh.length && mode !== 'replace')
    for (let i = 0; i < fresh.length; i++)
      fresh[i] =
        mode === 'remove'
          ? Math.max(0, old[i] - fresh[i])
          : mode === 'intersect'
            ? Math.min(old[i], fresh[i])
            : Math.max(old[i], fresh[i]);
  return fresh;
}
export function maskBox(mask: Mask, w: number) {
  let x = w,
    y = mask.length / w,
    r = -1,
    b = -1;
  for (let i = 0; i < mask.length; i++)
    if (mask[i]) {
      const a = i % w,
        c = (i / w) | 0;
      if (a < x) x = a;
      if (c < y) y = c;
      if (a > r) r = a;
      b = c;
    }
  return r < 0 ? undefined : { x, y, w: r - x + 1, h: b - y + 1 };
}
export function shiftMask(mask: Mask, w: number, dx: number, dy: number) {
  const moved = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++)
    if (mask[i]) {
      const x = (i % w) + dx,
        j = i + dy * w + dx;
      if (x >= 0 && x < w && j >= 0 && j < mask.length) moved[j] = mask[i];
    }
  return moved;
}
