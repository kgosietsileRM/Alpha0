/**
 * Paired encapsule evidence: Closure/Repeat/For Each are Input+Output
 * boundary pairs linked by values.partner (deleting either deletes both).
 * The rectangle spans the pair (elastic, headerless); enclosed nodes are
 * those whose card overlaps it or that sit in the zone's wire tree
 * (downstream of Input / upstream of Output), wherever they were moved.
 * Closure halves are
 * one-way boundaries starting socket-less (Input: outputs only, named via
 * its text field; Output: inputs only); Evaluate Closure selects one by
 * name and mirrors its sockets (adopted types included), all synced
 * across edits.
 * Repeat/For Each carry a user-selected Payload (Geometry/Image/Volume/
 * Fluid/Field). Expansion consumes enclosed originals and copies them per
 * closure-evaluation location / Repeat pass; evaluation runs them through
 * Evaluate Closure arguments, across Repeat passes with feedback +
 * literal Iteration, and per point for For Each with Element/Index.
 */
import { describe, expect, it } from 'vitest';
import { specFor } from '@/nodes/catalog';
import {
  connectionIssue,
  createNode,
  growDynamicSocket,
  pruneZoneWires,
  removeNodes,
  syncClosureEvals,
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
  it('Closure halves start socket-less and grow one-way sockets from dyn', () => {
    const input = createNode('closureIn');
    expect(specFor(input).inputs.map((p) => p.id)).toEqual(['zoneH']);
    expect(specFor(input).outputs.map((p) => p.id)).toEqual([]);
    expect(specFor(input).controls.map((c) => c.id)).toEqual(['name']);
    input.dyn = 2;
    expect(specFor(input).outputs.map((p) => p.id)).toEqual(['out1', 'out2']);
    expect(specFor(input).outputs.every((p) => p.type === 'any')).toBe(true);
    const output = createNode('closureOut');
    expect(specFor(output).inputs.map((p) => p.id)).toEqual([]);
    expect(specFor(output).outputs.map((p) => p.id)).toEqual([]);
    output.dyn = 2;
    expect(specFor(output).inputs.map((p) => p.id)).toEqual(['in1', 'in2']);
    expect(specFor(output).inputs.every((p) => p.type === 'any')).toBe(true);
  });

  it('Evaluate Closure starts socket-less and mirrors the selected closure', () => {
    const n = createNode('closureEval');
    expect(specFor(n).inputs.map((p) => p.id)).toEqual([]);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual([]);
    expect(specFor(n).controls.map((c) => c.id)).toEqual(['closureId']);
    n.dyn = 2;
    n.values.results = 2;
    expect(specFor(n).inputs.map((p) => p.id)).toEqual(['in1', 'in2']);
    expect(specFor(n).outputs.map((p) => p.id)).toEqual(['res1', 'res2']);
    expect(specFor(n).inputs.every((p) => p.type === 'any')).toBe(true);
  });

  it('syncClosureEvals mirrors parameter and result counts from the halves', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'closureIn', 'closureOut');
    left.dyn = 3;
    right.dyn = 2;
    const ev = fx.node('closureEval');
    ev.values.closureId = left.id;
    syncClosureEvals(fx.graph);
    expect(ev.dyn).toBe(3);
    expect(ev.values.results).toBe(2);
    right.dyn = 0;
    syncClosureEvals(fx.graph);
    expect(ev.values.results).toBe(0);
    delete left.dyn;
    syncClosureEvals(fx.graph);
    expect(ev.dyn).toBeUndefined();
  });

  it('grown zone sockets adopt types and Evaluate Closure mirrors them', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'closureIn', 'closureOut');
    expect(growDynamicSocket(fx.graph, left.id, 'out', 'vec3', 'diamond')).toBe('out1');
    expect(specFor(left).outputs[0]).toMatchObject({ type: 'vec3', shape: 'diamond' });
    expect(growDynamicSocket(fx.graph, right.id, 'in', 'color', 'circle')).toBe('in1');
    const ev = fx.node('closureEval');
    ev.values.closureId = left.id;
    syncClosureEvals(fx.graph);
    expect(specFor(ev).inputs[0]).toMatchObject({ id: 'in1', type: 'vec3', shape: 'diamond' });
    expect(specFor(ev).outputs[0]).toMatchObject({ id: 'res1', type: 'color' });
    // Names ride along too.
    growDynamicSocket(fx.graph, left.id, 'out', 'vec3', 'diamond', 'Position');
    growDynamicSocket(fx.graph, right.id, 'in', 'color', 'circle', 'Tint');
    syncClosureEvals(fx.graph);
    expect(specFor(ev).inputs[1]?.title).toBe('Position');
    expect(specFor(ev).outputs[1]?.title).toBe('Tint');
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
  it('the rectangle spans the pair; membership is any-overlap', () => {
    const fx = fixture();
    const { left } = pair(fx, 'closureIn', 'closureOut');
    const inside = fx.node('math');
    inside.x = 20;
    inside.y = 20;
    const halfIn = fx.node('math');
    halfIn.x = -100; // card spans -100..110: half inside the rect
    halfIn.y = 40;
    const pokingIn = fx.node('math');
    pokingIn.x = 650; // card crosses the right edge (710)
    pokingIn.y = 40;
    const outside = fx.node('math');
    outside.x = -300;
    outside.y = 0;
    const boundary = fx.node('groupInput');
    boundary.x = 30;
    boundary.y = 30;
    expect(zoneRect(fx.graph, left)).toEqual({ x: 0, y: 0, w: 710, h: 260 });
    const memberIds = zoneMembers(fx.graph, left).map((n) => n.id);
    expect(memberIds).toContain(inside.id);
    expect(memberIds).toContain(halfIn.id);
    expect(memberIds).toContain(pokingIn.id);
    expect(memberIds).not.toContain(outside.id);
    expect(memberIds).not.toContain(boundary.id);
    expect(zoneOfNode(fx.graph, halfIn)?.id).toBe(left.id);
    expect(zoneOfNode(fx.graph, outside)).toBeUndefined();
    expect(zonePartner(fx.graph, left)?.kind).toBe('closureOut');
  });

  it('chain membership follows the zone tree however far nodes move', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'repeatIn', 'repeatOut');
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const far = fx.node('math');
    far.x = 3000;
    far.y = 900;
    const farther = fx.node('math');
    farther.x = 5200;
    farther.y = 1500;
    const feeder = fx.node('value', { number: 1 });
    feeder.x = -2000;
    feeder.y = 1200;
    const consumer = fx.node('math');
    consumer.x = 3000;
    consumer.y = -800;
    fx.wire(left, 'echo1', member, 'a');
    fx.wire(member, 'value', far, 'a');
    fx.wire(far, 'value', farther, 'a');
    fx.wire(feeder, 'value', right, 'to1');
    fx.wire(right, 'res1', consumer, 'a');
    const memberIds = zoneMembers(fx.graph, left).map((n) => n.id);
    // Downstream of Input and upstream of Output all belong...
    expect(memberIds).toContain(member.id);
    expect(memberIds).toContain(far.id);
    expect(memberIds).toContain(farther.id);
    expect(memberIds).toContain(feeder.id);
    // ...but consumers of the Output half stay outside.
    expect(memberIds).not.toContain(consumer.id);
    expect(zoneOfNode(fx.graph, farther)?.id).toBe(left.id);
    expect(zoneOfNode(fx.graph, consumer)).toBeUndefined();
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

  it('allows outside wires but still rejects zone-to-zone crossings', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'closureIn', 'closureOut');
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const src = fx.node('value', { number: 5 });
    src.x = -400;
    // Outside -> member and member -> outside are both welcome now;
    // expansion supplies/consumes them directly.
    expect(
      connectionIssue(fx.graph, { from: src.id, output: 'value', to: member.id, input: 'a' })
    ).toBeUndefined();
    expect(
      connectionIssue(fx.graph, { from: member.id, output: 'value', to: src.id, input: 'number' })
    ).toBeUndefined();
    // Through the pair's one-way sockets is fine, and param/result is no cycle.
    left.dyn = 1;
    right.dyn = 1;
    fx.wire(left, 'out1', member, 'a');
    expect(
      connectionIssue(fx.graph, { from: member.id, output: 'value', to: right.id, input: 'in1' })
    ).toBeUndefined();
    // The halves face inward only: nothing may wire into Closure Input.
    expect(
      connectionIssue(fx.graph, { from: src.id, output: 'value', to: left.id, input: 'out1' })
    ).toMatch(/Unknown socket/);
    // A second zone: member-to-member across zones, and member to the
    // other zone's boundary ends, still cross a boundary.
    const other = pair(fx, 'closureIn', 'closureOut', 2000, 0);
    other.right.dyn = 1;
    const alien = fx.node('math');
    alien.x = 2020;
    alien.y = 20;
    expect(
      connectionIssue(fx.graph, { from: member.id, output: 'value', to: alien.id, input: 'a' })
    ).toMatch(/zone boundary/);
    expect(
      connectionIssue(fx.graph, { from: member.id, output: 'value', to: other.right.id, input: 'in1' })
    ).toMatch(/zone boundary/);
    // A boundary end feeding a foreign member is fine: copies are
    // supplied straight from the boundary node.
    other.left.dyn = 1;
    expect(
      connectionIssue(fx.graph, { from: other.left.id, output: 'out1', to: member.id, input: 'a' })
    ).toBeUndefined();
    void right;
  });

  it('prunes wires a move left hanging but keeps chain members wired', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'repeatIn', 'repeatOut');
    const second = pair(fx, 'repeatIn', 'repeatOut', 2000, 0);
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const alien = fx.node('math');
    alien.x = 2020;
    alien.y = 20;
    fx.wire(left, 'echo1', member, 'a');
    fx.wire(member, 'value', right, 'to1');
    // Bypass connect() to plant the stale wires a move used to leave:
    // member-to-member across zones, and member into the other zone's
    // Input half (its expansion would read the consumed original).
    fx.graph.links.push(
      { from: member.id, output: 'value', to: alien.id, input: 'a' },
      { from: member.id, output: 'value', to: second.left.id, input: 'in1' }
    );
    // Drag the member far away: chain membership keeps it (and its
    // parameter/result wires) valid wherever it lands.
    member.x = 4000;
    member.y = 2000;
    pruneZoneWires(fx.graph);
    expect(fx.graph.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: member.id, to: right.id, input: 'to1' }),
        expect.objectContaining({ from: left.id, to: member.id, input: 'a' }),
      ])
    );
    expect(fx.graph.links.some((l) => l.to === alien.id)).toBe(false);
    expect(fx.graph.links.some((l) => l.to === second.left.id)).toBe(false);
    expect(fx.graph.links).toHaveLength(2);
  });
});

