import { invoke, isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { BaseDirectory, mkdir, readFile, writeFile } from '@tauri-apps/plugin-fs';
import { requireBlob } from './blobGuard';
import { openMobileFileSaveSheet, type MobileFileSaveResult } from '@/app/overlays';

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
  | { kind: 'download'; name: string }
  /** Tauri mobile shells: the destination was chosen by the Rust-side
   * native picker (SAF create-document on Android, document picker on
   * iOS) and is written from Rust — never a webview download. */
  | { kind: 'native'; destination: string; name: string };
export type DestinationWriteResult = 'saved' | MobileFileSaveResult;
export interface DestinationWriteOptions {
  /** Optional app-local copy action, shown in the mobile save sheet. */
  keepInApp?: () => Promise<void>;
  keepInAppLabel?: string;
}
type ShareNavigator = Navigator & {
  canShare?: (data?: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
  userAgentData?: { mobile?: boolean };
};

/** The Tauri mobile shells save through Rust commands (native picker +
 * cache-staged copy) instead of webview downloads. Probed per pick so
 * older binaries without the commands fall back to the desktop dialog. */
async function isNativeMobile(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const os = await invoke<string>('save_platform');
    return os === 'android' || os === 'ios';
  } catch {
    // Older mobile binaries lack the Rust save commands. Still treat the
    // touch shell as native so it can never fall through to a web download.
    return isMobileBrowser();
  }
}
function saveFileName(name: string) {
  return name.split(/[\\/]/).pop() || 'file';
}

export async function chooseDestination(
  name: string,
  extension: string,
  mime: string,
  description: string
): Promise<Destination | null> {
  if (isTauri()) {
    if (await isNativeMobile()) {
      const destination = await invoke<string | null>('pick_save_destination', { name });
      return destination ? { kind: 'native', destination, name } : null;
    }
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
    if (isMobileBrowser()) return { kind: 'download', name };
    throw error;
  }
}

/** Resolve a save that used to be a direct download. Tauri mobile shells
 * always receive a real native destination from Rust; only browsers keep
 * the web download fallback. */
export async function downloadDestination(name: string): Promise<Destination | null> {
  if (await isNativeMobile()) {
    const destination = await invoke<string | null>('pick_save_destination', { name });
    return destination ? { kind: 'native', destination, name } : null;
  }
  return { kind: 'download', name };
}

function isMobileBrowser() {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const nav = navigator as ShareNavigator;
  if (nav.userAgentData?.mobile === true) return true;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || '')) return true;
  // iPadOS Safari sends a desktop (Macintosh) user agent.
  if (/Macintosh/i.test(nav.userAgent || '') && nav.maxTouchPoints > 1) return true;
  if (nav.maxTouchPoints <= 1) return false;
  if (!window.matchMedia) return true;
  return window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(any-pointer: coarse)').matches;
}

function shareableFile(blob: Blob, name: string) {
  const nav = navigator as ShareNavigator;
  if (typeof File !== 'function' || !nav.share || !nav.canShare) return null;
  try {
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    return nav.canShare({ files: [file] }) ? { nav, file } : null;
  } catch {
    return null;
  }
}

function iosBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

function browserDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  // iOS Safari ignores the download attribute and opens the file in a
  // tab instead; make that explicit so its Share button can save it.
  if (iosBrowser()) link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Keep the blob alive long enough for a slow trip through the new
  // tab's Share menu on iOS (and while that tab sits hidden).
  const release = () => {
    if (document.visibilityState === 'hidden') setTimeout(release, 30000);
    else URL.revokeObjectURL(url);
  };
  setTimeout(release, iosBrowser() ? 600000 : 60000);
}

