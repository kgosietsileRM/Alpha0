import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  choose: vi.fn(),
  open: vi.fn(),
  write: vi.fn(),
  say: vi.fn(),
  recent: vi.fn().mockResolvedValue(undefined),
  snapshot: vi.fn(),
  loadImg: vi.fn(),
}));
vi.mock('@/engine/saveFile', () => ({
  chooseDestination: mocks.choose,
  chooseProjectToOpen: mocks.open,
  writeDestination: mocks.write,
  writeProjectDestination: mocks.write,
  destinationMessage: (target: { path?: string; name?: string }) => target.path ?? target.name,
}));
vi.mock('@/engine/projectGuard', () => ({ confirmProjectTransition: vi.fn().mockResolvedValue(true) }));
vi.mock('@/app/overlays', () => ({ say: mocks.say, modal: vi.fn(), closeDialog: vi.fn(), update: vi.fn() }));
vi.mock('@/app/workspace', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/app/workspace')>()),
  refresh: vi.fn(),
  workLayout: vi.fn(),
}));
vi.mock('@/engine/compositor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/engine/compositor')>()),
  invalidate: vi.fn(),
  paintPreview: vi.fn(),
  monitorEdit: vi.fn(),
  loadImg: mocks.loadImg,
}));
vi.mock('@/engine/cache', async (original) => ({
  ...(await original<typeof import('@/engine/cache')>()),
  invalidateChanges: vi.fn(),
}));
vi.mock('@/state/history', async (original) => ({
  ...(await original<typeof import('@/state/history')>()),
  mutate: (action: () => void) => {
    const state = useEditor.getState();
    state.beginEdit();
    action();
    state.commitEdit();
  },
}));
vi.mock('@/state/recentProjects', () => ({
  rememberRecentProject: mocks.recent,
  rememberExistingProject: vi.fn(),
  getRecentSnapshot: mocks.snapshot,
}));
import {
  saveProject,
  openProject,
  openStoredRecent,
  bundle,
  exportSelectedAsset,
  exportLibraryAsset,
  importAssetFile,
} from '@/engine/io';
import { useEditor, patchUI } from '@/state/editor';
import { newProject, makeLayer, makeScene } from '@/model/factory';
import { decodeAssetArchive } from '@/engine/assetArchive';
import { sources, fileData } from '@/engine/compositor';
import { useConfig } from '@/studio/settings';

