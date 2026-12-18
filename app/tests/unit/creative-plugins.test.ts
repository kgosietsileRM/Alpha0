import { afterEach, describe, expect, it } from 'vitest';
import {
  builtinCreative,
  parseCreative,
  parseCreativeDraft,
  useCreativePlugins,
  validateCreative,
} from '@/alpha/creativePlugins';
import { mixAudio } from '@/engine/audio';
import { clearNodeCache, groupResult } from '@/nodes/runtime';
import { fixture } from './nodeFixture';

afterEach(() => {
  useCreativePlugins.setState({ items: [], loaded: false });
  clearNodeCache();
});
describe('validated creative plugin packages', () => {
  it('round trips built-in creative graphs and rejects unsafe or malformed input', () => {
    for (const kind of ['sound', 'photo', 'vector'] as const) {
      const p = builtinCreative(kind);
      expect(parseCreative(JSON.stringify(p))).toEqual(p);
    }
    const p = builtinCreative('sound');
    expect(() => validateCreative({ ...p, script: 'alert(1)' })).toThrow();
    expect(() =>
      validateCreative({ ...p, graph: { ...p.graph, nodes: [{ ...p.graph.nodes[0], kind: 'file' }] } })
    ).toThrow();
    expect(() =>
      validateCreative({
        ...p,
        graph: { ...p.graph, nodes: p.graph.nodes.map((n, i) => (i ? n : { ...n, script: 'alert(1)' })) },
      })
    ).toThrow();
    expect(() => parseCreative(' '.repeat(100001))).toThrow();
  });
  it('validates exposed targets and preserves incomplete drafts without accepting them as packages', () => {
    const p = builtinCreative('sound');
    const node = p.graph.nodes.find((n) => n.kind === 'tone')!;
    const linked = p.graph.links.find((l) => l.to === node.id)!;
    expect(() =>
      validateCreative({ ...p, controls: [{ node: node.id, input: linked.input, label: 'Bad' }] })
    ).toThrow(/connected/);
    expect(() =>
      validateCreative({ ...p, controls: [{ node: node.id, input: 'fake', label: 'Bad' }] })
    ).toThrow();
    expect(() =>
      validateCreative({
        ...p,
        controls: [{ node: node.id, input: linked.input, label: 'Bad', script: 'x' }],
      })
    ).toThrow();
    const draft = {
      ...p,
      name: '',
      id: '',
      graph: {
        ...p.graph,
        nodes: p.graph.nodes.filter((n) => n.kind !== 'audioOut'),
        links: p.graph.links.filter((l) => p.graph.nodes.find((n) => n.id === l.to)?.kind !== 'audioOut'),
      },
    };
    expect(parseCreativeDraft(JSON.stringify(draft)).name).toBe('');
    expect(() => validateCreative(draft)).toThrow();
  });
  it('validates linked panel bindings and rejects executable or invalid payloads', () => {
    const p = builtinCreative('sound');
    const node = p.graph.nodes.find((n) => n.kind === 'tone')!;
    const panel = {
      alpha0Plugin: 3 as const,
      name: 'Controls',
      author: '',
      version: '1',
      description: '',
      nodes: [{ id: 'switch', kind: 'toggle' as const, text: 'Switch', initial: false }],
      actions: [],
      links: [],
    };
    const binding = { toggle: 'switch', node: node.id, input: 'frequency', on: 440, off: 220 };
    const unlinkedGraph = {
      ...p.graph,
      links: p.graph.links.filter((l) => l.to !== node.id || l.input !== 'frequency'),
    };
    const valid = { ...p, graph: unlinkedGraph, panel, bindings: [binding] };
    expect(validateCreative(valid)).toEqual(valid);
    expect(() => validateCreative({ ...valid, panel: { ...panel, script: 'bad()' } })).toThrow();
    expect(() => validateCreative({ ...valid, bindings: [{ ...binding, toggle: 'missing' }] })).toThrow();
    expect(() => validateCreative({ ...valid, bindings: [{ ...binding, input: 'fake' }] })).toThrow();
    expect(() => validateCreative({ ...valid, bindings: [binding, binding] })).toThrow();
    expect(() => validateCreative({ ...valid, bindings: [{ ...binding, on: Infinity }] })).toThrow();
    expect(() => validateCreative({ ...valid, bindings: [{ ...binding, on: 220 }] })).toThrow();
    expect(() => validateCreative({ ...p, panel, bindings: [binding] })).toThrow(/connected/);
  });
  it('validates linked slider bounds, targets and duplicate controls', () => {
    const p = builtinCreative('sound');
    const node = p.graph.nodes.find((n) => n.kind === 'tone')!;
    const panel = {
      alpha0Plugin: 3 as const,
      name: 'Slider',
      author: '',
      version: '1',
      description: '',
      nodes: [
        { id: 'amount', kind: 'slider' as const, text: 'Amount', min: 0, max: 1, step: 0.01, initial: 0.5 },
      ],
      actions: [],
      links: [],
    };
    const graph = {
      ...p.graph,
      links: p.graph.links.filter((l) => l.to !== node.id || l.input !== 'frequency'),
    };
    const numberBindings = [{ slider: 'amount', node: node.id, input: 'frequency' }];
    const valid = { ...p, graph, panel, numberBindings };
    expect(validateCreative(valid)).toEqual(valid);
    expect(() =>
      validateCreative({ ...valid, panel: { ...panel, nodes: [{ ...panel.nodes[0], step: 0 }] } })
    ).toThrow();
    expect(() =>
      validateCreative({ ...valid, panel: { ...panel, nodes: [{ ...panel.nodes[0], max: 0 }] } })
    ).toThrow();
    expect(() =>
      validateCreative({ ...valid, numberBindings: [{ ...numberBindings[0], slider: 'bad' }] })
    ).toThrow();
    expect(() =>
      validateCreative({ ...valid, numberBindings: [numberBindings[0], numberBindings[0]] })
    ).toThrow();
    expect(() =>
      validateCreative({ ...valid, panel: { ...panel, nodes: [{ ...panel.nodes[0], initial: NaN }] } })
    ).toThrow();
  });
  it('requires the exact installed dependency before graph output can be used', () => {
    const p = builtinCreative('sound');
    const { sc, group } = fixture();
    group.nodeGraph = p.graph;
    group.pluginDependency = { id: p.id, version: p.version };
    expect(groupResult(group, sc, 0)).toBeUndefined();
    expect(mixAudio(sc, 0, 2, 1, 8000)[0].every((v) => v === 0)).toBe(true);
    useCreativePlugins.setState({ items: [p], loaded: true });
    clearNodeCache();
    expect(groupResult(group, sc, 0)?.audio[0].parts).toHaveLength(2);
    expect(mixAudio(sc, 0, 2, 1, 8000)[0].some((v) => Math.abs(v) > 0.01)).toBe(true);
    useCreativePlugins.setState({ items: [{ ...p, version: '2.0' }] });
    clearNodeCache();
    expect(groupResult(group, sc, 0)).toBeUndefined();
  });
});