export async function writeDestination(
  target: Destination,
  blob: Blob,
  options: DestinationWriteOptions = {}
): Promise<DestinationWriteResult> {
  requireBlob(blob, 'Export');
  if (target.kind === 'desktop') {
    await writeFile(target.path, new Uint8Array(await blob.arrayBuffer()));
    return 'saved';
  }
  if (target.kind === 'browser') {
    const stream = await target.handle.createWritable();
    try {
      await stream.write(blob);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
    return 'saved';
  }

  if (target.kind === 'native') {
    // Stage the bytes in the app cache; Rust copies them to the
    // destination its picker chose (SAF document on Android).
    const stage = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await mkdir(`alpha0-save-out/${stage}`, { baseDir: BaseDirectory.AppCache, recursive: true });
    await writeFile(`alpha0-save-out/${stage}/${saveFileName(target.name)}`, new Uint8Array(await blob.arrayBuffer()), {
      baseDir: BaseDirectory.AppCache,
    });
    await invoke('write_save_destination', {
      destination: target.destination,
      name: target.name,
      stage,
    });
    return 'saved';
  }

  const shareTarget = shareableFile(blob, target.name);
  if (isMobileBrowser()) {
    return openMobileFileSaveSheet({
      name: target.name,
      size: blob.size,
      hint:
        !shareTarget && iosBrowser()
          ? ' On iPhone and iPad the download opens in a new tab — tap its Share button, then Save to Files.'
          : undefined,
      share: shareTarget
        ? () =>
            shareTarget.nav.share!.call(shareTarget.nav, { files: [shareTarget.file], title: target.name })
        : undefined,
      download: () => browserDownload(blob, target.name),
      keepInApp: options.keepInApp,
      keepInAppLabel: options.keepInAppLabel,
    });
  }
  browserDownload(blob, target.name);
  return 'downloaded';
}
function destinationName(target: Destination) {
  if (target.kind === 'desktop') return target.path;
  if (target.kind === 'browser') return target.handle.name;
  return target.name;
}
export function destinationMessage(target: Destination): string {
  if (target.kind !== 'download') return destinationName(target);
  return `${target.name} · check your browser downloads`;
}
export function destinationResultMessage(
  target: Destination,
  result: DestinationWriteResult = 'saved',
  savedLabel = 'Export saved'
): string {
  if (result === 'cancelled') return '';
  const name = destinationName(target);
  if (result === 'kept') {
    return name.toLowerCase().endsWith('.a0t')
      ? 'Saved as an Alpha0 template on this device.'
      : 'Saved in Alpha0 on this device. Find it under Recent projects.';
  }
  if (result === 'shared') return `Shared ${name} · choose Save to Files or another app on your phone.`;
  if (result === 'downloaded')
    return iosBrowser()
      ? `Opened ${name} in a new tab — use its Share button to save to Files.`
      : `Download started: ${name} · check Downloads or Files on your device.`;
  return `${savedLabel}: ${destinationMessage(target)}`;
}

export async function readProjectAt(
  path: string
): Promise<{ name: string; data: Uint8Array; target?: Destination }> {
  const segment = path.split(/[\\/]/).pop() || path;
  let name = segment;
  try {
    name = decodeURIComponent(segment);
  } catch {}
  const mobile = await isNativeMobile();
  return {
    name,
    data: await readFile(path),
    // Opened mobile documents come from read-only picker grants or a cache
    // copy; never reuse that location for writes. Save prompts for a new
    // Rust-picked destination instead.
    target: mobile ? undefined : { kind: 'desktop', path },
  };
}

/** Desktop and supported browsers retain the chosen file for subsequent saves.
 * The fallback input cannot expose a writable path, so its first save is Save As. */
export async function chooseProjectToOpen(): Promise<
  { name: string; data: Uint8Array; target?: Destination } | null | 'fallback'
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
export async function writeProjectDestination(
  target: Destination,
  blob: Blob,
  options: DestinationWriteOptions = {}
): Promise<DestinationWriteResult> {
  requireBlob(blob, 'Project');
  if (target.kind !== 'desktop') return writeDestination(target, blob, options);
  const path = new TextEncoder().encode(target.path);
  if (!path.length || path.length > 65536 || blob.size > 128 * 1024 * 1024)
    throw Error('Project path or file exceeds the safe-write limit');
  const payload = new Uint8Array(4 + path.length + blob.size);
  new DataView(payload.buffer).setUint32(0, path.length, true);
  payload.set(path, 4);
  payload.set(new Uint8Array(await blob.arrayBuffer()), 4 + path.length);
  await invoke('save_project_atomic', payload);
  return 'saved';
}
