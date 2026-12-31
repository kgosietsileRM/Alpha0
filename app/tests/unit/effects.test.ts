import { describe, it, expect } from 'vitest';
import { colors, pictureTools, soundTools, tools, type LensKind, type SoundKind } from '@/fx/catalog';
import { FX } from '@/model/constants';
import { copy, seedRand } from '@/model/math';
import { makeLayer, newProject } from '@/model/factory';
import { captureFX, restoreFX, fxKey as detail, fxControls, fxParams } from '@/model/finishing';
import { val } from '@/model/interpolate';
import { prop, insertKey } from '@/model/tracks';
import { mediaNodes } from '@/reel/nodes';
import { defaultsFor, kinds, processors, pass, fxKey, newUnit, type Kind } from '@/reel/specs';
import { insert, stripPass } from '@/reel/insert';
import { ProcessorState, touch } from '@/reel/mix';
import { processPixels } from '@/reel/grade';
import { buildPath, routeOutput, branches } from '@/reel/routes';
import { insertClip } from '@/reel/ops';
import { validateDoc } from '@/engine/io';
import { sources } from '@/engine/compositor';
import { mixAudio, waveSource } from '@/engine/audio';
import { scene } from '@/state/access';
import { editor, workingProject } from '@/state/editor';
import { createNode, validateGraph } from '@/nodes/graph';
import { clearNodeCache, groupResult } from '@/nodes/runtime';
import type { Settings } from '@/reel/types';

const pictures = Object.keys(pictureTools) as LensKind[],
  sounds = Object.keys(soundTools) as SoundKind[];
const testPass = (k: Kind, v: Settings = {}) => pass('test', k, (key) => v[key]);
const W = 104,
  H = 63;
function picture() {
  const p = new Uint8ClampedArray(W * H * 4);
  for (let y = 9; y < H - 10; y++)
    for (let x = 13; x < W - 18; x++) {
      if ((x - 25) ** 2 + (y - 26) ** 2 < 37) continue;
      const i = (y * W + x) * 4;
      p.set([x * 2, y * 3, x < 53 ? 201 : 141, y === 9 ? 110 : 255], i);
    }
  return p;
}
const frame = (kind: LensKind, v: Settings = {}, f = 16, p = picture()) => {
  processPixels(p, W, H, testPass(kind, v), f, 1);
  return Buffer.from(p);
};
const rate = 32000;
const tone = (hz: number, level = 0.25, n = rate) =>
  Float32Array.from({ length: n }, (_, i) => level * Math.sin((i * hz * 2 * Math.PI) / rate));
const rms = (p: Float32Array, from = 0.5) =>
  Math.sqrt(p.slice(rate * from).reduce((a, b) => a + b * b, 0) / (p.length - rate * from));
function process(kind: SoundKind, signal: Float32Array, settings: Settings = {}, wet = 100) {
  const buf = [signal.slice(), signal.slice()];
  new ProcessorState().apply(buf, signal.length, rate, { ...testPass(kind, settings), wet });
  return buf;
}

