import { exposeSlot, removeSlot, terminal } from '@/nodes/groupSlots';
import { describe, it, expect } from 'vitest';
import { newProject } from '@/model/factory';
import { copy } from '@/model/math';
import { validateDoc } from '@/engine/io';
import { specFor } from '@/nodes/catalog';
import { compileGraph, evaluateGraph, asSound } from '@/nodes/evaluate';
import { cloneSubgraph } from '@/nodes/files';
import { createNode, removeNodes, validateGraph } from '@/nodes/graph';
import { cardHeight, cardWidth, portAt } from '@/nodes/layout';
import {
  bindTypes,
  bundled,
  cloneTypes,
  dependencies,
  encapsulate,
  expand,
  face,
  instance,
  makeUnique,
  suggestType,
  syncTypes,
  unpack,
} from '@/nodes/modules';
import {
  arrange,
  bypassNodes,
  chain,
  enclose,
  insideBox,
  insertRelay,
  linkPair,
  mergeNodes,
  release,
  replaceKind,
  reroutes,
  shiftNotes,
  shownIn,
  spareNodes,
  swap,
} from '@/nodes/network';
import type { GraphNode } from '@/nodes/types';
import { guideSpan } from '@/nodes/types';
import { fixture } from './nodeFixture';

function rig() {
  const f = fixture(),
    { graph: g, node, wire, group, sc } = f,
    doc = newProject();
  const source = node('value', { number: 3 }),
    scale = node('math', { op: 'Multiply', b: 2 }),
    offset = node('math', { b: 5 }),
    dest = node('math', { b: 1 });
  wire(source, 'value', scale, 'a');
  wire(scale, 'value', offset, 'a');
  wire(offset, 'value', dest, 'a');
  const ids = [scale.id, offset.id],
    d = suggestType(g, ids, 'Multiply and add');
  d.category = 'Signal rack';
  d.description = 'Two math nodes.';
  expect(d.inputs).toHaveLength(1);
  expect(d.outputs).toHaveLength(1);
  const end = exposeSlot(d, 'inputs', scale.id, 'b');
  exposeSlot(d, 'inputs', offset.id, 'b');
  end.title = 'Factor';
  d.outputs[0].title = 'Sum';
  const linked = encapsulate(g, d);
  doc.nodeTypes = [d];
  doc.scenes = { [sc.id]: sc };
  doc.root = sc.id;
  const run = () => {
    expect(syncTypes(doc)).toBeUndefined();
    const r = evaluateGraph(compileGraph(sc, group, false, doc.nodeTypes), 0, { read: () => 0 });
    expect(r.issues.size).toBe(0);
    return (n: GraphNode) => r.values.get(n.id)?.[n.component?.outputs[0]?.id ?? 'value'];
  };
  return { ...f, ids, doc, g, d, linked, source, scale, offset, dest, end, run };
}

