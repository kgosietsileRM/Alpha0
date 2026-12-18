import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { decodeStudioPCM, importedWaveSource } from '@/engine/nativeAudio';
import { localPCM, localPCMLayout, waveSource } from '@/engine/audio';
import { wavBytes } from '@/engine/wav';

const wav = () => wavBytes([new Float32Array([-1, 0.25]), new Float32Array([0.5, -0.5])], 32000).buffer;
function encodedResult() {
  const bytes = new ArrayBuffer(36),
    v = new DataView(bytes);
  [32000, 2, 2, 1].forEach((n, i) => v.setUint32(i * 4, n, true));
  [-32767 / 32768, 8191 / 32768, 16383 / 32768, -16383 / 32768, 32767 / 32768].forEach((n, i) =>
    v.setFloat32(16 + i * 4, n, true)
  );
  return bytes;
}
describe('native local PCM decoding', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('keeps the browser decoder and rejects non-local WAV input', async () => {
    const bytes = wav();
    expect(await decodeStudioPCM(bytes)).toEqual(localPCM(bytes));
    expect(localPCMLayout(new ArrayBuffer(10))).toBeUndefined();
    expect(await decodeStudioPCM(new ArrayBuffer(10))).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('uses native planar samples and peaks without changing the sound', async () => {
    native.enabled = true;
    const bytes = wav();
    native.invoke.mockResolvedValue(encodedResult());
    expect(await decodeStudioPCM(bytes)).toEqual(localPCM(bytes));
    expect(native.invoke.mock.calls[0][0]).toBe('decode_local_pcm');
    expect(native.invoke.mock.calls[0][1]).toEqual(new Uint8Array(bytes));
  });
  it('falls back on native failure or an invalid response', async () => {
    native.enabled = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(new ArrayBuffer(16));
    expect(await decodeStudioPCM(wav())).toEqual(localPCM(wav()));
    expect(await decodeStudioPCM(wav())).toEqual(localPCM(wav()));
    warn.mockRestore();
  });
});

describe('imported audio waveform preparation', () => {
  const channels = () => [Float32Array.from([0.25, -0.5]), Float32Array.from([0.75, -1])];
  const response = (peak: number) => {
    const data = new ArrayBuffer(8),
      v = new DataView(data);
    v.setUint32(0, 1, true);
    v.setFloat32(4, peak, true);
    return data;
  };
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('uses the synchronous source in the browser', async () => {
    const data = channels();
    expect(await importedWaveSource(data, 32000)).toEqual(waveSource(data, 32000));
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends planar channels and returns native peaks with the original samples', async () => {
    native.enabled = true;
    native.invoke.mockResolvedValue(response(1));
    const data = channels(),
      sound = await importedWaveSource(data, 32000);
    expect(sound).toEqual(waveSource(data, 32000));
    expect(sound.channels).toBe(data);
    const [command, bytes] = native.invoke.mock.calls[0],
      v = new DataView(bytes.buffer);
    expect(command).toBe('calculate_waveform_peaks');
    expect([v.getUint32(0, true), v.getUint32(4, true)]).toEqual([2, 2]);
    expect([8, 12, 16, 20].map((i) => v.getFloat32(i, true))).toEqual([0.25, -0.5, 0.75, -1]);
  });
  it('falls back for errors, invalid native output and mismatched channels', async () => {
    native.enabled = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(Error('failure')).mockResolvedValueOnce(new ArrayBuffer(1));
    expect(await importedWaveSource(channels(), 32000)).toEqual(waveSource(channels(), 32000));
    expect(await importedWaveSource(channels(), 32000)).toEqual(waveSource(channels(), 32000));
    const unequal = [new Float32Array([1, 0.5]), new Float32Array([0.25])];
    expect(await importedWaveSource(unequal, 32000)).toEqual(waveSource(unequal, 32000));
    expect(native.invoke).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
