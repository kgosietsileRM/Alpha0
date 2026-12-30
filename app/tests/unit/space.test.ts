import { buildShowcase } from '@/showcase/showcase';
import { afterEach, describe, expect, it } from 'vitest';
import { shiftLayer } from '@/commands/edit';
import {
  AnimationClip,
  Bone,
  Group,
  Mesh,
  BoxGeometry,
  Vector3,
  VectorKeyframeTrack,
  OrthographicCamera,
  InstancedMesh,
} from 'three';
import { validateDoc } from '@/engine/io';
import { spaceItems } from '@/engine/compositor';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { val } from '@/model/interpolate';
import { copy } from '@/model/math';
import { insertKey } from '@/model/tracks';
import { assets, clipAt, describe as describeAsset, instance } from '@/space/assets';
import {
  flattenCard,
  boneKey,
  entry,
  focalDistance,
  installSpace,
  layerEntry,
  shapes,
  type Entry,
} from '@/space/data';
import {
  cardProjection,
  location,
  navigation,
  orientation,
  solveIK,
  stagePose,
  workCamera,
  xyz,
} from '@/space/pose';
import { buildStage, disposeStage } from '@/space/scene';
import { starter } from '@/space/starter';
import { bakeRange, bakeTargets, restoreChannel } from '@/nodes/bake';
import { channelsFor } from '@/nodes/channels';
import { connect, validateGraph } from '@/nodes/graph';
import { recipe } from '@/nodes/recipes';
import { clearNodeCache, layerAt } from '@/nodes/runtime';
import type { GraphNode, GraphResult } from '@/nodes/types';
import { fixture } from './nodeFixture';

const sc = makeScene('Shot', 1280, 720, 24, 120);
const sample = (graph: GraphResult, n: GraphNode) => {
  const space = graph.values.get(n.id)?.space;
  if (!space || typeof space !== 'object' || space.type !== 'space')
    throw Error('No spatial output: ' + graph.issues.get(n.id));
  return space.items;
};
const pos = (list: Entry[], id: string) => location(stagePose(sc, list, 0).actors.get(id)!.pivot);
function expectPoint(a: Vector3, b: Vector3) {
  expect(a.distanceTo(b)).toBeLessThan(0.00001);
}
function actorAsset() {
  const root = new Group(),
    a = new Bone(),
    b = new Bone(),
    c = new Bone();
  a.name = 'Root';
  b.name = 'Mid';
  c.name = 'End';
  root.add(a);
  a.add(b);
  b.add(c);
  b.position.x = c.position.x = 1;
  root.add(new Mesh(new BoxGeometry(2, 2, 2)));
  const clips = [1, -1].map(
    (direction, i) =>
      new AnimationClip('clip' + i, 1, [
        new VectorKeyframeTrack('Root.position', [0, 1], [0, 0, 0, 0, 2 * direction, 0]),
      ])
  );
  const asset = describeAsset('Actor', root, clips);
  assets.set('actor', asset);
  return asset;
}
afterEach(() => {
  assets.clear();
  clearNodeCache();
});

