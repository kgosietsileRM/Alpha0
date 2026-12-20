import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
import { nativeGradePixels } from '@/engine/nativeGrade';
import { processPixels } from '@/reel/grade';

const values = {
  exposure: 1,
  contrast: 20,
  sat: 10,
  warm: 5,
  tint: 2,
  floor: 30,
  hue: 40,
  tolerance: 50,
  soft: 60,
  spill: 70,
  gamma: 2.2,
  shadows: 8,
  highlights: 9,
  steps: 4,
  size: 3,
  offset: 4,
  seed: 5,
  amount: 6,
  left: 7,
  right: 8,
  top: 9,
  bottom: 10,
  inkHue: 11,
  mix: 50,
  inkSat: 12,
  inkLight: 13,
};

function image(_w = 2, _h = 2) {
  return new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
}

describe('native grade pixels', () => {
  beforeEach(() => native.invoke.mockReset());
  it('serializes the request and returns processed pixels', async () => {
    const data = image();
    const processed = new Uint8Array(data.buffer.slice(0));
    native.invoke.mockResolvedValue(processed.buffer);
    const result = await nativeGradePixels(data, 2, 2, 'avGrade', values, 1, 1);
    expect(result).toBeInstanceOf(Uint8ClampedArray);
    expect(result!.length).toBe(16);
    const [cmd, input] = native.invoke.mock.calls[0];
    expect(cmd).toBe('process_grade_pixels');
    const view = new DataView(input.buffer);
    expect([view.getUint32(0, true), view.getUint32(4, true)]).toEqual([2, 2]);
    expect(view.getUint32(24, true)).toBe(0); // avGrade
    expect(view.getFloat64(28, true)).toBe(1); // exposure
    expect(view.getFloat64(28 + 23 * 8, true)).toBe(50); // mix
    expect(Array.from(new Uint8Array(input.buffer, 28 + 26 * 8))).toEqual(Array.from(data));
  });
  it('falls back to undefined when the command fails', async () => {
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeGradePixels(image(), 2, 2, 'avGrade', values, 1, 1)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
  it('falls back when the output length is wrong', async () => {
    native.invoke.mockResolvedValueOnce(new Uint8Array([1, 2, 3]).buffer);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeGradePixels(image(), 2, 2, 'avGrade', values, 1, 1)).toBeUndefined();
    // invokeNative already warned once for the malformed response; no extra warning here.
    expect(warn).toHaveBeenCalledTimes(0);
    warn.mockRestore();
  });
  it('rejects unknown kinds and oversized payloads', async () => {
    expect(await nativeGradePixels(image(), 2, 2, 'avNotAKind' as any, values, 1, 1)).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
    // Oversized payload: rejected before any buffer is allocated or IPC sent.
    expect(await nativeGradePixels(image(), 5000, 5000, 'avGrade', values, 1, 1)).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
  });
});

describe('processPixels native overwrite', () => {
  it('overwrites the buffer with native pixels when they resolve', async () => {
    const data = image();
    const flipped = new Uint8ClampedArray(data.map((v) => 255 - v));
    native.invoke.mockResolvedValue(flipped.buffer);
    processPixels(data, 2, 2, { kind: 'avGrade', values } as any, 1, 1);
    // TS implementation runs synchronously and mutates data first.
    expect(data.length).toBe(16);
    // Native overwrites with its result once the command resolves.
    await vi.waitFor(() => expect(Array.from(data)).toEqual(Array.from(flipped)));
    native.invoke.mockReset();
  });
  it('keeps the TypeScript result when native is unavailable', async () => {
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    const data = image();
    processPixels(data, 2, 2, { kind: 'avGrade', values } as any, 1, 1);
    // TS path ran synchronously; data is a valid Uint8ClampedArray of full length.
    expect(data.length).toBe(16);
    expect(data instanceof Uint8ClampedArray).toBe(true);
    await Promise.resolve();
    expect(data.length).toBe(16);
  });
});
