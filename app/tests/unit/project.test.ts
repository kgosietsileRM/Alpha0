import { describe, expect, it } from 'vitest';
import { sheetCSV } from '@/engine/export';
import { safeName, validateDoc } from '@/engine/io';
import { makeScene, newProject } from '@/model/factory';
import { copy } from '@/model/math';

describe('project interchange', () => {
  it('round-trips the version 1 demo without requiring browser media or a mounted editor', () => {
    const project = newProject(true);
    const saved = JSON.parse(JSON.stringify(project));
    expect(saved.kinetic).toBe(1);
    expect(() => validateDoc(saved)).not.toThrow();
    expect(saved).toEqual(project);
    expect(safeName('Sunset Run')).toBe('Sunset-Run');
  });
  it('rejects invalid scene dimensions and non-numeric key values before replacing the scene', () => {
    const project = newProject(true),
      invalid = copy(project);
    invalid.scenes.main.w = 0;
    expect(() => validateDoc(invalid)).toThrow('Invalid project');
    project.scenes.main.layers[1].props.x.keys[0].v = NaN;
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