describe('spatial scene sampling and cameras', () => {
  it('does not opt old projects into a 3D camera or synthesize data during playback', () => {
    const p = buildShowcase(),
      s = p.scenes.main,
      before = copy(s);
    expect(spaceItems(s, 48)).toEqual([]);
    expect(s).toEqual(before);
    const plaza = Object.values(p.scenes).find((x) => x.name.startsWith('03'))!;
    expect(plaza.layers.some((l) => l.type === 'camera')).toBe(true);
    validateDoc(p);
  });
  it('matches project pixels on the film plane and keeps an offset card framed when pushed back', () => {
    const back = entry(sc, 'card', { role: 'Card', keepSize: true }, { x: 120, y: 65, z: 768 });
    const front = entry(sc, 'front', { role: 'Card' }, { x: 120, y: 65 });
    const pose = stagePose(sc, [back, front], 0);
    for (const id of ['front', 'card']) {
      const a = pose.actors.get(id)!;
      const screen = a.body.localToWorld(xyz(8, 25, 0)).project(pose.camera);
      expect(screen.x).toBeCloseTo((2 * 128) / sc.w);
      expect(screen.y).toBeCloseTo(-180 / sc.h);
    }
    const cam = entry(sc, 'shot', { role: 'Camera' }, { x: 215 });
    const truck = stagePose(sc, [back, front, cam], 0);
    const delta = (id: string) => location(truck.actors.get(id)!.pivot).project(truck.camera).x;
    expect(delta('card')).toBeGreaterThan(delta('front'));
  });
  it('respects projection, zoom, shot in/out, priority, aim and view independence', () => {
    const s = makeScene(),
      a = installSpace(makeLayer('camera', 'A', '', s), s, { role: 'Camera', projection: 'Orthographic' }),
      b = installSpace(
        makeLayer('camera', 'B', '', s),
        s,
        { role: 'Camera', targetMode: 'Target' },
        { x: s.w * 0.8, y: 20 }
      );
    a.in = 30;
    a.out = 60;
    s.layers = [a, b];
    const pose = (f: number) => stagePose(s, spaceItems(s, f), f);
    expect(pose(29).shot.id).toBe(b.id);
    expect(pose(30).camera).toBeInstanceOf(OrthographicCamera);
    expect(pose(60).shot.id).toBe(b.id);
    const q = new Vector3().project(pose(62).camera);
    expect(q.x).toBeCloseTo(0);
    expect(q.y).toBeCloseTo(0);
    a.hidden = true;
    expect(pose(40).shot.id).toBe(b.id);
    expect(pose(40).camera.position.z).toBeCloseTo(focalDistance(s));
    const nav = navigation(s);
    for (const v of ['Front', 'Right', 'Top', 'Perspective', 'Back', 'Left'] as const) {
      const cam = workCamera(s, nav, v, 2);
      expect(new Vector3().project(cam).x).toBeCloseTo(0);
      expect(cam.position.equals(pose(40).camera.position)).toBe(false);
    }
  });
  it('rotates around a local pivot, propagates parenting and mixes follow/aim and copy transforms', () => {
    const ctrl = entry(sc, 'ctrl', { role: 'Control' }, { x: 200, y: 30, z: -11, rot: 90 });
    const child = entry(sc, 'child', { role: 'Block' }, { x: 12, ax: 4 });
    child.parent = 'ctrl';
    const follow = entry(
      sc,
      'follow',
      { role: 'Control', constraint: 'Follow', target: 'ctrl' },
      { weight3: 50 }
    );
    const copy = entry(sc, 'copy', { role: 'Block', constraint: 'Copy transform', target: 'ctrl' });
    const aim = entry(sc, 'aim', { role: 'Block', constraint: 'Aim', target: 'ctrl' });
    const actors = stagePose(sc, [child, follow, copy, aim, ctrl], 0).actors;
    expectPoint(location(actors.get('child')!.body), xyz(200, 38, -11));
    expectPoint(location(actors.get('follow')!.pivot), xyz(100, 15, -5.5));
    expectPoint(location(actors.get('copy')!.pivot), xyz(200, 30, -11));
    expectPoint(
      new Vector3(0, 0, -1).applyQuaternion(orientation(actors.get('aim')!.pivot)),
      xyz(200, 30, -11).normalize()
    );
  });
  it('faces a camera with an upright or full billboard and cuts cyclic parent references', () => {
    const a = entry(sc, 'a', { role: 'Card', billboard: 'Full' }),
      b = entry(sc, 'b', { role: 'Control' }),
      camera = entry(sc, 'shot', { role: 'Camera' }, { rx: 15, ry: 33 });
    a.parent = b.id;
    b.parent = a.id;
    const p = stagePose(sc, [a, b, camera], 0);
    expect(orientation(p.actors.get('a')!.pivot).angleTo(p.camera.quaternion)).toBeCloseTo(0);
    a.o.billboard = 'Upright';
    expect(orientation(stagePose(sc, [a, b, camera], 0).actors.get('a')!.pivot).x).toBeCloseTo(0);
  });
  it('builds regular editable, round-trippable scenes and rejects malformed spatial roles', () => {
    const p = newProject(),
      shot = starter(sc, 'Plaza', 'Orbit plaza');
    p.scenes[shot.id] = shot;
    expect(shot.layers.filter((l) => l.space?.role === 'Block').length).toBeGreaterThan(12);
    expect(shot.layers[0].props.x.keys).toHaveLength(2);
    validateDoc(copy(p));
    Object.assign(shot.layers[0].space!, { role: 'No such type' });
    expect(() => validateDoc(p)).toThrow(/spatial/);
  });
  it('builds all blocking primitives without a document or a GPU and releases frame resources', () => {
    const list = shapes.map((shape, i) => entry(sc, 's' + i, { role: 'Block', shape }));
    const world = buildStage(sc, list, 0, () => undefined, 'Lit');
    expect(world.drawables.size).toBe(shapes.length);
    for (const mesh of world.meshes) expect(mesh.geometry.attributes.position.count).toBeGreaterThan(0);
    expect(world.resources.size).toBeGreaterThan(8);
    disposeStage(world);
    expect(world.resources.size).toBe(0);
  });
});

