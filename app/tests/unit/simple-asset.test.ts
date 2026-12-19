import { describe, expect, it } from 'vitest';
import { makeLayer, newProject } from '@/model/factory';
import { simpleAssetDocument, simpleAssetScene } from '@/engine/simpleAsset';
import { decodeAssetArchive, encodeAssetArchive } from '@/engine/assetArchive';

describe('self-contained layer assets', () => {
  it('exports only the selection, then remaps its relationships on import', async () => {
    const project = newProject();
    const sc = project.scenes.main;
    const group = makeLayer('group', 'group', '', sc);
    const shape = makeLayer('shape', 'shape', '', sc);
    shape.folder = group.id;
    shape.parent = group.id;
    shape.props.x.link = { id: group.id, k: 'x', delay: 0, mul: 1, offset: 0 };
    const unrelated = makeLayer('text', 'private', '', sc);
    sc.layers.push(group, shape, unrelated);
    project.story = { script: 'private story', notes: '', shots: [] };
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    expect(doc.project.scenes.main.layers.map((l) => l.name)).toEqual(['group', 'shape']);
    expect(doc.project.story).toBeUndefined();
    const bytes = await encodeAssetArchive(doc);
    const decoded = decodeAssetArchive(bytes);
    let i = 0;
    const imported = simpleAssetScene(decoded, () => 'new' + ++i);
    expect(imported.layers[1].folder).toBe(imported.layers[0].id);
    expect(imported.layers[1].parent).toBe(imported.layers[0].id);
    expect(imported.layers[1].props.x.link?.id).toBe(imported.layers[0].id);
    expect(imported.layers[0].id).not.toBe(group.id);
  });
  it('rejects unsupported resources and links outside the selection', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const shape = makeLayer('shape', 'shape', '', sc);
    const image = makeLayer('image', 'image', 'image_id', sc);
    sc.layers.push(shape, image);
    const data = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(data, 'main', [image.id])).toThrow('Only local image');
    shape.parent = image.id;
    expect(() => simpleAssetDocument(data, 'main', [shape.id])).toThrow('not supported');
  });
  it('keeps embedded drawings and only the referenced image, remapping image IDs', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'draw group', '', sc);
    group.drawGroup = { mode: 'vector' };
    const ink = makeLayer('vector', 'ink', '', sc);
    ink.folder = group.id;
    group.drawGroup.paint = ink.id;
    const picture = makeLayer('image', 'picture', 'photo1', sc);
    picture.folder = group.id;
    sc.layers.push(group, ink, picture);
    project.media.push(
      { id: 'photo1', name: 'photo', type: 'image' },
      { id: 'other', name: 'private', type: 'image' }
    );
    const data = {
      project,
      scene: 'main',
      frame: 0,
      time: 1,
      files: { photo1: 'data:image/png;base64,AA==', other: 'data:image/png;base64,BB==' },
    };
    const doc = simpleAssetDocument(data, 'main', [group.id]);
    expect(doc.project.media.map((m) => m.id)).toEqual(['photo1']);
    expect(Object.keys(doc.files)).toEqual(['photo1']);
    let n = 0;
    const imported = simpleAssetScene(
      decodeAssetArchive(await encodeAssetArchive(doc)),
      () => 'fresh' + ++n,
      new Map([['photo1', 'newphoto']])
    );
    expect(imported.layers[0].drawGroup?.paint).toBe(imported.layers[1].id);
    expect(imported.layers[2].src).toBe('newphoto');
    expect(imported.layers[1].drawings).toEqual(ink.drawings);
  });
});