describe('FX catalog and storage', () => {
  it('shares socket IDs, defaults, bounds and patches across the racks and graph', () => {
    expect(pictures).toHaveLength(19);
    expect(sounds).toHaveLength(13);
    expect(Object.keys(FX)).toHaveLength(38);
    expect(kinds.filter((k) => processors[k].type === 'image')).toHaveLength(40);
    expect(kinds.filter((k) => processors[k].type === 'audio')).toHaveLength(24);
    expect(Object.keys(mediaNodes)).toHaveLength(66);
    expect(pictureTools.avGaussianBlur.layer).toBe('gaussianBlur');
    expect(pictureTools.avFrostGlass.layer).toBe('frostGlass');
    for (const k of [...pictures, ...sounds]) {
      const spec = tools[k],
        params = spec.params;
      expect(colors[spec.group]).toBeTruthy();
      expect(processors[k]).toBe(spec);
      expect(Object.keys(spec.programs).length).toBeGreaterThanOrEqual(2);
      const n = createNode(k);
      // Graph sockets mirror the rack params, plus one convenience socket:
      // centre-bearing processors gain a vec2 Centre port ahead of their
      // Center/Light X pair (the racks themselves stay scalar-only).
      const paramIds = Object.keys(params);
      const centreAt = paramIds.findIndex((id) => id === 'centerX' || id === 'lightX');
      const expectedIds = [
        spec.type,
        ...(centreAt >= 0 ? [...paramIds.slice(0, centreAt), 'position', ...paramIds.slice(centreAt)] : paramIds),
      ];
      expect(mediaNodes[k].inputs.map((p) => p.id)).toEqual(expectedIds);
      expect(pass(n.id, k, (id) => n.values[id]).values).toEqual(defaultsFor(k));
      for (const v of Object.values(spec.programs)) {
        expect(testPass(k, v).values).toEqual({ ...defaultsFor(k), ...v });
        if (spec.type === 'audio')
          expect(stripPass(insert(k, 1, { settings: v })).values).toEqual(testPass(k, v).values);
      }
    }
  });
  it('keeps extra artwork dials implicit until edited, and preserves the complete tracks in presets', () => {
    const p = newProject(),
      sc = p.scenes.main,
      l = makeLayer('text', 'Notes', '', sc);
    sc.layers.push(l);
    for (const k of pictures) {
      const { primary, layer, params, title } = pictureTools[k],
        effect = { id: k, type: layer };
      const [label, min, max, initial] = params[primary];
      expect(FX[layer].slice(0, 5)).toEqual([title, label, min, max, initial]);
      l.fx.push(effect);
      prop(l, k).v = initial;
      const tracks = Object.keys(l.props).length;
      for (const key of fxControls(layer)) {
        const [, a, b, def, unit] = params[key];
        expect(fxParams[key].slice(1)).toEqual([def, a, b, unit ?? '']);
        expect(val(l, detail(k, key), 0, sc)).toBe(def);
      }
      expect(Object.keys(l.props)).toHaveLength(tracks);
      const path = fxControls(layer)[1];
      insertKey(l, detail(k, path), 24, params[path][2]);
      const settings = captureFX(l, effect);
      const duplicate = { ...effect, id: 'clone' + k };
      l.fx.push(duplicate);
      prop(l, duplicate.id).v = initial;
      restoreFX(l, duplicate, settings);
      const t = l.props[detail(duplicate.id, path)];
      expect(t.keys[0].v).toBe(params[path][2]);
      expect(t.keys[0]).not.toBe(l.props[detail(k, path)].keys[0]);
      (p.effectPresets ??= []).push({ ...settings, id: k, name: title });
    }
    validateDoc(copy(p));
  });
});

