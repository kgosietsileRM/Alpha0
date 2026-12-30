import { aim, nearVertex, sampleInfluence, radiusAt, moveRest, restHandle, slidePin } from '@/puppet/handles';
import { nearDot } from '@/puppet/trail';
import { rigHit } from '@/flat/rigHit';
import { skinOwners } from '@/flat/skin';
import { describe, expect, it } from 'vitest';
import { newProject, makeLayer, makeScene } from '@/model/factory';
import { val, rawValue } from '@/model/interpolate';
import { copy } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import type { Point, Skeleton2, Box } from '@/model/types';
import { validateDoc } from '@/engine/io';
import { createEditorStore } from '@/state/editor';
import { appendBone, createRig, channel } from '@/flat/rig';
import { applyArcs, cleanArcs, poseTime, retimePuppet, contactAt } from '@/puppet/time';
import { magnetKey, faceKey, blinkKey, viewKey, type Factor, shapes } from '@/puppet/types';
import {
  setupPreset,
  createMagnet,
  installMagnet,
  removeJointData,
  remapArt,
  registerPart,
  snapHome,
  faceChannels,
  poseChannels,
} from '@/puppet/author';
import { solve, lineage, unapply } from '@/puppet/kinematics';
import { rigError, validSkeleton } from '@/puppet/check';
import { partDesign, surfaceFor, solveAt } from '@/puppet/performance';
import { packMask, coverage } from '@/puppet/coverage';
import { makeSurface, deformed, warpPoint } from '@/puppet/mesh';
import {
  brushIndex,
  factorWeights,
  sampleWeights,
  withInfluence,
  writeWeights,
  setPin,
} from '@/puppet/weights';
import { applyLocalMotion, localize, relink } from '@/puppet/instances';
import { buildShowcase } from '@/showcase/showcase';
const exact = (a: Point, b: Point) => {
  expect(a[0]).toBeCloseTo(b[0], 5);
  expect(a[1]).toBeCloseTo(b[1], 5);
};
function rig() {
  const p = newProject(),
    sc = p.scenes.main,
    l = makeLayer('shape', 'Test puppet', '', sc);
  sc.layers.unshift(l);
  createRig(l);
  const a = appendBone(l, [0, 0], [50, 0])!,
    b = appendBone(l, [50, 0], [100, 0], a.id)!,
    r = l.skeleton!;
  const pose = (v: Record<string, number> = {}, f = 0) => solve(r, (k) => v[k], { frame: f });
  return { l, r, sc, p, a, b, pose };
}
const box: Box = [0, -20, 100, 40];
function skin() {
  const d = rig(),
    s = makeSurface(d.r, box, 'Grid', 4);
  d.r.surfaces = [s];
  return { ...d, s };
}
function packed(pattern: string[]) {
  return packMask(
    pattern[0].length,
    pattern.length,
    Uint8ClampedArray.from(pattern.join(''), (c) => (c === '#' ? 255 : 0))
  );
}
describe('2D skeleton authoring, planted poses and validation', () => {
  it('builds articulated and non-character presets with stable roots, no dangling channels', () => {
    for (const [kind, n] of [
      ['Humanoid', 15],
      ['Chain', 5],
      ['Mechanism', 3],
    ] as const) {
      const { l, p } = rig();
      l.props = {};
      createRig(l);
      setupPreset(l, kind, [-220, -170, 440, 340]);
      const r = l.skeleton!;
      expect(r.bones).toHaveLength(n);
      expect(r.bones.filter((b) => !b.parent)).toHaveLength(1);
      expect(poseChannels(l, r.bones, true).every((k) => l.props[k])).toBe(true);
      expect(rigError(p)).toBeUndefined();
    }
  });
  it('clamps local rotations, propagates around the authored pivot and keeps the centre independent', () => {
    const { a, b, pose } = rig();
    a.limits = [-25, 90];
    b.limits = [-90, 80];
    a.centre = [25, 0];
    const v = { [channel(a)]: 120, [channel(b)]: -130 };
    let [root, child] = pose(v);
    exact(root.b, [0, 50]);
    exact(child.b, [50, 50]);
    a.pivot = [-10, 0];
    [root, child] = pose(v);
    exact(root.a, [-10, 10]);
    exact(child.a, root.b);
    a.softness = 0.5;
    a.swing = 'Soft';
    [root, child] = pose(v);
    exact(root.a, [7.5, -7.5]);
    exact(child.a, root.b);
    expect(child.angle).toBe(-90);
  });
  it('refuses a missing parent or cycle even in a reversed hierarchy and rolls back an invalid transaction', () => {
    const { r, a, pose, b } = rig();
    a.parent = 'lost';
    expect(() => pose()).toThrow(/parent/);
    a.parent = b.id;
    expect(() => pose()).toThrow(/Circular/);
    expect(() => lineage(r, b.id)).toThrow();
    const fixture = newProject(),
      fsc = fixture.scenes.main;
    fsc.layers.push(makeLayer('image', 'A', '', fsc), makeLayer('image', 'B', '', fsc));
    const state = createEditorStore(fixture).getState;
    const before = state().project;
    state().beginEdit();
    state().workingProject().scenes.main.layers[1].skeleton = r;
    expect(state().commitEdit()).toMatch(/invalid rig/i);
    expect(state().undoStack).toHaveLength(0);
    expect(state().project).toEqual(before);
  });
  it('rejects a zero length, invalid limits and missing parent at construction or solver entry', () => {
    const { l, r, b, pose } = rig();
    expect(appendBone(l, [1, 0], [1, 0])).toBeUndefined();
    expect(appendBone(l, [0, 0], [5, 3], 'notFound')).toBeUndefined();
    b.limits = [7, -3];
    expect(validSkeleton(r)).toBe(false);
    expect(() => pose()).toThrow();
    delete b.limits;
    b.a = b.b;
    expect(() => pose()).toThrow();
  });
  it('solves the end joint analytically, extends to full length and preserves bend sign', () => {
    const { r, b, pose } = rig();
    const m = createMagnet(r, b, 'Tip', [60, 40]);
    r.magnets = [m];
    for (const initial of [-12, 8]) {
      const child = pose({ [channel(b)]: initial })[1];
      exact(child.b, [60, 40]);
      expect(Math.sign(child.angle)).toBe(Math.sign(initial));
    }
    m.target = [200, 0];
    exact(pose()[1].b, [100, 0]);
    m.target = [20, 53];
    m.locked = true;
    exact(pose()[1].b, [100, 0]);
    m.locked = false;
    m.free = true;
    exact(pose()[1].b, [100, 0]);
    m.free = false;
    b.limits = [-7, 7];
    expect(pose()[1].angle).toBe(7);
  });
  it('applies group boundaries, animated contact release and priority, including explicit zero gain', () => {
    const { l, r, a, b, pose } = rig(),
      c = appendBone(l, [50, 0], [50, 50], a.id)!;
    const m = createMagnet(r, b, 'Tip', [0, 100]),
      low = createMagnet(r, c, 'Tip', [0, -100]);
    m.priority = 96;
    m.span = { start: 4, end: 9, release: 2 };
    r.magnets = [low, m];
    exact(pose({}, 4)[1].b, m.target);
    expect(contactAt(m, 8)).toBeCloseTo(20 / 27);
    r.magnets = [m];
    expect(pose({}, 9)[0].angle).toBeCloseTo((90 * 7) / 27);
    expect(pose({}, 3)[0].angle).toBe(0);
    expect(pose({}, 10)[0].angle).toBe(0);
    expect(pose({ [magnetKey(m, 'gain')]: 0 }, 4)[0].angle).toBe(0);
    m.group = [b.id];
    expect(pose({}, 6)[0].angle).toBe(0);
  });
  it('keeps registrations exact through ancestor rotation, soft offset, pivoted IK and snap reports', () => {
    const { r, a, b, l, pose } = rig();
    const m = createMagnet(r, b, 'Weld', [48, 5]);
    installMagnet(l, m);
    m.mode = 'Soft';
    m.offset = [1, -3];
    const v = { [channel(a)]: 45, [channel(b)]: 10, [channel(b, 'x')]: 11 };
    exact(unapply(pose(v)[0].matrix, pose(v)[1].a), [49, 2]);
    const report = snapHome(
      r,
      (k) => val(l, k, 0),
      (k, n) => (prop(l, k).v = n)
    );
    expect(report.moved.length).toBe(1);
    expect(report.skipped[0]).toMatch(/root/);
    m.mode = 'Hard';
    b.pivot = [56, 1];
    r.magnets!.push(createMagnet(r, b, 'Tip', [63, 49]));
    const [p, q] = pose(v);
    exact(unapply(p.matrix, q.a), [48, 5]);
  });
  it('rejects malformed, ambiguous or stale mesh, magnet, part, texture and pose references', () => {
    const { p, r, b, l, s } = skin(),
      m = createMagnet(r, b, 'Tip', [62, 40]);
    installMagnet(l, m);
    expect(() => validateDoc(p)).not.toThrow();
    const bad: ((t: Skeleton2) => void)[] = [
      (t) => (t.bones[0].softness = 1.1),
      (t) => (t.bones[0].limits = [40, -20]),
      (t) => (t.bones[0].a = t.bones[0].b),
      (t) => t.magnets![0].group.push('lost'),
      (t) => t.magnets!.push({ ...m, id: 'm2' }),
      (t) => (t.magnets![0].follow = b.id),
      (t) => (t.magnets![0].span = { start: 4, end: 3, release: 0 }),
      (t) => (t.surfaces![0].weights[2] = [0.5, 0.7]),
      (t) => (t.surfaces![0].steps = 33),
      (t) =>
        (t.surfaces![0].pins = [
          { index: 1, strength: 1 },
          { index: 1, strength: 0.5 },
        ]),
      (t) => (t.surfaces![0].faces[0] = s.rest.length),
      (t) => (t.surfaces![0].keys = [{ f: 2, bone: b.id, samples: [[0, 2]] }]),
      (t) => (t.poses = [{ id: 'test', name: 'Test', values: { j2_missing_turn: 0 } }]),
      (t) => (t.views = [{ id: 'v', name: 'Custom', values: {}, swaps: { lost: 'missing' }, hidden: [] }]),
      (t) => (t.parts = [{ layer: 'missing', bone: b.id, kind: 'Cutout', registration: [0, 0] }]),
    ];
    for (const fail of bad) {
      const test = copy(p);
      fail(test.scenes.main.layers[0].skeleton!);
      expect(() => validateDoc(test)).toThrow();
    }
    const t = copy(p);
    prop(t.scenes.main.layers[0], 'j2_not_here_turn').v = 0;
    expect(() => validateDoc(t)).toThrow();
  });
  it('loads the showcase fighter rig with ordinary tracks and a valid skeleton', () => {
    const p = buildShowcase();
    const source = Object.values(p.scenes).find((x) => x.name.startsWith('02'))!;
    const l = source.layers.find((x) => x.name === 'Hero Rig')!;
    expect(() => validateDoc(copy(p))).not.toThrow();
    expect(l.skeleton!.bones).toHaveLength(10);
    expect(l.skeleton!.parts!.length).toBeGreaterThanOrEqual(12);
    expect(Object.values(l.props).some((v) => v.keys.length > 1)).toBe(true);
  });
});
describe('skin coverage, weight curves and topology', () => {
  it('checks full alpha rays across a hole or a U and finds disconnected islands', () => {
    const stamp = packed(['#######..##', '###.###..##', '###.###..##', '#######..##']),
      m = coverage([0, 0, 110, 40], stamp);
    expect(m.group([12, 12])).toBe(m.group([51, 12]));
    expect(m.connected([12, 12], [51, 12])).toBe(false);
    expect(m.connected([12, 4], [51, 4])).toBe(true);
    expect(m.connected([12, 12], [99, 12])).toBe(false);
    expect(m.group([32, 20])).toBe(0);
    expect(() => packMask(1, 1, [0])).toThrow(/visible/);
  });
  it('keeps a transparent barrier closed to the brush and triangles, even in one component', () => {
    const { r, a, b } = rig();
    a.a = [5, 4];
    a.b = [5, 66];
    b.a = [64, 4];
    b.b = [64, 66];
    const mask = packed(['#######', '###.###', '###.###', '###.###', '###.###', '###.###', '#######']);
    const s = makeSurface(r, [0, 0, 70, 70], 'Silhouette', 14, mask),
      m = coverage(s.box, mask),
      rows = sampleWeights(s, r.bones, 0);
    expect(
      s.faces.every((v, i) => m.connected(s.rest[v], s.rest[s.faces[i % 3 === 2 ? i - 2 : i + 1]]))
    ).toBe(true);
    const brush = brushIndex(s, r, a, s.rest, 99),
      changed = new Set<number>();
    expect(brush(rows, changed, [31, 41], [31, 41], 'Replace', 1, 0.25)).toBe(0);
    brush(rows, changed, [5, 35], [5, 35], 'Subtract', 1);
    expect(changed.size).toBeGreaterThan(0);
    expect([...changed].every((i) => m.connected([5, 35], s.rest[i]) && m.accepts(s.rest[i], a))).toBe(true);
  });
  it('uses a posed spatial index with aspect compensation, smooths only neighbours and leaves the base alone', () => {
    const { r, a, s } = skin(),
      before = copy(s),
      rows = sampleWeights(s, r.bones, 0),
      touched = new Set<number>();
    const dab = brushIndex(s, r, a, s.rest, 22, [0.5, 1]);
    expect(dab(rows, touched, [50, 0], [50, 0], 'Replace', 1, 0.25)).toBeGreaterThan(2);
    expect(rows[12][0]).toBeCloseTo(0.25);
    expect(touched.has(13)).toBe(true);
    expect(touched.has(2)).toBe(true);
    dab(rows, touched, [50, 0], [50, 0], 'Add', 0.1);
    expect(rows[12][0]).toBeCloseTo(0.35);
    dab(rows, touched, [50, 0], [50, 0], 'Smooth', 1);
    expect(rows[12][0]).not.toBe(0.35);
    expect(s).toEqual(before);
    writeWeights(s, r.bones, a.id, 8, rows, touched);
    writeWeights(s, r.bones, a.id, 8, rows, touched);
    expect(s.keys).toHaveLength(1);
    expect(s.keys[0].samples.length).toBe(touched.size);
    expect(s.weights).toEqual(before.weights);
  });
  it('uses independent per-vertex curves, renormalizes keyed bones and respects holds', () => {
    const { s, r, a, b } = skin();
    s.keys = [
      {
        f: 0,
        bone: a.id,
        samples: [
          [12, 0.1],
          [11, 0.2],
        ],
      },
      { f: 5, bone: a.id, samples: [[11, 0.75]] },
      { f: 10, bone: a.id, samples: [[12, 0.7]] },
    ];
    const before = copy(s);
    expect(sampleWeights(s, r.bones, 5)[12][0]).toBeCloseTo(0.4);
    expect(s).toEqual(before);
    s.keys[0].hold = true;
    expect(sampleWeights(s, r.bones, 9)[12][0]).toBeCloseTo(0.1);
    s.keys.push({ bone: b.id, f: 10, samples: [[12, 0.8]] });
    expect(sampleWeights(s, r.bones, 10)[12][0]).toBeCloseTo(0.7 / 1.5);
  });
  it('preserves indices and pins on non-integral subdivision, including all old sparse samples', () => {
    const { s, r, a } = skin();
    s.keys = [
      { bone: a.id, f: 3, samples: [[12, 0.72]], hold: true },
      { bone: a.id, f: 6, samples: [[12, 0.25]] },
    ];
    s.weights[11] = [0.38, 0.62];
    s.pins = setPin(s.pins, 11, 0.75);
    const before = copy(s);
    const dense = makeSurface(r, box, 'Grid', 9, undefined, s, true);
    expect(dense.rest.slice(0, 25)).toEqual(before.rest);
    expect(dense.weights.slice(0, 25)).toEqual(before.weights);
    expect(dense.pins).toEqual(s.pins);
    expect(s).toEqual(before);
    for (const k of s.keys) {
      const saved = dense.keys.find((w) => w.bone === k.bone && w.f === k.f)!;
      expect(saved.samples.filter(([i]) => i < 25)).toEqual(k.samples);
      expect(saved.hold).toBe(k.hold);
    }
    expect(new Set(dense.keys.map((k) => k.bone))).toEqual(new Set([a.id]));
    expect(validSkeleton({ ...r, surfaces: [dense] })).toBe(true);
    const sparse = makeSurface(r, box, 'Grid', 3, undefined, dense);
    expect(sparse.rest[sparse.pins[0].index]).toEqual(s.rest[11]);
    expect(sparse.weights[sparse.pins[0].index]).toEqual(s.weights[11]);
    expect(() => makeSurface(r, box, 'Grid', 33)).toThrow();
    expect(() => makeSurface(r, box, 'Grid', 4, undefined, s, true)).toThrow();
    expect(() =>
      makeSurface(r, box, 'Grid', 8, undefined, { ...s, pins: [...s.pins, ...s.pins] }, true)
    ).toThrow(/pins/);
  });
  it('retains hard pins and interpolates vector path points within triangles', () => {
    const { pose, a, s } = skin();
    const poses = pose({ [channel(a, 'x')]: 14 });
    s.pins = [
      { index: 0, strength: 1 },
      { index: 1, strength: 0.25 },
    ];
    const before = copy(s),
      field = deformed(s, poses, 1, 3);
    exact(field.vertices[0], s.rest[0]);
    exact(field.vertices[1], [35.5, -20]);
    exact(warpPoint([65, 1], field), [79, 1]);
    exact(warpPoint([500, 20], field), [500, 20]);
    expect(s).toEqual(before);
  });
  it('seeds a new bone on keyed skin and removes it without denormalizing weights', () => {
    const { s, l, r, a } = skin();
    s.keys = [{ f: 0, bone: a.id, samples: [[12, 0.9]] }];
    const c = appendBone(l, [40, -10], [54, 0], a.id)!;
    expect(s.weights[12][2]).toBeGreaterThan(0.1);
    expect(sampleWeights(s, r.bones, 0)[12][2]).toBeGreaterThan(0);
    expect(validSkeleton(r)).toBe(true);
    removeJointData(l, c);
    r.bones.pop();
    expect(validSkeleton(r)).toBe(true);
    expect(s.weights[12][0] + s.weights[12][1]).toBeCloseTo(1);
  });
  it('keeps design factors non-destructive at both evaluation stages', () => {
    const { s, pose, a } = skin();
    s.weights[12] = withInfluence(s.weights[12], 0, 0.65);
    const input = copy(s.weights);
    for (const shape of shapes) {
      const f: Factor = { on: 'Weights', shape, strength: 1, power: 2 };
      const out = factorWeights(s.weights, f);
      expect(out[12][0] + out[12][1]).toBeCloseTo(1);
      if (shape !== 'Linear') expect(out[12][0]).not.toBe(0.65);
      s.factor = { ...f, on: 'Deformation' };
      deformed(s, pose({ [channel(a)]: 45 }), 1, 4);
      expect(s.weights).toEqual(input);
    }
  });
});
describe('timing, art overrides and linked motion', () => {
  it('repeats the inclusive pose window, pauses, holds the last pose and retimes contact/weight records', () => {
    const { l, r, a, b, sc, s } = skin();
    const loop = (r.loop = { start: 2, end: 4, cycles: 2, pause: 1 });
    insertKey(l, channel(a), 2, 10, 'Linear');
    insertKey(l, channel(a), 4, 30);
    expect(Array.from({ length: 12 }, (_, i) => poseTime(loop, i))).toEqual([
      0, 1, 2, 3, 4, 4, 2, 3, 4, 4, 4, 4,
    ]);
    expect(solveAt(l, sc, 7)[0].angle).toBe(20);
    const m = createMagnet(r, b, 'Tip', [0, 100]);
    m.span = { start: 2, end: 3, release: 1 };
    installMagnet(l, m);
    s.keys = [{ f: 3, bone: a.id, samples: [[4, 0.4]] }];
    retimePuppet(l, (f) => f + 12);
    expect(r.loop.start).toBe(14);
    expect(m.span.end).toBe(15);
    expect(s.keys[0].f).toBe(15);
  });
  it('previews arcs against an original baseline and supports a deliberately cumulative pass, skipping holds', () => {
    const { l, a } = rig();
    a.limits = [-10, 48];
    for (const [f, v] of [
      [1, 10],
      [5, 30],
      [13, 10],
    ])
      insertKey(l, channel(a), f, v, 'Linear');
    const tracks = copy(l.props);
    const first = cleanArcs(l, [2, 11], 0.5);
    expect(first[0]).toMatchObject({ f: 5, from: 30, to: 40, base: 30 });
    expect(l.props).toEqual(tracks);
    applyArcs(l, first);
    expect(cleanArcs(l, [1, 13], 0.5)).toHaveLength(0);
    expect(cleanArcs(l, [1, 13], 0.5, true)[0].to).toBe(48);
    expect(cleanArcs(l, [1, 13], 0)[0].to).toBe(30);
    l.props[channel(a)].keys[1].e = 'Hold';
    expect(cleanArcs(l, [1, 13], 1, true)).toHaveLength(0);
  });
  it('blends face point deltas rather than expression indices and allows independent blinking', () => {
    const { l, r, sc, b } = rig();
    faceChannels(l);
    r.face = [{ bone: b.id, feature: 'Left eye', amount: 15 }];
    insertKey(l, faceKey, 0, 0, 'Linear');
    insertKey(l, faceKey, 10, 3);
    r.faceTiming = 'Stepped';
    expect(solveAt(l, sc, 5)[1].angle).toBe(0);
    r.faceTiming = 'Blend';
    expect(solveAt(l, sc, 5)[1].angle).toBeCloseTo(solveAt(l, sc, 10)[1].angle * 0.5);
    r.faceTiming = 'Independent';
    expect(poseChannels(l, [b], true)).not.toContain(faceKey);
    prop(l, blinkKey).v = 1;
    expect(solveAt(l, sc, 4)[1].angle).toBeGreaterThan(60);
  });
  it('keeps per-view skins, registration and visibility independent; releases stale art on remap', () => {
    const { r, s, l, sc, b } = skin(),
      part = makeLayer('shape', 'Eyes', '', sc),
      variant = makeLayer('shape', 'Alternative', '', sc);
    sc.layers.push(part, variant);
    registerPart(l, part, b.id, 'Mesh');
    r.symbols = [{ id: 'alt', layer: variant.id, name: 'Spark', frame: 2, registration: [3, 5] }];
    r.views = [{ id: 'front', name: 'Front', values: {}, hidden: [], swaps: { [part.id]: 'alt' } }];
    s.layer = part.id;
    const next = { ...copy(s), id: 'variant', symbol: 'alt', pins: [{ index: 8, strength: 1 }] };
    r.surfaces!.push(next);
    expect(surfaceFor(l, sc, 0, part.id)).toBe(s);
    prop(l, viewKey).v = 1;
    expect(partDesign(part, sc, 0)?.art?.registration).toEqual([3, 5]);
    expect(surfaceFor(l, sc, 0, part.id)).toBe(next);
    r.views[0].hidden.push(part.id);
    expect(partDesign(part, sc, 0)?.hidden).toBe(true);
    remapArt(r, (k) => (k === variant.id ? undefined : k));
    expect(r.views[0].swaps).toEqual({});
    expect(r.surfaces).toEqual([s]);
    expect(validSkeleton(r)).toBe(true);
  });
  it('copies only channels and sparse animation into the parent clock, then rejoins the original clip', () => {
    const { p, l, r, sc: src, a, s } = skin();
    const sc = makeScene('Stage', 800, 600, src.fps, 180);
    p.scenes[sc.id] = sc;
    const i = makeLayer('comp', 'Solo', '', sc);
    i.in = 12;
    i.offset = 2;
    i.child = src.id;
    sc.layers.unshift(i);
    r.loop = { start: 0, end: 11, cycles: 3, pause: 2 };
    const k = channel(a);
    insertKey(l, k, 0, 10, 'Linear');
    insertKey(l, k, 11, 43);
    s.keys = [{ f: 4, bone: a.id, samples: [[12, 0.8]] }];
    const before = copy(src);
    localize(i, src, sc);
    const slot = i.localMotion![0].channels[k];
    expect(i.props[slot].keys.map((k) => k.f)).toEqual([10, 21, 24, 35, 38, 49]);
    expect(rawValue(i.props[slot], 15)).toBe(25);
    insertKey(i, slot, 15, 19);
    const posed = applyLocalMotion(src, i, 15, sc).layers[0];
    expect(posed.props[k].v).toBe(19);
    expect(posed.skeleton!.bones).toBe(r.bones);
    expect(posed.skeleton!.surfaces![0].weights[12][0]).toBeCloseTo(0.8);
    expect(src).toEqual(before);
    expect(rigError(p)).toBeUndefined();
    relink(i);
    expect(i.localMotion).toBeUndefined();
    expect(i.props[slot]).toBeUndefined();
    expect(applyLocalMotion(src, i, 0, sc)).toBe(src);
  });
});

