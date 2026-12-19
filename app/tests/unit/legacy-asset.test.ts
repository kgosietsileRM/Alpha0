import { describe, expect, it } from 'vitest';
import { makeLayer, newProject } from '@/model/factory';
import { buildAssetArchive } from '@/engine/assetBundle';
import { decodeLegacyAsset } from '@/engine/legacyAsset';

describe('earlier scene-based asset compatibility', () => {
  it('migrates a supported scene and its image', () => {
    const project = newProject();
    project.media.push({ id: 'photo', name: 'Photo', type: 'image' });
    project.scenes.main.layers.push(makeLayer('image', 'Picture', 'photo', project.scenes.main));
    const source = 'data:image/png;base64,AAAA';
    const { bytes } = buildAssetArchive(project, ['main'], { photo: source });
    const migrated = decodeLegacyAsset(bytes);
    expect(migrated.project.scenes.main.layers[0].src).toBe('photo');
    expect(migrated.files.photo).toBe(source);
  });
  it('preserves supported character data', () => {
    const project = newProject();
    project.scenes.main.layers.push(makeLayer('shape', 'Art', '', project.scenes.main));
    project.scenes.main.character = { controls: [] };
    const { bytes } = buildAssetArchive(project, ['main'], {});
    expect(decodeLegacyAsset(bytes).project.scenes.main.character).toEqual({ controls: [] });
  });
});
