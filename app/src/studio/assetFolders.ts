import { create } from 'zustand';
import { isTauri } from '@tauri-apps/api/core';
import { readFile as tauriReadFile, readDir as tauriReadDir } from '@tauri-apps/plugin-fs';
import { importFiles } from '@/engine/io';
import { insertAsset } from '@/commands/edit';
import { collectAssetDependencies } from '@/engine/assetBundle';
import { uses as graphDocuments } from '@/nodes/modules';
import { say } from '@/app/overlays';
import { uid } from '@/model/math';
import type { MediaItem, Project } from '@/model/types';
import { defaultAssetEntries } from './defaultAssets';

/**
 * Asset folders are application (device) settings: the user points Alpha0 at
 * folders on disk, the app scans them read-only, and the asset browser shows
 * the files under the Drawing / 3D / Audio / Leftover / Files tabs. Nothing
 * is copied into a project until an asset is inserted, which runs the normal
 * import pipeline. Folder registrations (and, in a browser, the directory
 * handles that make them survive a restart) live on this device only — never
 * in the project file or in exported preferences.
 */
export type AssetKind = 'drawing' | '3d' | 'audio' | 'other';
export interface ExternalAsset {
  /** folderId + relative path, stable for drag-and-drop across renders. */
  id: string;
  folderId: string;
  /** Path relative to the registered folder, always with '/' separators. */
  relPath: string;
  name: string;
  ext: string;
  kind: AssetKind;
  size?: number;
  /** Bundled-asset URL for the built-in defaults folder. */
  url?: string;
}
/** The application’s own starter assets, shown as a read-only folder that is
 * always present in the asset browser. Not user-removable. */
export const DEFAULT_FOLDER_ID = 'alpha0-defaults';
export const defaultFolder: AssetFolder = {
  id: DEFAULT_FOLDER_ID,
  label: 'Alpha0 defaults',
  path: 'Built into Alpha0',
};

export interface AssetFolder {
  id: string;
  label: string;
  /** Absolute path in the desktop app; the folder name in a browser. */
  path?: string;
  /** Picked through a session-only fallback; lost on restart. */
  sessionOnly?: boolean;
}
export type ScanStatus = 'scanning' | 'ready' | 'permission' | 'missing' | 'error';
export interface FolderScan {
  status: ScanStatus;
  assets: ExternalAsset[];
  error?: string;
  truncated?: boolean;
  scannedAt?: number;
}

export const ASSET_SCAN_LIMIT = 5000;
const MAX_DEPTH = 12;
const settingsKey = 'kinetic.assetFolders.1';
const skipDirs = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '__pycache__',
  '.cache',
  '.trash',
  '$recycle.bin',
  'system volume information',
]);

const imageExts = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif', 'tif', 'tiff', 'ico']);
const modelExts = new Set([
  'glb',
  'gltf',
  'obj',
  'fbx',
  'stl',
  'ply',
  'usd',
  'usdz',
  'blend',
  'dae',
  '3ds',
  'x3d',
]);
const audioExts = new Set([
  'wav',
  'wave',
  'mp3',
  'ogg',
  'oga',
  'flac',
  'm4a',
  'aac',
  'opus',
  'aif',
  'aiff',
  'mid',
  'midi',
]);
const videoExts = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'ogv', 'wmv', 'mpg', 'mpeg']);
export function isVideoExt(ext: string): boolean {
  return videoExts.has(ext);
}

/** Extensions Alpha0 can actually import/place today. Everything else is shown
 * for browsing (Leftover/Files) but has no Insert action — project files in
 * particular must never be opened by double-clicking them in a folder. */
