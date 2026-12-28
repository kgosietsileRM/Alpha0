import { describe, expect, it } from 'vitest';
import { makeLayer, newProject } from '@/model/factory';
import { copy } from '@/model/math';
import { shiftLayer } from '@/commands/edit';
import { validateDoc } from '@/engine/io';
import { simpleAssetDocument, simpleAssetScene } from '@/engine/simpleAsset';
import { decodeAssetArchive, encodeAssetArchive } from '@/engine/assetArchive';
import { createNode, validateGraph } from '@/nodes/graph';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { newUnit } from '@/reel/specs';
import { roomEnd, shiftTeam } from '@/reel/ops';
import {
  applyControls,
  assetPropertyPorts,
  bulkLayers,
  conditionMet,
  convertGroup,
  convertNodeGroup,
  conversionProblem,
  filterLayers,
  syncAssetNodeSlots,
  updateControl,
  validDefinitions,
} from '@/flat/assets';
import { makeDrawGroup, addArt } from '@/flat/draw';
import type { AssetControl } from '@/model/types';
import { fixture } from './nodeFixture';

function switchDef(
  key: string,
  name: string,
  ids: string[],
  extra: Partial<AssetControl> = {}
): AssetControl {
  return {
    key,
    kind: 'Switch',
    name,
    animate: true,
    initial: 1,
    min: 0,
    max: 1,
    states: [
      { label: 'Off', ids: [] },
      { label: 'On', ids },
    ],
    ...extra,
  };
}
function sliderDef(
  key: string,
  name: string,
  target: string,
  extra: Partial<AssetControl> = {}
): AssetControl {
  return {
    key,
    kind: 'Slider',
    name,
    animate: true,
    initial: 30,
    min: 0,
    max: 100,
    target: { id: target, channel: 'opacity' },
    states: [],
    ...extra,
  };
}

describe('conditional asset properties', () => {
  it('evaluates every condition operator against another property', () => {
    const v = { a: 2 };
    expect(conditionMet(undefined, v)).toBe(true);
    expect(conditionMet({ property: 'a', op: 'eq', value: 2 }, v)).toBe(true);
    expect(conditionMet({ property: 'a', op: 'ne', value: 2 }, v)).toBe(false);
    expect(conditionMet({ property: 'a', op: 'gt', value: 1 }, v)).toBe(true);
    expect(conditionMet({ property: 'a', op: 'gte', value: 2 }, v)).toBe(true);
    expect(conditionMet({ property: 'a', op: 'lt', value: 2 }, v)).toBe(false);
    expect(conditionMet({ property: 'a', op: 'lte', value: 2 }, v)).toBe(true);
    expect(conditionMet({ property: 'missing', op: 'eq', value: 0 }, v)).toBe(false);
  });
  it('keeps a property inert until its condition holds, then applies rules', () => {
    const p = newProject(),
      sc = p.scenes.main,
      g = makeDrawGroup(sc, 'pixel', 0),
      a = addArt(sc, g, 'shape', 1),
      b = addArt(sc, g, 'vector', 2);
    const { source } = convertGroup(p, sc, g, 'Hero', shiftLayer);
    const mode = switchDef('a2_mode', 'Mode', [a.id]);
    const amount = sliderDef('a2_amount', 'Amount', a.id, {
      when: { property: 'a2_mode', op: 'eq', value: 1 },
    });
    mode.actions = [{ property: 'a2_amount', op: 'gt', value: 50, hide: [b.id] }];
    updateControl(p, source, mode.key, mode, 0);
    updateControl(p, source, amount.key, amount, 0);
    const read = (values: Record<string, number>) => (d: AssetControl) => values[d.key] ?? d.initial;
    // Mode off: Amount is inert (opacity untouched). The independent Amount
    // rule still fires — rules are not gated by the Mode switch itself.
    const off = applyControls(source, read({ a2_mode: 0, a2_amount: 80 }));
    expect(off.layers.find((l) => l.id === a.id)?.props.opacity?.v).toBeUndefined();
    expect(off.layers.find((l) => l.id === b.id)?.hidden).toBe(true);
    // Mode on + Amount over threshold: slider drives opacity, rule hides b.
    const on = applyControls(source, read({ a2_mode: 1, a2_amount: 80 }));
    expect(on.layers.find((l) => l.id === a.id)!.props.opacity.v).toBe(80);
    expect(on.layers.find((l) => l.id === b.id)?.hidden).toBe(true);
    // Below the rule threshold b stays as the state left it.
    const low = applyControls(source, read({ a2_mode: 1, a2_amount: 20 }));
    expect(low.layers.find((l) => l.id === b.id)?.hidden).toBeFalsy();
    expect(validDefinitions(source.character!.controls)).toBe(true);
  });
  it('rejects cyclic conditions and dangling references', () => {
    const a = switchDef('a2_a', 'A', [], { when: { property: 'a2_b', op: 'eq', value: 1 } });
    const b = switchDef('a2_b', 'B', [], { when: { property: 'a2_a', op: 'eq', value: 1 } });
    expect(validDefinitions([a, b])).toBe(false);
    const dangling = switchDef('a2_a', 'A', [], { when: { property: 'a2_gone', op: 'eq', value: 1 } });
    expect(validDefinitions([dangling, switchDef('a2_b', 'B', [])])).toBe(false);
    const badOp = {
      ...switchDef('a2_a', 'A', []),
      when: { property: 'a2_b', op: 'approx', value: 1 },
    } as unknown as AssetControl;
    expect(validDefinitions([badOp, switchDef('a2_b', 'B', [])])).toBe(false);
  });
  it('drops conditions that referenced a removed property', () => {
    const p = newProject(),
      sc = p.scenes.main,
      g = makeDrawGroup(sc, 'pixel', 0),
      a = addArt(sc, g, 'shape', 1);
    const { source } = convertGroup(p, sc, g, 'Hero', shiftLayer);
    updateControl(p, source, 'a2_mode', switchDef('a2_mode', 'Mode', [a.id]), 0);
    updateControl(
      p,
      source,
      'a2_amt',
      sliderDef('a2_amt', 'Amount', a.id, { when: { property: 'a2_mode', op: 'eq', value: 1 } }),
      0
    );
    updateControl(p, source, 'a2_mode', undefined, 0);
    const amt = source.character!.controls.find((c) => c.key === 'a2_amt')!;
    expect(amt.when).toBeUndefined();
    expect(validDefinitions(source.character!.controls)).toBe(true);
  });
});

