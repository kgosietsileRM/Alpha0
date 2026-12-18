import { create } from 'zustand';
import { cleanKit, type Kit } from './personal';
import { normalize, readLocal, storeLocal, type Settings } from './settings';
import { sanitizeNamed, type Named } from './arrangement';
export type Keys = Record<string, string>;
export interface Profile {
  name: string;
  settings: Settings;
  keys: Keys;
  kit: Kit;
  panels?: Named;
}
const profileKey = 'kinetic.profiles.1';
export function cleanProfile(input: unknown, validTitles?: string[]): Profile | undefined {
  const data = input as Partial<Profile>;
  if (
    typeof data?.name !== 'string' ||
    !data.name.trim() ||
    !data.settings ||
    typeof data.settings !== 'object'
  )
    return;
  const keys: Keys = {};
  for (const [name, key] of Object.entries(data.keys ?? {})) {
    if (
      name.length > 100 ||
      (validTitles && !validTitles.includes(name)) ||
      Object.hasOwn(Object.prototype, name)
    )
      continue;
    if (
      typeof key === 'string' &&
      key.length < 54 &&
      key !== 'Ctrl+,' &&
      (!key || !Object.values(keys).includes(key))
    )
      keys[name] = key;
  }
  const name = data.name.trim().slice(0, 42);
  return {
    name,
    keys,
    settings: { ...normalize(data.settings), mic: '', midi: 'Off' },
    kit: cleanKit(data.kit),
    panels: data.panels?.book ? sanitizeNamed({ ...data.panels, name }) : undefined,
  };
}
export const maxProfiles = 18;
const read = readLocal(profileKey);
const start: Profile[] = [];
if (Array.isArray(read))
  for (const item of read.slice(0, maxProfiles)) {
    const p = cleanProfile(item);
    if (p && !start.some((t) => t.name === p.name)) start.push(p);
  }
export const useProfiles = create<{ list: Profile[] }>(() => ({ list: start }));
export function keepProfiles(list: Profile[]) {
  useProfiles.setState({ list });
  return storeLocal(profileKey, list);
}
