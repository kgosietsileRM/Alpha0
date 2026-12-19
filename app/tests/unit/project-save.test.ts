import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  choose: vi.fn(),
  open: vi.fn(),
  write: vi.fn(),
  say: vi.fn(),
  recent: vi.fn().mockResolvedValue(undefined),
  snapshot: vi.fn(),
  loadImg: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock('@/engine/saveFile', () => ({
  chooseDestination: mocks.choose,
  chooseProjectToOpen: mocks.open,
  writeDestination: mocks.write,
  writeProjectDestination: mocks.write,
  destinationMessage: (target: { path?: string; name?: string }) => target.path ?? target.name,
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
import { decodeAssetArchive, encodeAssetArchive } from '@/engine/assetArchive';
import { simpleAssetDocument } from '@/engine/simpleAsset';
import { buildAssetArchive } from '@/engine/assetBundle';
import { surface } from '@/surface/model';
import { createNode } from '@/nodes/graph';
import { createRig, appendBone } from '@/flat/rig';
import { createMagnet, installMagnet, registerPart } from '@/puppet/author';
import { makeSurface } from '@/puppet/mesh';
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
  it('does not export unsupported scene features or raw media', async () => {
    const project = newProject();
    const source = makeScene('Character');
    source.mix = [];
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
    const data = decodeAssetArchive(new Uint8Array(await blob.arrayBuffer()));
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
