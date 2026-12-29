/**
 * Bundle pack/unpack evidence: bundle sockets link strictly bundle-to-
 * bundle (only Bundle nodes and user-typed custom slots carry them),
 * wildcard 'any' sockets link to everything and take the connected type's
 * color, Bundle Input/Output start with no sockets and grow from `dyn`,
 * and values round-trip by position (unwired slots pack as 0).
 */
import { describe, expect, it } from 'vitest';
import { specFor } from '@/nodes/catalog';
import { compatible, createNode, resolvedPortType } from '@/nodes/graph';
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
});
