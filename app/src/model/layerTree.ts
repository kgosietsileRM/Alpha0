import type { Layer } from './types';
import { types } from './constants';

export interface LayerTreeRow {
  layer: Layer;
  depth: number;
  /** Direct children in the layer's folder. */
  children: number;
  /** All descendants (direct and nested). */
  descendants: number;
  /** Group layers can collapse/expand their subtree. */
  folder: boolean;
}

/** Every whitespace-separated token must appear in the layer name or type label. */
export function layerMatches(l: Layer, tokens: string[]): boolean {
  if (!tokens.length) return true;
  const hay = `${l.name} ${types[l.type]?.[0] ?? l.type}`.toLowerCase();
  return tokens.every((t) => hay.includes(t));
}

/**
 * Flatten scene layers into display rows for tree-style panels: siblings
 * keep stack order, a folder's subtree follows the folder row, and a
 * closed folder hides its descendants (mirroring the timeline, where a
 * group shows its children only while `open`). With a query, folders are
 * forced open and only matches plus their ancestors appear. Broken
 * references (missing/non-group folder, cycles) degrade to roots so
 * every layer still shows exactly once.
 */
export function visibleLayerRows(layers: Layer[], query = ''): LayerTreeRow[] {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const kids = new Map<string, Layer[]>();
  const roots: Layer[] = [];
  const parentOf = (l: Layer): Layer | undefined => {
    const f = l.folder ? byId.get(l.folder) : undefined;
    return f && f.type === 'group' && f.id !== l.id ? f : undefined;
  };
  for (const l of layers) {
    const p = parentOf(l);
    if (!p) roots.push(l);
    else {
      const list = kids.get(p.id) ?? [];
      list.push(l);
      kids.set(p.id, list);
    }
  }
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const subtreeMatches = (l: Layer, seen = new Set<string>()): boolean => {
    if (seen.has(l.id)) return false;
    seen.add(l.id);
    return (
      layerMatches(l, tokens) || (kids.get(l.id) ?? []).some((c) => subtreeMatches(c, seen))
    );
  };
  const countDescendants = (l: Layer, seen = new Set<string>()): number => {
    if (seen.has(l.id)) return 0;
    seen.add(l.id);
    return (kids.get(l.id) ?? []).reduce((n, c) => n + 1 + countDescendants(c, seen), 0);
  };
  const rows: LayerTreeRow[] = [];
  const emitted = new Set<string>();
  const visit = (l: Layer, depth: number, path: Set<string>) => {
    if (path.has(l.id) || emitted.has(l.id)) return;
    emitted.add(l.id);
    const childList = kids.get(l.id) ?? [];
    rows.push({
      layer: l,
      depth,
      children: childList.length,
      descendants: countDescendants(l),
      folder: l.type === 'group',
    });
    const expanded = tokens.length > 0 || l.type !== 'group' || !!l.open;
    if (!expanded) return;
    const next = new Set(path).add(l.id);
    for (const c of childList) {
      if (tokens.length && !subtreeMatches(c)) continue;
      visit(c, depth + 1, next);
    }
  };
  for (const r of roots) {
    if (tokens.length && !subtreeMatches(r)) continue;
    visit(r, 0, new Set());
  }
  // Cycle fallback: layers whose folder chain loops (and so never
  // reaches a root) still get a row. Layers merely hidden by a closed
  // folder or the query are not rescued.
  const inCycle = (l: Layer) => {
    const seen = new Set<string>();
    let cur: Layer | undefined = l;
    while (cur) {
      if (seen.has(cur.id)) return true;
      seen.add(cur.id);
      cur = parentOf(cur);
    }
    return false;
  };
  for (const l of layers) {
    if (emitted.has(l.id) || !inCycle(l)) continue;
    if (tokens.length && !subtreeMatches(l)) continue;
    visit(l, 0, new Set());
  }
  return rows;
}
