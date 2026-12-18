import { describe, it, expect } from 'vitest';
import { copy } from '@/model/math';
import { isBoundary, nodeKinds, portColors, specFor } from '@/nodes/catalog';
import { cloneSubgraph } from '@/nodes/files';
import { connect, createNode, removeNodes } from '@/nodes/graph';
import { cardHeight, cardWidth, portAt, HEADER, PAD, ROW } from '@/nodes/layout';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { bindTypes, encapsulate, instance, innerSignals, suggestType, unpack } from '@/nodes/modules';
import {
  appendSlot,
  exposeSlot,
  portLimit,
  removeSlot,
  retypeSlot,
  slotNames,
  slotWire,
  terminal,
  typeConflict,
} from '@/nodes/groupSlots';
import { bypassNodes, replaceKind, spareNodes } from '@/nodes/network';
import type { NodeType, PortType } from '@/nodes/types';
import { fixture } from './nodeFixture';

function setup() {
  const f = fixture(),
    { node, wire, graph: g, sc, group } = f;
  const source = node('value', { number: 9 }),
    math = node('math', { b: 2 }),
    dest = node('math', { b: 5 }),
    other = node('math', { b: -1 });
  wire(source, 'value', math, 'a');
  wire(math, 'value', dest, 'a');
  wire(math, 'value', other, 'a');
  const d = suggestType(g, [math.id]),
    n = encapsulate(g, d);
  const start = terminal(d.body, 'inputs'),
    end = terminal(d.body, 'outputs');
  const types = [d];
  function run(frame = 0) {
    bindTypes(types, [g]);
    return evaluateGraph(compileGraph(sc, group, false, types), frame, { read: () => 0 });
  }
  return { ...f, g, d, n, source, math, dest, other, start, end, types, run };
}

