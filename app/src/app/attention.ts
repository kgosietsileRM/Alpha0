import { statusChip } from '@/licensing/status';
import { useEvaluation } from '@/licensing/store';
import type { Evaluation } from '@/licensing/types';

/** Something in the app needs the user's attention. Shown as a badge on
 * the Settings icon and on the nav path that leads to the fix. Add new
 * sources by deriving them the same way licenseAttention does. */
export interface AttentionItem {
  tone: 'warn' | 'alert';
  /** Full human-readable reason (tooltip / aria-label). */
  label: string;
  /** Compact pill text for roomier badges, e.g. trial days left. */
  pill?: string;
}

/** License states that need attention: anything not cleanly active. */
export function licenseAttention(e: Evaluation): AttentionItem | null {
  switch (e.status) {
    case 'active':
      return null;
    case 'trial':
    case 'grace':
      return {
        tone: 'warn',
        label: statusChip(e),
        pill: e.daysLeft != null ? `${e.daysLeft}d` : undefined,
      };
    default:
      return { tone: 'alert', label: statusChip(e) };
  }
}

export function useAttention(): AttentionItem | null {
  return licenseAttention(useEvaluation());
}
