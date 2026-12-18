import { Analyzer } from '@/reel/spectrum';
import { sources } from '@/engine/compositor';
import { mixAudio, waveSource } from '@/engine/audio';
import { lattice, pull, beforeCut } from '@/surface/uv';
import { materialPath } from '@/surface/branch';
import { describe, it, expect } from 'vitest';
import { fixture } from './nodeFixture';
import { surface, lightLayer, surfaceIssue } from '@/surface/model';
import { makeLayer, newProject } from '@/model/factory';
import { bindMaterial, posed, mapPoint, rasterUV, inheritCut, sampleAnchors } from '@/surface/uv';
import { prop } from '@/model/tracks';
import { normalize, factory, fields } from '@/studio/settings';
import { defaults } from '@/state/view';
import { reorderSlot, insert, writeBank, slots, countSlots, stripPass, response } from '@/reel/insert';
import { strip } from '@/reel/timing';
import { ProcessorState, stereo, ConsoleMix } from '@/reel/mix';
import { copy } from '@/model/math';
import type { Point } from '@/model/types';
import { reelIssue } from '@/reel/guard';
describe('Material domains, lighting and cloth', () => {
  it('preserves coordinates through affine edits, drag deformations and cutting into different bounds', () => {
    const p = newProject(),
      sc = p.scenes.main,
      l = makeLayer('shape', 'Object', '', sc),
      mat = surface('Denim');
    p.materials = [mat];
    sc.layers.push(l, lightLayer(sc));
    prop(l, 'width').v = 200;
    prop(l, 'height').v = 100;
    bindMaterial(l, mat.id, sc, 0);
    const b = l.surface!;
    expect(mapPoint([-50, 15], b)).toEqual([0.25, 0.65]);
    const target = b.anchors.map(([x, y]): Point => [x * 2 + 30 + y * 0.5, y * 1.5]);
    const grid = posed(b, target)!;
    expect(mapPoint([-70, 0], b, grid)).toEqual([0.25, 0.5]);
    const map = rasterUV(b, grid, [-70.5, -0.5, 10, 10], 10, 10);
    expect(map[0]).toBeCloseTo(0.25);
    expect(map[1]).toBeCloseTo(0.5);
    const child = copy(l);
    child.id = 'part';
    prop(child, 'width').v = 100;
    sc.layers.push(child);
    inheritCut(child, sc, 0, grid);
    expect(child.surface!.box).toEqual(b.box);
    expect(mapPoint([-70, 0], child.surface!, posed(child.surface!, sampleAnchors(child, sc, 0)))).toEqual([
      0.25, 0.5,
    ]);
    expect(surfaceIssue(copy(p))).toBeUndefined();
    child.surface!.n = 500;
    expect(surfaceIssue(p)).toBeTruthy();
  });
  it('retains both warp endpoints through a cut and rejects malformed domains', () => {
    const p = newProject(),
      sc = p.scenes.main,
      l = makeLayer('shape', 'Badge', '', sc),
      m = surface();
    p.materials = [m];
    sc.layers.push(l);
    bindMaterial(l, m.id, sc, 0);
    const b = l.surface!,
      grid = lattice(b.box, b.n),
      c = (grid.length - 1) / 2;
    b.warp = pull(grid, b.n, c, 20, -10, 0.35);
    expect(b.warp[0]).toEqual(grid[0]);
    expect(posed(b, b.anchors, 50)![c]).toEqual([10, -5]);
    const snap = beforeCut(l, sc, 0);
    prop(l, 'width').v = 100;
    inheritCut(l, sc, 0, snap.grid, snap.warp);
    expect(mapPoint([20, -10], b, posed(b, b.anchors))).toEqual([0.5, 0.5]);
    expect(surfaceIssue(p)).toBeUndefined();
    b.warp!.pop();
    expect(surfaceIssue(p)).toBeTruthy();
  });
  it('installs real node paths without duplicating the member or taking over a user output', () => {
    const p = newProject(),
      sc = p.scenes.main,
      l = makeLayer('shape', 'First', '', sc),
      m = surface();
    p.materials = [m];
    sc.layers.push(l);
    bindMaterial(l, m.id, sc, 0);
    materialPath(sc, l, 0);
    const g = sc.layers[0].nodeGraph!;
    expect(g.nodes.map((n) => n.kind)).toEqual(['ref', 'materialMaps', 'materialUV', 'imageOut']);
    expect(g.links).toHaveLength(3);
    materialPath(sc, l, 0);
    expect(g.nodes.length).toBe(4);
    const b = makeLayer('shape', 'Other', '', sc);
    b.folder = l.folder;
    sc.layers.push(b);
    bindMaterial(b, m.id, sc, 0);
    materialPath(sc, b, 0, true);
    expect(g.nodes.length).toBe(8);
    expect(g.links.length).toBe(5);
  });
  it('routes a member, a live color map and four linked surface operations to image output', () => {
    const { l, at, node, wire } = fixture('shape');
    const src = node('ref', { layer: l.id }),
      a = node('materialMaps'),
      b = node('materialUV'),
      c = node('materialStyle', { look: 'Cel', bands: 5 }),
      e = node('surfaceLamp', { power: 72, lamp: 'Point' }),
      out = node('imageOut', { route: 'Replace sources' });
    wire(src, 'layer', a, 'layer');
    wire(src, 'image', a, 'base');
    wire(a, 'image', b, 'image');
    wire(node('value', { number: 128 }), 'value', b, 'scale');
    wire(b, 'image', c, 'image');
    wire(c, 'image', e, 'image');
    wire(e, 'image', out, 'image');
    const r = at(15);
    expect([...r.issues]).toEqual([]);
    const t = r.images[0].parts[0].surf!;
    expect(t.params).toMatchObject({ mt_scale: 128, lt_power: 72 });
    expect(t.flags).toMatchObject({ style: 'Cel', bands: 5 });
    expect(t.images?.base?.parts[0].id).toBe(l.id);
  });
  it('splits tensile seams deterministically without deleting UV triangles', () => {
    const { at, node } = fixture();
    const weak = node('cloth', { tearing: 'Tear', strength: 3, columns: 11, rows: 8, gravity: 782 }),
      strong = node('cloth', { tearing: 'Tear', strength: 200, columns: 11, rows: 8, gravity: 782 });
    const a = at(0).cloth.get(weak.id)!,
      r = at(37),
      b = r.cloth.get(weak.id)!;
    expect(a.tears).toBe(0);
    expect(b.tears).toBeGreaterThan(0);
    expect(r.cloth.get(strong.id)!.tears).toBe(0);
    expect(b.faces).toEqual(a.faces);
    expect(b.rest).toEqual(a.rest);
    const gap = b.rest.some(([x, y], i) =>
      b.rest.some(
        ([u, v], j) =>
          j < i &&
          x === u &&
          y === v &&
          Math.hypot(b.vertices[i][0] - b.vertices[j][0], b.vertices[i][1] - b.vertices[j][1]) > 0.01
      )
    );
    expect(gap).toBe(true);
    at(73);
    at(2);
    expect(at(37).cloth.get(weak.id)).toEqual(b);
  });
  it('retains exact choices, including fractional 3D sampling, through multiple preference restores', () => {
    for (const { id, options } of fields) {
      for (const a of options ?? []) {
        const v = normalize({ [id]: a });
        expect(normalize(JSON.parse(JSON.stringify(v)))[id], id).toEqual(a);
      }
    }
    expect(normalize({ quality3: 2, newFrames: 78.9 })).toMatchObject({ quality3: 1, newFrames: 79 });
  });
  it('clamps browser preference files to known valid controls', () => {
    const v = normalize({ mic: 'abc', theme: 'oops', slots: 70, filter: 'Nearest', unknown: 1, cacheMB: -5 });
    expect(v).toMatchObject({ mic: 'abc', theme: 'Graphite', slots: 32, cacheMB: 8, filter: 'Nearest' });
    expect(v).not.toHaveProperty('unknown');
    // A switch must never replace a same-named piece of session state, e.g. the current keyboard focus.
    for (const [k, b] of Object.entries(factory))
      if (Object.hasOwn(defaults, k)) expect(typeof b).toBe(typeof defaults[k as keyof typeof defaults]);
    const m = surface('Denim', normalize({ mapSize: 128, mapMode: 'Mirror', filter: 'Nearest' }));
    expect(Object.values(m.maps).every((a) => a.tiling === 'Mirror')).toBe(true);
    expect([m.size, m.smooth]).toEqual([128, false]);
  });
});
describe('Mixer insert rack', () => {
  it('keeps sparse slots ordered, expandable and reversible on a reopened channel', () => {
    const p = newProject(),
      sc = p.scenes.main,
      t = strip('master', 'master', 'Master');
    sc.mix = [t];
    const b = slots(t);
    b[9] = insert('avWidth', 9);
    b[0] = insert('avCompressor', 0);
    writeBank(t, b);
    expect(countSlots(t, 10)).toBe(10);
    reorderSlot(t, 0, 26);
    expect(countSlots(t, 10)).toBe(27);
    expect(slots(copy(t))[26]?.kind).toBe('avCompressor');
    expect(reelIssue(copy(p))).toBeUndefined();
    reorderSlot(t, 26, 9);
    expect(slots(t)[10]?.kind).toBe('avWidth');
    t.capacity = 33;
    expect(reelIssue(p)).toBeTruthy();
  });
  it('uses the same sample clock for untouched, monitored, wet-zero and bypassed sound', () => {
    const sc = newProject().scenes.main,
      l = makeLayer('audio', 'Bell', 'up-sample', sc),
      input = Float32Array.from({ length: 24000 }, (_, i) => Math.sin(i * 0.74) * 0.6);
    sc.layers.push(l);
    l.fadeIn = 2;
    l.out = 10;
    l.fadeOut = 1;
    sources[l.src] = waveSource([input], 24000);
    try {
      const dry = mixAudio(sc, 0, 10);
      expect(dry[0][4004]).toBe(input[3003]);
      const monitor = mixAudio(sc, 0, 10, 1, 32000, 0, undefined, new Map());
      const t = strip(l.id, 'audio', 'Bell');
      sc.mix = [t];
      const u = insert('avDelay', 2, { wet: 0 });
      t.rack = [u];
      const zero = mixAudio(sc, 0, 10);
      u.wet = 100;
      t.bypassRack = true;
      for (const check of [monitor, zero, mixAudio(sc, 0, 10)])
        expect(check.every((a, k) => a.every((x, i) => x === dry[k][i]))).toBe(true);
    } finally {
      delete sources[l.src];
    }
  });
  it('meters an antiphase sine in the correct logarithmic spectrum bin', () => {
    const analyzer = new Analyzer(),
      a = Float32Array.from({ length: 1024 }, (_, i) => Math.sin((2 * Math.PI * i * 32) / 1024)),
      b = a.map((x) => -x);
    const bins = analyzer.push([a, b], 1024, 32000),
      index = Math.floor((Math.log(1000 / 20) / Math.log(800)) * 64);
    expect(bins.indexOf(Math.max(...bins))).toBe(index);
    expect(bins[index]).toBeGreaterThan(240);
    expect(Math.max(...analyzer.push(stereo(1024), 1024, 32000))).toBe(0);
  });
  it('preserves older crossover processors while duplicating and reordering them', () => {
    const old = { ...insert('avEQ', 1), settings: { bass: 5, mid: -1, treble: 7 } };
    const other = insert('avEQ', 4, old);
    expect(other.id).not.toBe(old.id);
    expect(other.settings).toEqual(old.settings);
    expect(stripPass(other).values).not.toHaveProperty('center');
  });
  it('matches the interactive EQ graph, honors tempo division and mixes at the specified outer wet percentage', () => {
    const u = insert('avEQ', 0);
    u.settings!.mid = 10;
    u.settings!.center = 1800;
    const p = stripPass(u),
      b = stereo(24000),
      sr = 24000;
    for (let i = 0; i < sr; i++) b[0][i] = Math.sin((2 * Math.PI * 1800 * i) / sr);
    new ProcessorState().apply(b, sr, sr, p);
    const amp = Math.sqrt(b[0].slice(12000).reduce((s, x) => s + x * x, 0) / 6000);
    expect(20 * Math.log10(amp)).toBeCloseTo(response('avEQ', p.values, sr)(1800), 3);
    expect(stripPass(insert('avDelay', 0, { bpm: 100, sync: 0.75 })).values.ms).toBe(450);
    for (const wet of [0, 20, 100]) {
      const c = stereo(2);
      c[0][0] = 1;
      const u = insert('avWidth', 0, { wet, settings: { width: 0 } });
      new ProcessorState().apply(c, 2, sr, stripPass(u));
      expect(c[0][0]).toBeCloseTo(1 - wet / 200);
      expect(c[1][0]).toBeCloseTo(wet / 200);
    }
  });
  it('bypasses an entire chain without losing an individual bypass or a reduction reading', () => {
    const p = newProject(),
      sc = p.scenes.main,
      t = strip('master', 'master', 'Master');
    sc.mix = [t];
    const limit = insert('avLimit', 0, { settings: { ceiling: -12 } });
    t.rack = [limit, insert('avWidth', 1, { off: true })];
    function test() {
      const mix = new ConsoleMix(sc, 44100, 2, true);
      mix.start(2);
      mix.input()[0][0] = 1;
      mix.send('a', '', []);
      return mix.finish(stereo(2), 0);
    }
    expect(test()['bus:master:' + limit.id][1]).toBeCloseTo(12);
    t.bypassRack = true;
    expect(test().master[0]).toBe(1);
    expect(t.rack[1].off).toBe(true);
  });
});
