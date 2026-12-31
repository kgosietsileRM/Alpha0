/** Wording for the header save-state indicator. Pure (clock injectable) so
 * the brackets and relative-time rules are unit-testable without the store. */
export function savedTimeText(savedAt: number | undefined, now = Date.now()): string {
  if (!savedAt) return '';
  const diff = Math.max(0, now - savedAt);
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  const at = new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const day = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const then = new Date(savedAt);
  if (day(then) === day(new Date(now))) return `at ${at}`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day(then) === day(yesterday)) return `yesterday at ${at}`;
  return `on ${then.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

export interface SaveStatusWords {
  state: 'saved' | 'dirty' | 'failed' | 'saving' | 'loading';
  /** Short visible label on the status button. */
  button: string;
  /** Tooltip explaining the state. */
  tip: string;
}

export function saveStatusWords(
  dirty: boolean,
  failed: boolean,
  savedAt?: number,
  now = Date.now(),
  busy?: 'save' | 'load'
): SaveStatusWords {
  if (busy === 'save')
    return { state: 'saving', button: 'Saving…', tip: 'Saving project file…' };
  if (busy === 'load')
    return { state: 'loading', button: 'Loading…', tip: 'Loading project…' };
  if (failed)
    return {
      state: 'failed',
      button: 'Not saved',
      tip: 'Recovery storage is unavailable — changes exist only in memory; save a project file to keep them',
    };
  if (dirty)
    return {
      state: 'dirty',
      button: 'Unsaved',
      tip: 'Unsaved changes — Ctrl+S saves a project file',
    };
  const when = savedTimeText(savedAt, now);
  return {
    state: 'saved',
    button: 'Saved',
    tip: when ? `All changes saved · ${when}` : 'All changes saved',
  };
}
