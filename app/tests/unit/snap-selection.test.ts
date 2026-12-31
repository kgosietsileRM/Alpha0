import { describe, expect, it } from 'vitest';
import {
  parseSnapSelection,
  rememberedSnapAlgos,
  snapAlgosForMasterOn,
  toggleSnapAlgo,
  type SnapSelection,
} from '@/nodes/snapSelection';

const ALL = ['grid', 'edges', 'frames', 'rows', 'spacing', 'origin'];
const sel = (algos: string[], last: string[] = algos): SnapSelection => ({ algos, last });

describe('parseSnapSelection', () => {
  it('seeds from the legacy selection when nothing is saved', () => {
    expect(parseSnapSelection(undefined, ['rows', 'grid'])).toEqual({
      algos: ['grid', 'rows'],
      last: ['grid', 'rows'],
    });
    expect(parseSnapSelection(null)).toEqual({ algos: [], last: [] });
    expect(parseSnapSelection('rows', ['edges'])).toEqual({ algos: ['edges'], last: ['edges'] });
  });

  it('keeps known ids in canonical order, dropping unknowns and duplicates', () => {
    expect(parseSnapSelection({ algos: ['rows', 'bogus', 'grid', 'rows'], last: ['origin'] })).toEqual({
      algos: ['grid', 'rows'],
      last: ['origin'],
    });
  });

  it('falls back to the selection itself when last is unusable', () => {
    expect(parseSnapSelection({ algos: ['edges'], last: 'nope' })).toEqual({
      algos: ['edges'],
      last: ['edges'],
    });
  });
});

describe('toggleSnapAlgo', () => {
  it('toggles in canonical order and remembers non-empty selections', () => {
    expect(toggleSnapAlgo(sel(['rows']), 'grid')).toEqual({
      algos: ['grid', 'rows'],
      last: ['grid', 'rows'],
    });
    expect(toggleSnapAlgo(sel(['grid', 'rows']), 'grid')).toEqual({
      algos: ['rows'],
      last: ['rows'],
    });
  });

  it('keeps the last selection when the final algorithm is unchecked', () => {
    expect(toggleSnapAlgo(sel(['rows']), 'rows')).toEqual({ algos: [], last: ['rows'] });
  });
});

describe('master toggle memory', () => {
  it('keeps the current selection across an off/on cycle', () => {
    const chosen = sel(['rows']);
    expect(snapAlgosForMasterOn(chosen)).toEqual(['rows']);
    expect(rememberedSnapAlgos(chosen)).toEqual(['rows']);
  });

  it('restores the remembered selection when turning on with none chosen', () => {
    expect(snapAlgosForMasterOn(sel([], ['edges', 'frames']))).toEqual(['edges', 'frames']);
  });

  it('falls back to all algorithms when nothing was ever chosen', () => {
    expect(snapAlgosForMasterOn(sel([]))).toEqual(ALL);
    expect(rememberedSnapAlgos(sel([]))).toEqual(ALL);
  });
});
