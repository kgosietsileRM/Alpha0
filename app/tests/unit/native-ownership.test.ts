import { describe, expect, it, vi } from 'vitest';

// Deferred native boundary: if a synchronous pipeline schedules native work
// and overwrites its published result when the promise resolves, these tests
// observe both the call and the late mutation (node-plan 1B.4 input ownership).
const native = vi.hoisted(() => {
  let resolvePending: (v: Uint8Array) => void = () => {};
  const pending = new Promise<Uint8Array>((res) => {
    resolvePending = res;
  });
  return { pending, resolve: (v: Uint8Array) => resolvePending(v), calls: 0, size: 0 };
});
vi.mock('@/engine/native', () => ({
  invokeNative: () => {
    native.calls++;
    return native.pending.then(() => new Uint8Array(native.size).fill(255));
  },
}));
const round = vi.hoisted(() => {
  let resolvePending: (v: [number, number][] | undefined) => void = () => {};
  const pending = new Promise<[number, number][] | undefined>((res) => {
    resolvePending = res;
  });
  return { pending, resolve: (v: [number, number][] | undefined) => resolvePending(v), calls: 0 };
});
vi.mock('@/engine/nativeGeometry', () => ({
  nativeRoundCorners: () => {
    round.calls++;
    return round.pending;
  },
  nativeTransformPoints: () => round.pending.then(() => undefined),
}));

import { roundCorners } from '@/nodes/geometry';
import { pass } from '@/reel/specs';
import { processPixels } from '@/reel/grade';

const flush = async () => {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  await Promise.resolve();
};

describe('native ownership in synchronous pipelines (1B)', () => {
  it('grade path never schedules native work or mutates the buffer after return', async () => {
    const W = 8,
      H = 8;
    native.size = W * H * 4;
    const data = new Uint8ClampedArray(W * H * 4).fill(90);
    const calls = native.calls;
    processPixels(data, W, H, pass('test', 'avGrade', () => ({})), 3, 1);
    const returned = new Uint8ClampedArray(data);
    native.resolve(new Uint8Array(W * H * 4));
    await flush();
    expect(native.calls).toBe(calls);
    expect(data).toEqual(returned);
  });
  it('lens path (processLens via grade routing) never schedules native work', async () => {
    const W = 8,
      H = 8;
    native.size = W * H * 4;
    const data = new Uint8ClampedArray(W * H * 4).fill(90);
    const calls = native.calls;
    processPixels(data, W, H, pass('test', 'avDirectionalBlur', () => ({ length: 4, angle: 0 })), 3, 1);
    const returned = new Uint8ClampedArray(data);
    await flush();
    expect(native.calls).toBe(calls);
    expect(data).toEqual(returned);
  });
  it('roundCorners returns a stable array with no async refill', async () => {
    const square: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const calls = round.calls;
    const rounded = roundCorners(square, true, 2, 4);
    const snapshot = rounded.map((p) => [...p]);
    const untouched = roundCorners(square, true, 0, 4);
    round.resolve([
      [999, 999],
      [1000, 1000],
    ]);
    await flush();
    expect(round.calls).toBe(calls);
    expect(rounded).toEqual(snapshot);
    expect(untouched).toEqual(square);
  });
});
