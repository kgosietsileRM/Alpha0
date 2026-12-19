import { describe, expect, it, vi } from 'vitest';
vi.mock('@/state/history', () => ({ mutate: (action: () => void) => action() }));
import { newReturn } from '@/reel/ops';
import { consoleRows } from '@/reel/mix';
import { editor } from '@/state/editor';
import { newProject } from '@/model/factory';

describe('custom mixer returns', () => {
  it('adds distinct visible return channels', () => {
    editor().replace(newProject());
    const first = newReturn(),
      second = newReturn();
    const rows = consoleRows(editor().workingProject().scenes.main);
    expect(first).not.toBe(second);
    expect(rows.find((row) => row.id === first)).toMatchObject({ kind: 'return', name: 'Return 1' });
    expect(rows.find((row) => row.id === second)).toMatchObject({ kind: 'return', name: 'Return 2' });
  });
});
