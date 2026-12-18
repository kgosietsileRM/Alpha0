import { clamp } from '@/model/math';

// Only store ratios. A temporary small monitor must not rewrite someone's
// preferred split, and moving the timeline must never resize the composition.
export interface Divisions {
  stacked: boolean;
  side: number;
  stack: number;
  column: number;
  row: number;
}
export const divider = 6;
export type Axis = 'x' | 'y' | 'xy';
export function divisions(raw?: Partial<Divisions> | null): Divisions {
  const read = (n?: number) => (Number.isFinite(n) && n! > 0 && n! < 1 ? n! : 0.5);
  return {
    stacked: raw?.stacked === true,
    side: read(raw?.side),
    stack: read(raw?.stack),
    column: read(raw?.column),
    row: read(raw?.row),
  };
}
export function track(span: number, fraction: number, limit: number) {
  const space = Math.max(0, Math.round(span) - divider);
  const min = Math.floor(Math.min(limit, space * 0.38));
  const max = space - min;
  const pos = clamp(Math.round(space * fraction), min, max);
  return { pos, space, min, max, percent: space ? Math.round((100 * pos) / space) : 50 };
}
export function grid(w: number, h: number, layout: number, ratios: Divisions) {
  const quad = layout === 4;
  return {
    x: track(w, quad ? ratios.column : ratios.side, 190),
    y: track(h, quad ? ratios.row : ratios.stack, 94),
    columns: quad || (layout === 2 && !ratios.stacked),
    rows: quad || (layout === 2 && ratios.stacked),
  };
}
export function delta(
  basis: ReturnType<typeof grid>,
  ratios: Divisions,
  axis: Axis,
  dx: number,
  dy: number,
  center = false
): Divisions {
  const next = { ...ratios };
  const shift = ({ pos, min, max, space }: ReturnType<typeof track>, delta: number) =>
    !space || center ? 0.5 : clamp(pos + delta, min, max) / space;
  if (basis.columns && axis !== 'y') next[basis.rows ? 'column' : 'side'] = shift(basis.x, dx);
  if (basis.rows && axis !== 'x') next[basis.columns ? 'row' : 'stack'] = shift(basis.y, dy);
  return next;
}
