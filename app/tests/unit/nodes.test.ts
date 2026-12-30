import { buildShowcase } from '@/showcase/showcase';
import { describe, expect, it } from 'vitest';
import { mixAudio, waveSource } from '@/engine/audio';
import { instanceScene, localTime, sources } from '@/engine/compositor';
import { validateDoc } from '@/engine/io';
import { makeLayer, makeScene } from '@/model/factory';
import { baseValue, val } from '@/model/interpolate';
import { copy } from '@/model/math';
import { insertKey, syncUnbaked } from '@/model/tracks';
import { bakeRange, bakeTargets, restoreChannel } from '@/nodes/bake';
import { catalog, categories, nodeKinds, specFor } from '@/nodes/catalog';
import { channelsFor } from '@/nodes/channels';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { cloneSubgraph, parseSamples } from '@/nodes/files';
import { radial, samplePath, transformGeometry } from '@/nodes/geometry';
import {
  ancestors,
  arrangeLayers,
  connect,
  members,
  moveLayers,
  ownerOf,
  removeNodes,
  starterGraph,
  validateGraph,
  withDescendants,
} from '@/nodes/graph';
import { recipe, recipes, type Recipe } from '@/nodes/recipes';
import { clearNodeCache, driven, isVisible, layerAt, liveNumber, sceneFrame } from '@/nodes/runtime';
import { fixture } from './nodeFixture';

