/**
 * Slot system evidence: every named slot kind (float/integer/string/enum/
 * menu/collection/list/layer-group/XY/XYZ) appends and binds in custom-node
 * authoring with flavour/type checks; numeric display units infer from
 * authored units, titles and ids while stored values stay canonical;
 * per-node unit choices and folded sections validate; a group layer linked
 * to a node (even nested) is worked through its contained leaves, with
 * wrong-type contents rejected instead of silently applied.
 */
import { describe, expect, it } from 'vitest';
import { makeLayer } from '@/model/factory';
import { createNode, validateGraph } from '@/nodes/graph';
import { appendSlot, bindSlots, slotKindNames, slotKindType, slotKinds } from '@/nodes/groupSlots';
import { expand, face, instance, bindTypes } from '@/nodes/modules';
import { socketShapeOf } from '@/nodes/schema';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { fromFile } from '@/nodes/CustomNodes';
import type { ElementSample } from '@/nodes/element';
import { cardHeight, cardRows } from '@/nodes/layout';
import { fromDisplayUnit, inferredUnit, toDisplayUnit, unitChoices } from '@/nodes/units';
import type { NodeGraph, NodeType, Port } from '@/nodes/types';
import { fixture } from './nodeFixture';

describe('unit inference and display conversion', () => {
  it('prefers the authored unit, then title units, then conservative ids', () => {
    expect(inferredUnit({ id: 'x', title: 'Scale %', unit: 'ratio' })).toBe('ratio');
    expect(inferredUnit({ id: 'scale', title: 'Scale %' })).toBe('%');
    expect(inferredUnit({ id: 'angle', title: 'Angle °' })).toBe('deg');
    expect(inferredUnit({ id: 'gain', title: 'Gain (dB)' })).toBe('dB');
    expect(inferredUnit({ id: 'width', title: 'Stroke px' })).toBe('px');
    expect(inferredUnit({ id: 'rotation', title: 'Rotation' })).toBe('deg');
    expect(inferredUnit({ id: 'width', title: 'Width' })).toBe('px');
    expect(inferredUnit({ id: 'opacity', title: 'Opacity' })).toBe('%');
    expect(inferredUnit({ id: 'duration', title: 'Duration' })).toBe('s');
  });

  it('leaves counts and frame quantities unitless', () => {
    expect(inferredUnit({ id: 'count', title: 'Count', slot: 'integer' })).toBeUndefined();
    expect(inferredUnit({ id: 'rows', title: 'Rows' })).toBeUndefined();
    expect(inferredUnit({ id: 'delay', title: 'Frame offset' })).toBeUndefined();
    expect(inferredUnit({ id: 'seed', title: 'Seed' })).toBeUndefined();
  });

  it('converts display values without touching the canonical store', () => {
    // 180 degrees shown in radians, edited back, returns the same canonical.
    expect(toDisplayUnit(180, 'deg', 'rad')).toBeCloseTo(Math.PI);
    expect(fromDisplayUnit(Math.PI, 'deg', 'rad')).toBeCloseTo(180);
    expect(toDisplayUnit(100, 'px', 'mm')).toBeCloseTo(100 / (96 / 25.4));
    expect(fromDisplayUnit(toDisplayUnit(96, 'px', 'in'), 'px', 'in')).toBeCloseTo(96);
    // Custom labels never convert.
    expect(toDisplayUnit(42, 'dB', 'dB')).toBe(42);
    expect(toDisplayUnit(42, 'px', 'furlongs')).toBe(42);
    expect(toDisplayUnit(42, undefined, 'mm')).toBe(42);
  });

  it('offers the base family plus a custom entry', () => {
    const deg = unitChoices('deg', undefined);
    expect(deg.map((o) => o.value)).toContain('rad');
    expect(deg.at(-1)).toEqual({ value: '', label: 'Custom…' });
    const custom = unitChoices('px', 'furlongs');
    expect(custom.map((o) => o.value)).toContain('mm');
    expect(custom.map((o) => o.value)).toContain('furlongs');
    expect(unitChoices(undefined, undefined)).toEqual([]);
  });
});

