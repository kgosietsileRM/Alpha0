import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
import { nativeLensPixels } from '@/engine/nativeLens';
import { processLens } from '@/fx/pixels';

const values = {
  length: 28,
  angle: 30,
  amount: 26,
  centerX: 50,
  centerY: 50,
  detail: 2,
  cutoff: 3,
  intensity: 110,
  reach: 58,
  bright: 40,
  lightX: 32,
  lightY: 29,
  bloom: 88,
  tintHue: 34,
  ghosts: 61,
  width: 7,
  inkHue: 232,
  inkSat: 36,
  inkLight: 11,
  opacity: 74,
  distance: 9,
  feather: 6,
  depth: 93,
  gloss: 74,
  cell: 10,
  contrast: 14,
  chroma: 36,
  weight: 2,
  sensitivity: 63,
  twist: 164,
  size: 55,
  sectors: 6,
  rotate: 0,
  zoom: 110,
  pitch: 5,
  duty: 40,
  roll: 0,
  bands: 39,
  chance: 42,
  split: 8,
  seed: 18,
  hold: 2,
  strength: 53,
  mix: 50,
};

function image() {
  return new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
}

describe('native lens pixels', () => {
  beforeEach(() => native.invoke.mockReset());
  it('serializes the request and returns processed pixels', async () => {
    const data = image();
    const processed = new Uint8Array(data.buffer.slice(0));
    native.invoke.mockResolvedValue(processed.buffer);
    const result = await nativeLensPixels(data, 2, 2, 'avSharpen', values, 1, 1);
    expect(result).toBeInstanceOf(Uint8ClampedArray);
    expect(result!.length).toBe(16);
    const [cmd, input] = native.invoke.mock.calls[0];
    expect(cmd).toBe('process_lens_pixels');
    const view = new DataView(input.buffer);
    expect([view.getUint32(0, true), view.getUint32(4, true)]).toEqual([2, 2]);
    expect(view.getUint32(24, true)).toBe(2); // avSharpen
    expect(view.getFloat64(28 + 2 * 8, true)).toBe(26); // amount
    expect(view.getFloat64(28 + 43 * 8, true)).toBe(50); // mix
    expect(Array.from(new Uint8Array(input.buffer, 28 + 44 * 8))).toEqual(Array.from(data));
  });
  it('falls back to undefined when the command fails', async () => {
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeLensPixels(image(), 2, 2, 'avSharpen', values, 1, 1)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
  it('falls back when the output length is wrong', async () => {
    native.invoke.mockResolvedValueOnce(new Uint8Array([1, 2, 3]).buffer);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeLensPixels(image(), 2, 2, 'avSharpen', values, 1, 1)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(0);
    warn.mockRestore();
  });
  it('rejects unknown kinds and oversized payloads', async () => {
    expect(await nativeLensPixels(image(), 2, 2, 'avNotAKind' as any, values, 1, 1)).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
    expect(await nativeLensPixels(image(), 5000, 5000, 'avSharpen', values, 1, 1)).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
  });
});

describe('processLens native overwrite', () => {
  it('overwrites the buffer with native pixels when they resolve', async () => {
    const data = image();
    const flipped = new Uint8ClampedArray(data.map((v) => 255 - v));
    native.invoke.mockResolvedValue(flipped.buffer);
    processLens(data, 2, 2, 'avSharpen', values as any, 1, 1);
    expect(data.length).toBe(16);
    await vi.waitFor(() => expect(Array.from(data)).toEqual(Array.from(flipped)));
    native.invoke.mockReset();
  });
  it('keeps the TypeScript result when native is unavailable', async () => {
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    const data = image();
    processLens(data, 2, 2, 'avSharpen', values as any, 1, 1);
    expect(data instanceof Uint8ClampedArray).toBe(true);
    expect(data.length).toBe(16);
    await Promise.resolve();
    expect(data.length).toBe(16);
  });
});