describe('node graphs on timeline groups', () => {
  it('moves subtrees in order, auto-binds the starter and refuses group cycles', () => {
    const { sc, group, l } = fixture('group');
    group.nodeGraph = starterGraph();
    delete l.folder;
    const video = makeLayer('video', 'Nested', '', sc);
    video.folder = l.id;
    const drawing = makeLayer('drawing', 'Ink', '', sc);
    sc.layers.push(video, drawing);
    expect(moveLayers(sc, [drawing.id, l.id, video.id], group)).toBe(true);
    expect(members(sc, group.id)).toEqual([l, video, drawing]);
    expect(ancestors(video, sc)).toEqual([l, group]);
    expect(ownerOf(sc, video.id)).toBe(group);
    expect(group.nodeGraph.nodes[0].values.layer).toBe(l.id);
    const before = copy(sc);
    expect(moveLayers(sc, [group.id], l)).toBe(false);
    expect(moveLayers(sc, [l.id], video, false)).toBe(false);
    expect(sc).toEqual(before);
    expect(withDescendants(sc, [group.id, video.id])).toEqual(sc.layers);
    expect(moveLayers(sc, [l.id], group, false)).toBe(true);
    expect(members(sc, group.id)).toEqual([drawing]);
    expect(ancestors(video, sc)).toEqual([l]);
  });

  it('keeps subtrees together and limits member reordering to its own stack', () => {
    const { sc, group, l } = fixture('group');
    const outer = makeLayer('image', 'Outside', '', sc),
      nested = makeLayer('video', 'Nested', '', sc),
      text = makeLayer('text', 'Sib', '', sc);
    nested.folder = l.id;
    text.folder = group.id;
    sc.layers.push(nested, text, outer);
    arrangeLayers(sc, [group.id, l.id], 'back');
    expect(sc.layers).toEqual([outer, group, l, nested, text]);
    arrangeLayers(sc, [text.id], 'up');
    expect(sc.layers).toEqual([outer, group, text, l, nested]);
    arrangeLayers(sc, [l.id], 'front');
    expect(sc.layers).toEqual([outer, group, l, nested, text]);
    arrangeLayers(sc, [outer.id], 'down');
    expect(sc.layers).toEqual([group, l, nested, text, outer]);
    expect(members(sc, group.id)).toEqual([l, nested, text]);
  });

  it('accepts fan-out, replaces one inlet, rejects type mismatches and cycles, and clones local links', () => {
    const { graph, node, wire } = fixture();
    const ref = node('ref'),
      a = node('math'),
      b = node('math'),
      test = node('compare');
    wire(ref, 'value', a, 'a');
    wire(ref, 'value', b, 'a');
    wire(a, 'value', b, 'a');
    wire(test, 'value', b, 'b');
    expect(graph.links).toHaveLength(3);
    expect(connect(graph, { from: ref.id, output: 'audio', to: b.id, input: 'b' })).toMatch(/audio/);
    expect(connect(graph, { from: b.id, output: 'value', to: a.id, input: 'b' })).toMatch(/cycle/);
    const clone = cloneSubgraph([a, b], graph, 32);
    expect(clone.links).toEqual([
      { from: clone.nodes[0].id, to: clone.nodes[1].id, output: 'value', input: 'a' },
    ]);
    expect(clone.nodes[0].id).not.toEqual(a.id);
    expect(clone.nodes[0].x).toBe(a.x + 32);
    removeNodes(graph, [a.id]);
    expect(graph.links).toHaveLength(1);
    expect(() => validateGraph(graph)).not.toThrow();
  });

  it('validates graph files and rejects duplicate inputs, bad settings, cycles and non-group owners', () => {
    const project = buildShowcase(),
      sc = project.scenes.main;
    const g = starterGraph(sc.layers[0].id);
    const owner = { ...makeLayer('group', 'Graph', '', sc), nodeGraph: g };
    sc.layers.push(owner);
    expect(() => validateDoc(copy(project))).not.toThrow();
    const [ref, math, out] = g.nodes;
    for (const extra of [
      g.links[0],
      { from: out.id, output: 'value', to: math.id, input: 'b' },
      { from: ref.id, output: 'image', to: math.id, input: 'b' },
    ]) {
      expect(() => validateGraph({ ...g, links: [...g.links, extra] })).toThrow();
    }
    expect(() => validateGraph({ ...g, nodes: [...g.nodes, copy(ref)] })).toThrow();
    math.values.op = 'Not an operation';
    expect(() => validateDoc(project)).toThrow();
    math.values.op = 'Add';
    owner.type = 'shape';
    expect(() => validateDoc(project)).toThrow();
  });

  it('validates the catalog defaults and can evaluate every kind and every preset in arbitrary order', () => {
    const { sc, group, l, node, at, graph } = fixture();
    for (const kind of nodeKinds) {
      const spec = catalog[kind];
      expect(Object.hasOwn(categories, spec.category)).toBe(true);
      node(kind);
    }
    validateGraph(graph);
    expect(nodeKinds.length).toBeGreaterThanOrEqual(68);
    expect(at(36).values.size).toBe(nodeKinds.length);
    const list = [l, makeLayer('audio', 'A', '', sc), makeLayer('audio', 'B', '', sc)];
    list.forEach((layer) => (layer.folder = group.id));
    sc.layers.push(...list.slice(1));
    for (const kind of Object.keys(recipes) as Recipe[]) {
      const g = recipe(kind, list, l.id);
      validateGraph(g);
      g.nodes.reverse();
      group.nodeGraph = g;
      const result = evaluateGraph(compileGraph(sc, group), 36, { read: () => 1, peak: () => 0.6 });
      expect([...result.issues.entries()], kind).toEqual([]);
    }
  });
});

