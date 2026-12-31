import { describe, expect, it } from 'vitest';
import {
  moveRailTool,
  moveRailToolTo,
  sanitizeRailGaps,
  sanitizeRailTools,
  setRailTools,
  toggleRailTool,
} from '@/nodes/railTools';

const all = ['add', 'fitAll', 'wrLink'] as const;

describe('sanitizeRailTools', () => {
  it('falls back to defaults for missing or malformed saves', () => {
    expect(sanitizeRailTools(undefined, all, all)).toEqual([...all]);
    expect(sanitizeRailTools(null, all, all)).toEqual([...all]);
    expect(sanitizeRailTools('add', all, all)).toEqual([...all]);
    expect(sanitizeRailTools({ 0: 'add' }, all, all)).toEqual([...all]);
  });

  it('keeps known ids in saved order, dropping unknowns and duplicates', () => {
    expect(sanitizeRailTools(['wrLink', 'bogus', 'add', 'wrLink', 3], all, all)).toEqual([
      'wrLink',
      'add',
    ]);
  });

  it('respects an explicit empty selection', () => {
    expect(sanitizeRailTools([], all, all)).toEqual([]);
  });
});

describe('sanitizeRailGaps', () => {
  it('falls back to the default separators for malformed saves', () => {
    expect(sanitizeRailGaps(undefined, all, ['fitAll'])).toEqual(['fitAll']);
    expect(sanitizeRailGaps('fitAll', all, ['fitAll'])).toEqual(['fitAll']);
  });

  it('keeps known ids, dropping unknowns and duplicates', () => {
    expect(sanitizeRailGaps(['fitAll', 'bogus', 'fitAll', 2], all, [])).toEqual(['fitAll']);
  });

  it('respects an explicit empty separator set', () => {
    expect(sanitizeRailGaps([], all, ['fitAll'])).toEqual([]);
  });
});

describe('toggleRailTool', () => {
  it('shows a hidden tool at its catalog position', () => {
    expect(toggleRailTool(['wrLink'], 'add', all)).toEqual(['add', 'wrLink']);
    expect(toggleRailTool(['add', 'wrLink'], 'fitAll', all)).toEqual(['add', 'fitAll', 'wrLink']);
  });

  it('hides a shown tool', () => {
    expect(toggleRailTool(['add', 'fitAll'], 'add', all)).toEqual(['fitAll']);
  });
});

describe('moveRailTool / moveRailToolTo', () => {
  const on = ['add', 'fitAll', 'wrLink'];
  it('swaps neighbours and stops at the ends', () => {
    expect(moveRailTool(on, 'fitAll', -1)).toEqual(['fitAll', 'add', 'wrLink']);
    expect(moveRailTool(on, 'fitAll', 1)).toEqual(['add', 'wrLink', 'fitAll']);
    expect(moveRailTool(on, 'add', -1)).toEqual([...on]);
    expect(moveRailTool(on, 'wrLink', 1)).toEqual([...on]);
    expect(moveRailTool(on, 'ghost', 1)).toEqual([...on]);
  });

  it('moves to an absolute index, clamped', () => {
    expect(moveRailToolTo(on, 'wrLink', 0)).toEqual(['wrLink', 'add', 'fitAll']);
    expect(moveRailToolTo(on, 'add', 99)).toEqual(['fitAll', 'wrLink', 'add']);
    expect(moveRailToolTo(on, 'fitAll', -4)).toEqual(['fitAll', 'add', 'wrLink']);
    expect(moveRailToolTo(on, 'ghost', 1)).toEqual([...on]);
  });
});

describe('setRailTools', () => {
  it('shows a group in catalog order, merged with the current selection', () => {
    expect(setRailTools(['wrLink'], ['fitAll', 'add'], true, all)).toEqual([
      'add',
      'fitAll',
      'wrLink',
    ]);
  });

  it('hides a group, leaving the rest untouched', () => {
    expect(setRailTools(['add', 'fitAll', 'wrLink'], ['fitAll'], false, all)).toEqual([
      'add',
      'wrLink',
    ]);
  });
});
