import type { Point } from '@/model/types';
export type Magnet = {
  point: Point;
  kind: 'Anchor' | 'Bounds' | 'Canvas' | 'Guide' | 'Grid';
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

/** Snap independently to the nearest vertical and horizontal user guides. */
export function guideMagnet(
  p: Point,
  guides: { axis: 'x' | 'y'; position: number }[],
  radius: number,
  fixedAxis?: 0 | 1
): Magnet | undefined {
  let x: number | undefined,
    y: number | undefined,
    dx = radius,
    dy = radius;
  for (const guide of guides) {
    if (!Number.isFinite(guide.position)) continue;
    if (guide.axis === 'x' && fixedAxis !== 0 && Math.abs(p[0] - guide.position) <= dx) {
      x = guide.position;
      dx = Math.abs(p[0] - guide.position);
    }
    if (guide.axis === 'y' && fixedAxis !== 1 && Math.abs(p[1] - guide.position) <= dy) {
      y = guide.position;
      dy = Math.abs(p[1] - guide.position);
    }
  }
  return x !== undefined || y !== undefined
    ? { kind: 'Guide', point: [x ?? p[0], y ?? p[1]], vertical: x !== undefined, horizontal: y !== undefined }
    : undefined;
}

/** Align moving box edges and centres independently with stationary bounds. */
export function boundsMagnet(
  points: Point[],
  targets: Pin[],
  guides: { axis: 'x' | 'y'; position: number }[],
  radius: number,
  w: number,
  h: number,
  fixedAxis?: 0 | 1
): { offset: Point; cue: Magnet } | undefined {
  const xs = [0, w / 2, w],
    ys = [0, h / 2, h];
  for (const target of targets)
    if (target.kind === 'Bounds') {
      xs.push(target.point[0]);
      ys.push(target.point[1]);
    }
  for (const guide of guides) (guide.axis === 'x' ? xs : ys).push(guide.position);
  let dx: number | undefined,
    dy: number | undefined,
    x = 0,
    y = 0;
  for (const point of points) {
    if (fixedAxis !== 0)
      for (const target of xs) {
        const difference = target - point[0];
        if (
          Number.isFinite(difference) &&
          Math.abs(difference) <= radius &&
          (dx === undefined || Math.abs(difference) < Math.abs(dx))
        ) {
          dx = difference;
          x = target;
        }
      }
    if (fixedAxis !== 1)
      for (const target of ys) {
        const difference = target - point[1];
        if (
          Number.isFinite(difference) &&
          Math.abs(difference) <= radius &&
          (dy === undefined || Math.abs(difference) < Math.abs(dy))
        ) {
          dy = difference;
          y = target;
        }
      }
  }
  if (dx === undefined && dy === undefined) return;
  return {
    offset: [dx ?? 0, dy ?? 0],
    cue: {
      kind: 'Bounds',
      point: [dx === undefined ? points[0][0] : x, dy === undefined ? points[0][1] : y],
      vertical: dx !== undefined,
      horizontal: dy !== undefined,
    },
  };
}