describe('Picture kernels', () => {
  it.each(pictures)('%s is repeatable, visibly changes its input and is exactly dry at Mix 0', (kind) => {
    const original = Buffer.from(picture());
    const wet = frame(kind);
    expect(wet.equals(original)).toBe(false);
    expect(frame(kind).equals(wet)).toBe(true);
    expect(frame(kind, { mix: 0 }).equals(original)).toBe(true);
    expect(frame(kind, { mix: 50 }).equals(wet)).toBe(false);
    expect(frame(kind, Object.values(tools[kind].programs)[0]).equals(wet)).toBe(false);
    for (const d of [1, 2]) {
      const v = Object.fromEntries(Object.entries(tools[kind].params).map(([k, p]) => [k, p[d]]));
      processPixels(
        new Uint8ClampedArray([15, 90, 210, 222]),
        1,
        1,
        testPass(kind, { ...v, mix: 100 }),
        20,
        0.05
      );
    }
  });
  it('smears opposite motion while preserving the current silhouette and transparent RGB', () => {
    const source = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < source.length; i += 4) source[i + 1] = 255;
    const center = (31 * W + 50) * 4;
    source.set([240, 0, 43, 255], center);
    const unit = testPass('avSmartSmear', { length: 0, autoMotion: 100, trailOpacity: 100 });
    const staticImage = new Uint8ClampedArray(source);
    processPixels(staticImage, W, H, unit, 20, 1);
    expect(staticImage).toEqual(source);
    const moving = new Uint8ClampedArray(source);
    processPixels(moving, W, H, { ...unit, values: { ...unit.values, motionX: 12, motionY: 0 } }, 20, 1);
    expect([...moving.slice(center, center + 4)]).toEqual([240, 0, 43, 255]);
    expect(moving[center - 4 * 4 + 3]).toBeGreaterThan(0);
    expect(moving[center + 4 * 4 + 3]).toBe(0);
    expect(moving[center - 4 * 4 + 1]).toBe(0);
    const disabled = new Uint8ClampedArray(source);
    processPixels(disabled, W, H, { ...unit, values: { ...unit.values, motionX: 12, autoMotion: 0 } }, 20, 1);
    expect(disabled).toEqual(source);
  });
  it('smears radially outward or inward from the centre while preserving the silhouette', () => {
    const source = new Uint8ClampedArray(W * H * 4);
    const at = (x: number, y: number) => (y * W + x) * 4;
    source.set([240, 0, 43, 255], at(78, 31));
    const unit = testPass('avRadialSmear', { length: 40, trailOpacity: 100 });
    const still = new Uint8ClampedArray(source);
    processPixels(still, W, H, { ...unit, values: { ...unit.values, length: 0 } }, 20, 1);
    expect(still).toEqual(source);
    const burst = new Uint8ClampedArray(source);
    processPixels(burst, W, H, unit, 20, 1);
    expect([...burst.slice(at(78, 31), at(78, 31) + 4)]).toEqual([240, 0, 43, 255]);
    expect(burst[at(90, 31) + 3]).toBeGreaterThan(0);
    expect(burst[at(58, 31) + 3]).toBe(0);
    const collapse = new Uint8ClampedArray(source);
    processPixels(collapse, W, H, { ...unit, values: { ...unit.values, length: -40 } }, 20, 1);
    expect(collapse[at(68, 31) + 3]).toBeGreaterThan(0);
    expect(collapse[at(90, 31) + 3]).toBe(0);
    expect([...collapse.slice(at(78, 31), at(78, 31) + 4)]).toEqual([240, 0, 43, 255]);
  });
  it('does not sample hidden RGB into a streak, create dark fringes or expand bevel and shadow alpha', () => {
    const source = new Uint8ClampedArray(W * H * 4);
    const center = (W * 31 + 44) * 4;
    for (let i = 0; i < source.length; i += 4) source[i + 1] = 255;
    source.set([240, 0, 43, 255], center);
    const blurred = frame('avDirectionalBlur', { angle: 0, length: 16 }, 12, source);
    expect(blurred[center + 3 + 4 * 4]).toBeGreaterThan(0);
    expect(blurred[center + 3 + W * 4]).toBe(0);
    expect(blurred[center + 4 * 4]).toBe(240);
    expect(blurred[center + 4 * 4 + 1]).toBe(0);
    const base = picture();
    for (const k of ['avInk', 'avInnerShadow', 'avBevel', 'avSharpen', 'avHalftone', 'avScanlines'] as const)
      expect(frame(k).every((v, i) => i % 4 !== 3 || v === base[i])).toBe(true);
    const border = frame('avOutline', { width: 4 });
    expect(border[(W * 26 + 10) * 4 + 3]).toBe(255);
    expect(border[(W * 26 + 7) * 4 + 3]).toBe(0);
  });
  it('gaussian blur spreads a hard edge smoothly and keeps hidden RGB hidden', () => {
    const src = new Uint8ClampedArray(W * H * 4);
    const at = (x: number, y: number) => (y * W + x) * 4;
    // Opaque green block left, transparent (but green-carrying) right.
    for (let y = 20; y < 40; y++)
      for (let x = 10; x < 50; x++) src.set([0, 200, 0, 255], at(x, y));
    for (let i = 0; i < src.length; i += 4) if (!src[i + 3]) src[i + 1] = 255; // hidden green everywhere else
    const out = frame('avGaussianBlur', { radius: 6 }, 12, src);
    // Far inside the block the colour is untouched...
    expect(out[at(20, 30) + 1]).toBe(200);
    // ...alpha from the block bleeds a little past the edge (blur)...
    expect(out[at(52, 30) + 3]).toBeGreaterThan(0);
    // ...but hidden green RGB contributes nothing: no green beyond reach.
    expect(out[at(80, 30) + 1]).toBe(0);
    expect(out[at(80, 30) + 3]).toBe(0);
    // Radius 0 is the identity.
    expect(frame('avGaussianBlur', { radius: 0 }, 12, new Uint8ClampedArray(src)).equals(Buffer.from(src))).toBe(true);
  });
  it('directional blur falloff tapers the streak ends', () => {
    const src = new Uint8ClampedArray(W * H * 4);
    const at = (x: number, y: number) => (y * W + x) * 4;
    src.set([240, 0, 43, 255], at(50, 31));
    const soft = frame('avDirectionalBlur', { angle: 0, length: 32, falloff: 100 }, 12, new Uint8ClampedArray(src));
    const hard = frame('avDirectionalBlur', { angle: 0, length: 32, falloff: 0 }, 12, new Uint8ClampedArray(src));
    // Near the source both streaks exist.
    expect(soft[at(56, 31) + 3]).toBeGreaterThan(0);
    expect(hard[at(56, 31) + 3]).toBeGreaterThan(0);
    // At the far end the tapered streak has faded well below the box streak.
    expect(soft[at(64, 31) + 3]).toBeLessThan(hard[at(64, 31) + 3] * 0.6);
    // The source pixel itself is preserved either way.
    expect(soft[at(50, 31)]).toBe(240);
  });
  it('frosted glass frosts, milks toward the tint and preserves the silhouette alpha', () => {
    const src = picture();
    // Milk/saturation alone (no frost, no edge light) never touch alpha.
    const milked = frame('avFrostGlass', { radius: 0, milk: 100, saturation: 30, edge: 0, glassLight: 90, glassSat: 0 }, 12, new Uint8ClampedArray(src));
    const at = (40 * W + 40) * 4;
    expect(milked[at]).toBeGreaterThan(200); // driven toward pale tint
    expect(milked.every((v, i) => i % 4 !== 3 || v === src[i])).toBe(true);
    // Frost blurs the silhouette edge outward but leaves distant air clear.
    const frosted = frame('avFrostGlass', { radius: 12, milk: 0, saturation: 0, edge: 0 }, 12, new Uint8ClampedArray(src));
    expect(frosted[(30 * W + 92) * 4 + 3]).toBeGreaterThan(10);
    expect(frosted[3]).toBeLessThan(10); // far corner stays essentially clear
    expect(frosted[at + 3]).toBeGreaterThan(230); // deep inside stays essentially opaque
  });
  it('derives motion from frame, hold and seed; uses opposite sampling for pinch and bulge', () => {
    const clean = Buffer.from(picture());
    expect(frame('avGlitch', {}, 16).equals(frame('avGlitch', {}, 17))).toBe(true);
    expect(frame('avGlitch', {}, 16).equals(frame('avGlitch', {}, 18))).toBe(false);
    expect(frame('avGlitch', { seed: 90 }).equals(frame('avGlitch'))).toBe(false);
    expect(frame('avScanlines', { roll: 25 }, 2).equals(frame('avScanlines', { roll: 25 }, 3))).toBe(false);
    const test = (W * 31 + 64) * 4;
    expect(frame('avBulge', { strength: -70 })[test]).toBeGreaterThan(clean[test]);
    expect(frame('avBulge', { strength: 70 })[test]).toBeLessThan(clean[test]);
    expect(frame('avBulge', { strength: 0 }).equals(clean)).toBe(true);
  });
});

