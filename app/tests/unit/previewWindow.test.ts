import { describe, it, expect } from 'vitest';
import { adjustPreview, isRect, previewRect, pictureSize, previewChrome } from '@/timeline/previewRect';
const screen = { w: 1440, h: 900, top: 96 };
describe('timeline viewer', () => {
  it('remains movable and reachable with out-of-range stored bounds, rotation and a soft keyboard', () => {
    const saved = { x: -130, y: 730, w: 485, h: 260 };
    expect(isRect({ ...saved, h: NaN })).toBe(false);
    expect(isRect({ ...saved, x: '1px' })).toBe(false);
    expect(isRect(saved)).toBe(true);
    for (const view of [screen, { w: 320, h: 576, top: 88 }, { w: 524, h: 286, top: 84 }]) {
      const r = previewRect(view, 4 / 3, saved);
      expect(r.y).toBeGreaterThan(view.top);
      expect(r.x).toBeGreaterThan(0);
      expect(r.w + r.x).toBeLessThan(view.w);
      expect(r.h + r.y).toBeLessThan(view.h);
      const pos = adjustPreview(r, view, false, 9999, -9999);
      const size = adjustPreview(pos, view, true, 9999, 9999);
      expect(size.x).toBe(pos.x);
      expect(size.y).toBe(pos.y);
      expect(size.h + size.y).toBeLessThan(view.h);
    }
    expect(saved.y).toBe(730);
  });
  it('preserves portrait, square and film framing and caps raster memory', () => {
    for (const [w, h] of [
      [1080, 1920],
      [360, 360],
      [8192, 2792],
    ]) {
      const r = previewRect(screen, w / h);
      const p = pictureSize(r, w, h, 3);
      expect(p.style.width / p.style.height).toBeCloseTo(w / h, 5);
      expect(p.style.width).toBeLessThanOrEqual(r.w);
      expect(p.style.height).toBeLessThanOrEqual(r.h - previewChrome + 1);
      expect(p.width).toBeLessThanOrEqual(Math.min(w, 1280));
      expect(p.height).toBeLessThanOrEqual(Math.min(h, 1280));
    }
  });
});
