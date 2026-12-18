import type { Point } from '@/model/types';
export type Magnet = {
  point: Point;
  kind: 'Anchor' | 'Bounds' | 'Canvas' | 'Grid';
  vertical?: boolean;
  horizontal?: boolean;
};
export type Pin = Pick<Magnet, 'kind' | 'point'> & { owner?: string };

/** Test actual points, not every possible intersection of two coordinates.
 * Magnets are circular and the caller supplies a zoom-adjusted radius. */
export function magnet(
  p: Point,
  targets: Pin[],
  radius: number,
  w: number,
  h: number,
  except?: Point,
  fixedAxis?: 0 | 1
): Magnet | undefined {
  let limit = radius * radius,
    near: Pin | undefined;
  for (const pin of targets) {
    const q = pin.point,
      d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
    if (!Number.isFinite(d) || d > limit || (d === limit && near && near.kind === 'Anchor')) continue;
    if (fixedAxis !== undefined && Math.abs(p[fixedAxis] - q[fixedAxis]) > 0.0001) continue;
    if (except && Math.abs(except[0] - q[0]) + Math.abs(except[1] - q[1]) < 0.0001) continue;
    near = pin;
    limit = d;
  }
  if (near) return near;
  const line = (v: number, size: number) => {
    const closest = (Math.max(0, Math.min(2, Math.round((2 * v) / size))) * size) / 2;
    return Math.abs(v - closest) <= radius ? closest : undefined;
  };
  const x = fixedAxis === 0 ? undefined : line(p[0], w),
    y = fixedAxis === 1 ? undefined : line(p[1], h);
  if (x !== undefined || y !== undefined)
    return {
      point: [x ?? p[0], y ?? p[1]],
      kind: 'Canvas',
      vertical: x !== undefined,
      horizontal: y !== undefined,
    };
}