describe('Stereo processing', () => {
  it.each(sounds)('%s has a working wet control, safe extremes and an audible default', (kind) => {
    const input = tone(415, 0.2, 9600),
      random = seedRand(2);
    for (let i = 0; i < input.length; i++)
      input[i] += i < 4000 ? 0.24 * (random() - 0.5) : -input[i] + 0.0003 * (random() - 0.5);
    const raw = Buffer.from(input.buffer),
      dry = process(kind, input, {}, 0)[0],
      wet = process(kind, input);
    expect(Buffer.from(dry.buffer).equals(raw)).toBe(true);
    expect(wet.some((d) => !Buffer.from(d.buffer).equals(raw))).toBe(true);
    for (const i of [1, 2]) {
      const v = Object.fromEntries(Object.entries(tools[kind].params).map(([k, p]) => [k, p[i]]));
      expect(
        process(kind, input, { ...v, mix: 100 }).every((b) =>
          b.every((y) => Number.isFinite(y) && Math.abs(y) < 16)
        )
      ).toBe(true);
    }
  });
  it('targets hum and sibilance, cleans low-level noise under speech and boosts presence', () => {
    const out = (k: SoundKind, hz: number, v: Settings = {}, level = 0.25) =>
      rms(process(k, tone(hz, level), v)[0]) / level;
    expect(out('avHum', 50)).toBeLessThan(0.025);
    expect(out('avHum', 120, { hz: 60 })).toBeLessThan(0.025);
    expect(out('avHum', 440)).toBeGreaterThan(0.68);
    expect(out('avDeEsser', 5700)).toBeLessThan(0.3);
    expect(out('avDeEsser', 240)).toBeGreaterThan(0.68);
    expect(out('avDenoise', 7800, {}, 0.0006)).toBeLessThan(0.15);
    expect(out('avDenoise', 1200)).toBeGreaterThan(0.65);
    expect(out('avPresence', 3100)).toBeGreaterThan(1.02);
  });
  it('transposes by an octave without retiming; ring modulation produces the two sidebands', () => {
    const input = tone(400),
      power = (signal: Float32Array, hz: number) => {
        let x = 0,
          y = 0;
        for (let i = rate / 2; i < rate; i++) {
          const phase = (2 * Math.PI * i * hz) / rate;
          x += Math.cos(phase) * signal[i];
          y += Math.sin(phase) * signal[i];
        }
        return (Math.hypot(x, y) * 4) / rate;
      };
    for (const shift of [12, -12]) {
      const output = process('avPitch', input, { shift })[0];
      expect(output).toHaveLength(input.length);
      expect(power(output, shift > 0 ? 800 : 200)).toBeGreaterThan(0.22);
      expect(power(output, 400)).toBeLessThan(0.01);
    }
    const mod = process('avRing', input, { mix: 100, hz: 90, shape: 0 })[0];
    for (const hz of [310, 490]) expect(power(mod, hz)).toBeCloseTo(0.125, 3);
    expect(power(mod, 400)).toBeLessThan(0.0001);
  });
  it('retains the sample-hold pattern when monitoring or rendering a later range', () => {
    const signal = tone(261),
      start = 1103;
    const params = { hold: 13, bits: 6, mix: 100 };
    const all = process('avCrush', signal, params)[0];
    const part = [signal.slice(start), signal.slice(start)];
    new ProcessorState(start).apply(part, part[0].length, rate, testPass('avCrush', params));
    expect(part[0].subarray(params.hold)).toEqual(all.subarray(start + params.hold));
  });
  it('steps held samples and moves level between channels instead of summing to mono', () => {
    const input = tone(333);
    const crushed = process('avCrush', input, { hold: 8, bits: 5, mix: 100 })[0];
    expect(crushed.every((x, i) => x === crushed[i - (i % 8)] && Number.isInteger(x * 16))).toBe(true);
    const [left, right] = process('avPan', input.fill(0.4), { rate: 1, depth: 100 });
    expect(left[rate / 4]).toBeCloseTo(0, 4);
    expect(right[(3 * rate) / 4]).toBeCloseTo(0, 4);
    expect(left[(3 * rate) / 4]).toBeCloseTo(0.4);
    expect(right[rate / 4]).toBeCloseTo(0.4);
  });
});