const insertableExts = new Set([
  ...['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif', 'ico'],
  ...['glb', 'gltf', 'obj', 'fbx'],
  ...['wav', 'mp3', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus', 'aif', 'aiff'],
  ...['mp4', 'm4v', 'mov', 'webm', 'ogv'],
  'aa0',
]);
export function classifyAsset(name: string): { ext: string; kind: AssetKind } {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const kind: AssetKind = imageExts.has(ext)
    ? 'drawing'
    : modelExts.has(ext)
      ? '3d'
      : audioExts.has(ext)
        ? 'audio'
        : 'other';
  return { ext, kind };
}
export function insertableAsset(asset: ExternalAsset): boolean {
  return insertableExts.has(asset.ext);
}
export const defaultAssets: ExternalAsset[] = defaultAssetEntries.map((entry) => {
  const { ext, kind } = classifyAsset(entry.name);
  return {
    id: `${DEFAULT_FOLDER_ID}\n${entry.name}`,
    folderId: DEFAULT_FOLDER_ID,
    relPath: entry.name,
    name: entry.name,
    ext,
    kind,
    url: entry.url,
  };
});
export function formatBytes(size?: number): string {
  if (size === undefined || !Number.isFinite(size)) return '—';
  if (size < 1024) return `${size} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = size / 1024,
    unit = units[0];
  for (const next of units) {
    unit = next;
    if (value < 1024) break;
    value /= 1024;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, '')} ${unit}`;
}

export interface AssetTreeNode {
  name: string;
  path: string;
  count: number;
  folders: AssetTreeNode[];
  files: ExternalAsset[];
}
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
/** Nested folder tree for one folder's assets: subfolders first, then files,
 * both in natural order. The root node holds files in the folder itself. */
export function buildAssetTree(assets: ExternalAsset[]): AssetTreeNode {
  const root: AssetTreeNode = { name: '', path: '', count: 0, folders: [], files: [] };
  for (const asset of assets) {
    const parts = asset.relPath.split('/').filter(Boolean);
    let node = root;
    node.count += 1;
    for (const part of parts.slice(0, -1)) {
      let child = node.folders.find((f) => f.name === part);
      if (!child) {
        child = {
          name: part,
          path: node.path ? `${node.path}/${part}` : part,
          count: 0,
          folders: [],
          files: [],
        };
        node.folders.push(child);
      }
      child.count += 1;
      node = child;
    }
    node.files.push(asset);
  }
  const sort = (node: AssetTreeNode) => {
    node.folders.sort((a, b) => byName(a.name, b.name));
    node.files.sort((a, b) => byName(a.name, b.name));
    node.folders.forEach(sort);
  };
  sort(root);
  return root;
}

/** Media referenced anywhere in the project: timeline layers (including
 * nested compositions and takes), materials, node graphs and proxies. This
 * is the same dependency closure used to export an asset bundle, plus image
 * references held directly by Image Texture nodes. */
export function usedMediaIds(project: Project): Set<string> {
  const used = collectAssetDependencies(project, Object.keys(project.scenes)).mediaIds;
  // A composition layer reaches its scene through `child`; make sure the
  // scene's own media-bin entry counts as used too.
  const byScene = new Map(project.media.filter((m) => m.scene).map((m) => [m.scene, m.id]));
  for (const sc of Object.values(project.scenes))
    for (const layer of sc.layers) {
      const id = layer.child ? byScene.get(layer.child) : undefined;
      if (id) used.add(id);
    }
  for (const graph of graphDocuments(project))
    for (const node of graph.nodes ?? []) {
      const v = (node.values as Record<string, unknown> | undefined)?.asset;
      if (typeof v === 'string' && v && project.media.some((m) => m.id === v)) used.add(v);
    }
  return used;
}

// Minimal shape of the File System Access directory handle. The DOM lib does
// not ship showDirectoryPicker, and the test suite stubs this surface.
interface FileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
}
interface DirHandleLike {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<FileHandleLike | DirHandleLike>;
  getDirectoryHandle: (name: string) => Promise<DirHandleLike>;
  getFileHandle: (name: string) => Promise<FileHandleLike>;
  queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
}
type DirectoryPicker = (options?: { mode?: 'read' | 'readwrite' }) => Promise<DirHandleLike>;
export const directoryPickerSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