describe('independent skeletal instances, control rigs and inverse kinematics', () => {
  it('solves reachable, singular and unreachable two-link poses with either pole', () => {
    for (const side of [-1, 1]) {
      const a = new Bone(),
        b = new Bone(),
        c = new Bone();
      a.add(b);
      b.add(c);
      b.position.x = c.position.x = 5;
      solveIK(a, b, c, new Vector3(6, 0, 0), new Vector3(0, side, 0));
      expectPoint(location(b), new Vector3(3, 4 * side, 0));
      expectPoint(location(c), new Vector3(6, 0, 0));
      solveIK(a, b, c, new Vector3(23, 0, 0));
      expect(location(c).length()).toBeCloseTo(10);
      solveIK(a, b, c, new Vector3());
      expect(location(c).length()).toBeLessThan(0.001);
    }
  });
  it('animates two timeline joints and their attached prop without editing rest transforms', () => {
    const a = entry(sc, 'a', { role: 'Joint', ikTarget: 'goal', pole: 'pole' }, { tip: 100 }),
      b = entry(sc, 'b', { role: 'Joint' }, { x: 100, tip: 100 }),
      c = entry(sc, 'c', { role: 'Block' }, { x: 100 });
    b.parent = 'a';
    c.parent = 'b';
    const goal = entry(sc, 'goal', { role: 'Control' }, { x: 115, y: 74, z: 22 });
    const list = [c, b, a, goal, entry(sc, 'pole', { role: 'Control' }, { y: -100 })],
      before = copy(list);
    expectPoint(pos(list, 'c'), xyz(115, 74, 22));
    expect(list).toEqual(before);
    a.v.ikMix = 0;
    expectPoint(pos(list, 'c'), xyz(200, 0, 0));
  });
  it('samples two clips by absolute seconds, blends and layers FK without mutating the skeleton', () => {
    const asset = actorAsset();
    expect(asset.parents).toEqual([-1, 0, 1]);
    expect(clipAt(-0.1, 1, 'Loop')).toBeCloseTo(0.9);
    expect(clipAt(1.2, 1, 'Ping-pong')).toBeCloseTo(0.8);
    expect(clipAt(1.3, 1, 'Once')).toBe(1);
    const e = entry(
      sc,
      'rig',
      { role: 'Model', clip: 0, clipB: 1 },
      { clipTime: 0.5, clipBlend: 25, modelSize: 2, [boneKey(1, 'rot')]: 90 }
    );
    const posed = instance(asset, e);
    expectPoint(location(posed.bones[2]), new Vector3(1, -0.5, 0));
    expect(asset.root.getObjectByName('Root')!.position.y).toBe(0);
    e.v.clipTime = 0.25;
    const seek = instance(asset, e);
    expect(location(seek.bones[0]).y).toBeCloseTo(0.25);
    expect(location(posed.bones[0]).y).toBeCloseTo(0.5);
  });
  it('binds a prop in pixel units to a scaled imported end bone and solves IK from controls', () => {
    actorAsset();
    const e = entry(
      sc,
      'rig',
      { role: 'Model', chains: [{ end: 2, target: 'goal', pole: 'pole' }] },
      { modelSize: 200 }
    );
    e.src = 'actor';
    const c = entry(sc, 'c', { role: 'Block', socket: 2 }, { x: 4 });
    c.parent = 'rig';
    const p = stagePose(
      sc,
      [
        c,
        e,
        entry(sc, 'goal', { role: 'Control' }, { x: 150, y: 25 }),
        entry(sc, 'pole', { role: 'Control' }, { z: 100 }),
      ],
      1
    );
    const hand = location(p.actors.get('rig')!.bones[2]);
    expectPoint(hand, xyz(150, 25, 0));
    expect(location(p.actors.get('c')!.pivot).distanceTo(hand)).toBeCloseTo(4);
  });
});

