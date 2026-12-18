import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  choose: vi.fn(),
  write: vi.fn(),
  say: vi.fn(),
  recent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/engine/saveFile', () => ({
  chooseDestination: mocks.choose,
  writeDestination: mocks.write,
  destinationMessage: (target: { path?: string; name?: string }) => target.path ?? target.name,
}));
vi.mock('@/app/overlays', () => ({ say: mocks.say, modal: vi.fn(), closeDialog: vi.fn(), update: vi.fn() }));
vi.mock('@/state/recentProjects', () => ({
  rememberRecentProject: mocks.recent,
  rememberExistingProject: vi.fn(),
  getRecentProject: vi.fn(),
}));
import { saveProject } from '@/engine/io';
import { useEditor } from '@/state/editor';

describe('project save lifecycle', () => {
  beforeEach(() => {
    mocks.choose.mockReset();
    mocks.write.mockReset();
    mocks.say.mockReset();
    mocks.recent.mockClear();
    useEditor.setState({ dirty: true });
  });
  it('does not mark the project saved on cancellation or write failure', async () => {
    mocks.choose
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ kind: 'desktop', path: '/Documents/film.a0' });
    await saveProject();
    expect(mocks.write).not.toHaveBeenCalled();
    expect(useEditor.getState().dirty).toBe(true);
    mocks.write.mockRejectedValueOnce(new Error('disk full'));
    await saveProject();
    expect(useEditor.getState().dirty).toBe(true);
    expect(mocks.say).toHaveBeenLastCalledWith('Could not save project: disk full', 'CircleAlert');
  });
  it('reports a completed write and leaves a newer edit dirty', async () => {
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/Documents/film.a0' });
    let finish!: () => void;
    mocks.write.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const job = saveProject();
    await vi.waitFor(() => expect(mocks.write).toHaveBeenCalled());
    useEditor.setState((state) => ({ revision: state.revision + 1, dirty: true }));
    finish();
    await job;
    expect(useEditor.getState().dirty).toBe(true);
    expect(mocks.say).toHaveBeenLastCalledWith(expect.stringContaining('/Documents/film.a0'), 'FileDown');
  });
  it('rejects a stale destination if the project changed while the picker was open', async () => {
    let choose!: (target: unknown) => void;
    mocks.choose.mockImplementation(
      () =>
        new Promise((resolve) => {
          choose = resolve;
        })
    );
    const job = saveProject();
    useEditor.setState((state) => ({ revision: state.revision + 1 }));
    choose({ kind: 'desktop', path: '/film.a0' });
    await job;
    expect(mocks.write).not.toHaveBeenCalled();
    expect(useEditor.getState().dirty).toBe(true);
    expect(mocks.say).toHaveBeenLastCalledWith(expect.stringContaining('changed while choosing'), 'Info');
  });
});