const handles = new Map<string, DirHandleLike>();
const sessionFiles = new Map<string, Map<string, File>>();
const generations = new Map<string, number>();

function loadFolders(): AssetFolder[] {
  try {
    const raw = JSON.parse(localStorage.getItem(settingsKey) ?? 'null') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (f): f is AssetFolder =>
          !!f &&
          typeof f === 'object' &&
          typeof (f as AssetFolder).id === 'string' &&
          typeof (f as AssetFolder).label === 'string' &&
          // Session-only picks hold live File objects; they cannot be restored.
          !(f as AssetFolder).sessionOnly
      )
      .map((f) => ({
        id: f.id.slice(0, 80),
        label: f.label.slice(0, 120) || 'Folder',
        path: typeof f.path === 'string' ? f.path.slice(0, 1024) : undefined,
        sessionOnly: !!f.sessionOnly,
      }))
      .slice(0, 64);
  } catch {
    return [];
  }
}
function saveFolders(folders: AssetFolder[]) {
  try {
    localStorage.setItem(settingsKey, JSON.stringify(folders));
  } catch {
    /* Restricted storage: folders then last for this session only. */
  }
}

// Directory handles persist in IndexedDB so browser folders survive restarts.
// Storage is best-effort: the in-memory handle always works for the session.
function idbOpen(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open('kinetic-asset-folders', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('handles');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
async function idbPut(id: string, handle: DirHandleLike) {
  const db = await idbOpen();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  }).catch(() => {});
  db.close();
}
async function idbDelete(id: string) {
  const db = await idbOpen();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  }).catch(() => {});
  db.close();
}
async function idbAll(): Promise<Map<string, DirHandleLike>> {
  const out = new Map<string, DirHandleLike>();
  const db = await idbOpen();
  if (!db) return out;
  await new Promise<void>((resolve) => {
    const tx = db.transaction('handles', 'readonly');
    const store = tx.objectStore('handles');
    const keys = store.getAllKeys();
    const values = store.getAll();
    keys.onsuccess = () => {
      const ks = keys.result as IDBValidKey[];
      values.onsuccess = () => {
        (values.result as DirHandleLike[]).forEach((handle, i) => {
          if (typeof ks[i] === 'string') out.set(ks[i] as string, handle);
        });
        resolve();
      };
      values.onerror = () => resolve();
    };
    keys.onerror = () => resolve();
  }).catch(() => {});
  db.close();
  return out;
}

