import type { Point } from '@/model/types';
import type { Settings } from '@/art/types';
/** Reflect in scene space, even on a rotated, scaled or parented layer.
 * Separate trails mean there is never a segment joining the two sides. */
export function reflections(points: Point[], mode: Settings['mirror'], w: number, h: number) {
  const trails = [points];
  if (mode === 'Left / right' || mode === 'Both') trails.push(points.map(([x, y]) => [w - x, y]));
  if (mode === 'Top / bottom' || mode === 'Both') {
    for (const p of trails.slice()) trails.push(p.map(([x, y]) => [x, h - y]));
  }
  return trails;
}
export const mirrored = (t: string) =>
  [
    'pencil',
    'paintbrush',
    'pxBrush',
    'pxPencil',
    'eraser',
    'pattern',
    'bgErase',
    'replaceColor',
    'mixer',
    'dodge',
    'burn',
    'sponge',
    'blurBrush',
    'sharpen',
    'smudge',
  ].includes(t);
