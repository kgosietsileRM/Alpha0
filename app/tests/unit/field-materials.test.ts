import { exposeSlot } from '@/nodes/groupSlots';
import { directoryAt, encapsulate, innerSignals, suggestType } from '@/nodes/modules';
import { insertRelay } from '@/nodes/network';
import { recipe } from '@/nodes/recipes';
import { nodeKinds, catalog, subcategoryFor } from '@/nodes/catalog';
import { describe, it, expect } from 'vitest';
import { copy } from '@/model/math';
import { fixture } from './nodeFixture';
import { compileGraph, evaluateGraph, asPicture } from '@/nodes/evaluate';
import { connect, validateGraph } from '@/nodes/graph';
import { uvSample, pointDomain, reader } from '@/nodes/element';
import { objectSignal } from '@/nodes/fields';
import { rectangle } from '@/nodes/geometry';
import { textureSetup, textureSlot } from '@/nodes/textures';
import {
  addImage,
  addPattern,
  applyGrade,
  feeding,
  grades,
  patterns,
  updateDraft,
  useSwatch,
} from '@/surface/looks';
import { ids, surface } from '@/surface/model';
import { existing, objectPath } from '@/surface/open';
import { mixMaterials } from '@/surface/shaderFlow';
import { specFor } from '@/nodes/catalog';
import { finishPages } from '@/nodes/layout';

describe('Field domains', () => {
  it('applies arithmetic to each point and displaces only the selected half without mutating input geometry', () => {
    const { node, wire, at } = fixture();
    const rect = node('rectangle', { width: 100, height: 60 }),
      pos = node('positionField'),
      idx = node('indexField');
    const calc = node('calcField', { op: 'Multiply' }),
      amt = node('value', { number: 10 }),
      east = node('compareField', { b: 0 }),
      move = node('setPosition');
    wire(idx, 'index', calc, 'a');
    wire(amt, 'value', calc, 'b');
    wire(pos, 'x', east, 'a');
    wire(rect, 'geometry', move, 'geometry');
    wire(east, 'selection', move, 'selection');
    wire(calc, 'field', move, 'y');
    const r = at(0);
    expect([...r.issues.values()]).toEqual([]);
    const a = objectSignal(r.values.get(rect.id)?.geometry, 'geometry')!,
      b = objectSignal(r.values.get(move.id)?.geometry, 'geometry')!;
    expect(a).toEqual(rectangle(100, 60));
    expect(b.paths[0].points).toEqual([
      [-50, -30],
      [50, -20],
      [50, 50],
      [-50, 30],
    ]);
    expect(pointDomain(a)[0].map((p) => [p.u, p.v])).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
  });
  it('captures an attribute, filters points and converts the same field to selected statistics and a sampled signal', () => {
    const { node, wire, at } = fixture();
    const rect = node('rectangle'),
      idx = node('indexField'),
      capture = node('captureField'),
      compare = node('compareField', { b: 1 });
    const split = node('separateField'),
      attr = node('attributeField'),
      stats = node('statsField'),
      sample = node('sampleField', { index: 1 });
    wire(rect, 'geometry', capture, 'geometry');
    wire(idx, 'index', capture, 'field');
    wire(idx, 'index', compare, 'a');
    wire(capture, 'geometry', split, 'geometry');
    wire(compare, 'selection', split, 'selection');
    wire(split, 'geometry', sample, 'geometry');
    wire(attr, 'field', sample, 'field');
    wire(split, 'geometry', stats, 'geometry');
    wire(capture, 'field', stats, 'field');
    const r = at(0);
    expect(r.values.get(sample.id)).toMatchObject({ count: 2, value: 3 });
    expect(r.values.get(stats.id)).toMatchObject({ count: 2, min: 2, max: 3, sum: 5, mean: 2.5, sd: 0.5 });
    expect(objectSignal(r.values.get(split.id)?.rest, 'geometry')!.paths[0].points.length).toBe(2);
  });
  it('computes stable contour normals for either winding and samples continuously weighted normal offsets', () => {
    const { node, at, wire } = fixture();
    const line = node('line'),
      idx = node('indexField'),
      m = node('setPosition', { normal: 20 });
    wire(line, 'geometry', m, 'geometry');
    wire(idx, 'factor', m, 'selection');
    expect(objectSignal(at(0).values.get(m.id)?.geometry, 'geometry')!.paths[0].points).toEqual([
      [0, 0],
      [200, -20],
    ]);
    const rect = rectangle(100, 100),
      top = pointDomain(rect)[0][0];
    rect.paths[0].points.reverse();
    const reverse = pointDomain(rect)[0][3];
    expect(top.nx).toBeCloseTo(-Math.SQRT1_2);
    expect(top.ny).toBeCloseTo(reverse.ny);
    expect(top.nx).toBeCloseTo(reverse.nx);
  });
  it('uses context-dependent XYZ and normals per mesh vertex and index per instance', () => {
    const { node, wire, at } = fixture();
    const obj = node('object3D'),
      other = node('object3D'),
      merge = node('merge3D'),
      idx = node('indexField'),
      objField = node('objectField'),
      pos = node('positionField'),
      vertex = node('vertexField', { normal: 2, factor: 3 });
    wire(obj, 'space', merge, 'a');
    wire(other, 'space', merge, 'b');
    wire(merge, 'space', objField, 'space');
    wire(idx, 'index', objField, 'y');
    wire(objField, 'space', vertex, 'space');
    wire(pos, 'x', vertex, 'x');
    const result = at(0).values.get(vertex.id)?.space;
    if (typeof result !== 'object' || result.type !== 'space') throw Error('Expected space output');
    expect(result.items.map((i) => i.v.y)).toEqual([0, 1]);
    expect(result.items[0].offsets![0]({ ...uvSample(0, 0), x: 2 })).toEqual([6, 0, 6]);
  });
  it('can broadcast numeric values, but requires an explicit domain reduction before a scalar sink', () => {
    const { node, wire, graph, at } = fixture();
    const constant = node('value', { number: 7 }),
      uv = node('uvField'),
      m = node('calcField'),
      read = node('evaluateField', { u: 0.25 }),
      sink = node('math');
    wire(constant, 'value', m, 'a');
    wire(uv, 'u', m, 'b');
    wire(m, 'field', read, 'field');
    expect(connect(graph, { from: m.id, output: 'field', to: sink.id, input: 'a' })).toMatch(/field/);
    wire(read, 'value', sink, 'a');
    const r = at(0);
    expect(r.values.get(sink.id)?.value).toBe(7.25);
    const field = reader(r.values.get(m.id)?.field);
    expect(field(uvSample(0.75, 0.25))).toBe(7.75);
  });
  it('packs RGBA at texel centers, maps ramps and converts flat height to tangent-space normals', () => {
    const { node, wire, at } = fixture();
    const u = node('uvField'),
      pack = node('packMap', { resolution: 16, b: 0.5, a: 1 }),
      ramp = node('rampMap', { low: '#000000', mid: '#ffffff', high: '#ffffff', resolution: 16 }),
      normal = node('normalMap', { resolution: 16, field: 1 });
    wire(u, 'u', pack, 'r');
    wire(u, 'v', pack, 'g');
    wire(u, 'u', ramp, 'field');
    const read = (id: string) => asPicture(at(0).values.get(id)?.image)!.parts[0].raster!.pixels();
    const px = read(pack.id);
    expect([...px.slice(0, 4)]).toEqual([8, 8, 128, 255]);
    expect([...px.slice(-4)]).toEqual([247, 247, 128, 255]);
    const rampPixels = read(ramp.id);
    expect(rampPixels[0]).toBeLessThan(rampPixels[8 * 4]);
    expect([...read(normal.id).slice(0, 4)]).toEqual([128, 128, 255, 255]);
  });
});

