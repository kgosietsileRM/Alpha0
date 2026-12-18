import { create } from 'zustand';
import { say } from '@/app/overlays';
import { readLocal, storeLocal } from '@/studio/settings';
import { validRack } from '@/reel/guard';
import type { Domain, Unit } from '@/reel/types';
import { isLens } from './catalog';

// The existing channel library also serves clips and graph nodes. Store only
// static values. The layer's separate project preset keeps full animation.
export interface Patch {
  name: string;
  rack: Unit[];
}
const keys = { audio: 'kinetic.processor-presets.v1', image: 'kinetic.picture-presets.v1' };
function load(type: Domain): Patch[] {
  const data = readLocal(keys[type]);
  if (!Array.isArray(data)) return [];
  return data
    .filter((p: Patch) => {
      if (
        typeof p?.name !== 'string' ||
        p.name.length > 42 ||
        !p.name.trim() ||
        !Array.isArray(p.rack) ||
        p.rack.length !== 1
      )
        return false;
      if (type === 'audio') return validRack(p.rack);
      const u = p.rack[0];
      return (
        !!u &&
        isLens(u.kind) &&
        !!u.settings &&
        typeof u.settings === 'object' &&
        !Array.isArray(u.settings) &&
        Object.values(u.settings).every(Number.isFinite)
      );
    })
    .slice(0, 96);
}
export const usePatches = create<Record<Domain, Patch[]>>(() => ({
  audio: load('audio'),
  image: load('image'),
}));
export function writePatches(type: Domain, list: Patch[]) {
  if (list.length > 96) return say('Remove a preset first');
  usePatches.setState({ [type]: list });
  if (!storeLocal(keys[type], list)) say('Presets available for this session only');
}
