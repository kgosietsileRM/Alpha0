import { expect, test } from 'vitest';
import { divisions, track, delta, grid, divider } from '@/space/divisions';

test('Viewport geometry protects both neighbors and fills the grid to a pixel', () => {
  for (const span of [0, 164, 220, 327, 412, 485, 731, 1600, 4535]) {
    for (const pos of [0.0001, 0.25, 0.5, 0.988]) {
      const t = track(span, pos, 190);
      expect(t.pos).toBeGreaterThanOrEqual(t.min);
      expect(t.space - t.pos).toBeGreaterThanOrEqual(t.min);
      expect(t.space + divider).toBe(Math.max(divider, span));
      expect(t.pos).toBe(Math.round(t.pos));
      if (span >= 506) expect(t.min).toBe(190);
    }
  }
});

test('Split columns, stacked rows and the quad cross each keep their own size', () => {
  const a = divisions(),
    b = delta(grid(906, 456, 2, a), a, 'x', 90, 72);
  expect(b).toEqual({ ...a, side: 0.6 });
  const c = delta(grid(906, 456, 4, b), b, 'xy', -90, 90);
  expect(c).toEqual({ ...b, column: 0.4, row: 0.7 });
  const d = { ...c, stacked: true };
  expect(delta(grid(906, 456, 2, d), d, 'y', 94, -45)).toEqual({ ...d, stack: 0.4 });
  expect(delta(grid(906, 456, 4, c), c, 'xy', 0, 0, true)).toEqual(b);
  expect(delta(grid(906, 456, 4, c), c, 'x', 0, 0, true)).toEqual({ ...c, column: 0.5 });
});

test('Invalid viewport settings reset per axis; shrinking never changes saved ratios', () => {
  const a = divisions({ side: -10, stack: NaN, column: 0.15, row: 2, stacked: false });
  expect(a).toEqual({ ...divisions(), column: 0.15 });
  expect(grid(700, 350, 4, a).x.pos).toEqual(190);
  expect(grid(2006, 350, 4, a).x.pos).toEqual(300);
  expect(grid(2006, 350, 1, a)).toMatchObject({ rows: false, columns: false });
});
