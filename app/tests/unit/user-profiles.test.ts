import { describe, expect, it, vi } from 'vitest';

vi.mock('@/engine/io', () => ({ store: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/app/workspace', () => ({ refresh: vi.fn(), workLayout: vi.fn() }));
vi.mock('@/app/overlays', () => ({ say: vi.fn() }));
vi.mock('@/studio/arrangement', () => ({
  snapshot: (name: string) => ({ name, book: {}, overrides: {}, edit: {} }),
  restore: () => ({ split: 0.48, left: 0, right: 0 }),
}));

import {
  addUser,
  adoptProfileName,
  databaseNameForUser,
  deleteUser,
  getActiveUser,
  renameActiveUser,
  setUserAvatar,
  setUserColor,
  setUserHeroBg,
  USER_COLORS,
  setUserHomeView,
  switchUser,
  useUserProfiles,
} from '@/state/userProfiles';

describe('user profiles', () => {
  it('starts with a single default user adopting the legacy databases', () => {
    expect(useUserProfiles.getState().users).toHaveLength(1);
    expect(getActiveUser()).toMatchObject({ id: 'default', name: 'Local artist' });
    expect(databaseNameForUser('default', 'alpha0-recents')).toBe('alpha0-recents');
    expect(databaseNameForUser('default', 'alpha0-templates')).toBe('alpha0-templates');
    expect(databaseNameForUser('bea123', 'alpha0-recents')).toBe('alpha0-recents-bea123');
  });

  it('adopts a stored display name for the default user exactly once', () => {
    adoptProfileName('Bea');
    expect(getActiveUser().name).toBe('Bea');
    adoptProfileName('Cid');
    expect(getActiveUser().name).toBe('Bea');
  });

  it('adds users with trimmed names and palette colors, rejecting blanks', () => {
    expect(addUser('   ')).toBeNull();
    const bea = addUser('  Bea M  ');
    expect(bea).toMatchObject({ name: 'Bea M', color: '#6cb2ff' });
    expect(useUserProfiles.getState().users).toHaveLength(2);
  });

  it('switches the active user and refuses unknown ids', () => {
    const bea = useUserProfiles.getState().users.find((u) => u.name === 'Bea M')!;
    expect(switchUser('missing')).toBe(false);
    expect(switchUser(bea.id)).toBe(true);
    expect(getActiveUser().id).toBe(bea.id);
    expect(switchUser(bea.id)).toBe(false);
    expect(switchUser('default')).toBe(true);
    expect(getActiveUser().id).toBe('default');
  });

  it('renames the active user and keeps the name in sync', () => {
    expect(renameActiveUser('  ')).toBe(false);
    expect(renameActiveUser('Bea')).toBe(true);
    expect(getActiveUser().name).toBe('Bea');
  });

  it('keeps per-user display settings in the store', () => {
    setUserHomeView('list');
    expect(useUserProfiles.getState().homeView).toBe('list');
    setUserHeroBg('data:image/jpeg;base64,x');
    expect(useUserProfiles.getState().heroBg).toBe('data:image/jpeg;base64,x');
    setUserHeroBg(null);
    setUserHomeView('grid');
    expect(useUserProfiles.getState().heroBg).toBeNull();
    expect(useUserProfiles.getState().homeView).toBe('grid');
  });

  it('deletes other users but never the last one', () => {
    const extra = addUser('Guest')!;
    expect(deleteUser(extra.id)).toBe(true);
    expect(useUserProfiles.getState().users.some((u) => u.id === extra.id)).toBe(false);
    // Deleting the active user switches to the remaining one.
    const bea = useUserProfiles.getState().users.find((u) => u.name === 'Bea M')!;
    expect(deleteUser(getActiveUser().id)).toBe(true);
    expect(getActiveUser().id).toBe(bea.id);
    // Now only one user remains, and it cannot be deleted.
    expect(deleteUser(getActiveUser().id)).toBe(false);
    expect(useUserProfiles.getState().users).toHaveLength(1);
  });

  it('stores and clears a profile picture on the user record', () => {
    const id = getActiveUser().id;
    expect(setUserColor(id, USER_COLORS[3])).toBe(true);
    expect(getActiveUser().color).toBe(USER_COLORS[3]);
    expect(setUserColor(id, '#ff8052')).toBe(false);
    expect(setUserColor(id, 'nope')).toBe(false);
    expect(setUserColor('missing', USER_COLORS[0])).toBe(false);
    expect(getActiveUser().color).toBe(USER_COLORS[3]);
    expect(setUserAvatar(id, 'data:image/jpeg;base64,abc')).toBe(true);
    expect(getActiveUser().avatar).toBe('data:image/jpeg;base64,abc');
    expect(setUserAvatar('missing', 'data:image/jpeg;base64,x')).toBe(false);
    expect(setUserAvatar(id, null)).toBe(true);
    expect(getActiveUser().avatar).toBeUndefined();
  });
});
