import { readLocal, storeLocal } from '@/studio/settings';

/**
 * The graph-header snapping algorithm selection, persisted under its own
 * key — deliberately outside the general settings blob, whose save
 * round-trips (Preferences page, profiles) rebuild it from form fields
 * and would otherwise drop this selection back to the factory set.
 * `last` remembers the most recent non-empty selection so toggling the
 * master switch back on can restore it.
 */
export const SNAP_SELECTION_KEY = 'alpha0.nodeSnap.selection.v1';

export const SNAP_ALGO_IDS = ['grid', 'edges', 'frames', 'rows', 'spacing', 'origin'] as const;

/** Snapping algorithms offered in the header magnet menu. Each id gates
 * one candidate/line family in the node-move snapper. */
export const SNAP_ALGO_DEFS = [
  { id: 'grid', label: 'Grid', hint: 'Absolute spacing below; Ctrl forces it for one drag' },
  { id: 'edges', label: 'Node edges & centres', hint: 'Align to other cards' },
  { id: 'frames', label: 'Frames & zones', hint: 'Frame and zone borders/centres' },
  { id: 'rows', label: 'Socket rows', hint: 'Line up port rows with other cards' },
  { id: 'spacing', label: 'Equal spacing', hint: 'Centre between neighbouring cards' },
  { id: 'origin', label: 'Graph origin', hint: 'Snap to 0, 0' },
];

export interface SnapSelection {
  /** Currently chosen algorithms, in canonical menu order. */
  algos: string[];
  /** Most recent non-empty selection (canonical order). */
  last: string[];
}

const clean = (v: unknown): string[] => {
  if (!Array.isArray(v)) return [];
  const set = new Set(v.filter((x): x is string => typeof x === 'string'));
  return SNAP_ALGO_IDS.filter((id) => set.has(id));
};

/**
 * Reduce a saved selection to known ids in canonical order. When nothing
 * usable is saved, seed from `seed` (the legacy settings-blob selection)
 * so existing users keep their algorithms after the move to this store.
 */
export function parseSnapSelection(saved: unknown, seed: readonly string[] = []): SnapSelection {
  const raw =
    saved && typeof saved === 'object' ? (saved as { algos?: unknown; last?: unknown }) : undefined;
  const algos = raw ? clean(raw.algos) : clean(seed);
  const last = raw ? clean(raw.last) : [];
  return { algos, last: last.length ? last : algos };
}

export function readSnapSelection(seed: readonly string[] = []): SnapSelection {
  return parseSnapSelection(readLocal(SNAP_SELECTION_KEY), seed);
}

export function writeSnapSelection(sel: SnapSelection): void {
  storeLocal(SNAP_SELECTION_KEY, sel);
}

/** Toggle one algorithm; a non-empty result becomes the remembered selection. */
export function toggleSnapAlgo(sel: SnapSelection, id: string): SnapSelection {
  const set = new Set(sel.algos);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  const algos: string[] = SNAP_ALGO_IDS.filter((x) => set.has(x));
  return { algos, last: algos.length ? algos : sel.last };
}

/** The selection to restore when snapping is switched back on. */
export function rememberedSnapAlgos(sel: SnapSelection): string[] {
  return sel.last.length ? [...sel.last] : [...SNAP_ALGO_IDS];
}

/**
 * Selection for a master-switch turn-on: the current selection when one
 * is chosen, otherwise the remembered one — toggling snapping off and
 * back on never loses the user's algorithms.
 */
export function snapAlgosForMasterOn(sel: SnapSelection): string[] {
  return sel.algos.length ? [...sel.algos] : rememberedSnapAlgos(sel);
}
