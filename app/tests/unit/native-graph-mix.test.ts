import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { mixAudio } from '@/engine/audio';
import { encodeGraphMixPlan, graphMixPlan } from '@/engine/nativeGraphMix';
import { mixAudioNative, renderAudioMix } from '@/engine/nativeMix';
import { makeLayer, makeScene } from '@/model/factory';
import { createNode } from '@/nodes/graph';
import { recipe } from '@/nodes/recipes';
import type { GraphNode, NodeGraph } from '@/nodes/types';
import type { Layer } from '@/model/types';

function sampled(channels: Float32Array[], frames: number) {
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
  vi.restoreAllMocks();
});

function setup() {
  const sc = makeScene('Graph mix', 100, 100, 24, 96),
    graph: NodeGraph = { version: 1, nodes: [], links: [] },
    group: Layer = { ...makeLayer('group', 'Synth', '', sc), nodeGraph: graph, out: 96 };
  sc.layers.push(group);
  const add = (kind: string, values: Record<string, string | number | boolean> = {}) => {
    const n = createNode(kind as never);
    Object.assign(n.values, values);
    graph.nodes.push(n);
    return n;
  };
  const link = (from: GraphNode, output: string, to: GraphNode, input: string) => {
    graph.links.push({ from: from.id, to: to.id, output, input });
  };
  return { sc, group, graph, add, link };
}

