import { describe, expect, it } from 'vitest';
import { visibleLayerRows, layerMatches } from '@/model/layerTree';
import type { Layer } from '@/model/types';

const mk = (id: string, patch: Partial<Layer> = {}): Layer =>
  ({
    id,
    type: 'solid',
    name: id,
    color: '#fff',
    src: '',
    in: 0,
    out: 10,
    offset: 0,
    rate: 1,
    props: {},
    fx: [],
    masks: [],
    pins: [],
    blend: 'normal',
    ...patch,
  }) as Layer;

const ids = (layers: Layer[], q = '') => visibleLayerRows(layers, q).map((r) => r.layer.id);

describe('visibleLayerRows', () => {
  it('keeps flat stack order at depth 0', () => {
    const rows = visibleLayerRows([mk('a'), mk('b'), mk('c')]);
    expect(rows.map((r) => r.layer.id)).toEqual(['a', 'b', 'c']);
    expect(rows.every((r) => r.depth === 0 && !r.folder)).toBe(true);
  });

  it('nests folder children after the folder with counts', () => {
    const layers = [
      mk('top'),
      mk('g', { type: 'group', open: true }),
      mk('a', { folder: 'g' }),
      mk('b', { folder: 'g' }),
      mk('inner', { type: 'group', folder: 'g', open: true }),
      mk('deep', { folder: 'inner' }),
      mk('last'),
    ];
    const rows = visibleLayerRows(layers);
    expect(rows.map((r) => [r.layer.id, r.depth])).toEqual([
      ['top', 0],
      ['g', 0],
      ['a', 1],
      ['b', 1],
      ['inner', 1],
      ['deep', 2],
      ['last', 0],
    ]);
    const g = rows.find((r) => r.layer.id === 'g')!;
    expect(g.folder).toBe(true);
    expect(g.children).toBe(3);
    expect(g.descendants).toBe(4);
  });

  it('hides descendants of a closed folder (mirroring the timeline)', () => {
    const layers = [
      mk('g', { type: 'group', open: false }),
      mk('a', { folder: 'g' }),
      mk('b'),
    ];
    expect(ids(layers)).toEqual(['g', 'b']);
    // A group that was never opened counts as closed, like the timeline.
    const unopened = [mk('g', { type: 'group' }), mk('a', { folder: 'g' })];
    expect(ids(unopened)).toEqual(['g']);
  });

  it('filters by tokens, keeping ancestors and forcing folders open', () => {
    const layers = [
      mk('g', { type: 'group', open: false }),
      mk('hero', { folder: 'g', name: 'Hero Art' }),
      mk('bg', { folder: 'g', name: 'Backdrop' }),
      mk('sound', { type: 'audio', name: 'Music' }),
    ];
    expect(ids(layers, 'hero')).toEqual(['g', 'hero']);
    expect(ids(layers, 'art')).toEqual(['g', 'hero']);
    expect(ids(layers, 'hero music')).toEqual([]);
    expect(ids(layers, 'music')).toEqual(['sound']);
    // Type labels are searchable too.
    expect(ids(layers, 'audio')).toEqual(['sound']);
    expect(ids(layers, 'group')).toEqual(['g']);
  });

  it('treats missing or non-group folders as roots', () => {
    const layers = [
      mk('orphan', { folder: 'ghost' }),
      mk('solid', {}),
      mk('child', { folder: 'solid' }),
    ];
    const rows = visibleLayerRows(layers);
    expect(rows.map((r) => [r.layer.id, r.depth])).toEqual([
      ['orphan', 0],
      ['solid', 0],
      ['child', 0],
    ]);
  });

  it('still shows every layer once when folders form a cycle', () => {
    const layers = [
      mk('a', { type: 'group', folder: 'b', open: true }),
      mk('b', { type: 'group', folder: 'a', open: true }),
      mk('c'),
    ];
    expect(ids(layers).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('layerMatches', () => {
  it('requires every token in name or type label', () => {
    const l = mk('x', { name: 'Red Balloon', type: 'image' });
    expect(layerMatches(l, [])).toBe(true);
    expect(layerMatches(l, ['red', 'balloon'])).toBe(true);
    expect(layerMatches(l, ['red', 'image'])).toBe(true);
    expect(layerMatches(l, ['blue'])).toBe(false);
  });
});
