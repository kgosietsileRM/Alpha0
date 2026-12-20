import { invoke } from '@tauri-apps/api/core';

/** Invoke a compute-heavy Rust command on Tauri with a guaranteed TypeScript
 * fallback. Returns `undefined` when the payload is too large, or when the
 * command errors / returns malformed bytes, so callers can fall back to their
 * TypeScript implementation. Callers gate on `isTauri()` synchronously when
 * they need the sync-undefined contract. */
export async function invokeNative(
  command: string,
  input: Uint8Array,
  maxBytes = 64 * 1024 * 1024,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (input.byteLength > maxBytes) return undefined;
  try {
    const output = await invoke<ArrayBuffer>(command, input);
    if (!(output instanceof ArrayBuffer)) throw Error('Invalid native response');
    return new Uint8Array(output) as Uint8Array<ArrayBuffer>;
  } catch (error) {
    console.warn(`Native ${command} unavailable; using TypeScript fallback.`, error);
    return undefined;
  }
}
