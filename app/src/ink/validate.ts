import { validStyle } from '@/art/validate';
import type { Point, Stroke } from '@/model/types';
import type { Knot } from './types';
import { isFigure, isInk, brushTips } from './tools';
import { measures, options } from './figures';
const finite = (v: number) => Number.isFinite(v) && Math.abs(v) <= 1e8;
const point = (p: Point) => Array.isArray(p) && p.length === 2 && p.every(finite);
const color = (c: string) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const validKnot = (k: Knot) =>
  k &&
  point(k.p) &&
  (k.i === undefined || point(k.i)) &&
  (k.o === undefined || point(k.o)) &&
  (k.smooth === undefined || typeof k.smooth === 'boolean');
export const MAX_KNOTS = 50000;
export function validInk(s: Stroke) {
  const a = s.art;
  if (
    !a ||
    !isInk(a.kind) ||
    !validStyle(a) ||
    !Array.isArray(s.pts) ||
    !Array.isArray(a.paths) ||
    a.paths.length > 4096 ||
    !color(s.color)
  )
    return false;
  if (s.alpha !== undefined && (!finite(s.alpha) || s.alpha < 0 || s.alpha > 1)) return false;
  if (
    !finite(s.w) ||
    s.w < 0 ||
    s.w > 4096 ||
    (a.fill !== undefined && !color(a.fill)) ||
    (a.profile !== undefined && !brushTips.includes(a.profile))
  )
    return false;
  if (a.live !== undefined) {
    const f = a.live;
    if (
      !f ||
      a.paths.length ||
      !isFigure(f.type) ||
      ![f.width, f.height].every((v) => finite(v) && v >= 0.01 && v <= 100000) ||
      !finite(f.angle)
    )
      return false;
    if (f.clockwise !== undefined && typeof f.clockwise !== 'boolean') return false;
    return options[f.type].every((k) => {
      const v = f[k],
        [, lo, hi] = measures[k];
      return v !== undefined && finite(v) && v >= lo && v <= hi && (k === 'turns' || Number.isInteger(v));
    });
  }
  let count = 0;
  return (
    !!a.paths.length &&
    a.paths.every(
      (p) =>
        p &&
        typeof p.closed === 'boolean' &&
        Array.isArray(p.knots) &&
        p.knots.length >= (p.closed ? 3 : 1) &&
        (count += p.knots.length) <= MAX_KNOTS &&
        p.knots.every(validKnot)
    )
  );
}
