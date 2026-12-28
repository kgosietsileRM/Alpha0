/**
 * Output verification (plan Phase 2): empty export results must throw a
 * user-facing error instead of being saved as zero-byte files.
 */
import { describe, expect, it } from 'vitest';
import { requireBlob } from '@/engine/blobGuard';

const bytes = (...xs: number[]) => new Blob([new Uint8Array(xs)]);

describe('requireBlob', () => {
  it('passes through a non-empty blob', () => {
    const blob = bytes(1, 2, 3);
    expect(requireBlob(blob, 'PNG')).toBe(blob);
  });

  it('rejects null, undefined and empty blobs with a saving explanation', () => {
    for (const blob of [null, undefined, new Blob([])]) {
      expect(() => requireBlob(blob, 'PNG')).toThrow(/PNG export produced no data/);
      expect(() => requireBlob(blob, 'PNG')).toThrow(/Nothing was saved/);
    }
  });
});