describe('input constants and gizmos', () => {
  it('evaluates constant nodes and hand-operated gizmo poses', () => {
    const { l, node, wire, at } = fixture();
    const bool = node('constBool', { value: 'False' });
    const coll = node('constCollection', { collection: '3, 1, 4, 1' });
    const col = node('constColor', { color: '#00ff88' });
    const vec = node('constVector', { x: 3, y: 4, z: 12 });
    const rot = node('constRotation', { x: 10, y: 20, z: 30 });
    const mat = node('constMaterial', { color: '#336699', rough: 0.25 });
    const str = node('constString', { text: 'Hello' });
    const lay = node('constLayer', { layer: l.id });
    const img = node('constImage', { layer: l.id });
    const obj = node('constObject', { layer: l.id });
    const xy = node('gizmoXY', { x: 12, y: -30 });
    const xyz = node('gizmoXYZ', { x: 1, y: 2, z: 3 });
    const dial = node('gizmoDial', { value: 250, min: 0, max: 100 });
    const lin = node('gizmoLinear', { value: 42, min: 0, max: 100 });
    const tr = node('gizmoTransform', { x: 5, y: 6, angle: 45, scale: 2 });
    const r = at(36);
    expect(r.issues.size).toBe(0);
    expect(r.values.get(bool.id)?.value).toBe(0);
    expect(r.values.get(coll.id)).toMatchObject({ collection: '3,1,4,1', count: 4 });
    expect(r.values.get(col.id)?.color).toBe('#00ff88');
    expect(r.values.get(vec.id)).toMatchObject({
      xy: { type: 'vec2', x: 3, y: 4 },
      xyz: { type: 'vec3', x: 3, y: 4, z: 12 },
      length: 13,
    });
    expect(r.values.get(rot.id)).toMatchObject({
      rotation: { type: 'vec3', x: 10, y: 20, z: 30 },
      x: 10,
    });
    expect(r.values.get(mat.id)?.surface).toMatchObject({
      type: 'surface',
      color: '#336699',
      rough: 0.25,
      opacity: 1,
    });
    expect(r.values.get(str.id)?.text).toBe('Hello');
    expect(r.values.get(lay.id)).toMatchObject({ layer: { type: 'layer', id: l.id } });
    expect(r.values.get(img.id)?.image).toBeTruthy();
    expect(r.values.get(obj.id)).toMatchObject({ space: { type: 'space' }, count: 1 });
    expect(r.values.get(xy.id)).toMatchObject({
      result: { type: 'vec2', x: 12, y: -30 },
      x: 12,
      y: -30,
    });
    expect(r.values.get(xyz.id)?.result).toMatchObject({ type: 'vec3', x: 1, y: 2, z: 3 });
    expect(r.values.get(dial.id)?.value).toBe(100);
    expect(r.values.get(lin.id)?.value).toBe(42);
    expect(r.values.get(tr.id)).toMatchObject({
      position: { type: 'vec2', x: 5, y: 6 },
      angle: 45,
      scale: 2,
    });
    const set = node('set', { layer: l.id, key: 'x' });
    wire(xy, 'x', set, 'value');
    expect(at(36).values.get(xy.id)?.x).toBe(12);
  });
});

describe('gizmo animation', () => {
  it('interpolates keyframed gizmo channels and validates key storage', () => {
    const { node, at, graph } = fixture();
    const xy = node('gizmoXY', { y: 5 });
    xy.keys = {
      x: [
        { f: 0, v: 0, e: 'Linear' },
        { f: 48, v: 100, e: 'Linear' },
      ],
    };
    const dial = node('gizmoDial', { min: 0, max: 100 });
    dial.keys = {
      value: [
        { f: 0, v: 0, e: 'Linear' },
        { f: 48, v: 100, e: 'Linear' },
      ],
    };
    validateGraph(graph);
    expect(at(0).values.get(xy.id)).toMatchObject({ x: 0, y: 5 });
    expect(at(24).values.get(xy.id)).toMatchObject({ x: 50 });
    expect(at(48).values.get(xy.id)).toMatchObject({ x: 100 });
    expect(at(24).values.get(dial.id)).toMatchObject({ value: 50 });
    const bad = node('gizmoXY');
    bad.keys = { pose: [{ f: 0, v: 1, e: 'Linear' }] };
    expect(() => validateGraph(graph)).toThrow('Invalid node graph');
    delete bad.keys;
    validateGraph(graph);
  });
});

