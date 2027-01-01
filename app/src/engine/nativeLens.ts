import { invokeNative } from './native';
import type { Settings } from '@/reel/types';

const HEADER = 28;
const SETTINGS = 52;
const MAX_BYTES = 64 * 1024 * 1024;

const KIND: Record<string, number> = {
  avDirectionalBlur: 0,
  avZoomBlur: 1,
  avSharpen: 2,
  avRays: 3,
  avFlare: 4,
  avOutline: 5,
  avInnerShadow: 6,
  avBevel: 7,
  avHalftone: 8,
  avInk: 9,
  avTwirl: 10,
  avBulge: 11,
  avKaleidoscope: 12,
  avScanlines: 13,
  avGlitch: 14,
  avGaussianBlur: 15,
  avFrostGlass: 16,
};

// Slot order must match src-tauri/src/lens.rs exactly.
function settingsToF64(values: Settings): Float64Array {
  const s = new Float64Array(SETTINGS);
  const g = (key: string) => {
    const value = values[key];
    return Number.isFinite(value) ? value : 0;
  };
  s[0] = g('length');
  s[1] = g('angle');
  s[2] = g('amount');
  s[3] = g('centerX');
  s[4] = g('centerY');
  s[5] = g('detail');
  s[6] = g('cutoff');
  s[7] = g('intensity');
  s[8] = g('reach');
  s[9] = g('bright');
  s[10] = g('lightX');
  s[11] = g('lightY');
  s[12] = g('bloom');
  s[13] = g('tintHue');
  s[14] = g('ghosts');
  s[15] = g('width');
  s[16] = g('inkHue');
  s[17] = g('inkSat');
  s[18] = g('inkLight');
  s[19] = g('opacity');
  s[20] = g('distance');
  s[21] = g('feather');
  s[22] = g('depth');
  s[23] = g('gloss');
  s[24] = g('cell');
  s[25] = g('contrast');
  s[26] = g('chroma');
  s[27] = g('weight');
  s[28] = g('sensitivity');
  s[29] = g('twist');
  s[30] = g('size');
  s[31] = g('sectors');
  s[32] = g('rotate');
  s[33] = g('zoom');
  s[34] = g('pitch');
  s[35] = g('duty');
  s[36] = g('roll');
  s[37] = g('bands');
  s[38] = g('chance');
  s[39] = g('split');
  s[40] = g('seed');
  s[41] = g('hold');
  s[42] = g('strength');
  s[43] = g('mix');
  s[44] = g('radius');
  s[45] = g('falloff') + g('stretch'); // falloff (streak kinds) or stretch (gaussian)
  s[46] = g('milk');
  s[47] = g('saturation');
  s[48] = g('edge');
  s[49] = g('glassHue');
  s[50] = g('glassSat');
  s[51] = g('glassLight');
  return s;
}

/** Native lens pixels with a guaranteed TypeScript fallback. Returns `undefined`
 * when not on Tauri, the payload is too large, or the command fails, so callers
 * can use the TypeScript implementation. */
export async function nativeLensPixels(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  kind: string,
  values: Settings,
  frame: number,
  scale: number,
): Promise<Uint8ClampedArray | undefined> {
  const k = KIND[kind];
  if (k === undefined || !Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return undefined;
  const settings = settingsToF64(values);
  const size = HEADER + SETTINGS * 8 + w * h * 4;
  if (!Number.isFinite(frame) || !Number.isFinite(scale) || size > MAX_BYTES) return undefined;
  const input = new Uint8Array(size);
  const view = new DataView(input.buffer);
  view.setUint32(0, w, true);
  view.setUint32(4, h, true);
  view.setFloat64(8, frame, true);
  view.setFloat64(16, scale, true);
  view.setUint32(24, k, true);
  new Uint8Array(input.buffer, HEADER, SETTINGS * 8).set(new Uint8Array(settings.buffer));
  input.set(data, HEADER + SETTINGS * 8);
  const output = await invokeNative('process_lens_pixels', input);
  if (!output || output.byteLength !== w * h * 4) return undefined;
  return new Uint8ClampedArray(output.buffer, output.byteOffset, output.byteLength);
}
