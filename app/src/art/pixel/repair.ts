import type { Mask, Plane } from './regions';
import { maskBox, contrast } from './regions';
import { clamp } from '@/model/math';

/** Fill a hole from the outside inward. Each boundary pixel carries its
 * nearest known source. A small deterministic patch search favors a texture
 * whose surrounding colors agree with already reconstructed neighbors. */
export function healHole(image: Plane, mask: Mask, texture = true) {
  const { width: w, height: h, data: a } = image,
    n = w * h;
  const box = maskBox(mask, w);
  if (!box) return;
  const source = a.slice(),
    unknown = mask.slice(),
    queue = new Int32Array(box.w * box.h);
  const origin = new Int32Array(n);
  let head = 0,
    tail = 0;
  const add = (i: number, neighbor: number) => {
    if (unknown[i] && origin[i] === 0) {
      queue[tail++] = i;
      origin[i] = origin[neighbor] || neighbor + 1;
    }
  };
  const adjacent = (i: number, op: (j: number) => void) => {
    const x = i % w;
    if (x) op(i - 1);
    if (x < w - 1) op(i + 1);
    if (i >= w) op(i - w);
    if (i < n - w) op(i + w);
  };
  for (let y = box.y; y < box.y + box.h; y++)
    for (let x = box.x; x < box.x + box.w; x++) {
      const i = y * w + x;
      if (unknown[i])
        adjacent(i, (j) => {
          if (!unknown[j]) add(i, j);
        });
    }
  const dirs = [-1, 1, w, -w, -w - 1, -w + 1, w - 1, w + 1];
  while (head < tail) {
    const i = queue[head++],
      p = i * 4;
    let cand = origin[i] - 1;
    let count = 0,
      r = 0,
      g = 0,
      b = 0,
      alpha = 0;
    adjacent(i, (j) => {
      if (!unknown[j]) {
        count++;
        r += a[4 * j];
        g += a[4 * j + 1];
        b += a[4 * j + 2];
        alpha += a[4 * j + 3];
      }
    });
    if (!count) continue;
    if (texture && box.w * box.h < 500000) {
      let cost = Infinity;
      // Continue offsets from nearby successful matches, plus reflected samples.
      const first = cand,
        ex = (first % w) - (i % w),
        ey = ((first / w) | 0) - ((i / w) | 0);
      for (let k = -2; k < dirs.length; k++) {
        const j = i + dirs[k];
        const q =
          k === -2
            ? first
            : k === -1
              ? first + ex + w * ey
              : !unknown[j] && origin[j]
                ? origin[j] - 1 - dirs[k]
                : -1;
        if (q < 0 || q >= n || mask[q]) continue;
        let s = 0,
          used = 0;
        for (const d of dirs) {
          const v = i + d,
            t = q + d;
          if (v < 0 || v >= n || t < 0 || t >= n || unknown[v] || mask[t]) continue;
          used++;
          for (let u = 0; u < 4; u++) s += Math.abs(a[v * 4 + u] - source[t * 4 + u]);
        }
        const e = used ? s / used + (8 - used) * 2 : 1e6;
        if (e < cost) {
          cost = e;
          cand = q;
        }
      }
    }
    const weight = texture ? 0.48 : 0.1;
    origin[i] = cand + 1;
    const v = [r, g, b, alpha];
    for (let k = 0; k < 4; k++) a[p + k] = source[cand * 4 + k] * weight + ((1 - weight) * v[k]) / count;
    unknown[i] = 0;
    adjacent(i, (j) => add(j, i));
  }
}
export function matchingPatch(img: Plane, cx: number, cy: number, r: number) {
  const { data: a, width: w, height: h } = img;
  let cost = Infinity,
    dx = 0,
    dy = 0;
  // Compare small rings outside the damaged area; center pixels are never evidence.
  for (let k = 0; k < 32; k++) {
    const q = (k * Math.PI) / 8,
      d = (k < 16 ? 2.25 : 3.4) * r,
      ox = Math.round(Math.cos(q) * d),
      oy = Math.round(Math.sin(q) * d);
    if (cx + ox - r < 0 || cx + ox + r > w || cy + oy - r < 0 || cy + oy + r > h) continue;
    let s = 0;
    for (let j = 0; j < 24; j++) {
      const t = (j * Math.PI) / 12,
        x = clamp(Math.round(cx + r * 1.05 * Math.cos(t)), 0, w - 1),
        y = clamp(Math.round(cy + r * 1.05 * Math.sin(t)), 0, h - 1);
      const v = y * w + x,
        u = clamp(y + oy, 0, h - 1) * w + clamp(x + ox, 0, w - 1);
      s += contrast(a, v * 4, u * 4);
    }
    if (s < cost) {
      cost = s;
      dx = ox;
      dy = oy;
    }
  }
  return { dx, dy };
}
