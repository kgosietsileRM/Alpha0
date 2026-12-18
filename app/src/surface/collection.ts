import { create } from 'zustand';
import { clamp } from '@/model/math';
import { readLocal, storeLocal } from '@/studio/settings';
import type { Setting } from '@/nodes/types';
import type { Grade } from './looks';

const key = 'kinetic.material-shelf.1';
const valid = (v: unknown): v is string => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
const ranges: Record<string, [number, number]> = {
  roughness: [0, 100],
  metallic: [0, 100],
  opacity: [0, 100],
  glow: [0, 2000],
  normalScale: [-1000, 1000],
  bump: [-1000, 1000],
  occlusion: [0, 100],
  coat: [0, 100],
  polish: [0, 100],
  sheen: [0, 100],
  ior: [1, 2.333],
  transmit: [0, 100],
  thickness: [0, 10000],
};
/** A portable finish stores the literal properties only. Never copy an asset,
 * expression, graph link or project ID into a user's device presets. */
export function finishGrade(name: string, values: Record<string, Setting>): Grade | undefined {
  name = name.trim().slice(0, 48);
  if (!name || !valid(values.color)) return;
  const params: Grade['params'] = {};
  if (valid(values.radiance)) params.radiance = values.radiance;
  if (values.shading === 'Unlit' || values.shading === 'Standard') params.shading = values.shading;
  for (const [k, [lo, hi]] of Object.entries(ranges)) {
    const n = values[k];
    if (typeof n === 'number' && Number.isFinite(n)) params[k] = clamp(n, lo, hi);
  }
  return { name, sample: values.color, params };
}
interface Shelf {
  stars: string[];
  custom: Grade[];
  session?: boolean;
}
function load(): Shelf {
  const data = readLocal(key);
  const stars = Array.isArray(data?.stars)
    ? data.stars.filter((v: unknown) => typeof v === 'string' && v.length < 100).slice(0, 256)
    : [];
  const custom: Grade[] = [];
  if (Array.isArray(data?.custom))
    for (const v of data.custom.slice(0, 64)) {
      if (!v || typeof v.name !== 'string' || !valid(v.sample) || typeof v.params !== 'object' || !v.params)
        continue;
      const grade = finishGrade(v.name, { ...v.params, color: v.sample });
      if (grade && !custom.some((t) => t.name === grade.name)) custom.push(grade);
    }
  return { stars, custom };
}
export const useShelf = create<Shelf>(() => load());
function save({ stars, custom }: Shelf) {
  const ok = storeLocal(key, { stars, custom });
  useShelf.setState({ stars, custom, session: !ok });
  return ok;
}
export function star(id: string) {
  const { stars, custom } = useShelf.getState();
  save({ custom, stars: stars.includes(id) ? stars.filter((k) => k !== id) : [id, ...stars].slice(0, 256) });
}
export function saveFinish(grade: Grade) {
  const { stars, custom } = useShelf.getState();
  return save({ stars, custom: [grade, ...custom.filter((t) => t.name !== grade.name)].slice(0, 64) });
}
export function removeFinish(name: string) {
  const { stars, custom } = useShelf.getState();
  save({ stars: stars.filter((k) => k !== 'custom:' + name), custom: custom.filter((t) => t.name !== name) });
}
