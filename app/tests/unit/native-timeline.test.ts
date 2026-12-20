import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ invoke: vi.fn(), tauri: true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke,
  isTauri: () => native.tauri,
}));
import { nativeSampleTracks, prewarmNativeTimeline } from '@/engine/nativeTimeline';
import { rawValue } from '@/model/interpolate';
import { installRawSamples, clearRawSamples } from '@/model/timelineCache';
import { makeLayer, makeScene } from '@/model/factory';
import type { PropertyTrack } from '@/model/types';

const linear: PropertyTrack = {
  v: 0,
  keys: [
    { f: 10, v: 2, e: 'Linear' },
    { f: 20, v: 12, e: 'Linear' },
  ],
};

function sampleBytes(values: number[]) {
  const bytes = new ArrayBuffer(values.length * 8);
  const view = new DataView(bytes);
  values.forEach((value, i) => view.setFloat64(i * 8, value, true));
  return bytes;
}

describe('native timeline track sampling', () => {
  beforeEach(() => {
    native.invoke.mockReset();
    native.tauri = true;
    clearRawSamples();
  });

  it('serializes frames, modes, keys and easing curves', async () => {
    native.invoke.mockResolvedValue(sampleBytes([5, 99]));
    const track: PropertyTrack = {
      v: 1,
      before: 'Continue',
      after: 'Ping-pong',
      keys: [
        { f: 10, v: 2, e: 'Custom', b: [0.3, 0.05, 0.7, 0.95] },
        { f: 20, v: 12, e: 'Linear' },
      ],
    };
    const result = await nativeSampleTracks([track], [13, 23]);
    expect(result).toBeDefined();
    expect([...result![0][1].entries()]).toEqual([
      [13, 5],
      [23, 99],
    ]);
    const [command, input] = native.invoke.mock.calls[0];
    expect(command).toBe('sample_timeline_tracks');
    const view = new DataView(input.buffer);
    expect(view.getUint32(0, true)).toBe(2);
    expect(view.getFloat64(4, true)).toBe(13);
    expect(view.getFloat64(12, true)).toBe(23);
    expect(view.getUint32(20, true)).toBe(1);
    expect(view.getFloat64(24, true)).toBe(1);
    expect(view.getUint8(32)).toBe(0);
    expect(view.getUint8(33)).toBe(3);
    expect(view.getUint8(34)).toBe(2);
    expect(view.getUint32(35, true)).toBe(2);
    expect(view.getUint8(39)).toBe(0);
    expect(view.getFloat64(40, true)).toBe(10);
    expect(view.getFloat64(48, true)).toBe(2);
    expect(view.getFloat64(56, true)).toBe(0.3);
    expect(view.getFloat64(80, true)).toBe(0.95);
    expect(view.getUint8(88)).toBe(5);
  });

  it('returns undefined for unavailable or malformed native results', async () => {
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeSampleTracks([linear], [13])).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    native.invoke.mockResolvedValueOnce(sampleBytes([1, 2, 3]));
    expect(await nativeSampleTracks([linear], [13])).toBeUndefined();
    warn.mockRestore();
  });

  it('skips trivial tracks and installs prefetched values for rawValue', async () => {
    expect(await nativeSampleTracks([{ v: 4, keys: [] }], [13])).toEqual([]);
    const sc = makeScene();
    const layer = makeLayer('shape', 'Box', '', sc);
    layer.props.rot = linear;
    sc.layers.push(layer);
    native.invoke.mockResolvedValueOnce(sampleBytes([42, 77]));
    expect(await prewarmNativeTimeline(sc, [13, 23])).toBeGreaterThan(0);
    expect(rawValue(linear, 13)).toBe(42);
    clearRawSamples();
    expect(rawValue(linear, 13)).toBe(5);
  });

  it('does not install a fallback cache when native fails', async () => {
    const sc = makeScene();
    const layer = makeLayer('shape', 'Box', '', sc);
    layer.props.rot = linear;
    sc.layers.push(layer);
    installRawSamples([[linear, new Map([[13, 999]])]]);
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await prewarmNativeTimeline(sc, [13, 23])).toBe(0);
    expect(rawValue(linear, 13)).toBe(5);
    warn.mockRestore();
  });

  it('leaves the browser path untouched', async () => {
    const sc = makeScene();
    const layer = makeLayer('shape', 'Box', '', sc);
    layer.props.rot = linear;
    sc.layers.push(layer);
    native.tauri = false;
    expect(await prewarmNativeTimeline(sc, [13, 23])).toBe(0);
    expect(native.invoke).not.toHaveBeenCalled();
  });
});
