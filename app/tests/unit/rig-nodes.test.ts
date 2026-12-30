import { routeFor, problemSource, rigDestinations } from '@/nodes/rigRoute';
import { selectable, probeRoles, probeMarks, probeGrip, probeDelta } from '@/nodes/rigInspect';
import { describe, expect, it } from 'vitest';
import { appendBone, channel, createRig } from '@/flat/rig';
import { fieldFor } from '@/flat/skin';
import { insertKey, prop } from '@/model/tracks';
import { copy } from '@/model/math';
import { connect, validateGraph } from '@/nodes/graph';
import { recipe } from '@/nodes/recipes';
import { asRig, previewJoints } from '@/nodes/rigFlow';
import { asPicture } from '@/nodes/evaluate';
import { objectSignal } from '@/nodes/fields';
import { clearNodeCache, driven, layerAt } from '@/nodes/runtime';
import { makeSurface } from '@/puppet/mesh';
import { editableAngle, solveAt } from '@/puppet/performance';
import { faceChannels, installMagnet, createMagnet } from '@/puppet/author';
import { offsetKey, faceKey, viewKey, blinkKey, magnetKey } from '@/puppet/types';
import { fixture } from './nodeFixture';
function actor() {
  const d = fixture('shape');
  createRig(d.l);
  const a = appendBone(d.l, [-50, 0], [0, 0])!,
    b = appendBone(d.l, [0, 0], [50, 0], a.id)!;
  const r = d.l.skeleton!,
    source = d.node('rigSource2', { layer: d.l.id });
  return { ...d, a, b, r, source };
}
describe('2D Rig graph', () => {
  it('constructs a parametric rig on an empty socket, appends with stable parent indices, reads and draws without writes', () => {
    const { node, wire, at, graph, sc, l } = fixture('shape'),
      root = node('rigLink2', { x: -40, endX: 40 }),
      tip = node('rigLink2', { endX: 60 }),
      rule = node('rigJoint2', { joint: 1, low: 0, high: 45, soft: 0.25 }),
      pivot = node('rigPivot2', { joint: 1, cx: 15 }),
      fk = node('rigTurn2', { joint: 1, rotation: 97 }),
      read = node('rigRead2', { joint: 1 }),
      lines = node('rigDraw2');
    wire(root, 'joint', tip, 'parent');
    for (const [a, b] of [
      [root, tip],
      [tip, rule],
      [rule, pivot],
      [pivot, fk],
      [fk, read],
      [fk, lines],
    ])
      wire(a, 'rig', b, 'rig');
    expect(connect(graph, { from: fk.id, output: 'rig', to: root.id, input: 'rig' })).toBeTruthy();
    expect(connect(graph, { from: fk.id, output: 'rig', to: read.id, input: 'joint' })).toBeTruthy();
    const before = copy(graph),
      r = at(2);
    expect(r.issues.size).toBe(0);
    expect(r.images).toHaveLength(0);
    expect(r.drivers).toHaveLength(0);
    expect(layerAt(l, sc, 2).skeleton).toBeUndefined();
    const g = asRig(r.values.get(fk.id)!.rig)!;
    expect(g.skeleton.bones[1].parent).toBe(g.skeleton.bones[0].id);
    expect(r.values.get(read.id)!.angle).toBe(45);
    expect(r.values.get(read.id)!.x).toBeCloseTo(60 * Math.cos(Math.PI / 4));
    expect(r.values.get(read.id)!.position).toEqual({
      type: 'vec2',
      x: r.values.get(read.id)!.x,
      y: r.values.get(read.id)!.y,
    });
    expect(r.values.get(read.id)!.anchor).toEqual({
      type: 'vec2',
      x: r.values.get(read.id)!.ax,
      y: r.values.get(read.id)!.ay,
    });
    expect(graph).toEqual(before);
    expect(() => validateGraph(graph)).not.toThrow();
  });
  it('applies a generated skeleton to a previously unrigged member only through Rig Output', () => {
    const { l, node, wire, at, sc, graph } = fixture('shape'),
      preset = node('rigPreset2', { count: 2 }),
      fk = node('rigTurn2', { joint: 1, rotation: 36 }),
      out = node('rigOut2', { layer: l.id });
    wire(preset, 'rig', fk, 'rig');
    wire(fk, 'rig', out, 'rig');
    expect(at(5).issues.size).toBe(0);
    expect(layerAt(l, sc, 5).skeleton?.bones).toHaveLength(2);
    expect(solveAt(l, sc, 5)[1].angle).toBe(36);
    const mesh = fieldFor(l, sc, 5, [-40, -30, 80, 60]);
    expect(mesh).toBeDefined();
    expect(mesh?.rest).not.toEqual(mesh?.vertices);
    expect(l.skeleton).toBeUndefined();
    graph.disabled = true;
    clearNodeCache();
    expect(layerAt(l, sc, 5)).toBe(l);
    expect(solveAt(l, sc, 5)).toEqual([]);
  });
  it('protects live FK by default, layers clamped keyable offsets over it, and restores the original on unplug', () => {
    const { l, a, source, node, wire, at, sc, graph } = actor();
    a.limits = [-45, 45];
    insertKey(l, channel(a), 0, 10, 'Linear');
    insertKey(l, channel(a), 12, 22);
    const fk = node('rigTurn2', { rotation: 20 }),
      out = node('rigOut2');
    wire(source, 'rig', fk, 'rig');
    wire(source, 'layer', out, 'layer');
    wire(fk, 'rig', out, 'rig');
    expect(at(4).issues.size).toBe(0);
    expect(driven(l, channel(a), 4, sc)?.value).toBe(34);
    expect(editableAngle(l, a, sc, 4)).toBeUndefined();
    a.driver = 'Offset';
    insertKey(l, offsetKey(a), 0, 0, 'Linear');
    insertKey(l, offsetKey(a), 10, 20);
    clearNodeCache();
    expect(editableAngle(l, a, sc, 4)).toBe(offsetKey(a));
    expect(solveAt(l, sc, 4)[0].angle).toBeCloseTo(42);
    expect(solveAt(l, sc, 9)[0].angle).toBe(45);
    graph.links.pop();
    clearNodeCache();
    expect(solveAt(l, sc, 4)[0].angle).toBe(14);
    expect(l.props[channel(a)].keys).toHaveLength(2);
  });
  it('evaluates analytic IK, parent welds and timed strength with explicit zero and no double solve', () => {
    const { l, r, b, source, node, wire, at, sc } = actor();
    const m = createMagnet(r, b, 'Tip', [50, 0]);
    installMagnet(l, m);
    const time = node('rigContact2', { start: 10, end: 20, fade: 1 }),
      weld = node('rigWeld2', { mode: 'Soft', dx: 0, dy: 0 }),
      ik = node('rigIK2', { x: 0, y: 50 }),
      out = node('rigOut2', { layer: l.id });
    wire(source, 'rig', weld, 'rig');
    wire(weld, 'rig', ik, 'rig');
    wire(ik, 'rig', out, 'rig');
    wire(time, 'value', ik, 'gain');
    const original = copy(l);
    expect(at(10).issues.size).toBe(0);
    expect(at(10).values.get(ik.id)!.error).toBeCloseTo(0);
    expect(solveAt(l, sc, 9)[1].b[0]).toBeCloseTo(50);
    expect(solveAt(l, sc, 10)[1].b[1]).toBeCloseTo(50);
    expect(driven(l, magnetKey(m, 'gain'), 20, sc)?.value).toBeCloseTo(0.5);
    expect(l).toEqual(original);
  });
  it('rejects invalid geometry, zero lengths, invalid parent indices, inversions, locked or missing effectors', () => {
    const { b, r, l, node, source, wire, at } = actor(),
      m = createMagnet(r, b, 'Tip', [0, 50]);
    m.locked = true;
    installMagnet(l, m);
    const invalid = [
      node('rigLink2', { endX: 0, endY: 0 }),
      node('rigLink2', { parent: 24 }),
      node('rigJoint2', { low: 160, high: -32 }),
      node('rigIK2'),
      node('rigMagnet2', { joint: 0 }),
      node('rigMesh2', { mode: 'Silhouette' }),
      node('rigRead2', { joint: 22 }),
    ];
    for (const n of invalid) wire(source, 'rig', n, 'rig');
    expect(at(8).issues.size).toBe(invalid.length);
    expect(at(8).drivers).toEqual([]);
  });
  it('keeps graph-local pose, view and face controls separated from the source', () => {
    const { a, b, l, r, sc, node, source, wire, at } = actor();
    faceChannels(l);
    r.face = [{ bone: b.id, feature: 'Left eye', amount: 9 }];
    r.views = [
      { id: 'v', name: 'Profile', values: { [channel(a)]: 12, [faceKey]: 0 }, swaps: {}, hidden: [] },
    ];
    r.poses = [{ id: 'p', name: 'Step', values: { [channel(a)]: 44 } }];
    const view = node('rigView2'),
      pose = node('rigPose2', { gain: 0.5 }),
      face = node('rigFace2', { expression: 1, blink: 0.8 }),
      out = node('rigOut2', { layer: l.id });
    for (const [x, y] of [
      [source, view],
      [view, pose],
      [pose, face],
      [face, out],
    ])
      wire(x, 'rig', y, 'rig');
    expect(at(4).issues.size).toBe(0);
    expect(solveAt(l, sc, 4)[0].angle).toBeCloseTo(28);
    expect(driven(l, viewKey, 4, sc)?.value).toBe(1);
    expect(driven(l, blinkKey, 4, sc)?.value).toBe(0.8);
    expect(solveAt(l, sc, 4)[1].angle).toBeGreaterThan(50);
    expect(prop(l, faceKey).v).toBe(0);
  });
  it('deforms paths and image sockets with a pinned silhouette, passes cutouts rigidly, and preserves both inputs', () => {
    const { node, wire, at, l } = fixture('shape'),
      r = node('rigPreset2', { count: 2, w: 216, h: 100 }),
      ellipse = node('ellipse'),
      media = node('media', { layer: l.id }),
      mesh = node('rigMesh2', { mode: 'Silhouette', steps: 5 }),
      pin = node('rigPin2'),
      brush = node('rigWeight2', { op: 'Replace', replace: 0.2 }),
      factor = node('rigFactor2', { shape: 'Sine' }),
      fk = node('rigTurn2', { joint: 1, rotation: -45 }),
      skin = node('rigSkin2'),
      cut = node('rigCut2', { joint: 1 });
    for (const [x, y] of [
      [r, mesh],
      [mesh, pin],
      [pin, brush],
      [brush, factor],
      [factor, fk],
      [fk, skin],
      [fk, cut],
    ])
      wire(x, 'rig', y, 'rig');
    for (const target of [mesh, skin, cut]) wire(ellipse, 'geometry', target, 'geometry');
    wire(media, 'image', skin, 'image');
    const result = at(0);
    expect([...result.issues.values()]).toEqual([]);
    const read = (id: string) => result.values.get(id)!;
    expect(asRig(read(r.id).rig)?.skeleton.surfaces).toBeUndefined();
    expect(asRig(read(pin.id).rig)?.skeleton.surfaces![0].pins).toHaveLength(1);
    expect(read(brush.id).count).toBeGreaterThan(0);
    const input = objectSignal(read(ellipse.id).geometry, 'geometry')!.paths[0].points;
    expect(objectSignal(read(cut.id).geometry, 'geometry')!.paths[0].points.length).toBe(input.length);
    expect(objectSignal(read(skin.id).geometry, 'geometry')!.paths[0].points).not.toEqual(input);
    expect(asPicture(read(skin.id).image)!.parts[0].warps).toHaveLength(1);
    expect(asPicture(read(media.id).image)!.parts[0].warps).toBeUndefined();
    expect(result.images).toHaveLength(0);
  });
  it('does not mutate native curves, contacts or pins while editing a branch', () => {
    const { l, r, b, node, wire, at, source } = actor();
    r.surfaces = [makeSurface(r, [-50, -20, 100, 40], 'Grid', 5)];
    const fork = node('rigLink2', { parent: 1, endX: 10 });
    const magnet = node('rigMagnet2', { x: -30, y: 20, depth: 3, joint: 2 });
    wire(source, 'rig', fork, 'rig');
    wire(fork, 'rig', magnet, 'rig');
    const prior = copy(l);
    const result = at(0),
      signal = asRig(result.values.get(magnet.id)!.rig)!;
    expect(previewJoints(signal)).toHaveLength(3);
    expect(l).toEqual(prior);
    expect(r.bones[1]).toBe(b);
    expect(signal.skeleton.magnets![0].group).toHaveLength(3);
  });
  it('ships a moving tracing arm with an editable and removable output', () => {
    const { sc, l, at, group } = fixture();
    group.nodeGraph = recipe('tracingArm', [l], l.id, sc);
    expect(() => validateGraph(group.nodeGraph)).not.toThrow();
    expect([...at(0).issues.values()]).toEqual([]);
    expect(at(0).images[0]).not.toEqual(at(11).images[0]);
    expect(at(11).images.length).toBe(1);
  });
});