describe('Material graphs', () => {
  it('opens an object once, preserves the 3D member and routes all map sockets and coat parameters', () => {
    const { l, sc, graph, at, node, wire } = fixture();
    l.space = { role: 'Block', shape: 'Sphere' };
    const pbr = objectPath(sc, l, 0)!;
    expect(pbr).toBe(existing(sc, l));
    expect(objectPath(sc, l, 0)).toBe(pbr);
    expect(graph.nodes).toHaveLength(2);
    const texture = node('rampMap');
    for (const k of ids) wire(texture, 'image', pbr, k);
    Object.assign(pbr.values, { coat: 77, transmit: 47, ior: 1.7, normalScale: 29 });
    const r = at(0),
      mat = r.surfaces?.get(l.id);
    expect(mat?.texture).toBe(r.values.get(texture.id)?.image);
    expect(Object.keys(mat!.maps!).sort()).toEqual(ids.filter((k) => k !== 'base').sort());
    expect(mat).toMatchObject({ coat: 77, transmit: 47, ior: 1.7, normalScale: 29 });
    expect(sc.layers.filter((t) => t.id === l.id)).toEqual([l]);
    expect(finishPages.flatMap((p) => p.keys).sort()).toEqual(
      [...specFor(pbr).inputs, ...specFor(pbr).controls].map((p) => p.id).sort()
    );
  });
  it('keeps a model’s Original route until explicitly enabled and mixes physical properties', () => {
    const { l, sc, group, graph, at } = fixture();
    l.space = { role: 'Model', shading: 'Original' };
    const pbr = objectPath(sc, l, 0)!,
      out = graph.nodes[1];
    expect(out.values.route).toBe('Original');
    expect(at(0).surfaces?.get(l.id)).toBeUndefined();
    out.values.route = 'Apply to object';
    pbr.values.color = '#000000';
    pbr.values.roughness = 20;
    const a = evaluateGraph(compileGraph(sc, group), 1, { read: () => 0 }).surfaces!.get(l.id)!;
    const b = { ...a, color: '#ffffff', rough: 80 };
    expect(mixMaterials(a, b, 0.5)).toMatchObject({ color: '#808080', rough: 50 });
    expect(mixMaterials(a, b, 0)).toBe(a);
    expect(mixMaterials(a, b, 1)).toBe(b);
  });
  it('keeps material experiments isolated, prunes abandoned helper nodes, and never discards a pre-existing branch', () => {
    const { graph, node } = fixture(),
      mat = node('pbrSurface'),
      extra = node('value'),
      stable = new Set([mat.id, extra.id]);
    const snapshot = copy(graph);
    let next = graph;
    for (const p of patterns) {
      next = updateDraft(next, stable, mat.id, (g, t) => addPattern(g, t, 'base', p, true));
      expect(next.nodes).toHaveLength(6);
      expect(feeding(next, mat.id, 'normal')?.kind).toBe('normalMap');
    }
    for (const k of ids) {
      next = updateDraft(next, stable, mat.id, (g, t) => addPattern(g, t, k, 'Bricks'));
      expect(feeding(next, mat.id, k)).toBeTruthy();
    }
    next = updateDraft(next, stable, mat.id, (g, t) => addImage(g, t, 'base', 'asset'));
    expect(feeding(next, mat.id, 'base')?.values.asset).toBe('asset');
    const m = surface('Ink');
    for (const k of ids) m.maps[k].enabled = true;
    next = updateDraft(next, stable, mat.id, (g, t) => useSwatch(g, t, m));
    expect(next.nodes).toHaveLength(3);
    expect(next.links).toHaveLength(8);
    for (const p of grades) {
      next = updateDraft(next, stable, mat.id, (_, t) => applyGrade(t, p));
      expect(next.links).toHaveLength(8);
      expect(next.nodes[0].values.color).toBe(p.sample);
    }
    expect(graph).toEqual(snapshot);
  });
  it('samples decoded image bytes only when requested, including individual scalar channels and packed maps', () => {
    const { node, wire, sc, group } = fixture();
    const tex = node('imageMap', { resolution: 16, asset: 'A' }),
      read = node('evaluateField');
    wire(tex, 'g', read, 'field');
    let decodes = 0;
    const r = evaluateGraph(compileGraph(sc, group), 0, {
      read: () => 0,
      tile: ({ size }) => {
        decodes++;
        const data = new Uint8ClampedArray(size * size * 4);
        for (let i = 0; i < size * size; i++) data.set([0, 68, 132, 255], i * 4);
        return data;
      },
    });
    expect(r.values.get(read.id)?.value).toBeCloseTo(68 / 255);
    const map = asPicture(r.values.get(tex.id)?.image)!.parts[0].raster!;
    expect([...map.pixels().slice(0, 4)]).toEqual([0, 68, 132, 255]);
    expect(decodes).toBe(1);
  });
  it('builds an ordinary procedural chain and matches texture names without replacing occupied sockets', () => {
    const { graph: g, node } = fixture();
    const mat = node('pbrSurface');
    textureSetup(g, { x: 0, y: 0 }, mat);
    const ramp = feeding(g, mat.id, 'base')!;
    expect(ramp.kind).toBe('rampMap');
    expect(feeding(g, ramp.id, 'field')?.values.pattern).toBe('Marble');
    expect(textureSlot('Paper_Smoothness.2k.exr')).toBe('gloss');
    expect(textureSlot('Stone-Ambient_Occlusion.png')).toBe('ao');
    const names = [
      'Glass.ORM.png',
      'Glass.BaseColor.png',
      'Glass_normal.png',
      'Glass_emission.webp',
      'Glass_height.jpg',
    ];
    textureSetup(
      g,
      { x: 0, y: 0 },
      mat,
      names.map((name, j) => ({ name, type: 'image', id: 'm' + j }))
    );
    expect(feeding(g, mat.id, 'base')).toBe(ramp);
    expect(feeding(g, mat.id, 'ao')?.values.channel).toBe('Red');
    expect(feeding(g, mat.id, 'rough')?.values.channel).toBe('Green');
    expect(feeding(g, mat.id, 'metal')?.values.channel).toBe('Blue');
    expect(feeding(g, mat.id, 'height')?.values.asset).toBe('m4');
    validateGraph(g);
  });
});

