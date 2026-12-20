import { invokeNative } from './native';
import type { Settings } from '@/reel/types';

const HEADER = 28;
const SETTINGS = 26;
const MAX_BYTES = 64 * 1024 * 1024;

const KIND: Record<string, number> = {
  avGrade: 0,
  avKey: 1,
  avTone: 2,
  avGrain: 3,
  avSplit: 4,
  avCrop: 5,
  avPoster: 6,
  avTint: 7,
};

/** Slot order must match src-tauri/src/grade.rs exactly. */
function settingsToF64(values: Settings): Float64Array {
  const s = new Float64Array(SETTINGS);
  const g = (key: string) => {
    const value = values[key];
    return Number.isFinite(value) ? value : 0;
  };
  s[0] = g('exposure');
  s[1] = g('contrast');
  s[2] = g('sat');
  s[3] = g('warm');
  s[4] = g('tint');
  s[5] = g('floor');
  s[6] = g('hue');
  s[7] = g('tolerance');
  s[8] = g('soft');
  s[9] = g('spill');
  s[10] = g('gamma');
  s[11] = g('shadows');
  s[12] = g('highlights');
  s[13] = g('steps');
  s[14] = g('size');
  s[15] = g('offset');
  s[16] = g('seed');
  s[17] = g('amount');
  s[18] = g('left');
  s[19] = g('right');
  s[20] = g('top');
  s[21] = g('bottom');
  s[22] = g('inkHue');
  s[23] = g('mix');
  s[24] = g('inkSat');
  s[25] = g('inkLight');
  return s;
}

/** Native grade pixels with a guaranteed TypeScript fallback. Returns `undefined`
 * when not on Tauri, the payload is too large, or the command fails, so callers
 * can use the TypeScript implementation. */
export async function nativeGradePixels(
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
  const output = await invokeNative('process_grade_pixels', input);
  if (!output || output.byteLength !== w * h * 4) return undefined;
  return new Uint8ClampedArray(output.buffer, output.byteOffset, output.byteLength);
}
