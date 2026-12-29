/**
 * Portal popover placement (color picker / select menus): anchored below
 * the trigger, flipped above near the bottom edge, clamped inside the
 * viewport on both axes — including degenerate tiny-viewport cases.
 */
import { describe, expect, it } from 'vitest';
import { popoverPosition } from '@/components/FormControls';

const trig = (left: number, top: number, bottom: number) => ({ left, top, bottom });

describe('popoverPosition', () => {
  it('places below the trigger when it fits', () => {
    expect(popoverPosition(trig(100, 80, 108), 226, 200, 1280, 800)).toEqual({ left: 100, top: 112 });
  });

  it('flips above near the bottom edge', () => {
    expect(popoverPosition(trig(100, 700, 728), 226, 200, 1280, 800)).toEqual({ left: 100, top: 496 });
  });

  it('clamps against the right edge', () => {
    expect(popoverPosition(trig(1200, 80, 108), 226, 200, 1280, 800)).toEqual({ left: 1048, top: 112 });
  });

  it('clamps against the left edge', () => {
    expect(popoverPosition(trig(-40, 80, 108), 226, 200, 1280, 800)).toEqual({ left: 6, top: 112 });
  });

  it('keeps an oversized popover reachable in a tiny viewport', () => {
    expect(popoverPosition(trig(700, 700, 728), 226, 900, 800, 600)).toEqual({ left: 568, top: 6 });
    expect(popoverPosition(trig(10, 10, 38), 900, 200, 800, 600)).toEqual({ left: 6, top: 42 });
  });
});
