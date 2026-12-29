/**
 * Canvas guides evidence: the draft shown while dragging a guide replaces
 * that guide (no duplicate line), new guides append, and guide snapping
 * resolves per-axis within radius. Snap-to-nearby defaults on so anchors,
 * bounds, canvas edges/centres and guides catch without a settings hunt
 * (Ctrl/Cmd still bypasses per-gesture).
 */
import { describe, expect, it } from 'vitest';
import { shownGuides } from '@/draw/Rulers';
import { magnet } from '@/draw/magnet';
import { defaults } from '@/art/types';
import type { SceneGuide } from '@/model/types';

const gx = (position: number, id = 'gx'): SceneGuide => ({ id, axis: 'x', position });
const gy = (position: number, id = 'gy'): SceneGuide => ({ id, axis: 'y', position });

describe('shownGuides', () => {
  it('returns the guides unchanged without a draft', () => {
    const guides = [gx(10), gy(20)];
    expect(shownGuides(guides)).toBe(guides);
  });

  it('replaces the dragged guide in place', () => {
    const guides = [gx(10), gy(20)];
    const shown = shownGuides(guides, gx(42));
    expect(shown).toEqual([gx(42), gy(20)]);
    expect(guides[0].position).toBe(10); // original untouched until commit
  });

  it('appends a brand-new guide draft', () => {
    expect(shownGuides([gx(10)], gy(5, 'new'))).toEqual([gx(10), gy(5, 'new')]);
  });
});

describe('canvas snapping (guideMagnet covered in canvas-guides.test.ts)', () => {
  it('magnet catches canvas edges and centre lines, per axis independently', () => {
    expect(magnet([3, 300], [], 8, 800, 600)?.point).toEqual([0, 300]);
    expect(magnet([403, 300], [], 8, 800, 600)?.point).toEqual([400, 300]);
    expect(magnet([403, 597], [], 8, 800, 600)?.point).toEqual([400, 600]);
  });
});

describe('snap defaults', () => {
  it('snap-to-nearby (anchors, bounds, guides, canvas) defaults on', () => {
    expect(defaults.snapNearby).toBe(true);
  });
});
