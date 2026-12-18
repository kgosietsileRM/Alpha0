import { clamp } from '@/model/math';
export type Screen = { w: number; h: number; top: number };
export type FloatRect = { x: number; y: number; w: number; h: number };
export const previewChrome = 74;
export function isRect(r: unknown): r is FloatRect {
  if (!r || typeof r !== 'object') return false;
  const { x, y, w, h } = r as FloatRect;
  return [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0;
}
/** Keep both the title and resize grip reachable. A short-lived viewport
 * change (rotation, keyboard, or another view) needn't alter saved bounds. */
export function previewRect(screen: Screen, ratio: number, saved?: FloatRect): FloatRect {
  const edge = 6,
    top = Math.max(edge, Math.min(screen.h - 145, screen.top + edge));
  const w = clamp(Math.round(saved?.w ?? clamp(screen.w * 0.27, 254, 482)), 216, screen.w - 2 * edge);
  const h = clamp(
    Math.round(saved?.h ?? Math.min(clamp(screen.h * 0.45, 178, 495), (w - 2) / ratio + previewChrome)),
    140,
    screen.h - top - edge
  );
  return {
    w,
    h,
    x: clamp(Math.round(saved?.x ?? screen.w - w - 20), edge, screen.w - edge - w),
    y: clamp(Math.round(saved?.y ?? top + 14), top, screen.h - edge - h),
  };
}
export function adjustPreview(r: FloatRect, screen: Screen, resize: boolean, dx: number, dy: number) {
  const moved = resize
    ? { ...r, w: Math.min(r.w + dx, screen.w - r.x - 6), h: Math.min(r.h + dy, screen.h - r.y - 6) }
    : { ...r, x: r.x + dx, y: r.y + dy };
  return previewRect(screen, 1, moved);
}
export function pictureSize({ w, h }: FloatRect, sw: number, sh: number, dpi: number) {
  const k = Math.max(0, Math.min((w - 2) / sw, (h - previewChrome) / sh));
  const scale = Math.min(k * clamp(dpi, 1.25, 2), 1, 1280 / Math.max(sw, sh));
  return {
    width: Math.max(1, Math.round(sw * scale)),
    height: Math.max(1, Math.round(sh * scale)),
    style: { width: k * sw, height: k * sh },
  };
}
