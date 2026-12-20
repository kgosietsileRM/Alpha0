import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
const tauri = vi.hoisted(() => ({ value: true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
  isTauri: () => tauri.value,
}));

import { nativeEncodeZip, nativeDecodeZip } from '@/engine/nativeContainer';
import { decodeProjectContainer, encodeProjectContainer } from '@/engine/archiveContainer';
import { newProject } from '@/model/factory';

/** Build the u32-count + (name_len, data_len, name, data) LE response stream. */
function makeResponse(entries: [string, Uint8Array][]): ArrayBuffer {
  let size = 4;
  for (const [name, data] of entries) size += 8 + name.length + data.length;
  const buf = new Uint8Array(size);
  const view = new DataView(buf.buffer);
  let at = 0;
  const u32 = (value: number) => {
    view.setUint32(at, value, true);
    at += 4;
  };
  u32(entries.length);
  for (const [name, data] of entries) {
    const nameBytes = new TextEncoder().encode(name);
    u32(nameBytes.length);
    u32(data.length);
    buf.set(nameBytes, at);
    at += nameBytes.length;
    buf.set(data, at);
    at += data.length;
  }
  return buf.buffer;
}

describe('native container', () => {
  beforeEach(() => {
    invoke.mockReset();
    tauri.value = true;
  });

  it('encodes entries with the native command and returns its output', async () => {
    const entries = [
      { name: 'manifest.json', data: new TextEncoder().encode('{}') },
      { name: 'media/0', data: new Uint8Array([1, 2, 3]) },
    ];
    const nativeZip = new Uint8Array([80, 75, 3, 4, 0, 0, 0, 0]);
    invoke.mockResolvedValue(nativeZip.buffer);
    const out = await nativeEncodeZip(entries);
    expect(out).toEqual(nativeZip);
    expect(out!.buffer).toBe(nativeZip.buffer); // same native bytes, re-wrapped
    expect(invoke).toHaveBeenCalledWith('build_project_container', expect.any(Uint8Array));
    const req = invoke.mock.calls[0][1] as Uint8Array;
    const view = new DataView(req.buffer, req.byteOffset, req.byteLength);
    expect(view.getUint32(0, true)).toBe(2); // entry count
    expect(view.getUint32(4, true)).toBe('manifest.json'.length); // first name length
    expect(view.getUint32(8, true)).toBe(2); // first data length
  });

  it('decodes a container from the native response into an entry map', async () => {
    const entries: [string, Uint8Array][] = [
      ['manifest.json', new TextEncoder().encode('{"a":1}')],
      ['media/0', new Uint8Array([9, 9, 9])],
    ];
    invoke.mockResolvedValue(makeResponse(entries));
    const result = await nativeDecodeZip(new Uint8Array([80, 75, 3, 4]));
    expect(result).toBeDefined();
    expect(result!.get('media/0')).toEqual(new Uint8Array([9, 9, 9]));
    expect(result!.get('manifest.json')).toEqual(new TextEncoder().encode('{"a":1}'));
    expect(invoke).toHaveBeenCalledWith('read_project_container', expect.any(Uint8Array));
  });

  it('returns undefined outside Tauri without invoking', async () => {
    tauri.value = false;
    expect(await nativeEncodeZip([{ name: 'a', data: new Uint8Array([1]) }])).toBeUndefined();
    expect(await nativeDecodeZip(new Uint8Array([1]))).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('falls back to the TypeScript container when the native command fails', async () => {
    invoke.mockRejectedValue(new Error('offline'));
    const doc = {
      project: newProject(),
      scene: 'main',
      frame: 0,
      time: 0,
      files: { a: 'data:image/png;base64,AAAA' },
    };
    const bytes = await encodeProjectContainer(doc);
    expect(bytes.length).toBeGreaterThan(0);
    const decoded = await decodeProjectContainer(bytes);
    expect(decoded.files.a).toBe(doc.files.a);
  });
});
