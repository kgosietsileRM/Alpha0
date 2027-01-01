import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  choose: vi.fn(),
  open: vi.fn(),
  write: vi.fn(),
  say: vi.fn(),
  recent: vi.fn().mockResolvedValue(undefined),
  persistRecent: vi.fn().mockResolvedValue(undefined),
  snapshot: vi.fn(),
  loadImg: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock('@/engine/saveFile', () => ({
  chooseDestination: mocks.choose,
  chooseProjectToOpen: mocks.open,
  downloadDestination: async (name: string) => ({ kind: 'download', name }),
  writeDestination: mocks.write,
  writeProjectDestination: mocks.write,
  destinationMessage: (target: { path?: string; name?: string }) => target.path ?? target.name,
  destinationResultMessage: (
    target: { path?: string; name?: string },
    result?: string,
    savedLabel = 'Export saved'
  ) =>
    result === 'kept' ? 'Saved in Alpha0 on this device.' : `${savedLabel}: ${target.path ?? target.name}`,
}));
vi.mock('@/engine/projectGuard', () => ({ confirmProjectTransition: vi.fn().mockResolvedValue(true) }));
vi.mock('@/components/Fields', async (original) => ({
  ...(await original<typeof import('@/components/Fields')>()),
  confirmAction: mocks.confirm,
}));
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
vi.mock('@/state/recentProjects', () => ({
  rememberRecentProject: mocks.recent,
  rememberExistingProject: vi.fn(),
  saveRecentProjectSnapshot: mocks.persistRecent,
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
import { decodeAssetArchive, encodeAssetArchive } from '@/engine/assetArchive';
import { simpleAssetDocument } from '@/engine/simpleAsset';
import { buildAssetArchive } from '@/engine/assetBundle';
import { surface } from '@/surface/model';
import { createNode } from '@/nodes/graph';
import { suggestType, encapsulate, syncTypes } from '@/nodes/modules';
import { exposeSlot } from '@/nodes/groupSlots';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { createRig, appendBone } from '@/flat/rig';
import { createMagnet, installMagnet, registerPart } from '@/puppet/author';
import { makeSurface } from '@/puppet/mesh';
import { localize, applyLocalMotion } from '@/puppet/instances';
import { rigError } from '@/puppet/check';
import { sources, fileData } from '@/engine/compositor';
import { useConfig } from '@/studio/settings';

describe('project save lifecycle', () => {
  beforeEach(() => {
    mocks.choose.mockReset();
    mocks.open.mockReset();
    mocks.write.mockReset();
    mocks.say.mockReset();
    mocks.recent.mockClear();
    mocks.persistRecent.mockReset().mockResolvedValue(undefined);
    mocks.snapshot.mockReset();
    mocks.loadImg.mockReset();
    mocks.confirm.mockReset();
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
    library.markers.push({ id: 'cue', name: 'Cue', f: 3, color: '#ffffff' });
    library.notes = { 3: { dialogue: 'Hello' } };
    library.desk = { marks: [{ kind: 'note', p: [1, 2], text: 'Note' }] };
    project.scenes[library.id] = library;
    project.media.push({ id: 'library-item', type: 'comp', name: 'My Asset', scene: library.id });
    project.scenes.main.layers.push(makeLayer('shape', 'Unrelated active layer', '', project.scenes.main));
    useEditor.getState().replace(project);
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/asset.aa0' });
    await exportLibraryAsset('library-item');
    expect(mocks.choose).toHaveBeenCalledWith('My-Asset.aa0', 'aa0', 'application/zip', 'Alpha0 asset');
    const blob = mocks.write.mock.calls[0][1] as Blob;
    const doc = await decodeAssetArchive(new Uint8Array(await blob.arrayBuffer()));
    expect(doc.project.scenes.main.layers.map((layer) => layer.name)).toEqual(['Library artwork']);
    expect(doc.project.scenes.main.markers[0].name).toBe('Cue');
    expect(doc.project.scenes.main.notes[3].dialogue).toBe('Hello');
    expect(doc.project.scenes.main.desk?.marks?.[0].text).toBe('Note');
  });
  it('does not export unsupported scene features or raw media', async () => {
    const project = newProject();
    const source = makeScene('Character');
    source.layers.push(makeLayer('shape', 'Art', '', source));
    source.mix = [{ id: 'lane', kind: 'audio', name: 'Lane', level: 0, pan: 0, route: 'missing' }];
    project.scenes[source.id] = source;
    project.media.push({ id: 'character', type: 'comp', name: 'Character', scene: source.id });
    project.media.push({ id: 'image', type: 'image', name: 'Image' });
    useEditor.getState().replace(project);
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/asset.aa0' });
    await exportLibraryAsset('character');
    expect(mocks.say).toHaveBeenLastCalledWith(
      expect.stringContaining('missing or incompatible'),
      'CircleAlert'
    );
    await exportLibraryAsset('image');
    expect(mocks.say).toHaveBeenLastCalledWith(expect.stringContaining('Only composition'), 'Info');
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it('exports a character asset and remaps its controls on import', async () => {
    const project = newProject(),
      source = makeScene('Character');
    const layer = makeLayer('shape', 'Art', '', source);
    source.layers.push(layer);
    source.character = {
      controls: [
        {
          key: 'a2_hat',
          name: 'Hat',
          kind: 'Switch',
          animate: false,
          initial: 1,
          min: 0,
          max: 1,
          states: [
            { label: 'Off', ids: [] },
            { label: 'On', ids: [layer.id] },
          ],
        },
      ],
    };
    project.scenes[source.id] = source;
    project.media.push({ id: 'character', type: 'comp', name: 'Character', scene: source.id });
    useEditor.getState().replace(project);
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/character.aa0' });
    await exportLibraryAsset('character');
    expect(mocks.write).toHaveBeenCalledOnce();
    const blob = mocks.write.mock.calls[0][1] as Blob;
    useEditor.getState().replace(newProject());
    const file = { name: 'character.aa0', arrayBuffer: () => blob.arrayBuffer() } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    const asset = result.media.find((m) => m.name === 'character');
    const imported = result.scenes[asset!.scene!];
    expect(imported.character?.controls[0].states[1].ids).toEqual([imported.layers[0].id]);
    expect(imported.layers[0].id).not.toBe(layer.id);
  });
  it('imports mixer assets repeatedly with distinct routing and sidechain IDs', async () => {
    const source = newProject(),
      sc = source.scenes.main;
    const clip = makeLayer('audio', 'Clip', 'audio', sc);
    const detector = makeLayer('audio', 'Detector', 'side', sc);
    clip.reel = { lane: 'a' };
    detector.reel = { lane: 'b' };
    sc.layers.push(clip, detector);
    source.media.push(
      { id: 'audio', name: 'Audio', type: 'audio' },
      { id: 'side', name: 'Side', type: 'audio' }
    );
    sc.mix = [
      { id: 'a', name: 'A', kind: 'audio', level: 0, pan: 0, route: 'bus1' },
      { id: 'b', name: 'B', kind: 'audio', level: 0, pan: 0, route: 'bus2' },
      { id: 'bus1', name: 'Bus 1', kind: 'bus', level: 0, pan: 0, duck: { source: 'bus2', depth: 6 } },
      { id: 'bus2', name: 'Bus 2', kind: 'bus', level: 0, pan: 0 },
    ];
    // Offline sources are intentional: verify dependency and ID handling independently of codecs.
    const doc = simpleAssetDocument(
      { project: source, scene: 'main', frame: 0, time: 0, files: {} },
      'main',
      [clip.id]
    );
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'mixer.aa0', arrayBuffer: async () => bytes.buffer } as File;
    useEditor.getState().replace(newProject());
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const project = useEditor.getState().project;
    const assets = project.media.filter((m) => m.type === 'comp' && m.name === 'mixer');
    expect(assets).toHaveLength(2);
    const scenes = assets.map((m) => project.scenes[m.scene!]);
    for (const scene of scenes) {
      const bus = scene.mix!.find((s) => s.name === 'Bus 1')!;
      const side = scene.mix!.find((s) => s.name === 'Bus 2')!;
      expect(bus.duck?.source).toBe(side.id);
      expect(scene.layers).toHaveLength(2);
      expect(scene.mix!.find((s) => s.name === 'A')?.route).toBe(bus.id);
    }
    expect(scenes[0].mix!.find((s) => s.name === 'Bus 1')!.id).not.toBe(
      scenes[1].mix!.find((s) => s.name === 'Bus 1')!.id
    );
    expect(scenes[0].layers[0].src).not.toBe(scenes[1].layers[0].src);
  });
  it('stages imported images under fresh IDs, even on repeated imports', async () => {
    const source = newProject();
    const layer = makeLayer('image', 'Picture', 'shared', source.scenes.main);
    source.scenes.main.layers.push(layer);
    source.media.push({ id: 'shared', type: 'image', name: 'picture' });
    const packed = 'data:image/png;base64,AAAA';
    const doc = simpleAssetDocument(
      { project: source, scene: 'main', frame: 0, time: 1, files: { shared: packed } },
      'main',
      [layer.id]
    );
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'picture.aa0', arrayBuffer: async () => bytes.buffer } as File;
    const target = newProject();
    target.media.push({ id: 'shared', type: 'image', name: 'existing' });
    useEditor.getState().replace(target);
    patchUI({ autosave: false });
    sources.shared = { w: 4 };
    fileData.shared = 'original';
    mocks.loadImg.mockResolvedValue({ naturalWidth: 10, naturalHeight: 20 });
    try {
      expect(await importAssetFile(file)).toBe(true);
      expect(await importAssetFile(file)).toBe(true);
      const imported = useEditor
        .getState()
        .project.media.filter((m) => m.name === 'picture' && m.type === 'image');
      expect(imported).toHaveLength(2);
      expect(new Set(imported.map((m) => m.id)).size).toBe(2);
      expect(
        imported.every((m) => m.id !== 'shared' && fileData[m.id] === packed && sources[m.id]?.w === 10)
      ).toBe(true);
      expect(fileData.shared).toBe('original');
      for (const item of imported) {
        delete sources[item.id];
        delete fileData[item.id];
      }
    } finally {
      delete sources.shared;
      delete fileData.shared;
    }
  });
  it.each(['Library only', 'Place in scene'] as const)(
    'undoes and redoes asset import with media in %s mode',
    async (mode) => {
      const source = newProject(),
        sc = source.scenes.main;
      sc.layers.push(makeLayer('image', 'Photo', 'photo', sc));
      source.media.push({ id: 'photo', name: 'Photo', type: 'image' });
      const packed = 'data:image/png;base64,AAAA';
      const doc = simpleAssetDocument(
        { project: source, scene: 'main', frame: 0, time: 1, files: { photo: packed } },
        'main',
        [sc.layers[0].id]
      );
      const bytes = await encodeAssetArchive(doc);
      mocks.loadImg.mockResolvedValue({ naturalWidth: 10, naturalHeight: 20 });
      useConfig.setState((state) => ({ values: { ...state.values, assetImport: mode } }));
      try {
        expect(
          await importAssetFile({ name: 'photo.aa0', arrayBuffer: async () => bytes.buffer } as File)
        ).toBe(true);
        const project = useEditor.getState().project;
        const image = project.media.find((m) => m.type === 'image')!;
        const asset = project.media.find((m) => m.type === 'comp')!;
        expect(project.scenes[asset.scene!]).toBeTruthy();
        expect(project.scenes.main.layers).toHaveLength(mode === 'Place in scene' ? 1 : 0);
        expect(useEditor.getState().travel(true)).toBe(true);
        expect(useEditor.getState().project.media).toHaveLength(0);
        expect(useEditor.getState().project.scenes[asset.scene!]).toBeUndefined();
        expect(useEditor.getState().project.scenes.main.layers).toHaveLength(0);
        expect(useEditor.getState().travel(false)).toBe(true);
        const restored = useEditor.getState().project;
        expect(restored.media.some((m) => m.id === asset.id)).toBe(true);
        expect(restored.scenes[asset.scene!].layers[0].src).toBe(image.id);
        expect(restored.scenes.main.layers).toHaveLength(mode === 'Place in scene' ? 1 : 0);
        expect(fileData[image.id]).toBe(packed);
        expect(sources[image.id]?.w).toBe(10);
        delete fileData[image.id];
        delete sources[image.id];
      } finally {
        useConfig.setState((state) => ({ values: { ...state.values, assetImport: 'Library only' } }));
      }
    }
  );
  it('imports supported earlier scene-based asset archives with embedded images', async () => {
    const project = newProject();
    project.media.push({ id: 'legacy-photo', type: 'image', name: 'legacy.png' });
    project.scenes.main.layers.push(
      makeLayer('image', 'Legacy picture', 'legacy-photo', project.scenes.main)
    );
    const { bytes } = buildAssetArchive(project, ['main'], { 'legacy-photo': 'data:image/png;base64,AAAA' });
    mocks.loadImg.mockResolvedValue({ naturalWidth: 8, naturalHeight: 9 });
    const file = { name: 'legacy.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file)).toBe(true);
    const image = useEditor.getState().project.media.find((m) => m.name === 'legacy.png');
    expect(image && sources[image.id]?.w).toBe(8);
    expect(image && fileData[image.id]).toBe('data:image/png;base64,AAAA');
    if (image) {
      delete sources[image.id];
      delete fileData[image.id];
    }
  });
  it('imports material bindings and texture data with fresh IDs', async () => {
    const project = newProject();
    const layer = makeLayer('shape', 'Painted', '', project.scenes.main);
    const material = surface('Ink');
    material.id = 'existing-material';
    material.maps.base.src = 'Image';
    material.maps.base.ref = 'existing-texture';
    layer.surface = {
      id: material.id,
      box: [0, 0, 64, 64],
      n: 2,
      anchors: [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      receiver: 'Scene',
      local: { kind: 'Point', color: '#ffffff' },
    };
    project.scenes.main.layers.push(layer);
    project.materials = [material];
    project.media.push({ id: 'existing-texture', type: 'image', name: 'texture' });
    const doc = simpleAssetDocument(
      {
        project,
        scene: 'main',
        frame: 0,
        time: 1,
        files: { 'existing-texture': 'data:image/png;base64,AAAA' },
      },
      'main',
      [layer.id]
    );
    const bytes = await encodeAssetArchive(doc);
    const target = newProject();
    const existing = surface('Denim');
    existing.id = 'existing-material';
    target.materials = [existing];
    target.media.push({ id: 'existing-texture', type: 'image', name: 'other' });
    useEditor.getState().replace(target);
    mocks.loadImg.mockResolvedValue({ naturalWidth: 8, naturalHeight: 9 });
    const file = { name: 'painted.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    const importedMaterial = result.materials?.find((m) => m.id !== 'existing-material');
    const image = result.media.find((m) => m.name === 'texture');
    const comp = result.media.find((m) => m.name === 'painted');
    expect(importedMaterial?.maps.base.ref).toBe(image?.id);
    expect(image?.id).not.toBe('existing-texture');
    expect(comp?.scene && result.scenes[comp.scene].layers[0].surface?.id).toBe(importedMaterial?.id);
    if (image) {
      delete sources[image.id];
      delete fileData[image.id];
    }
  });
  it('imports composition and original-artwork material sources with their scene and media dependencies', async () => {
    const project = newProject(),
      root = project.scenes.main,
      textureScene = makeScene('Texture');
    project.scenes[textureScene.id] = textureScene;
    textureScene.layers.push(makeLayer('image', 'Texture image', 'textureImage', textureScene));
    project.media.push({ id: 'textureImage', name: 'Texture image', type: 'image' });
    const art = makeLayer('shape', 'Art', '', root),
      material = surface('Ink');
    material.maps.base.src = 'Composition';
    material.maps.base.ref = textureScene.id;
    material.maps.alpha.src = 'Artwork';
    art.surface = {
      id: material.id,
      box: [0, 0, 64, 64],
      n: 2,
      anchors: [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      receiver: 'Scene',
      local: { kind: 'Point', color: '#ffffff' },
    };
    root.layers.push(art);
    project.materials = [material];
    const packed = 'data:image/png;base64,AAAA';
    const doc = simpleAssetDocument(
      { project, scene: 'main', frame: 0, time: 1, files: { textureImage: packed } },
      'main',
      [art.id]
    );
    const bytes = await encodeAssetArchive(doc);
    mocks.loadImg.mockResolvedValue({ naturalWidth: 8, naturalHeight: 9 });
    expect(
      await importAssetFile({ name: 'material.aa0', arrayBuffer: async () => bytes.buffer } as File),
      JSON.stringify(mocks.say.mock.calls)
    ).toBe(true);
    const result = useEditor.getState().project,
      asset = result.media.find((m) => m.name === 'material')!;
    const importedArt = result.scenes[asset.scene!].layers[0],
      importedMaterial = result.materials!.find((m) => m.id === importedArt.surface!.id)!;
    expect(importedMaterial.maps.alpha.src).toBe('Artwork');
    expect(importedMaterial.maps.base.ref).not.toBe(textureScene.id);
    const importedTexture = result.scenes[importedMaterial.maps.base.ref!];
    expect(importedTexture.name).toBe('Texture');
    const image = importedTexture.layers[0].src;
    expect(image).not.toBe('textureImage');
    expect(fileData[image]).toBe(packed);
    delete fileData[image];
    delete sources[image];
  });
  it('imports material layer dependencies using remapped layer IDs', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const art = makeLayer('shape', 'Art', '', sc);
    const texture = makeLayer('shape', 'Texture layer', '', sc);
    const material = surface('Ink');
    material.maps.base.src = 'Layer';
    material.maps.base.ref = texture.id;
    art.surface = {
      id: material.id,
      box: [0, 0, 64, 64],
      n: 2,
      anchors: [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      receiver: 'Scene',
      local: { kind: 'Point', color: '#ffffff' },
    };
    project.materials = [material];
    sc.layers.push(art, texture);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      art.id,
    ]);
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'material-layer.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    const item = result.media.find((m) => m.name === 'material-layer');
    const imported = result.scenes[item!.scene!];
    const importedMaterial = result.materials?.find((m) => m.id === imported.layers[0].surface?.id);
    expect(importedMaterial?.maps.base.ref).toBe(imported.layers[1].id);
    expect(imported.layers[1].id).not.toBe(texture.id);
  });
  it('imports supported scalar node graphs with fresh graph IDs', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc);
    const node = createNode('value', 0, 0);
    group.nodeGraph = { version: 1, nodes: [node], links: [] };
    sc.layers.push(group);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'graph.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    const item = result.media.find((m) => m.name === 'graph');
    const imported = result.scenes[item!.scene!].layers[0].nodeGraph!;
    expect(imported.nodes[0].kind).toBe('value');
    expect(imported.nodes[0].id).not.toBe(node.id);
  });
  it('imports graph references pointing to remapped layers', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc);
    const target = makeLayer('shape', 'Target', '', sc);
    target.folder = group.id;
    const ref = createNode('ref', 0, 0);
    ref.values.layer = target.id;
    group.nodeGraph = { version: 1, nodes: [ref], links: [] };
    sc.layers.push(group, target);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'graphref.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    const item = result.media.find((m) => m.name === 'graphref');
    const layers = result.scenes[item!.scene!].layers;
    expect(layers[0].nodeGraph?.nodes[0].values.layer).toBe(layers[1].id);
    expect(layers[1].folder).toBe(layers[0].id);
  });
  it('imports nested custom nodes with fresh IDs and preserves graph behavior across repeated imports', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc),
      target = makeLayer('shape', 'Target', '', sc);
    target.folder = group.id;
    const value = createNode('value'),
      math = createNode('math'),
      output = createNode('set');
    value.values.number = 3;
    math.values.op = 'Multiply';
    math.values.b = 2;
    output.values.layer = target.id;
    output.values.key = 'x';
    const graph = {
      version: 1 as const,
      nodes: [value, math, output],
      links: [
        { from: value.id, output: 'value', to: math.id, input: 'a' },
        { from: math.id, output: 'value', to: output.id, input: 'value' },
      ],
    };
    group.nodeGraph = graph;
    sc.layers.push(group, target);
    const leaf = suggestType(graph, [math.id], 'Leaf'),
      placement = encapsulate(graph, leaf);
    const outer = suggestType(graph, [placement.id], 'Outer');
    encapsulate(graph, outer);
    project.nodeTypes = [leaf, outer];
    expect(syncTypes(project)).toBeUndefined();
    const before = evaluateGraph(
      compileGraph(
        sc,
        group as typeof group & { nodeGraph: NonNullable<typeof group.nodeGraph> },
        false,
        project.nodeTypes
      ),
      0,
      { read: () => 0 }
    );
    expect(before.drivers[0].value).toBe(6);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    expect(doc.project.nodeTypes?.map((t) => t.name)).toEqual(['Leaf', 'Outer']);
    const bytes = await encodeAssetArchive(doc),
      file = { name: 'custom.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project,
      assets = result.media.filter((m) => m.name === 'custom');
    expect(assets).toHaveLength(2);
    expect(result.nodeTypes).toHaveLength(4);
    expect(new Set(result.nodeTypes!.map((t) => t.id)).size).toBe(4);
    for (const asset of assets) {
      const imported = result.scenes[asset.scene!],
        nodeGroup = imported.layers[0],
        nextTarget = imported.layers[1];
      const evaluated = evaluateGraph(
        compileGraph(
          imported,
          nodeGroup as typeof nodeGroup & { nodeGraph: NonNullable<typeof nodeGroup.nodeGraph> },
          false,
          result.nodeTypes
        ),
        0,
        { read: () => 0 }
      );
      expect(evaluated.issues.size).toBe(0);
      expect(evaluated.drivers[0]).toMatchObject({ layer: nextTarget.id, value: 6 });
    }
  });
  it('remaps custom-node layer defaults, overrides and internal literal references', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc),
      first = makeLayer('shape', 'First', '', sc),
      second = makeLayer('shape', 'Second', '', sc),
      hidden = makeLayer('shape', 'Dependency', '', sc);
    first.folder = second.folder = group.id;
    const ref = createNode('ref'),
      output = createNode('set');
    ref.values.layer = first.id;
    ref.values.key = 'x';
    output.values.layer = first.id;
    output.values.key = 'x';
    const graph = {
      version: 1 as const,
      nodes: [ref, output],
      links: [{ from: ref.id, output: 'value', to: output.id, input: 'value' }],
    };
    group.nodeGraph = graph;
    sc.layers.push(group, first, second, hidden);
    const def = suggestType(graph, [ref.id], 'Layer reader');
    const slot = exposeSlot(def, 'inputs', ref.id, 'layer');
    slot.initial = first.id;
    const literal = createNode('read');
    literal.values.layer = hidden.id;
    literal.values.key = 'x';
    const placement = encapsulate(graph, def);
    def.body.nodes.push(literal);
    placement.values[slot.id] = second.id;
    project.nodeTypes = [def];
    expect(syncTypes(project)).toBeUndefined();
    const source = { project, scene: 'main', frame: 0, time: 1, files: {} };
    const doc = simpleAssetDocument(source, 'main', [group.id]);
    expect(doc.project.scenes.main.layers.map((l) => l.name)).toEqual([
      'Graph',
      'First',
      'Second',
      'Dependency',
    ]);
    const bytes = await encodeAssetArchive(doc),
      file = { name: 'refs.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project,
      asset = result.media.find((m) => m.name === 'refs')!;
    const imported = result.scenes[asset.scene!],
      [newGroup, newFirst, newSecond, newHidden] = imported.layers;
    const type = result.nodeTypes![0],
      nextPlacement = newGroup.nodeGraph!.nodes.find((n) => n.kind === 'component')!;
    expect(type.inputs[0].initial).toBe(newFirst.id);
    expect(nextPlacement.values[slot.id]).toBe(newSecond.id);
    expect(type.body.nodes.find((n) => n.kind === 'read')!.values.layer).toBe(newHidden.id);
    const evaluated = evaluateGraph(
      compileGraph(
        imported,
        newGroup as typeof newGroup & { nodeGraph: NonNullable<typeof newGroup.nodeGraph> },
        false,
        result.nodeTypes
      ),
      0,
      { read: (layer) => (layer.id === newSecond.id ? 7 : 2) }
    );
    expect(evaluated.drivers[0]).toMatchObject({ layer: newFirst.id, value: 7 });
  });
  it('imports a basic rig with fresh bone IDs and preserved weights', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const rig = makeLayer('shape', 'Rig', '', sc);
    createRig(rig);
    const bone = appendBone(rig, [0, 0], [10, 0])!;
    rig.skeleton!.weights = [{ bone: bone.id, point: [5, 0], radius: 5, strength: 0.5 }];
    const child = appendBone(rig, [10, 0], [20, 0], bone.id)!;
    const magnet = createMagnet(rig.skeleton!, child, 'Tip', [20, 0]);
    installMagnet(rig, magnet);
    sc.layers.push(rig);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      rig.id,
    ]);
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'rig.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    const item = result.media.find((m) => m.name === 'rig');
    const imported = result.scenes[item!.scene!].layers[0];
    expect(imported.skeleton?.bones[0].id).not.toBe(bone.id);
    expect(imported.skeleton?.weights?.[0].bone).toBe(imported.skeleton?.bones[0].id);
    expect(imported.skeleton?.magnets?.[0].id).not.toBe(magnet.id);
    expect(imported.skeleton?.magnets?.[0].bone).toBe(imported.skeleton?.bones[1].id);
  });
  it('remaps effect, mask and pin IDs and dependent channels on import', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc),
      art = makeLayer('shape', 'Art', '', sc),
      linked = makeLayer('shape', 'Linked', '', sc);
    art.folder = group.id;
    linked.folder = group.id;
    art.fx.push({ id: 'effectOld', type: 'glow', light: '#ffba73' });
    art.masks.push({ id: 'maskOld', kind: 'Rectangle', mode: 'Add' });
    art.pins.push({ id: 'pinOld', x: 1, y: 2, r: 5 });
    art.props.effectOld = { v: 5, keys: [] };
    art.props.effectOld__mix = { v: 25, keys: [] };
    art.props.maskOldx = { v: 10, keys: [] };
    art.props.pinOldx = { v: 3, keys: [] };
    art.show = ['effectOld__mix', 'maskOldx', 'pinOldx'];
    linked.props.x.link = { id: art.id, k: 'effectOld__mix', delay: 0, mul: 1, offset: 0 };
    const read = createNode('read');
    read.values.layer = art.id;
    read.values.key = 'effectOld__mix';
    group.nodeGraph = { version: 1, nodes: [read], links: [] };
    sc.layers.push(group, art, linked);
    project.poses.Test = [
      { id: art.id, name: 'Art', channels: { effectOld__mix: 12, maskOldx: 4, pinOldx: 8 } },
    ];
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    const bytes = await encodeAssetArchive(doc);
    expect(
      await importAssetFile({ name: 'controls.aa0', arrayBuffer: async () => bytes.buffer } as File),
      JSON.stringify(mocks.say.mock.calls)
    ).toBe(true);
    const result = useEditor.getState().project,
      asset = result.media.find((m) => m.name === 'controls')!;
    const [nextGroup, nextArt, nextLinked] = result.scenes[asset.scene!].layers;
    const effect = nextArt.fx[0].id,
      mask = nextArt.masks[0].id,
      pin = nextArt.pins[0].id;
    expect(effect).not.toBe('effectOld');
    expect(mask).not.toBe('maskOld');
    expect(pin).not.toBe('pinOld');
    expect(nextArt.fx[0].light).toBe('#ffba73');
    expect(nextArt.props[effect].v).toBe(5);
    expect(nextArt.props[`${effect}__mix`].v).toBe(25);
    expect(nextArt.props[`${mask}x`].v).toBe(10);
    expect(nextArt.props[`${pin}x`].v).toBe(3);
    expect(nextArt.show).toEqual([`${effect}__mix`, `${mask}x`, `${pin}x`]);
    expect(nextLinked.props.x.link).toMatchObject({ id: nextArt.id, k: `${effect}__mix` });
    expect(nextGroup.nodeGraph!.nodes[0].values.key).toBe(`${effect}__mix`);
    expect(result.poses.Test[0].channels).toEqual({
      [`${effect}__mix`]: 12,
      [`${mask}x`]: 4,
      [`${pin}x`]: 8,
    });
  });
  it('preserves poses for included layers without overwriting existing pose names', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const art = makeLayer('shape', 'Art', '', sc),
      other = makeLayer('shape', 'Other', '', sc);
    sc.layers.push(art, other);
    project.poses.Wave = [
      { id: art.id, name: 'Art', channels: { x: 20 } },
      { id: other.id, name: 'Other', channels: { x: 40 } },
    ];
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      art.id,
    ]);
    expect(doc.project.poses.Wave).toHaveLength(1);
    const bytes = await encodeAssetArchive(doc);
    const target = newProject();
    target.poses.Wave = [{ id: 'existing', name: 'Existing', channels: { x: 1 } }];
    useEditor.getState().replace(target);
    const file = { name: 'pose.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    const item = result.media.find((m) => m.name === 'pose');
    expect(result.poses.Wave[0].id).toBe('existing');
    expect(result.poses['Wave (imported 2)'][0]).toMatchObject({
      id: result.scenes[item!.scene!].layers[0].id,
      channels: { x: 20 },
    });
  });
  it('exports and repeatedly imports nested compositions with embedded media and collision-safe IDs', async () => {
    const project = newProject(),
      root = project.scenes.main;
    const child = makeScene('Child', 640, 480, 24, 48),
      leaf = makeScene('Leaf', 320, 240, 24, 24);
    project.scenes[child.id] = child;
    project.scenes[leaf.id] = leaf;
    project.media.push(
      { id: 'childMedia', name: 'Child', type: 'comp', scene: child.id },
      { id: 'leafMedia', name: 'Leaf', type: 'comp', scene: leaf.id },
      { id: 'photo', name: 'Photo', type: 'image' }
    );
    const a = makeLayer('comp', 'Child instance', 'childMedia', root);
    a.child = child.id;
    const b = makeLayer('comp', 'Leaf instance', 'leafMedia', child);
    b.child = leaf.id;
    const a2 = makeLayer('comp', 'Another child instance', 'childMedia', root);
    a2.child = child.id;
    root.layers.push(a, a2);
    child.layers.push(b);
    leaf.layers.push(makeLayer('image', 'Photo', 'photo', leaf));
    leaf.markers.push({ id: 'beat', f: 4, name: 'Beat', color: '#ffffff' });
    leaf.notes = { 4: { action: 'Jump' } };
    leaf.desk = { marks: [{ kind: 'note', p: [2, 4], text: 'Reference' }] };
    leaf.space = { mode: 'Solid', shadows: false };
    leaf.views = [
      {
        id: 'viewA',
        name: 'Front',
        frame: 0,
        projection: 'Orthographic',
        v: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rot: 0, lens: 35, zoom: 100, focus: 100, dof: 0 },
      },
    ];
    const packed = 'data:image/png;base64,AAAA';
    const doc = simpleAssetDocument(
      { project, scene: 'main', frame: 0, time: 1, files: { photo: packed } },
      'main',
      [a.id, a2.id]
    );
    expect(Object.keys(doc.project.scenes)).toHaveLength(3);
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'nested.aa0', arrayBuffer: async () => bytes.buffer } as File;
    mocks.loadImg.mockResolvedValue({ naturalWidth: 10, naturalHeight: 20 });
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    const assets = result.media.filter((m) => m.name === 'nested');
    expect(assets).toHaveLength(2);
    const trees = assets.map((asset) => {
      const stage = result.scenes[asset.scene!],
        c = result.scenes[stage.layers[0].child!],
        l = result.scenes[c.layers[0].child!];
      expect(stage.layers[1].child).toBe(c.id);
      expect(stage.layers[1].src).toBe(stage.layers[0].src);
      expect(result.media.find((m) => m.id === stage.layers[0].src)?.scene).toBe(c.id);
      expect(result.media.find((m) => m.id === c.layers[0].src)?.scene).toBe(l.id);
      const image = result.media.find((m) => m.id === l.layers[0].src)!;
      expect(fileData[image.id]).toBe(packed);
      expect(l.markers[0]).toMatchObject({ f: 4, name: 'Beat' });
      expect(l.markers[0].id).not.toBe('beat');
      expect(l.notes[4].action).toBe('Jump');
      expect(l.desk?.marks?.[0].text).toBe('Reference');
      expect(l.space?.shadows).toBe(false);
      expect(l.views?.[0].name).toBe('Front');
      expect(l.views?.[0].id).not.toBe('viewA');
      return { stage, c, l, image };
    });
    expect(new Set(trees.flatMap((t) => [t.stage.id, t.c.id, t.l.id])).size).toBe(6);
    expect(trees[0].l.views?.[0].id).not.toBe(trees[1].l.views?.[0].id);
    expect(trees[0].image.id).not.toBe(trees[1].image.id);
    expect(useEditor.getState().travel(true)).toBe(true);
    expect(useEditor.getState().project.scenes[trees[1].l.id]).toBeUndefined();
    expect(useEditor.getState().travel(false)).toBe(true);
    expect(useEditor.getState().project.scenes[trees[1].c.id].layers[0].child).toBe(trees[1].l.id);
    for (const tree of trees) {
      delete fileData[tree.image.id];
      delete sources[tree.image.id];
    }
  });
  it('round-trips localized rig motion, keyed mesh weights and instance overrides', async () => {
    const project = newProject(),
      parent = project.scenes.main,
      child = makeScene('Rig child');
    project.scenes[child.id] = child;
    const rig = makeLayer('shape', 'Rig', '', child);
    createRig(rig);
    const bone = appendBone(rig, [0, 0], [50, 0])!;
    const nextBone = appendBone(rig, [50, 0], [100, 0], bone.id)!;
    const magnet = createMagnet(rig.skeleton!, nextBone, 'Tip', [80, 20]);
    installMagnet(rig, magnet);
    const mesh = makeSurface(rig.skeleton!, [0, 0, 100, 40], 'Grid', 4);
    mesh.keys = [{ f: 0, bone: nextBone.id, samples: [[0, 0.5]] }];
    rig.skeleton!.surfaces = [mesh];
    child.layers.push(rig);
    const instance = makeLayer('comp', 'Instance', 'childMedia', parent);
    instance.child = child.id;
    parent.layers.push(instance);
    project.media.push({ id: 'childMedia', type: 'comp', name: 'Child', scene: child.id });
    localize(instance, child, parent);
    const oldKey = `j2_${nextBone.id}_turn`;
    const oldMagnetKey = `j2_m_${magnet.id}_gain`;
    project.poses.RigPose = [{ id: rig.id, name: 'Rig', channels: { [oldKey]: 30, [oldMagnetKey]: 0.5 } }];
    instance.props.exposed = { v: 17, keys: [] };
    instance.overrides = [{ id: rig.id, k: oldKey, key: 'exposed' }];
    expect(rigError(project)).toBeUndefined();
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      instance.id,
    ]);
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'local-motion.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    expect(rigError(result)).toBeUndefined();
    const asset = result.media.find((m) => m.name === 'local-motion')!;
    const importedInstance = result.scenes[asset.scene!].layers[0];
    const importedChild = result.scenes[importedInstance.child!],
      importedRig = importedChild.layers[0];
    const mappedBone = importedRig.skeleton!.bones[1],
      motion = importedInstance.localMotion![0];
    const newKey = `j2_${mappedBone.id}_turn`;
    expect(motion.layer).toBe(importedRig.id);
    expect(motion.channels[newKey]).toBeTruthy();
    expect(motion.weights[0].id).toBe(importedRig.skeleton!.surfaces![0].id);
    expect(motion.weights[0].keys[0].bone).toBe(mappedBone.id);
    expect(importedInstance.overrides?.[0]).toMatchObject({ id: importedRig.id, k: newKey, key: 'exposed' });
    const newMagnetKey = `j2_m_${importedRig.skeleton!.magnets![0].id}_gain`;
    expect(result.poses.RigPose[0]).toMatchObject({
      id: importedRig.id,
      channels: { [newKey]: 30, [newMagnetKey]: 0.5 },
    });
    const applied = applyLocalMotion(importedChild, importedInstance, 0, result.scenes[asset.scene!]);
    expect(applied.layers[0].props[newKey].v).toBe(importedInstance.props[motion.channels[newKey]].v);
  });
  it('imports rigged artwork with mesh and turnaround links intact', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const owner = makeLayer('shape', 'Rig', '', sc);
    createRig(owner);
    const bone = appendBone(owner, [0, 0], [50, 0])!;
    const part = makeLayer('shape', 'Part', '', sc),
      alternate = makeLayer('shape', 'Alternate', '', sc);
    sc.layers.push(owner, part, alternate);
    registerPart(owner, part, bone.id, 'Mesh');
    const rig = owner.skeleton!;
    rig.symbols = [{ id: 'symbol', name: 'Alternate', layer: alternate.id, registration: [0, 0], frame: 0 }];
    rig.views = [{ id: 'view', name: 'Front', values: {}, hidden: [], swaps: { [part.id]: 'symbol' } }];
    const mesh = makeSurface(rig, [0, 0, 100, 40], 'Grid', 4);
    mesh.layer = part.id;
    rig.surfaces = [mesh];
    expect(rigError(project)).toBeUndefined();
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      owner.id,
    ]);
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'puppet.aa0', arrayBuffer: async () => bytes.buffer } as File;
    expect(await importAssetFile(file), JSON.stringify(mocks.say.mock.calls)).toBe(true);
    const result = useEditor.getState().project;
    expect(rigError(result)).toBeUndefined();
    const item = result.media.find((m) => m.name === 'puppet');
    const [nextOwner, nextPart, nextAlt] = result.scenes[item!.scene!].layers;
    expect(nextOwner.skeleton?.parts?.[0].layer).toBe(nextPart.id);
    expect(nextOwner.skeleton?.symbols?.[0].layer).toBe(nextAlt.id);
    expect(nextOwner.skeleton?.surfaces?.[0].layer).toBe(nextPart.id);
    expect(nextOwner.skeleton?.views?.[0].swaps[nextPart.id]).toBe(nextOwner.skeleton?.symbols?.[0].id);
  });
  it('discards staged asset media when the project changes during image decoding', async () => {
    const source = newProject();
    const layer = makeLayer('image', 'Picture', 'source-photo', source.scenes.main);
    source.scenes.main.layers.push(layer);
    source.media.push({ id: 'source-photo', type: 'image', name: 'picture' });
    const doc = simpleAssetDocument(
      {
        project: source,
        scene: 'main',
        frame: 0,
        time: 1,
        files: { 'source-photo': 'data:image/png;base64,AAAA' },
      },
      'main',
      [layer.id]
    );
    const bytes = await encodeAssetArchive(doc);
    const file = { name: 'picture.aa0', arrayBuffer: async () => bytes.buffer } as File;
    let finish!: (image: unknown) => void;
    mocks.loadImg.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const job = importAssetFile(file);
    await vi.waitFor(() => expect(mocks.loadImg).toHaveBeenCalled());
    useEditor.setState((state) => ({ revision: state.revision + 1 }));
    finish({ naturalWidth: 10, naturalHeight: 20 });
    expect(await job).toBe(false);
    expect(useEditor.getState().project.media.some((m) => m.name === 'picture')).toBe(false);
    expect(mocks.say).toHaveBeenLastCalledWith(expect.stringContaining('project changed'), 'CircleAlert');
  });
  it('asks before exporting missing asset media and respects cancellation', async () => {
    const project = newProject();
    const layer = makeLayer('image', 'Picture', 'offline', project.scenes.main);
    project.scenes.main.layers.push(layer);
    project.media.push({ id: 'offline', type: 'image', name: 'missing.png' });
    useEditor.getState().replace(project);
    patchUI({ sel: [layer.id], autosave: false });
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/picture.aa0' });
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await exportSelectedAsset();
    expect(mocks.confirm).toHaveBeenCalledWith(
      'Missing asset media',
      expect.stringContaining('missing.png'),
      'Export incomplete'
    );
    expect(mocks.write).not.toHaveBeenCalled();
    await exportSelectedAsset();
    expect(mocks.write).toHaveBeenCalledOnce();
    const blob = mocks.write.mock.calls[0][1] as Blob;
    const data = await decodeAssetArchive(new Uint8Array(await blob.arrayBuffer()));
    expect(data.project.media.find((item) => item.id === 'offline')).toBeTruthy();
    expect(data.files.offline).toBeUndefined();
  });
  it('asks before saving a project with missing media', async () => {
    const project = newProject();
    project.media.push({ id: 'offline', type: 'image', name: 'missing.png' });
    useEditor.getState().replace(project);
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/project.a0' });
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await saveProject()).toBe(false);
    expect(mocks.write).not.toHaveBeenCalled();
    expect(await saveProject()).toBe(true);
    expect(mocks.write).toHaveBeenCalledOnce();
    expect(mocks.confirm).toHaveBeenCalledWith(
      'Missing project media',
      expect.stringContaining('missing.png'),
      'Save incomplete'
    );
  });
  it('warns about unreadable embedded bytes rather than treating them as available', async () => {
    const project = newProject();
    project.media.push({ id: 'undecodable', type: 'image', name: 'bad.png' });
    useEditor.getState().replace(project);
    fileData.undecodable = 'data:image/png;base64,AAAA';
    delete sources.undecodable;
    mocks.choose.mockResolvedValue({ kind: 'desktop', path: '/project.a0' });
    mocks.confirm.mockResolvedValue(false);
    try {
      expect(await saveProject()).toBe(false);
      expect(mocks.confirm).toHaveBeenCalledWith(
        'Missing project media',
        expect.stringContaining('bad.png'),
        'Save incomplete'
      );
      expect(mocks.write).not.toHaveBeenCalled();
    } finally {
      delete fileData.undecodable;
    }
  });
  it('rejects oversized asset files before reading them', async () => {
    const arrayBuffer = vi.fn();
    const file = { name: 'large.aa0', size: 128 * 1024 * 1024 + 1, arrayBuffer } as unknown as File;
    expect(await importAssetFile(file)).toBe(false);
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(mocks.say).toHaveBeenLastCalledWith(expect.stringContaining('128 MiB'), 'CircleAlert');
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
  it('offers an explicit in-app save for mobile projects and makes the local copy reopenable', async () => {
    mocks.choose.mockResolvedValue({ kind: 'download', name: 'project.a0' });
    mocks.write.mockImplementation(async (_target, _blob, options) => {
      await options.keepInApp();
      return 'kept';
    });
    expect(await saveProject()).toBe(true);
    expect(mocks.persistRecent).toHaveBeenCalledWith(
      expect.objectContaining({
        project: expect.objectContaining({ uid: useEditor.getState().project.uid }),
      }),
      expect.objectContaining({ dirty: false })
    );
    expect(useEditor.getState().dirty).toBe(false);
    expect(mocks.recent).not.toHaveBeenCalled();
    expect(mocks.say).toHaveBeenLastCalledWith(
      expect.stringContaining('Saved in Alpha0 on this device'),
      'FileDown'
    );
  });
  it('asks again for each browser download and records the project as saved', async () => {
    mocks.choose.mockResolvedValue({ kind: 'download', name: 'project.a0' });
    mocks.write.mockResolvedValue('downloaded');
    await saveProject();
    expect(useEditor.getState().dirty).toBe(false);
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