describe('unit choices and folded sections in graph validation', () => {
  const graphWith = (values: Record<string, string | number>) => {
    const g: NodeGraph = { version: 1, nodes: [], links: [] };
    const n = createNode('twist');
    Object.assign(n.values, values);
    g.nodes.push(n);
    return g;
  };

  it('accepts a display-unit choice on a unit-carrying port only', () => {
    expect(() => validateGraph(graphWith({ angleUnit: 'rad' }))).not.toThrow();
    expect(() => validateGraph(graphWith({ angleUnit: '' }))).not.toThrow();
    expect(() => validateGraph(graphWith({ angleUnit: 'x'.repeat(25) }))).toThrow();
    expect(() => validateGraph(graphWith({ angleUnit: 3 }))).toThrow();
    // 'count' style ports carry no unit, so a choice there is rejected.
    const g = graphWith({ countUnit: 'px' });
    g.nodes[0]!.kind = 'array';
    expect(() => validateGraph(g)).toThrow();
  });

  it('validates secClosed section names', () => {
    const g = graphWith({});
    g.nodes[0]!.secClosed = ['Source'];
    expect(() => validateGraph(g)).not.toThrow();
    g.nodes[0]!.secClosed = ['x'.repeat(40)];
    expect(() => validateGraph(g)).toThrow();
    g.nodes[0]!.secClosed = ['ok', 3 as unknown as string];
    expect(() => validateGraph(g)).toThrow();
  });
});

function bareType(): NodeType {
  const gi = createNode('groupInput'),
    go = createNode('groupOutput');
  gi.slots = [];
  go.slots = [];
  return {
    version: 2,
    id: 'slotsprobe',
    name: 'Slots Probe',
    category: 'Custom',
    description: '',
    body: { version: 1, nodes: [gi, go], links: [] },
    inputs: [],
    outputs: [],
  };
}

describe('slot flavours in custom-node authoring', () => {
  it('appends all ten slot kinds with matching wire types and binds', () => {
    const d = bareType();
    for (const side of ['inputs', 'outputs'] as const)
      for (const kind of slotKinds) {
        const p = appendSlot(d, side, slotKindType[kind], kind);
        expect(p.type).toBe(slotKindType[kind]);
        expect(p.slot).toBe(kind);
        expect(p.title).toBe(slotKindNames[kind]);
        if (kind === 'enum' || kind === 'menu') expect(p.options?.length).toBeGreaterThan(0);
        if (kind === 'vec2') expect(p.axes).toEqual([0, 0]);
        if (kind === 'vec3') expect(p.axes).toEqual([0, 0, 0]);
      }
    expect(() => bindSlots(d)).not.toThrow();
  });

  it('rejects slot/type mismatches', () => {
    const d = bareType();
    appendSlot(d, 'inputs', 'text', 'string');
    d.inputs.push({ id: 'bad', title: 'Bad', type: 'value', slot: 'string', initial: 0 });
    expect(() => bindSlots(d)).toThrow(/Invalid group slot/);
  });
});

describe('folded card sections', () => {
  it('keeps the divider, drops folded rows, and shrinks the card', () => {
    const n = createNode('groupInput');
    const port = (id: string, section?: string): Port =>
      ({ id, title: id.toUpperCase(), type: 'value', ...(section ? { section } : {}) }) as Port;
    n.slots = [port('a', 'Source'), port('b', 'Source'), port('c'), port('d', 'Effect'), port('e', 'Effect')];
    const label = (r: ReturnType<typeof cardRows>[number]) =>
      r.part === 'section' ? 'sec:' + r.title : r.part === 'input' || r.part === 'output' ? r.port.id : r.part;
    const open = cardRows(n).map(label);
    expect(open).toContain('sec:Source');
    const openH = cardHeight(n);
    n.secClosed = ['Source'];
    const folded = cardRows(n).map(label);
    expect(folded).toContain('sec:Source');
    expect(folded).not.toContain('a');
    expect(folded).not.toContain('b');
    expect(folded).toContain('c');
    expect(folded).toContain('sec:Effect');
    expect(cardHeight(n)).toBeLessThan(openH);
  });
});

/** Scene whose graph also holds a linked group with vector leaves (one nested). */
function groupScene(kind: 'clean' | 'audio' | 'empty' | 'text' | 'shapeOnly') {
  const f = fixture(),
    { sc, group } = f;
  const grp = makeLayer('group', 'Linked Group', '', sc);
  grp.folder = group.id;
  const sub = makeLayer('group', 'Nested', '', sc);
  sub.folder = grp.id;
  const shapeA = makeLayer('shape', 'A', '', sc);
  shapeA.folder = grp.id;
  shapeA.points = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  shapeA.fill = '#112233';
  const shapeB = makeLayer('shape', 'B', '', sc);
  shapeB.folder = sub.id;
  shapeB.points = [
    [20, 20],
    [30, 20],
    [30, 30],
  ];
  const audio = makeLayer('audio', 'Tone', '', sc);
  audio.folder = grp.id;
  const text = makeLayer('text', 'Caption', '', sc);
  text.folder = sub.id;
  text.text = 'Hello group';
  const leaves = [shapeA, shapeB, audio, text];
  const keep =
    kind === 'clean' || kind === 'empty'
      ? [shapeA, shapeB]
      : kind === 'audio'
        ? [audio]
        : kind === 'text'
          ? [shapeA, shapeB, text]
          : [shapeA, shapeB];
  sc.layers.push(grp, sub, ...leaves.filter((l) => keep.includes(l)));
  if (kind === 'empty') sc.layers = sc.layers.filter((l) => ![shapeA, shapeB].includes(l));
  return { ...f, grp, sub, shapeA, shapeB, audio, text };
}