describe('Live studies and advanced texture setups', () => {
  it('finds a nested finish through reroutes and stays in the evaluated placement on reopen', () => {
    const { group, graph: g, sc, l, node, wire } = fixture();
    l.space = { role: 'Block', shape: 'Sphere' };
    const pbr = objectPath(sc, l, 0)!;
    insertRelay(g, g.links[0], { x: 274, y: 50 });
    const m = node('math', { b: 4 }),
      v = node('value', { number: 17 });
    wire(v, 'value', m, 'a');
    wire(m, 'value', pbr, 'roughness');
    const child = suggestType(g, [pbr.id, m.id]);
    const socket = exposeSlot(child, 'inputs', m.id, 'b');
    const inner = encapsulate(g, child);
    inner.values[socket.id] = 11;
    const parent = suggestType(g, [inner.id]);
    const outer = encapsulate(g, parent),
      defs = [child, parent];
    const found = existing(sc, l, defs)!;
    expect(found.id).toBe(outer.id + '/' + inner.id + '/' + pbr.id);
    const dir = directoryAt(group, defs, found.id.split('/').slice(0, -1));
    expect(dir.line).toEqual([parent, child]);
    expect(dir.group.nodeGraph).toBe(child.body);
    expect(dir.group.instancePath).toBe(dir.prefix);
    const frame = evaluateGraph(compileGraph(sc, group, false, defs, found.id), 0, { read: () => 0 });
    expect(innerSignals(frame, dir.prefix).values.get(pbr.id)?.surface).toMatchObject({ rough: 28 });
    expect(frame.surfaces).toBeUndefined();
    outer.muted = true;
    expect(existing(sc, l, defs)!.id).toBe(found.id);
    expect(directoryAt(group, [parent], dir.path).line).toEqual([parent]);
  });
  it('imports DirectX normals, flips only the green channel and keeps its original scalar outputs', () => {
    const { group, graph: g, sc, node } = fixture();
    const pbr = node('pbrSurface');
    const images = ['A_NORMAL-DX.png', 'A_BaseColor.png', 'A_Gloss.png'].map((name, j) => ({
      name,
      id: 'map' + j,
      type: 'image' as const,
    }));
    textureSetup(g, { x: 0, y: 0 }, pbr, images);
    const normal = feeding(g, pbr.id, 'normal')!;
    expect(normal.values.channel).toBe('Normal flip Y');
    expect(feeding(g, pbr.id, 'rough')?.values.channel).toBe('Invert');
    expect(textureSlot('Warm_Birch.png')).toBeUndefined();
    for (const n of g.nodes) if (n.kind === 'imageMap') n.values.resolution = 16;
    const r = evaluateGraph(compileGraph(sc, group), 0, {
      read: () => 0,
      tile: ({ size }) => {
        const data = new Uint8ClampedArray(size * size * 4);
        for (let i = 0; i < data.length; i += 4) data.set([128, 27, 240, 255], i);
        return data;
      },
    });
    const ports = r.values.get(normal.id)!;
    expect([...asPicture(ports.image)!.parts[0].raster!.pixels().slice(0, 4)]).toEqual([128, 228, 240, 255]);
    expect(reader(ports.g, () => -1)(uvSample(0.25, 0.75, 0, 16))).toBeCloseTo(27 / 255);
    const saved = copy(g);
    expect(() => textureSetup(g, { x: 0, y: 0 }, pbr)).toThrow(/connected/);
    expect(g).toEqual(saved);
  });
  it('has animated examples that drive a path with audio and light a procedural surface', () => {
    const { sc, group } = fixture();
    expect(nodeKinds.filter((k) => catalog[k].category === 'Material')).toHaveLength(64);
    expect(nodeKinds.filter((k) => subcategoryFor(k) === 'Fields')).toHaveLength(31);
    for (const name of ['petals', 'opal'] as const) {
      const g = recipe(name, [], '', sc);
      validateGraph(g);
      const program = compileGraph(sc, { ...group, nodeGraph: g });
      const at = (f: number) => evaluateGraph(program, f, { read: () => 0 });
      const a = at(0),
        b = at(49);
      expect(a.issues.size).toBe(0);
      expect(a.audio).toHaveLength(0);
      expect(a.images.length).toBeGreaterThan(0);
      expect(g.frames).toHaveLength(3);
      if (name === 'petals') {
        const set = g.nodes.find((t) => t.kind === 'setPosition')!;
        expect(a.values.get(set.id)?.geometry).not.toEqual(b.values.get(set.id)?.geometry);
      } else {
        const map = g.nodes.find((t) => t.kind === 'mappingField')!;
        expect(a.inputs.get(map.id)?.angle).not.toEqual(b.inputs.get(map.id)?.angle);
      }
    }
  });
});
