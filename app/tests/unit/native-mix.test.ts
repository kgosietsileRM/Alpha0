import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { directMixPlan, mixAudio, waveSource } from '@/engine/audio';
import { encodeDirectMixPlan, mixAudioNative, renderAudioMix } from '@/engine/nativeMix';
import { sources } from '@/engine/compositor';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { editor, patchUI } from '@/state/editor';

const source = 'native-mix-test';

function setup() {
  editor().replace(newProject());
  const sc = makeScene('Native mix', 100, 100, 24, 24),
    l = makeLayer('audio', 'Tone', source, sc);
  l.out = 12;
  sc.layers.push(l);
  sources[source] = waveSource(
    [
      Float32Array.from({ length: 12000 }, (_, i) => Math.sin(i * 0.07) * 0.4),
      new Float32Array(12000).fill(0.25),
    ],
    24000
  );
  editor().selectLayer(l.id);
  patchUI({ auto: false });
  return { sc, l };
}

function outputBuffer(channels: Float32Array[], frames: number) {
  const bytes = new ArrayBuffer(frames * 8),
    left = new Float32Array(bytes, 0, frames),
    right = new Float32Array(bytes, frames * 4, frames);
  left.set(channels[0].subarray(0, frames));
  right.set(channels[1].subarray(0, frames));
  return bytes;
}

beforeEach(() => {
  native.enabled = false;
  native.invoke.mockReset();
});
afterEach(() => {
  delete sources[source];
  editor().replace(newProject());
});

describe('native direct-clip audio mix', () => {
  it('plans each frame block with source timing, pan and fade coefficients', () => {
    const { sc } = setup(),
      plan = directMixPlan(sc, 0, 2, 1, 32000)!;
    expect(plan.frames).toBe(Math.round((2 / 24) * 32000));
    expect(plan.sources).toHaveLength(1);
    expect(plan.sources[0].sr).toBe(24000);
    const saved = sources[source]!;
    expect(plan.sources[0].right).toBe(saved.channels![1]!);
    expect(plan.events).toHaveLength(2);
    expect(plan.events[0].start).toBe(0);
    expect(plan.events[1].layers[0].fromMinusFrame).toBeCloseTo(0.0005, 10);
    expect(plan.events[0].count + plan.events[1].count).toBe(plan.frames);
    const first = plan.events[0].layers[0];
    expect(first.source).toBe(0);
    expect(first.fromMinusFrame).toBe(0);
    expect(first.step).toBe(24 / 32000);
    expect(first.sourceStart).toBe(0);
    expect(first.sourceDelta).toBe(1);
    expect(first.frameSize).toBe(1000);
    expect([first.leftGain, first.rightGain]).toEqual([1, 1]);
    expect([first.leftFade, first.rightFade]).toEqual([0, 0]);
  });

  it('encodes a bounded unchanged-samples plan and uses native stereo output', async () => {
    native.enabled = true;
    const { sc } = setup(),
      expected = mixAudio(sc, 0, 6, 1, 32000),
      plan = directMixPlan(sc, 0, 6, 1, 32000)!,
      input = encodeDirectMixPlan(plan)!,
      view = new DataView(input.buffer);
    expect(view.getUint32(0, true)).toBe(32000);
    expect(view.getUint32(4, true)).toBe(plan.frames);
    expect(view.getUint32(8, true)).toBe(1);
    expect(input.byteLength).toBeLessThan(64 * 1024 * 1024);
    native.invoke.mockResolvedValue(outputBuffer(expected, plan.frames));
    const mixed = await mixAudioNative(sc, 0, 6, 1, 32000);
    expect(mixed).toBeDefined();
    expect(Array.from(mixed![0].subarray(0, 300))).toEqual(Array.from(expected[0].subarray(0, 300)));
    expect(Array.from(mixed![1].subarray(0, 300))).toEqual(Array.from(expected[1].subarray(0, 300)));
    expect(mixed![0]).toHaveLength(plan.frames);
    expect(native.invoke.mock.calls[0][0]).toBe('mix_direct_audio');
  });

  it('keeps the TypeScript mixer on browser, unsupported graph and native failures', async () => {
    const { sc, l } = setup(),
      expected = mixAudio(sc, 0, 3, 1, 32000);
    expect(await renderAudioMix(sc, 0, 3, 1, 32000)).toEqual(expected);
    expect(native.invoke).not.toHaveBeenCalled();
    native.enabled = true;
    const plan = directMixPlan(sc, 0, 1, 1, 32000)!,
      expectedShort = mixAudio(sc, 0, 1, 1, 32000);
    native.invoke.mockResolvedValueOnce(outputBuffer(expectedShort, plan.frames));
    expect(await mixAudioNative(sc, 0, 1, 1, 32000)).toBeDefined();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new ArrayBuffer(2));
    expect(await mixAudioNative(sc, 0, 1, 1, 32000)).toBeUndefined();
    expect(await mixAudioNative(sc, 0, 1, 1, 32000)).toBeUndefined();
    expect(await renderAudioMix(sc, 0, 1, 1, 32000)).toEqual(expectedShort);
    native.invoke.mockClear();
    l.nodeGraph = { nodes: [], links: [] } as never;
    expect(directMixPlan(sc, 0, 1, 1, 32000)).toBeUndefined();
    expect(await renderAudioMix(sc, 0, 1, 1, 32000)).toEqual(expectedShort);
    expect(native.invoke).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('rejects oversized or non-finite plans and taps stay on the existing mixer', async () => {
    const { sc } = setup(),
      plan = directMixPlan(sc, 0, 1, 1, 32000)!;
    expect(encodeDirectMixPlan({ ...plan, frames: 24_000_001 })).toBeUndefined();
    expect(
      encodeDirectMixPlan({
        ...plan,
        events: [
          {
            ...plan.events[0],
            layers: [{ ...plan.events[0].layers[0], leftGain: Number.NaN }],
          },
        ],
      })
    ).toBeUndefined();
    native.enabled = true;
    expect(await mixAudioNative(sc, 0, 1, 1, 32000, { group: 'g', node: 'n' })).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
  });
});