describe('linked group layers at evaluation', () => {
  it('layerPath unions nested vector leaves of a clean group', () => {
    const { grp, node, at } = groupScene('clean');
    const path = node('layerPath', { layer: grp.id, source: 'Shape' });
    const result = at(0);
    expect(result.issues.get(path.id)).toBeUndefined();
    const geo = result.values.get(path.id)?.geometry as unknown as { paths: unknown[] };
    expect(geo.paths).toHaveLength(2);
  });

  it('rejects a group holding wrong-type layers for layerPath', () => {
    const { grp, sc, node, at } = groupScene('clean');
    const audio = makeLayer('audio', 'Tone', '', sc);
    audio.folder = grp.id;
    sc.layers.push(audio);
    const path = node('layerPath', { layer: grp.id, source: 'Shape' });
    const result = at(0);
    expect(result.issues.get(path.id)).toMatch(/audio/);
    expect(result.values.get(path.id)?.geometry).toBeUndefined();
  });

  it('rejects an empty linked group and one with no matching kind', () => {
    const empty = groupScene('empty');
    const p1 = empty.node('layerPath', { layer: empty.grp.id, source: 'Shape' });
    expect(empty.at(0).issues.get(p1.id)).toMatch(/empty/);
    const wrong = groupScene('audio');
    const p2 = wrong.node('layerPath', { layer: wrong.grp.id, source: 'Shape' });
    expect(wrong.at(0).issues.get(p2.id)).toMatch(/contains no drawing, vector or shape/);
  });

  it('single-layer readers pick the first matching leaf, else reject', () => {
    const withText = groupScene('text');
    const get = withText.node('getText', { layer: withText.grp.id });
    const result = withText.at(0);
    expect(result.issues.get(get.id)).toBeUndefined();
    expect(result.values.get(get.id)?.text).toBe('Hello group');

    const noText = groupScene('shapeOnly');
    const get2 = noText.node('getText', { layer: noText.grp.id });
    expect(noText.at(0).issues.get(get2.id)).toMatch(/no text/);
  });

  it('collectLayers still gathers every nested leaf of the group', () => {
    const { grp, shapeA, shapeB, text, node, at } = groupScene('text');
    const collect = node('collectLayers', { layer: grp.id });
    const out = at(0).values.get(collect.id);
    const ids = String(out?.collection ?? '').split(',');
    expect(ids).toContain(shapeA.id);
    expect(ids).toContain(shapeB.id);
    expect(ids).toContain(text.id);
    expect(out?.count).toBe(3);
  });
});

describe('layer-group strictness through custom-node expansion', () => {
  it('marks inner nodes fed by a layer-group slot', () => {
    const f = fixture(),
      { graph } = f;
    const gi = createNode('groupInput'),
      go = createNode('groupOutput');
    const lp = createNode('layerPath');
    lp.values = { layer: '', source: 'Shape' };
    const slot: Port = { id: 'pgroup', title: 'Group', type: 'layer', slot: 'layerGroup', initial: '' };
    const out: Port = { id: 'pgeo', title: 'Geo', type: 'geometry' };
    gi.slots = [slot];
    go.slots = [out];
    const def: NodeType = {
      version: 2,
      id: 'groupprobe',
      name: 'Group Probe',
      category: 'Custom',
      description: '',
      body: {
        version: 1,
        nodes: [gi, lp, go],
        links: [
          { from: gi.id, output: 'pgroup', to: lp.id, input: 'layer' },
          { from: lp.id, output: 'geometry', to: go.id, input: 'pgeo' },
        ],
      },
      inputs: [slot],
      outputs: [out],
    };
    const inst = instance(def);
    inst.values.pgroup = 'some-group';
    graph.nodes.push(inst);
    bindTypes([def], [graph]);
    const expanded = expand(graph, [def]);
    const inner = expanded.nodes.find((n) => n.kind === 'layerPath');
    expect(inner).toBeTruthy();
    expect(expanded.groupStrict?.has(inner!.id)).toBe(true);
  });
});

