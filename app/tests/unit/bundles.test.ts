/**
 * Bundle pack/unpack evidence: bundle sockets link to/from any type, the
 * Bundle Input's extra inputs grow from `dyn`, Bundle Output's extra
 * outputs grow from `dyn` and take titles from the Field names setting,
 * and values round-trip by position (unwired slots pack as 0).
 */
import { describe, expect, it } from 'vitest';
import { specFor } from '@/nodes/catalog';
import { compatible, createNode } from '@/nodes/graph';
import { fixture } from './nodeFixture';

describe('bundle sockets', () => {
  it('bundle ports accept and emit any signal type; closure does not leak', () => {
    expect(compatible('bundle', 'geometry')).toBe(true);
    expect(compatible('image', 'bundle')).toBe(true);
    expect(compatible('value', 'bundle')).toBe(true);
    expect(compatible('closure', 'value')).toBe(false);
    expect(compatible('closure', 'closure')).toBe(true);
  });

  it('Bundle Input grows extra inputs from dyn', () => {
    const n = createNode('bundleIn');
    expect(specFor(n).inputs.map((p) => p.id)).toEqual(['in1', 'in2']);
    n.dyn = 2;
    expect(specFor(n).inputs.map((p) => p.id)).toEqual(['in1', 'in2', 'in3', 'in4']);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual(['bundle']);
  });

  it('Bundle Output grows outputs from dyn, titled by Field names', () => {
    const n = createNode('bundleOut');
    n.dyn = 1;
    n.values.names = 'Width, Height';
    const spec = specFor(n);
    expect(spec.outputs.map((p) => p.id)).toEqual(['out1', 'out2', 'out3']);
    expect(spec.outputs.map((p) => p.title)).toEqual(['Width', 'Height', 'Value 3']);
  });

  it('packs values and unpacks them back by position', () => {
    const { node, wire, at } = fixture();
    const a = node('value', { number: 5 });
    const b = node('value', { number: 7 });
    const pack = node('bundleIn');
    const unpack = node('bundleOut');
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
    const unpack = node('bundleOut');
    wire(pack, 'bundle', unpack, 'bundle');
    const values = at(0).values.get(unpack.id);
    expect(values?.out1).toBe(0);
    expect(values?.out2).toBe(0);
  });
});