describe('independent clips at loop seams', () => {
  function player() {
    const d = skin(),
      parent = makeScene('Copies', 600, 300, d.sc.fps, 120),
      inst = makeLayer('comp', 'Copy', '', parent);
    d.p.scenes[parent.id] = parent;
    inst.child = d.sc.id;
    parent.layers.push(inst);
    d.r.loop = { start: 3, end: 16, pause: 3, cycles: 3 };
    return { ...d, parent, inst };
  }
  it('binds named parts without deforming a sibling or double-bending a rigid child', () => {
    const { r, l, sc, s, b } = skin();
    l.type = 'group';
    r.skin = true;
    const one = makeLayer('shape', 'Bends', '', sc),
      two = makeLayer('shape', 'Rest', '', sc),
      three = makeLayer('shape', 'Cut', '', sc);
    for (const layer of [one, two, three]) {
      layer.folder = l.id;
      sc.layers.push(layer);
    }
    registerPart(l, one, b.id, 'Mesh');
    s.layer = one.id;
    three.parent = l.id;
    three.socket2 = b.id;
    registerPart(l, three, b.id, 'Cutout');
    expect(skinOwners(one, sc)).toEqual([l]);
    expect(skinOwners(two, sc)).toEqual([]);
    r.surfaces!.push({ ...copy(s), id: 'root', layer: undefined });
    expect(skinOwners(two, sc)).toEqual([l]);
    expect(skinOwners(three, sc)).toEqual([]);
    registerPart(l, one, b.id, 'Cutout');
    expect(r.surfaces?.length).toBe(1);
  });
  it('preserves face interpolation between expression points, not intermediate state IDs', () => {
    const { l, r, b, sc, inst, parent } = player();
    faceChannels(l);
    r.face = [{ bone: b.id, feature: 'Left eye', amount: 15 }];
    r.faceTiming = 'Blend';
    insertKey(l, faceKey, 3, 0, 'Linear');
    insertKey(l, faceKey, 16, 5, 'Linear');
    inst.in = 4;
    localize(inst, sc, parent);
    for (let frame = 4; frame < 70; frame++) {
      const t = frame - 4,
        local = applyLocalMotion(sc, inst, frame, parent);
      exact(solveAt(local.layers[0], local, t)[1].b, solveAt(l, sc, t)[1].b);
    }
  });
  it('keeps the pause, timed release and sparse skin curves on the same clock, including the final hold', () => {
    const { r, l, sc, inst, parent, a, b, s, p } = player();
    const m = createMagnet(r, b, 'Tip', [56, 36]);
    m.span = { start: 9, end: 16, release: 3 };
    installMagnet(l, m);
    insertKey(l, channel(a), 0, 10, 'Linear');
    insertKey(l, channel(a), 20, 70, 'Linear');
    s.keys = [
      { bone: b.id, f: 6, samples: [[12, 0.2]] },
      { bone: b.id, f: 12, samples: [[12, 0.75]] },
    ];
    localize(inst, sc, parent);
    for (let f = 0; f < 70; f++) {
      const shot = applyLocalMotion(sc, inst, f, parent),
        layer = shot.layers[0];
      expect(layer.skeleton!.surfaces![0].weights[12][1]).toBeCloseTo(
        sampleWeights(s, r.bones, poseTime(r.loop, f))[12][1],
        5
      );
      exact(solveAt(layer, shot, f)[1].b, solveAt(l, sc, f)[1].b);
    }
    expect(rigError(p)).toBeUndefined();
    s.rest[12][0] += 2;
    expect(rigError(p)).toMatch(/relink/i);
    relink(inst);
    expect(rigError(p)).toBeUndefined();
  });
  it('allows additive subdivision and rejects stale or reused slot IDs without editing the master', () => {
    const { r, sc, inst, parent, s, p, b } = player();
    s.keys = [{ bone: b.id, f: 4, samples: [[12, 0.6]] }];
    localize(inst, sc, parent);
    const m = inst.localMotion![0],
      values = Object.keys(m.channels);
    r.surfaces = [makeSurface(r, box, 'Grid', 8, undefined, s, true)];
    expect(rigError(p)).toBeUndefined();
    m.channels[values[0]] = m.channels[values[1]];
    expect(rigError(p)).toMatch(/channel/i);
  });
  it('bakes a free tip only while grabbed, obeys priority and does not retain the grabbed target', () => {
    const { r, a, b, l } = rig(),
      m = createMagnet(r, b, 'Tip', [49, 39]);
    m.free = true;
    installMagnet(l, m);
    const read = (k: string) => l.props[k]?.v;
    const pressed = solve(r, read, { grab: { id: m.id, target: [43, 44] } });
    exact(pressed[1].b, [43, 44]);
    exact(solve(r, read)[1].b, [100, 0]);
    expect(m.target).toEqual([49, 39]);
    m.group = [b.id];
    const limited = solve(r, read, { grab: { id: m.id, target: [43, 44] } });
    expect(limited[0].angle).toBe(0);
    expect(limited[1].angle).not.toBe(0);
    m.locked = true;
    expect(solve(r, read, { grab: { id: m.id, target: [43, 44] } })[1].angle).toBe(0);
    expect(l.props[channel(a)].v).toBe(0);
  });
});

