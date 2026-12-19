import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { encodeStoredZip } from '@/engine/archiveContainer';
import {
  buildAssetArchive,
  collectAssetDependencies,
  decodeAssetArchive,
  importAssetArchive,
} from '@/engine/assetBundle';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { surface } from '@/surface/model';
import { normalize, settings } from '@/studio/settings';
import type { Project } from '@/model/types';
import type { NodeType } from '@/nodes/types';

function fixture(): Project {
  const project = newProject();
  project.name = 'Hero asset';
  const child = makeScene('Hero art', 640, 360, 24, 48);
  child.id = 'child';
  project.scenes.child = child;
  project.media.push(
    { id: 'vid', type: 'video', name: 'Clip.mov', w: 640, h: 360, duration: 2 },
    { id: 'tex', type: 'image', name: 'Texture.png', w: 64, h: 64 },
    { id: 'linked', type: 'video', name: 'Linked.mov', linked: { bytes: 99, mime: 'video/mp4' } },
    { id: 'unused', type: 'image', name: 'Unused.png' }
  );
  const material = surface('Ink');
  material.id = 'mat';
  material.maps.base.src = 'Image';
  material.maps.base.ref = 'tex';
  project.materials = [material];
  const unusedType: NodeType = {
    version: 2,
    id: 'unusedType',
    name: 'Unused type',
    category: 'Custom',
    description: '',
    body: { version: 1, nodes: [], links: [] },
    inputs: [],
    outputs: [],
  };
  const leafType: NodeType = {
    version: 2,
    id: 'leafType',
    name: 'Leaf type',
    category: 'Custom',
    description: '',
    body: { version: 1, nodes: [], links: [] },
    inputs: [],
    outputs: [],
  };
  const heroType: NodeType = {
    version: 2,
    id: 'heroType',
    name: 'Hero type',
    category: 'Custom',
    description: '',
    body: {
      version: 1,
      nodes: [
        {
          id: 'inner',
          kind: 'component',
          x: 0,
          y: 0,
          values: { clip: 'art' },
          component: { id: 'leafType', title: 'Leaf', inputs: [], outputs: [] },
        },
      ],
      links: [],
    },
    inputs: [{ id: 'in', title: 'Layer', type: 'layer', initial: 'art' }],
    outputs: [],
  };
  project.nodeTypes = [unusedType, leafType, heroType];
  const art = makeLayer('image', 'Art', 'vid', child);
  art.id = 'art';
  art.nodeGraph = {
    version: 1,
    nodes: [
      {
        id: 'outer',
        kind: 'component',
        x: 0,
        y: 0,
        values: { in: 'art' },
        component: {
          id: 'heroType',
          title: 'Hero',
          inputs: [{ id: 'in', title: 'Input', type: 'layer' }],
          outputs: [],
        },
      },
    ],
    links: [],
  };
  art.surface = {
    id: 'mat',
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
  const skin = makeLayer('image', 'Linked', 'linked', child);
  skin.id = 'skin';
  child.layers.push(art, skin);
  const root = project.scenes.main;
  const comp = makeLayer('comp', 'Hero', 'comp_media', root);
  comp.id = 'comp1';
  comp.child = 'child';
  root.layers.push(comp);
  return project;
}

describe('.aa0 asset archives', () => {
  it('exports only the dependency closure and explicitly records omitted links', () => {
    const project = fixture(),
      closure = collectAssetDependencies(project, ['main']);
    expect([...closure.sceneIds].sort()).toEqual(['child', 'main']);
    expect([...closure.mediaIds].sort()).toEqual(['linked', 'tex', 'vid']);
    expect(closure.nodeTypes.map((type) => type.id).sort()).toEqual(['heroType', 'leafType']);
    const { bytes, manifest, omitted } = buildAssetArchive(
      project,
      ['main'],
      {
        vid: 'data:video/quicktime;base64,AQID',
        tex: 'data:image/png;base64,AQID',
        unused: 'data:image/png;base64,AQID',
      },
      'Hero'
    );
    expect(manifest.format).toBe('alpha0/asset');
    expect(manifest.rootSceneId).toBe('main');
    expect(manifest.document.media.map((m) => m.id).sort()).toEqual(['linked', 'tex', 'vid']);
    expect(manifest.document.nodeTypes?.map((type) => type.id).sort()).toEqual(['heroType', 'leafType']);
    expect(manifest.files.map((f) => f.id).sort()).toEqual(['tex', 'vid']);
    expect(omitted).toEqual([{ id: 'linked', name: 'Linked.mov', type: 'video', reason: 'linked' }]);
    expect(strFromU8(unzipSync(bytes)['manifest.json'])).not.toContain('unused');
    const decoded = decodeAssetArchive(bytes);
    expect(decoded.files.vid).toBe('data:video/quicktime;base64,AQID');
    expect(decoded.files.tex).toBe('data:image/png;base64,AQID');
    expect(decoded.files.linked).toBeUndefined();
    expect(decoded.omitted).toEqual(manifest.omitted);
  });

  it('imports collision-safe clones without changing the active scene', () => {
    const project = fixture(),
      archive = decodeAssetArchive(
        buildAssetArchive(
          project,
          ['main'],
          {
            vid: 'data:video/quicktime;base64,AQID',
            tex: 'data:image/png;base64,AQID',
          },
          'Hero'
        ).bytes
      ),
      target = newProject();
    const existing = makeLayer('shape', 'Existing', '', target.scenes.main);
    existing.id = 'comp1';
    target.scenes.main.layers.push(existing);
    const beforeRoot = target.root,
      beforeLayers = target.scenes.main.layers.length,
      beforeScenes = Object.keys(target.scenes).length;
    const result = importAssetArchive(target, archive, { libraryOnly: true });
    expect(target.root).toBe(beforeRoot);
    expect(target.scenes.main.layers).toHaveLength(beforeLayers);
    expect(Object.keys(target.scenes)).toHaveLength(beforeScenes + 2);
    expect(result.media).toHaveLength(1);
    expect(result.media[0].type).toBe('comp');
    const rootScene = target.scenes[result.media[0].scene!];
    expect(rootScene.libraryOnly).toBe(true);
    expect(rootScene.id).not.toBe('main');
    const importedComp = rootScene.layers.find((l) => l.type === 'comp')!;
    expect(importedComp.id).not.toBe('comp1');
    expect(target.scenes.main.layers[0].id).toBe('comp1');
    const child = target.scenes[importedComp.child!];
    expect(child).toBeTruthy();
    expect(child.id).not.toBe('child');
    expect(child.libraryOnly).toBe(true);
    const importedArt = child.layers.find((l) => l.name === 'Art')!;
    expect(importedArt.id).not.toBe('art');
    expect(target.nodeTypes?.map((type) => type.name).sort()).toEqual(['Hero type', 'Leaf type']);
    const importedHero = target.nodeTypes!.find((type) => type.name === 'Hero type')!;
    expect(importedHero.id).not.toBe('heroType');
    expect(importedHero.inputs[0].initial).toBe(importedArt.id);
    expect(importedArt.nodeGraph?.nodes[0].component?.id).toBe(importedHero.id);
    const importedOuter = importedArt.nodeGraph!.nodes[0];
    expect(importedOuter.values.in).toBe(importedArt.id);
    const importedLeaf = target.nodeTypes!.find((type) => type.name === 'Leaf type')!;
    expect(importedHero.body.nodes[0].component?.id).toBe(importedLeaf.id);
    expect(importedHero.body.nodes[0].values.clip).toBe(importedArt.id);
    expect(importedArt.src).not.toBe('vid');
    expect(target.media.find((m) => m.id === importedArt.src)?.name).toBe('Clip.mov');
    expect(importedArt.surface!.id).not.toBe('mat');
    expect(target.materials?.find((m) => m.id === importedArt.surface!.id)?.maps.base.ref).toBe(
      target.media.find((m) => m.name === 'Texture.png')?.id
    );
    expect(target.media.some((m) => m.id === 'unused')).toBe(false);
  });

  it('imports as active scenes when not library only', () => {
    const project = fixture(),
      archive = decodeAssetArchive(
        buildAssetArchive(
          project,
          ['main'],
          {
            vid: 'data:video/quicktime;base64,AQID',
            tex: 'data:image/png;base64,AQID',
          },
          'Hero'
        ).bytes
      ),
      target = newProject();
    const beforeScenes = Object.keys(target.scenes).length;
    const result = importAssetArchive(target, archive, { libraryOnly: false });
    expect(Object.keys(target.scenes)).toHaveLength(beforeScenes + 2);
    const root = target.scenes[result.media[0].scene!];
    expect(root).toBeTruthy();
    expect(root!.libraryOnly).toBeFalsy();
    const child = Object.values(target.scenes).find((s) => s.name === 'Hero art');
    expect(child).toBeTruthy();
    expect(child!.libraryOnly).toBeFalsy();
    expect(target.media.find((m) => m.id === result.media[0].id)?.type).toBe('comp');
  });

  it('allocates collision-safe IDs on repeated imports', () => {
    const project = fixture(),
      bytes = buildAssetArchive(
        project,
        ['main'],
        {
          vid: 'data:video/quicktime;base64,AQID',
          tex: 'data:image/png;base64,AQID',
        },
        'Hero'
      ).bytes,
      archive = decodeAssetArchive(bytes),
      target = newProject();
    const r1 = importAssetArchive(target, archive, { libraryOnly: true });
    const r2 = importAssetArchive(target, archive, { libraryOnly: true });
    expect(r1.media[0].id).not.toBe(r2.media[0].id);
    expect(target.media.filter((m) => m.name === 'Hero')).toHaveLength(2);
    expect(target.nodeTypes!.filter((t) => t.name === 'Hero type')).toHaveLength(2);
    expect(target.nodeTypes!.filter((t) => t.name === 'Leaf type')).toHaveLength(2);
  });

  it('defaults to library-only import', () => {
    expect(settings().assetImport).toBe('Library only');
    expect(normalize({ importAsset: 'Import and place in scene' }).assetImport).toBe('Place in scene');
    expect(
      normalize({ importAsset: 'Import and place in scene', assetImport: 'Library only' }).assetImport
    ).toBe('Library only');
  });

  it('rejects malformed or undeclared asset entries', () => {
    const manifest = {
      format: 'alpha0/asset',
      version: 1,
      name: 'Bad',
      savedAt: 1,
      rootSceneId: 's',
      document: { kinetic: 1, media: [], scenes: { s: { id: 's', layers: [] } } },
      files: [],
      omitted: [],
    };
    const raw = new TextEncoder().encode(JSON.stringify(manifest));
    expect(() => decodeAssetArchive(encodeStoredZip([{ name: 'manifest.json', data: raw }]))).not.toThrow();
    expect(() =>
      decodeAssetArchive(
        encodeStoredZip([
          { name: 'manifest.json', data: raw },
          { name: 'extra', data: new Uint8Array([1]) },
        ])
      )
    ).toThrow(/undeclared/);
    expect(() => decodeAssetArchive(encodeStoredZip([{ name: 'other', data: raw }]))).toThrow(/missing/);
  });
});