describe('dynamic inputs', () => {
  it('grows join-family inputs and evaluates every wired port', () => {
    const { l, node, wire, at, graph } = fixture();
    const join = node('join');
    join.dyn = 2;
    wire(node('rectangle'), 'geometry', join, 'a');
    wire(node('ellipse'), 'geometry', join, 'b');
    wire(node('line'), 'geometry', join, 'in3');
    wire(node('rectangle'), 'geometry', join, 'in4');
    expect(specFor(join).inputs.map((p) => p.id)).toEqual(['a', 'b', 'in3', 'in4']);
    validateGraph(graph);

    const add = node('combineValues', { op: 'Add' });
    add.dyn = 1;
    wire(node('value', { number: 10 }), 'value', add, 'in5');
    const plain = node('combineValues', { op: 'Add' });
    plain.dyn = 1;

    const text = node('textJoin', { separator: '-' });
    text.dyn = 1;
    wire(node('constString', { text: 'A' }), 'text', text, 'a');
    wire(node('constString', { text: 'B' }), 'text', text, 'b');
    wire(node('constString', { text: 'C' }), 'text', text, 'in3');

    const mix = node('mixer', { mode: 'Sum' });
    mix.dyn = 1;
    wire(node('tone'), 'audio', mix, 'a');
    wire(node('tone'), 'audio', mix, 'b');
    wire(node('tone'), 'audio', mix, 'in3');

    const comp = node('composite');
    comp.dyn = 1;
    wire(node('ref', { layer: l.id }), 'image', comp, 'a');
    wire(node('ref', { layer: l.id }), 'image', comp, 'b');
    wire(node('ref', { layer: l.id }), 'image', comp, 'in3');

    const merge = node('merge3D');
    merge.dyn = 1;
    wire(node('object3D'), 'space', merge, 'a');
    wire(node('object3D'), 'space', merge, 'b');
    wire(node('object3D'), 'space', merge, 'in5');

    const r = at(36);
    expect(r.issues.get(join.id)).toBeUndefined();
    const geo = r.values.get(join.id)?.geometry as { paths?: unknown[] } | undefined;
    expect(geo?.paths).toHaveLength(4);
    expect(r.values.get(add.id)?.value).toBe(16);
    expect(r.values.get(plain.id)?.value).toBe(6);
    expect(r.values.get(text.id)?.text).toBe('A-B-C');
    const bus = r.values.get(mix.id)?.audio as { parts?: { gain: number }[] } | undefined;
    expect(bus?.parts).toHaveLength(3);
    expect(bus!.parts![0]!.gain).toBeCloseTo(bus!.parts![2]!.gain);
    const img = r.values.get(comp.id)?.image as
      | { parts?: { opacity?: number; blend?: string }[] }
      | undefined;
    expect(img?.parts).toHaveLength(3);
    expect(img!.parts![1]!.opacity).toBe(0.5);
    expect(img!.parts![2]!.blend).toBe(img!.parts![1]!.blend);
    expect(r.values.get(merge.id)).toMatchObject({ count: 3 });

    const bad = node('join');
    bad.dyn = 99;
    expect(() => validateGraph(graph)).toThrow('Invalid node graph');
    delete bad.dyn;
    validateGraph(graph);
  });
});

