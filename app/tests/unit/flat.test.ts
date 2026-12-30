import { reachPose, type BendSide } from '@/flat/reach';
import { describe, it, expect } from 'vitest';
import { withDescendants } from '@/nodes/graph';
import { newProject, makeScene, makeLayer } from '@/model/factory';
import { copy } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import { rawValue, val } from '@/model/interpolate';
import type { AssetControl, Point, Stroke } from '@/model/types';
import { validateDoc } from '@/engine/io';
import { shiftLayer } from '@/commands/edit';
import { extendScene, MAX_FRAMES } from '@/timeline/duration';
import { drawingOwner } from '@/flat/context';
import {
  addArt,
  makeDrawGroup,
  paintTarget,
  paintLayer,
  inkMode,
  strokeBounds,
  centerInk,
} from '@/flat/draw';
import {
  appendBone,
  apply,
  canBind,
  channel,
  createRig,
  jointTracks,
  restAt,
  skinMesh,
  skinPoint,
  solve,
  starterChain,
  unapply,
  validParent,
  validSkeleton,
  weightsAt,
  MAX_BONES,
  MAX_STAMPS,
} from '@/flat/rig';
import { fieldFor, skinOwners } from '@/flat/skin';
import {
  convertGroup,
  conversionProblem,
  updateControl,
  syncInstance,
  controlValue,
  applyControls,
  validDefinitions,
  channelsFor,
  linked,
} from '@/flat/assets';
import { buildShowcase } from '@/showcase/showcase';

function drawing(f = 7) {
  const p = newProject(),
    sc = p.scenes.main,
    g = makeDrawGroup(sc, 'pixel', f),
    a = addArt(sc, g, 'shape', f + 1),
    b = addArt(sc, g, 'vector', f + 2);
  return { p, sc, g, a, b };
}
function chain() {
  const d = drawing();
  createRig(d.a);
  const a = appendBone(d.a, [0, 0], [40, 0])!,
    b = appendBone(d.a, [40, 0], [80, 0], a.id)!;
  return { ...d, root: a, tip: b, rig: d.a.skeleton! };
}
function character() {
  const { p, sc, g, a, b } = drawing(0);
  const { source, instance: i } = convertGroup(p, sc, g, 'Hero', shiftLayer);
  const j = makeLayer('comp', 'Echo', i.src, sc);
  j.child = source.id;
  sc.layers.push(j);
  const d: AssetControl = {
    key: 'a2_pose',
    kind: 'Variants',
    name: 'Pose',
    initial: 0,
    min: 0,
    max: 1,
    animate: true,
    states: [
      { label: 'Grin', ids: [a.id] },
      { label: 'Surprised', ids: [b.id] },
      { label: 'Both', ids: [a.id, b.id] },
    ],
  };
  const h: AssetControl = {
    ...d,
    key: 'a2_hat',
    kind: 'Switch',
    name: 'Hat',
    initial: 1,
    animate: false,
    states: [
      { label: 'Off', ids: [] },
      { label: 'On', ids: [a.id] },
    ],
  };
  const t: AssetControl = {
    ...d,
    key: 'a2_tilt',
    kind: 'Slider',
    name: 'Tilt',
    target: { id: a.id, channel: 'rot' },
    min: -90,
    max: 90,
    initial: 5,
    states: [],
  };
  for (const c of [d, h, t]) updateControl(p, source, c.key, c, 0);
  return { p, sc, source, i, j, d, h, t, a, b };
}