describe('Project-scoped custom nodes', () => {
  it('exposes boundary ports, preserves external cables and runs the shared definition once per placement', () => {
    const { g, linked, d, dest, source, run } = rig();
    expect(specFor(linked).inputs.map((p) => p.title)).toContain('Factor');
    expect(g.links[0]).toMatchObject({ from: source.id, to: linked.id, input: d.inputs[0].id });
    expect(g.links[1]).toMatchObject({ from: linked.id, to: dest.id, output: d.outputs[0].id });
    const other = instance(d);
    g.nodes.push(other);
    other.values[d.inputs[0].id] = 10;
    const read = run();
    expect(read(dest)).toBe(12);
    expect(read(other)).toBe(25);
    d.inputs[1].initial = 4;
    d.name = 'Linked edit';
    d.outputs[0].title = 'Final';
    const next = run();
    expect(next(dest)).toBe(18);
    expect(next(other)).toBe(45);
    expect(specFor(linked)).toMatchObject({ title: 'Linked edit', outputs: [{ title: 'Final' }] });
    expect(expand(g, [d]).nodes.map((t) => t.id)).toHaveLength(8);
    const original = copy(d);
    run();
    expect(d).toEqual(original);
  });
  it('keeps local input overrides, propagates defaults across graph layers and isolates a unique placement', () => {
    const { doc, sc, g, d, end, linked, run } = rig();
    const other = instance(d);
    g.nodes.push(other);
    other.values[d.inputs[0].id] = 4;
    other.values[end.id] = 7;
    const extra = fixture(),
      third = instance(d);
    extra.graph.nodes.push(third);
    third.values[d.inputs[0].id] = 4;
    sc.layers.push(extra.group);
    expect(run()(other)).toBe(33);
    end.initial = 9;
    expect(run()(other)).toBe(33);
    expect(third.component?.inputs.find((p) => p.id === end.id)?.initial).toBe(9);
    delete other.values[end.id];
    expect(run()(other)).toBe(41);
    const own = makeUnique(doc, other);
    d.inputs[2].initial = 100;
    expect(own.id).not.toBe(d.id);
    expect(own.name).toContain('Copy');
    const after = run();
    expect(after(other)).toBe(41);
    expect(after(linked)).toBe(127);
    const more = makeUnique(doc, third);
    expect(more.name).not.toBe(own.name);
  });
  it('rebinds socket snapshots from project definitions on reopen and rejects unknown definitions, stale endpoints and self references', () => {
    const { doc, linked, d } = rig();
    linked.component!.outputs[0].title = 'Ignored';
    const reopened = JSON.parse(JSON.stringify(doc)) as typeof doc;
    validateDoc(reopened);
    const first = reopened.scenes[doc.root].layers[0].nodeGraph!.nodes.find((n) => n.component)!;
    expect(first.component?.outputs[0].title).toBe('Sum');
    expect(syncTypes({ ...doc, nodeTypes: [] }, true)).toMatch(/missing/i);
    const bad = copy(d);
    bad.body.links.find((w) => w.from === terminal(bad.body, 'inputs').id)!.input = 'unknown';
    expect(() => bindTypes([bad], [], true)).toThrow();
    const loop = copy(d);
    loop.body.nodes.push(instance(d));
    expect(() => bindTypes([loop], [], true)).toThrow(/recursive/);
    const duplicate = copy(d);
    duplicate.inputs.push(duplicate.inputs[0]);
    expect(() => bindTypes([duplicate], [], true)).toThrow();
    const polluted = copy(d);
    polluted.inputs[0].id = 'constructor';
    expect(() => bindTypes([polluted], [], true)).toThrow();
  });
  it('checks nested expansion limits and remaps every dependency for import or Make unique', () => {
    const { doc, g, linked, d, run, dest } = rig();
    const outer = suggestType(g, [linked.id], 'Outer');
    doc.nodeTypes!.push(outer);
    const wrap = encapsulate(g, outer);
    expect(run()(dest)).toBe(12);
    const before = copy(g);
    const pack = bundled(doc.nodeTypes!, dependencies(g));
    expect(pack.map((t) => t.name)).toEqual([d.name, 'Outer']);
    const cloned = cloneTypes(pack, [before]);
    expect(cloned.list).toHaveLength(2);
    expect(before.nodes[1].component?.id).toBe(cloned.ids.get(outer.id));
    expect(cloned.list[1].body.nodes[0].component?.id).toBe(cloned.ids.get(d.id));
    bindTypes(cloned.list, [before], true);
    const isolated = makeUnique(doc, wrap);
    expect(isolated.body.nodes[0].component?.id).not.toBe(d.id);
    d.inputs[2].initial = 20;
    expect(run()(dest)).toBe(12);
    let last = d;
    const nested = [d];
    for (let j = 0; j < 4; j++) {
      const nodes = Array.from({ length: 7 }, () => instance(last));
      last = suggestType(
        { version: 1, nodes, links: [] },
        nodes.map((n) => n.id),
        'N' + j
      );
      nested.push(last);
    }
    expect(() => bindTypes(nested, [])).toThrow(/expanded/);
  });
  it('unpacks into fresh local ids, with the same overrides, frame and note attachments', () => {
    const { g, linked, d, end, run, dest } = rig();
    linked.values[end.id] = 10;
    const id = d.body.nodes[0].id;
    enclose(
      d.body,
      d.body.nodes.filter((t) => !t.slots).map((t) => t.id),
      'Inside',
      '#aa22dd'
    );
    d.body.notes = [{ id: 'a', text: 'first', x: 30, y: 70, width: 180, color: '#ffffff', anchor: id }];
    expect(run()(dest)).toBe(36);
    const nodes = unpack(g, linked, d);
    expect(nodes[0].id).not.toBe(id);
    expect(g.frames?.[0].members).toEqual(nodes.map((n) => n.id));
    expect(g.notes?.[0].anchor).toBe(nodes[0].id);
    expect(run()(dest)).toBe(36);
    expect(nodes[0].values.b).toBe(10);
  });
  it('retains active links on rename/reorder, removes deleted ports and rejects wrapping across an external dependency', () => {
    const { d, g, linked, doc, dest, source } = rig();
    d.inputs.reverse();
    d.inputs[0].title = 'Named';
    expect(syncTypes(doc)).toBeUndefined();
    expect(g.links).toHaveLength(2);
    const before = copy(g);
    expect(() => encapsulate(g, suggestType(g, [source.id, dest.id]))).toThrow(/cycle/i);
    expect(g).toEqual(before);
    const unused = d.inputs[0];
    linked.values[unused.id] = 22;
    removeSlot(d, 'inputs', unused.id);
    removeSlot(d, 'outputs', d.outputs[0].id);
    expect(syncTypes(doc)).toBeUndefined();
    expect(g.links).toHaveLength(1);
    expect(linked.values).toEqual({});
    expect(face(d).inputs).toHaveLength(2);
  });
  it('exposes a layer ref, then reads a different member through the instance input', () => {
    const { node, sc, group, graph: g, l, wire } = fixture();
    const b = { ...copy(l), id: 'other' };
    sc.layers.push(b);
    const ref = node('ref', { layer: l.id, key: 'x' }),
      m = node('math', { b: 3 });
    wire(ref, 'value', m, 'a');
    const d = suggestType(g, [ref.id]);
    exposeSlot(d, 'inputs', ref.id, 'layer');
    const inst = encapsulate(g, d);
    expect(d.inputs.map((p) => p.type)).toEqual(['layer']);
    inst.values[d.inputs[0].id] = b.id;
    const r = evaluateGraph(compileGraph(sc, group, false, [d]), 0, {
      read: (t) => (t.id === b.id ? 72 : 34),
    });
    expect(r.values.get(m.id)?.value).toBe(75);
    expect(suggestType(g, [inst.id]).outputs).toHaveLength(1);
  });
  it('preserves cross-domain dependencies and custom sockets when compiling audio only', () => {
    const { node, wire, sc, group, graph: g } = fixture();
    const uv = node('uvField'),
      read = node('evaluateField', { u: 0.6 }),
      m = node('math', { op: 'Multiply', b: 400 }),
      tone = node('tone'),
      out = node('audioOut');
    wire(uv, 'u', read, 'field');
    wire(read, 'value', m, 'a');
    wire(m, 'value', tone, 'frequency');
    wire(tone, 'audio', out, 'audio');
    const d = suggestType(g, [read.id, m.id, tone.id]);
    encapsulate(g, d);
    const r = evaluateGraph(compileGraph(sc, group, true, [d]), 0, { read: () => 0 });
    expect(asSound(r.inputs.get(out.id)?.audio)?.parts[0].frequency).toBe(240);
  });
});

