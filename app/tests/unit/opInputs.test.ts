/**
 * Operation-driven sockets: a node only shows the inputs its selected
 * operation actually reads. Hiding a socket prunes wires into it (at
 * edit time and at load) but keeps its stored value/keyframes legal.
 */
import { describe, expect, it } from 'vitest';
import { specFor } from '@/nodes/catalog';
import {
  createNode,
  loadGraph,
  syncOperationInputs,
  validateGraph,
} from '@/nodes/graph';
import { fixture } from './nodeFixture';

const ids = (kind: Parameters<typeof createNode>[0], values: Record<string, string> = {}) => {
  const n = createNode(kind);
  Object.assign(n.values, values);
  return specFor(n).inputs.map((p) => p.id);
};

describe('operation-driven input sockets', () => {
  it('Math hides B for unary operations', () => {
    expect(ids('math')).toEqual(['a', 'b']);
    expect(ids('math', { op: 'Sine' })).toEqual(['a']);
    expect(ids('math', { op: 'Square root' })).toEqual(['a']);
    expect(ids('math', { op: 'Atan2' })).toEqual(['a', 'b']);
    expect(ids('boolean', { op: 'NOT' })).toEqual(['a']);
    expect(ids('boolean', { op: 'AND' })).toEqual(['a', 'b']);
    expect(ids('trigonometry')).toEqual(['a']);
    expect(ids('trigonometry', { op: 'Atan2' })).toEqual(['a', 'b']);
    expect(ids('exponential')).toEqual(['a', 'b']);
    expect(ids('exponential', { op: 'Log' })).toEqual(['a']);
    expect(ids('exponential', { op: 'Nth root' })).toEqual(['a', 'b']);
  });

  it('vector and angle operations hide the inputs they skip', () => {
    expect(ids('vecMath')).toEqual(['a', 'b']);
    expect(ids('vecMath', { op: 'Scale A' })).toEqual(['a', 'scale']);
    expect(ids('vecMath', { op: 'Length' })).toEqual(['a']);
    expect(ids('vecMath', { op: 'Angle' })).toEqual(['a']);
    expect(ids('vecMath', { op: 'Lerp' })).toEqual(['a', 'b', 'scale']);
    expect(ids('vec3Math', { op: 'Normalize' })).toEqual(['a']);
    expect(ids('vec3Math', { op: 'Cross' })).toEqual(['a', 'b']);
    expect(ids('angleMath')).toEqual(['a', 'b']);
    expect(ids('angleMath', { op: 'Wrap to ±180' })).toEqual(['a']);
    expect(ids('angleMath', { op: 'Lerp shortest' })).toEqual(['a', 'b', 'factor']);
    expect(ids('ease')).toEqual(['value']);
  });

  it('field math operations follow the same rule', () => {
    expect(ids('calcField')).toEqual(['a', 'b']);
    expect(ids('calcField', { op: 'Sine' })).toEqual(['a']);
    expect(ids('calcField', { op: 'Multiply add' })).toEqual(['a', 'b', 'c']);
    expect(ids('calcField', { op: 'Wrap' })).toEqual(['a', 'b', 'c']);
    expect(ids('logicField', { op: 'Not' })).toEqual(['a']);
    expect(ids('compareField')).toEqual(['a', 'b']);
    expect(ids('compareField', { op: 'Equal' })).toEqual(['a', 'b', 'tolerance']);
    expect(ids('vectorField', { op: 'Normalize' })).toEqual(['x', 'y', 'z']);
    expect(ids('vectorField', { op: 'Scale' })).toEqual(['x', 'y', 'z', 'scale']);
    expect(ids('vectorField', { op: 'Add' })).toEqual(['x', 'y', 'z', 'bx', 'by', 'bz', 'scale']);
  });

  it('switching to a unary operation prunes the B wire but keeps its value', () => {
    const { graph, node, wire } = fixture();
    const src = node('value', { number: 2 });
    const m = node('math');
    m.values.b = 7;
    wire(src, 'value', m, 'b');
    m.values.op = 'Sine';
    syncOperationInputs(graph);
    expect(graph.links.some((l) => l.to === m.id)).toBe(false);
    expect(m.values.b).toBe(7);
    expect(() => validateGraph(graph)).not.toThrow();
    // Switching back restores the socket (unwired, value intact).
    m.values.op = 'Add';
    expect(specFor(m).inputs.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('a saved project with B wired under Sine loads clean', () => {
    const { graph, node, wire } = fixture();
    const src = node('value', { number: 2 });
    const m = node('math');
    wire(src, 'value', m, 'b');
    m.values.op = 'Sine';
    m.values.b = 3;
    expect(() => loadGraph(graph)).not.toThrow();
    expect(graph.links.some((l) => l.to === m.id)).toBe(false);
    expect(m.values.b).toBe(3);
  });
});
