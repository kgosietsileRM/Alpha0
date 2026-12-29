/**
 * Paired encapsule evidence: Closure/Repeat/For Each are Input+Output
 * boundary pairs linked by values.partner (deleting either deletes both).
 * The rectangle spans the pair (elastic, headerless); enclosed nodes are
 * those whose top-left corner falls inside it. Socket shapes grow from
 * dyn + Results count; Repeat/For Each carry a user-selected Payload
 * (Geometry/Image/Volume/Fluid/Field). Expansion replaces enclosed
 * originals with copies rewired to the boundary sources; evaluation runs
 * the wrapped nodes in place, through Evaluate Closure overrides, across
 * Repeat passes with feedback + literal Iteration, and per point for
 * For Each with Element/Index through the Input node.
 */
import { describe, expect, it } from 'vitest';
import { specFor } from '@/nodes/catalog';
import {
  connectionIssue,
  createNode,
  removeNodes,
  zoneMembers,
  zoneOfNode,
  zonePartner,
  zoneRect,
} from '@/nodes/graph';
import { expand } from '@/nodes/modules';
import { fixture } from './nodeFixture';
import type { GraphNode } from '@/nodes/types';

type Fx = ReturnType<typeof fixture>;
/** Create a linked boundary pair the way the editor's add() does. */
function pair(fx: Fx, leftKind: GraphNode['kind'], rightKind: GraphNode['kind'], x = 0, y = 0) {
  const left = fx.node(leftKind);
  left.x = x;
  left.y = y;
  const right = fx.node(rightKind);
  right.x = x + 500;
  right.y = y;
  left.values.partner = right.id;
  right.values.partner = left.id;
  return { left, right };
}

describe('encapsule socket shapes', () => {
  it('Closure Input grows params from dyn; Closure Output results from Results', () => {
    const input = createNode('closureIn');
    expect(specFor(input).inputs.map((p) => p.id)).toEqual(['in1', 'in2', 'zoneH']);
    expect(specFor(input).outputs.map((p) => p.id)).toEqual(['echo1', 'echo2']);
    input.dyn = 1;
    expect(specFor(input).inputs.map((p) => p.id)).toEqual(['in1', 'in2', 'in3', 'zoneH']);
    expect(specFor(input).outputs.map((p) => p.id)).toEqual(['echo1', 'echo2', 'echo3']);
    const output = createNode('closureOut');
    expect(specFor(output).inputs.map((p) => p.id)).toEqual(['results', 'to1']);
    expect(specFor(output).outputs.map((p) => p.id)).toEqual(['res1', 'closure']);
    output.values.results = 2;
    expect(specFor(output).inputs.map((p) => p.id)).toEqual(['results', 'to1', 'to2']);
    expect(specFor(output).outputs.map((p) => p.id)).toEqual(['res1', 'res2', 'closure']);
  });

  it('Evaluate Closure starts with two parameter inputs', () => {
    const n = createNode('closureEval');
    expect(specFor(n).inputs.map((p) => p.id)).toEqual(['closure', 'in2', 'in3', 'results']);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual(['res1']);
  });

  it('Repeat pair carries Iterations, a Payload main and an Iteration echo', () => {
    const input = createNode('repeatIn');
    expect(specFor(input).inputs.map((p) => p.id)).toEqual(['count', 'in1', 'in2', 'main', 'zoneH']);
    expect(specFor(input).outputs.map((p) => p.id)).toEqual(['echo1', 'echo2', 'main', 'iteration']);
    const output = createNode('repeatOut');
    expect(specFor(output).inputs.map((p) => p.id)).toEqual(['results', 'to1', 'main']);
    expect(specFor(output).outputs.map((p) => p.id)).toEqual(['res1', 'main']);
  });

  it('For Each pair exposes main/selection in and index/element out', () => {
    const input = createNode('forEachIn');
    expect(specFor(input).inputs.map((p) => p.id)).toEqual(['main', 'selection', 'zoneH']);
    expect(specFor(input).outputs.map((p) => p.id)).toEqual(['index', 'element', 'main']);
    const output = createNode('forEachOut');
    expect(specFor(output).inputs.map((p) => p.id)).toEqual(['generated']);
    expect(specFor(output).outputs.map((p) => p.id)).toEqual(['main']);
  });

  it('the Payload field retypes the loop-carried main sockets', () => {
    const repeat = createNode('repeatIn');
    repeat.values.payload = 'Volume';
    const main = specFor(repeat).inputs.find((p) => p.id === 'main');
    expect(main?.type).toBe('volume');
    expect(specFor(repeat).outputs.find((p) => p.id === 'main')?.type).toBe('volume');
    const each = createNode('forEachIn');
    each.values.payload = 'Fluid';
    expect(specFor(each).inputs.find((p) => p.id === 'main')?.type).toBe('fluid');
    expect(specFor(each).outputs.find((p) => p.id === 'element')?.type).toBe('fluid');
  });
});

