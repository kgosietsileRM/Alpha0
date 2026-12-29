import { create } from 'zustand';
import { uid } from '@/model/math';
import {
  normalize,
  readLocal,
  settings,
  settingsKey,
  storeLocal,
  useConfig,
  type Settings,
} from '@/studio/settings';
import { patchUI, readUI } from '@/state/editor';
import { defaults, type EditorUI } from '@/state/view';
import { restore, snapshot, type Named } from '@/studio/arrangement';
import { hydrateRecentProjects, useRecentsDatabase } from '@/state/recentProjects';
import { hydrateProjectTemplates, useTemplatesDatabase } from '@/state/projectTemplates';
import { store } from '@/engine/io';
import { refresh, workLayout } from '@/app/workspace';
import { say } from '@/app/overlays';

export interface AppUser {
  id: string;
  name: string;
  color: string;
  createdAt: number;
  /** Optional profile picture (downscaled data URL). */
  avatar?: string;
}

export type HomeViewMode = 'grid' | 'list';

type UserLayout = Partial<
  Pick<
    EditorUI,
    | 'left'
    | 'right'
    | 'split'
    | 'timelineOpen'
    | 'col'
    | 'height'
    | 'layout'
    | 'showWave'
    | 'section'
    | 'leftOpen'
    | 'rightOpen'
    | 'units'
    | 'showMarkers'
    | 'hideShy'
  >
> & { arrangement?: Named };

interface UserSetup {
  settings?: Settings;
  shortcutMap?: EditorUI['shortcutMap'];
  inkPicks?: EditorUI['inkPicks'];
  artPicks?: EditorUI['artPicks'];
  layout?: UserLayout;
  heroBg?: string | null;
  homeView?: HomeViewMode;
}

interface UserProfilesState {
  users: AppUser[];
  activeId: string;
  heroBg: string | null;
  homeView: HomeViewMode;
}

const USERS_KEY = 'alpha0.users.v1';
const SETUPS_KEY = 'alpha0.userSetups.v1';
const HERO_BG_KEY = 'alpha0.homeHeroBg';
const HOME_VIEW_KEY = 'alpha0.homeView';
export const DEFAULT_USER_ID = 'default';
export const USER_COLORS = ['#ff784b', '#6cb2ff', '#84d68a', '#e8c766', '#c792ea', '#4fd1c5', '#f27da7', '#9fb4d8'];

function cleanName(name: string): string {
  return name.trim().slice(0, 42);
}

/** The default user's databases keep the legacy names, so existing recents
 * and templates become the default user's without any migration. */
export function databaseNameForUser(id: string, base: string): string {
  return id === DEFAULT_USER_ID ? base : `${base}-${id}`;
}

function readUsersBlob(): { users: AppUser[]; activeId: string } | null {
  const raw = readLocal(USERS_KEY) as { users?: unknown; activeId?: unknown } | null;
  if (!raw || !Array.isArray(raw.users)) return null;
  const users: AppUser[] = [];
  for (const item of raw.users.slice(0, 24)) {
    const data = item as Partial<AppUser>;
    if (typeof data?.id !== 'string' || !data.id || typeof data?.name !== 'string' || !cleanName(data.name))
      continue;
    if (users.some((u) => u.id === data.id)) continue;
    users.push({
      id: data.id,
      name: cleanName(data.name),
      ...(typeof data.avatar === 'string' &&
      data.avatar.startsWith('data:image/') &&
      data.avatar.length < 600_000
        ? { avatar: data.avatar }
        : {}),
      color:
        typeof data.color === 'string' && /^#[0-9a-f]{6}$/i.test(data.color)
          ? data.color
          : USER_COLORS[users.length % USER_COLORS.length],
      createdAt: Number.isFinite(data.createdAt) ? Number(data.createdAt) : Date.now(),
    });
  }
  if (!users.length) return null;
  const activeId =
    typeof raw.activeId === 'string' && users.some((u) => u.id === raw.activeId) ? raw.activeId : users[0].id;
  return { users, activeId };
}

function readSetups(): Record<string, UserSetup> {
  const raw = readLocal(SETUPS_KEY);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, UserSetup>) : {};
}

function writeSetups(setups: Record<string, UserSetup>): void {
  storeLocal(SETUPS_KEY, setups);
}

function legacyHeroBg(): string | null {
  try {
    return localStorage.getItem(HERO_BG_KEY);
  } catch {
    return null;
  }
}

