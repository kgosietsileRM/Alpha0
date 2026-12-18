import { invoke, isTauri } from '@tauri-apps/api/core';
import { histogram, isolate, normals, packScalar, type Lab, type RangeInfo } from './channels';

const MAX_NATIVE_BYTES = 64 * 1024 * 1024;

/** The preview stays synchronous; exports can move this stencil off-thread. */
export async function exportNormals(
  data: Uint8ClampedArray,
  width: number,
  strength: number,
  directX: boolean
) {
  const size = 20 + data.byteLength,
    height = data.length / 4 / width;
  if (
    isTauri() &&
    size <= MAX_NATIVE_BYTES &&
    Number.isInteger(width) &&
    width > 0 &&
    Number.isInteger(height) &&
    height > 0 &&
    Number.isFinite(strength)
  ) {
    try {
      const input = new Uint8Array(size),
        view = new DataView(input.buffer);
      view.setUint32(0, width, true);
      view.setUint32(4, height, true);
      view.setFloat64(8, strength, true);
      view.setUint32(16, directX ? 1 : 0, true);
      input.set(data, 20);
      const result = await invoke<ArrayBuffer>('build_normal_map', input);
      if (!(result instanceof ArrayBuffer) || result.byteLength !== data.byteLength)
        throw Error('Invalid native normal map response');
      data.set(new Uint8Array(result));
      return;
    } catch (error) {
      console.warn('Native normal map unavailable; using browser processor.', error);
    }
  }
  normals(data, width, strength, directX);
}

export type OrmSource = { data?: Uint8ClampedArray; strength: number; bias: number };

/** Combine the three scalar maps in one bounded native request on desktop. */
export async function exportOrm(out: Uint8ClampedArray, maps: [OrmSource, OrmSource, OrmSource]) {
  const size = 64 + maps.reduce((n, map) => n + (map.data?.byteLength ?? 0), 0);
  if (
    isTauri() &&
    out.byteLength > 0 &&
    out.byteLength % 4 === 0 &&
    size <= MAX_NATIVE_BYTES &&
    maps.every(
      (m) =>
        Number.isFinite(m.strength) &&
        Number.isFinite(m.bias) &&
        (!m.data || m.data.byteLength === out.byteLength)
    )
  ) {
    try {
      const input = new Uint8Array(size),
        view = new DataView(input.buffer);
      view.setUint32(0, out.byteLength / 4, true);
      let offset = 64;
      maps.forEach((map, i) => {
        const at = 4 + i * 20;
        view.setUint32(at, map.data ? 1 : 0, true);
        view.setFloat64(at + 4, map.strength, true);
        view.setFloat64(at + 12, map.bias, true);
        if (map.data) {
          input.set(map.data, offset);
          offset += map.data.byteLength;
        }
      });
      const result = await invoke<ArrayBuffer>('pack_orm_map', input);
      if (!(result instanceof ArrayBuffer) || result.byteLength !== out.byteLength)
        throw Error('Invalid native ORM response');
      out.set(new Uint8Array(result));
      return;
    } catch (error) {
      console.warn('Native ORM packing unavailable; using browser processor.', error);
    }
  }
  maps.forEach((map, i) => packScalar(out, i as 0 | 1 | 2, map.data, map.strength, map.bias));
}

/** Compute the material proof's alpha-weighted histogram off the UI thread. */
export async function measureHistogram(data: Uint8ClampedArray): Promise<RangeInfo> {
  if (isTauri() && data.byteLength > 0 && data.byteLength <= MAX_NATIVE_BYTES && data.byteLength % 4 === 0) {
    try {
      const result = await invoke<ArrayBuffer>(
        'calculate_image_histogram',
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      );
      if (!(result instanceof ArrayBuffer) || result.byteLength !== 528)
        throw Error('Invalid native histogram response');
      const view = new DataView(result),
        bins = Array.from({ length: 64 }, (_, i) => view.getFloat64(i * 8, true));
      const low = view.getUint32(512, true),
        high = view.getUint32(516, true),
        average = view.getUint32(520, true),
        coverage = view.getUint32(524, true);
      if (
        bins.some((n) => !Number.isFinite(n) || n < 0) ||
        low > 255 ||
        high > 255 ||
        average > 255 ||
        coverage > 100
      )
        throw Error('Invalid native histogram response');
      return { bins, low, high, average, coverage };
    } catch (error) {
      console.warn('Native histogram unavailable; using browser processor.', error);
    }
  }
  return histogram(data);
}

/** Extract export channels off-thread; proof rendering remains synchronous. */
export async function exportIsolate(data: Uint8ClampedArray, pass: Lab['pass']) {
  const channel = ['Red', 'Green', 'Blue', 'Alpha', 'Luminance'].indexOf(pass);
  if (
    isTauri() &&
    channel >= 0 &&
    data.byteLength > 0 &&
    data.byteLength % 4 === 0 &&
    data.byteLength + 4 <= MAX_NATIVE_BYTES
  ) {
    try {
      const input = new Uint8Array(data.byteLength + 4);
      new DataView(input.buffer).setUint32(0, channel, true);
      input.set(data, 4);
      const output = await invoke<ArrayBuffer>('isolate_image_channel', input);
      if (!(output instanceof ArrayBuffer) || output.byteLength !== data.byteLength)
        throw Error('Invalid native channel response');
      data.set(new Uint8Array(output));
      return;
    } catch (error) {
      console.warn('Native channel extraction unavailable; using browser processor.', error);
    }
  }
  isolate(data, pass);
}
