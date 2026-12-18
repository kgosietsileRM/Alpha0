import { clamp, mix, mod } from '@/model/math';
import type { TextureSource } from './model';
const tau = 2 * Math.PI;
const curve = (x: number) => x * x * (3 - 2 * x);
/** Periodic value noise. Hash integer lattice sites before interpolation so
 * a change of map resolution doesn't move the islands on the object. */
function hash(i: number, j: number, seed: number) {
  let n = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
export function noise(u: number, v: number, n: number, s: number) {
  const x = u * n,
    y = v * n,
    i = Math.floor(x),
    j = Math.floor(y),
    a = curve(x - i),
    b = curve(y - j);
  const x0 = mod(i, n),
    x1 = (x0 + 1) % n,
    y0 = mod(j, n),
    y1 = (y0 + 1) % n;
  return mix(mix(hash(x0, y0, s), hash(x1, y0, s), a), mix(hash(x0, y1, s), hash(x1, y1, s), a), b);
}
export function pattern(src: TextureSource['src'], u: number, v: number, density: number, seed: number) {
  const n = Math.round(density);
  const x = u * n,
    y = v * n;
  switch (src) {
    case 'Radial':
      return clamp(Math.hypot(u - 0.5, v - 0.5) * 2, 0, 1);
    case 'Rings':
      return 0.5 - 0.5 * Math.cos(Math.hypot(u - 0.5, v - 0.5) * n * tau);
    case 'Clouds': {
      const m = Math.max(1, Math.round(n * 0.5));
      return clamp(
        (noise(u, v, m, seed) * 0.55 +
          noise(u, v, 2 * m, seed + 1) * 0.26 +
          noise(u, v, 4 * m, seed + 2) * 0.13 +
          noise(u, v, 8 * m, seed + 3) * 0.06 -
          0.5) *
          1.6 +
          0.5,
        0,
        1
      );
    }
    case 'Waves':
      return 0.5 + 0.5 * Math.sin(y * tau + Math.sin(x * tau) * 1.45 + Math.cos(tau * u));
    case 'Wood': {
      const grain = noise(u, v, n * 8, seed),
        bend = noise(u, v, 3, seed + 1);
      const vein = Math.cos(tau * (x + 0.8 * bend + 0.045 * grain + 0.12 * Math.cos(tau * v)));
      return clamp(0.59 * grain + 0.26 * bend + 0.24 * vein, 0, 1);
    }
    case 'Bricks': {
      const off = mod(x + Math.floor(y * 2) * 0.5, 1),
        t = mod(y * 2, 1);
      return 1 - curve(clamp((Math.min(off, 1 - off, t * 0.5, (1 - t) * 0.5) - 0.014) * 58, 0, 1));
    }
    case 'Cells': {
      let first = 4,
        next = 4;
      const i = Math.floor(x),
        j = Math.floor(y);
      for (let a = i - 1; a <= i + 1; a++)
        for (let b = j - 1; b <= j + 1; b++) {
          const c = mod(a, n),
            d = mod(b, n),
            dx = a + 0.1 + 0.8 * hash(c, d, seed) - x,
            dy = b + 0.1 + 0.8 * hash(c, d, seed + 1) - y,
            rr = dx * dx + dy * dy;
          if (rr < first) {
            next = first;
            first = rr;
          } else next = Math.min(rr, next);
        }
      return curve(clamp(1 - 6 * (Math.sqrt(next) - Math.sqrt(first)), 0, 1));
    }
    default:
      return 0;
  }
}
