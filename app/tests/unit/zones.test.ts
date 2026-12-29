/**
 * Zone evidence: Closure/For Loop socket shapes grow from dyn + the Results
 * count, membership is top-left-inside the zone rectangle, wires may not
 * cross a zone boundary (and echo/result pairs are not cycles), expansion
 * replaces enclosed originals with copies rewired to the zone's sources,
 * and evaluation runs the wrapped nodes in place, through Evaluate
 * Closure overrides, and across loop passes with feedback + Index.
 */
import { describe, expect, it } from 'vitest';
import { specFor } from '@/nodes/catalog';
import { connectionIssue, createNode, zoneMembers, zoneOfNode, zoneRect } from '@/nodes/graph';
import { expand } from '@/nodes/modules';
import { fixture } from './nodeFixture';

describe('zone socket shapes', () => {
  it('Closure grows params from dyn and results from the Results count', () => {
    const n = createNode('closure');
    expect(specFor(n).inputs.map((p) => p.id)).toEqual(['results', 'in1', 'in2', 'to1', 'zoneW', 'zoneH']);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual(['echo1', 'echo2', 'res1', 'closure']);
    n.dyn = 1;
    n.values.results = 2;
    expect(specFor(n).inputs.map((p) => p.id)).toEqual([
      'results',
      'in1',
      'in2',
      'in3',
      'to1',
      'to2',
      'zoneW',
      'zoneH',
    ]);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual(['echo1', 'echo2', 'echo3', 'res1', 'res2', 'closure']);
  });

  it('Evaluate Closure starts with two parameter inputs', () => {
    const n = createNode('closureEval');
    expect(specFor(n).inputs.map((p) => p.id)).toEqual(['closure', 'in2', 'in3', 'results']);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual(['res1']);
  });

  it('For Loop adds Iterations and an Index echo, no Closure socket', () => {
    const n = createNode('forLoop');
    expect(specFor(n).inputs.map((p) => p.id)).toEqual([
      'count',
      'results',
      'in1',
      'in2',
      'to1',
      'zoneW',
      'zoneH',
    ]);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual(['echo1', 'echo2', 'index', 'res1']);
  });
});

describe('zone membership', () => {
  it('encloses nodes by their top-left corner and skips boundary kinds', () => {
    const { graph, node } = fixture();
    const zone = node('closure');
    zone.x = 0;
    zone.y = 0;
    const inside = node('math');
    inside.x = 20;
    inside.y = 20;
    const outside = node('math');
    outside.x = -300;
    outside.y = 0;
    const boundary = node('groupInput');
    boundary.x = 30;
    boundary.y = 30;
    expect(zoneRect(zone)).toEqual({ x: 0, y: 0, w: 340, h: 220 });
    expect(zoneMembers(graph, zone).map((n) => n.id)).toEqual([inside.id]);
    expect(zoneOfNode(graph, inside)?.id).toBe(zone.id);
    expect(zoneOfNode(graph, outside)).toBeUndefined();
  });

  it('rejects wires crossing the boundary but allows echo/result pairs', () => {
    const { graph, node, wire } = fixture();
    const zone = node('closure');
    const member = node('math');
    member.x = 20;
    member.y = 20;
    const src = node('value', { number: 5 });
    src.x = -400;
    // Outside -> member directly is a boundary crossing.
    expect(connectionIssue(graph, { from: src.id, output: 'value', to: member.id, input: 'a' })).toMatch(
      /zone boundary/
    );
    // Member -> outside is too.
    expect(connectionIssue(graph, { from: member.id, output: 'value', to: src.id, input: 'number' })).toMatch(
      /zone boundary/
    );
    // Through the zone's sockets is fine, and the pair is not a cycle.
    wire(src, 'value', zone, 'in1');
    wire(zone, 'echo1', member, 'a');
    expect(connectionIssue(graph, { from: member.id, output: 'value', to: zone.id, input: 'to1' })).toBeUndefined();
  });
});

