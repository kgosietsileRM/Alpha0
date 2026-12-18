import { expect } from 'vitest';
import { makeLayer, makeScene } from '@/model/factory';
import type { LayerType } from '@/model/types';
import type { NodeKind } from '@/nodes/catalog';
import { blankGraph, connect, createNode } from '@/nodes/graph';
import { sceneFrame } from '@/nodes/runtime';
import type { GraphNode } from '@/nodes/types';

export function fixture(type: LayerType = 'image') {
  const sc = makeScene('Scene', 800, 600, 24, 96);
  const graph = blankGraph();
  const group = { ...makeLayer('group', 'Graph', '', sc), nodeGraph: graph };
  const l = makeLayer(type, 'Member', '', sc);
  l.folder = group.id;
  sc.layers.push(group, l);
  function node(kind: NodeKind, values: GraphNode['values'] = {}) {
    const n = createNode(kind);
    Object.assign(n.values, values);
    graph.nodes.push(n);
    return n;
  }
  function wire(a: GraphNode, output: string, b: GraphNode, input: string) {
    const link = { from: a.id, to: b.id, output, input };
    expect(connect(graph, link)).toBeUndefined();
    return link;
  }
  function control(key: string, value: number) {
    const src = node('value', { number: value }),
      set = node('set', { layer: l.id, key });
    wire(src, 'value', set, 'value');
    return src;
  }
  const at = (f: number) => sceneFrame(sc, f).graphs.get(group.id)!;
  return { sc, group, l, graph, node, wire, control, at };
}
