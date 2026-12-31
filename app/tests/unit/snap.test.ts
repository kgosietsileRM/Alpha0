/**
 * Move snapping math: alignment to other cards' edges/centres wins
 * within the threshold (and reports guide lines); otherwise the
 * selection box snaps onto the absolute 20-unit grid.
 */
import { describe, expect, it } from 'vitest';
import { snapMoveDelta } from '@/nodes/network';

const box = { x: 100, y: 100, w: 210, h: 120 };

describe('snapMoveDelta', () => {
  it('aligns left edges and reports the guide', () => {
    const { delta, guides } = snapMoveDelta(box, [300, 405, 510], [50], { x: 196, y: 0 }, {
      grid: true,
      align: true,
      thresh: 6,
    });
    // moving left edge lands at 296, candidate 300 is 4 away
    expect(delta.x).toBe(200);
    expect(guides.x).toEqual([300]);
    expect(delta.y).toBe(0);
  });

  it('aligns centres when edges miss', () => {
    const { delta, guides } = snapMoveDelta(box, [400], [], { x: 192, y: 0 }, {
      grid: false,
      align: true,
      thresh: 6,
    });
    // centre starts 205+192=397, candidate 400
    expect(delta.x).toBe(195);
    expect(guides.x).toEqual([400]);
  });

  it('grid snapping is absolute, not delta-relative', () => {
    const { delta, guides } = snapMoveDelta({ ...box, x: 107 }, [], [], { x: 13, y: 26 }, {
      grid: true,
      align: false,
      thresh: 6,
    });
    // anchor x: 107+13=120 (already on grid); y: 100+26=126 -> 120
    expect(delta).toEqual({ x: 13, y: 20 });
    expect(guides.y).toEqual([120]);
  });

  it('no snap outside the threshold and with both off', () => {
    const far = snapMoveDelta(box, [1000], [1000], { x: 50, y: 50 }, {
      grid: false,
      align: true,
      thresh: 6,
    });
    expect(far.delta).toEqual({ x: 50, y: 50 });
    expect(far.guides).toEqual({ x: [], y: [] });
    const off = snapMoveDelta(box, [150], [150], { x: 47, y: 47 }, {
      grid: false,
      align: false,
      thresh: 6,
    });
    expect(off.delta).toEqual({ x: 47, y: 47 });
  });

  it('alignment beats grid when both are on', () => {
    const { delta, guides } = snapMoveDelta(box, [303], [], { x: 198, y: 0 }, {
      grid: true,
      align: true,
      thresh: 6,
    });
    expect(delta.x).toBe(203);
    expect(guides.x).toEqual([303]);
  });
});
