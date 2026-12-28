import { describe, expect, it } from 'vitest';
import { boundsMagnet, guideMagnet } from '@/draw/magnet';
import { makeLayer, newProject } from '@/model/factory';
import { simpleAssetDocument, simpleAssetScene } from '@/engine/simpleAsset';
import { validateDoc } from '@/engine/io';

describe('canvas guides', () => {
  it('snaps each axis to its closest guide while respecting locked axes', () => {
    const guides = [
      { axis: 'x' as const, position: 100 },
      { axis: 'x' as const, position: 102 },
      { axis: 'y' as const, position: 40 },
    ];
    expect(guideMagnet([101.9, 43], guides, 5)).toEqual({
      kind: 'Guide',
      point: [102, 40],
      vertical: true,
      horizontal: true,
    });
    expect(guideMagnet([101.9, 43], guides, 5, 0)).toEqual({
      kind: 'Guide',
      point: [101.9, 40],
      vertical: false,
      horizontal: true,
    });
    expect(guideMagnet([20, 20], guides, 5)).toBeUndefined();
  });
  it('aligns moving bounds to object edges, centers and custom guides', () => {
    const points: [number, number][] = [
      [19, 43],
      [49, 43],
      [49, 73],
      [19, 73],
      [34, 58],
    ];
    const targets = [{ kind: 'Bounds' as const, point: [50, 200] as [number, number] }];
    const result = boundsMagnet(points, targets, [{ axis: 'y', position: 75 }], 3, 400, 300);
    expect(result?.offset).toEqual([1, 2]);
    expect(result?.cue).toMatchObject({ vertical: true, horizontal: true, point: [50, 75] });
    expect(boundsMagnet(points, targets, [], 0.5, 400, 300)).toBeUndefined();
    expect(boundsMagnet(points, targets, [{ axis: 'y', position: 75 }], 3, 400, 300, 0)?.offset).toEqual([
      0, 2,
    ]);
  });
  it('validates and remaps guides for whole-composition assets', () => {
    const project = newProject(),
      scene = project.scenes.main;
    scene.layers.push(makeLayer('shape', 'Art', '', scene));
    scene.guides = [{ id: 'guide', axis: 'x', position: 150 }];
    expect(() => validateDoc(project)).not.toThrow();
    const data = simpleAssetDocument(
      { project, scene: 'main', frame: 0, time: 0, files: {} },
      'main',
      [scene.layers[0].id],
      { preserveSceneMetadata: true }
    );
    let counter = 0;
    const imported = simpleAssetScene(data, () => `fresh${++counter}`);
    expect(imported.guides).toEqual([{ id: expect.not.stringMatching(/^guide$/), axis: 'x', position: 150 }]);
    scene.guides[0].position = Infinity;
    expect(() => validateDoc(project)).toThrow('Invalid project');
  });
});