describe('scalable layer selection for asset properties', () => {
  it('filters and bulk-edits hundreds of layers by name, type and group path', () => {
    const p = newProject(),
      sc = p.scenes.main;
    const layers = Array.from({ length: 600 }, (_, i) =>
      makeLayer(i % 3 ? 'shape' : 'text', 'Layer ' + i, '', sc)
    );
    const folder = makeLayer('group', 'Faces', '', sc);
    layers[7].folder = folder.id;
    sc.layers = [folder, ...layers];
    expect(filterLayers(sc, layers, 'layer 59').length).toBeGreaterThan(0);
    expect(filterLayers(sc, layers, 'text').length).toBe(200);
    expect(filterLayers(sc, layers, 'faces').map((l) => l.id)).toEqual([layers[7].id]);
    expect(filterLayers(sc, layers, '').length).toBe(600);
    const all = layers.map((l) => l.id);
    expect(bulkLayers([], layers, 'select')).toEqual(all);
    expect(bulkLayers(all, layers.slice(0, 100), 'clear')).toEqual(all.slice(100));
    expect(bulkLayers([], layers.slice(0, 3), 'only')).toEqual(all.slice(0, 3));
    const inverted = bulkLayers(all.slice(0, 5), layers.slice(0, 10), 'invert');
    expect(inverted).toEqual(all.slice(5, 10));
  });
});