describe('creative graph workspace', () => {
  it('round trips pages and scoped variables and rejects unsafe nodes, invalid scopes and duplicate ids', () => {
    const p = builtinCreative('sound');
    const page = { id: 'other', name: 'Processing', graph: { version: 1 as const, nodes: [], links: [] } };
    const workspace = {
      pages: [page],
      variables: [
        { id: 'v1', name: 'Gain', scope: 'other', value: 0.5 },
        { id: 'v2', name: 'Flag', scope: 'global', value: true },
      ],
    };
    const plugin = { ...p, workspace };
    expect(parseCreative(JSON.stringify(plugin))).toEqual(plugin);
    expect(() => validateCreative({ ...plugin, workspace: { ...workspace, pages: [page, page] } })).toThrow(
      /page/
    );
    expect(() =>
      validateCreative({
        ...plugin,
        workspace: { ...workspace, variables: [{ id: 'v', name: 'x', scope: 'missing', value: 1 }] },
      })
    ).toThrow(/variable/);
    expect(() =>
      validateCreative({
        ...plugin,
        workspace: {
          ...workspace,
          pages: [
            {
              ...page,
              graph: { ...page.graph, nodes: [{ id: 'bad', kind: 'file', x: 0, y: 0, values: {} }] },
            },
          ],
        },
      })
    ).toThrow(/Unsupported/);
    expect(() => validateCreative({ ...plugin, workspace: { ...workspace, script: 'bad' } })).toThrow(
      /workspace/
    );
  });
});
