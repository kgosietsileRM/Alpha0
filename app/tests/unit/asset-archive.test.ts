import { describe, expect, it } from 'vitest';
import { assetDocument, decodeAssetArchive, encodeAssetArchive } from '@/engine/assetArchive';
import { newProject, makeLayer } from '@/model/factory';

describe('asset archive envelope', () => {
  it('retains selected layers, group descendants, project data and embedded media', async () => {
    const project = newProject();
    const sc = project.scenes.main;
    const group = makeLayer('group', 'group', '', sc);
    const child = makeLayer('image', 'art', 'image_id', sc);
    child.folder = group.id;
    sc.layers.push(group, child);
    project.media.push({ id: 'image_id', name: 'art', type: 'image' });
    project.story = { script: 'source document', notes: '', shots: [] };
    const source = {
      project,
      scene: 'main',
      frame: 0,
      time: 1,
      files: { image_id: 'data:image/png;base64,AA==' },
    };
    const asset = assetDocument(source, 'main', [group.id]);
    expect(asset.alpha0Asset.selected).toEqual([group.id]);
    expect(asset.alpha0Asset.included).toContain(child.id);
    expect(await decodeAssetArchive(await encodeAssetArchive(asset))).toEqual(asset);
    const invalid = structuredClone(asset);
    invalid.alpha0Asset.included = [group.id];
    const badBytes = await encodeAssetArchive(invalid);
    await expect(decodeAssetArchive(badBytes)).rejects.toThrow('Asset is missing child layers');
    expect(source.project.scenes.main.layers).toHaveLength(2);
  });
  it('rejects empty selections, absent IDs, and plain project archives', async () => {
    const file = { project: newProject(), scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => assetDocument(file, 'main', [])).toThrow();
    expect(() => assetDocument(file, 'main', ['missing'])).toThrow();
    const { encodeProjectArchive } = await import('@/engine/projectArchive');
    const awaited = await encodeProjectArchive(file);
    await expect(decodeAssetArchive(awaited)).rejects.toThrow('Invalid Alpha0 asset archive');
  });
});
