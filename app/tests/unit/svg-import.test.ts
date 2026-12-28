import { describe, expect, it } from 'vitest';
import { transformStrokeScale } from '@/ink/svgImport';

describe('SVG transform stroke scale', () => {
  it('is 1 without transforms and under rigid motion', () => {
    expect(transformStrokeScale([])).toBe(1);
    expect(transformStrokeScale(['translate(10 20)'])).toBe(1);
    expect(transformStrokeScale(['rotate(45)'])).toBeCloseTo(1);
    expect(transformStrokeScale(['rotate(30 10 10)'])).toBeCloseTo(1);
    expect(transformStrokeScale(['translate(5,5)', 'rotate(-15)'])).toBeCloseTo(1);
  });
  it('tracks uniform scales through composition', () => {
    expect(transformStrokeScale(['scale(2)'])).toBe(2);
    expect(transformStrokeScale(['scale(2,2)'])).toBe(2);
    expect(transformStrokeScale(['translate(5 5) scale(0.5)'])).toBeCloseTo(0.5);
    expect(transformStrokeScale(['scale(3)', 'scale(0.25)'])).toBeCloseTo(0.75);
    expect(transformStrokeScale(['matrix(0 -2 2 0 0 0)'])).toBeCloseTo(2);
    expect(transformStrokeScale(['scale(2) rotate(90)'])).toBeCloseTo(2);
  });
  it('rejects non-uniform scales, skews and unparseable text', () => {
    expect(transformStrokeScale(['scale(2,1)'])).toBeUndefined();
    expect(transformStrokeScale(['scale(0)'])).toBeUndefined();
    expect(transformStrokeScale(['skewX(15)'])).toBeUndefined();
    expect(transformStrokeScale(['skewY(-10)'])).toBeUndefined();
    expect(transformStrokeScale(['scale(2) skewX(5)'])).toBeUndefined();
    expect(transformStrokeScale(['bogus(1)'])).toBeUndefined();
    expect(transformStrokeScale(['translate()'])).toBeUndefined();
    expect(transformStrokeScale(['scale(2'])).toBeUndefined();
  });
});
