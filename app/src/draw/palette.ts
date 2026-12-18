import { create } from 'zustand';
import { releaseKeys } from './contact';

/** These are local workspace preferences, not project or layer metadata.
 * The scripts-only offline viewer may disallow even reading localStorage. */
export function recall(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem('kinetic.tools.1.' + key) ?? 'null');
  } catch {
    return null;
  }
}
export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem('kinetic.tools.1.' + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export type Position = { x: number; y: number };
function lastPosition(): Position | null {
  const p = recall('position') as Position | null;
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
}
export const usePalette = create(() => ({ open: false, folded: false, position: lastPosition() }));
export const palette = usePalette.getState;
export function showPalette() {
  usePalette.setState({ open: true, folded: false });
}
export function hidePalette() {
  usePalette.setState({ open: false, folded: false });
  releaseKeys();
}
export function foldPalette() {
  usePalette.setState({ folded: !palette().folded });
}
export function positionPalette(position: Position | null) {
  usePalette.setState({ position });
  remember('position', position);
}