describe('Network editing', () => {
  it('distinguishes touch from containment including a single corner, and respects collapsed junction bounds', () => {
    const a = createNode('value', 20, 30),
      b = createNode('relay', 230, 82);
    b.collapsed = true;
    const region = { x: 0, y: 0, width: 230, height: 30 + cardHeight(a) };
    expect(insideBox([a, b], region, true)).toEqual([a.id]);
    expect(insideBox([a, b], region, false)).toEqual([a.id, b.id]);
    expect(insideBox([b], { x: 230, y: 82, width: cardWidth(b), height: cardHeight(b) }, true)).toEqual([
      b.id,
    ]);
    // Reroute sockets sit at the dot centre, not the card edges.
    expect(portAt(b, { id: b.id, side: 'out', port: 'out' }).x).toBe(230 + cardWidth(b) / 2);
    expect(portAt(b, { id: b.id, side: 'in', port: 'in' }).x).toBe(230 + cardWidth(b) / 2);
  });
  it('moves a node annotation with its anchor and clones frames, without duplicating world markers', () => {
    const { node, graph: g } = fixture();
    const a = node('value'),
      b = node('math');
    const ids = [a.id, b.id];
    enclose(g, ids, 'Light', '#ddceef');
    g.guides = [{ id: 'm', title: 'Beat', x: 100, y: 60, axis: 'XY', color: '#dddddd' }];
    g.notes = [{ id: 'note', anchor: a.id, x: 125, y: 20, color: '#eedd44', width: 175, text: 'Link here' }];
    shiftNotes(g, a.id, 80, -10);
    expect(g.notes[0]).toMatchObject({ x: 205, y: 10 });
    const q = cloneSubgraph(g.nodes, g, 20);
    validateGraph(q);
    expect(q.frames?.[0].members[0]).toBe(q.nodes[0].id);
    expect(q.notes?.[0]).toMatchObject({ anchor: q.nodes[0].id, x: 225, y: 30 });
    expect(q).not.toHaveProperty('guides');
    release(g, [b.id]);
    removeNodes(g, [a.id]);
    expect(g.frames).toEqual([]);
    expect(g.notes[0].anchor).toBeUndefined();
    validateGraph(g);
    g.guides[0].x = Infinity;
    expect(() => validateGraph(g)).toThrow();
    // Field-marker spans validate and normalize in either direction.
    g.guides[0].x = 100;
    g.guides[0].axis = 'FX';
    g.guides[0].x2 = 260;
    validateGraph(g);
    expect(guideSpan(g.guides[0])).toEqual({ x1: 100, x2: 260, y1: undefined, y2: undefined });
    g.guides[0].x2 = 40;
    expect(guideSpan(g.guides[0])).toMatchObject({ x1: 40, x2: 100 });
    g.guides[0].x2 = Infinity;
    expect(() => validateGraph(g)).toThrow();
  });
  it('inserts typed reroutes and reconnects them without changing evaluation', () => {
    const { g, run, dest, source } = rig();
    const before = copy(g.links),
      junction = insertRelay(g, g.links[0], { x: 240, y: 20 });
    expect(junction.pipe).toBe('value');
    expect(run()(dest)).toBe(12);
    bypassNodes(g, [junction.id]);
    expect(g.links).toEqual(expect.arrayContaining(before));
    const dots = reroutes(g, [source]);
    expect(dots).toHaveLength(1);
    expect(chain(g, [source.id], false)).toContain(dest.id);
    expect(run()(dest)).toBe(12);
  });
  it('links matching channels, swaps outputs, preserves compatible sockets on switch, and finds unused nodes', () => {
    const { node, wire, graph: g } = fixture();
    const a = node('value'),
      b = node('value'),
      m = node('math'),
      o = node('file'),
      spare = node('value');
    expect(linkPair(g, a, m)).toBe(1);
    expect(linkPair(g, b, m)).toBe(1);
    wire(m, 'value', o, 'value');
    swap(g, [a, b]);
    expect(g.links.find((w) => w.input === 'a')?.from).toBe(b.id);
    expect(spareNodes(g)).toEqual([spare]);
    replaceKind(g, m, createNode('mix'));
    validateGraph(g);
    expect(g.links.length).toBe(3);
    const uv = node('uvField'),
      mapping = node('mappingField');
    expect(linkPair(g, uv, mapping, 'names')).toBe(2);
    expect(shownIn(mapping, 'Material')).toBe(true);
    expect(shownIn(mapping, 'Audio')).toBe(false);
  });
  it.each([
    ['value', 'mix'],
    ['pbrSurface', 'mixSurface'],
    ['tone', 'mixer'],
    ['rectangle', 'join'],
    ['rampMap', 'composite'],
    ['positionField', 'mixField'],
    ['object3D', 'merge3D'],
  ] as const)('merges three %s sources using a %s chain', (kind, result) => {
    const { node, graph: g } = fixture();
    const destination = mergeNodes(g, [node(kind), node(kind), node(kind)]);
    expect(destination.kind).toBe(result);
    expect(g.links).toHaveLength(4);
    validateGraph(g);
    arrange(g, g.nodes, 'Layout');
    expect(new Set(g.nodes.map((n) => [n.x, n.y].join(','))).size).toBe(g.nodes.length);
  });
});
