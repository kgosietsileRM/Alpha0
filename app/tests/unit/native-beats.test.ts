import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { analyzeBeats } from '@/reel/nativeBeats';
import { onsets, clipSampleTime } from '@/reel/bands';
import { newProject, makeLayer } from '@/model/factory';
import { waveSource } from '@/engine/audio';

function fixture() {
  const sc = newProject().scenes.main;
  sc.fps = 24;
  sc.n = 48;
  const l = makeLayer('audio', 'test', 'audio', sc);
  l.in = 0;
  l.out = 48;
  l.reverse = true;
  const samples = new Float32Array(24000);
  for (const start of [1000, 9000, 17000]) samples.fill(0.8, start, start + 300);
  return { sc, l, sound: waveSource([samples], 12000) };
}
describe('native beat detection', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('retains portable onset detection', async () => {
    const { sc, l, sound } = fixture();
    expect(await analyzeBeats(l, sc, sound, 'Bass', 0.65, 4)).toEqual(onsets(l, sc, sound, 'Bass', 0.65, 4));
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends retimed sample positions and planar source audio to the worker', async () => {
    const { sc, l, sound } = fixture();
    const expected = onsets(l, sc, sound, 'Bass', 0.65, 4);
    const output = new Uint32Array(expected);
    native.enabled = true;
    native.invoke.mockResolvedValue(output.buffer);
    expect(await analyzeBeats(l, sc, sound, 'Bass', 0.65, 4)).toEqual(expected);
    const [name, bytes] = native.invoke.mock.calls[0],
      v = new DataView(bytes.buffer);
    expect(name).toBe('analyze_audio_beats');
    expect([0, 4, 8, 12, 16, 20].map((i) => v.getUint32(i, true))).toEqual([12000, 24000, 1, 48, 1, 0]);
    expect(v.getUint32(40, true)).toBe(500);
    expect(v.getInt32(44, true)).toBe(Math.floor(clipSampleTime(l, 0, sc, sound)! * 12000));
    expect(new Float32Array(bytes.buffer, 44 + 48 * 4)).toEqual(sound.channels[0]);
  });
  it('falls back for invalid native output or a failed command', async () => {
    const { sc, l, sound } = fixture(),
      expected = onsets(l, sc, sound, 'Full', 0.65, 4);
    native.enabled = true;
    native.invoke.mockRejectedValueOnce(Error('failed')).mockResolvedValueOnce(new Uint32Array([200]).buffer);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await analyzeBeats(l, sc, sound, 'Full', 0.65, 4)).toEqual(expected);
    expect(await analyzeBeats(l, sc, sound, 'Full', 0.65, 4)).toEqual(expected);
    expect(warning).toHaveBeenCalledTimes(2);
    warning.mockRestore();
  });
});
