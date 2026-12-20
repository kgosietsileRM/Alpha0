import { describe, expect, it } from 'vitest';
import {
  MAX_PROJECT_TEMPLATES,
  createTemplateMeta,
  hydrateProjectTemplates,
  rememberProjectTemplate,
  useProjectTemplates,
} from '@/state/projectTemplates';
import type { ProjectFile } from '@/model/types';

function fileWith(overrides: {
  name?: string;
  uid?: string;
  w?: number;
  h?: number;
  fps?: number;
  n?: number;
  media?: number;
}): ProjectFile {
  return {
    project: {
      uid: overrides.uid ?? 'source-project-uid',
      name: overrides.name ?? '  My Template  ',
      root: 'main',
      scenes: {
        main: {
          w: overrides.w ?? 1280,
          h: overrides.h ?? 720,
          fps: overrides.fps ?? 30,
          n: overrides.n ?? 96,
        },
        alt: { w: 640, h: 360, fps: 24, n: 48 },
      },
      media: Array.from({ length: overrides.media ?? 3 }, (_, i) => ({ id: `m${i}` })),
    },
    files: {},
    time: 0,
    scene: 'main',
    frame: 0,
  } as unknown as ProjectFile;
}

describe('createTemplateMeta', () => {
  it('uses the template id (not the project uid) and root-scene metadata', () => {
    const meta = createTemplateMeta(fileWith({}), 'template-1', 'data:image/jpeg;base64,x', 1234);
    expect(meta).toMatchObject({
      id: 'template-1',
      name: 'My Template',
      createdAt: 1234,
      updatedAt: 1234,
      width: 1280,
      height: 720,
      fps: 30,
      frames: 96,
      media: 3,
      scenes: 2,
      thumbnail: 'data:image/jpeg;base64,x',
    });
  });

  it('falls back to Untitled and default dimensions for malformed scenes', () => {
    const meta = createTemplateMeta(fileWith({ name: '   ', w: NaN, h: NaN }), 't2', undefined, 5);
    expect(meta.name).toBe('Untitled');
    expect(meta.width).toBe(1920);
    expect(meta.height).toBe(1080);
    expect(meta.thumbnail).toBeUndefined();
  });

  it('caps stored names at 120 characters', () => {
    const meta = createTemplateMeta(fileWith({ name: 'x'.repeat(200) }), 't3');
    expect(meta.name).toHaveLength(120);
  });
});

describe('project template store without IndexedDB', () => {
  it('caps the library size constant at a positive bound', () => {
    expect(MAX_PROJECT_TEMPLATES).toBeGreaterThan(0);
  });

  it('reports an error instead of throwing when storage is unavailable', async () => {
    await hydrateProjectTemplates();
    const state = useProjectTemplates.getState();
    expect(state.loading).toBe(false);
    expect(state.ready).toBe(true);
    expect(state.error).toContain('unavailable');
    expect(state.items).toEqual([]);
  });

  it('rememberProjectTemplate resolves false without storage', async () => {
    await expect(rememberProjectTemplate(fileWith({}))).resolves.toBe(false);
  });

  it('ignores documents without a project uid', async () => {
    const broken = fileWith({});
    (broken.project as { uid: string }).uid = '';
    await expect(rememberProjectTemplate(broken)).resolves.toBe(false);
  });
});