describe('Group interface cards', () => {
  it('cuts only crossing wires, collecting output fan-out on one visible slot', () => {
    const { g, d, n, math, dest, other, start, end, run } = setup();
    expect(d.category).toBe('Custom');
    expect(d.inputs).toHaveLength(1);
    expect(d.outputs).toHaveLength(1);
    expect(specFor(start).inputs).toEqual([]);
    expect(specFor(start).outputs[0]).toMatchObject({ type: 'value', title: 'A' });
    expect(specFor(end).outputs).toEqual([]);
    expect(specFor(end).inputs[0].title).toBe('Result');
    expect(start.x + cardWidth(start)).toBeLessThan(math.x);
    expect(end.x).toBeGreaterThan(math.x + cardWidth(math));
    expect(d.body.links).toHaveLength(2);
    expect(g.links).toHaveLength(3);
    expect(g.links.filter((w) => w.from === n.id).map((w) => w.output)).toEqual([
      d.outputs[0].id,
      d.outputs[0].id,
    ]);
    const frame = run(),
      inside = innerSignals(frame, n.id + '/', d);
    expect(inside.values.get(start.id)?.[d.inputs[0].id]).toBe(9);
    expect(inside.inputs.get(end.id)?.[d.outputs[0].id]).toBe(11);
    expect(frame.values.get(dest.id)?.value).toBe(16);
    expect(frame.values.get(other.id)?.value).toBe(10);
    for (const edge of [start, end]) {
      const y = portAt(edge, { side: edge === start ? 'out' : 'in', id: edge.id, port: '' }).y;
      expect(y).toBe(edge.y + HEADER + PAD + ROW * 1.5);
      expect(y).toBeLessThan(edge.y + cardHeight(edge));
    }
  });
  it('never invents slots for a closed selection and keeps the open socket out of files', () => {
    const { graph: g, node } = fixture();
    const a = node('value'),
      b = node('math');
    const d = suggestType(g, [a.id, b.id]);
    const n = encapsulate(g, d);
    bindTypes([d], [g]);
    expect(d.body.nodes).toHaveLength(4);
    expect(d.inputs).toEqual([]);
    expect(d.outputs).toEqual([]);
    expect(d.body.links).toHaveLength(0);
    expect(specFor(n).inputs).toEqual([]);
    const out = terminal(d.body, 'outputs');
    expect(portAt(out, { id: out.id, side: 'in', port: '' }).y).toBe(out.y + HEADER + PAD + ROW / 2);
    expect(nodeKinds).not.toContain('groupInput');
    expect(nodeKinds).not.toContain('groupOutput');
    expect(() => exposeSlot(d, 'inputs', a.id, 'bad')).toThrow();
    expect(d.inputs).toHaveLength(0);
  });
  it('infers an input default, applies per-instance overrides and fans out to additional targets', () => {
    const { math, n, d, g, run, source } = setup();
    const b = exposeSlot(d, 'inputs', math.id, 'b');
    expect(b).toMatchObject({ title: 'B', initial: 2, type: 'value' });
    const duplicate = instance(d);
    g.nodes.push(duplicate);
    duplicate.values[b.id] = 12;
    b.title = 'Offset';
    b.initial = 3;
    d.inputs.reverse();
    const read = () => {
      const frame = run(),
        id = d.outputs[0].id;
      return [n, duplicate].map((t) => frame.values.get(t.id)?.[id]);
    };
    expect(read()).toEqual([12, 12]);
    expect(connect(d.body, slotWire(d, 'inputs', b.id, math.id, 'a'))).toBeUndefined();
    expect(read()).toEqual([6, 24]);
    expect(connect(g, { from: source.id, output: 'value', to: duplicate.id, input: b.id })).toBeUndefined();
    expect(read()).toEqual([6, 18]);
    const [single] = unpack(g, duplicate, d);
    expect(g.links.filter((w) => w.to === single.id)).toHaveLength(2);
    expect(run().values.get(single.id)?.value).toBe(18);
  });
  it('can disconnect, replace, rename, then remove a public slot across nested placements', () => {
    const { n, d, g, math, end, dest, types, run } = setup();
    const o = d.outputs[0];
    d.body.links = d.body.links.filter((w) => w.to !== end.id);
    expect(run().values.get(n.id)?.[o.id]).toBeUndefined();
    expect(g.links).toHaveLength(3);
    const a = createNode('value');
    a.values.number = 17;
    d.body.nodes.push(a);
    expect(connect(d.body, slotWire(d, 'outputs', o.id, a.id, 'value'))).toBeUndefined();
    removeNodes(d.body, [math.id]);
    o.title = 'Final';
    expect(run().values.get(dest.id)?.value).toBe(22);
    const outer = suggestType(g, [n.id]),
      top = encapsulate(g, outer);
    types.unshift(outer);
    expect(run().values.get(dest.id)?.value).toBe(22);
    const nested = outer.body.nodes.find((t) => t.id === n.id)!;
    expect(nested.component?.outputs[0].title).toBe('Final');
    removeSlot(d, 'outputs', o.id);
    run();
    expect(nested.component?.outputs).toHaveLength(0);
    expect(outer.body.links.filter((w) => w.from === n.id)).toHaveLength(0);
    expect(top.component?.outputs).toHaveLength(1);
    expect(g.links.filter((w) => w.from === top.id)).toHaveLength(2);
  });
  it('passes typed values straight through, including a default, a wire and unpacking', () => {
    const { n, d, start, g, source, dest, run } = setup();
    const v = appendSlot(d, 'inputs', 'value');
    v.initial = 19;
    const out = exposeSlot(d, 'outputs', start.id, v.id);
    run();
    expect(connect(g, { from: n.id, output: out.id, to: dest.id, input: 'a' })).toBeUndefined();
    expect(run().values.get(dest.id)?.value).toBe(24);
    n.values[v.id] = 23;
    expect(run().values.get(dest.id)?.value).toBe(28);
    expect(n.component!.outputs.find((p) => p.id === out.id)!.initial).toBeUndefined();
    expect(connect(g, { from: source.id, output: 'value', to: n.id, input: v.id })).toBeUndefined();
    expect(run().values.get(dest.id)?.value).toBe(14);
    unpack(g, n, d);
    expect(run().values.get(dest.id)?.value).toBe(14);
    expect(g.links.find((w) => w.to === dest.id)?.from).toBe(source.id);
  });
  it('treats an explicit default as a real wire, even at zero on output-only controls', () => {
    const { sc, group, node, l, graph: g } = fixture('text');
    const x = node('set', { layer: l.id, key: 'x' }),
      tint = node('setColor', { layer: l.id }),
      words = node('setText', { layer: l.id });
    const d = suggestType(g, [x.id, tint.id, words.id]);
    const v = exposeSlot(d, 'inputs', x.id, 'value');
    const c = exposeSlot(d, 'inputs', tint.id, 'color');
    const txt = exposeSlot(d, 'inputs', words.id, 'text');
    const n = encapsulate(g, d);
    const run = () => {
      bindTypes([d], [g]);
      return evaluateGraph(compileGraph(sc, group, false, [d]), 0, { read: () => 154 });
    };
    expect(run().drivers).toHaveLength(0);
    v.initial = 0;
    c.initial = '#aabbcc';
    txt.initial = 'Kinetic';
    const driven = run();
    expect(driven.issues.size).toBe(0);
    expect(driven.drivers[0]).toMatchObject({ layer: l.id, key: 'x', value: 0 });
    expect(driven.patches.get(l.id)).toMatchObject({ fill: '#aabbcc', text: 'Kinetic' });
    n.values[v.id] = 17;
    n.values[c.id] = '#dcee88';
    n.values[txt.id] = '';
    const before = run();
    expect(before.drivers[0].value).toBe(17);
    expect(before.patches.get(l.id)).toMatchObject({ fill: '#dcee88', text: '' });
    const items = unpack(g, n, d);
    expect(items.map((o) => o.kind)).toEqual(['set', 'setColor', 'setText', 'value', 'color', 'text']);
    expect(g.links).toHaveLength(3);
    expect(run().drivers[0].value).toBe(17);
    expect(run().patches).toEqual(before.patches);
    // Removing the actual source after unpack must restore the original keys.
    removeNodes(
      g,
      items.slice(3).map((t) => t.id)
    );
    expect(run().drivers).toHaveLength(0);
    expect(run().patches.size).toBe(0);
  });
  it('preserves a direct literal pass-through when unpacked inside another group', () => {
    const { graph: g, sc, group, node, wire } = fixture();
    const seed = node('math'),
      dest = node('math', { b: 1 });
    const d = suggestType(g, [seed.id]);
    const value = appendSlot(d, 'inputs', 'value');
    value.initial = 4;
    const out = exposeSlot(d, 'outputs', terminal(d.body, 'inputs').id, value.id);
    const n = encapsulate(g, d);
    removeNodes(d.body, [seed.id]);
    n.values[value.id] = 11;
    wire(n, out.id, dest, 'a');
    const outer = suggestType(g, [n.id]);
    encapsulate(g, outer);
    const run = () => {
      bindTypes([d, outer], [g]);
      return evaluateGraph(compileGraph(sc, group, false, [d, outer]), 0, { read: () => 0 }).values.get(
        dest.id
      )?.value;
    };
    expect(run()).toBe(12);
    const created = unpack(
      outer.body,
      outer.body.nodes.find((t) => t.component)!,
      d
    );
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ kind: 'value', values: { number: 11 } });
    expect(outer.body.links[0].to).toBe(terminal(outer.body, 'outputs').id);
    expect(run()).toBe(12);
  });
  it('uses a live layer override both as a typed input and as a pass-through output', () => {
    const { graph: g, group, sc, node, l, wire } = fixture();
    const other = { ...copy(l), id: 'alt' };
    sc.layers.push(other);
    const ref = node('ref', { layer: l.id, key: 'x' }),
      read = node('read', { key: 'x' });
    const d = suggestType(g, [ref.id]);
    const layer = exposeSlot(d, 'inputs', ref.id, 'layer');
    const out = exposeSlot(d, 'outputs', terminal(d.body, 'inputs').id, layer.id);
    const n = encapsulate(g, d);
    wire(n, out.id, read, 'layer');
    const run = () => {
      bindTypes([d], [g]);
      return evaluateGraph(compileGraph(sc, group, false, [d]), 0, {
        read: (t) => (t.id === l.id ? 41 : 56),
      });
    };
    const before = run();
    expect(before.values.get(read.id)?.value).toBe(41);
    n.values[layer.id] = other.id;
    const after = run();
    expect(after.inputs.get(n.id + '/' + ref.id)?.layer).toMatchObject({ type: 'layer', id: 'alt' });
    expect(after.values.get(n.id + '/' + ref.id)?.value).toBe(56);
    expect(after.values.get(read.id)?.value).toBe(56);
    unpack(g, n, d);
    expect(run().values.get(read.id)?.value).toBe(56);
  });
  it('manual slots can be wired later, but retyping may not break existing inside or outside connections', () => {
    const { g, n, d, math, run } = setup();
    const slots = Object.keys(slotNames) as PortType[];
    expect(slots.sort()).toEqual(Object.keys(portColors).sort());
    for (const t of slots) {
      appendSlot(d, 'inputs', t);
      appendSlot(d, 'outputs', t);
    }
    const q = appendSlot(d, 'inputs', 'color');
    expect(q.title).toBe('Color 2');
    retypeSlot(q, 'inputs', 'value');
    expect(q.initial).toBe(0);
    expect(connect(d.body, slotWire(d, 'inputs', q.id, math.id, 'b'))).toBeUndefined();
    expect(typeConflict(d, 'inputs', q.id, 'image', [g])).toMatch(/inside/);
    expect(typeConflict(d, 'outputs', d.outputs[0].id, 'image', [g])).toMatch(/inside/);
    expect(typeConflict(d, 'inputs', q.id, 'boolean', [g])).toBeUndefined();
    n.values[q.id] = 3;
    expect(typeConflict(d, 'inputs', q.id, 'boolean', [g])).toMatch(/override/);
    const first = d.inputs[0];
    d.body.links = d.body.links.filter((w) => w.output !== first.id);
    expect(typeConflict(d, 'inputs', first.id, 'color', [g])).toMatch(/instances/);
    expect(run().values.get(n.id)?.[d.outputs[0].id]).toBe(3);
    removeSlot(d, 'inputs', q.id);
    run();
    expect(n.values[q.id]).toBeUndefined();
    while (d.inputs.length < portLimit) appendSlot(d, 'inputs', 'value');
    expect(() => appendSlot(d, 'inputs', 'value')).toThrow();
    expect(() => exposeSlot(d, 'inputs', math.id, 'b')).toThrow();
    expect(() => bindTypes([copy(d)], [copy(g)], true)).not.toThrow();
  });
  it('protects both cards from deletion, bypass, duplication, nested grouping and replacement', () => {
    const { d, start, end } = setup();
    const g = d.body,
      ids = [start.id, end.id],
      before = copy(g);
    removeNodes(g, ids);
    bypassNodes(g, ids);
    expect(g).toEqual(before);
    expect(cloneSubgraph(g.nodes, g, 0).nodes.some(isBoundary)).toBe(false);
    expect(spareNodes(g)).toEqual([]);
    expect(() => replaceKind(g, start, createNode('value'))).toThrow();
    expect(() => suggestType(g, ids)).toThrow();
    const nested = suggestType(
      g,
      g.nodes.map((n) => n.id)
    );
    expect(nested.body.nodes.filter(isBoundary)).toHaveLength(2);
    expect(nested.inputs).toHaveLength(1);
    expect(nested.outputs).toHaveLength(1);
    expect(() => bindTypes([], [copy(g)], true)).toThrow(/inside/);
  });
  it('keeps disconnected time inputs implicit and follows live parent wires through nested grouping', () => {
    const { node, wire, graph: g, sc, group } = fixture();
    const wave = node('wave', { frequency: 1 }),
      out = node('math');
    wire(wave, 'value', out, 'a');
    const d = suggestType(g, [wave.id]);
    const clock = exposeSlot(d, 'inputs', wave.id, 'time');
    expect(clock.initial).toBeUndefined();
    const instance = encapsulate(g, d);
    const nested = suggestType(d.body, [wave.id]);
    encapsulate(d.body, nested);
    const read = (f: number) => {
      bindTypes([d, nested], [g]);
      return evaluateGraph(compileGraph(sc, group, false, [d, nested]), f, { read: () => 0 }).values.get(
        out.id
      )?.value;
    };
    expect(read(0)).not.toBe(read(6));
    const v = node('value', { number: 0.25 });
    wire(v, 'value', instance, clock.id);
    expect(read(0)).toBeCloseTo(50);
    expect(read(6)).toBeCloseTo(50);
  });
  it('upgrades earlier endpoint-based files exactly once, keeps slot IDs and rejects bad references', () => {
    const { node, sc, group, graph: g } = fixture();
    const inner = node('math', { a: 3, b: 8 });
    const legacy = {
      name: 'Legacy',
      id: 'custom1',
      category: 'Tools',
      description: '',
      body: copy(g),
      inputs: [{ node: inner.id, port: 'b', id: 'offset', title: 'Bias' }],
      outputs: [{ node: inner.id, port: 'value', id: 'sum', title: 'Total' }],
    };
    const n = createNode('component');
    n.component = { id: legacy.id, title: 'Stale', inputs: [], outputs: [] };
    n.values.offset = 4;
    g.nodes = [n];
    const d = copy(legacy) as unknown as NodeType;
    bindTypes([d], [g], true);
    expect(d.body.nodes).toHaveLength(3);
    expect(d.body.links).toHaveLength(2);
    expect(n.component?.inputs).toEqual([{ id: 'offset', title: 'Bias', type: 'value', initial: 8 }]);
    const result = evaluateGraph(compileGraph(sc, group, false, [d]), 0, { read: () => 0 });
    expect(result.values.get(n.id)?.sum).toBe(7);
    const snapshot = copy(d);
    terminal(d.body, 'inputs').slots = [];
    bindTypes([d], [g], true);
    expect(d).toEqual(snapshot);
    legacy.inputs[0].port = 'unknown';
    expect(() => bindTypes([legacy as unknown as NodeType], [], true)).toThrow();
  });
  it('rejects corrupt slot metadata and missing or duplicate interface nodes', () => {
    const { d } = setup();
    const invalid = (change: (q: NodeType) => void) => {
      const q = copy(d);
      change(q);
      expect(() => bindTypes([q], [], true)).toThrow();
    };
    invalid((q) => q.body.nodes.pop());
    invalid((q) => q.body.nodes.push(createNode('groupInput')));
    invalid((q) => (q.inputs[0].type = 'missing' as PortType));
    invalid((q) => (q.inputs[0].initial = 'not a number'));
    invalid((q) => (q.outputs[0].initial = 3));
    invalid((q) => (q.inputs[0].id = '__proto__'));
    invalid((q) => (q.outputs[0].id = q.inputs[0].id));
    invalid((q) => (q.inputs[0].title = '  '));
  });
});
