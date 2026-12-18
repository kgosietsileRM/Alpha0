import { afterEach, describe, it, expect } from 'vitest';
import { AnimationClip, Bone, BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { copy } from '@/model/math';
import { insertKey } from '@/model/tracks';
import { rawValue } from '@/model/interpolate';
import { outputRange, shotWindow, outputSize, outputShot } from '@/engine/outputRange';
import { validateDoc } from '@/engine/io';
import { assets, describe as describe3 } from '@/space/assets';
import { entry, layerEntry, installSpace, flattenCard, validateSpace, type Entry } from '@/space/data';
import {
  activeShot,
  arcKeys,
  cameraFraming,
  depthPreview,
  fitNav,
  lightRig,
  objectTree,
  planDepth,
  poseEdits,
  rootSelection,
  takePose,
} from '@/space/editing';
import { motionTrail, guardTrailAxis } from '@/space/trails';
import { starter } from '@/space/starter';
import { stagePose, xyz } from '@/space/pose';
import { buildStage, disposeStage } from '@/space/scene';
import { linkIssue, linked, linkStage, previewLink, stageAt, withStageLinks } from '@/space/stageLink';
import { members, validateGraph } from '@/nodes/graph';
import { recipes } from '@/nodes/recipes';
import { clearNodeCache, sceneFrame } from '@/nodes/runtime';
import { indexChoices } from '@/nodes/spatialChoices';
import { buildSpatialGraph, eligibleSources, fromLayers, spatialPresets } from '@/nodes/spatialBuilder';
import type { GraphNode, GraphResult } from '@/nodes/types';
import { foregroundPass, spaceItems } from '@/engine/compositor';
import { cardHeight, WIDTH } from '@/nodes/layout';
import { fixture } from './nodeFixture';

const shot = () => makeScene('Shot', 1280, 720, 24, 144);
function sample(r: GraphResult, n: GraphNode) {
  const data = r.values.get(n.id)?.space;
  if (!data || typeof data !== 'object' || data.type !== 'space')
    throw Error(r.issues.get(n.id) || 'No 3D branch');
  return data.items;
}
function makeAsset() {
  const root = new Group(),
    mat = new MeshStandardMaterial({ color: '#ffc773', roughness: 0.2 });
  mat.name = 'Shell';
  const m = new Mesh(new BoxGeometry(1, 1, 1), mat);
  root.add(m);
  for (const name of ['Root', 'Hand.L', 'Hand.R', 'LeftLeg', 'RightLeg']) {
    const bone = new Bone();
    bone.name = name;
    root.add(bone);
  }
  const asset = describe3('Figure', root, [
    new AnimationClip('Walk', 1, []),
    new AnimationClip('Rest', 2, []),
  ]);
  assets.set('hero', asset);
  return asset;
}
afterEach(() => {
  assets.clear();
  clearNodeCache();
});

describe('Scene tools and motion authoring', () => {
  it('keeps depth distribution endpoints, order and original artwork independent of the draft', () => {
    expect(planDepth(4, 25, 90, 'Near')).toEqual([25, 55, 145, 295]);
    expect(planDepth(4, 25, 90, 'Far', true)).toEqual([295, 265, 175, 25]);
    expect(planDepth(1, 100, 40, 'Even', true)).toEqual([100]);
    const sc = shot(),
      l = makeLayer('image', 'Ink', '', sc);
    sc.layers.push(l);
    insertKey(l, 'z', 7, 22);
    const before = copy(sc),
      draft = depthPreview(sc, [{ id: l.id, z: 419 }], true, true, 35, 80);
    expect(sc).toEqual(before);
    expect(draft.layers[0].props.x.v).toBe(675);
    expect(draft.layers[1].space).toMatchObject({ billboard: 'Full', keepSize: true });
    expect(draft.layers[1].props.z).toEqual({ v: 419, keys: [] });
    flattenCard(draft.layers[1]);
    expect(draft.layers[1].props.z).toEqual(l.props.z);
  });
  it('walks each object once even if a parent is folded, missing or cyclic', () => {
    const sc = shot(),
      root = makeLayer('null', 'Controller', '', sc),
      b = makeLayer('model', 'Pillar', '', sc),
      c = makeLayer('null', 'Pivot', '', sc),
      d = makeLayer('null', 'Tip', '', sc);
    installSpace(b, sc, { role: 'Block', shape: 'Cylinder' });
    b.parent = root.id;
    c.parent = d.id;
    d.parent = c.id;
    sc.layers.push(root, b, c, d);
    expect(objectTree(sc, 'All objects', '', []).map((x) => x.layer.id)).toEqual([root.id, b.id, c.id, d.id]);
    expect(objectTree(sc, 'All objects', '', [root.id]).map((x) => x.layer.name)).not.toContain('Pillar');
    expect(objectTree(sc, '3D & cards', 'cylinder', [root.id])).toMatchObject([{ layer: b, depth: 0 }]);
    expect(rootSelection(sc.layers, [root.id, b.id])).toEqual([root]);
  });
  it('reuses just the managed lights, honors locks and can restore the original environment', () => {
    const sc = starter(shot(), 'Stage', 'Studio');
    const userLight = sc.layers.find((l) => l.type === 'light')!,
      locked = sc.layers.filter((l) => l.type === 'light')[1];
    locked.lock = true;
    const first = lightRig(sc, 'Softbox', true, true, 12, 1),
      len = sc.layers.length;
    expect(first).toHaveLength(4);
    expect(userLight.hidden).toBe(true);
    expect(locked.hidden).not.toBe(true);
    const last = lightRig(sc, 'Neon split', true, true, 26, 1.25);
    expect(last.map((l) => l.id)).toEqual(first.map((l) => l.id));
    expect(sc.layers).toHaveLength(len);
    expect(last[0].props.power3.v).toBeCloseTo(3.25);
    lightRig(sc, 'Golden hour', false, true, 2, 0.5);
    expect(last[3].hidden).toBe(true);
    const original = sc.layers.find((l) => l.space?.role === 'World' && !l.hidden)!;
    expect(original.space?.lighting).toBeUndefined();
    sc.layers.forEach(validateSpace);
  });
  it('frames a two-link starter with a real moving control, focus reference and pole', () => {
    const sc = starter(shot(), 'Rig', 'Signal arm');
    const target = sc.layers.find((l) => l.name === 'Signal · Target')!;
    const joint = sc.layers.find((l) => l.space?.ikTarget === target.id)!;
    expect(sc.layers.find((l) => l.space?.role === 'Camera')!.space?.focusTarget).toBe(target.id);
    expect(target.props.x.keys.length).toBeGreaterThan(2);
    expect(sc.layers.find((l) => l.id === joint.space?.pole)?.space?.role).toBe('Control');
    expect(sc.layers.filter((l) => l.space?.role === 'Joint' && l.parent === joint.id)).toHaveLength(1);
  });
  it('writes a precise circular arc and keeps keys and easing outside the move', () => {
    const sc = shot(),
      c = installSpace(makeLayer('camera', 'A', '', sc), sc, { role: 'Camera' });
    insertKey(c, 'x', 0, 10, 'Hold');
    insertKey(c, 'z', 30, 2);
    insertKey(c, 'y', 143, -17);
    arcKeys(c, 10, 70, { x: 640, z: 0 }, { x: 640, y: 300, z: -900 }, 90, 120, true);
    expect(c.props.x.keys[0]).toMatchObject({ f: 0, v: 10, e: 'Hold' });
    expect(c.props.y.keys.at(-1)).toMatchObject({ f: 143, v: -17 });
    expect(rawValue(c.props.x, 70)).toBe(1540);
    expect(rawValue(c.props.y, 70)).toBe(420);
    for (const p of c.props.z.keys) {
      expect(Math.hypot(rawValue(c.props.x, p.f) - 640, p.v)).toBeCloseTo(900, 3);
    }
  });
  it('samples bounded key trails and keeps neighboring frames fixed when dragging a new axis', () => {
    const sc = shot(),
      obj = installSpace(makeLayer('model', 'Box', '', sc), sc, { role: 'Block' });
    [0, 40, 75].forEach((f) => insertKey(obj, 'x', f, 640 + f, 'Linear'));
    const path = motionTrail(sc, obj),
      marks = path.filter((p) => p.key);
    expect(marks.map((p) => p.f)).toEqual([0, 40, 75]);
    expect(marks[1].point.distanceTo(new Vector3(40, 0, 0))).toBeCloseTo(0);
    guardTrailAxis(obj, 'y', 40, 360);
    insertKey(obj, 'y', 40, 92);
    expect(obj.props.y.keys.map((k) => k.v)).toEqual([360, 92, 360]);
    for (let i = 0; i < 140; i++) insertKey(obj, 'x', i, 640 + i);
    expect(motionTrail(sc, obj).length).toBeLessThan(70);
    obj.parent = 'controller';
    expect(motionTrail(sc, obj)).toEqual([]);
  });
  it('uses the projected optical depth even for an off-axis subject without changing the stored focus', () => {
    const sc = shot(),
      c = entry(sc, 'cam', { role: 'Camera', focusTarget: 'prop' }, { focusBias: -7, z: -800, focus: 100 }),
      e = entry(sc, 'prop', { role: 'Block' }, { x: 300, y: -100, z: 200 });
    expect(stagePose(sc, [c, e], 5).shot.v.focus).toBeCloseTo(993);
    expect(c.v.focus).toBe(100);
  });
  it('splits an underlying shot on higher camera inserts and skips hidden, disabled and guide shots for export', () => {
    const sc = shot(),
      add = (name: string, a: number, b: number) => {
        const l = installSpace(makeLayer('camera', name, '', sc), sc, { role: 'Camera' });
        l.in = a;
        l.out = b;
        sc.layers.unshift(l);
        return l;
      };
    const master = add('Base', 0, 144);
    add('Insert', 20, 30);
    add('Alt', 60, 75);
    add('Muted', 51, 55).hidden = true;
    add('Guide', 31, 34).guide = true;
    const folder = makeLayer('group', 'Folder', '', sc);
    folder.hidden = true;
    sc.layers.push(folder);
    add('Invisible', 80, 90).folder = folder.id;
    expect(activeShot(sc, 27)?.name).toBe('Insert');
    expect(activeShot(sc, 40)).toBe(master);
    expect(shotWindow(sc, 30)).toEqual([30, 60]);
    expect(shotWindow(sc, 0)).toEqual([0, 20]);
    expect(outputRange(sc, 74, 'shot')).toEqual([60, 75]);
    expect(shotWindow(sc, 75)).toEqual([75, 144]);
    expect(shotWindow(sc, 32)).toEqual([30, 60]);
  });
  it('keeps inclusive custom last frames, work areas and even-sized video targets distinct', () => {
    const sc = shot();
    sc.work = [33, 105];
    sc.w = 641;
    sc.h = 399;
    expect(outputRange(sc, 40, 'work')).toEqual([33, 105]);
    expect(outputRange(sc, 40, 'custom', 8, 8)).toEqual([8, 9]);
    expect(outputRange(sc, 40, 'all')).toEqual([0, 144]);
    expect(outputRange(sc, 40, 'custom', -1, 180)).toEqual([0, 144]);
    expect(outputSize(sc, 1, true)).toEqual([642, 400]);
    expect(outputSize(sc, 1, false)).toEqual([641, 399]);
  });
});

describe('Imported materials, FK and rig links', () => {
  it('saves FK only, swaps both suffix and word-based pairs, and resets later offsets', () => {
    const sc = shot(),
      l = makeLayer('model', 'Hero', 'hero', sc),
      asset = makeAsset();
    for (const [axis, value] of Object.entries({
      bone1_rot: 51,
      bone3_x: 3,
      bone1_rx: -20,
      x: 888,
      clipBlend: 87,
    }))
      insertKey(l, axis, 0, value);
    const pose = takePose(' Wave ', l, (k) => rawValue(l.props[k], 0));
    insertKey(l, 'bone2_y', 3, -2);
    expect(pose).toEqual({ name: 'Wave', offsets: { bone1_rot: 51, bone3_x: 3, bone1_rx: -20 } });
    expect(poseEdits(l, asset, pose, true)).toMatchObject({
      bone1_rot: 0,
      bone2_rot: -51,
      bone2_rx: -20,
      bone4_x: -3,
      bone2_y: 0,
    });
  });
  it('uses per-instance maps for a skinned source and leaves the shared source material untouched', () => {
    const sc = shot(),
      asset = makeAsset();
    const first = entry(sc, 'first', {
        role: 'Model',
        slots: { 0: { color: '#1a73f1', metal: 60, rough: 80, glow: 85 } },
      }),
      second = entry(sc, 'second', { role: 'Model', slots: { 0: { mute: true } } });
    first.src = second.src = 'hero';
    const painted = buildStage(sc, [first, second], 0, () => undefined, 'Lit');
    const mats = painted.meshes.map((m) => m.material as MeshStandardMaterial);
    expect(mats[0].color.getHexString()).toBe('1a73f1');
    expect(mats[0].metalness).toBeCloseTo(0.6);
    expect(mats[0].emissiveIntensity).toBeCloseTo(0.85);
    expect(mats[1].visible).toBe(false);
    expect(asset.surfaces[0].visible).toBe(true);
    expect((asset.surfaces[0] as MeshStandardMaterial).color.getHexString()).toBe('ffc773');
    disposeStage(painted);
  });
  it('rejects forged poses, slot colors, focus identifiers and unsupported shadow sizes on load', () => {
    const p = newProject(),
      sc = p.scenes.main,
      l = installSpace(makeLayer('model', 'Hero', '', sc), sc, {
        role: 'Model',
        poses: [{ name: 'Ground', offsets: { bone0_x: 5 } }],
        slots: { 0: { color: '#3456ab' } },
      });
    sc.layers.push(l);
    sc.space = { shadowSize: 2048 };
    validateDoc(p);
    l.space!.slots![0].color = 'invalid';
    expect(() => validateDoc(p)).toThrow();
    delete l.space!.slots;
    l.space!.poses![0].offsets.ty = 100;
    expect(() => validateDoc(p)).toThrow();
    delete l.space!.poses;
    l.space!.focusTarget = 'a/b';
    expect(() => validateDoc(p)).toThrow();
    delete l.space!.focusTarget;
    Object.assign(sc.space, { shadowSize: 8000 });
    expect(() => validateDoc(p)).toThrow();
  });
  it('resolves named bone, pose, slot and clip controls without rewriting numeric ports', () => {
    makeAsset();
    const { node, wire, at, sc, l, graph } = fixture('model');
    l.src = 'hero';
    installSpace(l, sc, { role: 'Model', poses: [{ name: 'Shift', offsets: { bone1_x: 20 } }] });
    const src = node('member3D', { layer: l.id }),
      slot = node('slot3D'),
      mat = node('material3D', { color: '#12cd87' }),
      clip = node('clip3D'),
      p = node('pose3D', { influence: 25, mirror: 'Mirror X' }),
      fk = node('fk3D');
    wire(src, 'space', slot, 'space');
    wire(mat, 'surface', slot, 'surface');
    wire(slot, 'space', clip, 'space');
    wire(clip, 'space', p, 'space');
    wire(p, 'space', fk, 'space');
    validateGraph(graph);
    const snap = copy(graph),
      r = at(23);
    expect(indexChoices(slot, 'slot', r.inputs.get(slot.id))?.[0].label).toContain('Shell');
    expect(indexChoices(clip, 'a', r.inputs.get(clip.id))?.map((v) => v.index)).toEqual([-1, 0, 1]);
    expect(indexChoices(p, 'pose', r.inputs.get(p.id))?.[0].label).toContain('Shift');
    expect(indexChoices(fk, 'bone', r.inputs.get(fk.id))?.[1].label).toContain('Hand.L');
    const result = sample(r, fk)[0];
    expect(result.v.bone2_x).toBe(-5);
    expect(result.o.slots?.[0].color).toBe('#12cd87');
    expect(l.space?.slots).toBeUndefined();
    expect(graph).toEqual(snap);
  });
  it('preserves the original wired rig between cuts and brings in off-branch subjects without drawing them', () => {
    const sc = shot();
    const cam = entry(sc, 'timeline', { role: 'Camera', focusTarget: 'tracking' }, { z: -500 }),
      t = entry(sc, 'tracking', { role: 'Block' }, { z: 180 }),
      a = entry(sc, 'node', { role: 'Camera' }),
      b = entry(sc, 'wireLight', { role: 'Light' }),
      light = entry(sc, 'studio', { role: 'Light' });
    const set = { type: 'space' as const, items: [a, b] };
    expect(withStageLinks(set, [cam, t, light])).toBe(set.items);
    const partial = withStageLinks({ ...set, stage: 'Timeline camera' }, [cam, t, light]);
    expect(partial.find((e) => e.id === 'tracking')?.hidden).toBe(true);
    expect(partial).not.toContain(light);
    expect(stagePose(sc, partial, 0).shot.v.focus).toBe(680);
    const all = withStageLinks({ ...set, stage: 'Timeline rig' }, [cam, t, light]);
    expect(all.filter((e) => !e.hidden).map((e) => e.id)).toEqual(['timeline', 'studio']);
    cam.hidden = true;
    expect(stagePose(sc, withStageLinks({ ...set, stage: 'Timeline rig' }, [cam, t, light]), 5).shot.id).toBe(
      'node'
    );
    expect(a.hidden).toBeUndefined();
    expect(b.hidden).toBeUndefined();
  });
});

describe('3D builder and spatial signals', () => {
  it('packs 48 editable sources in a four-way tree without altering artwork tracks or source order', () => {
    const sc = shot(),
      art = Array.from({ length: 48 }, (_, i) => makeLayer('image', 'Plate ' + i, '', sc));
    sc.layers.push(...art);
    const owner = buildSpatialGraph(sc, 'planes', art, 'Set', 'Unlit');
    validateGraph(owner.nodeGraph);
    expect(members(sc, owner.id)).toEqual(art);
    expect(
      eligibleSources(
        sc,
        art.map((a) => a.id)
      )
    ).toEqual([]);
    const data = sceneFrame(sc, 12).graphs.get(owner.id)!;
    expect(data.issues.size).toBe(0);
    const set = data.images[0].parts[0].space!;
    expect(set.mode).toBe('Unlit');
    const cards = set.items.filter((e) => e.o.role === 'Card');
    expect(cards).toHaveLength(48);
    expect(cards[0].id).toBe(art[0].id);
    expect(cards.at(-1)?.v.z).toBe(47 * Math.round(sc.w * 0.24));
    expect(art.every((l) => !l.space && !l.props.z)).toBe(true);
    expect(() => fromLayers(sc, [...art, art[0]], 'selection')).toThrow();
  });
  it('does not accept locked, guide, audio or already-owned layers as graph members', () => {
    const sc = shot(),
      a = makeLayer('image', 'A', '', sc),
      b = makeLayer('shape', 'B', '', sc);
    a.lock = true;
    sc.layers.push(a, b, makeLayer('guide', 'Guide', '', sc), makeLayer('audio', 'Score', '', sc));
    expect(
      eligibleSources(
        sc,
        sc.layers.map((l) => l.id)
      )
    ).toEqual([b]);
    const g = buildSpatialGraph(sc, 'selection', [b], '', 'Scene settings');
    validateGraph(g.nodeGraph);
    const out = sceneFrame(sc, 5).graphs.get(g.id)!;
    expect(out.images[0].parts[0].space?.stage).toBe('Timeline rig');
    expect(out.replaceImage.has(b.id)).toBe(true);
  });
  it('instantiates a block around a moving orbit camera without copying the source layer', () => {
    const sc = shot(),
      a = installSpace(makeLayer('model', 'Rock', '', sc), sc, { role: 'Block', shape: 'Sphere' });
    sc.layers.push(a);
    const g = buildSpatialGraph(sc, 'ring', [a], 'Carousel', 'Solid');
    validateGraph(g.nodeGraph);
    const output = sceneFrame(sc, 24).graphs.get(g.id)!.images[0].parts[0].space!;
    expect(output.items.filter((e) => e.layer?.id === a.id)).toHaveLength(9);
    expect(sc.layers).toHaveLength(2);
    expect(output.items[0].o.role).toBe('Camera');
  });
  it('renders every spatial setup in reverse evaluation order as an independent composition', () => {
    expect(Object.keys(recipes).length).toBeGreaterThanOrEqual(33);
    expect(spatialPresets).toHaveLength(11);
    expect(spatialPresets).toContain('opal');
    for (const kind of spatialPresets) {
      const sc = shot(),
        g = buildSpatialGraph(sc, kind, [], '', 'Cinematic');
      g.nodeGraph.nodes.reverse();
      validateGraph(g.nodeGraph);
      for (const f of [48, 0, 143]) {
        const r = sceneFrame(sc, f).graphs.get(g.id)!;
        expect([...r.issues], kind).toEqual([]);
        const branch = r.images[0].parts[0].space!;
        expect(branch.mode).toBe('Cinematic');
        const stage = stagePose(sc, branch.items, f);
        const onScreen = branch.items
          .filter((e) => e.o.role === 'Block' && !e.hidden)
          .filter((e) => {
            const pt = stage.actors.get(e.id)!.pivot.getWorldPosition(new Vector3()).project(stage.camera);
            return Math.max(...pt.toArray().map(Math.abs)) <= 1;
          });
        expect(onScreen.length, kind + ':' + f).toBeGreaterThan(0);
      }
    }
  });
  it('samples a camera rail at constant path distance, reverses tangent on return and stops at the end', () => {
    const { node, wire, at } = fixture();
    const path = node('line', { x: 0, y: 0, endX: 400, endY: 0 }),
      rail = node('rail3D', { loop: 'Ping-pong', speed: 100, aim: 'Along rail' }),
      once = node('rail3D', { loop: 'Once', speed: 100 });
    wire(path, 'geometry', rail, 'geometry');
    wire(path, 'geometry', once, 'geometry');
    const a = sample(at(12), rail)[0],
      b = sample(at(36), rail)[0];
    expect(a.v.x).toBeCloseTo(200);
    expect(b.v.x).toBeCloseTo(200);
    expect(a.v.tx3).toBeGreaterThan(a.v.x);
    expect(b.v.tx3).toBeLessThan(b.v.x);
    expect(sample(at(36), once)[0].v.x).toBeCloseTo(400);
  });
  it('orbits around a point, follows a solved subject and blends shots with the shortest rotation', () => {
    const { node, wire, at, sc } = fixture();
    const a = node('orbitCam3D', { speed: 90, radius: 900, height: 0 }),
      b = node('camera3D', { aim: 'Free', ry: 10, x: 200, z: -850 }),
      c = node('mixCameras3D', { factor: 0.5 }),
      subject = node('object3D', { x: 0, y: 200, z: 100 }),
      focus = node('focus3D', { aim: 'Follow', focusBias: 9 });
    wire(a, 'space', c, 'a');
    wire(b, 'space', c, 'b');
    wire(a, 'space', focus, 'space');
    wire(subject, 'space', focus, 'target');
    const r = at(24);
    expect(sample(r, a)[0].v.x).toBeCloseTo(900);
    expect(sample(r, c)[0].v.x).toBeCloseTo(550);
    expect(sample(r, c)[0].v.ry).toBeCloseTo(-40);
    const pose = stagePose(sc, sample(r, focus), 24);
    expect(pose.shot.v.focus).toBeCloseTo(Math.hypot(900, 200, 100) + 9);
    expect(xyz(0, 200, 100).project(pose.camera).x).toBeCloseTo(0);
  });
  it('holds a focus-plane point in the same screen position during the dolly zoom', () => {
    const { node, wire, at, sc } = fixture(),
      cam = node('camera3D', { x: 0, y: 0, z: -1000, lens: 30 }),
      dolly = node('dollyZoom3D', { lens: 66, distance: 1000 });
    wire(cam, 'space', dolly, 'space');
    const r = at(20),
      first = stagePose(sc, sample(r, cam), 20),
      last = stagePose(sc, sample(r, dolly), 20);
    expect(xyz(60, 0, 0).project(first.camera).x).toBeCloseTo(xyz(60, 0, 0).project(last.camera).x, 8);
    expect(last.shot.v.focus).toBe(2200);
    expect(last.shot.v.z).toBeCloseTo(-2200);
  });
  it('uses seeded, evenly spaced sphere, palette and reveal branches with immutable inputs', () => {
    const { node, wire, at } = fixture(),
      obj = node('object3D'),
      s = node('sphere3D', { count: 50, radius: 310 }),
      c = node('gradient3D', { order: 'Random', bands: 5, seed: 119 }),
      reveal = node('reveal3D', { seed: 15, order: 'Random', progress: 0.5, soft: 10 });
    wire(obj, 'space', s, 'space');
    wire(s, 'space', c, 'space');
    wire(c, 'space', reveal, 'space');
    const r = at(45),
      raw = sample(r, s),
      colored = sample(r, c),
      rising = sample(r, reveal);
    raw.forEach(({ v }) => expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(310));
    expect(new Set(colored.map((e) => e.color)).size).toBe(5);
    expect(colored.some((e) => e.hidden)).toBe(false);
    expect(rising.filter((e) => e.hidden).length).toBeGreaterThan(10);
    clearNodeCache();
    expect(sample(at(45), reveal)).toEqual(rising);
  });
  it('applies smooth falloff at the origin but leaves far instances and source layers alone', () => {
    const { node, wire, at } = fixture(),
      obj = node('object3D'),
      array = node('instance3D', { count: 3, x: 50 }),
      effect = node('effector3D', { dy: 90, radius: 100, scale: 20 });
    wire(obj, 'space', array, 'space');
    wire(array, 'space', effect, 'space');
    const r = at(0);
    expect(sample(r, effect).map((e) => e.v.y)).toEqual([90, 45, 0]);
    sample(r, effect).forEach((e, i) => expect(e.v.sx).toBeCloseTo(120 - i * 10));
    expect(sample(r, array).every((e) => e.v.y === 0)).toBe(true);
  });
  it('applies a film grade to a kit branch without modifying the original environment or needing a light', () => {
    const { node, wire, at } = fixture(),
      kit = node('kit3D', { look: 'Softbox' }),
      grade = node('grade3D', { saturation3: 0, contrast3: 112 }),
      empty = node('grade3D', { warmth3: 24 });
    wire(kit, 'space', grade, 'space');
    const r = at(0),
      world = (items: Entry[]) => items.find((e) => e.o.role === 'World')!;
    expect(sample(r, kit)).toHaveLength(4);
    expect(world(sample(r, kit)).v.saturation3).not.toBe(0);
    expect(world(sample(r, grade)).v).toMatchObject({ saturation3: 0, contrast3: 112 });
    expect(world(sample(r, empty)).o.sky).toBe('Transparent');
  });
});

describe('Cutting between an independent render and the timeline', () => {
  it('copies the sampled aim, roll, zoom, projected focus and shake into a static free camera', () => {
    for (const projection of ['Perspective', 'Orthographic'] as const) {
      const sc = shot(),
        cam = entry(
          sc,
          'from',
          { role: 'Camera', targetMode: 'Target', target: 'subject', focusTarget: 'subject', projection },
          { x: -387, z: -920, rot: 29, lens: 42, zoom: 113, shake: 5, dof: 14, focusBias: 36 }
        );
      const subject = entry(sc, 'subject', { role: 'Block' }, { x: 120, y: 35, z: -55 });
      const solved = stagePose(sc, [cam, subject], 23),
        match = cameraFraming(sc, solved);
      const layer = installSpace(makeLayer('camera', 'Match', '', sc), sc, match.options, match.values);
      const frozen = stagePose(sc, [layerEntry(layer, sc, 56, (k) => layer.props[k].v)], 56);
      const test = xyz(63, 85, 0);
      expect(frozen.shot.v.focus).toBeCloseTo(solved.shot.v.focus, 6);
      expect(test.clone().project(frozen.camera).distanceTo(test.project(solved.camera))).toBeCloseTo(0, 8);
      expect(layer.space).toMatchObject({ targetMode: 'Free', projection });
      expect(layer.props.shake.v).toBe(0);
    }
  });
  it('isolates link previews, honors graph locks and retains earlier node-camera frames', () => {
    const sc = shot(),
      g = buildSpatialGraph(sc, 'globe3', [], '', 'Lit');
    const camera = installSpace(makeLayer('camera', 'Timeline', '', sc), sc, { role: 'Camera' });
    sc.layers.push(camera);
    const pass = foregroundPass(sc, 24)!,
      original = copy(g),
      preview = previewLink(sc, pass, 'camera');
    expect(preview).not.toBe(sc);
    expect(g).toEqual(original);
    expect(linked(foregroundPass(preview, 24)!, 'camera')).toBe(true);
    g.lock = true;
    linkStage(pass, 'camera', 24);
    expect(pass.renderer.values.stage).toBe('Independent');
    expect(previewLink(sc, pass, 'camera')).toBe(sc);
    g.lock = false;
    linkStage(pass, 'camera', 24);
    clearNodeCache();
    linkStage(foregroundPass(sc, 13)!, 'lighting');
    clearNodeCache();
    expect(foregroundPass(sc, 23)?.recipe.stage).toBe('Timeline lighting');
    expect(foregroundPass(sc, 24)?.recipe.stage).toBe('Timeline rig');
    const frame = (f: number) =>
      stagePose(sc, withStageLinks(foregroundPass(sc, f)!.recipe, spaceItems(sc, f)), f);
    expect(frame(23).shot.id).not.toBe(camera.id);
    expect(frame(24).shot.id).toBe(camera.id);
    expect(stageAt('Timeline camera', 42, 41)).toBe('Independent');
    expect(stageAt('Timeline lighting', 42, 41)).toBe('Timeline lighting');
  });
  it('follows fixed graph cuts, scheduled handoff, then a wired fallback for shot-range exports', () => {
    const { sc, node, wire, group } = fixture();
    const a = node('camera3D'),
      b = node('camera3D'),
      cut = node('cut3D', { cut: 12 });
    const out = node('render3D', { stage: 'Timeline camera', cameraFrom: 31 });
    wire(node('object3D'), 'space', out, 'space');
    wire(a, 'space', cut, 'a');
    wire(b, 'space', cut, 'b');
    wire(cut, 'space', out, 'camera');
    const cam = installSpace(makeLayer('camera', 'Second unit', '', sc), sc, { role: 'Camera' });
    cam.out = 49;
    sc.layers.unshift(cam);
    expect(outputShot(sc, 11)?.name).toBe(group.name + ' · Camera');
    expect(outputRange(sc, 11, 'shot')).toEqual([0, 12]);
    expect(shotWindow(sc, 12)).toEqual([12, 31]);
    expect(outputShot(sc, 32)?.name).toBe('Second unit');
    expect(shotWindow(sc, 31)).toEqual([31, 49]);
    expect(shotWindow(sc, 49)).toEqual([49, 96]);
    group.out = 66;
    clearNodeCache();
    expect(shotWindow(sc, 51)).toEqual([49, 66]);
    expect(shotWindow(sc, 70)).toBeUndefined();
    wire(node('value', { number: 42 }), 'value', out, 'cameraFrom');
    clearNodeCache();
    const pass = foregroundPass(sc, 35)!;
    expect(linkIssue(pass, 'camera')).toContain('Camera from F');
    expect(previewLink(sc, pass, 'camera')).toBe(sc);
    linkStage(pass, 'camera', 35);
    expect(out.values.cameraFrom).toBe(31);
    expect(shotWindow(sc, 35)).toBeUndefined();
  });
  it('ignores disconnected renderers, hidden groups and a pass behind foreground geometry', () => {
    const sc = shot(),
      group = buildSpatialGraph(sc, 'pulse3', [], '', 'Lit'),
      active = foregroundPass(sc, 2)!;
    expect(active.renderer.kind).toBe('render3D');
    group.hidden = true;
    clearNodeCache();
    expect(foregroundPass(sc, 2)).toBeUndefined();
    group.hidden = false;
    active.renderer.values.route = 'Image only';
    clearNodeCache();
    expect(foregroundPass(sc, 2)).toBeUndefined();
    active.renderer.values.route = 'Replace sources';
    sc.layers.unshift(installSpace(makeLayer('model', 'Foreground', '', sc), sc, { role: 'Block' }));
    clearNodeCache();
    expect(foregroundPass(sc, 2)).toBeUndefined();
    sc.layers[0].hidden = true;
    clearNodeCache();
    expect(foregroundPass(sc, 2)?.group).toBe(group);
  });
  it('frames generated instances when their source layer or graph owner is selected', () => {
    const sc = shot(),
      prop = makeLayer('model', 'Block', '', sc);
    installSpace(prop, sc, { role: 'Block' });
    sc.layers.push(prop);
    const graph = buildSpatialGraph(sc, 'ring', [prop], '', 'Solid');
    const { recipe } = foregroundPass(sc, 5)!;
    const stage = buildStage(
      sc,
      recipe.items
        .filter((e) => e.o.role !== 'World')
        .map((e) => ({ ...e, generated: { group: graph.id, node: 'array' } })),
      5,
      () => undefined,
      'Solid'
    );
    const focus = fitNav(stage, [prop.id], 1.6);
    expect(focus).toBeDefined();
    expect(focus).toEqual(fitNav(stage, [graph.id], 1.6));
    expect(fitNav(stage, ['none'], 1)).toBeUndefined();
    disposeStage(stage);
  });
  it('keeps subject centers in view for both wide film and vertical presets with no overlapping node cards', () => {
    for (const [w, h] of [
      [1920, 816],
      [720, 1280],
      [480, 1440],
    ])
      for (const kind of spatialPresets) {
        const sc = makeScene('Preview', w, h),
          g = buildSpatialGraph(sc, kind, [], '', 'Lit');
        for (const a of g.nodeGraph.nodes)
          for (const b of g.nodeGraph.nodes) {
            if (a === b || a.y > b.y || Math.abs(a.x - b.x) >= WIDTH) continue;
            expect(a.y + cardHeight(a), `${kind}: ${a.kind} overlaps ${b.kind}`).toBeLessThanOrEqual(b.y);
          }
        for (const f of [0, 48, 96, 143]) {
          const set = foregroundPass(sc, f)!.recipe,
            pose = stagePose(sc, set.items, f);
          for (const e of set.items.filter((t) => !t.hidden && t.o.role === 'Block')) {
            const pt = pose.actors.get(e.id)!.pivot.getWorldPosition(new Vector3()).project(pose.camera);
            expect(
              Math.max(Math.abs(pt.x), Math.abs(pt.y), Math.abs(pt.z)),
              `${kind}: ${w} x ${h} at ${f}`
            ).toBeLessThanOrEqual(1);
          }
        }
      }
  });
});
