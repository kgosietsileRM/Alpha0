import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPalette, quantize } from 'gifenc';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { mapGifPalette, quantizeGifPalette } from '@/engine/gifPalette';

const pixels = () => new Uint8ClampedArray([12, 34, 56, 255, 100, 120, 140, 0]);
const palette = [
  [0, 0, 0],
  [120, 120, 120],
  [255, 255, 255],
];
describe('GIF palette mapping', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('uses gifenc in browsers', async () => {
    expect(await mapGifPalette(pixels(), palette, applyPalette)).toEqual(applyPalette(pixels(), palette));
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends RGB palette and RGBA frame to the native worker', async () => {
    native.enabled = true;
    const expected = applyPalette(pixels(), palette);
    native.invoke.mockResolvedValue(expected.buffer);
    expect(await mapGifPalette(pixels(), palette, applyPalette)).toEqual(expected);
    const [name, input] = native.invoke.mock.calls[0];
    expect(name).toBe('map_gif_palette');
    expect(new DataView(input.buffer).getUint32(0, true)).toBe(3);
    expect([...input.slice(4)]).toEqual([...palette.flat(), ...pixels()]);
  });
  it('falls back on errors, incorrect length and invalid indices', async () => {
    native.enabled = true;
    native.invoke
      .mockRejectedValueOnce(Error('offline'))
      .mockResolvedValueOnce(new ArrayBuffer(1))
      .mockResolvedValueOnce(new Uint8Array([0, 3]).buffer);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 3; i++)
      expect(await mapGifPalette(pixels(), palette, applyPalette)).toEqual(applyPalette(pixels(), palette));
    expect(warning).toHaveBeenCalledTimes(3);
    warning.mockRestore();
  });
});

describe('GIF palette quantization', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('uses gifenc in the browser', async () => {
    expect(await quantizeGifPalette(pixels(), quantize)).toEqual(quantize(pixels(), 256));
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends raw pixels and decodes the native RGB palette', async () => {
    const expected = quantize(pixels(), 256);
    native.enabled = true;
    native.invoke.mockResolvedValue(Uint8Array.from(expected.flat()).buffer);
    expect(await quantizeGifPalette(pixels(), quantize)).toEqual(expected);
    expect(native.invoke.mock.calls[0][0]).toBe('quantize_gif_palette');
    expect(native.invoke.mock.calls[0][1]).toEqual(new Uint8Array(pixels()));
  });
  it('falls back for worker errors and malformed palettes', async () => {
    native.enabled = true;
    native.invoke.mockRejectedValueOnce(Error('too complex')).mockResolvedValueOnce(new ArrayBuffer(4));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 2; i++)
      expect(await quantizeGifPalette(pixels(), quantize)).toEqual(quantize(pixels(), 256));
    expect(warning).toHaveBeenCalledTimes(2);
    warning.mockRestore();
  });
  it('uses gifenc for subarray views to preserve its whole-buffer behavior', async () => {
    native.enabled = true;
    const sub = new Uint8ClampedArray([0, 0, 0, 255, 100, 100, 100, 255]).subarray(4);
    expect(await quantizeGifPalette(sub, quantize)).toEqual(quantize(sub, 256));
    expect(native.invoke).not.toHaveBeenCalled();
  });
});