describe('3D nodes: recipes, signal types, sampling and bake', () => {
  it('wires surfaces only into compatible inputs, and renders procedural objects through the image compositor', () => {
    const { node, wire, graph, at } = fixture(),
      mat = node('material3D', { color: '#1166cc', metal: 44 }),
      obj = node('object3D', { shape: 'Box' }),
      lamp = node('light3D'),
      render = node('render3D', { route: 'Image only' }),
      output = node('imageOut');
    expect(connect(graph, { from: mat.id, output: 'surface', to: render.id, input: 'space' })).toMatch(
      /surface/
    );
    wire(mat, 'surface', obj, 'surface');
    wire(obj, 'space', render, 'space');
    wire(lamp, 'space', render, 'lights');
    wire(render, 'image', output, 'image');
    validateGraph(graph);
    const r = at(31);
    expect(r.issues.size).toBe(0);
    expect(r.images).toHaveLength(1);
    expect(r.images[0].parts[0].space!.items.find((o) => o.o.role === 'Block')).toMatchObject({
      color: '#1166cc',
      v: { metal: 44 },
    });
  });
  it('keeps material texture signals and card artwork non-destructive and correctly routes their sources', () => {
    const { l, node, wire, at } = fixture(),
      source = node('ref', { layer: l.id }),
      card = node('image3D'),
      render = node('render3D');
    wire(source, 'image', card, 'image');
    wire(card, 'space', render, 'space');
    const r = at(15);
    expect(r.replaceImage.has(l.id)).toBe(true);
    expect(r.images[0].parts[0].space?.items[0].texture?.parts[0].id).toBe(l.id);
  });
  it('replays seeded transforms and instanced waves on seeks, caps extreme counts and groups draw calls', () => {
    const { node, wire, at, sc } = fixture();
    const seed = node('object3D'),
      scatter = node('scatter3D', { count: 1e6, seed: 8 }),
      motion = node('animate3D');
    wire(seed, 'space', scatter, 'space');
    wire(scatter, 'space', motion, 'space');
    const list = sample(at(15), motion);
    expect(list).toHaveLength(512);
    expect(new Set(list.map((i) => i.id)).size).toBe(512);
    expect(sample(at(20), motion)[0].v.y).not.toBe(list[0].v.y);
    clearNodeCache();
    expect(sample(at(15), motion)).toEqual(list);
    const stage = buildStage(sc, list, 15, () => undefined, 'Solid');
    expect(stage.batches[0].group).toBeInstanceOf(InstancedMesh);
    expect(stage.batches[0].group.count).toBe(512);
    disposeStage(stage);
    scatter.values.seed = 11;
    clearNodeCache();
    expect(sample(at(15), motion)[1].v).not.toEqual(list[1].v);
  });
  it('computes grid, radial and editable path placement, and exposes per-instance local coordinates', () => {
    const { node, wire, at } = fixture();
    const obj = node('object3D'),
      grid = node('grid3D', { nx: 3, ny: 2, nz: 2, dx: 20, dy: 20, dz: 20 }),
      ring = node('radial3D', { count: 4, radius: 100, plane: 'XZ' }),
      path = node('path3D', { count: 4 }),
      shape = node('polygon', { sides: 4, radius: 100 }),
      measure = node('measure3D', { index: 1 });
    for (const dst of [grid, ring, path]) wire(obj, 'space', dst, 'space');
    wire(shape, 'geometry', path, 'geometry');
    wire(ring, 'space', measure, 'space');
    const r = at(6);
    expect(sample(r, grid)).toHaveLength(12);
    expect(sample(r, grid)[0].v).toMatchObject({ x: -20, y: -10, z: -10 });
    expect(r.values.get(measure.id)).toMatchObject({ z: 100, count: 4 });
    expect(sample(r, path)).toHaveLength(4);
  });
  it('drives a camera through a shared value, bakes the lens and discrete projection, then restores the source', () => {
    const { sc, l, node, wire, at, group } = fixture('camera');
    installSpace(l, sc, { role: 'Camera' });
    insertKey(l, 'lens', 0, 40, 'Linear');
    insertKey(l, 'lens', 24, 60, 'Linear');
    const get = node('get3D', { layer: l.id, key: 'lens' }),
      set = node('set3D', { layer: l.id, key: 'lens', mode: 'Add' });
    wire(get, 'value', set, 'value');
    node('set3D', { layer: l.id, key: 'nodeProjection', value: 1 });
    expect(at(12).issues.size).toBe(0);
    expect(val(l, 'lens', 12, sc)).toBe(100);
    expect(layerAt(l, sc, 12).space!.projection).toBe('Orthographic');
    expect(l.space!.projection).toBeUndefined();
    expect(bakeRange(sc, bakeTargets(sc, group, 12), 11, 13)).toBe(6);
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(layerAt(l, sc, 12).space!.projection).toBe('Orthographic');
    expect(val(l, 'lens', 12, sc)).toBe(100);
    restoreChannel(l, 'lens');
    expect(val(l, 'lens', 12, sc)).toBe(50);
  });
  it('reads, writes and bakes FK on an imported skeleton that never had a bone channel', () => {
    actorAsset();
    const { sc, l, node, at, group } = fixture('model');
    l.src = 'actor';
    installSpace(l, sc, { role: 'Model' });
    const read = node('readBone', { layer: l.id, bone: 1, axis: 'Roll Z' });
    node('writeBone', { layer: l.id, bone: 1, axis: 'Roll Z', value: 31 });
    const k = boneKey(1, 'rot');
    expect(at(6).values.get(read.id)?.value).toBe(0);
    expect(spaceItems(sc, 6)[0].v[k]).toBe(31);
    expect(bakeRange(sc, bakeTargets(sc, group, 6), 6, 8)).toBe(3);
    expect(l.props[k].keys[1].v).toBe(31);
    expect(channelsFor(l).map((c) => c[0])).toEqual(
      expect.arrayContaining(['clipBlend', 'modelSize', 'rough', 'ikMix', k])
    );
  });
  it('merges a controller, a parented prop, camera cuts and a lens override without changing earlier signals', () => {
    const { node, wire, at } = fixture();
    const ctrl = node('control3D', { x: 150 }),
      mesh = node('object3D', { x: 50 }),
      parent = node('parent3D'),
      a = node('camera3D'),
      b = node('camera3D', { lens: 65 }),
      cut = node('cut3D', { cut: 10 }),
      lens = node('lens3D', { lens: 80 });
    wire(ctrl, 'space', parent, 'parent');
    wire(mesh, 'space', parent, 'space');
    wire(a, 'space', cut, 'a');
    wire(b, 'space', cut, 'b');
    wire(cut, 'space', lens, 'space');
    expect(pos(sample(at(9), parent), mesh.id).x).toBe(200);
    expect(sample(at(9), cut)[0].id).toBe(a.id);
    expect(sample(at(10), cut)[0].v.lens).toBe(65);
    expect(sample(at(10), lens)[0].v.lens).toBe(80);
  });
  it('round-trips all five spatial recipes with empty membership and renders them at arbitrary frames', () => {
    for (const kind of ['rig3', 'orrery', 'blocks3', 'cables3', 'woods3'] as const) {
      const { group, sc, at } = fixture();
      group.nodeGraph = copy(recipe(kind, [], '', sc));
      validateGraph(group.nodeGraph);
      const r = at(14);
      expect(r.issues.size, kind).toBe(0);
      const list = r.images[0].parts[0].space!.items;
      expect(list.length).toBeGreaterThan(2);
      const pose = stagePose(sc, list, 14);
      for (const a of pose.actors.values())
        expect(a.pivot.matrixWorld.elements.every(Number.isFinite)).toBe(true);
    }
  });
  it('samples the layer clip clock from its in-point, speed, offset and mix', () => {
    const { l, sc } = fixture('model');
    installSpace(l, sc, { role: 'Model' }, { clipRate: -2, clipOffset: 3, clipBlend: 33 });
    l.in = 24;
    expect(layerEntry(l, sc, 36, (k) => val(l, k, 36, sc)).v).toMatchObject({ clipTime: 2, clipBlend: 33 });
  });
});

