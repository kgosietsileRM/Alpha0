import { describe, expect, it } from 'vitest';
import { flushDrafts, registerDraft } from '@/state/drafts';

describe('local draft registration', () => {
  it('flushes registered fields and stops flushing after unmount', () => {
    const calls: string[] = [];
    const first = registerDraft(() => calls.push('script'));
    const second = registerDraft(() => calls.push('notes'));
    flushDrafts();
    first();
    flushDrafts();
    second();
    expect(calls).toEqual(['script', 'notes', 'notes']);
  });
});