describe('articulation, landing and motion seams', () => {
  it('restores the cross-section around the actual hinge while respecting partial and full pins', () => {
    const { r, s, a, b, pose } = skin();
    const joints = pose({ [channel(b)]: 90 });
    s.weights = s.rest.map(() => [0.5, 0.5]);
    const top = s.rest.findIndex(([x, y]) => x === 50 && y === -20),
      centre = 12;
    const old = deformed(s, joints, 1, 0).vertices;
    exact(old[top], [60, -10]);
    s.volume = 1;
    const result = deformed(s, joints, 1, 0);
    exact(result.vertices[top], [50 + 10 * Math.SQRT2, -10 * Math.SQRT2]);
    exact(result.vertices[centre], [50, 0]);
    expect(result.weights).toEqual(s.weights);
    s.pins = [{ index: top, strength: 0.5 }];
    exact(deformed(s, joints, 1, 0).vertices[top], [50 + 5 * Math.SQRT2, -10 - 5 * Math.SQRT2]);
    s.pins[0].strength = 1;
    exact(deformed(s, joints, 1, 0).vertices[top], s.rest[top]);
    expect(makeSurface(r, box, 'Grid', 8, undefined, s, true).volume).toBe(1);
    expect(
      deformed(s, pose({ [channel(a)]: 20, [channel(b)]: 180 }), 1, 3)
        .vertices.flat()
        .every(Number.isFinite)
    ).toBe(true);
    s.volume = -0.1;
    expect(validSkeleton(r)).toBe(false);
  });
  it('does not inflate unrelated roots or pure translations, and leaves zero influence still', () => {
    const { s, b, pose } = skin();
    s.weights = s.rest.map(() => [0.4, 0.6]);
    s.weights[3] = [0, 0];
    s.volume = 1;
    const same = deformed(s, pose({ [channel(b, 'x')]: 15 }), 1, 0);
    exact(same.vertices[0], [9, -20]);
    exact(same.vertices[3], s.rest[3]);
    delete b.parent;
    const folded = pose({ [channel(b)]: 94 });
    expect(deformed(s, folded, 1, 0)).toEqual(deformed({ ...s, volume: 0 }, folded, 1, 0));
  });
  it('lands softly, pins a moving rig in scene coordinates, and restores the animated target on release', () => {
    const { l, r, a, b } = rig(),
      m = createMagnet(r, b, 'Tip', [90, 12]);
    m.plant = [60, 40];
    m.span = { start: 1, end: 8, attack: 2, release: 2 };
    installMagnet(l, m);
    insertKey(l, channel(a), 0, 4, 'Linear');
    const saved = copy(m);
    expect([0, 1, 2, 3, 6, 7, 8, 9].map((f) => +contactAt(m, f).toFixed(3))).toEqual([
      0, 0.259, 0.741, 1, 1, 0.741, 0.259, 0,
    ]);
    for (let f = 3; f <= 6; f++) {
      const joints = solve(r, () => undefined, { frame: f, sceneToRig: ([x, y]) => [x - f * 2, y + 1] });
      exact(joints[1].b, [60 - f * 2, 41]);
    }
    expect(m).toEqual(saved);
    delete m.plant;
    exact(solve(r, () => undefined, { frame: 3 })[1].b, [90, 12]);
    m.span.attack = 7;
    expect(validSkeleton(r)).toBe(false);
    m.span.attack = 2;
    m.plant = [Infinity, 0];
    expect(validSkeleton(r)).toBe(false);
  });
  it('closes continuous transforms without modifying authored keys or crossing holds', () => {
    const { r, l, a, b, sc } = rig(),
      key = channel(a),
      step = channel(b);
    insertKey(l, key, 2, 5, 'Linear');
    insertKey(l, key, 12, 105, 'Linear');
    insertKey(l, step, 2, 3, 'Linear');
    insertKey(l, step, 8, 31, 'Hold');
    insertKey(l, step, 16, 4, 'Linear');
    r.loop = { start: 2, end: 12, pause: 2, cycles: 2, blend: 4 };
    const before = copy(l.props);
    expect(val(l, key, 8, sc)).toBe(65);
    expect(val(l, key, 10, sc)).toBe(45);
    for (const f of [12, 13, 14, 15, 25, 45]) expect(val(l, key, f, sc)).toBe(5);
    expect(val(l, step, 12, sc)).toBe(31);
    expect(l.props).toEqual(before);
    retimePuppet(l, (f) => Math.round(f / 5));
    expect(r.loop.blend).toBe(2);
    expect(validSkeleton(r)).toBe(true);
    r.loop.blend = 30;
    expect(validSkeleton(r)).toBe(false);
  });
  it('closes a revolving joint on the nearest turn but never takes a shortcut past its limits', () => {
    const { r, l, a, b, sc } = rig();
    r.loop = { start: 0, end: 20, cycles: 3, pause: 0, blend: 6 };
    const wheel = channel(a),
      arm = channel(b);
    insertKey(l, wheel, 0, 0, 'Linear');
    insertKey(l, wheel, 20, 720, 'Linear');
    insertKey(l, arm, 0, -170, 'Linear');
    insertKey(l, arm, 20, 170, 'Linear');
    b.limits = [-175, 175];
    expect(val(l, wheel, 17, sc)).toBeCloseTo(666, 5);
    expect(val(l, wheel, 20, sc)).toBe(720);
    expect(val(l, arm, 17, sc)).toBeCloseTo(-25.5, 5);
    expect(val(l, arm, 20, sc)).toBe(-170);
    delete b.limits;
    expect(val(l, arm, 17, sc)).toBeCloseTo(154.5, 5);
    expect(val(l, arm, 20, sc)).toBe(190);
    expect(val(l, arm, 21, sc)).toBe(-170);
  });
  it('detaches scene plants and eases into editable local tracks, without duplicating art', () => {
    const { l, r, p, sc, a, b } = rig(),
      m = createMagnet(r, b, 'Tip', [25, 11]);
    const parent = makeScene('Parent', 300, 200, sc.fps, 120),
      i = makeLayer('comp', 'One', '', parent);
    p.scenes[parent.id] = parent;
    parent.layers.push(i);
    i.child = sc.id;
    m.span = { start: 2, end: 11, attack: 4, release: 3 };
    m.plant = [83, 19];
    installMagnet(l, m);
    r.loop = { start: 0, end: 14, pause: 1, cycles: 2, blend: 6 };
    const k = channel(a);
    insertKey(l, k, 0, 20, 'Ease In Out');
    insertKey(l, k, 14, 48, 'Ease In Out');
    localize(i, sc, parent);
    const slots = i.localMotion![0].channels;
    expect(rigError(p)).toBeUndefined();
    expect(i.props[slots[magnetKey(m, 'x')]].v).toBe(83);
    for (let f = 0; f < 32; f++) {
      const local = applyLocalMotion(sc, i, f, parent).layers[0];
      expect(local.props[k].v).toBeCloseTo(val(l, k, f, sc), 5);
      expect(local.props[magnetKey(m, 'gain')].v).toBeCloseTo(contactAt(m, poseTime(r.loop, f)), 5);
      expect(local.skeleton!.magnets![0].space).toBe('Scene');
      expect(local.skeleton!.magnets![0].plant).toBeUndefined();
    }
    i.localMotion![0].plants = ['invalid'];
    expect(rigError(p)).toBeDefined();
  });
});

