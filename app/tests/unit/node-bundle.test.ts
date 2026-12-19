import { describe, expect, it } from 'vitest';
import { fromFile } from '@/nodes/CustomNodes';
import { createNode } from '@/nodes/graph';
import { face } from '@/nodes/modules';
import type { GraphNode, NodeType } from '@/nodes/types';

function type(id: string, name = id): NodeType {
  return {
    version: 2,
    id,
    name,
    category: 'Custom',
    description: '',
    body: {
      version: 1,
      nodes: [createNode('groupInput'), createNode('groupOutput')],
      links: [],
    },
    inputs: [],
    outputs: [],
  };
}

function placement(target: NodeType): GraphNode {
  return { ...createNode('component', 100, 100), component: face(target) };
}

function bundle(types: NodeType[], roots?: string[]) {
  return JSON.stringify({
    kineticCustomNodes: 1,
    root: types[0].id,
    ...(roots ? { roots } : {}),
    types,
  });
}

describe('.and graph verification', () => {
  it('accepts a complete root closure and a multi-root collection', () => {
    const leaf = type('leaf'),
      root = type('root'),
      single = fromFile(bundle([root]));
    expect(single.root).toBe('root');
    expect(fromFile(bundle([root, leaf], ['root', 'leaf'])).roots).toEqual(['root', 'leaf']);
  });

  it('accepts nested definitions that are reachable from the declared roots', () => {
    const leaf = type('leaf'),
      root = type('root');
    root.body.nodes.push(placement(leaf));
    expect(() => fromFile(bundle([root, leaf]))).not.toThrow();
  });

  it('rejects unused definitions, missing roots and duplicate roots', () => {
    const root = type('root'),
      leaf = type('leaf'),
      extra = type('extra');
    expect(() => fromFile(bundle([root, extra]))).toThrow(/unused definitions/);
    expect(() => fromFile(bundle([root, leaf], ['leaf']))).toThrow(/Invalid node collection/);
    expect(() => fromFile(bundle([root, leaf], ['root', 'root']))).toThrow(/Invalid node collection/);
  });

  it('rejects missing, recursive and malformed definitions', () => {
    const root = type('root'),
      missing = type('missing');
    root.body.nodes.push(placement(missing));
    expect(() => fromFile(bundle([root]))).toThrow(/Missing custom node definition/);
    const a = type('a'),
      b = type('b');
    a.body.nodes.push(placement(b));
    b.body.nodes.push(placement(a));
    expect(() => fromFile(bundle([a, b]))).toThrow(/recursive|deep/);
    const clean = type('clean'),
      bad = JSON.parse(bundle([clean])) as { types: NodeType[] };
    bad.types[0].body.version = 2 as 1;
    expect(() => fromFile(JSON.stringify(bad))).toThrow(/Invalid node graph/);
  });
});
