import { afterEach, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { copy } from '@/model/math';
import { rawValue } from '@/model/interpolate';
import { insertKey } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import { validateDoc } from '@/engine/io';
import { foregroundPass, spaceItems } from '@/engine/compositor';
import { outputShot, shotWindow } from '@/engine/outputRange';
import { indexChoices } from '@/nodes/spatialChoices';
import { buildSpatialGraph } from '@/nodes/spatialBuilder';
import { clearNodeCache } from '@/nodes/runtime';
import { fixture } from './nodeFixture';
import { entry, installSpace, layerEntry } from '@/space/data';
import { location, navigation, stagePose, workCamera, xyz, type Pose } from '@/space/pose';
import {
  buildRoute,
  frameOf,
  keyedCamera,
  maxViews,
  namedAngle,
  paths,
  sampleTimes,
  speeds,
  validAngles,
  viewCamera,
  viewPath,
  viewTiming,
  workingAngle,
  type Framing,
  type RouteSpec,
} from '@/space/angles';
import {
  addTake,
  cutList,
  readFraming,
  recordCamera,
  recordPlan,
  resolvedPose,
  rollCut,
  showView,
  splitShot,
} from '@/space/editorial';
import { linkIssue, linked, linkStage, stageAt } from '@/space/stageLink';
import { depthAt, depthInfo, depthMove, planFocus, type FocusRequest } from '@/space/optics';
import { starter } from '@/space/starter';

afterEach(() => clearNodeCache());
const shot = (x: number, ry = 0): Framing => ({
  projection: 'Perspective',
  v: { x, y: 300, z: -800, rx: 0, ry, rot: 0, focus: 800, dof: 12, lens: 32, zoom: 100 },
});
const views = () => [
  namedAngle(shot(400), 'Establish', 1),
  namedAngle(shot(510, 15), 'Close', 25),
  namedAngle(shot(555, -17), 'Exit', 40),
];
function scene() {
  const sc = makeScene('Stage', 800, 600, 24, 96);
  sc.views = views();
  return sc;
}
const route: RouteSpec = { a: 8, b: 40, mode: 'Smooth', speed: 'Ease ends', reverse: false, step: 7 };
function sameFrame(a: Pose, b: Pose) {
  expect(a.camera.position.distanceTo(b.camera.position)).toBeLessThan(0.00001);
  expect(a.camera.quaternion.angleTo(b.camera.quaternion)).toBeLessThan(0.00001);
  expect(a.camera.projectionMatrix.elements).toEqual(b.camera.projectionMatrix.elements);
  expect(a.shot.v.focus).toBeCloseTo(b.shot.v.focus, 7);
  expect(a.shot.v.dof).toBeCloseTo(b.shot.v.dof, 7);
}
function relay() {
  const sc = scene(),
    group = buildSpatialGraph(sc, 'relay3', [], 'Study', 'Cinematic');
  return {
    sc,
    group,
    renderer: group.nodeGraph.nodes.find((n) => n.kind === 'render3D')!,
    cut: group.nodeGraph.nodes.find((n) => n.kind === 'cut3D')!,
  };
}
const edges = (sc: Scene) => cutList(sc)?.map((c) => [c.a, c.b]);
const block = (sc: Scene, name: string, x = 400, y = 300, z = 0) =>
  installSpace(makeLayer('model', name, '', sc), sc, { role: 'Block', shape: 'Box' }, { x, y, z });

describe('scene-local angles and editable paths', () => {
  it('round-trips optional views without changing the v1 envelope, rejecting non-finite and duplicate entries', () => {
    const doc = newProject(),
      sc = doc.scenes.main;
    validateDoc(doc);
    sc.views = views();
    validateDoc(copy(doc));
    expect(validAngles(sc.views)).toBe(true);
    sc.views.push(sc.views[0]);
    expect(() => validateDoc(doc)).toThrow();
    sc.views = views();
    sc.views[0].v.z = NaN;
    expect(() => validateDoc(doc)).toThrow();
    sc.views = Array.from({ length: maxViews + 1 }, () => namedAngle(shot(101), 'test', 0));
    expect(() => validateDoc(doc)).toThrow();
    sc.views = views();
    sc.views[0].frame = -1;
    expect(() => validateDoc(doc)).toThrow();
  });
  it('matches vertical frame and orientation for every working view including top and back at a different aspect', () => {
    const sc = scene();
    for (const view of ['Perspective', 'Front', 'Back', 'Top', 'Right', 'Left'] as const) {
      const nav = navigation(sc);
      nav.focus = [75, 12, -43];
      const cam = workCamera(sc, nav, view, 0.6),
        saved = workingAngle(sc, view, cam, nav);
      const pose = resolvedPose(addTake(sc, [viewCamera(sc, saved, 'Preview')]), 0);
      const v = new Vector3(...nav.focus).add(new Vector3(0, 30, 0).applyQuaternion(cam.quaternion));
      expect(pose.camera.quaternion.angleTo(cam.quaternion)).toBeLessThan(1e-5);
      expect(v.clone().project(pose.camera).y).toBeCloseTo(v.clone().project(cam).y, 7);
      expect(depthAt(pose.camera, new Vector3(...nav.focus))).toBeCloseTo(nav.distance, 7);
    }
  });
  it('takes the short rotation path across the wrap and avoids fake rolls at a pole', () => {
    const sc = scene(),
      a = shot(410, 179),
      b = shot(410, -179);
    const sample = viewPath([a, b], 'Straight', 'Continuous');
    const camera = keyedCamera(
      sc,
      'Wrap',
      [0, 1, 2].map((frame) => ({ frame, shot: sample(frame / 2) })),
      3
    );
    expect(camera.props.ry.keys.map((k) => Math.round(k.v))).toEqual([179, 180, 181]);
    expect(camera.props.x.keys).toHaveLength(0);
    const from = shot(400),
      to = shot(400, 180);
    from.v.rx = 87;
    to.v.rx = 88;
    to.v.rot = 180;
    const pole = keyedCamera(
      sc,
      'Pole',
      [
        { frame: 0, shot: from },
        { frame: 1, shot: to },
      ],
      2
    );
    expect(pole.props.rx.keys[1].v).toBeCloseTo(92);
    expect(pole.props.ry.keys).toHaveLength(0);
    expect(pole.props.rot.keys).toHaveLength(0);
  });
  it('lands exactly on every stop at any step size and supports a three-frame path', () => {
    const sc = scene();
    for (const speed of speeds)
      for (const b of [11, 12, 41, 89]) {
        const camera = buildRoute(sc, { ...route, speed, b, step: 11 })[0];
        expect(camera.in).toBe(8);
        expect(camera.out).toBe(b);
        const { stops } = viewTiming(8, b, 3, 'Smooth', speed);
        expect(new Set(stops).size).toBe(3);
        stops.forEach((f, i) => expect(rawValue(camera.props.x, f)).toBeCloseTo(sc.views![i].v.x, 7));
        expect(camera.props.x.keys.at(-1)!.f).toBe(b - 1);
      }
    expect(sampleTimes(2, 3, 5)).toEqual([2]);
    expect(sampleTimes(1, 9, 3)).toEqual([1, 4, 7, 8]);
  });
  it('keeps mixed projections in separate cuts with inclusive last frames, reverses without touching saved order', () => {
    const sc = scene();
    sc.views![1].projection = 'Orthographic';
    expect(() => buildRoute(sc, route)).toThrow(/mixed/);
    const take = buildRoute(sc, { ...route, mode: 'Cuts', reverse: true });
    expect(take.map((l) => [l.name, l.in, l.out])).toEqual([
      ['Exit', 8, 19],
      ['Close', 19, 30],
      ['Establish', 30, 40],
    ]);
    expect(take[1].space!.projection).toBe('Orthographic');
    expect(sc.views![0].name).toBe('Establish');
    expect(() => buildRoute(sc, { ...route, b: 10 })).toThrow(/one frame/);
    sc.n = 36000;
    sc.views = views();
    expect(() => buildRoute(sc, { ...route, b: 36000, step: 1 })).toThrow(/1,200/);
  });
  it('can keep a moving subject centred and in focus, including a rigged prop', () => {
    const sc = scene();
    const l = block(sc, 'Subject');
    insertKey(l, 'x', 0, 460);
    insertKey(l, 'x', 42, 630);
    sc.layers.push(l);
    for (const mode of paths) {
      const draft = addTake(sc, buildRoute(sc, { ...route, mode, target: l.id, follow: true, blur: 26 }));
      for (const f of [9, 24, 39]) {
        const p = resolvedPose(draft, f),
          pt = location(p.actors.get(l.id)!.pivot),
          q = pt.clone().project(p.camera);
        expect(Math.hypot(q.x, q.y)).toBeCloseTo(0, 7);
        expect(p.shot.v.focus).toBeCloseTo(depthAt(p.camera, pt));
        expect(p.shot.v.dof).toBe(26);
      }
    }
  });
  it('opens the three-shot miniature at wide, portrait and one-frame scene sizes', () => {
    for (const [w, h, n] of [
      [1920, 816, 144],
      [720, 1280, 90],
      [400, 330, 1],
    ]) {
      const sc = starter(makeScene('Parent', w, h, 24, n), 'Sky courier', 'Sky courier');
      expect(cutList(sc)?.length).toBe(Math.min(3, n));
      expect(sc.views?.length).toBe(Math.min(3, n));
      for (const view of sc.views!) {
        const a = resolvedPose(sc, view.frame),
          b = resolvedPose(showView(sc, view, view.frame), view.frame);
        sameFrame(a, b);
      }
    }
  });
});

describe('editorial boundaries, graph handoff and camera recording', () => {
  it('resolves short inserts, gaps and returns without relying on layer order or the nominal out point', () => {
    const sc = scene(),
      base = viewCamera(sc, shot(400), 'Base', 3, 88),
      insert = viewCamera(sc, shot(600), 'Tight', 21, 37);
    sc.layers = [insert, base];
    expect(edges(sc)).toEqual([
      [0, 3],
      [3, 21],
      [21, 37],
      [37, 88],
      [88, 96],
    ]);
    const draft = rollCut(sc, cutList(sc)!, 2, 15);
    expect(edges(draft)).toEqual([
      [0, 3],
      [3, 15],
      [15, 37],
      [37, 88],
      [88, 96],
    ]);
    expect(shotWindow(draft, 15)).toEqual([15, 37]);
    expect(insert.in).toBe(21);
    const next = rollCut(draft, cutList(draft)!, 3, 90);
    expect(shotWindow(next, 55)).toEqual([15, 87]);
    expect(next.layers[1].out).toBe(88);
  });
  it('rolls adjacent clips together, rejects an exposed third shot and respects locks', () => {
    const sc = scene(),
      a = viewCamera(sc, shot(400), 'A', 0, 24),
      b = viewCamera(sc, shot(410), 'B', 24, 96);
    sc.layers = [a, b];
    expect(rollCut(sc, cutList(sc)!, 1, 39).layers.map((l) => [l.in, l.out])).toEqual([
      [0, 39],
      [39, 96],
    ]);
    a.lock = true;
    expect(() => rollCut(sc, cutList(sc)!, 1, 42)).toThrow(/Unlock/);
    a.lock = false;
    sc.layers = [b, viewCamera(sc, shot(490), 'Under', 26, 32), a];
    expect(() => rollCut(sc, cutList(sc)!, 1, 33)).toThrow(/exposed/);
  });
  it('splits an animated timeline shot non-destructively without shifting its keys', () => {
    const sc = scene(),
      l = viewCamera(sc, shot(400), 'A');
    insertKey(l, 'x', 0, 404);
    insertKey(l, 'x', 65, 675);
    sc.layers.push(l);
    const draft = splitShot(sc, cutList(sc)![0], 18);
    expect(shotWindow(draft, 18)).toEqual([18, 96]);
    expect(sc.layers).toHaveLength(1);
    expect(draft.layers[0].id).not.toBe(l.id);
    for (const f of [0, 17, 18, 34, 70]) sameFrame(resolvedPose(draft, f), resolvedPose(sc, f));
  });
  it('trims the real Camera Cut in a graph without disconnecting inputs or changing its source', () => {
    const { sc, group, cut } = relay();
    expect(edges(sc)).toEqual([
      [0, 48],
      [48, 96],
    ]);
    expect(outputShot(sc, 48)?.name).toBe('Overhead');
    const draft = rollCut(sc, cutList(sc)!, 1, 36);
    expect(cut.values.cut).toBe(48);
    expect(outputShot(draft, 36)?.name).toBe('Overhead');
    expect(shotWindow(draft, 35)).toEqual([0, 36]);
    expect(draft.layers[0].nodeGraph!.links).toEqual(group.nodeGraph.links);
    group.lock = true;
    expect(() => rollCut(sc, cutList(sc)!, 1, 30)).toThrow(/graph/);
  });
  it('limits a takeover at both ends, preserves lighting and refuses to join across a gap', () => {
    const { sc, renderer } = relay();
    renderer.values.stage = 'Timeline lighting';
    sc.layers.unshift(viewCamera(sc, shot(234), 'Unused background'));
    const draft = addTake(sc, [viewCamera(sc, shot(300), 'Take', 17, 33)]);
    expect(edges(draft)).toEqual([
      [0, 17],
      [17, 33],
      [33, 48],
      [48, 96],
    ]);
    expect(shotWindow(draft, 32)).toEqual([17, 33]);
    expect(shotWindow(draft, 33)).toEqual([33, 48]);
    expect(foregroundPass(draft, 32)!.recipe.stage).toBe('Timeline rig');
    expect(foregroundPass(draft, 33)!.recipe.stage).toBe('Timeline lighting');
    expect(renderer.values.stage).toBe('Timeline lighting');
    expect(stageAt('Timeline rig', 17, 33, 32)).toBe('Timeline lighting');
    const pass = foregroundPass(draft, 45)!;
    expect(linkIssue(pass, 'camera')).toContain('gap');
    linkStage(pass, 'camera', 45);
    expect(pass.renderer.values.cameraThrough).toBe(32);
    expect(() => addTake(draft, [viewCamera(sc, shot(504), '2', 54, 60)])).toThrow(/gap/);
    const again = addTake(draft, [viewCamera(sc, shot(504), '2', 33, 40)]);
    expect(foregroundPass(again, 35)!.renderer.values.cameraThrough).toBe(39);
    const moved = rollCut(draft, cutList(draft)!, 2, 35);
    expect(shotWindow(moved, 34)).toEqual([17, 35]);
    expect(foregroundPass(moved, 34)!.renderer.values.cameraThrough).toBe(34);
  });
  it('never estimates externally driven shot edges and can audition over a locked graph without mutating it', () => {
    const { sc, node, wire, group } = fixture();
    const render = node('render3D', { stage: 'Timeline camera', cameraFrom: 10 });
    wire(node('camera3D'), 'space', render, 'camera');
    wire(node('object3D'), 'space', render, 'space');
    wire(node('value', { number: 45 }), 'value', render, 'cameraThrough');
    expect(cutList(sc)).toBeUndefined();
    expect(shotWindow(sc, 3)).toBeUndefined();
    expect(() => recordPlan(sc, 0, 64, 1)).toThrow(/fixed/);
    expect(linkIssue(foregroundPass(sc, 1)!, 'camera')).toContain('through');
    group.lock = true;
    const doc = copy(sc),
      preview = showView(sc, views()[0], 80);
    expect(linked(foregroundPass(preview, 80)!, 'camera')).toBe(true);
    expect(sc).toEqual(doc);
    expect(() => addTake(sc, [viewCamera(sc, shot(400), 'Copy', 76, 89)])).toThrow(/Unlock/);
  });
  it('samples parent, aim, roll, shake, moving focus, lens and zoom without changing the shot outside a take', async () => {
    const sc = scene(),
      mount = block(sc, 'Mount'),
      target = block(sc, 'Hero', 390, 237, 91),
      cam = viewCamera(sc, shot(220), 'Rig camera');
    cam.parent = mount.id;
    Object.assign(cam.space!, {
      linked: true,
      targetMode: 'Target',
      target: target.id,
      focusTarget: target.id,
    });
    cam.props.shake.v = 6;
    cam.props.rot.v = -9;
    cam.props.focusBias.v = -34;
    for (const [l, k, v] of [
      [mount, 'ry', 29],
      [target, 'y', 421],
      [cam, 'lens', 61],
      [cam, 'zoom', 112],
    ] as const) {
      insertKey(l, k, 0, l.props[k].v);
      insertKey(l, k, 84, v);
    }
    sc.layers.push(cam, mount, target);
    const takes = (await recordCamera(sc, 14, 38, 1, () => true))!,
      draft = addTake(sc, takes);
    expect(takes[0].parent).toBeUndefined();
    expect(takes[0].props.shake.v).toBe(0);
    expect(takes[0].props.focus.keys).toHaveLength(24);
    for (let f = 9; f < 46; f++) sameFrame(resolvedPose(sc, f), resolvedPose(draft, f));
  });
  it('records a deterministic graph across a hard cut and can cancel before applying', async () => {
    const { sc } = relay();
    const take = (await recordCamera(sc, 36, 62, 1, () => true))!;
    expect(take.map((l) => [l.in, l.out])).toEqual([
      [36, 48],
      [48, 62],
    ]);
    const draft = addTake(sc, take);
    for (const f of [62, 47, 39, 36, 48, 52, 61, 0, 95])
      sameFrame(resolvedPose(sc, f), resolvedPose(draft, f));
    expect(await recordCamera(sc, 0, 96, 5, () => false)).toBeUndefined();
    expect(sc.layers).toHaveLength(1);
    expect(recordPlan(sc, 34, 52, 9).map((t) => t.frames)).toEqual([
      [34, 43, 47],
      [48, 51],
    ]);
    expect(() => recordPlan(makeScene('Long', 900, 600, 24, 1599), 0, 1599, 1)).toThrow(/600/);
  });
  it('keeps graph framing until the end of a matched hold and then returns to the original cut', () => {
    const { sc } = relay(),
      saved = readFraming(sc, 18),
      draft = splitShot(sc, cutList(sc)![0], 18);
    expect(readFraming(draft, 38).v.x).toBeCloseTo(saved.v.x, 6);
    for (const f of [0, 17, 18, 48, 77]) sameFrame(resolvedPose(draft, f), resolvedPose(sc, f));
  });
});

describe('optical tools', () => {
  function stage(sc: Scene, f = 0) {
    return stagePose(
      sc,
      sc.layers.map((l) => layerEntry(l, sc, f, (k) => rawValue(l.props[k], f))),
      f
    );
  }
  function apply(l: Layer, values: Record<string, number>) {
    for (const [k, v] of Object.entries(values)) l.props[k].v = v;
  }
  it('holds the entire screen projection under a rotated camera and a non-uniformly scaled parent', () => {
    const sc = scene(),
      parent = block(sc, 'Parent', 482, 259, 40),
      prop = block(sc, 'Child', 32, 24, 30),
      camera = viewCamera(sc, shot(420, -14), 'Side');
    parent.props.sx.v = 141;
    parent.props.ry.v = 32;
    prop.parent = parent.id;
    prop.space!.linked = true;
    sc.layers.push(parent, prop, camera);
    const p = stage(sc);
    const screen = (p: Pose, v: Vector3) =>
      p.actors.get(prop.id)!.pivot.localToWorld(v).project(p.camera).setZ(0);
    const move = depthMove(sc, p, prop, 0, true);
    const a = move.sample(move.start * 1.38);
    apply(prop, a.values);
    const next = stage(sc);
    for (const v of [xyz(), xyz(-65, 90, -64), xyz(50, 110, 83)])
      expect(screen(next, v.clone()).distanceTo(screen(p, v))).toBeLessThan(1e-6);
    expect(depthAt(next.camera, location(next.actors.get(prop.id)!.pivot))).toBeCloseTo(a.depth, 5);
  });
  it('properly inverts 2.5D parallax and framing compensation while moving a card', () => {
    const sc = scene(),
      l = installSpace(
        makeLayer('image', 'Card', '', sc),
        sc,
        { role: 'Card', keepSize: true },
        { x: 510, y: 399, z: 120, parallax: 50 }
      );
    sc.layers.push(l, viewCamera(sc, shot(449, -8), 'Aim'));
    const p = stage(sc),
      move = depthMove(sc, p, l, 0, true);
    apply(l, move.sample(move.start + 240).values);
    const next = stage(sc);
    expect(l.props.z.v).toBeGreaterThan(510);
    const project = (p: Pose) =>
      p.actors.get(l.id)!.pivot.localToWorld(xyz(93, -27)).project(p.camera).setZ(0);
    expect(project(p).distanceTo(project(next))).toBeLessThan(0.00001);
    l.props.parallax.v = 0;
    expect(() => depthMove(sc, stage(sc), l, 0, true)).toThrow(/parallax/);
  });
  it('preserves orthographic scale, protects locked properties and refuses camera feedback', () => {
    const sc = scene(),
      l = block(sc, 'Sphere'),
      cam = viewCamera(sc, { ...shot(400), projection: 'Orthographic' }, 'Front');
    sc.layers.push(l, cam);
    const a = depthMove(sc, stage(sc), l, 0, true).sample(1150);
    expect(a.values.z).toBeCloseTo(350);
    expect(a.values.sx).toBeUndefined();
    l.lock = true;
    expect(() => depthMove(sc, stage(sc), l, 0, true)).toThrow(/Unlock/);
    l.lock = false;
    l.props.z.expr = 'time';
    expect(() => depthMove(sc, stage(sc), l, 0, true)).toThrow(/driven/);
    delete l.props.z.expr;
    cam.space!.targetMode = 'Target';
    cam.space!.target = l.id;
    expect(() => depthMove(sc, stage(sc), l, 0, true)).toThrow(/follows/);
  });
  function focus() {
    const sc = scene(),
      cam = viewCamera(sc, shot(400), 'Focus', 0, 26),
      l = block(sc, 'Subject', 230, 182, 40);
    insertKey(l, 'z', 0, 40);
    insertKey(l, 'z', 25, 240);
    sc.layers.push(cam, l);
    const request: FocusRequest = {
      id: l.id,
      frame: 0,
      point: xyz(-170, -118, -6),
      mode: 'Pick focus',
      length: 38,
      blur: 23,
      auto: false,
    };
    return { sc, cam, l, p: stage(sc), request };
  }
  it('uses surface depth, not ray distance; tracks the surface offset on a moving subject', () => {
    const { sc, cam, l, p, request } = focus();
    const point = depthInfo(p, l.id, request.point);
    expect(point).toMatchObject({ depth: 794, center: 840, bias: -46, delta: -6 });
    const still = planFocus(sc, p, request);
    expect(still.camera.props.focus.v).toBe(794);
    expect(still.camera.props.dof.v).toBe(23);
    const track = planFocus(sc, p, { ...request, mode: 'Track focus' });
    expect(track.camera.space!.focusTarget).toBe(l.id);
    expect(track.camera.props.focusBias.v).toBe(-46);
    expect(stage(track.doc, 25).shot.v.focus).toBeCloseTo(994);
    expect(cam.props.focus.v).toBe(800);
    expect(cam.space?.focusTarget).toBeUndefined();
    const manual = planFocus(track.doc, stage(track.doc), request);
    expect(manual.notes.join()).toContain('tracking');
  });
  it('keys a rack ending at the last visible frame, keeps outside keys and reports overwritten keys', () => {
    const { sc, cam, request } = focus();
    insertKey(cam, 'focus', 0, 800);
    insertKey(cam, 'focus', 8, 640);
    insertKey(cam, 'focus', 33, 1100);
    const plan = planFocus(sc, stage(sc), { ...request, mode: 'Rack focus' });
    expect(plan.last).toBe(25);
    expect(plan.notes.join()).toContain('interior');
    expect(plan.camera.props.focus.keys.map((k) => [k.f, k.v])).toEqual([
      [0, 800],
      [25, 994],
      [33, 1100],
    ]);
    expect(cam.props.focus.keys[1].f).toBe(8);
    expect(() => planFocus(sc, stage(sc, 25), { ...request, frame: 25, mode: 'Rack focus' })).toThrow(
      /earlier/
    );
  });
  it('adjusts only bias on an already tracked focus pull, leaving the rest of the rig attached', () => {
    const { sc, cam, l, request } = focus();
    cam.space!.focusTarget = l.id;
    const plan = planFocus(sc, stage(sc), { ...request, mode: 'Rack focus' });
    expect(plan.key).toBe('focusBias');
    expect(plan.camera.space?.focusTarget).toBe(l.id);
    expect(plan.camera.props.focusBias.keys.at(-1)!.v).toBeCloseTo(-46);
    expect(cam.props.focusBias.keys).toHaveLength(0);
  });
  it('offers a scoped camera when picking in a graph and does not bind a generated id as a timeline focus target', () => {
    const { sc } = relay(),
      p = resolvedPose(sc, 7),
      item = Array.from(p.actors.values()).find((a) => a.e.o.role === 'Block')!;
    const request: FocusRequest = {
      id: item.e.id,
      point: location(item.pivot),
      frame: 7,
      mode: 'Pick focus',
      blur: 17,
      length: 7,
      auto: false,
    };
    const plan = planFocus(sc, p, request);
    expect(plan.notes.join()).toContain('matching free camera');
    expect([plan.camera.in, plan.camera.out]).toEqual([7, 48]);
    expect(() => planFocus(sc, p, { ...request, mode: 'Track focus' })).toThrow(/generated/);
    expect(outputShot(sc, 7)?.name).toBe('Low angle');
  });
});

describe('director nodes', () => {
  it('uses the same camera data and timing as the generated tracks and reports exact shot windows for cuts', () => {
    const { sc, node, wire } = fixture();
    sc.views = views();
    const cam = node('savedCam3D', { first: 8, last: 39, path: 'Smooth', speed: 'Ease ends' }),
      out = node('render3D');
    wire(cam, 'space', out, 'camera');
    wire(node('object3D'), 'space', out, 'space');
    const take = addTake(sc, buildRoute(sc, { ...route, step: 1 }));
    for (let f = 8; f < 40; f++) sameFrame(resolvedPose(take, f), resolvedPose(sc, f));
    cam.values.path = 'Cuts';
    clearNodeCache();
    expect(edges(sc)).toEqual([
      [0, 19],
      [19, 30],
      [30, 96],
    ]);
    expect(shotWindow(sc, 20)).toEqual([19, 30]);
    expect(outputShot(sc, 25)?.name).toBe('Close');
    cam.values.timing = 'Progress';
    cam.values.progress = 1;
    clearNodeCache();
    expect(outputShot(sc, 0)?.name).toBe('Exit');
    expect(shotWindow(sc, 42)).toBeUndefined();
  });
  it('reports a missing view list and mixed projections rather than throwing during evaluation', () => {
    const { sc, node, at } = fixture();
    const cam = node('savedCam3D');
    expect(at(0).issues.get(cam.id)).toContain('Director');
    sc.views = views();
    sc.views[1].projection = 'Orthographic';
    clearNodeCache();
    expect(at(2).issues.get(cam.id)).toContain('Cuts');
  });
  it('meters a solved subject, with signed depth, frame visibility and screen-space position', () => {
    const { node, wire, at } = fixture();
    const a = node('camera3D', { z: -800, lens: 36 }),
      target = node('object3D', { x: 40, y: -80, z: 0 });
    const meter = node('meter3D');
    wire(a, 'space', meter, 'space');
    wire(target, 'space', meter, 'target');
    const v = at(0).values.get(meter.id)!;
    expect(v.x).toBeCloseTo(440);
    expect(v.y).toBeCloseTo(220);
    expect(v.depth).toBe(800);
    expect(v.inside).toBe(1);
    target.values.z = -920;
    clearNodeCache();
    expect(at(25).values.get(meter.id)).toMatchObject({ depth: -120, inside: 0 });
  });
  it('pulls between object pivots by progress with named options, then switches to manual depths', () => {
    const { node, wire, at } = fixture();
    const join = node('merge3D');
    wire(node('camera3D', { z: -916 }), 'space', join, 'a');
    wire(node('object3D', { shape: 'Box', z: -130 }), 'space', join, 'b');
    wire(node('object3D', { shape: 'Sphere', z: 230 }), 'space', join, 'c');
    const rack = node('rack3D', { first: 5, last: 25, dof: 38 });
    wire(join, 'space', rack, 'space');
    const meter = node('meter3D');
    wire(rack, 'space', meter, 'space');
    expect(indexChoices(rack, 'a', at(0).inputs.get(rack.id))?.map((t) => t.label)).toEqual([
      '0 · Box',
      '1 · Sphere',
    ]);
    for (const [f, d] of [
      [5, 786],
      [15, 966],
      [25, 1146],
    ])
      expect(at(f).values.get(meter.id)?.focus).toBe(d);
    Object.assign(rack.values, {
      source: 'Manual',
      timing: 'Progress',
      curve: 'Linear',
      near: 300,
      far: 700,
      progress: 0.25,
    });
    clearNodeCache();
    expect(at(55).values.get(meter.id)?.focus).toBe(400);
  });
  it('samples handheld drift by absolute time and restores the original shot at zero influence', () => {
    const { node, sc, wire } = fixture(),
      cam = node('camera3D', { x: 180, z: -830 }),
      shake = node('handheld3D'),
      out = node('render3D');
    wire(cam, 'space', shake, 'space');
    wire(shake, 'space', out, 'camera');
    const first = readFraming(sc, 18);
    expect(readFraming(sc, 50)).not.toEqual(first);
    clearNodeCache();
    expect(readFraming(sc, 18)).toEqual(first);
    shake.values.seed = 355;
    clearNodeCache();
    expect(readFraming(sc, 18)).not.toEqual(first);
    shake.values.influence = 0;
    clearNodeCache();
    expect(readFraming(sc, 18).v.x).toBe(580);
  });
  it('handles direct projection from the solved camera with no architecture or viewport dependency', () => {
    const sc = scene(),
      pose = stagePose(
        sc,
        [entry(sc, 'cam', { role: 'Camera', targetMode: 'Target' }, { x: 400, y: 125, z: -710, tx3: 20 })],
        14
      );
    const v = frameOf(sc, pose);
    const layer = viewCamera(sc, v, 'Solved');
    sc.layers.push(layer);
    sameFrame(pose, stagePose(sc, spaceItems(sc, 14), 14));
  });
});

describe('editing safeguards and short shots', () => {
  it('does not disable fixed cuts for an unrelated visibility driver or read-only property', () => {
    const { sc, l, node, control } = fixture();
    sc.layers.unshift(viewCamera(sc, shot(400), 'A', 0, 15), viewCamera(sc, shot(500), 'B', 15, 96));
    node('read', { key: 'nodeVisible', layer: sc.layers[0].id });
    control('nodeVisible', 0);
    expect(shotWindow(sc, 18)).toEqual([15, 96]);
    expect(edges(sc)).toEqual([
      [0, 15],
      [15, 96],
    ]);
    expect(l.hidden).toBeFalsy();
  });
  it('follows the live camera but declines to infer its extent when the guide or visibility is driven', () => {
    for (const key of ['nodeGuide', 'nodeVisible']) {
      const { sc, l, control } = fixture('camera');
      installSpace(l, sc, { role: 'Camera' });
      control(key, key === 'nodeGuide' ? 1 : 0);
      const fallback = viewCamera(sc, shot(480), 'Fallback');
      sc.layers.push(fallback);
      expect(outputShot(sc, 12)).toBe(fallback);
      expect(shotWindow(sc, 12)).toBeUndefined();
      expect(cutList(sc)).toBeUndefined();
    }
  });
  it('holds a graph camera from its first frame without affecting the next shot or forcing timeline lighting', () => {
    const { sc } = relay(),
      frozen = splitShot(sc, cutList(sc)![0], 0);
    sameFrame(resolvedPose(frozen, 47), resolvedPose(sc, 0));
    sameFrame(resolvedPose(frozen, 48), resolvedPose(sc, 48));
    expect(foregroundPass(frozen, 47)!.recipe.stage).toBe('Timeline camera');
    expect(foregroundPass(frozen, 48)!.recipe.stage).toBe('Independent');
  });
  it('rejects feedback when moving a parent of an indirectly tracked subject', () => {
    const sc = scene(),
      mount = block(sc, 'Carrier'),
      l = block(sc, 'Child', 10, 30),
      cam = viewCamera(sc, shot(410), 'Observer');
    l.parent = mount.id;
    l.space!.linked = true;
    Object.assign(cam.space!, { targetMode: 'Target', target: l.id });
    sc.layers = [cam, mount, l];
    expect(() => depthMove(sc, resolvedPose(sc, 0), mount, 0, true)).toThrow(/follows/);
  });
  it('asks before replacing manual animation with tracking and never eclipses a focus driver', () => {
    const sc = scene(),
      l = block(sc, 'Subject'),
      cam = viewCamera(sc, shot(410), 'Observer');
    sc.layers = [cam, l];
    insertKey(cam, 'focus', 3, 720);
    insertKey(cam, 'focus', 9, 960);
    const request: FocusRequest = {
      id: l.id,
      point: xyz(0, 0, 6),
      frame: 2,
      mode: 'Track focus',
      blur: 16,
      length: 7,
      auto: false,
    };
    const next = planFocus(sc, resolvedPose(sc, 2), request);
    expect(next.notes.join('')).toContain('manual focus animation');
    expect(next.camera.props.focus.keys).toEqual(cam.props.focus.keys);
    cam.props.focus.expr = 'time+720';
    expect(() => planFocus(sc, resolvedPose(sc, 2), request)).toThrow(/driven/);
  });
  it('places a half-frame eased stop on the later frame, matching linear paths', () => {
    expect(viewTiming(0, 144, 3, 'Smooth', 'Ease ends').stops).toEqual([0, 72, 143]);
    for (const count of [3, 7, 12, 24]) {
      for (const length of [count, count + 1, count + 5]) {
        const timing = viewTiming(0, length, count, 'Smooth', 'Ease ends');
        expect(timing.stops).toHaveLength(count);
        expect(new Set(timing.stops).size).toBe(count);
        expect(timing.stops.at(-1)).toBe(length - 1);
      }
    }
  });
});