describe('non-destructive evaluation and baking', () => {
  it('samples the original animated property, with a bounded cache and safe bypass, mute, disconnect and detach', () => {
    const { sc, group, l, at } = fixture();
    insertKey(l, 'x', 0, 160, 'Linear');
    insertKey(l, 'x', 30, 310, 'Linear');
    group.nodeGraph = starterGraph(l.id);
    const [, math, set] = group.nodeGraph.nodes;
    math.values.b = 42;
    const before = copy(l);
    expect(baseValue(l, 'x', 12, sc)).toBe(220);
    expect(val(l, 'x', 12, sc)).toBe(262);
    expect(at(12)).toBe(at(12));
    expect(at(12).values.get(set.id)?.value).toBe(262);
    for (const f of [24, 3, 15, 9, 21, 7, 0, 12]) expect(val(l, 'x', f, sc)).toBe(202 + 5 * f);
    expect(l).toEqual(before);
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(val(l, 'x', 12, sc)).toBe(220);
    group.nodeGraph.disabled = false;
    math.muted = true;
    clearNodeCache();
    expect(val(l, 'x', 12, sc)).toBe(220);
    math.muted = false;
    group.out = 12;
    clearNodeCache();
    expect(val(l, 'x', 12, sc)).toBe(220);
    group.out = sc.n;
    group.nodeGraph.links.pop();
    clearNodeCache();
    expect(val(l, 'x', 12, sc)).toBe(220);
    expect(at(12).issues.get(set.id)).toMatch(/Connect Value/);
    delete l.folder;
    clearNodeCache();
    expect(at(12).issues.get(group.nodeGraph.nodes[0].id)).toMatch(/group/);
  });

  it('evaluates dynamic properties, per-effect settings, masks and switches without mutating the source', () => {
    const { sc, l, control } = fixture('text');
    l.fx.push({ id: 'fx', type: 'blur' });
    l.masks.push({ id: 'mask', mode: 'Add', kind: 'Ellipse' });
    l.pins.push({ id: 'pin', x: 0, y: 0, r: 10 });
    l.props.masksoft = { v: 3, keys: [], label: 'Mask 1 · Feather' };
    l.props.driver = { v: 1, keys: [], custom: true, label: 'Speed' };
    const available = Object.fromEntries(channelsFor(l));
    expect(available).toMatchObject({
      fx: 'Gaussian Blur · Radius',
      masksoft: 'Mask 1 · Feather',
      pinx: 'Pin 1 · X',
      nodeRadius_pin: 'Pin 1 · Radius',
      driver: 'Speed',
      source: 'Time remap',
    });
    const before = copy(l);
    control('fx', 200);
    control('nodeFx_fx', 0);
    control('nodeInverse_mask', 1);
    control('nodeMode_mask', 2);
    control('masksoft', 9);
    control('pinx', 38);
    control('nodeRadius_pin', 25);
    control('driver', 2);
    control('nodeAlign', 2);
    control('nodeBold', 1);
    control('nodeVisible', 0);
    const resolved = layerAt(l, sc, 42);
    expect(resolved).toMatchObject({
      align: 'right',
      pins: [{ r: 25 }],
      bold: true,
      fx: [{ off: true }],
      masks: [{ mode: 'Intersect', inverse: true }],
    });
    expect(isVisible(l, sc, 42)).toBe(false);
    expect(val(l, 'fx', 42, sc)).toBe(100);
    expect(val(l, 'masksoft', 42, sc)).toBe(9);
    expect(val(l, 'pinx', 42, sc)).toBe(38);
    expect(val(l, 'driver', 42, sc)).toBe(2);
    expect(l).toEqual(before);
  });

  it('writes both endpoints, preserves untouched curves, allows edits and rebaking, and restores exact originals', () => {
    const { sc, group, l } = fixture();
    insertKey(l, 'x', 0, 20, 'Linear');
    insertKey(l, 'x', 6, 80, 'Linear');
    insertKey(l, 'x', 12, 20, 'Linear');
    group.nodeGraph = starterGraph(l.id);
    const math = group.nodeGraph.nodes[1];
    math.values.b = 100;
    const original = copy(l.props.x);
    const targets = bakeTargets(sc, group, 4);
    expect(bakeRange(sc, targets, 3, 8, 2)).toBe(4);
    expect(l.props.x.keys.map((k) => k.f)).toEqual([0, 3, 5, 7, 8, 12]);
    expect(val(l, 'x', 4, sc)).toBe(160);
    expect(driven(l, 'x', 4, sc)).toBeUndefined();
    expect(baseValue(l, 'x', 2, sc)).toBe(40);
    insertKey(l, 'x', 4, 999);
    math.values.b = 200;
    clearNodeCache();
    expect(val(l, 'x', 4, sc)).toBe(999);
    expect(val(l, 'x', 2, sc)).toBe(240);
    expect(bakeRange(sc, bakeTargets(sc, group, 4), 7, 9)).toBe(3);
    expect(l.props.x.bake?.ranges).toEqual([[3, 9]]);
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(val(l, 'x', 8, sc)).toBe(260);
    expect(val(l, 'x', 2, sc)).toBe(40);
    restoreChannel(l, 'x');
    expect(l.props.x).toEqual(original);
    expect(val(l, 'x', 4, sc)).toBe(60);
    expect(() => bakeRange(sc, targets, 1, 3, 0)).toThrow('Invalid bake range');
  });

  it('honors timeline edits outside a baked interval and ignores locked members', () => {
    const { sc, group, l, control } = fixture();
    control('opacity', 25);
    l.lock = true;
    expect(bakeTargets(sc, group, 0)).toEqual([]);
    l.lock = false;
    expect(bakeRange(sc, bakeTargets(sc, group, 0), 10, 12)).toBe(3);
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(val(l, 'opacity', 5, sc)).toBe(100);
    insertKey(l, 'opacity', 5, 60);
    syncUnbaked(l.props.opacity);
    expect(val(l, 'opacity', 5, sc)).toBe(60);
    expect(val(l, 'opacity', 11, sc)).toBe(25);
    restoreChannel(l, 'opacity');
    expect(l.props.opacity.keys).toEqual([{ v: 60, f: 5, e: 'Ease In Out' }]);
  });

  it('samples all input curves before writing any outputs and resolves nested owners deterministically', () => {
    const { sc, group, l, node, wire, control } = fixture('shape');
    const source = node('ref', { layer: l.id, key: 'x' }),
      output = node('set', { layer: l.id, key: 'y' });
    control('x', 120);
    wire(source, 'value', output, 'value');
    expect(bakeRange(sc, bakeTargets(sc, group, 0), 0, 2)).toBe(6);
    expect(val(l, 'y', 0, sc)).toBe(400);
    expect(val(l, 'x', 0, sc)).toBe(120);
    const nested = {
      ...makeLayer('group', 'Nested', '', sc),
      nodeGraph: starterGraph(l.id),
      folder: group.id,
    };
    sc.layers.push(nested);
    nested.nodeGraph.nodes[1].values.b = 18;
    l.folder = nested.id;
    clearNodeCache();
    expect(val(l, 'x', 5, sc)).toBe(418);
    nested.nodeGraph.disabled = true;
    clearNodeCache();
    expect(val(l, 'x', 5, sc)).toBe(120);
    expect(val(l, 'y', 5, sc)).toBe(400);
  });

  it('offers original text and color sockets and routes overrides without rewriting layer data', () => {
    const { sc, l, node, wire, at } = fixture('text');
    l.text = 'Title';
    l.fill = '#ff7700';
    const text = node('getText', { layer: l.id }),
      color = node('getColor', { layer: l.id });
    const caption = node('format', { prefix: 'Frame ' }),
      clock = node('time');
    wire(clock, 'frame', caption, 'value');
    wire(caption, 'text', node('setText', { layer: l.id }), 'text');
    wire(node('color', { color: '#1db48c' }), 'color', node('setColor', { layer: l.id }), 'color');
    expect(at(28).values.get(text.id)?.text).toBe('Title');
    expect(at(28).values.get(color.id)?.color).toBe('#ff7700');
    expect(layerAt(l, sc, 28)).toMatchObject({ text: 'Frame 28', fill: '#1db48c' });
    expect(l).toMatchObject({ text: 'Title', fill: '#ff7700' });
  });
});