function legacyHomeView(): HomeViewMode {
  try {
    return localStorage.getItem(HOME_VIEW_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function persistStandalone(heroBg: string | null, homeView: HomeViewMode): void {
  try {
    if (heroBg) localStorage.setItem(HERO_BG_KEY, heroBg);
    else localStorage.removeItem(HERO_BG_KEY);
    localStorage.setItem(HOME_VIEW_KEY, homeView);
  } catch {
    // Storage unavailable; the in-memory values above still apply this visit.
  }
}

const start = readUsersBlob() ?? {
  users: [{ id: DEFAULT_USER_ID, name: 'Local artist', color: USER_COLORS[0], createdAt: Date.now() }],
  activeId: DEFAULT_USER_ID,
};
const startSetups = readSetups();

export const useUserProfiles = create<UserProfilesState>(() => ({
  users: start.users,
  activeId: start.activeId,
  heroBg: startSetups[start.activeId]?.heroBg ?? legacyHeroBg(),
  homeView: startSetups[start.activeId]?.homeView ?? legacyHomeView(),
}));

function writeUsers(): void {
  const { users, activeId } = useUserProfiles.getState();
  storeLocal(USERS_KEY, { users, activeId });
}

export function getActiveUser(): AppUser {
  const { users, activeId } = useUserProfiles.getState();
  return users.find((u) => u.id === activeId) ?? users[0];
}

function syncDatabases(id: string): void {
  useRecentsDatabase(databaseNameForUser(id, 'alpha0-recents'));
  useTemplatesDatabase(databaseNameForUser(id, 'alpha0-templates'));
}

function captureUserSetup(id: string): void {
  try {
    const ui = readUI();
    const layout: UserLayout = {
      left: ui.left,
      right: ui.right,
      split: ui.split,
      timelineOpen: ui.timelineOpen,
      col: ui.col,
      height: ui.height,
      layout: ui.layout,
      showWave: ui.showWave,
      section: ui.section,
      leftOpen: ui.leftOpen,
      rightOpen: ui.rightOpen,
      units: ui.units,
      showMarkers: ui.showMarkers,
      hideShy: ui.hideShy,
    };
    try {
      layout.arrangement = snapshot(getActiveUser().name);
    } catch {
      // Arrangement capture is best-effort; the numeric layout above still applies.
    }
    const setups = readSetups();
    setups[id] = {
      settings: normalize(settings()),
      shortcutMap: { ...ui.shortcutMap },
      inkPicks: ui.inkPicks,
      artPicks: ui.artPicks,
      layout,
      heroBg: useUserProfiles.getState().heroBg,
      homeView: useUserProfiles.getState().homeView,
    };
    writeSetups(setups);
  } catch {
    // Storage unavailable; switching still proceeds with the live state.
  }
}

function applyUserSetup(id: string): void {
  const setup = readSetups()[id];
  const live = settings();
  const applySettings = (values: Settings) => {
    const clean = normalize({ ...values, mic: live.mic, midi: live.midi });
    useConfig.setState({ values: clean, preview: undefined });
    storeLocal(settingsKey, clean);
  };
  if (!setup) {
    // Fresh user: factory defaults everywhere (device mic/midi preserved).
    applySettings(normalize({} as Settings));
    patchUI({
      shortcutMap: {},
      inkPicks: defaults.inkPicks,
      artPicks: defaults.artPicks,
      split: 0.48,
      left: 0,
      right: 0,
      col: 0,
    });
    void store('shortcuts', {}).catch(() => {});
    void store('inkPicks', defaults.inkPicks).catch(() => {});
    void store('artPicks', defaults.artPicks).catch(() => {});
    useUserProfiles.setState({ heroBg: null, homeView: 'grid' });
    persistStandalone(null, 'grid');
  } else {
    if (setup.settings) applySettings(setup.settings);
    if (setup.shortcutMap) {
      patchUI({ shortcutMap: setup.shortcutMap });
      void store('shortcuts', setup.shortcutMap).catch(() => {});
    }
    if (setup.inkPicks) {
      patchUI({ inkPicks: setup.inkPicks });
      void store('inkPicks', setup.inkPicks).catch(() => {});
    }
    if (setup.artPicks) {
      patchUI({ artPicks: setup.artPicks });
      void store('artPicks', setup.artPicks).catch(() => {});
    }
    if (setup.layout) {
      const { arrangement, ...base } = setup.layout;
      patchUI(base);
      void store('layout', setup.layout as never).catch(() => {});
      if (arrangement) {
        try {
          const { split, left, right } = restore(arrangement);
          patchUI({ split, left, right });
        } catch {
          // A damaged arrangement falls back to the numeric layout above.
        }
      }
    }
    const heroBg = setup.heroBg ?? null;
    const homeView = setup.homeView ?? 'grid';
    useUserProfiles.setState({ heroBg, homeView });
    persistStandalone(heroBg, homeView);
  }
  try {
    workLayout();
    refresh();
  } catch {
    // Layout refresh is best-effort outside the studio surface.
  }
}

function announceActive(user: AppUser): void {
  patchUI({ profile: user.name });
  void store('artist', user.name).catch(() => {});
}

export function switchUser(id: string): boolean {
  const { users, activeId } = useUserProfiles.getState();
  const target = users.find((u) => u.id === id);
  if (!target || id === activeId) return false;
  captureUserSetup(activeId);
  useUserProfiles.setState({ activeId: id });
  writeUsers();
  applyUserSetup(id);
  syncDatabases(id);
  void hydrateRecentProjects();
  void hydrateProjectTemplates();
  announceActive(target);
  say(`Switched to ${target.name}`, 'CircleUserRound');
  return true;
}

export function addUser(name: string): AppUser | null {
  const clean = cleanName(name);
  if (!clean) return null;
  const { users } = useUserProfiles.getState();
  const user: AppUser = {
    id: uid(),
    name: clean,
    color: USER_COLORS[users.length % USER_COLORS.length],
    createdAt: Date.now(),
  };
  useUserProfiles.setState({ users: [...users, user] });
  writeUsers();
  return user;
}

export function renameUser(id: string, name: string): boolean {
  const clean = cleanName(name);
  if (!clean) return false;
  const { users, activeId } = useUserProfiles.getState();
  if (!users.some((u) => u.id === id)) return false;
  useUserProfiles.setState({ users: users.map((u) => (u.id === id ? { ...u, name: clean } : u)) });
  writeUsers();
  if (id === activeId) announceActive({ ...getActiveUser(), name: clean });
  return true;
}

/** Set (or clear, with null) a user's profile picture. Stored as a small
 * downscaled data URL inside the user record. */
export function setUserColor(id: string, color: string): boolean {
  if (!USER_COLORS.includes(color)) return false;
  const { users } = useUserProfiles.getState();
  if (!users.some((u) => u.id === id)) return false;
  useUserProfiles.setState({ users: users.map((u) => (u.id === id ? { ...u, color } : u)) });
  writeUsers();
  return true;
}

export function setUserAvatar(id: string, avatar: string | null): boolean {
  const { users } = useUserProfiles.getState();
  if (!users.some((u) => u.id === id)) return false;
  useUserProfiles.setState({
    users: users.map((u) => {
      if (u.id !== id) return u;
      const { avatar: _old, ...rest } = u;
      return avatar ? { ...rest, avatar } : rest;
    }),
  });
  writeUsers();
  return true;
}

/** Downscale a picked image file to a JPEG data URL that fits the given width. */
export async function fittedImageFile(file: File, maxWidth = 1600): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(Error('Could not read that image'));
      img.src = url;
    });
    const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Image rendering is unavailable');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function renameActiveUser(name: string): boolean {
  return renameUser(useUserProfiles.getState().activeId, name);
}

