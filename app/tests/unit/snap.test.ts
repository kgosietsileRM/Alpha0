/**
 * Move snapping math: alignment to other cards' edges/centres wins
 * within the threshold (and reports guide lines); otherwise the
 * selection box snaps onto the absolute 20-unit grid.
 */
import { describe, expect, it } from 'vitest';
import { snapMoveDelta } from '@/nodes/network';
import { normalize } from '@/studio/settings';

const box = { x: 100, y: 100, w: 210, h: 120 };

describe('snapMoveDelta', () => {
  it('aligns left edges and reports the guide', () => {
    const { delta, guides } = snapMoveDelta(box, [300, 405, 510], [50], { x: 196, y: 0 }, {
      grid: 20,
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
      grid: 0,
      align: true,
      thresh: 6,
    });
    // centre starts 205+192=397, candidate 400
    expect(delta.x).toBe(195);
    expect(guides.x).toEqual([400]);
  });

  it('grid snapping is absolute, not delta-relative', () => {
    const { delta, guides } = snapMoveDelta({ ...box, x: 107 }, [], [], { x: 13, y: 26 }, {
      grid: 20,
      align: false,
      thresh: 6,
    });
    // anchor x: 107+13=120 (already on grid); y: 100+26=126 -> 120
    expect(delta).toEqual({ x: 13, y: 20 });
    expect(guides.y).toEqual([120]);
  });

  it('no snap outside the threshold and with both off', () => {
    const far = snapMoveDelta(box, [1000], [1000], { x: 50, y: 50 }, {
      grid: 0,
      align: true,
      thresh: 6,
    });
    expect(far.delta).toEqual({ x: 50, y: 50 });
    expect(far.guides).toEqual({ x: [], y: [] });
    const off = snapMoveDelta(box, [150], [150], { x: 47, y: 47 }, {
      grid: 0,
      align: false,
      thresh: 6,
    });
    expect(off.delta).toEqual({ x: 47, y: 47 });
  });

  it('socket-row offsets align rows without box lines', () => {
    // Moving node rows sit at +31 and +58 from its top; the box edges
    // themselves do not participate.
    const { delta, guides } = snapMoveDelta(box, [], [200, 215], { x: 0, y: 40 }, {
      grid: 0,
      align: true,
      thresh: 6,
      boxLines: false,
      offsetsY: [31, 58],
    });
    // row 31 rides at 100+40+31=171 (miss), row 58 at 198 -> 200
    expect(delta.y).toBe(42);
    expect(guides.y).toEqual([200]);
  });

  it('grid size is honoured', () => {
    const { delta } = snapMoveDelta({ ...box, x: 103 }, [], [], { x: 5, y: 5 }, {
      grid: 10,
      align: false,
      thresh: 6,
    });
    expect(delta.x).toBe(7);
  });

  it('legacy snap toggles migrate into the algorithm set', () => {
    expect(normalize({ nodeSnap: true, nodeAlign: true }).snapAlgos).toBe('grid,edges,frames,origin');
    expect(normalize({ nodeSnap: false, nodeAlign: false }).snapping).toBe(false);
    expect(normalize({ nodeAlign: true }).snapAlgos).toBe('edges,frames,origin');
    expect(normalize({ snapAlgos: 'rows', snapping: false }).snapAlgos).toBe('rows');
    expect(normalize(null).snapAlgos).toBe('grid,edges,frames,rows,spacing,origin');
  });

  it('alignment beats grid when both are on', () => {
    const { delta, guides } = snapMoveDelta(box, [303], [], { x: 198, y: 0 }, {
      grid: 20,
      align: true,
      thresh: 6,
    });
    expect(delta.x).toBe(203);
    expect(guides.x).toEqual([303]);
  });
});
