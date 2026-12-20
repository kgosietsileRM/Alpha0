import { create } from 'zustand';
import { setTimelineOpen, refresh } from '@/app/workspace';
import { readUI, selectLayer, patchUI } from '@/state/editor';
import { setMode } from '@/timeline/viewport';
import { mutate } from '@/state/history';
import { scene } from '@/state/access';
import { touch } from './mix';
import { editLayout, useLayout } from '@/desk/prefs';
import type { Domain, Strip } from './types';
export const rooms = {
  Cut: 'Scissors',
  Effects: 'Sparkles',
  Mixer: 'SlidersHorizontal',
  Record: 'Mic',
  Sync: 'Activity',
};
export type Room = keyof typeof rooms;
export type Tool = 'Move' | 'Blade' | 'Volume' | 'Range';
interface Desk {
  tab: Room;
  tool: Tool;
  zoom: number;
  size: number;
  lane: string;
  strip: string;
  domain: Domain;
  unit: string;
  graph: boolean;
  node: string;
  library: string;
  search: string;
}
export const useDesk = create<Desk>(() => ({
  tab: 'Cut',
  tool: 'Move',
  zoom: 1,
  size: 86,
  lane: '',
  strip: '',
  domain: 'image',
  unit: '',
  graph: false,
  node: '',
  library: '',
  search: '',
}));
export const desk = useDesk.setState;
export function showEdit(tab: Room, options: Partial<Desk> = {}) {
  setTimelineOpen(true);
  if (readUI().mode !== 'edit') setMode('edit');
  patchUI({ drawer: null });
  desk({ tab, ...options });
}
/** Sounds live in the Asset Browser now: open Edit with its Sounds tab
 * frontmost in the media (asset) panel. */
export function showSounds() {
  patchUI({ assetTab: 'sounds' });
  showEdit('Cut');
  const l = useLayout.getState().rooms.Cut;
  editLayout('Cut', {
    hide: { ...l.hide, left: false },
    active: { ...l.active, left: 'media' },
  });
}
export function pickClip(id: string) {
  selectLayer(id);
  patchUI({ section: 'sound', tool: 'select' });
  refresh();
}
export function stripEdit(id: string, change: (row: Strip) => void) {
  mutate(() => change(touch(scene(), id)));
}
