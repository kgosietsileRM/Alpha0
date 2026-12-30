import { describe, expect, it } from 'vitest';
import { sheetCSV } from '@/engine/export';
import { safeName, validateDoc } from '@/engine/io';
import { makeScene, newProject } from '@/model/factory';
import { fixtureProject } from './fixtures';
import { copy } from '@/model/math';

describe('project interchange', () => {
  it('round-trips the version 1 fixture project without requiring browser media or a mounted editor', () => {
    const project = fixtureProject();
    const saved = JSON.parse(JSON.stringify(project));
    expect(saved.kinetic).toBe(1);
    expect(() => validateDoc(saved)).not.toThrow();
    expect(saved).toEqual(JSON.parse(JSON.stringify(project)));
    expect(safeName('Fixture Project')).toBe('Fixture-Project');
  });
  it('rejects invalid scene dimensions and non-numeric key values before replacing the scene', () => {
    const project = fixtureProject(),
      invalid = copy(project);
    invalid.scenes.main.w = 0;
    expect(() => validateDoc(invalid)).toThrow('Invalid project');
    const keyed = Object.values(project.scenes)
      .flatMap((x) => x.layers)
      .find((l) => l.props.x?.keys.length)!;
    keyed.props.x.keys[0].v = NaN;
    expect(() => validateDoc(project)).toThrow('Invalid project');
  });
  it('writes only the requested frame range, quotes free text and uses the sheet scene clock', () => {
    const scene = makeScene('Shot B', 640, 480, 30, 60);
    scene.start = 299;
    scene.notes[1] = { dialogue: 'He said, "Go"', notes: '=1+2' };
    const rows = sheetCSV(scene, 1, 2).split('\r\n');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toBe(`"300","00:00:10:00","He said, ""Go""","","","'=1+2"`);
  });
});

describe('export destination naming', () => {
  it('uses the final output extension and selected still frame', async () => {
    const { exportFileSpec } = await import('@/engine/export');
    expect(exportFileSpec({ name: 'My Scene', format: 'jpeg', frame: '7' }, 100, 0).name).toBe(
      'My-Scene-0007.jpg'
    );
    expect(exportFileSpec({ name: 'My Scene', format: 'seq' }, 100, 0).name).toBe('My-Scene.zip');
    expect(exportFileSpec({ name: 'My Scene', format: 'script' }, 100, 0).name).toBe('My-Scene-script.txt');
  });
});

describe('offline export media', () => {
  it('includes missing images and models, but excludes built-in or available media', async () => {
    const { offlineMedia } = await import('@/engine/export');
    const { useEditor } = await import('@/state/editor');
    const { sources } = await import('@/engine/compositor');
    const project = newProject();
    project.media.push(
      { id: 'missing_image', name: 'Missing image', type: 'image' },
      { id: 'missing_model', name: 'Missing model', type: 'model' },
      { id: 'ready_image', name: 'Available image', type: 'image' },
      { id: 'builtin_image', name: 'Built-in', type: 'image', builtin: true }
    );
    sources.ready_image = { w: 10, h: 10 };
    useEditor.getState().replace(project);
    expect(offlineMedia().map((item) => item.id)).toEqual(['missing_image', 'missing_model']);
    delete sources.ready_image;
  });
});