describe('projected rig handles', () => {
  it('moves a touching fork, its explicit pivot and static weld once, not keyed contacts or unrelated roots', () => {
    const { r, l, a, b } = rig(),
      c = appendBone(l, [50, 0], [50, 30], a.id)!,
      isolated = appendBone(l, [50, 0], [102, -3])!;
    const weld = createMagnet(r, b, 'Weld', b.a),
      animated = createMagnet(r, c, 'Weld', c.a);
    installMagnet(l, weld);
    installMagnet(l, animated);
    insertKey(l, magnetKey(animated, 'y'), 10, 7);
    b.pivot = [50, 0];
    const apply = moveRest(l, b, 'a', true);
    expect(apply([3, 2])).toBe(true);
    expect(apply([9, -6])).toBe(true);
    for (const p of [a.b, b.a, c.a, b.pivot, weld.target]) exact(p, [59, -6]);
    exact(isolated.a, [50, 0]);
    exact(animated.target, [50, 0]);
    expect(l.props[magnetKey(weld, 'x')].v).toBe(59);
    expect(l.props[magnetKey(animated, 'y')].keys[0].v).toBe(7);
    expect(apply([-50, 0])).toBe(false);
    exact(a.b, [59, -6]);
    expect(moveRest(l, b, 'a', false)([10, 10])).toBe(true);
    exact(b.a, [69, 4]);
    exact(a.b, [59, -6]);
    expect(validSkeleton(r)).toBe(true);
  });
  it('picks a terminal over a neighbouring start and keeps Shift moves on one axis', () => {
    const { l, a, b, pose } = rig();
    appendBone(l, b.b, [110, 13], b.id);
    const joints = pose();
    const show = ([x, y]: Point): Point => [x * 2, 4 * y];
    expect(restHandle(joints, [100, 0], show, a.id, 15)!.end).toBe('b');
    expect(restHandle(joints, [100, 0], show, b.id, 15)!.end).toBe('a');
    expect(rigHit(joints, [], show, [201, 1], joints[2].bone.id, 'reach', 1).hit?.p.bone.id).toBe(b.id);
    exact(aim([44, 51], [1, 1], [80, 4], true), [123, 51]);
    exact(aim([44, 51], [1, 1], [10, -19], true), [44, 31]);
    const mark = { source: 3, frame: 22, p: [21, 17] as Point, key: false };
    expect(nearDot([mark, { ...mark, frame: 20 }, { ...mark, frame: 27 }], [22, 17], 20, 8)).toBe(mark);
    expect(nearDot([mark], [17, 50], 20, 10)).toBeUndefined();
  });
  it('snaps only to nearby pins, rejects collisions and preserves the moved strength', () => {
    const pins = [
        { index: 1, strength: 0.45 },
        { index: 2, strength: 1 },
      ],
      points: Point[] = [
        [0, 2],
        [0, 24],
        [30, 17],
      ];
    expect(nearVertex(points, [0, 10], pins, 11)).toBeUndefined();
    expect(nearVertex(points, [0, 21], pins, 11)).toBe(1);
    expect(slidePin(pins, 1, 2)).toBe(pins);
    expect(slidePin(pins, 1, 0)).toEqual([pins[1], { index: 0, strength: 0.45 }]);
    expect(pins[0].index).toBe(1);
  });
  it('samples visible triangles barycentrically and uses circular hardness in projected units', () => {
    const { s, r, b, pose } = skin();
    s.weights = s.rest.map((p) => [1 - p[0] / 100, p[0] / 100]);
    const mesh = deformed(s, pose(), 1, 0);
    expect(sampleInfluence(mesh, s, 1, [42.7, 2])).toBeCloseTo(0.427, 5);
    expect(sampleInfluence(mesh, s, 1, [123, 2])).toBeUndefined();
    const mask = packed(['##..##', '##..##']);
    expect(sampleInfluence(mesh, { ...s, mask }, 1, [50, 0])).toBeUndefined();
    const project = {
      screen: (x: number, y: number): Point => [y, 4 * x],
      local: (x: number, y: number): Point => [y / 4, x],
    };
    expect(radiusAt(project, [1, 6], 10)).toBe(20);
    const rows = copy(s.weights),
      vertices = s.rest.map((p) => project.screen(...p));
    brushIndex(s, r, b, vertices, 24, [1, 1], 1)(rows, new Set(), [0, 200], [50, 0], 'Replace', 1, 1);
    expect(rows[2][1]).toBe(1);
    expect(rows[11]).toEqual(s.weights[11]);
  });
});

