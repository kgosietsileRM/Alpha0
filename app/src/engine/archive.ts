import { invoke, isTauri } from '@tauri-apps/api/core';

const MAX_NATIVE_BYTES = 64 * 1024 * 1024;
const MAX_NATIVE_FILES = 4096;

/** Create stored ZIPs natively on desktop, with the existing browser fallback. */
export async function exportArchive(files: Record<string, Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  if (isTauri()) {
    const encoder = new TextEncoder(),
      entries = Object.entries(files).map(([name, data]) => ({ name: encoder.encode(name), data }));
    const size = entries.reduce((n, entry) => n + 8 + entry.name.length + entry.data.length, 4);
    if (
      entries.length <= MAX_NATIVE_FILES &&
      size <= MAX_NATIVE_BYTES &&
      entries.every(({ name }) => name.length > 0 && name.length <= 65535)
    ) {
      try {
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
        const output = await invoke<ArrayBuffer>('build_export_zip', input);
        if (!(output instanceof ArrayBuffer) || output.byteLength < 22)
          throw Error('Invalid native ZIP response');
        return new Uint8Array(output);
      } catch (error) {
        console.warn('Native ZIP creation unavailable; using browser encoder.', error);
      }
    }
  }
  const { zipSync } = await import('fflate');
  return new Uint8Array(zipSync(files, { level: 0 }));
}
