/** Persistence key + sanitizer for the node-graph rail tool selection. */
export const RAIL_TOOLS_KEY = 'alpha0.nodeRail.tools.v2';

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
  if (!Array.isArray(saved)) return [...fallback];
  const valid = new Set(all);
  return [...new Set(saved.filter((x): x is string => typeof x === 'string' && valid.has(x)))];
}