function makeAsset(folderId: string, relPath: string, size?: number): ExternalAsset {
  const name = relPath.split('/').pop() || relPath;
  const { ext, kind } = classifyAsset(name);
  return { id: `${folderId}\n${relPath}`, folderId, relPath, name, ext, kind, size };
}
function skipped(name: string) {
  return name.startsWith('.') || skipDirs.has(name.toLowerCase());
}
async function scanDirectoryHandle(folder: AssetFolder, handle: DirHandleLike): Promise<FolderScan> {
  const permission = handle.queryPermission
    ? await handle.queryPermission({ mode: 'read' }).catch(() => 'prompt' as PermissionState)
    : 'granted';
  if (permission !== 'granted')
    return {
      status: 'permission',
      assets: [],
      error: 'Permission needed to read this folder',
    };
  const assets: ExternalAsset[] = [];
  let truncated = false;
  const walk = async (dir: DirHandleLike, prefix: string, depth: number): Promise<void> => {
    for await (const entry of dir.values()) {
      if (truncated) return;
      if (skipped(entry.name)) continue;
      if (entry.kind === 'directory') {
        if (depth < MAX_DEPTH) await walk(entry, `${prefix}${entry.name}/`, depth + 1);
      } else {
        if (assets.length >= ASSET_SCAN_LIMIT) {
          truncated = true;
          return;
        }
        const file = await entry.getFile().catch(() => null);
        assets.push(makeAsset(folder.id, `${prefix}${entry.name}`, file?.size));
      }
    }
  };
  try {
    await walk(handle, '', 0);
  } catch (error) {
    return {
      status: 'error',
      assets: [],
      error: error instanceof Error ? error.message : 'Could not scan this folder',
    };
  }
  assets.sort((a, b) => byName(a.relPath, b.relPath));
  return { status: 'ready', assets, truncated, scannedAt: Date.now() };
}
async function scanTauriPath(folder: AssetFolder): Promise<FolderScan> {
  const root = folder.path || '';
  const assets: ExternalAsset[] = [];
  let truncated = false;
  const walk = async (absolute: string, prefix: string, depth: number): Promise<void> => {
    const entries = await tauriReadDir(absolute);
    entries.sort((a, b) => byName(a.name, b.name));
    for (const entry of entries) {
      if (truncated || skipped(entry.name)) continue;
      if (entry.isDirectory) {
        if (depth < MAX_DEPTH)
          await walk(
            `${absolute.replace(/[\\/]+$/, '')}/${entry.name}`,
            `${prefix}${entry.name}/`,
            depth + 1
          );
      } else if (entry.isFile) {
        if (assets.length >= ASSET_SCAN_LIMIT) {
          truncated = true;
          return;
        }
        assets.push(makeAsset(folder.id, `${prefix}${entry.name}`));
      }
    }
  };
  try {
    await walk(root, '', 0);
  } catch {
    return { status: 'missing', assets: [], error: 'Folder not found or no longer readable' };
  }
  assets.sort((a, b) => byName(a.relPath, b.relPath));
  return { status: 'ready', assets, truncated, scannedAt: Date.now() };
}
function scanSessionFiles(folder: AssetFolder): FolderScan {
  const files = sessionFiles.get(folder.id);
  const assets = [...(files?.entries() ?? [])].map(([rel, file]) => makeAsset(folder.id, rel, file.size));
  assets.sort((a, b) => byName(a.relPath, b.relPath));
  return { status: 'ready', assets, scannedAt: Date.now() };
}