it('exposes landing ease and volume as wireable, isolated inputs; legacy settings remain linear', () => {
  const { node, wire, at, graph, l } = fixture('shape');
  const contact = node('rigContact2', { start: 0, end: 10, attack: 3, fade: 2 }),
    rig = node('rigPreset2'),
    mesh = node('rigMesh2');
  wire(rig, 'rig', mesh, 'rig');
  wire(contact, 'value', mesh, 'volume');
  for (const [f, v] of [
    [0, 0.15625],
    [1, 0.5],
    [3, 1],
    [9, 0.7407407407],
    [11, 0],
  ]) {
    const result = at(f);
    expect(result.values.get(contact.id)!.value).toBeCloseTo(v, 5);
    const s = asRig(result.values.get(mesh.id)?.rig)!.skeleton.surfaces![0];
    expect(s.volume ?? 0).toBeCloseTo(v, 5);
    expect(l.skeleton).toBeUndefined();
  }
  delete contact.values.attack;
  delete mesh.values.volume;
  graph.links.pop();
  clearNodeCache();
  expect(at(0).values.get(contact.id)!.value).toBe(1);
  expect(asRig(at(1).values.get(mesh.id)?.rig)!.skeleton.surfaces![0].volume).toBeUndefined();
  expect(() => validateGraph(graph)).not.toThrow();
});