describe('socket shapes', () => {
  const port = (type: Port['type'], extra: Partial<Port> = {}): Port =>
    ({ id: 'x', title: 'X', type, ...extra }) as Port;
  it('maps signal families to glyphs, dynamic extras to squares', () => {
    expect(socketShapeOf(port('field'))).toBe('diamond');
    expect(socketShapeOf(port('geometry'))).toBe('rectangle');
    expect(socketShapeOf(port('fluid'))).toBe('triangle');
    expect(socketShapeOf(port('volume'))).toBe('grid');
    expect(socketShapeOf(port('value'))).toBe('circle');
    expect(socketShapeOf(port('layer'))).toBe('circle');
    expect(socketShapeOf(port('value'), true)).toBe('square');
  });
  it('an authored shape wins over the family default', () => {
    expect(socketShapeOf(port('geometry', { shape: 'diamond' }))).toBe('diamond');
    expect(socketShapeOf(port('field', { shape: 'circle' }))).toBe('circle');
  });
});

describe('socket metadata validation', () => {
  it('accepts description/step/shape/default attribute and rejects junk', () => {
    const d = bareType();
    const p = appendSlot(d, 'inputs', 'field');
    p.description = 'Read the weight attribute';
    p.step = 0.1;
    p.shape = 'diamond';
    p.defaultAttribute = 'weight';
    expect(() => bindSlots(d)).not.toThrow();
    p.step = 0;
    expect(() => bindSlots(d)).toThrow(/Invalid group slot/);
    p.step = 0.1;
    p.shape = 'hexagon' as Port['shape'];
    expect(() => bindSlots(d)).toThrow(/Invalid group slot/);
    p.shape = 'diamond';
    p.defaultAttribute = 'not an attr';
    expect(() => bindSlots(d)).toThrow(/Invalid group slot/);
    p.defaultAttribute = 'weight';
    p.description = 'x'.repeat(300);
    expect(() => bindSlots(d)).toThrow(/Invalid group slot/);
  });

  it('bindTypes validates color, subcategory, width and exported', () => {
    const ok = bareType();
    ok.color = '#a1b2c3';
    ok.subcategory = 'Stylize';
    ok.width = 260;
    ok.exported = true;
    expect(() => bindTypes([ok], [])).not.toThrow();
    const badColor = bareType();
    badColor.color = 'red';
    expect(() => bindTypes([badColor], [])).toThrow();
    const badWidth = bareType();
    badWidth.width = 40;
    expect(() => bindTypes([badWidth], [])).toThrow();
    const badSub = bareType();
    badSub.subcategory = 'x'.repeat(40);
    expect(() => bindTypes([badSub], [])).toThrow();
  });

  it('face carries metadata and instance applies the default width', () => {
    const d = bareType();
    d.color = '#112233';
    d.subcategory = 'Mine';
    d.width = 300;
    const f = face(d);
    expect(f.color).toBe('#112233');
    expect(f.subcategory).toBe('Mine');
    expect(f.width).toBe(300);
    expect(instance(d).w).toBe(300);
  });

  it('exported flag survives an .and file round trip', () => {
    const d = bareType();
    d.exported = true;
    const bundle = fromFile(JSON.stringify({ kineticCustomNodes: 1, root: d.id, types: [d] }));
    expect(bundle.types[0]!.exported).toBe(true);
  });
});

describe('field socket default attribute', () => {
  it('an unwired field slot reads its default attribute inside the group', () => {
    const { graph, sc, group } = fixture();
    const gi = createNode('groupInput'),
      go = createNode('groupOutput'),
      calc = createNode('calcField');
    calc.values.op = 'Add';
    const fin: Port = {
      id: 'pw',
      title: 'Weight',
      type: 'field',
      initial: 0,
      defaultAttribute: 'weight',
    };
    const fout: Port = { id: 'pout', title: 'Field', type: 'field' };
    gi.slots = [fin];
    go.slots = [fout];
    const def: NodeType = {
      version: 2,
      id: 'attrprobe',
      name: 'Attr Probe',
      category: 'Custom',
      description: '',
      body: {
        version: 1,
        nodes: [gi, calc, go],
        links: [
          { from: gi.id, output: 'pw', to: calc.id, input: 'a' },
          { from: calc.id, output: 'field', to: go.id, input: 'pout' },
        ],
      },
      inputs: [fin],
      outputs: [fout],
    };
    const inst = instance(def);
    graph.nodes.push(inst);
    bindTypes([def], [graph]);
    const result = evaluateGraph(compileGraph(sc, group, false, [def]), 0, { read: () => 0 });
    const signal = result.values.get(inst.id)?.pout as
      | { type: 'field'; read: (s: ElementSample) => number }
      | undefined;
    expect(signal?.type).toBe('field');
    const sample = { attributes: new Map([['weight', 7]]) } as unknown as ElementSample;
    // Add: attribute weight (7) + B default (1).
    expect(signal!.read(sample)).toBe(8);
  });
});
