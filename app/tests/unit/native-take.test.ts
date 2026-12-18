import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { prepareTake } from '@/reel/nativeTake';
import { wavPCM } from '@/reel/synth';
import { waveSource, localPCM } from '@/engine/audio';

const samples = () => new Float32Array([-1, -0.5, 0, 0.5, 1, NaN]);
describe('recorded take preparation', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('uses portable PCM and preserves the quantized audio and waveform', async () => {
    const expected = wavPCM(waveSource([samples()], 32000));
    const result = await prepareTake(samples(), 32000);
    expect(result.bytes).toEqual(expected);
    expect(result.sound).toEqual(localPCM(expected.buffer));
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends planar mono samples to the desktop worker and accepts valid PCM', async () => {
    const expected = wavPCM(waveSource([samples()], 32000));
    native.enabled = true;
    native.invoke.mockResolvedValueOnce(expected.buffer).mockRejectedValueOnce(Error('no decoder'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await prepareTake(samples(), 32000);
    expect(result.bytes).toEqual(expected);
    expect(result.sound).toEqual(localPCM(expected.buffer));
    const [name, input] = native.invoke.mock.calls[0],
      view = new DataView(input.buffer);
    expect(name).toBe('encode_studio_take');
    expect([0, 4, 8].map((i) => view.getUint32(i, true))).toEqual([32000, 6, 1]);
    expect(Array.from(new Float32Array(input.buffer, 12))).toEqual(Array.from(samples()));
    warning.mockRestore();
  });
  it('falls back for a malformed native WAV', async () => {
    native.enabled = true;
    native.invoke.mockResolvedValue(new ArrayBuffer(56));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await prepareTake(samples(), 32000);
    expect(result.bytes).toEqual(wavPCM(waveSource([samples()], 32000)));
    expect(result.sound).toBeDefined();
    warning.mockRestore();
  });
});
