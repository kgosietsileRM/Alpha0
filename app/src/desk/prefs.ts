import { settings } from '@/studio/settings';
import { create } from 'zustand';
import type { Room } from '@/reel/desk';
import { cleanWorkspace, fresh, names, type RoomLayout, type Workspace, type Panel } from './layout';

export interface Saved {
  label: string;
  rooms: Workspace;
  tab: Room;
}
interface Preferences {
  rooms: Workspace;
  saved: Saved[];
  name: string;
  pins: string[];
  clips: string[];
  guides: boolean;
  meter: 'wide' | 'tight';
}
interface View extends Preferences {
  local: boolean;
  focus?: Panel;
  phone?: Panel;
  top: Panel[];
}
const key = 'kinetic.edit.workbench.v1';
const keys = (v: unknown) =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length < 100).slice(0, 150) : [];
export function preferences(raw?: string | null): Preferences {
  let v;
  try {
    v = JSON.parse(raw ?? '{}');
  } catch {
    v = null;
  }
  const saved: Saved[] = [];
  if (Array.isArray(v?.saved))
    for (const p of v.saved.slice(0, 18)) {
      if (typeof p?.label !== 'string' || !p.label.trim() || !names.includes(p.tab)) continue;
      saved.push({ label: p.label.trim().slice(0, 42), tab: p.tab, rooms: cleanWorkspace(p.rooms) });
    }
  return {
    rooms: cleanWorkspace(v?.rooms),
    saved,
    name: saved.find((s) => s.label === v?.name)?.label ?? '',
    pins: keys(v?.pins),
    clips: keys(v?.clips),
    guides: v?.guides !== false,
    meter: v?.meter === 'tight' ? 'tight' : 'wide',
  };
}
function start() {
  try {
    const stored = preferences(window.localStorage.getItem(key));
    if (!settings().restore) stored.rooms = cleanWorkspace(null);
    if (!settings().floats) for (const r of names) stored.rooms[r].free = {};
    return { ...stored, local: true };
  } catch {
    return { ...preferences(), local: false };
  }
}
export const useLayout = create<View>(() => ({ ...start(), top: [] }));
export const pref = useLayout.setState;
let timer: number | undefined;
function write() {
  const { rooms, saved, name, pins, clips, guides, meter, local } = useLayout.getState();
  if (!local) return;
  try {
    localStorage.setItem(key, JSON.stringify({ rooms, saved, name, pins, clips, guides, meter }));
  } catch {
    pref({ local: false });
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', write);
  useLayout.subscribe((s, prev) => {
    if (
      !s.local ||
      (s.rooms === prev.rooms &&
        s.saved === prev.saved &&
        s.name === prev.name &&
        s.pins === prev.pins &&
        s.clips === prev.clips &&
        s.guides === prev.guides &&
        s.meter === prev.meter)
    )
      return;
    window.clearTimeout(timer);
    timer = window.setTimeout(write, 120);
  });
}
export function editLayout(tab: Room, change: Partial<RoomLayout>) {
  pref((st) => ({ rooms: { ...st.rooms, [tab]: { ...st.rooms[tab], ...change } } }));
}
export function raise(id: Panel) {
  pref((s) => (s.top.at(-1) === id ? s : { top: [...s.top.filter((p) => p !== id), id] }));
}
export function saveLayout(label: string, tab: Room) {
  const s = useLayout.getState();
  if (!label.trim()) return;
  const name = label.trim().slice(0, 42);
  const copy = { tab, label: name, rooms: cleanWorkspace(s.rooms) };
  pref({ saved: [copy, ...s.saved.filter((p) => p.label !== name)].slice(0, 18), name });
  write();
}
export function loadLayout(p: Saved) {
  pref({ rooms: cleanWorkspace(p.rooms), name: p.label, focus: undefined, phone: undefined, top: [] });
  write();
}
export function resetPanels(tab?: Room) {
  const { rooms } = useLayout.getState();
  pref({
    rooms: tab ? { ...rooms, [tab]: fresh(tab) } : cleanWorkspace({}),
    focus: undefined,
    phone: undefined,
    name: '',
    top: [],
  });
  write();
}
export function favorite(key: 'pins' | 'clips', id: string) {
  const a = useLayout.getState()[key];
  pref({ [key]: a.includes(id) ? a.filter((k) => k !== id) : [id, ...a].slice(0, 150) });
}
