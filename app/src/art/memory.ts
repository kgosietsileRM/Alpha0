import { store } from '@/engine/io';
import { patchUI, readUI } from '@/state/editor';
import type { Settings } from './types';
import { families, isArt } from './catalog';
import type { InkMode, Tool } from '@/model/types';
export function memory(tool: Tool, mode: InkMode) {
  const old = readUI().artPicks,
    artPicks = { ...old };
  const group = families(mode).find((g) => isArt(tool) && g.ids.includes(tool));
  if (group) artPicks[mode + ':' + group.id] = tool;
  if (tool !== 'select' && tool !== 'hand' && (group || !isArt(tool))) artPicks[mode] = tool;
  if (
    artPicks[mode] !== old[mode] ||
    (group && artPicks[mode + ':' + group.id] !== old[mode + ':' + group.id])
  )
    store('artPicks', artPicks).catch(() => {});
  return { artPicks };
}
export function setting(v: Partial<Settings>) {
  patchUI({ art: { ...readUI().art, ...v } });
}