describe('layer-based drawing', () => {
  it('keeps mixed artwork in a single group without implicit empty cels', () => {
    const { sc, g, a, b } = drawing();
    const v = addArt(sc, g, 'vector', 13);
    expect(sc.layers).toEqual([g, v, b, a]);
    expect(g.cels).toBeUndefined();
    expect(g.open).toBe(true);
    expect(new Set(sc.layers.map((l) => l.name)).size).toBe(4);
    expect(v.drawings).not.toBe(b.drawings);
    expect(v.cels).toEqual([{ f: 13, d: 1 }]);
    expect(a.shape).toBe('Rectangle');
    expect(b.inkPath).toBe(true);
    expect(withDescendants(sc, [b.id, g.id])).toEqual(sc.layers);
  });
  it('reuses the active paint layer, switches explicitly and recovers after deleting it', () => {
    const { sc, g, a } = drawing();
    const p = paintLayer(sc, g, 10),
      v = addArt(sc, g, 'vector', 11);
    expect(inkMode(a, g)).toBe('vector');
    expect(inkMode(p, g)).toBe('pixel');
    expect(inkMode(p, g, 'vector')).toBe('vector');
    expect(p.pixelPlane).toBe(true);
    expect(paintLayer(sc, g, 12, v)).toBe(p);
    const p2 = addArt(sc, g, 'drawing', 14);
    expect(paintTarget(sc, g)).toBe(p2);
    expect(paintTarget(sc, g, p)).toBe(p);
    sc.layers = sc.layers.filter((l) => l !== p2);
    expect(paintTarget(sc, g)).toBe(p);
    expect(sc.layers.filter((l) => l.pixelPlane)).toHaveLength(1);
  });
  it('finds nested artwork but never paints into a nearby sibling group', () => {
    const { sc, g, a } = drawing();
    const sub = makeLayer('group', 'Head', '', sc);
    sub.folder = g.id;
    sc.layers.splice(1, 0, sub);
    a.folder = sub.id;
    expect(drawingOwner(sc, a)).toBe(g);
    const next = makeDrawGroup(sc, 'vector', 9, a);
    expect(next.folder).toBeUndefined();
    expect(sc.layers.indexOf(next)).toBe(0);
    expect(sc.layers.indexOf(g)).toBe(1);
    const p = paintLayer(sc, next, 2);
    g.drawGroup!.paint = p.id;
    expect(next.in).toBe(2);
    expect(paintTarget(sc, g)).toBeUndefined();
  });
  it('preserves the sampled position when centering an asymmetric path', () => {
    const { sc, b } = drawing();
    const line: Stroke = {
      w: 12,
      color: '#ff4433',
      pts: [
        [-10, 20],
        [60, 85],
        [210, 100],
      ],
    };
    const points = copy(line.pts);
    centerInk(b, line);
    const restored = line.pts.map(([x, y]) => [x + b.props.x.v - sc.w / 2, y + b.props.y.v - sc.h / 2]);
    expect(restored).toEqual(points);
    const erase: Stroke = { ...line, eraser: true, pts: [[1e6, 0]] };
    expect(strokeBounds({ strokes: [line, erase] })).toEqual([-117, -47, 234, 94]);
    expect(strokeBounds({ strokes: [erase] })).toBeUndefined();
  });
});

describe('appending time', () => {
  it('extends a tail hold without changing any key, drawing, note, marker or trimmed clip', () => {
    const { sc, a, b, g } = drawing(0);
    insertKey(a, 'x', 26, 90);
    a.out = 44;
    sc.markers.push({ id: 'now', f: 20, color: '#ffff00', name: 'Fix' });
    sc.notes[44] = { notes: 'Cue' };
    const old = copy(sc);
    expect(extendScene(sc, 240)).toBe(true);
    expect([sc.n, ...sc.work, g.out, b.out, a.out]).toEqual([384, 0, 384, 384, 384, 44]);
    expect(sc.layers.map((l) => [l.cels, l.props])).toEqual(old.layers.map((l) => [l.cels, l.props]));
    expect(sc.markers).toEqual(old.markers);
    expect(sc.notes).toEqual(old.notes);
  });
  it('preserves independent work ends, finite media, retimed art and locked descendants', () => {
    const { sc, g } = drawing();
    g.lock = true;
    sc.work = [3, 90];
    for (const k of ['video', 'audio', 'comp', 'text', 'vector', 'image'] as const)
      sc.layers.push(makeLayer(k, k, '', sc));
    sc.layers.at(-3)!.reverse = true;
    sc.layers.at(-2)!.remap = true;
    sc.layers.at(-1)!.cycle = 'Loop';
    extendScene(sc, 9);
    expect(sc.work).toEqual([3, 90]);
    expect(sc.layers.every((l) => l.out === 144)).toBe(true);
  });
  it('supports duration only and rejects non-integral, negative and oversized appends atomically', () => {
    const { sc } = drawing();
    const before = copy(sc);
    for (const n of [0, 1.2, NaN, -6, Infinity, MAX_FRAMES]) expect(extendScene(sc, n)).toBe(false);
    expect(sc).toEqual(before);
    expect(extendScene(sc, MAX_FRAMES - sc.n, false, false)).toBe(true);
    expect(sc.n).toBe(36000);
    expect(sc.layers).toEqual(before.layers);
    expect(sc.work).toEqual(before.work);
  });
});

