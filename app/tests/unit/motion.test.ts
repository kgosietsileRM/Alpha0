import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { matchMotion, motionField, warpMotion, warpMotionPixels } from '@/engine/motion';

const frames = () => {
  const a = new Uint8ClampedArray(32 * 33 * 4),
    b = new Uint8ClampedArray(a.length);
  for (let i = 0; i < a.length; i++) {
    a[i] = (i * 47 + 9) % 256;
    b[i] = (i * 79 + 17) % 256;
  }
  return [a, b] as const;
};
describe('footage motion estimation', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('uses the original matcher in browsers', async () => {
    const [a, b] = frames();
    expect(await motionField(a, b, 32, 33)).toEqual(matchMotion(a, b, 32, 33));
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends both frames and accepts planar signed motion vectors', async () => {
    const [a, b] = frames(),
      expected = matchMotion(a, b, 32, 33);
    const output = new Int8Array(expected.X.length * 2);
    output.set(expected.X);
    output.set(expected.Y, expected.X.length);
    native.enabled = true;
    native.invoke.mockResolvedValue(output.buffer);
    expect(await motionField(a, b, 32, 33)).toEqual(expected);
    const [name, bytes] = native.invoke.mock.calls[0],
      header = new DataView(bytes.buffer);
    expect(name).toBe('estimate_footage_motion');
    expect([header.getUint32(0, true), header.getUint32(4, true)]).toEqual([32, 33]);
    expect(bytes.slice(8, 8 + a.length)).toEqual(new Uint8Array(a));
    expect(bytes.slice(8 + a.length)).toEqual(new Uint8Array(b));
  });
  it('falls back on failed, malformed or out-of-range native responses', async () => {
    const [a, b] = frames(),
      expected = matchMotion(a, b, 32, 33);
    native.enabled = true;
    const invalid = new Int8Array(expected.X.length * 2);
    invalid[0] = 7;
    native.invoke
      .mockRejectedValueOnce(Error('unavailable'))
      .mockResolvedValueOnce(new ArrayBuffer(1))
      .mockResolvedValueOnce(invalid.buffer);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 3; i++) expect(await motionField(a, b, 32, 33)).toEqual(expected);
    expect(warning).toHaveBeenCalledTimes(3);
    warning.mockRestore();
  });
});

describe('motion-compensated frame warping', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  const field = () => ({ X: new Int8Array(25), Y: new Int8Array(25), cols: 5, block: 8, w: 32, ht: 32 });
  const a = () => new Uint8ClampedArray([0, 1, 2, 255, 100, 101, 102, 255]);
  const b = () => new Uint8ClampedArray([1, 2, 3, 255, 101, 102, 103, 255]);
  it('blends in the portable path using clamped-array rounding', async () => {
    expect(await warpMotion(a(), b(), 2, 1, 0.5, field())).toEqual(
      new Uint8ClampedArray([0, 2, 2, 255, 100, 102, 102, 255])
    );
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends the frame and motion field to the desktop worker', async () => {
    native.enabled = true;
    const expected = warpMotionPixels(a(), b(), 2, 1, 0.5, field());
    native.invoke.mockResolvedValue(expected.buffer);
    expect(await warpMotion(a(), b(), 2, 1, 0.5, field())).toEqual(expected);
    const [command, bytes] = native.invoke.mock.calls[0],
      v = new DataView(bytes.buffer);
    expect(command).toBe('warp_footage_frame');
    expect([0, 4, 8, 12].map((i) => v.getUint32(i, true))).toEqual([2, 1, 32, 32]);
    expect(v.getFloat64(16, true)).toBe(0.5);
    expect(bytes.slice(74, 82)).toEqual(new Uint8Array(a()));
    expect(bytes.slice(82)).toEqual(new Uint8Array(b()));
  });
  it('falls back after invalid results or errors', async () => {
    native.enabled = true;
    native.invoke.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(new ArrayBuffer(1));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const expected = warpMotionPixels(a(), b(), 2, 1, 0.5, field());
    expect(await warpMotion(a(), b(), 2, 1, 0.5, field())).toEqual(expected);
    expect(await warpMotion(a(), b(), 2, 1, 0.5, field())).toEqual(expected);
    expect(warning).toHaveBeenCalledTimes(2);
    warning.mockRestore();
  });
});