describe('project save lifecycle', () => {
  beforeEach(() => {
    mocks.choose.mockReset();
    mocks.open.mockReset();
    mocks.write.mockReset();
    mocks.say.mockReset();
    mocks.recent.mockClear();
    mocks.snapshot.mockReset();
    mocks.loadImg.mockReset();
    useEditor.getState().replace(newProject());
    useEditor.setState({ dirty: true });
  });
  it('does not replace live media if the project changes while decoding', async () => {
    const data = structuredClone(bundle());
    data.project.media.push({ id: 'shared_image', type: 'image', name: 'image' });
    data.files = { ...data.files, shared_image: 'data:image/png;base64,AA==' };
    const original = { w: 12 };
    sources.shared_image = original;
    fileData.shared_image = 'old bytes';
    let finish!: (image: unknown) => void;
    mocks.loadImg.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    mocks.open.mockResolvedValue({
      name: 'project.a0',
      data: new TextEncoder().encode(JSON.stringify(data)),
      target: { kind: 'desktop', path: '/project.a0' },
    });
    const job = openProject();
    await vi.waitFor(() => expect(mocks.loadImg).toHaveBeenCalled());
    expect(sources.shared_image).toBe(original);
    useEditor.setState((state) => ({ revision: state.revision + 1 }));
    finish({ naturalWidth: 40, naturalHeight: 50 });
    expect(await job).toBe(false);
    expect(sources.shared_image).toBe(original);
    expect(fileData.shared_image).toBe('old bytes');
    delete sources.shared_image;
    delete fileData.shared_image;
  });
  it('saves a ZIP project that can be opened again with its file association', async () => {
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/zip.a0' });
    mocks.write.mockResolvedValue(undefined);
    expect(await saveProject()).toBe(true);
    const blob = mocks.write.mock.calls[0][1] as Blob;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([...bytes.slice(0, 4)]).toEqual([80, 75, 3, 4]);
    mocks.open.mockResolvedValue({
      name: 'zip.a0',
      data: bytes,
      target: { kind: 'desktop', path: '/zip.a0' },
    });
    expect(await openProject()).toBe(true);
    mocks.choose.mockClear();
    await saveProject();
    expect(mocks.choose).not.toHaveBeenCalled();
    expect(mocks.write).toHaveBeenLastCalledWith({ kind: 'desktop', path: '/zip.a0' }, expect.any(Blob));
  });
  it('exports and imports a self-contained selected asset into the library', async () => {
    const source = newProject();
    const shape = makeLayer('shape', 'Portable shape', '', source.scenes.main);
    source.scenes.main.layers.push(shape);
    useEditor.getState().replace(source);
    patchUI({ sel: [shape.id], autosave: false });
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/shape.aa0' });
    mocks.write.mockResolvedValue(undefined);
    await exportSelectedAsset();
    expect(mocks.choose).toHaveBeenCalledWith('Portable-shape.aa0', 'aa0', 'application/zip', 'Alpha0 asset');
    const blob = mocks.write.mock.calls[0][1] as Blob;
    useEditor.getState().replace(newProject());
    patchUI({ autosave: false });
    const file = { name: 'shape.aa0', arrayBuffer: () => blob.arrayBuffer() } as File;
    const imported = await importAssetFile(file);
    expect(imported, JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const project = useEditor.getState().project;
    const item = project.media.find((m) => m.name === 'shape');
    expect(item?.scene).toBeTruthy();
    expect(project.scenes[item!.scene!].layers[0].name).toBe('Portable shape');
    expect(project.scenes.main.layers).toHaveLength(0);
    useConfig.setState((state) => ({ values: { ...state.values, assetImport: 'Place in scene' } }));
    try {
      expect(await importAssetFile(file)).toBe(true);
      const placed = useEditor.getState().project.scenes.main.layers;
      expect(placed).toHaveLength(1);
      expect(placed[0].child).toBeTruthy();
    } finally {
      useConfig.setState((state) => ({ values: { ...state.values, assetImport: 'Library only' } }));
    }
  });
  it('exports the chosen library composition rather than the active selection', async () => {
    const project = newProject();
    const library = makeScene('Source', 640, 480, 24, 24);
    library.layers.push(makeLayer('shape', 'Library artwork', '', library));
    project.scenes[library.id] = library;
    project.media.push({ id: 'library-item', type: 'comp', name: 'My Asset', scene: library.id });
    project.scenes.main.layers.push(makeLayer('shape', 'Unrelated active layer', '', project.scenes.main));
    useEditor.getState().replace(project);
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/asset.aa0' });
    await exportLibraryAsset('library-item');
    expect(mocks.choose).toHaveBeenCalledWith('My-Asset.aa0', 'aa0', 'application/zip', 'Alpha0 asset');
    const blob = mocks.write.mock.calls[0][1] as Blob;
    const doc = decodeAssetArchive(new Uint8Array(await blob.arrayBuffer()));
    expect(doc.project.scenes.main.layers.map((layer) => layer.name)).toEqual(['Library artwork']);
  });
  it('does not export unsupported character assets or raw media', async () => {
    const project = newProject();
    const source = makeScene('Character');
    source.character = { controls: [] };
    project.scenes[source.id] = source;
    project.media.push({ id: 'character', type: 'comp', name: 'Character', scene: source.id });
    project.media.push({ id: 'image', type: 'image', name: 'Image' });
    useEditor.getState().replace(project);
    await exportLibraryAsset('character');
    expect(mocks.say).toHaveBeenLastCalledWith(expect.stringContaining('not supported'), 'Info');
    await exportLibraryAsset('image');
    expect(mocks.say).toHaveBeenLastCalledWith(expect.stringContaining('Only composition'), 'Info');
    expect(mocks.choose).not.toHaveBeenCalled();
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
  it('reuses the saved path, and Save As replaces it only after a successful write', async () => {
    mocks.choose.mockResolvedValueOnce({ kind: 'desktop', path: '/first.a0' });
    mocks.write.mockResolvedValue(undefined);
    await saveProject();
    await saveProject();
    expect(mocks.choose).toHaveBeenCalledTimes(1);
    expect(mocks.write).toHaveBeenLastCalledWith({ kind: 'desktop', path: '/first.a0' }, expect.any(Blob));
    mocks.choose.mockResolvedValueOnce(null);
    await saveProject(true);
    await saveProject();
    expect(mocks.write).toHaveBeenLastCalledWith({ kind: 'desktop', path: '/first.a0' }, expect.any(Blob));
    mocks.choose.mockResolvedValueOnce({ kind: 'desktop', path: '/second.a0' });
    await saveProject(true);
    await saveProject();
    expect(mocks.choose).toHaveBeenCalledTimes(3);
    expect(mocks.write).toHaveBeenLastCalledWith({ kind: 'desktop', path: '/second.a0' }, expect.any(Blob));
  });
  it('asks again for browser downloads, which cannot be overwritten silently', async () => {
    mocks.choose.mockResolvedValue({ kind: 'download', name: 'project.a0' });
    mocks.write.mockResolvedValue(undefined);
    await saveProject();
    await saveProject();
    expect(mocks.choose).toHaveBeenCalledTimes(2);
  });
  it('restores a browser handle and unsaved status from a recent snapshot', async () => {
    const data = structuredClone(bundle());
    const handle = {
      name: 'recent.a0',
      createWritable: vi.fn(),
      queryPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('granted'),
    };
    mocks.snapshot.mockResolvedValue({ id: data.project.uid, data, handle, dirty: true });
    mocks.write.mockResolvedValue(undefined);
    expect(await openStoredRecent(data.project.uid)).toBe(true);
    expect(useEditor.getState().dirty).toBe(true);
    await saveProject();
    expect(handle.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
    expect(mocks.choose).not.toHaveBeenCalled();
    expect(mocks.write).toHaveBeenCalledWith({ kind: 'browser', handle }, expect.any(Blob));
    expect(useEditor.getState().dirty).toBe(false);
  });
  it('does not write when restored browser permission is denied', async () => {
    const data = structuredClone(bundle());
    const handle = {
      name: 'recent.a0',
      createWritable: vi.fn(),
      queryPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('denied'),
    };
    mocks.snapshot.mockResolvedValue({ id: data.project.uid, data, handle, dirty: true });
    expect(await openStoredRecent(data.project.uid)).toBe(true);
    expect(await saveProject()).toBe(false);
    expect(mocks.write).not.toHaveBeenCalled();
    expect(useEditor.getState().dirty).toBe(true);
  });
  it('retains an opened project path and never overwrites a template', async () => {
    const document = JSON.stringify(bundle());
    mocks.open.mockResolvedValueOnce({
      name: 'original.a0',
      data: new TextEncoder().encode(document),
      target: { kind: 'desktop', path: '/original.a0' },
    });
    mocks.write.mockResolvedValue(undefined);
    expect(await openProject()).toBe(true);
    await saveProject();
    expect(mocks.choose).not.toHaveBeenCalled();
    expect(mocks.write).toHaveBeenLastCalledWith({ kind: 'desktop', path: '/original.a0' }, expect.any(Blob));
    mocks.open.mockResolvedValueOnce({
      name: 'template.a0t',
      data: new TextEncoder().encode(document),
      target: { kind: 'desktop', path: '/template.a0t' },
    });
    expect(await openProject()).toBe(true);
    mocks.choose.mockResolvedValueOnce({ kind: 'desktop', path: '/new.a0' });
    await saveProject();
    expect(mocks.choose).toHaveBeenCalledOnce();
    expect(mocks.write).toHaveBeenLastCalledWith({ kind: 'desktop', path: '/new.a0' }, expect.any(Blob));
  });
});
