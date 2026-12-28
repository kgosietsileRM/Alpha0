import { invoke, isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readFile, writeFile } from '@tauri-apps/plugin-fs';
import { requireBlob } from './blobGuard';

/** A destination is selected before expensive rendering, but written only on success. */
export type BrowserHandle = {
  name: string;
  queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
  createWritable: () => Promise<{
    write: (blob: Blob) => Promise<void>;
    close: () => Promise<void>;
    abort: () => Promise<void>;
  }>;
};
type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<BrowserHandle>;
export type Destination =
  | { kind: 'desktop'; path: string }
  | { kind: 'browser'; handle: BrowserHandle }
  | { kind: 'download'; name: string };

export async function chooseDestination(
  name: string,
  extension: string,
  mime: string,
  description: string
): Promise<Destination | null> {
  if (isTauri()) {
    const path = await save({
      title: `Save ${description}`,
      defaultPath: name,
      filters: [{ name: description, extensions: [extension] }],
    });
    return path ? { kind: 'desktop', path } : null;
  }
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (!picker) return { kind: 'download', name };
  try {
    const handle = await picker.call(window, {
      suggestedName: name,
      types: [{ description, accept: { [mime]: [`.${extension}`] } }],
    });
    return { kind: 'browser', handle };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return null;
    throw error;
  }
}

export async function writeDestination(target: Destination, blob: Blob): Promise<void> {
  requireBlob(blob, 'Export');
  if (target.kind === 'desktop') {
    await writeFile(target.path, new Uint8Array(await blob.arrayBuffer()));
  } else if (target.kind === 'browser') {
    const stream = await target.handle.createWritable();
    try {
      await stream.write(blob);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
  } else {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = target.name;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
export function destinationMessage(target: Destination): string {
  if (target.kind === 'desktop') return target.path;
  if (target.kind === 'browser') return target.handle.name;
  return `${target.name} · check your browser downloads`;
}

export async function readProjectAt(
  path: string
): Promise<{ name: string; data: Uint8Array; target: Destination }> {
  return {
    name: path.split(/[\\/]/).pop() || path,
    data: await readFile(path),
    target: { kind: 'desktop', path },
  };
}

/** Desktop and supported browsers retain the chosen file for subsequent saves.
 * The fallback input cannot expose a writable path, so its first save is Save As. */
export async function chooseProjectToOpen(): Promise<
  { name: string; data: Uint8Array; target: Destination } | null | 'fallback'
> {
  if (isTauri()) {
    const path = await open({
      title: 'Open project',
      multiple: false,
      filters: [{ name: 'Alpha0 project', extensions: ['a0', 'a0t', 'json', 'kinetic'] }],
    });
    if (!path) return null;
    return readProjectAt(path);
  }
  type OpenHandle = BrowserHandle & { getFile: () => Promise<File> };
  type OpenPicker = (options: {
    multiple: boolean;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<OpenHandle[]>;
  const picker = (window as Window & { showOpenFilePicker?: OpenPicker }).showOpenFilePicker;
  if (!picker) return 'fallback';
  try {
    const [handle] = await picker.call(window, {
      multiple: false,
      types: [
        {
          description: 'Alpha0 project',
          accept: { 'application/zip': ['.a0'], 'application/json': ['.a0t', '.json', '.kinetic'] },
        },
      ],
    });
    if (!handle) return null;
    const file = await handle.getFile();
    return {
      name: file.name,
      data: new Uint8Array(await file.arrayBuffer()),
      target: { kind: 'browser', handle },
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return null;
    throw error;
  }
}

/** Projects are replaced only after a complete sibling file has been synced. */
export async function writeProjectDestination(target: Destination, blob: Blob): Promise<void> {
  requireBlob(blob, 'Project');
  if (target.kind !== 'desktop') return writeDestination(target, blob);
  const path = new TextEncoder().encode(target.path);
  if (!path.length || path.length > 65536 || blob.size > 128 * 1024 * 1024)
    throw Error('Project path or file exceeds the safe-write limit');
  const payload = new Uint8Array(4 + path.length + blob.size);
  new DataView(payload.buffer).setUint32(0, path.length, true);
  payload.set(path, 4);
  payload.set(new Uint8Array(await blob.arrayBuffer()), 4 + path.length);
  await invoke('save_project_atomic', payload);
}
