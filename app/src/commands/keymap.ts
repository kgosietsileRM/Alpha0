/** A custom binding may predate a tool that now claims the same default. */
export function resolvedKey(keys: Record<string, string>, name: string, fallback: string) {
  if (Object.hasOwn(keys, name)) return keys[name];
  return fallback && Object.values(keys).includes(fallback) ? '' : fallback;
}