describe('procedural, timing and media signals', () => {
  it('combines time, arithmetic, Boolean routing, imported values and deterministic physics when seeking backward', () => {
    const { node, wire, at } = fixture();
    const time = node('time'),
      compare = node('compare', { b: 20 }),
      pick = node('switch', { a: -2 }),
      gravity = node('gravity', { gravity: 100 }),
      noise = node('noise');
    const data = node('data', { mode: 'Loop' });
    data.samples = parseSamples('frame,v\n0,8\n1,9');
    wire(time, 'frame', compare, 'a');
    wire(compare, 'value', pick, 'condition');
    wire(gravity, 'value', pick, 'b');
    expect(at(24).values.get(pick.id)?.value).toBe(50);
    expect(at(1).values.get(pick.id)?.value).toBe(-2);
    expect(at(35).values.get(data.id)?.value).toBe(9);
    const sample = at(15).values.get(noise.id)?.value;
    at(56);
    clearNodeCache();
    expect(at(15).values.get(noise.id)?.value).toBe(sample);
    expect(parseSamples('[1,3.5,-7]')).toEqual([1, 3.5, -7]);
    expect(() => parseSamples('[1,null]')).toThrow();
    expect(() => parseSamples('a,b\n1,NaN')).toThrow();
  });
  it('generates bounded geometry, samples splines, and bakes a motion path to standalone offsets', () => {
    const { sc, group, l, node, wire, at } = fixture('shape');
    const generated = transformGeometry(radial('ellipse', 5, 8, 500), 4, 5, 0, 1, 5000);
    expect(generated.paths.reduce((acc, p) => acc + p.points.length, 0)).toBeLessThanOrEqual(8192);
    const line = node('line', { endX: 30, endY: 40 }),
      motion = node('setPath', { layer: l.id, progress: 50 });
    l.orient = true;
    wire(line, 'geometry', motion, 'geometry');
    wire(line, 'geometry', node('geometryOut'), 'geometry');
    const shape = at(15).images[0].parts[0].geometry!;
    expect(samplePath(shape, 0.5)).toMatchObject({ x: 15, y: 20, length: 50 });
    expect(layerAt(l, sc, 15).path).toEqual([
      [0, 0],
      [30, 40],
    ]);
    expect(bakeRange(sc, bakeTargets(sc, group, 15), 14, 15)).toBe(6);
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(l.path).toBeUndefined();
    expect(liveNumber(l, 'motionX', 15, sc)).toBe(15);
    expect(liveNumber(l, 'motionY', 15, sc)).toBe(20);
    expect(liveNumber(l, 'motionAngle', 15, sc)).toBeCloseTo(53.13, 2);
    expect(liveNumber(l, 'motionAngle', 16, sc)).toBeUndefined();
  });
  it('uses scene time to drive footage timing, playback switches and image processing', () => {
    const { sc, group, l, node, wire, control, at } = fixture('video');
    l.in = 10;
    l.out = 60;
    l.srcLength = 50;
    const clock = node('videoTime', { speed: 0.5, base: 1 }),
      set = node('set', { key: 'source', layer: l.id });
    wire(clock, 'frame', set, 'value');
    control('nodeBlendFrames', 1);
    const src = node('ref', { layer: l.id }),
      filter = node('filter', { amount: 32 }),
      out = node('imageOut');
    wire(src, 'image', filter, 'image');
    wire(filter, 'image', out, 'image');
    expect(localTime(l, 30, sc)).toBe(16);
    expect(layerAt(l, sc, 30).blending).toBe(true);
    expect(at(30).replaceImage.has(l.id)).toBe(true);
    expect(at(30).images[0].parts[0].filters?.[0]).toEqual({ name: 'Blur (px)', amount: 32 });
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(localTime(l, 30, sc)).toBe(20);
    expect(sceneFrame(sc, 30).images.size).toBe(0);
  });
  it('preserves the order and settings of classic effects and image filters in the graph', () => {
    const { l, node, wire, at } = fixture('image');
    const src = node('ref', { layer: l.id });
    const filter = node('filter', { amount: 12 });
    const effect = node('layerEffect', { effect: 'Glow', amount: 30, mix: 50, color: '#123456' });
    const output = node('imageOut');
    wire(src, 'image', filter, 'image');
    wire(filter, 'image', effect, 'image');
    wire(effect, 'image', output, 'image');
    const ops = at(0).images[0].parts[0].operations!;
    expect(ops.map((op) => op.kind)).toEqual(['filter', 'layerEffect']);
    expect(ops[1]).toMatchObject({ effect: { type: 'glow', color: '#123456' }, amount: 30, mix: 0.5 });
  });
  it('routes stereo audio once, applies gain and pan, and supports a separate file tap', () => {
    const { sc, group, l, node, wire } = fixture('audio');
    l.src = 'test-samples';
    sources[l.src] = waveSource([new Float32Array(1000).fill(0.5)], 1000);
    try {
      const ref = node('ref', { layer: l.id }),
        gain = node('volume', { pan: -100, gain: -6.02059991328 }),
        out = node('audioOut'),
        file = node('file');
      wire(ref, 'audio', gain, 'audio');
      wire(gain, 'audio', out, 'audio');
      wire(ref, 'audio', file, 'audio');
      const [left, right] = mixAudio(sc, 0, 6, 1, 1000);
      expect(left).toHaveLength(250);
      expect(left[20]).toBeCloseTo(0.25);
      expect(right[20]).toBe(0);
      const tap = mixAudio(sc, 0, 6, 1, 1000, 0, { group: group.id, node: file.id });
      expect(tap[1][20]).toBe(0.5);
      group.nodeGraph.disabled = true;
      clearNodeCache();
      expect(mixAudio(sc, 0, 6, 1, 1000)[1][20]).toBe(0.5);
    } finally {
      delete sources[l.src];
    }
  });
  it('adds only routed synthesized sound and stops when bypassed', () => {
    const { sc, group, node, wire } = fixture();
    const tone = node('tone', { gain: -20, frequency: 100 }),
      out = node('audioOut');
    wire(tone, 'audio', out, 'audio');
    expect(mixAudio(sc, 0, 2, 1, 8000)[0][20]).toBeCloseTo(0.1, 4);
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(mixAudio(sc, 0, 2, 1, 8000)[0].every((x) => x === 0)).toBe(true);
  });
});