function project() {
  const p = newProject();
  const item = { id: 'vocal', type: 'video' as const, name: 'VO', duration: 2, w: 256, h: 144 };
  p.media = [item];
  editor().replace(p);
  sources[item.id] = { ...waveSource([tone(390, 0.3, rate * 2)], rate), w: item.w, h: item.h };
  const l = insertClip(item, { frame: 0, mode: 'Combined' }),
    sc = scene();
  const add = (k: Kind) => {
    const u = newUnit(k, l);
    ((l.reel ??= {}).rack ??= []).push(u);
    return u;
  };
  return { sc, l, add };
}
describe('Racks, nodes and comparison taps', () => {
  it('validates a combined A/V project containing all new modules and a matching linked graph', () => {
    const { sc, l, add } = project();
    for (const k of [...pictures, ...sounds]) add(k);
    for (const type of ['image', 'audio'] as const) {
      const id = buildPath(sc, l, type, true)!;
      routeOutput(sc, l, type, id, true);
    }
    touch(sc, 'master').rack = sounds.map((k, i) => insert(k, i));
    clearNodeCache();
    const owner = branches(sc, l, 'image')[0].owner;
    validateGraph(owner.nodeGraph);
    validateDoc(copy(workingProject()));
    const graph = groupResult(owner, sc, 0)!;
    expect(graph.images[0].parts[0].rack?.map((p) => p.kind)).toEqual(pictures);
    expect(graph.audio[0].parts[0].rack?.map((p) => p.kind)).toEqual(sounds);
    for (const part of [...graph.images[0].parts, ...graph.audio[0].parts])
      for (const p of part.rack ?? []) expect(p.values).toEqual(defaultsFor(p.kind));
  });
  it('auditions the correct upstream signal without touching a unit, the other channels or output', () => {
    const { sc, l, add } = project();
    const raw = mixAudio(sc, 0, 18, 1, rate)[0];
    add('avPresence');
    const before = mixAudio(sc, 0, 18, 1, rate)[0];
    const crusher = add('avCrush');
    l.props[fxKey(crusher, 'bits')].v = 5;
    const processed = mixAudio(sc, 0, 18, 1, rate)[0];
    const eq = (a: Float32Array, b: Float32Array) => Buffer.from(a.buffer).equals(Buffer.from(b.buffer));
    expect(eq(raw, before)).toBe(false);
    expect(eq(processed, before)).toBe(false);
    expect(eq(mixAudio(sc, 0, 18, 1, rate, 0, { clip: l.id, unit: crusher.id })[0], before)).toBe(true);
    const id = buildPath(sc, l, 'audio', true)!;
    routeOutput(sc, l, 'audio', id, true);
    clearNodeCache();
    const { owner, tail } = branches(sc, l, 'audio')[0];
    expect(eq(mixAudio(sc, 0, 18, 1, rate, 0, { group: owner.id, node: tail.id })[0], before)).toBe(true);
    expect(eq(mixAudio(sc, 0, 18, 1, rate)[0], processed)).toBe(true);
    const first = insert('avPan', 0),
      second = insert('avChorus', 1),
      bus = touch(sc, 'master');
    bus.rack = [first];
    const panned = mixAudio(sc, 0, 18, 1, rate)[0];
    bus.rack.push(second);
    const file = JSON.stringify(workingProject()),
      mixed = mixAudio(sc, 0, 18, 1, rate)[0];
    expect(eq(mixAudio(sc, 0, 18, 1, rate, 0, { strip: 'master', unit: second.id })[0], panned)).toBe(true);
    expect(eq(mixAudio(sc, 0, 18, 1, rate, 0, { strip: 'master', unit: first.id })[0], processed)).toBe(true);
    expect(JSON.stringify(workingProject())).toBe(file);
    expect(eq(mixed, panned)).toBe(false);
    expect(eq(mixAudio(sc, 0, 18, 1, rate)[0], mixed)).toBe(true);
  });
  it('matches an exported slice after stateful modulation and retains delay history at a clip boundary', () => {
    const { sc, l, add } = project();
    add('avFlanger');
    add('avChorus');
    add('avPhaser');
    add('avRing');
    const full = mixAudio(sc, 0, 36, 1, rate)[0];
    expect(mixAudio(sc, 12, 24, 1, rate)[0].every((v, i) => v === full[i + rate / 2])).toBe(true);
    l.out = 12;
    const tail = mixAudio(sc, 12, 2, 1, rate)[0];
    expect(tail.some((t) => Math.abs(t) > 0.01)).toBe(true);
  });
});

