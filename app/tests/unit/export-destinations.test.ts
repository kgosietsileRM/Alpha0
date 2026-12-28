import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ choose: vi.fn(), write: vi.fn(), say: vi.fn() }));
vi.mock('@/engine/saveFile', () => ({
  chooseDestination: mocks.choose,
  writeDestination: mocks.write,
  destinationMessage: () => '/chosen',
  destinationResultMessage: () => '/chosen',
}));
vi.mock('@/app/overlays', () => ({ say: mocks.say, modal: vi.fn(), closeDialog: vi.fn(), update: vi.fn() }));
import { saveNodes } from '@/nodes/files';
import { proofPNG } from '@/surface/proofPNG';
import { newProject, makeLayer } from '@/model/factory';
import { starterGraph } from '@/nodes/graph';
import { useEditor } from '@/state/editor';

describe('auxiliary export destinations', () => {
  beforeEach(() => {
    mocks.choose.mockReset();
    mocks.write.mockReset();
    mocks.say.mockReset();
    useEditor.getState().replace(newProject());
  });
  it('does not create a graph export after the picker is cancelled', async () => {
    const sc = useEditor.getState().project.scenes.main;
    const group = { ...makeLayer('group', 'Graph', '', sc), nodeGraph: starterGraph() };
    mocks.choose.mockResolvedValue(null);
    await saveNodes(group);
    expect(mocks.choose).toHaveBeenCalledWith('Graph.and', 'and', 'application/json', 'Node graph');
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it('writes a graph export to the selected destination', async () => {
    const sc = useEditor.getState().project.scenes.main;
    const group = { ...makeLayer('group', 'Graph', '', sc), nodeGraph: starterGraph() };
    const target = { kind: 'desktop', path: '/chosen' };
    mocks.choose.mockResolvedValue(target);
    mocks.write.mockResolvedValue(undefined);
    await saveNodes(group);
    const [actual, blob] = mocks.write.mock.calls[0];
    expect(actual).toEqual(target);
    expect(JSON.parse(await blob.text()).kineticNodes).toBe(1);
  });
  it('asks before creating proof image pixels and stops on cancellation', async () => {
    mocks.choose.mockResolvedValue(null);
    const src = { width: 100, height: 100 } as HTMLCanvasElement;
    await proofPNG(src, 'My proof');
    expect(mocks.choose).toHaveBeenCalledWith('My-proof-proof.png', 'png', 'image/png', 'Proof image');
    expect(mocks.write).not.toHaveBeenCalled();
  });
});

describe('small export file destination', () => {
  it('does not write or announce success when cancelled', async () => {
    const { exportFile } = await import('@/engine/exportFile');
    mocks.choose.mockReset().mockResolvedValue(null);
    mocks.write.mockReset();
    mocks.say.mockReset();
    expect(await exportFile(new Blob(['data'], { type: 'application/json' }), 'test.a0x')).toBe(false);
    expect(mocks.choose).toHaveBeenCalledWith('test.a0x', 'a0x', 'application/json', 'Export');
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.say).not.toHaveBeenCalled();
  });
  it('reports write failures rather than claiming success', async () => {
    const { exportFile } = await import('@/engine/exportFile');
    mocks.choose.mockReset().mockResolvedValue({ kind: 'desktop', path: '/chosen' });
    mocks.write.mockReset().mockRejectedValue(Error('disk full'));
    mocks.say.mockReset();
    expect(await exportFile(new Blob(['data']), 'test.zip')).toBe(false);
    expect(mocks.say).toHaveBeenCalledWith('Export failed: disk full', 'CircleAlert');
  });
});
