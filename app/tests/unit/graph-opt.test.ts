import { describe, expect, it } from 'vitest';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { linkedNodes, similarNodes } from '@/nodes/graph';
import { innerSignals } from '@/nodes/modules';
import { previewNetwork, profileNetwork } from '@/nodes/runtime';
import type { GraphResult } from '@/nodes/types';
import { fixture } from './nodeFixture';

const sampler = { read: () => 0 };

describe('compile-time precomputation', () => {
  it('precomputes node lookup, consumed outputs and specs', () => {
    const fx = fixture();
    const v = fx.node('value', { number: 2 });
    const m = fx.node('math');
    m.values.b = 3;
    fx.wire(v, 'value', m, 'a');
    const relay = fx.node('relay');
    relay.pipe = 'geometry';
    const program = compileGraph(fx.sc, fx.group);
    expect(program.byNode.get(m.id)).toBe(m);
    expect(program.byNode.get(relay.id)).toBe(relay);
    expect(program.consumed.has(`${v.id}:value`)).toBe(true);
    expect(program.consumed.has(`${m.id}:value`)).toBe(false);
    const relaySpec = program.specs.get(relay.id);
    // Reroutes are transparent pass-throughs: wildcard-typed whatever
    // pipe they were stamped with, so any signal flows through.
    expect(relaySpec?.inputs[0]?.type).toBe('any');
    expect(relaySpec?.outputs[0]?.type).toBe('any');
    const result = evaluateGraph(program, 0, sampler);
    expect(result.values.get(m.id)?.value).toBe(5);
  });
});

describe('evaluation timing', () => {
  it('records per-node times only when compiled with timing', () => {
    const fx = fixture();
    const v = fx.node('value', { number: 1 });
    const m = fx.node('math');
    fx.wire(v, 'value', m, 'a');
    const plain = evaluateGraph(compileGraph(fx.sc, fx.group), 0, sampler);
    expect(plain.times).toBeUndefined();
    const timed = evaluateGraph(compileGraph(fx.sc, fx.group, false, [], undefined, { timing: true }), 0, sampler);
    expect(timed.times).toBeDefined();
    expect(timed.times!.has(v.id)).toBe(true);
    expect(timed.times!.has(m.id)).toBe(true);
    for (const ms of timed.times!.values()) expect(ms).toBeGreaterThanOrEqual(0);
    expect(timed.values.get(m.id)?.value).toBe(plain.values.get(m.id)?.value);
  });
});

describe('linked and similar selection', () => {
  it('walks upstream and downstream through wires, seeds included', () => {
    const fx = fixture();
    const a = fx.node('value', { number: 1 });
    const b = fx.node('math');
    const c = fx.node('math');
    fx.wire(a, 'value', b, 'a');
    fx.wire(b, 'value', c, 'a');
    fx.wire(a, 'value', c, 'b');
    expect(new Set(linkedNodes(fx.graph, [c.id], 'up'))).toEqual(new Set([a.id, b.id, c.id]));
    expect(new Set(linkedNodes(fx.graph, [a.id], 'down'))).toEqual(new Set([a.id, b.id, c.id]));
    expect(linkedNodes(fx.graph, [a.id], 'up')).toEqual([a.id]);
    expect(linkedNodes(fx.graph, ['missing'], 'down')).toEqual([]);
  });

  it('finds nodes of the same kind', () => {
    const fx = fixture();
    const a = fx.node('math');
    const b = fx.node('math');
    fx.node('value', { number: 1 });
    expect(similarNodes(fx.graph, a)).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(similarNodes(fx.graph, a)).toHaveLength(2);
  });
});

describe('innerSignals memoization', () => {
  it('reuses prefixed views per result object', () => {
    const root = {
      values: new Map([['p/x', { value: 1 }]]),
      inputs: new Map(),
      issues: new Map(),
      cloth: new Map(),
      drivers: [],
      patches: new Map(),
      images: [],
      audio: [],
      replaceImage: new Set(),
      replaceAudio: new Set(),
    } as unknown as GraphResult;
    const first = innerSignals(root, 'p/');
    expect(innerSignals(root, 'p/')).toBe(first);
    expect(first.values.get('x')).toEqual({ value: 1 });
    expect(innerSignals(root, 'q/')).not.toBe(first);
    expect(innerSignals(root, '')).toBe(root);
  });
});

describe('previewNetwork program cache', () => {
  it('evaluates consistently per graph identity and sees replaced graphs', () => {
    const fx = fixture();
    const v = fx.node('value', { number: 2 });
    const m = fx.node('math');
    m.values.b = 3;
    fx.wire(v, 'value', m, 'a');
    const first = previewNetwork(fx.sc, fx.group, 0, m.id);
    expect(first.values.get(m.id)?.value).toBe(5);
    // Same objects: cached program, same result.
    expect(previewNetwork(fx.sc, fx.group, 0, m.id).values.get(m.id)?.value).toBe(5);
    // A replaced graph object (new values) must not see the stale program.
    const fx2 = fixture();
    const v2 = fx2.node('value', { number: 7 });
    const m2 = fx2.node('math');
    m2.values.b = 3;
    fx2.wire(v2, 'value', m2, 'a');
    expect(previewNetwork(fx2.sc, fx2.group, 0, m2.id).values.get(m2.id)?.value).toBe(10);
  });

  it('profileNetwork returns slowest-first rows with a total', () => {
    const fx = fixture();
    const v = fx.node('value', { number: 1 });
    const m = fx.node('math');
    fx.wire(v, 'value', m, 'a');
    const { total, rows } = profileNetwork(fx.sc, fx.group, 0);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.map((r) => r.id)).toContain(m.id);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.ms).toBeGreaterThanOrEqual(rows[i]!.ms);
    expect(total).toBe(rows.reduce((sum, r) => sum + r.ms, 0));
  });
});
