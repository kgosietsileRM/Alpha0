import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { exportWav, wavBytes } from '@/engine/wav';

const audio = () => [new Float32Array([-1.5, 1.5]), new Float32Array([0.5, NaN])];
describe('WAV export', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('preserves the browser PCM header and truncation behavior', async () => {
    const bytes = await exportWav(audio(), 32000);
    expect(Array.from(bytes.slice(0, 4))).toEqual([82, 73, 70, 70]);
    expect(Array.from(bytes.slice(44))).toEqual([1, 128, 255, 63, 255, 127, 0, 0]);
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends planar PCM to the native encoder and uses its result', async () => {
    native.enabled = true;
    const expected = wavBytes(audio(), 32000);
    native.invoke.mockResolvedValue(expected.buffer);
    expect(await exportWav(audio(), 32000)).toEqual(expected);
    const [command, payload] = native.invoke.mock.calls[0];
    expect(command).toBe('encode_pcm_wav_planar');
    const data = new DataView(payload.buffer);
    expect([data.getUint32(0, true), data.getUint32(4, true)]).toEqual([32000, 2]);
    expect([data.getFloat32(8, true), data.getFloat32(12, true), data.getFloat32(16, true)]).toEqual([
      -1.5, 1.5, 0.5,
    ]);
    expect(Number.isNaN(data.getFloat32(20, true))).toBe(true);
  });
  it('falls back if native encoding fails or returns an invalid response', async () => {
    native.enabled = true;
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(new ArrayBuffer(1));
    expect(await exportWav(audio(), 32000)).toEqual(wavBytes(audio(), 32000));
    expect(await exportWav(audio(), 32000)).toEqual(wavBytes(audio(), 32000));
    warning.mockRestore();
  });
});