describe('encapsule expansion', () => {
  it('consumes closure originals and copies them per Evaluate Closure', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'closureIn', 'closureOut');
    left.dyn = 1;
    right.dyn = 1;
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const src = fx.node('value', { number: 5 });
    src.x = -400;
    fx.wire(left, 'out1', member, 'a');
    fx.wire(member, 'value', right, 'in1');
    const ev = fx.node('closureEval');
    ev.values.closureId = left.id;
    ev.x = -400;
    ev.y = 200;
    syncClosureEvals(fx.graph);
    fx.wire(src, 'value', ev, 'in1');
    const out = expand(fx.graph, []);
    const copyId = `${ev.id}/${member.id}`;
    expect(out.nodes.map((n) => n.id)).toContain(copyId);
    expect(out.nodes.map((n) => n.id)).not.toContain(member.id);
    expect(out.nodes.map((n) => n.id)).toContain(left.id);
    expect(out.nodes.map((n) => n.id)).toContain(right.id);
    expect(out.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: src.id, output: 'value', to: copyId, input: 'a' }),
        expect.objectContaining({ from: copyId, output: 'value', to: ev.id, input: '$res1' }),
      ])
    );
  });
});

describe('encapsule evaluation', () => {
  const wrapped = () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'closureIn', 'closureOut');
    left.values.name = 'Increment';
    left.dyn = 1;
    right.dyn = 1;
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const one = fx.node('value', { number: 1 });
    one.x = 30;
    one.y = 120;
    fx.wire(one, 'value', member, 'b');
    fx.wire(left, 'out1', member, 'a');
    fx.wire(member, 'value', right, 'in1');
    const ev = fx.node('closureEval');
    ev.values.closureId = left.id;
    ev.x = -400;
    ev.y = 200;
    syncClosureEvals(fx.graph);
    const src = fx.node('value', { number: 5 });
    src.x = -400;
    fx.wire(src, 'value', ev, 'in1');
    return { ...fx, left, right, member, ev };
  };

  it('runs the closure through Evaluate Closure with wired arguments', () => {
    const { at, right, ev } = wrapped();
    expect(at(0).values.get(ev.id)?.res1).toBe(6);
    // The Output half is a definition boundary: it emits nothing itself.
    expect(at(0).values.get(right.id)?.res1).toBeUndefined();
  });

  it('each Evaluate Closure supplies its own arguments per socket', () => {
    const fx = wrapped();
    const { node, wire, at, graph, ev } = fx;
    const hundred = node('value', { number: 100 });
    hundred.x = -400;
    hundred.y = 300;
    wire(hundred, 'value', ev, 'in1');
    const ev2 = node('closureEval');
    ev2.values.closureId = fx.left.id;
    ev2.x = -400;
    ev2.y = 400;
    syncClosureEvals(graph);
    // ev: argument 100 + 1 inside. ev2: unwired argument falls back to the
    // member input default 0, + 1 inside.
    expect(at(0).values.get(ev.id)?.res1).toBe(101);
    expect(at(0).values.get(ev2.id)?.res1).toBe(1);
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

  it('Repeat supplies members directly from outside wires', () => {
    const fx = fixture();
    const { left, right } = pair(fx, 'repeatIn', 'repeatOut');
    left.values.count = 3;
    const add = fx.node('math');
    add.x = 20;
    add.y = 20;
    const one = fx.node('value', { number: 1 });
    one.x = 30;
    one.y = 60;
    const src = fx.node('value', { number: 10 });
    src.x = -400;
    // No echo wire: the outside source feeds the member directly and
    // every pass copy is supplied from it.
    fx.wire(src, 'value', add, 'a');
    fx.wire(one, 'value', add, 'b');
    fx.wire(add, 'value', right, 'to1');
    expect(fx.at(0).values.get(right.id)?.res1).toBe(11);
  });

  it('Repeat emits member-to-outside wires from the final pass only', () => {
    const fx = fixture();
    const { left } = pair(fx, 'repeatIn', 'repeatOut');
    left.values.count = 3;
    const member = fx.node('math');
    member.x = 20;
    member.y = 20;
    const one = fx.node('value', { number: 1 });
    one.x = 30;
    one.y = 60;
    const src = fx.node('value', { number: 10 });
    src.x = -400;
    const consumer = fx.node('math');
    consumer.x = 2000;
    consumer.y = 20;
    const hundred = fx.node('value', { number: 100 });
    hundred.x = 2200;
    // The member is geometric only (no echo/result wires), so the
    // outside consumer stays outside instead of joining the chain.
    fx.wire(src, 'value', member, 'a');
    fx.wire(one, 'value', member, 'b');
    fx.wire(member, 'value', consumer, 'a');
    fx.wire(hundred, 'value', consumer, 'b');
    const out = expand(fx.graph, []);
    const feeds = out.links.filter((l) => l.to === consumer.id && l.input === 'a' && l.from.includes('/'));
    expect(feeds).toEqual([{ from: `${left.id}#2/${member.id}`, output: 'value', to: consumer.id, input: 'a' }]);
    // Member computes 10 + 1 in every pass; the consumer sees the
    // final pass copy: 11 + 100.
    expect(fx.at(0).values.get(consumer.id)?.value).toBe(111);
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
