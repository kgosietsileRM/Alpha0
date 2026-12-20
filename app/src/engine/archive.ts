import { invokeNative } from './native';
import { isTauri } from '@tauri-apps/api/core';

const MAX_NATIVE_FILES = 4096;

/** Create stored ZIPs natively on desktop, with the existing browser fallback. */
export async function exportArchive(files: Record<string, Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  if (!isTauri()) {
    const { zipSync } = await import('fflate');
    return new Uint8Array(zipSync(files, { level: 0 }));
  }
  const encoder = new TextEncoder(),
    entries = Object.entries(files).map(([name, data]) => ({ name: encoder.encode(name), data }));
  const size = entries.reduce((n, entry) => n + 8 + entry.name.length + entry.data.length, 4);
  if (
    entries.length <= MAX_NATIVE_FILES &&
    size <= 64 * 1024 * 1024 &&
    entries.every(({ name }) => name.length > 0 && name.length <= 65535)
  ) {
    const input = new Uint8Array(size),
      v = new DataView(input.buffer);
    v.setUint32(0, entries.length, true);
    let offset = 4;
    for (const { name, data } of entries) {
      v.setUint32(offset, name.length, true);
      v.setUint32(offset + 4, data.length, true);
      offset += 8;
      input.set(name, offset);
      offset += name.length;
      input.set(data, offset);
      offset += data.length;
    }
    const output = await invokeNative('build_export_zip', input);
    if (output && output.byteLength >= 22) return output;
    // invokeNative already warned on failure; fall through to the browser encoder.
  }
  const { zipSync } = await import('fflate');
  return new Uint8Array(zipSync(files, { level: 0 }));
}
