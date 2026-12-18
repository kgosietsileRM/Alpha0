import { lerp, minus, plus, scale, unit } from '@/ink/curves';
import type { Point } from '@/model/types';
import { clamp } from '@/model/math';

export const gripNames = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w', 'rotate', 'pivot'] as const;
/** Same order for the layer selection and Free Transform. The stem follows
 * the outward normal of the top edge, even after a flip, shear or rotation. */
export function grips(pts: Point[], zoom: number) {
  const edges = pts.map((p, i) => lerp(p, pts[(i + 1) % 4], 0.5));
  const [x, y] = unit(minus(pts[1], pts[0])),
    n: Point = [y, -x],
    inside = minus(edges[2], edges[0]);
  const dir = n[0] * inside[0] + n[1] * inside[1] > 0 ? -1 : 1;
  return [...pts, ...edges, plus(edges[0], scale(n, (dir * 24) / zoom))];
}
/** Local scaling relative to the untouched grip. Project the new vector
 * on the initial diagonal when proportions are locked. A negative scale
 * can flip artwork, but never strand the layer on a singular matrix. */
export function gripScale(from: Point, delta: Point, id: number, proportional: boolean): Point {
  const [x, y] = from,
    [dx, dy] = delta;
  const limit = (k: number) => clamp(Math.abs(k) < 0.002 ? (k < 0 ? -0.002 : 0.002) : k, -100, 100);
  if (id < 4 && proportional) {
    const k = limit(1 + (dx * x + dy * y) / (x * x + y * y || 1));
    return [k, k];
  }
  return [
    id !== 4 && id !== 6 && Math.abs(x) > 0.0001 ? limit(1 + dx / x) : 1,
    id !== 5 && id !== 7 && Math.abs(y) > 0.0001 ? limit(1 + dy / y) : 1,
  ];
}
export function gripCursor(grip: number, a: Point, b: Point, turn: number) {
  if (grip === 8) return 'rotate';
  if (grip === 9) return 'move';
  const angle = turn + (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round(angle / 45) % 4) + 4) % 4];
}
export const oppositeGrip = (index: number) => (index < 4 ? (index + 2) % 4 : 4 + ((index - 2) % 4));