describe('flat bone chains, rigid attachments and weights', () => {
  it('solves a child-first chain in parent space and round trips local points', () => {
    const { root, tip, rig } = chain();
    rig.bones.reverse();
    const values = {
      [channel(root)]: 90,
      [channel(tip)]: -90,
      [channel(root, 'x')]: 5,
      [channel(tip, 'x')]: 10,
    };
    const [child, parent] = solve(rig, (k) => values[k] || 0);
    expect(parent.b[0]).toBeCloseTo(5);
    expect(parent.b[1]).toBeCloseTo(40);
    expect(child.a[0]).toBeCloseTo(5);
    expect(child.a[1]).toBeCloseTo(50);
    expect(child.b[0]).toBeCloseTo(45);
    expect(child.b[1]).toBeCloseTo(50);
    const q = unapply(parent.matrix, apply(parent.matrix, [13, 19]));
    expect(q[0]).toBeCloseTo(13);
    expect(q[1]).toBeCloseTo(19);
  });
  it('separates controller visibility from stored rotation and translation channels', () => {
    const { a, tip, sc } = chain();
    expect(jointTracks(tip).map((k) => a.props[k].label)).toEqual([
      'Bone 02 · Turn',
      'Bone 02 · X',
      'Bone 02 · Y',
    ]);
    insertKey(a, channel(tip), 0, 0, 'Linear');
    insertKey(a, channel(tip), 16, -54);
    expect(fieldFor(a, sc, 0, [0, -20, 80, 40])).toBeUndefined();
    expect(fieldFor(a, sc, 8, [0, -20, 80, 40])?.vertices.at(-1)?.[1]).toBeLessThan(5);
    a.skeleton!.skin = false;
    expect(fieldFor(a, sc, 16, [0, -20, 80, 40])).toBeUndefined();
    expect(val(a, channel(tip), 8, sc)).toBe(-27);
  });
  it('builds a two-bone starting pose on the major axis of the artwork', () => {
    const { g } = drawing();
    createRig(g);
    const b = starterChain(g, [-20, -40, 40, 80])!;
    expect(b.a).toEqual([0, 0]);
    expect(b.b[1]).toBeCloseTo(30.4);
    expect(g.skeleton?.skin).toBe(false);
    expect(g.skeleton?.bones[0].id).toBe(b.parent);
  });
  it('reaches a target on both sides of the elbow, clamping at maximum extension', () => {
    const { rig, root, tip } = chain();
    const [u, v] = solve(rig, () => 0);
    function reached(p: Point, side: BendSide) {
      const [a, b] = reachPose(u, v, p, side)!;
      return solve(rig, (k) => (k === channel(root) ? a : k === channel(tip) ? b : 0));
    }
    const a = reached([40, 40], 'Clockwise'),
      b = reached([40, 40], 'Counterclockwise');
    expect(a[0].b[0]).toBeCloseTo(40);
    expect(b[0].b[0]).toBeCloseTo(0);
    for (const pose of [a, b]) {
      expect(pose[1].b[0]).toBeCloseTo(40);
      expect(pose[1].b[1]).toBeCloseTo(40);
    }
    const far = reached([0, -100000], 'Auto');
    expect(far[1].b[0]).toBeCloseTo(0);
    expect(far[1].b[1]).toBeCloseTo(-80);
    const folded = reached([0, 0], 'Auto');
    expect(folded[1].b[0]).toBeCloseTo(0);
    expect(folded[1].b[1]).toBeCloseTo(0);
  });
  it('preserves offsets and an angled rest pose when dragging IK in a translated branch', () => {
    const { rig, root, tip } = chain();
    tip.b = [74, 25];
    const base = {
      [channel(root, 'x')]: 10,
      [channel(tip, 'y')]: -6,
      [channel(root)]: 25,
      [channel(tip)]: -8,
    };
    const [u, v] = solve(rig, (k) => base[k] || 0);
    const [da, db] = reachPose(u, v, [66, 0])!;
    base[channel(root)] += da;
    base[channel(tip)] += db;
    const [a, b] = solve(rig, (k) => base[k] || 0);
    expect(a.a).toEqual([10, 0]);
    expect(b.b[0]).toBeCloseTo(66);
    expect(b.b[1]).toBeCloseTo(0);
    expect(reachPose(a, { ...b, a: a.a }, [0, 40])).toBeUndefined();
  });
  it('rejects parent loops, invalid limits and zero-length bones', () => {
    const { a, root, tip, rig } = chain();
    expect(validParent(rig, root, tip.id)).toBe(false);
    expect(validParent(rig, tip, root.id)).toBe(true);
    expect(appendBone(a, [1, 1], [1, 1])).toBeUndefined();
    expect(appendBone(a, [NaN, 0], [20, 0])).toBeUndefined();
    for (let i = 2; i < MAX_BONES; i++) appendBone(a, [0, i], [50, i]);
    expect(appendBone(a, [0, 2], [20, 2])).toBeUndefined();
    expect(validSkeleton(rig)).toBe(true);
    root.parent = tip.id;
    expect(validSkeleton(rig)).toBe(false);
  });
  it('normalizes automatic influence and paints a localized rest-space override', () => {
    const { rig, root } = chain();
    const w = weightsAt(rig, [40, 0]);
    expect(w).toEqual([0.5, 0.5]);
    const far = weightsAt(rig, [70, 0]);
    expect(far[1]).toBeGreaterThan(0.9);
    rig.weights = [{ bone: root.id, point: [70, 0], radius: 20, strength: 1 }];
    expect(weightsAt(rig, [70, 0])).toEqual([1, 0]);
    expect(weightsAt(rig, [40, 0])).toEqual(w);
    const edge = weightsAt(rig, [55, 0]);
    expect(edge[0] + edge[1]).toBeCloseTo(1);
  });
  it('inverts posed triangles and invalidates cached weights after brush and radius changes', () => {
    const { rig, root, tip } = chain();
    const pose = solve(rig, (k) => (k === channel(root) ? 35 : 0));
    const mesh = skinMesh(rig, [0, -20, 80, 40], pose, 1);
    const v: Point = [63, 3];
    expect(skinPoint(v, pose, [1, 0], 0)).toEqual(v);
    const rest = restAt(mesh, apply(pose[0].matrix, v));
    expect(rest[0]).toBeCloseTo(v[0]);
    expect(rest[1]).toBeCloseTo(v[1]);
    const again = () => skinMesh(rig, [0, -20, 80, 40], pose, 0.5);
    expect(again().rest).toBe(mesh.rest);
    tip.radius = 77;
    const fresh = again();
    expect(fresh.weights).not.toEqual(mesh.weights);
    rig.weights = [{ point: [20, 15], radius: 33, bone: tip.id, strength: 0.85 }];
    expect(again().weights).not.toEqual(fresh.weights);
  });
  it('blocks rigid cycles through groups, targets and parents, and excludes locked and spatial parts', () => {
    const { sc, a, b, g } = chain();
    expect(canBind(sc, a, g)).toBe(false);
    expect(canBind(sc, a, b)).toBe(true);
    a.target = b.id;
    expect(canBind(sc, a, b)).toBe(false);
    delete a.target;
    g.lock = true;
    expect(canBind(sc, a, b)).toBe(false);
    delete g.lock;
    b.space = { role: 'Card' };
    expect(canBind(sc, a, b)).toBe(false);
  });
  it('does not skin an already bound cutout or its nested artwork twice', () => {
    const { sc, g, a, b } = drawing();
    createRig(g);
    g.skeleton!.skin = true;
    const root = appendBone(g, [0, 0], [50, 0])!;
    const nested = makeLayer('group', 'Sleeve', '', sc);
    nested.folder = g.id;
    nested.parent = g.id;
    nested.socket2 = root.id;
    b.folder = nested.id;
    sc.layers.splice(1, 0, nested);
    expect(skinOwners(a, sc)).toEqual([g]);
    expect(skinOwners(b, sc)).toEqual([]);
  });
  it('fails project validation on malformed rest data, paints or socket matrices', () => {
    const { p, rig, root, b } = chain();
    expect(() => validateDoc(p)).not.toThrow();
    rig.weights = Array(MAX_STAMPS + 1).fill({ point: [1, 2], radius: 4, strength: 0.6, bone: root.id });
    expect(() => validateDoc(p)).toThrow();
    rig.weights[0].bone = 'missing';
    rig.weights.length = 1;
    expect(validSkeleton(rig)).toBe(false);
    delete rig.weights;
    b.socket2 = root.id;
    b.offsetMatrix = [1, 2, 3];
    expect(() => validateDoc(p)).toThrow();
  });
});