describe('spatial editing and compositing boundaries', () => {
  it('restores a parked depth curve after converting a legacy layer, spacing it twice and moving the clip', () => {
    const p = buildShowcase(),
      s = p.scenes.main,
      art = s.layers.find((l) => l.type === 'comp')!;
    insertKey(art, 'z', 4, 16, 'Linear');
    insertKey(art, 'z', 34, 34, 'Linear');
    installSpace(art, s, { role: 'Card', keepSize: true }, { z: 238 });
    art.props.z.keys = [];
    installSpace(art, s, { role: 'Card', keepSize: true }, { z: 73 });
    shiftLayer(art, 5);
    validateDoc(copy(p));
    flattenCard(art);
    expect(art.space).toBeUndefined();
    expect(art.props.z.keys.map((k) => [k.f, k.v])).toEqual([
      [9, 16],
      [39, 34],
    ]);
  });
  it('maps pen points to a moving, tilted card in both camera projections', () => {
    for (const projection of ['Perspective', 'Orthographic'] as const) {
      const items = [
        entry(
          sc,
          'a',
          { role: 'Card', keepSize: true },
          { rx: 23, ry: -32, rot: 9, x: 120, y: 52, z: 400, ax: -35 }
        ),
        entry(
          sc,
          'lens',
          { role: 'Camera', projection, targetMode: 'Target' },
          { x: 200, y: 100, zoom: 115 }
        ),
      ];
      const pose = stagePose(sc, items, 16),
        mapping = cardProjection(sc, pose, 'a')!;
      for (const [x, y] of [
        [8, 23],
        [0, 0],
        [87, -132],
        [-315, 126],
      ]) {
        const pt = pose.actors.get('a')!.body.localToWorld(xyz(x, y)).project(pose.camera);
        const expected = [((1 + pt.x) * sc.w) / 2, ((1 - pt.y) * sc.h) / 2];
        const projected = mapping.screen(x, y);
        expect(projected[0]).toBeCloseTo(expected[0], 6);
        expect(projected[1]).toBeCloseTo(expected[1], 6);
        const recovered = mapping.local(...projected);
        expect(recovered[0]).toBeCloseTo(x, 6);
        expect(recovered[1]).toBeCloseTo(y, 6);
      }
    }
  });
  it('keeps skinned sockets and their prop materials independent on opposite sides of a flat layer', () => {
    actorAsset();
    const skin = entry(sc, 'actor', { role: 'Model', clip: 0 }, { modelSize: 100, clipTime: 0.5 });
    skin.src = 'actor';
    const prop = entry(sc, 'prop', { role: 'Block', shape: 'Box', socket: 2 }, { x: 8 }, '#3264ac');
    prop.parent = 'actor';
    const stage = buildStage(sc, [skin, prop], 24, () => undefined, 'Lit');
    const model = stage.actors.get('actor')!,
      held = stage.actors.get('prop')!;
    expect(location(held.pivot).distanceTo(location(model.bones[2]))).toBeCloseTo(8);
    expect(model.model!.getObjectById(held.pivot.id)).toBeUndefined();
    expect(stage.meshes.map((o) => o.userData.kineticID)).toEqual(['actor', 'prop']);
    disposeStage(stage);
  });
  it('installs angled lights and samples shadow switches from a graph without touching source flags', () => {
    const { l, sc, node, at } = fixture('light');
    installSpace(l, sc, { role: 'Light', light: 'Directional', targetMode: 'Target' });
    expect(l.props.x.v).toBeLessThan(sc.w / 2);
    expect(l.props.y.v).toBeLessThan(0);
    const read = node('get3D', { layer: l.id, key: 'nodeCast3' });
    node('set3D', { layer: l.id, key: 'nodeCast3', value: 0.35 });
    expect(at(11).values.get(read.id)!.value).toBe(1);
    expect(layerAt(l, sc, 11).space!.cast).toBe(false);
    expect(l.space!.cast).toBeUndefined();
  });
  it('samples clip transport, freeze and reverse before applying model speed and offset', () => {
    const s = makeScene('Clips', 800, 600, 24, 120);
    const m = installSpace(
      makeLayer('model', 'Model', 'actor', s),
      s,
      { role: 'Model' },
      { clipRate: 0.5, clipOffset: 1 }
    );
    m.in = 24;
    m.rate = 2;
    m.offset = 8;
    s.layers.push(m);
    expect(spaceItems(s, 44)[0].v.clipTime).toBeCloseTo(2);
    m.freeze = 24;
    expect(spaceItems(s, 45)[0].v.clipTime).toBeCloseTo(1.5);
    m.reverse = true;
    expect(spaceItems(s, 46)[0].v.clipTime).toBeCloseTo(1 + 71 / 48);
  });
});
