import type { StylePreset } from '@/model/types';

export type { StylePreset };

/* Swatches and style presets in three tiers:
 * - predefined: shipped palettes (read-only);
 * - user: the device library, kept in localStorage;
 * - project: palettes stored inside the project file itself.
 * All three render through the same components and apply the same way. */

export const PREDEFINED_PRESETS: StylePreset[] = [
  { id: 'pre-warm', name: 'Warm Earth', source: 'predefined', colors: ['#7a3b2e', '#c96f4a', '#e8a87c', '#f2d5a7', '#4a2c2a', '#fff3e0'] },
  { id: 'pre-ocean', name: 'Deep Ocean', source: 'predefined', colors: ['#0b3d5c', '#157a8c', '#2fb3a3', '#9fd8cb', '#e8f6f3', '#082f45'] },
  { id: 'pre-forest', name: 'Forest Floor', source: 'predefined', colors: ['#1d3325', '#3f6b3a', '#7fae5a', '#cfe3a8', '#f4f6e8', '#2c4a33'] },
  { id: 'pre-sunset', name: 'Sunset Strip', source: 'predefined', colors: ['#2d1b4e', '#7b2d8e', '#e94f64', '#ff8c42', '#ffd23f', '#fff1d6'] },
  { id: 'pre-mono', name: 'Ink & Paper', source: 'predefined', colors: ['#141414', '#3d3d3d', '#737373', '#b5b5b5', '#e2e2e2', '#faf7f0'] },
  { id: 'pre-pastel', name: 'Soft Pastel', source: 'predefined', colors: ['#a8d8ea', '#aa96da', '#fcbad3', '#ffffd2', '#b5ead7', '#f8f8f8'] },
  { id: 'pre-neon', name: 'Neon Arcade', source: 'predefined', colors: ['#0d0221', '#261447', '#451e7a', '#ff2e88', '#00f5d4', '#fee440'] },
  { id: 'pre-noir', name: 'Film Noir', source: 'predefined', colors: ['#0a0a0a', '#2b2b2b', '#595959', '#8c8c8c', '#d9d9d9', '#f5f0e6'] },
];

const USER_KEY = 'alpha0.stylePresets.v1';
const MAX_PRESETS = 64;
const MAX_COLORS = 24;

export const isHexColor = (v: string) => /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v.trim());
export const normalizeColors = (list: unknown): string[] =>
  (Array.isArray(list) ? list : [])
    .filter((c): c is string => typeof c === 'string' && isHexColor(c))
    .slice(0, MAX_COLORS);

export function validPreset(p: unknown): p is StylePreset {
  if (!p || typeof p !== 'object') return false;
  const q = p as StylePreset;
  return (
    typeof q.id === 'string' &&
    q.id.length > 0 &&
    q.id.length <= 64 &&
    typeof q.name === 'string' &&
    q.name.trim().length > 0 &&
    q.name.length <= 48 &&
    ['predefined', 'user', 'project'].includes(q.source) &&
    Array.isArray(q.colors) &&
    q.colors.length > 0 &&
    q.colors.length <= MAX_COLORS &&
    q.colors.every((c) => typeof c === 'string' && isHexColor(c))
  );
}

/** User presets on this device. Corrupt data reads as an empty library. */
export function userPresets(): StylePreset[] {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    return (Array.isArray(list) ? list : [])
      .filter(validPreset)
      .map((p) => ({ ...p, source: 'user' as const, colors: normalizeColors(p.colors) }));
  } catch {
    return [];
  }
}
export function saveUserPresets(list: StylePreset[]) {
  try {
    localStorage.setItem(
      USER_KEY,
      JSON.stringify(list.filter(validPreset).slice(0, MAX_PRESETS).map((p) => ({ ...p, source: 'user' })))
    );
  } catch {
    /* storage unavailable (private mode, quota) — presets stay ephemeral */
  }
}
/** Every preset available anywhere, predefined first, then the project’s own
 * palettes, then this device’s library. */
export function allPresets(projectPresets: StylePreset[] | undefined): StylePreset[] {
  const project = (projectPresets ?? []).filter(validPreset).map((p) => ({ ...p, source: 'project' as const }));
  return [...PREDEFINED_PRESETS, ...project, ...userPresets()];
}
export function projectPresetsOf(list: StylePreset[] | undefined): StylePreset[] {
  return (list ?? []).filter(validPreset).map((p) => ({ ...p, source: 'project' as const }));
}
export function addUserPreset(name: string, colors: string[]): StylePreset | null {
  const clean = normalizeColors(colors);
  if (!clean.length || !name.trim()) return null;
  const preset: StylePreset = {
    id: 'user-' + Math.random().toString(36).slice(2, 10),
    name: name.trim().slice(0, 48),
    colors: clean,
    source: 'user',
  };
  saveUserPresets([...userPresets(), preset].slice(-MAX_PRESETS));
  return preset;
}
export function removeUserPreset(id: string) {
  saveUserPresets(userPresets().filter((p) => p.id !== id));
}
/** Apply one color of a preset through a caller supplied setter. */
export const applySwatch = (color: string, apply: (c: string) => void) => {
  if (isHexColor(color)) apply(color.toLowerCase());
};