describe('nested scenes and drawn geometry', () => {
  it('isolates property overrides between composition instances that share a graph', () => {
    const { sc, group, l } = fixture('shape');
    group.nodeGraph = starterGraph(l.id);
    group.nodeGraph.nodes[1].values.b = 8;
    const outer = makeScene(),
      comp = makeLayer('comp', 'Copy', '', outer);
    comp.overrides = [{ id: l.id, key: 'x', k: 'x' }];
    outer.layers.push(comp);
    comp.props.x.v = 12;
    const first = instanceScene(comp, outer, 24, sc);
    comp.props.x.v = 40;
    const second = instanceScene(comp, outer, 24, sc);
    expect(val(first.layers[1], 'x', 24, first)).toBe(20);
    expect(val(second.layers[1], 'x', 24, second)).toBe(48);
    expect(val(l, 'x', 24, sc)).toBe(408);
    expect(l.props.x.v).toBe(400);
  });
  it('keeps the original morph target when driving a shape with a different point count', () => {
    const { sc, l, node, wire } = fixture('shape');
    l.points = [
      [0, 1],
      [0, 0],
      [1, 1],
    ];
    l.morphTo = copy(l.points);
    wire(node('ellipse'), 'geometry', node('setPath', { mode: 'Shape outline', layer: l.id }), 'geometry');
    const frame = layerAt(l, sc, 7);
    expect(frame.points).toHaveLength(64);
    expect(frame.morphTo).toBeUndefined();
    expect(l.morphTo).toHaveLength(3);
  });
});

describe('baked animation without the live graph', () => {
  it('keeps a baked mute in the audio mix after removing the graph group', () => {
    const { sc, group, l, control } = fixture('audio');
    l.src = 'test-baked-audio';
    sources[l.src] = waveSource([new Float32Array(1600).fill(0.5)], 1600);
    try {
      control('nodeMute', 1);
      expect(bakeRange(sc, bakeTargets(sc, group, 2), 2, 4)).toBe(3);
      sc.layers = [l];
      delete l.folder;
      clearNodeCache();
      expect(mixAudio(sc, 2, 3, 1, 2400)[0].every((v) => v === 0)).toBe(true);
      expect(mixAudio(sc, 5, 1, 1, 2400)[0][0]).toBeGreaterThan(0);
    } finally {
      delete sources[l.src];
    }
  });
});