describe('inspecting rigs through sockets', () => {
  it('follows live outputs without mistaking a joint wire for a rig connection and reports upstream failures', () => {
    const { graph, node, wire, at } = fixture();
    const root = node('rigLink2'),
      next = node('rigLink2'),
      draw = node('rigDraw2'),
      sink = node('geometryOut');
    wire(root, 'joint', next, 'endX');
    wire(next, 'rig', draw, 'rig');
    wire(draw, 'geometry', sink, 'geometry');
    expect(routeFor(graph, at(0), root, 'rig')).toBeUndefined();
    expect(routeFor(graph, at(0), next, 'rig')?.blocked).toBe(next);
    wire(root, 'rig', next, 'rig');
    next.values.endY = 54;
    clearNodeCache();
    expect(routeFor(graph, at(1), root, 'rig')?.end).toBe(sink);
    expect(routeFor(graph, at(1), root, 'rig')?.blocked).toBeUndefined();
    next.muted = true;
    clearNodeCache();
    // Bypassed rig link: the rig signal skips it and still reaches the sink.
    expect(problemSource(graph, at(2), sink)).toBeUndefined();
    expect(routeFor(graph, at(2), root, 'rig')?.end).toBe(sink);
    expect(at(2).values.get(next.id)?.rig).toBe(at(2).values.get(root.id)?.rig);
    const two = node('rigDraw2'),
      other = node('geometryOut');
    wire(root, 'rig', two, 'rig');
    wire(two, 'geometry', other, 'geometry');
    clearNodeCache();
    expect(routeFor(graph, at(3), root, 'rig')?.end).toBe(other);
  });
  it('only offers unclaimed valid members for an explicit output', () => {
    const { source, graph, node, l, at, wire } = actor();
    expect(rigDestinations(graph, at(0), [l])).toEqual([]);
    expect(rigDestinations(graph, at(1), [l], l.id)).toEqual([l]);
    const out = node('rigOut2', { layer: l.id });
    wire(source, 'rig', out, 'rig');
    clearNodeCache();
    expect(rigDestinations(graph, at(2), [l], l.id)).toEqual([]);
    expect(routeFor(graph, at(2), source, 'rig')?.end).toBe(out);
  });
  it('filters self / descendant follows, distinguishes root and tip sockets, and maps a dragged goal into its follow plane', () => {
    const { node, wire, at } = fixture(),
      bones = node('rigPreset2'),
      mag = node('rigMagnet2', { joint: 2, follow: 1 });
    wire(bones, 'rig', mag, 'rig');
    const result = at(0),
      signal = asRig(result.values.get(mag.id)?.rig)!;
    expect(probeRoles(mag)).toEqual(['joint', 'follow']);
    expect(selectable(mag, 'follow', 4, signal, 2)).toBe(false);
    expect(selectable(mag, 'follow', 2, signal, 2)).toBe(false);
    expect(selectable(mag, 'follow', 1, signal, 2)).toBe(true);
    expect(selectable(mag, 'follow', -1, signal, 2)).toBe(true);
    expect(selectable(mag, 'joint', 0, signal, 2)).toBe(false);
    const joints = previewJoints(signal),
      marks = probeMarks(signal, joints);
    const grip = probeGrip(mag, result.inputs.get(mag.id)!, marks, joints[2])!;
    expect(grip.follow?.bone.id).toBe(joints[1].bone.id);
    const { c, s } = joints[1].matrix;
    const [dx, dy] = probeDelta(grip, [0, 0], [c * 14, s * 14]);
    expect(dx).toBeCloseTo(14);
    expect(dy).toBeCloseTo(0);
  });
});
