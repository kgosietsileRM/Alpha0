import type { ProjectFile } from '@/model/types';
import { nativeDecodeZip, nativeEncodeZip } from './nativeContainer';

export const CONTAINER_LIMIT = 128 * 1024 * 1024;
export const MAX_CONTAINER_ENTRIES = 4096;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const textEncoder = new TextEncoder();
let crcTable: Uint32Array | undefined;

function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let n = i;
      for (let j = 0; j < 8; j++) n = (n >>> 1) ^ (0xedb88320 & -(n & 1));
      crcTable[i] = n >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

function validName(name: string): boolean {
  if (!name || name.length > 255 || name.endsWith('/')) return false;
  if (name.startsWith('/') || name.includes('\\') || /[\u0000-\u001f\u007f]/.test(name)) return false;
  return name.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..');
}

export interface StoredEntry {
  name: string;
  data: Uint8Array;
}

/** Strict stored-only ZIP writer used by project, template and asset containers. */
export function encodeStoredZip(entries: StoredEntry[]): Uint8Array<ArrayBuffer> {
  if (entries.length > MAX_CONTAINER_ENTRIES) throw Error('Too many archive entries');
  const names = new Set<string>();
  let dataBytes = 0;
  const prepared = entries.map(({ name, data }) => {
    if (!validName(name)) throw Error('Invalid archive entry name');
    if (names.has(name)) throw Error('Duplicate archive entry name');
    names.add(name);
    const encoded = encoder.encode(name);
    if (encoded.length > 255) throw Error('Invalid archive entry name');
    if (!(data instanceof Uint8Array) || data.length > CONTAINER_LIMIT) throw Error('Archive entry is too large');
    dataBytes += data.length;
    if (dataBytes > CONTAINER_LIMIT) throw Error('Archive exceeds the 128 MiB limit');
    return { name: encoded, data, crc: crc32(data) };
  });
  const overhead = prepared.reduce((n, e) => n + 30 + 46 + e.name.length * 2, 22);
  if (overhead + dataBytes > CONTAINER_LIMIT) throw Error('Archive exceeds the 128 MiB limit');
  const output = new Uint8Array(overhead + dataBytes);
  const view = new DataView(output.buffer);
  let at = 0;
  const central: { name: Uint8Array; data: Uint8Array; crc: number; offset: number }[] = [];
  for (const entry of prepared) {
    const offset = at;
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 0x0800, true);
    view.setUint16(at + 8, 0, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, 33, true);
    view.setUint32(at + 14, entry.crc, true);
    view.setUint32(at + 18, entry.data.length, true);
    view.setUint32(at + 22, entry.data.length, true);
    view.setUint16(at + 26, entry.name.length, true);
    view.setUint16(at + 28, 0, true);
    at += 30;
    output.set(entry.name, at);
    at += entry.name.length;
    output.set(entry.data, at);
    at += entry.data.length;
    central.push({ ...entry, offset });
  }
  const directoryOffset = at;
  for (const entry of central) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 20, true);
    view.setUint16(at + 8, 0x0800, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, 0, true);
    view.setUint16(at + 14, 0, true);
    view.setUint32(at + 16, entry.crc, true);
    view.setUint32(at + 20, entry.data.length, true);
    view.setUint32(at + 24, entry.data.length, true);
    view.setUint16(at + 28, entry.name.length, true);
    view.setUint16(at + 30, 0, true);
    view.setUint16(at + 32, 0, true);
    view.setUint16(at + 34, 0, true);
    view.setUint16(at + 36, 0, true);
    view.setUint32(at + 38, 0, true);
    view.setUint32(at + 42, entry.offset, true);
    at += 46;
    output.set(entry.name, at);
    at += entry.name.length;
  }
  const directorySize = at - directoryOffset;
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 4, 0, true);
  view.setUint16(at + 6, 0, true);
  view.setUint16(at + 8, central.length, true);
  view.setUint16(at + 10, central.length, true);
  view.setUint32(at + 12, directorySize, true);
  view.setUint32(at + 16, directoryOffset, true);
  view.setUint16(at + 20, 0, true);
  return output;
}

