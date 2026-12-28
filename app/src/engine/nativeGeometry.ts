import { invokeNative } from './native';
import type { Point } from '@/model/types';

const HEADER = 4 + 4 * 8 + 1 + 4; // kind + params(4 f64) + closed + npoints
const MAX_POINTS = 8192;
const MAX_BYTES = 64 * 1024 * 1024;

const KIND: Record<string, number> = {
  transform: 0,
  roundcorners: 1,
};

/** Native geometry transform with a guaranteed TypeScript fallback. Returns
 * `undefined` when not on Tauri, the payload is too large, or the command
 * fails, so callers can use the TypeScript implementation. */
export async function nativeTransformPoints(
  points: Point[],
  closed: boolean,
  x: number,
  y: number,
  degrees: number,
  scale: number,
): Promise<Point[] | undefined> {
  const k = KIND.transform;
  const npoints = points.length;
  if (npoints < 2 || npoints > MAX_POINTS || points.some((p) => p.length !== 2)) return undefined;
  const params = [x, y, degrees, scale];
  const size = HEADER + npoints * 2 * 8;
  if (!params.every(Number.isFinite) || size > MAX_BYTES) return undefined;
  const input = new Uint8Array(size);
  const view = new DataView(input.buffer);
  view.setUint32(0, k, true);
  let at = 4;
  for (let i = 0; i < 4; i++) view.setFloat64(at + i * 8, params[i], true);
  at += 32;
  view.setUint8(at, closed ? 1 : 0);
  at += 1;
  view.setUint32(at, npoints, true);
  at += 4;
  for (let i = 0; i < npoints; i++) {
    view.setFloat64(at + i * 2 * 8, points[i][0], true);
    view.setFloat64(at + i * 2 * 8 + 8, points[i][1], true);
  }
  const output = await invokeNative('process_geometry', input);
  if (!output || output.byteLength < 4) return undefined;
  const dv = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const nout = dv.getUint32(0, true);
  if (output.byteLength !== 4 + nout * 2 * 8) return undefined;
  const result: Point[] = [];
  for (let i = 0; i < nout; i++)
    result.push([dv.getFloat64(4 + i * 2 * 8, true), dv.getFloat64(4 + i * 2 * 8 + 8, true)]);
  return result;
}

export async function nativeRoundCorners(
  points: Point[],
  closed: boolean,
  radius: number,
  steps: number,
): Promise<Point[] | undefined> {
  const k = KIND.roundcorners;
  const npoints = points.length;
  if (npoints < 2 || npoints > MAX_POINTS || points.some((p) => p.length !== 2)) return undefined;
  const params = [radius, steps, 0, 0];
  const size = HEADER + npoints * 2 * 8;
  if (!params.every(Number.isFinite) || size > MAX_BYTES) return undefined;
  const input = new Uint8Array(size);
  const view = new DataView(input.buffer);
  view.setUint32(0, k, true);
  let at = 4;
  for (let i = 0; i < 4; i++) view.setFloat64(at + i * 8, params[i], true);
  at += 32;
  view.setUint8(at, closed ? 1 : 0);
  at += 1;
  view.setUint32(at, npoints, true);
  at += 4;
  for (let i = 0; i < npoints; i++) {
    view.setFloat64(at + i * 2 * 8, points[i][0], true);
    view.setFloat64(at + i * 2 * 8 + 8, points[i][1], true);
  }
  const output = await invokeNative('process_geometry', input);
  if (!output || output.byteLength < 4) return undefined;
  const dv = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const nout = dv.getUint32(0, true);
  if (output.byteLength !== 4 + nout * 2 * 8) return undefined;
  const result: Point[] = [];
  for (let i = 0; i < nout; i++)
    result.push([dv.getFloat64(4 + i * 2 * 8, true), dv.getFloat64(4 + i * 2 * 8 + 8, true)]);
  return result;
}