describe('linked character assets', () => {
  it('moves a complete rig and its markers into an asset without flattening or changing its playhead time', () => {
    const { sc, p, g, a, b, tip } = chain();
    b.parent = a.id;
    b.socket2 = tip.id;
    const k = channel(tip);
    insertKey(a, k, 18, 30);
    sc.markers = [
      { id: 'm', name: 'Bend', color: '#ffc496', f: 18, layer: a.id },
      { id: 'r', name: 'Scene', color: '#ffcfff', f: 16 },
    ];
    expect(conversionProblem(sc, g)).toBe('');
    const { source, asset, instance } = convertGroup(p, sc, g, 'Pal', shiftLayer);
    expect(instance.in).toBe(7);
    expect(sc.layers).toEqual([instance]);
    expect(sc.markers.map((m) => m.f)).toEqual([16]);
    expect(source.markers[0].f).toBe(11);
    expect(source.layers).toEqual([g, b, a]);
    expect(a.props[k].keys[0].f).toBe(11);
    expect(b.cels?.[0].f).toBe(2);
    expect(b.parent).toBe(a.id);
    expect(b.socket2).toBe(tip.id);
    expect(p.media[0]).toBe(asset);
    expect(instance.child).toBe(source.id);
    expect(() => validateDoc(p)).not.toThrow();
  });
  it('does not break links spanning the conversion boundary', () => {
    const { sc, g, b } = drawing();
    const other = makeLayer('text', 'Title', '', sc);
    sc.layers.push(other);
    other.parent = b.id;
    expect(conversionProblem(sc, g)).toMatch(/together/);
    delete other.parent;
    b.matte = other.id;
    expect(conversionProblem(sc, g)).toMatch(/together/);
    delete b.matte;
    b.timeLink = other.timeLink = 't';
    expect(conversionProblem(sc, g)).toMatch(/timing/);
    delete b.timeLink;
    b.lock = true;
    expect(conversionProblem(sc, g)).toMatch(/Unlock/);
  });
  it('creates independent per-instance tracks with one shared definition set', () => {
    const { p, source, i, j, d, h, t } = character();
    expect(linked(p, source)).toEqual([i, j]);
    expect(i.props[d.key].control).toBe('discrete');
    expect(i.props[h.key].control).toBe('fixed');
    expect(i.props[t.key].control).toBe('smooth');
    insertKey(i, t.key, 0, 0, 'Linear');
    insertKey(i, t.key, 48, 48);
    expect(rawValue(i.props[t.key], 24)).toBe(24);
    expect(rawValue(j.props[t.key], 24)).toBe(5);
    insertKey(i, h.key, 20, 0);
    expect(i.props[h.key].keys).toEqual([]);
    expect(controlValue(t, 236)).toBe(90);
    expect(controlValue(t, NaN)).toBe(5);
    expect(controlValue(d, -3)).toBe(0);
  });
  it('holds named states even if a curve or continue mode was applied by a batch operation', () => {
    const { d, i } = character();
    const key = insertKey(i, d.key, 0, 0, 'Bounce');
    expect(key.e).toBe('Hold');
    key.e = 'Linear';
    insertKey(i, d.key, 20, 2);
    i.props[d.key].after = 'Continue';
    expect(rawValue(i.props[d.key], 19.8)).toBe(0);
    expect(rawValue(i.props[d.key], 42)).toBe(2);
  });
  it('combines switch visibility with variants and a slider, leaving original artwork untouched', () => {
    const { source, a, b, d, h, t } = character();
    insertKey(a, 'rot', 9, 80);
    const before = copy(source);
    const input = { [d.key]: 2, [h.key]: 0, [t.key]: -12 };
    const view = applyControls(source, (c) => input[c.key]);
    expect(view.layers.find((l) => l.id === a.id)?.hidden).toBe(true);
    expect(view.layers.find((l) => l.id === b.id)?.hidden).toBe(false);
    expect(view.layers.find((l) => l.id === a.id)?.props.rot).toEqual({ v: -12, keys: [] });
    expect(view.layers[0]).toBe(source.layers[0]);
    expect(source).toEqual(before);
  });
  it('preserves other states and key meanings when removing or renaming a variant', () => {
    const { p, i, j, d, source } = character();
    insertKey(i, d.key, 0, 2);
    insertKey(i, d.key, 8, 1);
    j.props[d.key].v = 2;
    const next = { ...d, name: 'Mood', states: [d.states[0], { ...d.states[2], label: 'Wave' }] };
    updateControl(p, source, d.key, next, 0, [0, 2]);
    expect(i.props[d.key].keys.map((k) => k.v)).toEqual([1, 0]);
    expect(j.props[d.key]).toMatchObject({ label: 'Mood', v: 1 });
  });
  it('freezes each copy at its own value when a shared property becomes static and removes obsolete channels', () => {
    const { p, i, j, t, source } = character();
    insertKey(i, t.key, 0, -10, 'Linear');
    insertKey(i, t.key, 20, 30);
    j.props[t.key].v = 61;
    updateControl(p, source, t.key, { ...t, animate: false }, 10);
    expect(i.props[t.key]).toMatchObject({ v: 10, keys: [], control: 'fixed' });
    expect(j.props[t.key].v).toBe(61);
    i.show = ['x', t.key];
    j.favs = [t.key];
    updateControl(p, source, t.key, undefined, 10);
    expect(i.show).toEqual(['x']);
    expect(j.favs).toEqual([]);
    expect(i.props[t.key]).toBeUndefined();
    expect(j.props[t.key]).toBeUndefined();
  });
  it('rejects malformed and duplicated shared definitions', () => {
    const { source, t, d } = character();
    expect(validDefinitions(source.character!.controls)).toBe(true);
    for (const controls of [
      [d, d],
      [{ ...d, initial: 3 }],
      [{ ...t, min: 91 }],
      [{ ...t, target: { id: 'other', channel: '__proto__' } }],
      [{ ...d, key: 'rot' }],
    ])
      expect(validDefinitions(controls)).toBe(false);
  });
  it('exposes named bone channels and round-trips two independently animated showcase instances', () => {
    const p = buildShowcase();
    const source = Object.values(p.scenes).find((x) => x.name === 'Koi · Source')!;
    const sc = Object.values(p.scenes).find((x) => x.name === '03 · Koi Pond')!;
    expect(linked(p, source)).toHaveLength(2);
    expect(sc.n).toBe(144);
    const { controls } = source.character!;
    expect(controls.map((d) => d.kind)).toEqual(['Slider', 'Variants', 'Switch', 'Slider']);
    const arm = source.layers.find((l) => l.skeleton)!;
    expect(channelsFor(arm)).toContainEqual([controls[0].target!.channel, 'Tail · Turn']);
    expect(source.layers.some((l) => l.socket2 && l.parent === arm.id)).toBe(true);
    const clone = makeLayer('comp', 'Koi clone', '', makeScene());
    syncInstance(clone, source);
    expect(prop(clone, controls[0].key).keys).toHaveLength(0);
    const lead = sc.layers.find((l) => l.name === 'Koi · Lead')!;
    expect(prop(lead, controls[0].key).keys.length).toBeGreaterThan(1);
    expect(() => validateDoc(JSON.parse(JSON.stringify(p)))).not.toThrow();
  });
});