describe('node-based assets', () => {
  function nodeGroupScene() {
    const p = newProject(),
      sc = p.scenes.main,
      group = makeLayer('group', 'FX Graph', '', sc),
      body = makeLayer('shape', 'Body', '', sc);
    body.folder = group.id;
    body.parent = group.id;
    const value = createNode('value', 0, 0),
      set = createNode('set', 300, 0);
    set.values.layer = body.id;
    set.values.key = 'opacity';
    group.nodeGraph = {
      version: 1,
      nodes: [value, set],
      links: [{ from: value.id, output: 'value', to: set.id, input: 'value' }],
    };
    sc.layers.push(group, body);
    return { p, sc, group, body };
  }
  it('converts a Node Graph layer into an asset with Input and Output nodes', () => {
    const { p, sc, group } = nodeGroupScene();
    expect(conversionProblem(sc, group)).toBe('');
    const { instance, source } = convertNodeGroup(p, sc, group, 'FX', shiftLayer);
    expect(instance.child).toBe(source.id);
    const graphLayer = source.layers.find((l) => l.nodeGraph)!;
    const kinds = graphLayer.nodeGraph!.nodes.map((n) => n.kind);
    expect(kinds).toContain('assetInput');
    expect(kinds).toContain('assetOutput');
    const input = graphLayer.nodeGraph!.nodes.find((n) => n.kind === 'assetInput')!;
    expect(input.label).toBe('Node Asset Properties');
    expect(input.slots).toEqual([]);
    expect(graphLayer.nodeGraph!.nodes.find((n) => n.kind === 'assetOutput')!.label).toBe(
      'Node Asset Output'
    );
    expect(() => validateGraph(copy(graphLayer.nodeGraph!))).not.toThrow();
    expect(() => validateDoc(JSON.parse(JSON.stringify(p)))).not.toThrow();
  });
  it('keeps an existing image output connected through the new asset output', () => {
    const { p, sc, group, body } = nodeGroupScene();
    const ref = createNode('ref');
    ref.values.layer = body.id;
    const out = createNode('imageOut');
    group.nodeGraph!.nodes.push(ref, out);
    group.nodeGraph!.links.push({ from: ref.id, output: 'image', to: out.id, input: 'image' });
    const { source } = convertNodeGroup(p, sc, group, 'FX', shiftLayer);
    const graph = source.layers.find((layer) => layer.nodeGraph)!.nodeGraph!;
    const asset = graph.nodes.find((node) => node.kind === 'assetOutput')!;
    expect(graph.links).toContainEqual({ from: ref.id, output: 'image', to: asset.id, input: 'image' });
    expect(graph.links).toContainEqual({ from: asset.id, output: 'image', to: out.id, input: 'image' });
    expect(() => validateGraph(copy(graph))).not.toThrow();
    expect(
      evaluateGraph(compileGraph(source, source.layers.find((layer) => layer.nodeGraph)! as never), 0, {
        read: () => 0,
      }).images
    ).toHaveLength(1);
  });
  it('mirrors every asset property onto the Node Asset Properties sockets', () => {
    const { p, sc, group, body } = nodeGroupScene();
    const { source } = convertNodeGroup(p, sc, group, 'FX', shiftLayer);
    updateControl(p, source, 'a2_mode', switchDef('a2_mode', 'Mode', [body.id]), 0);
    updateControl(
      p,
      source,
      'a2_amt',
      sliderDef('a2_amt', 'Amount', body.id, { when: { property: 'a2_mode', op: 'eq', value: 1 } }),
      0
    );
    const graphLayer = source.layers.find((l) => l.nodeGraph)!;
    const input = graphLayer.nodeGraph!.nodes.find((n) => n.kind === 'assetInput')!;
    expect(input.slots!.map((s) => [s.id, s.type])).toEqual([
      ['a2_mode', 'boolean'],
      ['a2_amt', 'value'],
    ]);
    const ports = assetPropertyPorts(source);
    expect(ports[1].range).toEqual([0, 100, true]);
    syncAssetNodeSlots(source);
    expect(() => validateGraph(copy(graphLayer.nodeGraph!))).not.toThrow();
    expect(() => validateDoc(JSON.parse(JSON.stringify(p)))).not.toThrow();
    // Removing a property removes its socket too.
    updateControl(p, source, 'a2_mode', undefined, 0);
    expect(input.slots!.map((s) => s.id)).toEqual(['a2_amt']);
  });
  it('exposes graph-only controls without changing an artwork channel', () => {
    const { p, sc, group, body } = nodeGroupScene();
    const { source } = convertNodeGroup(p, sc, group, 'FX', shiftLayer);
    const graphOnly: AssetControl = {
      ...sliderDef('a2_graph', 'Graph value', body.id),
      graphOnly: true,
      target: undefined,
    };
    expect(validDefinitions([graphOnly])).toBe(true);
    updateControl(p, source, graphOnly.key, graphOnly, 0);
    const input = source.layers
      .find((layer) => layer.nodeGraph)!
      .nodeGraph!.nodes.find((node) => node.kind === 'assetInput')!;
    expect(input.slots).toMatchObject([{ id: 'a2_graph', initial: 30 }]);
    const layer = applyControls(source, () => 70).layers.find((item) => item.id === body.id)!;
    expect(layer.props.opacity?.v).not.toBe(70);
    expect(() => validateDoc(JSON.parse(JSON.stringify(p)))).not.toThrow();
  });
  it('round-trips graph-only asset controls through an aa0 archive', async () => {
    const { p, sc, group, body } = nodeGroupScene();
    const { source } = convertNodeGroup(p, sc, group, 'FX', shiftLayer);
    const graphOnly: AssetControl = {
      ...sliderDef('a2_graph', 'Graph value', body.id),
      graphOnly: true,
      target: undefined,
    };
    updateControl(p, source, graphOnly.key, graphOnly, 0);
    const doc = simpleAssetDocument(
      copy({ project: p, scene: source.id, frame: 0, time: 0, files: {} }),
      source.id,
      source.layers.map((layer) => layer.id),
      { preserveCharacter: true }
    );
    const decoded = await decodeAssetArchive(await encodeAssetArchive(doc));
    let next = 0;
    const imported = simpleAssetScene(decoded, () => 'fresh' + ++next, new Map());
    expect(imported.character?.controls[0]).toMatchObject({ key: 'a2_graph', graphOnly: true });
    expect(imported.character?.controls[0].target).toBeUndefined();
    const input = imported.layers
      .find((layer) => layer.nodeGraph)!
      .nodeGraph!.nodes.find((node) => node.kind === 'assetInput')!;
    expect(input.slots?.map((slot) => slot.id)).toEqual(['a2_graph']);
  });
  it('removes stale graph wires when an exposed property is deleted', () => {
    const { p, sc, group, body } = nodeGroupScene();
    const { source } = convertNodeGroup(p, sc, group, 'FX', shiftLayer);
    updateControl(p, source, 'a2_amt', sliderDef('a2_amt', 'Amount', body.id), 0);
    const graph = source.layers.find((layer) => layer.nodeGraph)!.nodeGraph!;
    const input = graph.nodes.find((node) => node.kind === 'assetInput')!;
    const set = graph.nodes.find((node) => node.kind === 'set')!;
    graph.links = [{ from: input.id, output: 'a2_amt', to: set.id, input: 'value' }];
    input.values.a2_amt = 42;
    updateControl(p, source, 'a2_amt', undefined, 0);
    expect(graph.links).toEqual([]);
    expect(input.values).toEqual({});
    expect(() => validateGraph(copy(graph))).not.toThrow();
  });
  it('publishes a processed image only once when an asset output is wired onward', () => {
    const { l, node, wire, at } = fixture('shape');
    const ref = node('ref', { layer: l.id });
    const asset = node('assetOutput');
    wire(ref, 'image', asset, 'image');
    expect(at(0).images).toHaveLength(1);
    const output = node('imageOut');
    wire(asset, 'image', output, 'image');
    expect(at(0).images).toHaveLength(1);
  });
  it('publishes routed audio only at its downstream output', () => {
    const { l, node, wire, at } = fixture('audio');
    const ref = node('ref', { layer: l.id });
    const asset = node('assetOutput');
    wire(ref, 'audio', asset, 'audio');
    expect(at(0).audio).toHaveLength(1);
    const output = node('audioOut');
    wire(asset, 'audio', output, 'audio');
    expect(at(0).audio).toHaveLength(1);
  });
  it('feeds each linked instance values into its Node Asset Properties', () => {
    const { p, sc, group, body } = nodeGroupScene();
    const { source, instance } = convertNodeGroup(p, sc, group, 'FX', shiftLayer);
    updateControl(p, source, 'a2_amt', sliderDef('a2_amt', 'Amount', body.id), 0);
    const graphLayer = source.layers.find((l) => l.nodeGraph)!;
    const input = graphLayer.nodeGraph!.nodes.find((n) => n.kind === 'assetInput')!;
    // Wire the property into the existing set node in the source graph.
    const set = graphLayer.nodeGraph!.nodes.find((n) => n.kind === 'set')!;
    graphLayer.nodeGraph!.links = [{ from: input.id, output: 'a2_amt', to: set.id, input: 'value' }];
    const sample = { read: () => 0 };
    const run = (scene: typeof source, values?: Record<string, number>) => {
      const view = { ...scene, assetValues: values };
      return evaluateGraph(compileGraph(view, graphLayer as never), 0, sample);
    };
    expect(run(source).drivers[0]?.value).toBe(30); // property default
    expect(run(source, { a2_amt: 77 }).drivers[0]?.value).toBe(77); // instance value
    expect(instance.child).toBe(source.id);
  });
});