export function deleteUser(id: string): boolean {
  const { users, activeId } = useUserProfiles.getState();
  const target = users.find((u) => u.id === id);
  if (!target || users.length <= 1) return false;
  const remaining = users.filter((u) => u.id !== id);
  const setups = readSetups();
  delete setups[id];
  writeSetups(setups);
  if (id === activeId) {
    const next = remaining[0];
    useUserProfiles.setState({ users: remaining, activeId: next.id });
    writeUsers();
    applyUserSetup(next.id);
    syncDatabases(next.id);
    void hydrateRecentProjects();
    void hydrateProjectTemplates();
    announceActive(next);
    say(`Removed ${target.name} · switched to ${next.name}`, 'CircleUserRound');
  } else {
    useUserProfiles.setState({ users: remaining });
    writeUsers();
    say(`Removed user ${target.name}`, 'CircleUserRound');
  }
  try {
    if (typeof indexedDB !== 'undefined') {
      indexedDB.deleteDatabase(databaseNameForUser(id, 'alpha0-recents'));
      indexedDB.deleteDatabase(databaseNameForUser(id, 'alpha0-templates'));
    }
  } catch {
    // The databases are orphaned at worst; the user record is already gone.
  }
  return true;
}

/** Adopt a previously stored profile display name as the default user's name
 * (once — after that, the user record is the source of truth). */
export function adoptProfileName(name: string | undefined): void {
  const clean = name ? cleanName(name) : '';
  if (!clean || clean === 'Local artist') return;
  const active = getActiveUser();
  if (active.id === DEFAULT_USER_ID && active.name === 'Local artist') renameUser(active.id, clean);
}

export function setUserHeroBg(heroBg: string | null): void {
  const id = useUserProfiles.getState().activeId;
  useUserProfiles.setState({ heroBg });
  const setups = readSetups();
  setups[id] = { ...setups[id], heroBg };
  writeSetups(setups);
  persistStandalone(heroBg, useUserProfiles.getState().homeView);
}

export function setUserHomeView(homeView: HomeViewMode): void {
  const id = useUserProfiles.getState().activeId;
  useUserProfiles.setState({ homeView });
  const setups = readSetups();
  setups[id] = { ...setups[id], homeView };
  writeSetups(setups);
  persistStandalone(useUserProfiles.getState().heroBg, homeView);
}

// Point the project stores at the active user's databases from the start.
syncDatabases(start.activeId);
