import { clamp } from '@/model/math';
import type { Pigment } from './types';
import type { Point } from '@/model/types';
export type RGB = [number, number, number];
export const channels = (color: string): RGB => {
  const v = parseInt(color.slice(1, 7), 16);
  return [v >> 16, (v >> 8) & 255, v & 255];
};
export const hex = (values: ArrayLike<number>) =>
  '#' + [0, 1, 2].map((j) => clamp(Math.round(values[j]), 0, 255).toString(16).padStart(2, '0')).join('');
export function tint(a: string, b: string, t: number) {
  const u = channels(a),
    v = channels(b);
  return hex(u.map((x, i) => x + (v[i] - x) * t));
}
export function ramp(type: Pigment['type'], dx: number, dy: number) {
  switch (type) {
    case 'Linear':
      return clamp(dx, 0, 1);
    case 'Radial':
      return Math.min(1, Math.hypot(dx, dy));
    case 'Diamond':
      return Math.min(1, Math.abs(dx) + Math.abs(dy));
    case 'Reflected':
      return Math.min(1, Math.abs(dx));
    case 'Angular':
      return (1 + Math.atan2(dy, dx) / (Math.PI * 2)) % 1;
    case 'Checks':
      return (Math.floor(dx * 2) + Math.floor(dy * 2)) & 1;
    case 'Dots':
      return (dx - Math.round(dx)) ** 2 + (dy - Math.round(dy)) ** 2 < 0.06 ? 0 : 1;
    case 'Stripes':
      return Math.floor((dx + dy) * 2) & 1;
  }
}
export function sampler(p: Pigment) {
  const [x, y] = p.a,
    dx = p.b[0] - x,
    dy = p.b[1] - y,
    d = dx * dx + dy * dy || 1,
    a = channels(p.first),
    b = channels(p.last),
    nodes = p.nodes?.map((n) => ({ p: n.p, c: channels(n.color) }));
  const out: RGB = [0, 0, 0];
  return (u: number, v: number) => {
    const t = ramp(p.type, ((u - x) * dx + (v - y) * dy) / d, ((v - y) * dx - (u - x) * dy) / d);
    for (let i = 0; i < 3; i++) out[i] = a[i] + (b[i] - a[i]) * t;
    if (nodes?.length) {
      let weight = 1;
      for (const n of nodes) {
        const [cx, cy] = n.p;
        const w = (d * 0.048) / (0.00001 + (u - cx) ** 2 + (v - cy) ** 2);
        weight += w;
        for (let k = 0; k < 3; k++) out[k] += n.c[k] * w;
      }
      for (let i = 0; i < 3; i++) out[i] /= weight;
    }
    return out;
  };
}
export const paintSpec = (
  type: Pigment['type'],
  a: Point,
  b: Point,
  first: string,
  last: string
): Pigment => ({ type, a, b, first, last });
