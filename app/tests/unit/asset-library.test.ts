import { describe, expect, it } from 'vitest';
import type { Project } from '@/model/types';
import {
  buildAssetTree,
  classifyAsset,
  defaultAssets,
  formatBytes,
  insertableAsset,
  usedMediaIds,
  type ExternalAsset,
} from '@/studio/assetFolders';

function asset(relPath: string): ExternalAsset {
  const name = relPath.split('/').pop()!;
  const { ext, kind } = classifyAsset(name);
  return { id: `f1\n${relPath}`, folderId: 'f1', relPath, name, ext, kind, size: 10 };
}

describe('folder asset classification', () => {
  it('sorts still images into Drawing', () => {
    expect(classifyAsset('Hero.PNG')).toEqual({ ext: 'png', kind: 'drawing' });
    expect(classifyAsset('texture.webp').kind).toBe('drawing');
    expect(classifyAsset('vector.svg').kind).toBe('drawing');
  });
  it('sorts models into 3D and sounds into Audio', () => {
    expect(classifyAsset('prop.glb').kind).toBe('3d');
    expect(classifyAsset('scene.FBX').kind).toBe('3d');
    expect(classifyAsset('mesh.stl').kind).toBe('3d');
    expect(classifyAsset('theme.wav').kind).toBe('audio');
    expect(classifyAsset('voice.MP3').kind).toBe('audio');
  });
  it('leaves everything else — including video — to Leftover/Files', () => {
    expect(classifyAsset('clip.mp4')).toEqual({ ext: 'mp4', kind: 'other' });
    expect(classifyAsset('notes.txt').kind).toBe('other');
    expect(classifyAsset('pack.aa0').kind).toBe('other');
    expect(classifyAsset('no-extension').ext).toBe('');
  });
  it('only offers Insert for file types Alpha0 can import', () => {
    for (const name of [
      'a.png',
      'a.jpg',
      'a.svg',
      'm.glb',
      'm.gltf',
      'm.obj',
      's.wav',
      's.flac',
      'v.mp4',
      'v.webm',
      'pack.aa0',
    ])
      expect(insertableAsset(asset(name)), name).toBe(true);
    // Project/node files must never be opened by inserting them from a folder.
    for (const name of [
      'scene.kinetic',
      'project.a0t',
      'graph.knodes.json',
      'data.json',
      'mesh.stl',
      'song.mid',
      'notes.txt',
    ])
      expect(insertableAsset(asset(name)), name).toBe(false);
  });
  it('formats sizes compactly', () => {
    expect(formatBytes()).toBe('—');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(1_048_576)).toBe('1 MB');
  });
});

describe('built-in default assets', () => {
  it('ship a starter pack covering drawings, 3D and audio — all insertable', () => {
    const kinds = new Set(defaultAssets.map((a) => a.kind));
    expect(kinds).toEqual(new Set(['drawing', '3d', 'audio']));
    expect(defaultAssets.some((a) => a.name === 'Cube.glb')).toBe(true);
    expect(defaultAssets.some((a) => a.name.endsWith('.svg'))).toBe(true);
    for (const entry of defaultAssets) {
      expect(entry.url, entry.name).toBeTruthy();
      expect(insertableAsset(entry), entry.name).toBe(true);
    }
  });
});

describe('folder tree', () => {
  it('nests subfolders, keeps root files, sorts naturally and counts every file', () => {
    const tree = buildAssetTree([
      asset('b.png'),
      asset('refs/deep/y.glb'),
      asset('a10.png'),
      asset('refs/x.txt'),
      asset('a2.png'),
      asset('models/prop.glb'),
    ]);
    expect(tree.count).toBe(6);
    expect(tree.files.map((f) => f.name)).toEqual(['a2.png', 'a10.png', 'b.png']);
    expect(tree.folders.map((f) => f.name)).toEqual(['models', 'refs']);
    const refs = tree.folders.find((f) => f.name === 'refs')!;
    expect(refs.count).toBe(2);
    expect(refs.files.map((f) => f.name)).toEqual(['x.txt']);
    expect(refs.folders[0]).toMatchObject({ name: 'deep', path: 'refs/deep', count: 1 });
    expect(refs.folders[0].files.map((f) => f.name)).toEqual(['y.glb']);
  });
});

function media(id: string, extra: object = {}) {
  return { id, name: id, type: 'image', ...extra };
}
describe('used media', () => {
  it('follows layers, nested compositions, takes, materials, nodes and proxies', () => {
    const project = {
      kinetic: 1,
      uid: 'p',
      name: 'P',
      root: 'main',
      presets: {},
      favorites: [],
      poses: {},
      scenes: {
        main: {
          id: 'main',
          name: 'Main',
          layers: [
            { id: 'l1', src: 'img1', surface: { id: 'mat1' } },
            { id: 'l2', src: 'comp1', child: 'sub' },
            { id: 'l3', reel: { takes: ['aud1'] } },
            { id: 'l4', photo: { asset: 'imgPhoto' } },
            { id: 'l5', nodeGraph: { nodes: [{ kind: 'imageMap', values: { asset: 'imgNode' } }] } },
            { id: 'l6', src: 'imgProxyHolder' },
          ],
        },
        sub: { id: 'sub', name: 'Sub', layers: [{ id: 'l7', src: 'img2' }] },
      },
      materials: [
        {
          id: 'mat1',
          maps: {
            base: {
              src: 'Image',
              ref: 'imgMat',
              paint: [{ ref: 'imgPaint' }],
              mask: { ref: 'imgMask' },
            },
          },
        },
      ],
      media: [
        media('img1'),
        media('img2'),
        media('imgPhoto'),
        media('aud1'),
        media('imgMat'),
        media('imgPaint'),
        media('imgMask'),
        media('imgNode'),
        media('comp1', { scene: 'sub', type: 'comp' }),
        media('imgProxyHolder', { proxy: 'proxyTarget' }),
        media('proxyTarget'),
        media('unused1'),
      ],
    } as unknown as Project;
    const used = usedMediaIds(project);
    for (const id of [
      'img1',
      'img2',
      'imgPhoto',
      'aud1',
      'imgMat',
      'imgPaint',
      'imgMask',
      'imgNode',
      'comp1',
      'imgProxyHolder',
      'proxyTarget',
    ])
      expect(used.has(id), id).toBe(true);
    expect(used.has('unused1')).toBe(false);
  });
});
