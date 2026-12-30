import { describe, expect, it } from 'vitest';
import { sanitizeRailTools } from '@/nodes/railTools';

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