describe('image grade additions', () => {
  const run = (kind: Kind, pixels: number[], w: number, h: number, over: Record<string, number> = {}) => {
    const data = new Uint8ClampedArray(pixels);
    processPixels(data, w, h, { id: 't', kind, values: { ...defaultsFor(kind), ...over } }, 0);
    return data;
  };
  it('inverts at full mix and respects partial mix', () => {
    expect([...run('avInvert', [10, 20, 30, 255], 1, 1)]).toEqual([245, 235, 225, 255]);
    expect(run('avInvert', [10, 20, 30, 255], 1, 1, { mix: 0 })[0]).toBe(10);
  });
  it('tones toward sepia', () => {
    const out = run('avSepia', [255, 255, 255, 255], 1, 1);
    expect(out[0]).toBe(255);
    expect(out[2]).toBeGreaterThan(230);
    expect(out[2]).toBeLessThan(248);
  });
  it('rotates hue by 180 degrees', () => {
    const red = run('avHueShift', [255, 0, 0, 255], 1, 1, { angle: 180 });
    expect(red[1]).toBeGreaterThan(red[0]);
    expect(red[2]).toBeGreaterThan(red[0]);
    const same = run('avHueShift', [200, 40, 90, 255], 1, 1, { angle: 0 });
    expect(Math.abs(same[0] - 200)).toBeLessThanOrEqual(1);
  });
  it('thresholds luminance with a soft edge', () => {
    const data = run('avThreshold', [220, 220, 220, 255, 20, 20, 20, 255], 2, 1, { soft: 2 });
    expect(data[0]).toBe(255);
    expect(data[4]).toBe(0);
  });
  it('pixelates into solid blocks', () => {
    const data = run('avPixelate', [10, 0, 0, 255, 200, 0, 0, 255, 30, 0, 0, 255, 240, 0, 0, 255], 4, 1, { block: 2 });
    expect(data[0]).toBe(data[4]);
    expect(data[8]).toBe(data[12]);
    expect(data[0]).not.toBe(data[8]);
  });
  it('darkens vignette corners more than the centre', () => {
    const px: number[] = [];
    for (let i = 0; i < 9; i++) px.push(200, 200, 200, 255);
    const data = run('avVignette', px, 3, 3);
    expect(data[0]).toBeLessThan(data[16]);
  });
  it('embosses a flat picture to mid grey', () => {
    const px: number[] = [];
    for (let i = 0; i < 9; i++) px.push(90, 90, 90, 255);
    const data = run('avEmboss', px, 3, 3);
    expect(data[16]).toBe(128);
    expect(data[17]).toBe(128);
  });
});

