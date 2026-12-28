import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import {
  decodeProjectContainer,
  decodeStoredZip,
  encodeProjectContainer,
  encodeStoredZip,
} from '@/engine/archiveContainer';
import { newProject } from '@/model/factory';
import type { ProjectFile } from '@/model/types';

function sample(): ProjectFile {
  const project = newProject();
  project.name = 'Saved film';
  return {
    project,
    scene: project.root,
    frame: 12,
    time: 1234,
    files: {
      logo: 'data:image/png;base64,iVBORw0KGgo=',
      empty: 'data:application/octet-stream;base64,',
    },
  };
}

describe('stored archive container', () => {
  it('round-trips UTF-8 names through a standard ZIP reader', () => {
    const bytes = encodeStoredZip([
      { name: 'frames/� 1.txt', data: new TextEncoder().encode('hello') },
      { name: 'empty', data: new Uint8Array() },
    ]);
    const out = unzipSync(bytes);
    expect(strFromU8(out['frames/� 1.txt'])).toBe('hello');
    expect(out.empty).toEqual(new Uint8Array());
    expect(Object.keys(decodeStoredZip(bytes))).toEqual(['frames/� 1.txt', 'empty']);
  });

  it('round-trips project media and defaults to the project kind', async () => {
    const doc = sample(),
      bytes = await encodeProjectContainer(doc),
      decoded = await decodeProjectContainer(bytes);
    expect(decoded.project).toEqual(doc.project);
    expect(decoded.scene).toBe(doc.scene);
    expect(decoded.frame).toBe(doc.frame);
    expect(decoded.time).toBe(doc.time);
    expect(decoded.files.logo).toBe(doc.files.logo);
    expect(decoded.files.empty).toBe(doc.files.empty);
    const manifest = JSON.parse(strFromU8(unzipSync(bytes)['manifest.json']));
    expect(manifest).toMatchObject({ format: 'alpha0/project', version: 1, kind: 'project' });
    expect(manifest.document.project.name).toBe('Saved film');
    expect(manifest.files.map((f: { id: string }) => f.id)).toEqual(['logo', 'empty']);
  });

  it('marks template containers and never stores inline files in the manifest', async () => {
    const bytes = await encodeProjectContainer(sample(), 'template'),
      raw = strFromU8(unzipSync(bytes)['manifest.json']);
    expect(JSON.parse(raw)).toMatchObject({ format: 'alpha0/project', kind: 'template' });
    expect(raw).not.toContain('base64,');
  });

  it('rejects compression, corruption, duplicates and unsafe names', async () => {
    const deflated = zipSync({ 'manifest.json': new TextEncoder().encode('{}') }, { level: 6 });
    expect(() => decodeStoredZip(deflated)).toThrow(/encoding/);
    const bytes = await encodeProjectContainer(sample()),
      damaged = bytes.slice();
    const marker = [137, 80, 78, 71];
    let at = -1;
    for (let i = 0; i + marker.length <= damaged.length; i++)
      if (marker.every((b, j) => damaged[i + j] === b)) {
        at = i;
        break;
      }
    expect(at).toBeGreaterThan(0);
    damaged[at] ^= 1;
    await expect(decodeProjectContainer(damaged)).rejects.toThrow(/checksum/);
    expect(() =>
      encodeStoredZip([
        { name: 'x', data: new Uint8Array([1]) },
        { name: 'x', data: new Uint8Array([2]) },
      ])
    ).toThrow(/Duplicate/);
    expect(() => encodeStoredZip([{ name: '../escape', data: new Uint8Array([1]) }])).toThrow(/name/);
    expect(() =>
      decodeStoredZip(encodeStoredZip([{ name: 'a/../b', data: new Uint8Array([1]) }]))
    ).toThrow(/name/);
  });

  it('rejects undeclared entries and truncated containers', async () => {
    const doc = sample(),
      zip = encodeStoredZip([
        {
          name: 'manifest.json',
          data: new TextEncoder().encode(
            JSON.stringify(JSON.parse(strFromU8(unzipSync(await encodeProjectContainer(doc))['manifest.json'])))
          ),
        },
        { name: 'extra.bin', data: new Uint8Array([1]) },
      ]);
    await expect(decodeProjectContainer(zip)).rejects.toThrow(/undeclared|missing/);
    const bytes = await encodeProjectContainer(doc);
    await expect(decodeProjectContainer(bytes.subarray(0, bytes.length - 1))).rejects.toThrow();
  });
});