describe('native graph audio mix', () => {
  it('plans the procedural sound-design recipe with scalar modulation', () => {
    const { sc, group } = setup();
    group.nodeGraph = recipe('soundDesign', [], '', sc);
    const plan = graphMixPlan(sc, 0, 24, 1, 8000);
    expect(plan).toBeDefined();
    expect(plan!.frames).toBe(8000);
    expect(plan!.tracks).toHaveLength(1);
    const nodes = plan!.tracks[0].nodes;
    expect(nodes.map((n) => n.kind)).toEqual([
      'wave',
      'wave',
      'tone',
      'tone',
      'mixer',
      'fadeAudio',
      'audioOut',
    ]);
    const lead = nodes.find((n) => n.kind === 'tone')!;
    expect(lead.nums.frequency).toEqual({ src: 0 });
    expect(lead.nums.gain).toEqual({ src: 1 });
    const input = encodeGraphMixPlan(plan!)!;
    expect(input.byteLength).toBeLessThan(8 * 1024 * 1024);
    const encoded = JSON.parse(new TextDecoder().decode(input));
    expect(encoded.tracks[0].nodes[4].mode).toBe('Sum');
    expect(mixAudio(sc, 0, 12, 1, 8000)[0].some((v) => Math.abs(v) > 1e-4)).toBe(true);
  });

  it('encodes literal parameters, bus references and static group settings', () => {
    const { sc, group, add, link } = setup();
    const tone = add('tone', { frequency: 12000, gain: -6, pan: 12, wave: 'Square' }),
      out = add('audioOut', { gain: -2, pan: -8, route: 'Add to scene' });
    link(tone, 'audio', out, 'audio');
    group.props.pan = { v: 50, keys: [] };
    group.props.level = { v: -3, keys: [] };
    group.fadeIn = 2;
    group.out = 24;
    const plan = graphMixPlan(sc, 6, 12, 1, 48000)!;
    expect(plan.from).toBe(6);
    expect(plan.frames).toBe(24000);
    const track = plan.tracks[0];
    expect([track.level, track.pan, track.start, track.end, track.fadeIn, track.fadeOut]).toEqual([
      -3, 50, 0, 24, 2, 0,
    ]);
    expect(track.nodes[0]).toEqual({
      id: tone.id,
      kind: 'tone',
      muted: false,
      nums: { frequency: 12000, gain: -6, pan: 12 },
      wave: 'Square',
    });
    expect(track.nodes[1]).toMatchObject({
      kind: 'audioOut',
      audio: 0,
      nums: { gain: -2, pan: -8 },
      route: 'Add to scene',
    });
  });

  it('keeps scalar modulation on wave nodes and rejects unsupported graphs', () => {
    const { sc, group, add, link } = setup();
    const wave = add('wave', { frequency: 2, amplitude: 0, base: 100 }),
      tone = add('tone', { wave: 'Triangle' }),
      fader = add('fader'),
      out = add('audioOut');
    link(wave, 'value', tone, 'frequency');
    link(tone, 'audio', fader, 'audio');
    link(fader, 'audio', out, 'audio');
    const plan = graphMixPlan(sc, 0, 24, 1, 8000)!;
    expect(plan.tracks[0].nodes.find((n) => n.kind === 'tone')!.nums.frequency).toEqual({ src: 0 });
    expect(plan.tracks[0].nodes.find((n) => n.kind === 'fader')!.nums).toEqual({ level: 75 });

    group.nodeGraph!.links.push({ from: tone.id, output: 'gain', to: fader.id, input: 'level' });
    expect(graphMixPlan(sc, 0, 24, 1, 8000)).toBeUndefined();
    group.nodeGraph!.links.pop();

    group.props.level = { v: 0, keys: [{ f: 0, v: 0, curve: 'Linear' } as never] };
    expect(graphMixPlan(sc, 0, 24, 1, 8000)).toBeUndefined();
    group.props.level.keys.length = 0;

    const clip = add('clipInput');
    expect(graphMixPlan(sc, 0, 24, 1, 8000)).toBeUndefined();
    group.nodeGraph!.nodes.pop();
    expect(clip).toBeDefined();

    const audio = makeLayer('audio', 'Track', '', sc);
    sc.layers.push(audio);
    expect(graphMixPlan(sc, 0, 24, 1, 8000)).toBeUndefined();
    sc.layers.pop();

    group.hidden = true;
    expect(graphMixPlan(sc, 0, 24, 1, 8000)).toBeUndefined();
    group.hidden = false;

    expect(graphMixPlan(sc, 0, 24, 1.5, 8000)).toBeUndefined();
    expect(graphMixPlan(sc, 0, 24, 1, 100)).toBeUndefined();
    sc.mix = [{} as never];
    expect(graphMixPlan(sc, 0, 24, 1, 8000)).toBeUndefined();
  });

  it('plans value, math, clamp, mix, map and noise wires from wave-like scalar sources', () => {
    const { sc, add, link } = setup();
    const value = add('value', { number: 2 }),
      math = add('math', { op: 'Multiply', b: 3 }),
      clamp = add('clamp', { min: 0, max: 4 }),
      mix = add('mix', { b: 8, factor: 0.25 }),
      map = add('map', { a: 0, b: 4, c: 10, d: 30, mode: 'Smoothstep' }),
      noise = add('noise', { frequency: 1, amplitude: 6, seed: 7 }),
      tone = add('tone', { wave: 'Triangle' }),
      out = add('audioOut');
    link(value, 'value', math, 'a');
    link(math, 'value', clamp, 'value');
    link(clamp, 'value', mix, 'a');
    link(mix, 'value', map, 'value');
    link(map, 'value', tone, 'gain');
    link(noise, 'value', tone, 'frequency');
    link(tone, 'audio', out, 'audio');
    const plan = graphMixPlan(sc, 0, 24, 1, 8000)!;
    const nodes = plan.tracks[0].nodes;
    expect(nodes.map((n) => n.kind)).toEqual([
      'value',
      'math',
      'clamp',
      'mix',
      'map',
      'noise',
      'tone',
      'audioOut',
    ]);
    expect(nodes[1].nums).toEqual({ a: { src: 0 }, b: 3 });
    expect(nodes[2].nums.value).toEqual({ src: 1 });
    expect(nodes[3].nums.a).toEqual({ src: 2 });
    expect(nodes[4]).toMatchObject({ mode: 'Smoothstep', nums: { value: { src: 3 } } });
    expect(nodes[5].nums).toMatchObject({ frequency: 1, amplitude: 6, seed: 7 });
    expect(nodes[6].nums).toEqual({ frequency: { src: 5 }, gain: { src: 4 }, pan: 0 });
    expect(nodes[7].audio).toBe(6);
    expect(mixAudio(sc, 0, 24, 1, 8000)[0].some((v) => Math.abs(v) > 1e-4)).toBe(true);
  });

  it('uses the native graph command and falls back to TypeScript on failures', async () => {
    const { sc, group } = setup();
    group.nodeGraph = recipe('soundDesign', [], '', sc);
    const expected = mixAudio(sc, 0, 24, 1, 32000);
    const plan = graphMixPlan(sc, 0, 24, 1, 32000)!,
      planned = encodeGraphMixPlan(plan)!;
    expect(plan.frames).toBe(32000);
    expect(expected[0].some((v) => Math.abs(v) > 1e-4)).toBe(true);
    expect(await renderAudioMix(sc, 0, 24, 1, 32000)).toEqual(expected);
    expect(native.invoke).not.toHaveBeenCalled();

    native.enabled = true;
    native.invoke.mockResolvedValueOnce(sampled(expected, plan.frames));
    const mixed = await mixAudioNative(sc, 0, 24, 1, 32000);
    expect(Array.from(mixed![0])).toEqual(Array.from(expected[0]));
    expect(Array.from(mixed![1])).toEqual(Array.from(expected[1]));
    expect(native.invoke.mock.calls[0][0]).toBe('mix_graph_audio');
    expect(Array.from(native.invoke.mock.calls[0][1] as Uint8Array)).toEqual(Array.from(planned));

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(new Error('offline'));
    expect(await mixAudioNative(sc, 0, 24, 1, 32000)).toBeUndefined();
    native.invoke.mockResolvedValueOnce(new ArrayBuffer(8));
    expect(await mixAudioNative(sc, 0, 24, 1, 32000)).toBeUndefined();
    expect(await renderAudioMix(sc, 0, 24, 1, 32000)).toEqual(expected);
    warn.mockRestore();
  });
});
