import { describe, expect, it } from 'vitest';
import { frameRects } from '@/nodes/Board';
import { createNode, removeNodes, syncClosureEvals } from '@/nodes/graph';
import { enclose } from '@/nodes/network';
import { fixture } from './nodeFixture';

describe('group in frame', () => {
  it('enclose then frameRects yields the grouped rect', () => {
    const { graph, node } = fixture();
    const a = node('math');
    a.x = 100;
    a.y = 100;
    const b = node('math');
    b.x = 400;
    b.y = 300;
    enclose(graph, [a.id, b.id], 'My group', '#51c9ae');
    const { groups } = frameRects(graph, graph.nodes, new Map());
    expect(groups).toHaveLength(1);
    expect(groups[0]!.kids.map((k) => k.id)).toEqual([a.id, b.id]);
    expect(groups[0]!.rect.width).toBeGreaterThan(300);
    expect(groups[0]!.rect.x).toBeLessThan(100);
  });

  it('syncClosureEvals after edits does not disturb frames', () => {
    const { graph, node } = fixture();
    const a = node('math');
    const ev = node('closureEval');
    ev.values.closureId = 'missing';
    enclose(graph, [a.id], 'G', '#fff');
    syncClosureEvals(graph);
    expect(graph.frames).toHaveLength(1);
    expect(graph.frames![0]!.members).toEqual([a.id]);
  });

  it('removeNodes keeps frames consistent', () => {
    const { graph, node } = fixture();
    const a = node('math');
    const b = node('math');
    const c = createNode('math');
    graph.nodes.push(c);
    enclose(graph, [a.id, b.id, c.id], 'G', '#fff');
    removeNodes(graph, [b.id]);
    expect(graph.frames?.[0].members).toEqual([a.id, c.id]);
    const { groups } = frameRects(graph, graph.nodes, new Map());
    expect(groups[0]!.kids.map((k) => k.id)).toEqual([a.id, c.id]);
  });
});
