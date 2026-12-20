import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
import { nativeTransformPoints, nativeRoundCorners } from '@/engine/nativeGeometry';
import { roundCorners } from '@/nodes/geometry';
import type { Point } from '@/model/types';

const points: Point[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

function responseBuffer(pts: number[][]): ArrayBuffer {
  const buf = new ArrayBuffer(4 + pts.length * 2 * 8);
  const dv = new DataView(buf);
  dv.setUint32(0, pts.length, true);
  for (let i = 0; i < pts.length; i++) {
    dv.setFloat64(4 + i * 2 * 8, pts[i][0], true);
    dv.setFloat64(4 + i * 2 * 8 + 8, pts[i][1], true);
  }
  return buf;
}

describe('native geometry', () => {
  beforeEach(() => native.invoke.mockReset());
  it('serializes the transform request and returns transformed points', async () => {
    const expected = points.map((p) => [p[0] + 10, p[1] + 20]);
    native.invoke.mockResolvedValue(responseBuffer(expected));
    const result = await nativeTransformPoints(points, false, 10, 20, 0, 1);
    expect(result).toEqual(expected);
    const [cmd, input] = native.invoke.mock.calls[0];
    expect(cmd).toBe('process_geometry');
    const view = new DataView(input.buffer);
    expect(view.getUint32(0, true)).toBe(0); // transform
    expect([view.getFloat64(4, true), view.getFloat64(12, true)]).toEqual([10, 20]);
    expect(view.getUint32(37, true)).toBe(4); // npoints
  });
  it('serializes the roundcorners request', async () => {
    native.invoke.mockResolvedValue(responseBuffer(points));
    await nativeRoundCorners(points, true, 5, 3);
    const [cmd, input] = native.invoke.mock.calls[0];
    expect(cmd).toBe('process_geometry');
    const view = new DataView(input.buffer);
    expect(view.getUint32(0, true)).toBe(1); // roundcorners
    expect(view.getFloat64(4, true)).toBe(5); // radius
    expect(view.getUint8(36)).toBe(1); // closed
  });
  it('falls back to undefined when the command fails', async () => {
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeTransformPoints(points, false, 10, 20, 0, 1)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
  it('falls back when the output length is wrong', async () => {
    const buf = new ArrayBuffer(20);
    new DataView(buf).setUint32(0, 10, true); // claims 10 points, only 1 present
    native.invoke.mockResolvedValueOnce(buf);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeTransformPoints(points, false, 10, 20, 0, 1)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(0);
    warn.mockRestore();
  });
  it('rejects oversized payloads without invoking', async () => {
    const big = Array.from({ length: 9000 }, () => [0, 0]) as unknown as Point[];
    expect(await nativeTransformPoints(big, false, 0, 0, 0, 1)).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
  });
});

describe('roundCorners native overwrite', () => {
  it('overwrites the result with native points when they resolve', async () => {
    const nativeResult = [
      [100, 100],
      [200, 100],
      [200, 200],
      [100, 200],
    ];
    native.invoke.mockResolvedValue(responseBuffer(nativeResult));
    const result = roundCorners(points, true, 10, 4);
    expect(result.length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(result).toEqual(nativeResult));
    native.invoke.mockReset();
  });
  it('keeps the TypeScript result when native is unavailable', async () => {
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    const result = roundCorners(points, true, 0, 1);
    expect(result).toEqual(points);
    await Promise.resolve();
    expect(result).toEqual(points);
  });
});
