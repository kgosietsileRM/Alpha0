import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { exportArchive } from '@/engine/archive';

const files = () => ({
  'frames/帧 1.png': new Uint8Array([1, 2, 3]),
  'empty.txt': new Uint8Array(),
  'x.txt': strToU8('hello'),
});
describe('export archives', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('keeps the browser archive path', async () => {
    const out = unzipSync(await exportArchive(files()));
    expect(out['frames/帧 1.png']).toEqual(new Uint8Array([1, 2, 3]));
    expect(out['empty.txt']).toEqual(new Uint8Array());
    expect(strFromU8(out['x.txt'])).toBe('hello');
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('passes UTF-8 names and bytes to the native encoder', async () => {
    native.enabled = true;
    const output = zipSync(files(), { level: 0 });
    native.invoke.mockResolvedValue(
      output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength)
    );
    expect(unzipSync(await exportArchive(files()))).toEqual(unzipSync(output));
    const [command, input] = native.invoke.mock.calls[0],
      view = new DataView(input.buffer);
    expect(command).toBe('build_export_zip');
    expect(view.getUint32(0, true)).toBe(3);
    const len = view.getUint32(4, true);
    expect(new TextDecoder().decode(input.subarray(12, 12 + len))).toBe('frames/帧 1.png');
    expect(input.subarray(12 + len, 15 + len)).toEqual(new Uint8Array([1, 2, 3]));
  });
  it('falls back when the native command fails or returns invalid data', async () => {
    native.enabled = true;
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(new ArrayBuffer(1));
    expect(unzipSync(await exportArchive(files()))).toEqual(files());
    expect(unzipSync(await exportArchive(files()))).toEqual(files());
    warning.mockRestore();
  });
});