interface FolderStore {
  folders: AssetFolder[];
  scans: Record<string, FolderScan>;
  init: () => Promise<void>;
  pickFolder: () => Promise<AssetFolder | null>;
  addSessionFolder: (files: File[]) => Promise<AssetFolder | null>;
  removeFolder: (id: string) => void;
  renameFolder: (id: string, label: string) => void;
  rescan: (id: string) => Promise<void>;
  reconnect: (id: string) => Promise<void>;
}
let initialized = false;
export const useAssetFolders = create<FolderStore>((set, get) => {
  const setScan = (id: string, scan: FolderScan) => set((s) => ({ scans: { ...s.scans, [id]: scan } }));
  const scan = async (folder: AssetFolder) => {
    const gen = (generations.get(folder.id) ?? 0) + 1;
    generations.set(folder.id, gen);
    if (folder.sessionOnly) {
      setScan(folder.id, scanSessionFiles(folder));
      return;
    }
    const previous = get().scans[folder.id];
    setScan(folder.id, { status: 'scanning', assets: previous?.assets ?? [] });
    const next = isTauri()
      ? await scanTauriPath(folder)
      : handles.has(folder.id)
        ? await scanDirectoryHandle(folder, handles.get(folder.id)!)
        : ({
            status: 'permission',
            assets: [],
            error: 'Folder access needs reconnecting',
          } satisfies FolderScan);
    // Ignore stale results after a remove/re-pick while scanning.
    if (generations.get(folder.id) !== gen || !get().folders.some((f) => f.id === folder.id)) return;
    setScan(folder.id, next);
  };
  const add = async (
    folder: Omit<AssetFolder, 'id'> & { id?: string },
    handle?: DirHandleLike
  ): Promise<AssetFolder> => {
    const entry: AssetFolder = { ...folder, id: folder.id || uid() };
    if (handle) handles.set(entry.id, handle);
    set((s) => ({ folders: [...s.folders.filter((f) => f.id !== entry.id), entry] }));
    saveFolders(get().folders);
    if (handle) void idbPut(entry.id, handle);
    void scan(entry);
    return entry;
  };
  return {
    folders: [],
    scans: {
      [DEFAULT_FOLDER_ID]: { status: 'ready', assets: defaultAssets, scannedAt: 0 },
    },
    init: async () => {
      if (initialized) return;
      initialized = true;
      const folders = loadFolders();
      set({ folders });
      if (isTauri()) {
        folders.forEach((f) => void scan(f));
        return;
      }
      const stored = await idbAll();
      for (const folder of folders) {
        const handle = stored.get(folder.id);
        if (handle) handles.set(folder.id, handle);
      }
      folders.forEach((f) => void scan(f));
    },
    pickFolder: async () => {
      try {
        if (isTauri()) {
          const { open } = await import('@tauri-apps/plugin-dialog');
          const path = await open({
            directory: true,
            multiple: false,
            title: 'Choose an asset folder',
          });
          if (typeof path !== 'string' || !path) return null;
          const existing = get().folders.find((f) => f.path === path);
          if (existing) {
            say('That folder is already registered', 'FolderOpen');
            return existing;
          }
          const label = path.split(/[\\/]/).filter(Boolean).pop() || path;
          return await add({ label, path });
        }
        const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
        if (!picker) {
          say('This browser cannot keep folder access — choose a folder for this session', 'FolderOpen');
          return null;
        }
        const handle = await picker({ mode: 'read' });
        return await add({ label: handle.name, path: handle.name }, handle);
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return null;
        say(
          error instanceof Error && error.message ? error.message : 'Could not add that folder',
          'CircleAlert'
        );
        return null;
      }
    },
    addSessionFolder: async (files) => {
      if (!files.length) return null;
      const map = new Map<string, File>();
      let label = '';
      for (const file of files) {
        const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const parts = relative.split('/').filter(Boolean);
        if (!label && parts.length > 1) label = parts[0];
        const rel = parts.length > 1 ? parts.slice(1).join('/') : file.name;
        map.set(rel, file);
      }
      const entry: AssetFolder = { id: uid(), label: label || 'Folder', sessionOnly: true };
      sessionFiles.set(entry.id, map);
      set((s) => ({ folders: [...s.folders, entry] }));
      saveFolders(get().folders);
      setScan(entry.id, scanSessionFiles(entry));
      return entry;
    },
    removeFolder: (id) => {
      generations.set(id, (generations.get(id) ?? 0) + 1);
      handles.delete(id);
      sessionFiles.delete(id);
      void idbDelete(id);
      set((s) => ({
        folders: s.folders.filter((f) => f.id !== id),
        scans: Object.fromEntries(Object.entries(s.scans).filter(([k]) => k !== id)),
      }));
      saveFolders(get().folders);
    },
    renameFolder: (id, label) => {
      set((s) => ({ folders: s.folders.map((f) => (f.id === id ? { ...f, label } : f)) }));
      saveFolders(get().folders);
    },
    rescan: async (id) => {
      const folder = get().folders.find((f) => f.id === id);
      if (folder) await scan(folder);
    },
    reconnect: async (id) => {
      const folder = get().folders.find((f) => f.id === id);
      if (!folder) return;
      if (!isTauri()) {
        const handle = handles.get(id);
        if (!handle?.requestPermission) {
          // No usable handle survived (storage was unavailable when the
          // folder was added): pick again and drop the stale registration.
          const added = await get().pickFolder();
          if (added && added.id !== id) get().removeFolder(id);
          return;
        }
        try {
          const permission = await handle.requestPermission({ mode: 'read' });
          if (permission !== 'granted') {
            setScan(id, { status: 'permission', assets: [], error: 'Permission needed to read this folder' });
            return;
          }
        } catch {
          setScan(id, { status: 'permission', assets: [], error: 'Permission needed to read this folder' });
          return;
        }
      }
      await scan(folder);
    },
  };
});