describe('fully assigned weight painting', () => {
  it('redistributes influence and preserves it in rest weights and weight keys', () => {
    const { s, r, a } = skin();
    s.weights = s.weights.map(() => [1, 0]);
    const rows = sampleWeights(s, r.bones, 0),
      touched = new Set<number>();
    brushIndex(s, r, a, s.rest, 22, [1, 1], 1)(rows, touched, [50, 0], [50, 0], 'Subtract', 0.25);
    expect(rows[12]).toEqual([0.75, 0.25]);
    expect(touched.has(12)).toBe(true);
    writeWeights(s, r.bones, a.id, 8, rows, touched);
    expect(sampleWeights(s, r.bones, 8)[12]).toEqual([0.75, 0.25]);
    writeWeights(s, r.bones, a.id, undefined, rows, touched);
    expect(s.weights[12]).toEqual([0.75, 0.25]);
  });
  it('does not produce unweighted vertices or phantom changes with only one bone', () => {
    expect(withInfluence([1], 0, 0)).toEqual([1]);
    expect(withInfluence([1, 0], 0, 0)).toEqual([0, 1]);
  });
});

describe('silhouette-aware weight painting', () => {
  it('paints grid vertices just outside the opaque edge without painting across a gap', () => {
    const { r, a, b } = rig();
    a.a = [25, 45];
    a.b = [35, 45];
    b.a = [27, 55];
    b.b = [37, 55];
    const mask = packed([
      '..........',
      '..........',
      '..........',
      '..##..##..',
      '..##..##..',
      '..##..##..',
      '..##..##..',
      '..........',
      '..........',
      '..........',
    ]);
    const s = makeSurface(r, [0, 0, 100, 100], 'Grid', 4, mask);
    const rows = s.weights.map(() => [1, 0]),
      changed = new Set<number>();
    brushIndex(s, r, b, s.rest, 80, [1, 1], 1)(rows, changed, [30, 45], [30, 45], 'Replace', 1, 1);
    const m = coverage(s.box, mask);
    const edge = s.rest.findIndex(([x, y]) => x === 25 && y === 25);
    expect(m.group(s.rest[edge])).toBe(0);
    expect(changed.has(edge)).toBe(true);
    const right = s.rest.findIndex(([x, y]) => x === 75 && y === 50);
    expect(changed.has(right)).toBe(false);
    const before = rows.map((row) => [...row]);
    expect(brushIndex(s, r, b, s.rest, 80)(rows, changed, [50, 45], [50, 45], 'Add', 1)).toBe(0);
    expect(rows).toEqual(before);
  });
});
