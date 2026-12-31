import { describe, expect, it } from 'vitest';
import { gizmoChannels, gizmoKey, parseGizmoKey } from '@/timeline/Graph';
import type { Layer } from '@/model/types';

const layer = (extra: Partial<Layer> = {}): Layer =>
  ({
    id: 'l1',
    type: 'group',
    props: {},
    nodeGraph: {
      version: 2,
      nodes: [
        {
          id: 'n1',
          kind: 'value',
          x: 0,
          y: 0,
          values: { value: 3 },
          keys: { value: [{ f: 0, v: 1, e: 'Ease In Out' }] },
        },
        { id: 'n2', kind: 'value', x: 0, y: 100, values: {} },
      ],
      links: [],
    },
    ...extra,
  }) as Layer;

describe('gizmo channels in the timeline graph editor', () => {
  it('lists keyframed ports of the layer node graph', () => {
    const channels = gizmoChannels(layer());
    expect(channels).toEqual([expect.objectContaining({ node: 'n1', port: 'value' })]);
    expect(channels[0].label).toContain('·');
  });
  it('is empty without a node graph', () => {
    expect(gizmoChannels(layer({ nodeGraph: undefined }))).toEqual([]);
  });
  it('round-trips channel keys', () => {
    const c = { node: 'n1', port: 'value', label: 'x' };
    expect(gizmoKey(c)).toBe('gizmo:n1:value');
    expect(parseGizmoKey(gizmoKey(c))).toEqual({ node: 'n1', port: 'value' });
    expect(parseGizmoKey('x')).toBeNull();
  });
});
