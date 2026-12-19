import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { newProject } from '@/model/factory';
import { decodeProjectArchive, encodeProjectArchive } from '@/engine/projectArchive';
import { encodeProjectContainer } from '@/engine/archiveContainer';

describe('project archive codec', () => {
  it('round trips the editable document and embedded source entries', async () => {
    const file = {
      project: newProject(),
      scene: 'main',
      frame: 0,
      time: 123,
      files: { source: 'data:image/png;base64,AAAA', model: '{"files":[]}' },
    };
    const bytes = await encodeProjectArchive(file);
    expect(Array.from(bytes.slice(0, 4))).toEqual([80, 75, 3, 4]);
    expect(decodeProjectArchive(bytes)).toEqual(file);
  });
  it('reads GitHub project ZIPs', () => {
    const file = {
      project: newProject(),
      scene: 'main',
      frame: 0,
      time: 1,
      files: { photo: 'data:image/png;base64,AAAA' },
    };
    expect(decodeProjectArchive(encodeProjectContainer(file))).toEqual(file);
  });
  it('reads legacy JSON and rejects malformed or compressed archives', () => {
    const file = { project: newProject(), scene: 'main', frame: 0, time: 1, files: {} };
    expect(decodeProjectArchive(strToU8(JSON.stringify(file)))).toEqual(file);
    expect(() => decodeProjectArchive(zipSync({ '../bad': strToU8('bad') }, { level: 0 }))).toThrow();
    expect(() =>
      decodeProjectArchive(zipSync({ 'project.json': strToU8('hello'.repeat(100)) }, { level: 6 }))
    ).toThrow();
  });
});