describe('image filter batch two', () => {
  const run = (kind: Kind, pixels: number[], w: number, h: number, over: Record<string, number> = {}) => {
    const data = new Uint8ClampedArray(pixels);
    processPixels(data, w, h, { id: 't', kind, values: { ...defaultsFor(kind), ...over } }, 0);
    return data;
  };
  it('soften averages a 3x3 neighbourhood', () => {
    const data = run('avSoften', [0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255], 3, 1, { mix: 100 });
    expect(data[0]).toBe(85);
  });
  it('chromatic split shifts channel samples', () => {
    const data = run('avChromaSplit', [0, 0, 0, 255, 100, 0, 0, 255, 200, 0, 0, 255], 3, 1, { shift: 1 });
    expect(data[0]).toBe(100);
    expect(data[2]).toBe(0);
  });
  it('mirror reflects the left half onto the right', () => {
    const data = run('avMirror', [10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 40, 0, 0, 255], 4, 1);
    expect([data[0], data[4], data[8], data[12]]).toEqual([10, 20, 20, 10]);
  });
  it('sketch leaves a flat picture white', () => {
    const data = run('avSketch', [90, 90, 90, 255, 90, 90, 90, 255], 2, 1);
    expect(data[0]).toBe(255);
    expect(data[1]).toBe(255);
  });
  it('fade lifts black toward the lift level', () => {
    const data = run('avFade', [0, 0, 0, 255], 1, 1, { lift: 20 });
    expect(data[0]).toBe(51);
  });
  it('solarize inverts only above the level', () => {
    const data = run('avSolarize', [200, 200, 200, 255, 10, 10, 10, 255], 2, 1);
    expect(data[0]).toBe(55);
    expect(data[4]).toBe(10);
  });
});
