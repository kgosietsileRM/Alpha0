import { clamp } from '@/model/math';
import { readLocal, storeLocal } from './settings';
import type { Box, Size } from '@/desk/layout';
const key = 'kinetic.studio.windows.1';
/** Do not retain project, layer or clip names in device preferences. */
export function windowId(title: string) {
  let hash = 0;
  for (const c of title) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
  return 'w' + (hash >>> 0).toString(36);
}
export function fitWindow(b: Box, screen: Size, min: Size = { w: 322, h: 208 }, gap = 8): Box {
  const maxW = Math.max(1, screen.w - gap * 2),
    maxH = Math.max(1, screen.h - gap * 2),
    w = clamp(b.w, Math.min(min.w, maxW), maxW),
    h = clamp(b.h, Math.min(min.h, maxH), maxH);
  return { w, h, x: clamp(b.x, gap, screen.w - w - gap), y: clamp(b.y, gap, screen.h - h - gap) };
}
const finite = (b: Box) => b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w > 0 && b.h > 0;
const saved = readLocal(key);
let positions: Record<string, Box> = Object.fromEntries(
  Object.entries(saved ?? {})
    .filter(([k, b]) => /^w[0-9a-z]{1,8}$/.test(k) && finite(b as Box))
    .slice(0, 40)
) as Record<string, Box>;
export function lastWindow(id: string) {
  return positions[id];
}
export function rememberWindow(id: string, box?: Box) {
  const next = { ...positions };
  delete next[id];
  positions = {
    ...(box && finite(box) ? { [id]: box } : {}),
    ...Object.fromEntries(Object.entries(next).slice(0, 39)),
  };
  storeLocal(key, positions);
}
export function clearWindows() {
  positions = {};
  storeLocal(key, {});
}
