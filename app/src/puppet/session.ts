import { patchUI, readUI } from '@/state/editor';
import type { Layer } from '@/model/types';
import type { Surface } from './types';
import type { RigSession } from './options';
export function settings(changes: Partial<RigSession>) {
  patchUI({ puppet: { ...readUI().puppet, ...changes } });
}
let painting = 0;
/** Only the monitor is permitted to read preview state. Project files,
 * other scenes, background caching, thumbnails and exports never see it. */
export function proofSkin(paint: () => void) {
  painting++;
  try {
    paint();
  } finally {
    painting--;
  }
}
export function previewSkin(l: Layer, f: number, s: Surface, guide = false) {
  if (!painting && !guide) return;
  const ui = readUI();
  if (ui.frame !== f || ui.rigLayer !== l.id || ui.rigTool !== 'weights') return;
  const { draft, factor } = ui.puppet;
  if (draft?.surface === s.id) return { rows: draft.rows };
  if (factor?.id === s.id) return { factor: factor.value, volume: factor.volume };
}
