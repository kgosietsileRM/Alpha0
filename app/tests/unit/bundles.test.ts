/**
 * Bundle pack/unpack evidence: bundle sockets link strictly bundle-to-
 * bundle (only Bundle nodes and user-typed custom slots carry them),
 * wildcard 'any' sockets link to everything and take the connected type's
 * color. Bundle Input starts socket-less and grows typed inputs from
 * its open dotted socket; Bundle Output generates its outputs from the
 * connected bundle (type and shape per slot), and values round-trip by
 * position (unwired slots pack as 0).
 */
import { describe, expect, it } from 'vitest';
import { specFor } from '@/nodes/catalog';
import {
  adoptExtraTitle,
  compatible,
  createNode,
  growDynamicSocket,
  relayDominantType,
  resolvedPortType,
  syncBundleOuts,
} from '@/nodes/graph';
import { fixture } from './nodeFixture';

describe('bundle sockets', () => {
  it('bundle links only to bundle; any links to everything', () => {
    expect(compatible('bundle', 'geometry')).toBe(false);
    expect(compatible('geometry', 'bundle')).toBe(false);
    expect(compatible('bundle', 'bundle')).toBe(true);
    expect(compatible('any', 'geometry')).toBe(true);
    expect(compatible('image', 'any')).toBe(true);
    expect(compatible('any', 'bundle')).toBe(true);
    expect(compatible('closure', 'value')).toBe(false);
  });

  it('Bundle Input starts with no inputs and grows from dyn', () => {
    const n = createNode('bundleIn');
    expect(specFor(n).inputs).toEqual([]);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual(['bundle']);
    n.dyn = 2;
    expect(specFor(n).inputs.map((p) => p.id)).toEqual(['in1', 'in2']);
    expect(specFor(n).inputs.map((p) => p.type)).toEqual(['any', 'any']);
  });

  it('Bundle Output starts with no outputs, grows from dyn, titled by Field names', () => {
    const n = createNode('bundleOut');
    expect(specFor(n).outputs).toEqual([]);
    n.dyn = 2;
    n.values.names = 'Width, Height';
    const spec = specFor(n);
    expect(spec.outputs.map((p) => p.id)).toEqual(['out1', 'out2']);
    expect(spec.outputs.map((p) => p.title)).toEqual(['Width', 'Height']);
    expect(spec.outputs.map((p) => p.type)).toEqual(['any', 'any']);
  });

  it('packs values and unpacks them back by position', () => {
    const { node, wire, at } = fixture();
    const a = node('value', { number: 5 });
    const b = node('value', { number: 7 });
    const pack = node('bundleIn');
    pack.dyn = 2;
    const unpack = node('bundleOut');
    unpack.dyn = 2;
    wire(a, 'value', pack, 'in1');
    wire(b, 'value', pack, 'in2');
    wire(pack, 'bundle', unpack, 'bundle');
    const values = at(0).values.get(unpack.id);
    expect(values?.out1).toBe(5);
    expect(values?.out2).toBe(7);
  });

  it('unwired inputs pack as 0', () => {
    const { node, wire, at } = fixture();
    const pack = node('bundleIn');
    pack.dyn = 2;
    const unpack = node('bundleOut');
    unpack.dyn = 2;
    wire(pack, 'bundle', unpack, 'bundle');
    const values = at(0).values.get(unpack.id);
    expect(values?.out1).toBe(0);
    expect(values?.out2).toBe(0);
  });

  it('wildcard sockets resolve to the connected wire’s type for coloring', () => {
    const { graph, node, wire } = fixture();
    const rect = node('rectangle');
    const pack = node('bundleIn');
    pack.dyn = 1;
    wire(rect, 'geometry', pack, 'in1');
    expect(resolvedPortType(graph, pack.id, 'in1', 'in')).toBe('geometry');
    // Unconnected wildcards report their own type.
    expect(resolvedPortType(graph, pack.id, 'bundle', 'out')).toBe('bundle');
    const unpack = node('bundleOut');
    unpack.dyn = 1;
    wire(pack, 'bundle', unpack, 'bundle');
    // Through the bundle carrier to the concrete input type.
    expect(resolvedPortType(graph, pack.id, 'bundle', 'out')).toBe('geometry');
    expect(resolvedPortType(graph, unpack.id, 'bundle', 'in')).toBe('geometry');
    expect(resolvedPortType(graph, unpack.id, 'out1', 'out')).toBe('any');
  });

  it('dropping a wire on the open socket grows a typed input (Bundle Input)', () => {
    const { graph, node, wire } = fixture();
    const rect = node('rectangle');
    const pack = node('bundleIn');
    const grown = growDynamicSocket(graph, pack.id, 'in', 'geometry', 'rectangle');
    expect(grown).toBe('in1');
    expect(specFor(pack).inputs.map((p) => [p.id, p.type, p.shape])).toEqual([
      ['in1', 'geometry', 'rectangle'],
    ]);
    wire(rect, 'geometry', pack, 'in1');
    // The bundle carrier itself stays bundle-typed, whatever it carries.
    expect(specFor(pack).outputs.map((p) => p.type)).toEqual(['bundle']);
    // A fresh open socket grows the next input with its own type/shape.
    expect(growDynamicSocket(graph, pack.id, 'in', 'value', 'circle')).toBe('in2');
    expect(specFor(pack).inputs.map((p) => p.type)).toEqual(['geometry', 'value']);
  });

  it('Bundle Output generates its outputs from the bundle contents', () => {
    const { graph, node, wire, at } = fixture();
    const rect = node('rectangle');
    const num = node('value', { number: 3 });
    const pack = node('bundleIn');
    growDynamicSocket(graph, pack.id, 'in', 'geometry', 'rectangle');
    growDynamicSocket(graph, pack.id, 'in', 'value', 'circle');
    wire(rect, 'geometry', pack, 'in1');
    wire(num, 'value', pack, 'in2');
    const unpack = node('bundleOut');
    wire(pack, 'bundle', unpack, 'bundle');
    // Before the sync the outputs are not generated yet.
    expect(specFor(unpack).outputs).toEqual([]);
    syncBundleOuts(graph);
    const outs = specFor(unpack).outputs;
    expect(outs.map((p) => p.id)).toEqual(['out1', 'out2']);
    expect(outs.map((p) => p.type)).toEqual(['geometry', 'value']);
    expect(outs.map((p) => p.shape)).toEqual(['rectangle', 'circle']);
    // Field names still label them, and values flow by position.
    unpack.values.names = 'Shape, Amount';
    expect(specFor(unpack).outputs.map((p) => p.title)).toEqual(['Shape', 'Amount']);
    const values = at(0).values.get(unpack.id);
    expect(values?.out1).toMatchObject({ type: 'geometry' });
    expect(values?.out2).toBe(3);
  });

  it('unwiring Bundle Output keeps its generated sockets as plain outputs', () => {
    const { graph, node, wire } = fixture();
    const pack = node('bundleIn');
    growDynamicSocket(graph, pack.id, 'in', 'value', 'circle');
    growDynamicSocket(graph, pack.id, 'in', 'value', 'circle');
    const unpack = node('bundleOut');
    wire(pack, 'bundle', unpack, 'bundle');
    syncBundleOuts(graph);
    expect(specFor(unpack).outputs.map((p) => p.id)).toEqual(['out1', 'out2']);
    graph.links = graph.links.filter((l) => !(l.to === unpack.id && l.input === 'bundle'));
    syncBundleOuts(graph);
    expect(specFor(unpack).outputs.map((p) => p.id)).toEqual(['out1', 'out2']);
    expect(specFor(unpack).outputs.every((p) => p.type === 'any')).toBe(true);
    // Rewiring regenerates from the (now longer) bundle.
    growDynamicSocket(graph, pack.id, 'in', 'text', 'circle');
    wire(pack, 'bundle', unpack, 'bundle');
    syncBundleOuts(graph);
    expect(specFor(unpack).outputs.map((p) => p.type)).toEqual(['value', 'value', 'text']);
  });

  it('shrinking the bundle prunes wires from retired generated outputs', () => {
    const { graph, node, wire } = fixture();
    const pack = node('bundleIn');
    growDynamicSocket(graph, pack.id, 'in', 'value', 'circle');
    growDynamicSocket(graph, pack.id, 'in', 'value', 'circle');
    const unpack = node('bundleOut');
    wire(pack, 'bundle', unpack, 'bundle');
    syncBundleOuts(graph);
    const pack2 = node('bundleIn');
    growDynamicSocket(graph, pack2.id, 'in', 'value', 'circle');
    growDynamicSocket(graph, pack2.id, 'in', 'value', 'circle');
    wire(unpack, 'out2', pack2, 'in2');
    // Remove the pack's second input (what the remove button does).
    pack.dyn = 1;
    pack.dynTypes = pack.dynTypes!.slice(0, 1);
    pack.dynShapes = pack.dynShapes!.slice(0, 1);
    syncBundleOuts(graph);
    expect(specFor(unpack).outputs.map((p) => p.id)).toEqual(['out1']);
    expect(graph.links.some((l) => l.from === unpack.id)).toBe(false);
  });

  it('growDynamicSocket refuses Bundle Output and the wrong side', () => {
    const { graph, node } = fixture();
    const unpack = node('bundleOut');
    expect(growDynamicSocket(graph, unpack.id, 'out', 'value')).toBeUndefined();
    const pack = node('bundleIn');
    expect(growDynamicSocket(graph, pack.id, 'out', 'value')).toBeUndefined();
    expect(specFor(pack).inputs).toEqual([]);
  });

  it('bundle sockets take the connected socket\'s name, mirrored to the output', () => {
    const { graph, node, wire } = fixture();
    const rect = node('rectangle');
    const pack = node('bundleIn');
    growDynamicSocket(graph, pack.id, 'in', 'geometry', 'rectangle', 'Shape');
    wire(rect, 'geometry', pack, 'in1');
    expect(specFor(pack).inputs[0]?.title).toBe('Shape');
    // Field names rename them on the input side…
    pack.values.names = 'Glyph';
    expect(specFor(pack).inputs[0]?.title).toBe('Glyph');
    delete pack.values.names;
    // …and Bundle Output mirrors the adopted names on its outputs.
    const unpack = node('bundleOut');
    wire(pack, 'bundle', unpack, 'bundle');
    syncBundleOuts(graph);
    expect(specFor(unpack).outputs.map((p) => p.title)).toEqual(['Shape']);
    // Its own Field names still override.
    unpack.values.names = 'Out';
    expect(specFor(unpack).outputs.map((p) => p.title)).toEqual(['Out']);
  });

  it('a plain connect names an unnamed extra once', () => {
    const { graph, node, wire } = fixture();
    const rect = node('rectangle');
    const pack = node('bundleIn');
    pack.dyn = 1;
    wire(rect, 'geometry', pack, 'in1');
    expect(specFor(pack).inputs[0]?.title).toBe('Input 1');
    adoptExtraTitle(graph, pack.id, 'in', 'in1', 'Shape');
    expect(specFor(pack).inputs[0]?.title).toBe('Shape');
    adoptExtraTitle(graph, pack.id, 'in', 'in1', 'Other');
    expect(specFor(pack).inputs[0]?.title).toBe('Shape');
  });

  it('a bundle passes through a reroute unchanged', () => {
    const { graph, node, wire, at } = fixture();
    const a = node('value', { number: 5 });
    const pack = node('bundleIn');
    growDynamicSocket(graph, pack.id, 'in', 'value', 'circle');
    wire(a, 'value', pack, 'in1');
    const relay = node('relay');
    relay.collapsed = true;
    wire(pack, 'bundle', relay, 'in');
    const unpack = node('bundleOut');
    unpack.dyn = 1;
    wire(relay, 'out', unpack, 'bundle');
    expect(at(0).values.get(unpack.id)?.out1).toBe(5);
    // Even a reroute stamped with a concrete pipe stays transparent.
    relay.pipe = 'geometry';
    expect(specFor(relay).inputs[0]?.type).toBe('any');
    expect(specFor(relay).outputs[0]?.type).toBe('any');
    // …and presents as the bundle type, not its contents.
    expect(relayDominantType(graph, relay)).toBe('bundle');
  });

  it('other dynamic nodes grow typed extras the same way', () => {
    const { graph, node, wire } = fixture();
    const rect = node('rectangle');
    const join = node('join');
    const grown = growDynamicSocket(graph, join.id, 'in', 'geometry', 'rectangle');
    expect(grown).toBe('in3');
    wire(rect, 'geometry', join, grown!);
    expect(specFor(join).inputs.at(-1)).toMatchObject({
      id: 'in3',
      type: 'geometry',
      shape: 'rectangle',
    });
  });
});