const mimeByExt: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  ico: 'image/x-icon',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  obj: 'text/plain',
  fbx: 'application/octet-stream',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  opus: 'audio/ogg',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg',
  aa0: 'application/octet-stream',
};
export function findExternalAsset(id: string): ExternalAsset | null {
  const scans = useAssetFolders.getState().scans;
  for (const scan of Object.values(scans)) {
    const found = scan.assets.find((a) => a.id === id);
    if (found) return found;
  }
  return null;
}
/** Resolve a scanned asset to a File usable by the normal import pipeline. */
export async function externalFile(asset: ExternalAsset): Promise<File> {
  if (asset.folderId === DEFAULT_FOLDER_ID || asset.url) {
    if (!asset.url) throw Error('That default asset is unavailable');
    const response = await fetch(asset.url);
    const blob = await response.blob();
    return new File([blob], asset.name, { type: blob.type || mimeByExt[asset.ext] || '' });
  }
  const state = useAssetFolders.getState();
  const folder = state.folders.find((f) => f.id === asset.folderId);
  if (!folder) throw Error('That asset folder is no longer registered');
  if (folder.sessionOnly) {
    const file = sessionFiles.get(folder.id)?.get(asset.relPath);
    if (!file) throw Error('This session’s copy of the file is no longer available');
    return file;
  }
  if (isTauri()) {
    if (!folder.path) throw Error('That asset folder has no path on this device');
    const absolute = `${folder.path.replace(/[\\/]+$/, '')}/${asset.relPath}`;
    const bytes = await tauriReadFile(absolute);
    return new File([bytes], asset.name, { type: mimeByExt[asset.ext] || '' });
  }
  const handle = handles.get(folder.id);
  if (!handle) throw Error('Reconnect the asset folder before inserting files from it');
  const parts = asset.relPath.split('/').filter(Boolean);
  let dir: DirHandleLike = handle;
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  const fileHandle = await dir.getFileHandle(parts.at(-1) || asset.name);
  return fileHandle.getFile();
}
export async function siblingFiles(asset: ExternalAsset): Promise<File[]> {
  const scan = useAssetFolders.getState().scans[asset.folderId];
  if (!scan) return [];
  const dir = asset.relPath.split('/').slice(0, -1).join('/');
  const siblings = scan.assets
    .filter((a) => a.id !== asset.id && a.relPath.split('/').slice(0, -1).join('/') === dir)
    .slice(0, 32);
  const files: File[] = [];
  for (const sibling of siblings) {
    try {
      files.push(await externalFile(sibling));
    } catch {
      /* A missing sidecar is reported by the model importer. */
    }
  }
  return files;
}
/** Import a folder asset into the project. By default (double-click, Enter
 * or the + button in the browser) it imports and inserts at the playhead,
 * like double-clicking a project asset; with a frame/at it inserts there,
 * and with an attach callback the caller places the imported items itself
 * (timeline lanes, for example). Alpha0 asset packs (.aa0) always go through
 * the plain import path, which honours the assetImport setting. */
export async function insertExternalAsset(
  asset: ExternalAsset,
  place?: { frame?: number; at?: string; attach?: (items: MediaItem[]) => void }
): Promise<void> {
  try {
    const file = await externalFile(asset);
    // 3D formats arrive with sidecars (.bin, textures, .mtl): import the
    // whole sibling set so the loader can resolve them by name.
    const files = /\.(gltf|glb|obj|fbx)$/i.test(file.name) ? [file, ...(await siblingFiles(asset))] : [file];
    if (/\.aa0$/i.test(file.name)) importFiles(files);
    else if (place?.attach) importFiles(files, place.attach);
    else if (place && (place.frame !== undefined || place.at !== undefined))
      importFiles(files, (items) => {
        for (const item of items) insertAsset(item.id, place.frame, place.at);
      });
    else
      importFiles(files, (items) => {
        for (const item of items) insertAsset(item.id);
      });
  } catch (error) {
    say(
      error instanceof Error && error.message ? error.message : `Could not insert ${asset.name}`,
      'CircleAlert'
    );
  }
}