describe('node asset .aa0 round trips', () => {
  it('remaps conditional visibility and target rules to imported layer IDs', async () => {
    const p = newProject(),
      sc = p.scenes.main;
    const group = makeDrawGroup(sc, 'pixel', 0);
    const a = addArt(sc, group, 'shape', 1);
    const b = addArt(sc, group, 'shape', 2);
    const { source } = convertGroup(p, sc, group, 'Hero', shiftLayer);
    updateControl(p, source, 'a2_mode', switchDef('a2_mode', 'Mode', [a.id]), 0);
    updateControl(
      p,
      source,
      'a2_other',
      switchDef('a2_other', 'Other', [b.id], {
        actions: [
          {
            property: 'a2_mode',
            op: 'eq',
            value: 1,
            show: [a.id],
            hide: [b.id],
            target: { id: b.id, channel: 'opacity', value: 25 },
          },
        ],
      }),
      0
    );
    const doc = simpleAssetDocument(
      copy({ project: p, scene: source.id, frame: 0, time: 0, files: {} }),
      source.id,
      source.layers.map((l) => l.id),
      { preserveCharacter: true }
    );
    const decoded = await decodeAssetArchive(await encodeAssetArchive(doc));
    let n = 0;
    const imported = simpleAssetScene(decoded, () => 'new' + ++n, new Map());
    const ia = imported.layers.find((l) => l.name === a.name)!;
    const ib = imported.layers.find((l) => l.name === b.name)!;
    const action = imported.character!.controls.find((c) => c.key === 'a2_other')!.actions![0];
    expect(action).toMatchObject({
      show: [ia.id],
      hide: [ib.id],
      target: { id: ib.id, channel: 'opacity', value: 25 },
    });
    const applied = applyControls(imported, () => 1);
    expect(applied.layers.find((l) => l.id === ib.id)?.hidden).toBe(true);
    expect(applied.layers.find((l) => l.id === ib.id)?.props.opacity.v).toBe(25);
  });
  it('exports node-graph assets with widened pure kinds, clipFx and asset sockets', async () => {
    const p = newProject(),
      sc = p.scenes.main,
      group = makeLayer('group', 'FX Graph', '', sc),
      body = makeLayer('shape', 'Body', '', sc),
      clip = makeLayer('video', 'Clip', 'vid', sc);
    body.folder = group.id;
    clip.reel = { lane: 'v', rack: [newUnit('avEQ', clip)] };
    const unit = clip.reel.rack![0];
    p.media.push({ id: 'vid', name: 'vid', type: 'video' });
    const input = createNode('assetInput', 0, 0);
    input.slots = [{ id: 'a2_amt', title: 'Amount', type: 'value', initial: 2 }];
    const quantize = createNode('quantize', 200, 0);
    const fx = createNode('avEQ', 400, 0);
    fx.clipFx = { layer: clip.id, unit: unit.id };
    const output = createNode('assetOutput', 600, 0);
    group.nodeGraph = {
      version: 1,
      nodes: [input, quantize, fx, output],
      links: [{ from: input.id, output: 'a2_amt', to: quantize.id, input: 'value' }],
    };
    sc.layers.push(group, body, clip);
    const doc = simpleAssetDocument(
      copy({ project: p, scene: 'main', frame: 0, time: 0, files: {} }),
      'main',
      [group.id]
    );
    const decoded = await decodeAssetArchive(await encodeAssetArchive(doc));
    let n = 0;
    const imported = simpleAssetScene(decoded, () => 'fresh' + ++n, new Map([['vid', 'new-vid']]));
    const graph = imported.layers.find((l) => l.nodeGraph)!.nodeGraph!;
    expect(graph.nodes.map((x) => x.kind)).toEqual(['assetInput', 'quantize', 'avEQ', 'assetOutput']);
    expect(graph.nodes[0].slots?.[0].id).toBe('a2_amt');
    const importedClip = imported.layers.find((l) => l.type === 'video')!;
    expect(importedClip).toBeDefined();
    expect(graph.nodes[2].clipFx?.layer).toBe(importedClip.id);
    expect(graph.nodes[2].clipFx?.layer).not.toBe(clip.id);
    expect(graph.links[0].from).toBe(graph.nodes[0].id);
    expect(graph.links[0].to).toBe(graph.nodes[1].id);
    expect(() => validateGraph(copy(graph))).not.toThrow();
  });
});

describe('Cut room end behaviour', () => {
  it('grows the timeline when a clip is dragged past the end', () => {
    const p = newProject(),
      sc = p.scenes.main;
    sc.n = 48;
    sc.work = [0, 48];
    const clip = makeLayer('video', 'Clip', 'vid', sc);
    clip.in = 40;
    clip.out = 48;
    clip.reel = { lane: 'v' };
    sc.layers.push(clip);
    expect(roomEnd(sc)).toBe(48);
    shiftTeam(sc, clip, 24);
    expect([clip.in, clip.out]).toEqual([64, 72]);
    expect(sc.n).toBe(72);
    expect(roomEnd(sc)).toBe(72);
  });
});
