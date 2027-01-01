/** Persistence keys + selection helpers for the node-graph rail tools. */
export const RAIL_TOOLS_KEY = 'alpha0.nodeRail.tools.v4';
/** Ids before which a separator is drawn on the rail. */
export const RAIL_GAPS_KEY = 'alpha0.nodeRail.gaps.v1';

const sanitizeIds = (
  saved: unknown,
  all: readonly string[],
  fallback: readonly string[]
): string[] => {
  if (!Array.isArray(saved)) return [...fallback];
  const valid = new Set(all);
  return [...new Set(saved.filter((x): x is string => typeof x === 'string' && valid.has(x)))];
};

/**
 * The saved rail selection, reduced to known tool ids (deduped, order as
 * saved). Anything unusable — missing, wrong shape, not an array — falls
 * back to the default set; an explicit empty array (everything tuned off)
 * is respected.
 */
export function sanitizeRailTools(
  saved: unknown,
  all: readonly string[],
  fallback: readonly string[]
): string[] {
  return sanitizeIds(saved, all, fallback);
}

/** Same reduction for the separator set (order is irrelevant; only membership matters). */
export function sanitizeRailGaps(
  saved: unknown,
  all: readonly string[],
  fallback: readonly string[]
): string[] {
  return sanitizeIds(saved, all, fallback);
}

const byOrder = (order: readonly string[]) => {
  const rank = new Map(order.map((id, i) => [id, i]));
  return (a: string, b: string) => (rank.get(a) ?? order.length) - (rank.get(b) ?? order.length);
};

/** Show a tool (inserted at its catalog position) or hide it if already shown. */
export function toggleRailTool(
  on: readonly string[],
  id: string,
  order: readonly string[]
): string[] {
  if (on.includes(id)) return on.filter((x) => x !== id);
  return [...on, id].sort(byOrder(order));
}

/** Swap a shown tool with its neighbour in the rail order. */
export function moveRailTool(on: readonly string[], id: string, dir: 1 | -1): string[] {
  const next = [...on];
  const i = next.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= next.length) return next;
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** Move a shown tool to an absolute rail position (clamped). */
export function moveRailToolTo(on: readonly string[], id: string, index: number): string[] {
  const next = [...on];
  const from = next.indexOf(id);
  if (from < 0) return next;
  next.splice(from, 1);
  const to = Math.max(0, Math.min(next.length, Math.trunc(index)));
  next.splice(to, 0, id);
  return next;
}

/** Show or hide a whole set of tools (one customization group) at once. */
export function setRailTools(
  on: readonly string[],
  ids: readonly string[],
  shown: boolean,
  order: readonly string[]
): string[] {
  if (!shown) {
    const drop = new Set(ids);
    return on.filter((x) => !drop.has(x));
  }
  return [...new Set([...on, ...ids])].sort(byOrder(order));
}
