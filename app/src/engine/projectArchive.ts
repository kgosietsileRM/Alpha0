import { unzipSync } from 'fflate';
import { isTauri } from '@tauri-apps/api/core';
import type { ProjectFile } from '@/model/types';
import { exportArchive } from './archive';
import { nativeDecodeZip } from './nativeContainer';
import { decodeProjectContainer } from './archiveContainer';

const MAX_ARCHIVE = 128 * 1024 * 1024;
const MAX_ENTRIES = 4097;
const NAME_RE = /^(project\.json|assets\/\d+\.txt|manifest\.json|media\/\d+)$/;
const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();

/** A manifest preserves every project document; each embedded source is a separate entry. */
export async function encodeProjectArchive(data: ProjectFile): Promise<Uint8Array<ArrayBuffer>> {
  const paths: Record<string, string> = Object.create(null);
  const entries: Record<string, Uint8Array> = Object.create(null);
  let i = 0;
  for (const [id, contents] of Object.entries(data.files)) {
    const path = `assets/${i++}.txt`;
    paths[id] = path;
    entries[path] = encoder.encode(contents);
  }
  entries['project.json'] = encoder.encode(
    JSON.stringify({ format: 'alpha0-project-zip', version: 1, document: { ...data, files: paths } })
  );
  if (
    Object.keys(entries).length > MAX_ENTRIES ||
    Object.values(entries).reduce((n, bytes) => n + bytes.length, 0) > MAX_ARCHIVE
  )
    throw Error('Project exceeds the 128 MiB archive limit');
  const zip = await exportArchive(entries);
  if (zip.length > MAX_ARCHIVE) throw Error('Project exceeds the 128 MiB archive limit');
  return zip;
}

/** Decode ZIP projects and older JSON projects without extracting paths to disk. */
export async function decodeProjectArchive(bytes: Uint8Array): Promise<ProjectFile> {
  if (bytes.length > MAX_ARCHIVE) throw Error('Project exceeds the 128 MiB archive limit');
  const parse = (text: string) =>
    JSON.parse(text, (key, value) =>
      ['__proto__', 'prototype', 'constructor'].includes(key) ? undefined : value
    );
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return parse(decoder.decode(bytes)) as ProjectFile;
  let entries: Record<string, Uint8Array>;
  let total = 0,
    count = 0;
  const seen = new Set<string>();
  const native = isTauri() ? await nativeDecodeZip(bytes) : undefined;
  if (native) {
    entries = Object.create(null) as Record<string, Uint8Array>;
    for (const [name, data] of native) {
      if (++count > MAX_ENTRIES) throw Error('Project archive has too many entries');
      if (!NAME_RE.test(name)) throw Error('Invalid project archive entries');
      total += data.length;
      if (total > MAX_ARCHIVE) throw Error('Project archive is too large');
      entries[name] = data;
    }
  } else {
    entries = unzipSync(bytes, {
      filter: (entry) => {
        if (
          ++count > MAX_ENTRIES ||
          seen.has(entry.name) ||
          !NAME_RE.test(entry.name)
        )
          throw Error('Invalid project archive entries');
        seen.add(entry.name);
        // Stored ZIP entries have no decompression expansion. This also avoids ZIP bombs.
        if (entry.compression !== 0 || entry.size !== entry.originalSize)
          throw Error('Unsupported project archive compression');
        total += entry.originalSize;
        if (total > MAX_ARCHIVE) throw Error('Project archive is too large');
        return true;
      },
    });
  }
  if (entries['manifest.json'] && !entries['project.json']) return decodeProjectContainer(bytes);
  if (!entries['project.json']) throw Error('Project archive has no manifest');
  const manifest = parse(decoder.decode(entries['project.json']));
  if (
    manifest?.format !== 'alpha0-project-zip' ||
    manifest.version !== 1 ||
    !manifest.document ||
    typeof manifest.document.files !== 'object' ||
    !manifest.document.files
  )
    throw Error('Invalid project archive manifest');
  const files: Record<string, string> = Object.create(null),
    used = new Set<string>();
  for (const [id, path] of Object.entries(manifest.document.files)) {
    if (typeof path !== 'string' || !/^assets\/\d+\.txt$/.test(path) || !entries[path] || used.has(path))
      throw Error('Missing or duplicate project asset');
    used.add(path);
    files[id] = decoder.decode(entries[path]);
  }
  if (used.size !== count - 1) throw Error('Unexpected project asset');
  return { ...manifest.document, files } as ProjectFile;
}
