import { describe, expect, it } from 'vitest';
import { catalog } from '@/nodes/catalog';
import { inferredUnit } from '@/nodes/units';

describe('unit inference from titles', () => {
  it('reads seconds from s/sec/secs title tails', () => {
    expect(inferredUnit({ id: 'life', title: 'Lifetime (s)' })).toBe('s');
    expect(inferredUnit({ id: 'at', title: 'Time s' })).toBe('s');
    expect(inferredUnit({ id: 'dur', title: 'Duration (sec)' })).toBe('s');
    expect(inferredUnit({ id: 'dur2', title: 'Duration secs' })).toBe('s');
  });

  it('reads percent inside parentheses', () => {
    expect(inferredUnit({ id: 'o', title: 'Opacity (%)' })).toBe('%');
    expect(inferredUnit({ id: 'o2', title: 'Opacity %' })).toBe('%');
  });

  it('keeps the established inferences and authored units', () => {
    expect(inferredUnit({ id: 'a', title: 'Angle °' })).toBe('deg');
    expect(inferredUnit({ id: 'w', title: 'Stroke px' })).toBe('px');
    expect(inferredUnit({ id: 'lens', title: 'Lens mm' })).toBe('mm');
    expect(inferredUnit({ id: 'a2', title: 'Angle °', unit: 'rad' })).toBe('rad');
  });

  it('leaves counts and plurals unitless', () => {
    expect(inferredUnit({ id: 'count', title: 'Count' })).toBeUndefined();
    expect(inferredUnit({ id: 'points', title: 'Points' })).toBeUndefined();
    expect(inferredUnit({ id: 'rows', title: 'Rows' })).toBeUndefined();
  });
});

describe('Geometry Properties sections', () => {
  it('groups its long numeric list into card sections', () => {
    const spec = catalog.geometryProperties;
    const sectionOf = (id: string) => spec.inputs.find((p) => p.id === id)?.section;
    expect(sectionOf('x')).toBe('Position & Size');
    expect(sectionOf('sizeY')).toBe('Position & Size');
    expect(sectionOf('scaleX')).toBe('Scale');
    expect(sectionOf('pivotY')).toBe('Rotation & Pivot');
    expect(sectionOf('steps')).toBe('Corners');
    expect(sectionOf('offset')).toBe('Trim');
    expect(sectionOf('resample')).toBeUndefined();
    const controlSection = (id: string) => spec.controls.find((p) => p.id === id)?.section;
    expect(controlSection('style')).toBe('Paint');
    expect(controlSection('direction')).toBe('Path');
  });
});