describe('encapsule membership and pairing', () => {
  it('the rectangle spans the pair; membership is top-left-inside', () => {
    const fx = fixture();
    const { left } = pair(fx, 'closureIn', 'closureOut');
    const inside = fx.node('math');
    inside.x = 20;
    inside.y = 20;
    const outside = fx.node('math');
    outside.x = -300;
    outside.y = 0;
    const boundary = fx.node('groupInput');
    boundary.x = 30;
    boundary.y = 30;
    expect(zoneRect(fx.graph, left)).toEqual({ x: 0, y: 0, w: 710, h: 260 });
    expect(zoneMembers(fx.graph, left).map((n) => n.id)).toEqual([inside.id]);
    expect(zoneOfNode(fx.graph, inside)?.id).toBe(left.id);
    expect(zoneOfNode(fx.graph, outside)).toBeUndefined();
    expect(zonePartner(fx.graph, left)?.kind).toBe('closureOut');
  });

  it('deleting either boundary deletes both', () => {
    const fx = fixture();
    const { left } = pair(fx, 'repeatIn', 'repeatOut');
    const keep = fx.node('math');
    removeNodes(fx.graph, [left.id]);
    expect(fx.graph.nodes.map((n) => n.id)).toEqual([keep.id]);
    const fx2 = fixture();
    const p2 = pair(fx2, 'forEachIn', 'forEachOut');
    const keep2 = fx2.node('math');
    removeNodes(fx2.graph, [p2.right.id]);
    expect(fx2.graph.nodes.map((n) => n.id)).toEqual([keep2.id]);
  });

  it('rejects wires crossing the boundary but allows pair sockets', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'closureIn', 'closureOut');
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const src = fx.node('value', { number: 5 });
    src.x = -400;
    // Outside -> member directly is a boundary crossing.
    expect(
      connectionIssue(fx.graph, { from: src.id, output: 'value', to: member.id, input: 'a' })
    ).toMatch(/zone boundary/);
    // Member -> outside is too.
    expect(
      connectionIssue(fx.graph, { from: member.id, output: 'value', to: src.id, input: 'number' })
    ).toMatch(/zone boundary/);
    // Through the pair's sockets is fine, and echo/result is not a cycle.
    fx.wire(src, 'value', left, 'in1');
    fx.wire(left, 'echo1', member, 'a');
    expect(
      connectionIssue(fx.graph, { from: member.id, output: 'value', to: right.id, input: 'to1' })
    ).toBeUndefined();
  });
});

describe('encapsule expansion', () => {
  it('replaces enclosed originals with copies rewired to the pair sources', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'closureIn', 'closureOut');
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const src = fx.node('value', { number: 5 });
    src.x = -400;
    fx.wire(src, 'value', left, 'in1');
    fx.wire(left, 'echo1', member, 'a');
    fx.wire(member, 'value', right, 'to1');
    const out = expand(fx.graph, []);
    const copyId = `${left.id}/${member.id}`;
    expect(out.nodes.map((n) => n.id)).toContain(copyId);
    expect(out.nodes.map((n) => n.id)).not.toContain(member.id);
    expect(out.nodes.map((n) => n.id)).toContain(right.id);
    expect(out.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: src.id, output: 'value', to: copyId, input: 'a' }),
        expect.objectContaining({ from: copyId, output: 'value', to: right.id, input: '$res1' }),
      ])
    );
  });
});