describe('zone expansion', () => {
  it('replaces enclosed originals with copies rewired to the zone sources', () => {
    const { graph, node, wire } = fixture();
    const zone = node('closure');
    const member = node('math');
    member.x = 20;
    member.y = 20;
    const src = node('value', { number: 5 });
    src.x = -400;
    wire(src, 'value', zone, 'in1');
    wire(zone, 'echo1', member, 'a');
    wire(member, 'value', zone, 'to1');
    const out = expand(graph, []);
    const copyId = `${zone.id}/${member.id}`;
    expect(out.nodes.map((n) => n.id)).toContain(copyId);
    expect(out.nodes.map((n) => n.id)).not.toContain(member.id);
    expect(out.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: src.id, output: 'value', to: copyId, input: 'a' }),
        expect.objectContaining({ from: copyId, output: 'value', to: zone.id, input: '$res1' }),
      ])
    );
  });
});

describe('zone evaluation', () => {
  const wrapped = () => {
    const fx = fixture();
    const zone = fx.node('closure');
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const one = fx.node('value', { number: 1 });
    one.x = 30;
    one.y = 120;
    fx.wire(one, 'value', member, 'b');
    fx.wire(zone, 'echo1', member, 'a');
    fx.wire(member, 'value', zone, 'to1');
    return { ...fx, zone, member, one };
  };

  it('runs enclosed nodes in place and emits a closure signal', () => {
    const { node, wire, at, zone } = wrapped();
    const src = node('value', { number: 5 });
    src.x = -400;
    wire(src, 'value', zone, 'in1');
    const values = at(0).values.get(zone.id);
    expect(values?.res1).toBe(6);
    expect(values?.closure).toMatchObject({ type: 'closure', zone: zone.id });
  });

  it('Evaluate Closure overrides captured parameters per socket', () => {
    const { node, wire, at, zone } = wrapped();
    const src = node('value', { number: 5 });
    src.x = -400;
    wire(src, 'value', zone, 'in1');
    const hundred = node('value', { number: 100 });
    hundred.x = -400;
    hundred.y = 300;
    const ev1 = node('closureEval');
    ev1.x = -400;
    ev1.y = 200;
    wire(zone, 'closure', ev1, 'closure');
    wire(hundred, 'value', ev1, 'in2');
    const ev2 = node('closureEval');
    ev2.x = -400;
    ev2.y = 400;
    wire(zone, 'closure', ev2, 'closure');
    expect(at(0).values.get(ev1.id)?.res1).toBe(101);
    expect(at(0).values.get(ev2.id)?.res1).toBe(6);
    expect(at(0).values.get(zone.id)?.res1).toBe(6);
  });

  it('For Loop repeats with feedback into parameters and a literal Index', () => {
    const { node, wire, at } = fixture();
    const zone = node('forLoop', { count: 3, results: 2 });
    const add = node('math');
    add.x = 20;
    add.y = 20;
    const one = node('value', { number: 1 });
    one.x = 30;
    one.y = 60;
    const indexAdd = node('math');
    indexAdd.x = 20;
    indexAdd.y = 100;
    const hundred = node('value', { number: 100 });
    hundred.x = 30;
    hundred.y = 140;
    const src = node('value', { number: 10 });
    src.x = -400;
    wire(src, 'value', zone, 'in1');
    wire(zone, 'echo1', add, 'a');
    wire(one, 'value', add, 'b');
    wire(add, 'value', zone, 'to1');
    wire(zone, 'index', indexAdd, 'a');
    wire(hundred, 'value', indexAdd, 'b');
    wire(indexAdd, 'value', zone, 'to2');
    const values = at(0).values.get(zone.id);
    // 10 -> 11 -> 12 -> 13 across the three passes (result 1 feeds Input 1).
    expect(values?.res1).toBe(13);
    // Index is the literal pass number inside; final pass is 2 -> 102.
    expect(values?.res2).toBe(102);
    expect(values?.index).toBe(2);
  });
});