/** Strictly validate and read a stored-only ZIP. Unsupported encodings are errors. */
export function decodeStoredZip(input: Uint8Array): Record<string, Uint8Array> {
  if (input.length < 22 || input.length > CONTAINER_LIMIT) throw Error('Invalid archive size or limit');
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const eocd = input.length - 22;
  if (view.getUint32(eocd, true) !== 0x06054b50) throw Error('Archive has an invalid end record');
  const disk = view.getUint16(eocd + 4, true),
    cdDisk = view.getUint16(eocd + 6, true),
    count = view.getUint16(eocd + 8, true),
    total = view.getUint16(eocd + 10, true),
    cdSize = view.getUint32(eocd + 12, true),
    cdOffset = view.getUint32(eocd + 16, true),
    comment = view.getUint16(eocd + 20, true);
  if (disk || cdDisk || count !== total || count > MAX_CONTAINER_ENTRIES || comment)
    throw Error('Unsupported archive directory');
  if (cdOffset + cdSize !== eocd) throw Error('Archive directory has an invalid size');
  const entries: { name: string; data: Uint8Array; offset: number; end: number }[] = [];
  const names = new Set<string>();
  let at = cdOffset,
    declared = 0;
  for (let index = 0; index < count; index++) {
    if (at + 46 > cdOffset + cdSize || view.getUint32(at, true) !== 0x02014b50)
      throw Error('Archive has an invalid central directory');
    const made = view.getUint16(at + 4, true),
      needed = view.getUint16(at + 6, true),
      flags = view.getUint16(at + 8, true),
      method = view.getUint16(at + 10, true),
      crc = view.getUint32(at + 16, true),
      packed = view.getUint32(at + 20, true),
      size = view.getUint32(at + 24, true),
      nameLen = view.getUint16(at + 28, true),
      extraLen = view.getUint16(at + 30, true),
      commentLen = view.getUint16(at + 32, true),
      startDisk = view.getUint16(at + 34, true),
      localOffset = view.getUint32(at + 42, true);
    at += 46;
    if (made > 20 || needed > 20 || (flags & ~0x0800) || method !== 0 || packed !== size || startDisk)
      throw Error('Unsupported archive entry encoding');
    const end = at + nameLen;
    if (!nameLen || end + extraLen + commentLen > cdOffset + cdSize) throw Error('Truncated archive name');
    let name: string;
    try {
      name = decoder.decode(input.subarray(at, end));
    } catch {
      throw Error('Invalid archive entry name encoding');
    }
    if (!validName(name) || names.has(name)) throw Error('Invalid or duplicate archive entry name');
    names.add(name);
    at = end + extraLen + commentLen;
    if (localOffset + 30 > cdOffset) throw Error('Invalid archive entry offset');
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw Error('Invalid local archive header');
    const lFlags = view.getUint16(localOffset + 6, true),
      lMethod = view.getUint16(localOffset + 8, true),
      lCrc = view.getUint32(localOffset + 14, true),
      lPacked = view.getUint32(localOffset + 18, true),
      lSize = view.getUint32(localOffset + 22, true),
      lNameLen = view.getUint16(localOffset + 26, true),
      lExtraLen = view.getUint16(localOffset + 28, true);
    if (lFlags !== flags || lMethod !== 0 || lCrc !== crc || lPacked !== size || lSize !== size || lNameLen !== nameLen)
      throw Error('Archive local header does not match its directory');
    const localName = input.subarray(localOffset + 30, localOffset + 30 + lNameLen);
    if (!localName.every((b, i) => b === input[end - nameLen + i]))
      throw Error('Archive entry name does not match its directory');
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + size;
    if (dataEnd > cdOffset) throw Error('Truncated archive entry');
    declared += size;
    if (declared > CONTAINER_LIMIT) throw Error('Archive expands beyond the 128 MiB limit');
    const data = input.subarray(dataStart, dataEnd);
    if (crc32(data) !== crc) throw Error('Archive entry checksum mismatch');
    entries.push({ name, data, offset: localOffset, end: dataEnd });
  }
  if (at !== cdOffset + cdSize) throw Error('Unexpected archive directory data');
  entries.sort((a, b) => a.offset - b.offset);
  let cursor = 0;
  for (const entry of entries) {
    if (entry.offset < cursor || entry.end > cdOffset) throw Error('Overlapping archive entries');
    cursor = entry.end;
  }
  const out: Record<string, Uint8Array> = Object.create(null);
  for (const entry of entries) out[entry.name] = entry.data;
  return out;
}

function parseText(bytes: Uint8Array): string {
  try {
    return decoder.decode(bytes);
  } catch {
    throw Error('Invalid UTF-8 text');
  }
}

export function toBase64(data: Uint8Array): string {
  let text = '';
  const chunk = 0x8000;
  for (let i = 0; i < data.length; i += chunk)
    text += String.fromCharCode(...data.subarray(i, Math.min(i + chunk, data.length)));
  return btoa(text);
}

export function dataUrlParts(url: string, what: string): { mime: string; data: Uint8Array } {
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(url);
  if (!match || !match[2]) throw Error(`Unsupported ${what} data URL`);
  const mime = match[1] || 'application/octet-stream';
  if (!/^[\w.+-]+\/[\w.+-]+$/.test(mime)) throw Error(`Invalid ${what} MIME type`);
  let text: string;
  try {
    text = atob(match[3]);
  } catch {
    throw Error(`Invalid ${what} base64 data`);
  }
  if (text.length > CONTAINER_LIMIT) throw Error(`${what} exceeds the 128 MiB limit`);
  const data = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
  return { mime, data };
}

