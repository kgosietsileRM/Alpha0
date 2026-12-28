import { invokeNative } from './native';
import { isTauri } from '@tauri-apps/api/core';
import type { StoredEntry } from './archiveContainer';

const MAX_NATIVE_BYTES = 64 * 1024 * 1024;
const MAX_ENTRIES = 4096;

/** Serialize entries to the Rust request format: u32 count, then per entry
 * u32 name length, u32 data length, name bytes, data bytes (little-endian). */
function buildRequest(entries: StoredEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  let size = 4;
  for (const entry of entries) size += 8 + entry.name.length + entry.data.length;
  const input = new Uint8Array(size);
  const view = new DataView(input.buffer);
  let at = 0;
  const u32 = (value: number) => {
    view.setUint32(at, value, true);
    at += 4;
  };
  u32(entries.length);
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    u32(name.length);
    u32(entry.data.length);
    input.set(name, at);
    at += name.length;
    input.set(entry.data, at);
    at += entry.data.length;
  }
  return input;
}

/** Parse the Rust read response (same layout as buildRequest) into a map. */
function parseEntries(output: Uint8Array<ArrayBuffer>): Map<string, Uint8Array<ArrayBuffer>> | undefined {
  if (output.byteLength < 4) return undefined;
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  let at = 0;
  const u32 = () => {
    const value = view.getUint32(at, true);
    at += 4;
    return value;
  };
  const count = u32();
  if (count > MAX_ENTRIES) return undefined;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const entries = new Map<string, Uint8Array<ArrayBuffer>>();
  for (let i = 0; i < count; i++) {
    const nameLength = u32();
    const dataLength = u32();
    if (at + nameLength + dataLength > output.byteLength) return undefined;
    const name = decoder.decode(output.subarray(at, at + nameLength));
    at += nameLength;
    entries.set(name, output.slice(at, at + dataLength) as Uint8Array<ArrayBuffer>);
    at += dataLength;
  }
  return at === output.byteLength ? entries : undefined;
}

/** Encode stored entries into a ZIP natively; undefined keeps the TS path. */
export async function nativeEncodeZip(
  entries: StoredEntry[]
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (!isTauri() || entries.length > MAX_ENTRIES) return undefined;
  let size = 4;
  for (const entry of entries) size += 8 + entry.name.length + entry.data.length;
  if (size > MAX_NATIVE_BYTES) return undefined;
  return invokeNative('build_project_container', buildRequest(entries), MAX_NATIVE_BYTES);
}

/** Read a stored-only ZIP natively into an entry map; undefined keeps the TS path. */
export async function nativeDecodeZip(
  bytes: Uint8Array
): Promise<Map<string, Uint8Array<ArrayBuffer>> | undefined> {
  if (!isTauri() || bytes.byteLength > MAX_NATIVE_BYTES) return undefined;
  const output = await invokeNative('read_project_container', bytes, MAX_NATIVE_BYTES);
  return output ? parseEntries(output) : undefined;
}
