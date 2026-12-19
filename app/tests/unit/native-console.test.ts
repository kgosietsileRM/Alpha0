import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { mixAudio, waveSource } from '@/engine/audio';
import { consoleMixPlan, encodeConsoleMixPlan } from '@/engine/nativeConsole';
import { mixAudioNative, renderAudioMix } from '@/engine/nativeMix';
import { sources } from '@/engine/compositor';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { consoleRows, touch } from '@/reel/mix';
import { newUnit } from '@/reel/specs';
import { editor, patchUI } from '@/state/editor';

const source = 'native-console-test';

function setup() {
  editor().replace(newProject());
  const sc = makeScene('Native console', 100, 100, 24, 24),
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
  const lane = touch(sc, l.id);
  lane.rack = [newUnit('avEQ')];
  lane.sends = { echo: 50 };
  const master = touch(sc, 'master');
  master.rack = [newUnit('avCompressor')];
  master.level = -3;
  editor().selectLayer(l.id);
  patchUI({ auto: false });
  return { sc, l, lane, master };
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

describe('native console audio mix', () => {
  it('plans console strips, racks, sends, returns, ducking and automation', () => {
    const { sc, lane, master } = setup();
    master.sends = {};
    const rows = consoleRows(sc),
      plan = consoleMixPlan(sc, 0, 6, 1, 32000)!;
    expect(plan).toBeDefined();
    expect(plan.frames).toBe(8000);
    expect(plan.sources).toHaveLength(1);
    const masterIndex = rows.findIndex((s) => s.id === 'master'),
      trackIndex = rows.findIndex((s) => s.id === lane.id),
      echoIndex = rows.findIndex((s) => s.id === 'echo');
    expect(plan.master).toBe(masterIndex);
    expect(trackIndex).toBeGreaterThanOrEqual(0);
    expect(plan.strips[trackIndex].rack).toHaveLength(1);
    expect(plan.strips[trackIndex].sends).toEqual([{ target: echoIndex, amount: 50 }]);
    expect(plan.strips[echoIndex].kind).toBe(3);
    expect(plan.strips[echoIndex].rack).toHaveLength(1);
    expect(plan.strips[masterIndex].kind).toBe(4);
    expect(plan.strips[masterIndex].level).toBe(-3);
    expect(plan.strips[masterIndex].rack).toHaveLength(1);
    expect(plan.events[0].layers[0].strip).toBe(trackIndex);
    expect(plan.events[0].layers[0].passes).toHaveLength(0);
    expect(plan.events[0].layers[0].fromMinusFrame).toBe(0);
    expect(plan.events[1].layers[0].fromMinusFrame).toBeCloseTo(0.0005, 10);
    expect(plan.events.every((e) => e.layers.length === 1)).toBe(true);
    expect(lane.sends?.echo).toBe(50);
    expect(master.duck).toBeUndefined();
    const input = encodeConsoleMixPlan(plan)!;
    expect(input).toBeDefined();
    expect(new DataView(input.buffer).getUint32(0, true)).toBe(32000);
    expect(new DataView(input.buffer).getUint32(4, true)).toBe(8000);
    expect(input.byteLength).toBeLessThan(64 * 1024 * 1024);
  });

  it('includes custom returns and send destinations in the native plan', () => {
    const { sc, lane } = setup();
    const effect = newUnit('avLow');
    sc.mix!.push({ id: 'custom-return', kind: 'return', name: 'Custom', level: -2, pan: 0, rack: [effect] });
    lane.sends = { 'custom-return': 0.4 };
    const rows = consoleRows(sc),
      plan = consoleMixPlan(sc, 0, 6, 1, 32000)!;
    const track = rows.findIndex((row) => row.id === lane.id);
    const custom = rows.findIndex((row) => row.id === 'custom-return');
    expect(custom).toBeGreaterThanOrEqual(0);
    expect(plan.strips[custom].kind).toBe(3);
    expect(plan.strips[custom].rack).toHaveLength(1);
    expect(plan.strips[track].sends).toEqual([{ target: custom, amount: 0.4 }]);
    expect(encodeConsoleMixPlan(plan)).toBeDefined();
  });

  it('uses native console output when direct planning is unavailable', async () => {
    native.enabled = true;
    const { sc } = setup(),
      expected = mixAudio(sc, 0, 6, 1, 32000),
      plan = consoleMixPlan(sc, 0, 6, 1, 32000)!;
    native.invoke.mockResolvedValue(outputBuffer(expected, plan.frames));
    const mixed = await mixAudioNative(sc, 0, 6, 1, 32000);
    expect(native.invoke.mock.calls[0][0]).toBe('mix_console_audio');
    expect(native.invoke.mock.calls[0][1]).toBeInstanceOf(Uint8Array);
    expect(mixed![0]).toHaveLength(plan.frames);
    expect(Array.from(mixed![0].subarray(0, 300))).toEqual(Array.from(expected[0].subarray(0, 300)));
    expect(Array.from(mixed![1].subarray(0, 300))).toEqual(Array.from(expected[1].subarray(0, 300)));
  });

  it('keeps the TypeScript console on native failure, bad output or taps', async () => {
    native.enabled = true;
    const { sc } = setup(),
      expected = mixAudio(sc, 0, 2, 1, 32000);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    expect(await mixAudioNative(sc, 0, 2, 1, 32000)).toBeUndefined();
    expect(await renderAudioMix(sc, 0, 2, 1, 32000)).toEqual(expected);
    native.invoke.mockResolvedValueOnce(new ArrayBuffer(2));
    expect(await mixAudioNative(sc, 0, 2, 1, 32000)).toBeUndefined();
    expect(await renderAudioMix(sc, 0, 2, 1, 32000)).toEqual(expected);
    native.invoke.mockClear();
    expect(await mixAudioNative(sc, 0, 2, 1, 32000, { group: 'g', node: 'n' })).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('leaves graph, child, cut, history lead-in and unsafe plans to the TS mixer', () => {
    const { sc, l } = setup();
    expect(consoleMixPlan(sc, 1, 2, 1, 32000)).toBeUndefined();
    expect(consoleMixPlan(sc, 1, 2, 2, 32000)).toBeDefined();
    const plan = consoleMixPlan(sc, 0, 1, 1, 32000)!;
    expect(encodeConsoleMixPlan({ ...plan, frames: 24_000_001 })).toBeUndefined();
    expect(
      encodeConsoleMixPlan({
        ...plan,
        strips: [{ ...plan.strips[0], route: plan.strips.length }, ...plan.strips.slice(1)],
      })
    ).toBeUndefined();
    l.nodeGraph = { nodes: [], links: [] } as never;
    expect(consoleMixPlan(sc, 0, 1, 1, 32000)).toBeUndefined();
    l.nodeGraph = undefined;
    l.child = 'child';
    expect(consoleMixPlan(sc, 0, 1, 1, 32000)).toBeUndefined();
    l.child = undefined;
    l.reel = { cut: true } as never;
    expect(consoleMixPlan(sc, 0, 1, 1, 32000)).toBeUndefined();
  });
});