describe('encapsule evaluation', () => {
  const wrapped = () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'closureIn', 'closureOut');
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const one = fx.node('value', { number: 1 });
    one.x = 30;
    one.y = 120;
    fx.wire(one, 'value', member, 'b');
    fx.wire(left, 'echo1', member, 'a');
    fx.wire(member, 'value', right, 'to1');
    const src = fx.node('value', { number: 5 });
    src.x = -400;
    fx.wire(src, 'value', left, 'in1');
    return { ...fx, left, right, member };
  };

  it('runs enclosed nodes in place and emits a closure signal', () => {
    const { at, right } = wrapped();
    const values = at(0).values.get(right.id);
    expect(values?.res1).toBe(6);
    expect(values?.closure).toMatchObject({ type: 'closure', zone: right.id });
  });

  it('Evaluate Closure overrides captured parameters per socket', () => {
    const { node, wire, at, left, right } = wrapped();
    const hundred = node('value', { number: 100 });
    hundred.x = -400;
    hundred.y = 300;
    const ev1 = node('closureEval');
    ev1.x = -400;
    ev1.y = 200;
    wire(right, 'closure', ev1, 'closure');
    wire(hundred, 'value', ev1, 'in2');
    const ev2 = node('closureEval');
    ev2.x = -400;
    ev2.y = 400;
    wire(right, 'closure', ev2, 'closure');
    expect(at(0).values.get(ev1.id)?.res1).toBe(101);
    expect(at(0).values.get(ev2.id)?.res1).toBe(6);
    expect(at(0).values.get(right.id)?.res1).toBe(6);
    expect(left.id).toBeTruthy();
  });

  it('Repeat loops with feedback into parameters and a literal Iteration', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'repeatIn', 'repeatOut');
    left.values.count = 3;
    right.values.results = 2;
    const add = fx.node('math');
    add.x = 20;
    add.y = 20;
    const one = fx.node('value', { number: 1 });
    one.x = 30;
    one.y = 60;
    const iterAdd = fx.node('math');
    iterAdd.x = 20;
    iterAdd.y = 100;
    const hundred = fx.node('value', { number: 100 });
    hundred.x = 30;
    hundred.y = 140;
    const src = fx.node('value', { number: 10 });
    src.x = -400;
    fx.wire(src, 'value', left, 'in1');
    fx.wire(left, 'echo1', add, 'a');
    fx.wire(one, 'value', add, 'b');
    fx.wire(add, 'value', right, 'to1');
    fx.wire(left, 'iteration', iterAdd, 'a');
    fx.wire(hundred, 'value', iterAdd, 'b');
    fx.wire(iterAdd, 'value', right, 'to2');
    const values = fx.at(0).values.get(right.id);
    // 10 -> 11 -> 12 -> 13 across the three passes (result 1 feeds Input 1).
    expect(values?.res1).toBe(13);
    // Iteration is the literal pass number inside; final pass is 2 -> 102.
    expect(values?.res2).toBe(102);
  });

  it('Repeat chains the Payload main through passes to the output', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'repeatIn', 'repeatOut');
    left.values.count = 3;
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const one = fx.node('value', { number: 1 });
    one.x = 30;
    one.y = 60;
    const src = fx.node('value', { number: 10 });
    src.x = -400;
    // Numbers ride the geometry-typed main sockets for this wiring check;
    // connect() compatibility is bypassed by pushing links directly.
    fx.graph.links.push(
      { from: src.id, output: 'value', to: left.id, input: 'main' },
      { from: left.id, output: 'main', to: member.id, input: 'a' },
      { from: one.id, output: 'value', to: member.id, input: 'b' },
      { from: member.id, output: 'value', to: right.id, input: 'main' }
    );
    const values = fx.at(0).values.get(right.id);
    // 10 -> 11 -> 12 -> 13 through the main chain.
    expect(values?.main).toBe(13);
  });

  it('For Each re-runs enclosed nodes per point with Index and assembles Generated', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'forEachIn', 'forEachOut');
    const line = fx.node('line', { x: 0, y: 0, endX: 200, endY: 0 });
    line.x = -400;
    const member = fx.node('transform');
    member.x = 20;
    member.y = 20;
    const scaleIndex = fx.node('math', { op: 'Multiply' });
    scaleIndex.x = 30;
    scaleIndex.y = 80;
    const hundred = fx.node('value', { number: 100 });
    hundred.x = 30;
    hundred.y = 120;
    fx.wire(line, 'geometry', left, 'main');
    fx.wire(left, 'main', member, 'geometry');
    fx.wire(left, 'index', scaleIndex, 'a');
    fx.wire(hundred, 'value', scaleIndex, 'b');
    fx.wire(scaleIndex, 'value', member, 'x');
    fx.wire(member, 'geometry', right, 'generated');
    const out = fx.at(0).values.get(right.id)?.main as
      | { type: string; paths: { points: [number, number][] }[] }
      | undefined;
    expect(out?.type).toBe('geometry');
    const points = (out?.paths ?? []).flatMap((p) => p.points);
    // Per point: the line offset by Index*100 — point 0 unshifted, point 1 by 100.
    expect(points).toEqual([
      [0, 0],
      [200, 0],
      [100, 0],
      [300, 0],
    ]);
  });

  it('For Each passes deselected points through untouched', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'forEachIn', 'forEachOut');
    const line = fx.node('line', { x: 0, y: 0, endX: 200, endY: 0 });
    line.x = -400;
    const off = fx.node('value', { number: 0 });
    off.x = -400;
    off.y = 200;
    const member = fx.node('transform', { x: 500 });
    member.x = 20;
    member.y = 20;
    fx.wire(line, 'geometry', left, 'main');
    fx.wire(off, 'value', left, 'selection');
    fx.wire(left, 'main', member, 'geometry');
    fx.wire(member, 'geometry', right, 'generated');
    const out = fx.at(0).values.get(right.id)?.main as
      | { type: string; paths: { points: [number, number][] }[] }
      | undefined;
    const points = (out?.paths ?? []).flatMap((p) => p.points);
    // Selection false: the +500 transform is skipped, originals survive.
    expect(points).toEqual([
      [0, 0],
      [200, 0],
    ]);
  });
});