export interface ProjectContainerManifest {
  format: 'alpha0/project';
  version: 1;
  kind: 'project' | 'template';
  savedAt: number;
  document: Omit<ProjectFile, 'files'>;
  files: { id: string; path: string; mime: string; bytes: number }[];
}

/** Convert a legacy ProjectFile (inline data URLs) into a ZIP container. */
export async function encodeProjectContainer(
  doc: ProjectFile,
  kind: 'project' | 'template' = 'project'
): Promise<Uint8Array<ArrayBuffer>> {
  const files: ProjectContainerManifest['files'] = [],
    entries: StoredEntry[] = [];
  let index = 0;
  for (const [id, url] of Object.entries(doc.files ?? {})) {
    if (!url) continue;
    const { mime, data } = dataUrlParts(String(url), 'project media');
    const path = `media/${index++}`;
    files.push({ id, path, mime, bytes: data.length });
    entries.push({ name: path, data });
  }
  const { files: _files, ...document } = doc;
  const manifest: ProjectContainerManifest = {
    format: 'alpha0/project',
    version: 1,
    kind,
    savedAt: Date.now(),
    document,
    files,
  };
  const full = [
    { name: 'manifest.json', data: textEncoder.encode(JSON.stringify(manifest)) },
    ...entries,
  ];
  // Native CRC/serialize when available; otherwise the strict stored-ZIP writer.
  return (await nativeEncodeZip(full)) ?? encodeStoredZip(full);
}

function manifestObject(files: Record<string, Uint8Array>): ProjectContainerManifest {
  const raw = files['manifest.json'];
  if (!raw) throw Error('Archive is missing its manifest');
  let manifest: unknown;
  try {
    manifest = JSON.parse(parseText(raw), (key, value) =>
      ['__proto__', 'prototype', 'constructor'].includes(key) ? undefined : value
    );
  } catch {
    throw Error('Archive manifest is not valid JSON');
  }
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    (manifest as ProjectContainerManifest).format !== 'alpha0/project' ||
    (manifest as ProjectContainerManifest).version !== 1 ||
    !['project', 'template'].includes((manifest as ProjectContainerManifest).kind) ||
    !(manifest as ProjectContainerManifest).document ||
    typeof (manifest as ProjectContainerManifest).document !== 'object' ||
    !Array.isArray((manifest as ProjectContainerManifest).files)
  )
    throw Error('Unsupported project archive manifest');
  return manifest as ProjectContainerManifest;
}

function entriesToRecord(entries: Map<string, Uint8Array>): Record<string, Uint8Array> {
  const out = Object.create(null) as Record<string, Uint8Array>;
  for (const [name, data] of entries) out[name] = data;
  return out;
}

/** Read a container natively when available; otherwise the strict stored-ZIP decoder. */
async function decodeContainerEntries(
  bytes: Uint8Array
): Promise<Record<string, Uint8Array>> {
  const native = await nativeDecodeZip(bytes);
  return native ? entriesToRecord(native) : decodeStoredZip(bytes);
}

/** Decode a project ZIP into the same ProjectFile shape as legacy JSON files. */
export async function decodeProjectContainer(bytes: Uint8Array): Promise<ProjectFile> {
  const zip = await decodeContainerEntries(bytes),
    manifest = manifestObject(zip),
    expected = new Set(['manifest.json']),
    fileIDs = new Set<string>(),
    urls: Record<string, string> = Object.create(null);
  if (manifest.files.length > MAX_CONTAINER_ENTRIES) throw Error('Too many project media entries');
  for (const item of manifest.files) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !item.id ||
      typeof item.path !== 'string' ||
      typeof item.mime !== 'string' ||
      !/^[\w.+-]+\/[\w.+-]+$/.test(item.mime) ||
      !Number.isInteger(item.bytes) ||
      item.bytes < 0 ||
      item.bytes > CONTAINER_LIMIT ||
      fileIDs.has(item.id) ||
      expected.has(item.path)
    )
      throw Error('Invalid project archive file table');
    const data = zip[item.path];
    if (!data || data.length !== item.bytes) throw Error('Project archive media is missing or truncated');
    expected.add(item.path);
    fileIDs.add(item.id);
    urls[item.id] = `data:${item.mime};base64,${toBase64(data)}`;
  }
  if (Object.keys(zip).length !== expected.size || Object.keys(zip).some((name) => !expected.has(name)))
    throw Error('Project archive contains undeclared entries');
  const document = manifest.document as ProjectFile;
  return { ...document, files: urls };
}
