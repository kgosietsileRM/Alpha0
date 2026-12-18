import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Palette } from 'gifenc';

/** Move GIF palette lookup off the UI thread for bounded desktop frames. */
export async function mapGifPalette(
  pixels: Uint8ClampedArray,
  palette: Palette,
  fallback: (pixels: Uint8ClampedArray, palette: Palette) => Uint8Array
): Promise<Uint8Array> {
  const size = 4 + palette.length * 3 + pixels.byteLength;
  if (
    isTauri() &&
    pixels.byteLength % 4 === 0 &&
    size <= 64 * 1024 * 1024 &&
    palette.length > 0 &&
    palette.length <= 256 &&
    palette.every(
      (color) =>
        color.length >= 3 && color.slice(0, 3).every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
    )
  ) {
    try {
      const input = new Uint8Array(size);
      new DataView(input.buffer).setUint32(0, palette.length, true);
      palette.forEach((color, i) => input.set(color.slice(0, 3), 4 + i * 3));
      input.set(pixels, 4 + palette.length * 3);
      const result = await invoke<ArrayBuffer>('map_gif_palette', input);
      if (
        !(result instanceof ArrayBuffer) ||
        result.byteLength !== pixels.byteLength / 4 ||
        new Uint8Array(result).some((index) => index >= palette.length)
      )
        throw Error('Invalid native palette response');
      return new Uint8Array(result);
    } catch (error) {
      console.warn('Native GIF palette mapping unavailable; using browser processor.', error);
    }
  }
  return fallback(pixels, palette);
}

/** Quantize a bounded frame off-thread; gifenc is the portable fallback. */
export async function quantizeGifPalette(
  pixels: Uint8ClampedArray,
  fallback: (pixels: Uint8ClampedArray, count: number) => Palette
): Promise<Palette> {
  if (
    isTauri() &&
    pixels.byteLength > 0 &&
    pixels.byteOffset === 0 &&
    pixels.byteLength === pixels.buffer.byteLength &&
    pixels.byteLength % 4 === 0 &&
    pixels.byteLength <= 64 * 1024 * 1024
  ) {
    try {
      const input = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      const output = await invoke<ArrayBuffer>('quantize_gif_palette', input);
      if (
        !(output instanceof ArrayBuffer) ||
        output.byteLength < 3 ||
        output.byteLength > 256 * 3 ||
        output.byteLength % 3
      )
        throw Error('Invalid native GIF palette');
      const bytes = new Uint8Array(output),
        palette: Palette = [];
      for (let i = 0; i < bytes.length; i += 3) palette.push([bytes[i], bytes[i + 1], bytes[i + 2]]);
      return palette;
    } catch (error) {
      console.warn('Native GIF quantization unavailable; using browser processor.', error);
    }
  }
  return fallback(pixels, 256);
}
