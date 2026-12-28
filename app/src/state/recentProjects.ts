import { create } from 'zustand';
import type { AppMode, ProjectFile } from '@/model/types';
import type { BrowserHandle } from '@/engine/saveFile';

export interface RecentProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
  createdAt: number;
  width: number;
  height: number;
  fps: number;
  frames: number;
  media: number;
  scenes: number;
  /** The Alpha mode the project was last saved in. */
  mode?: AppMode;
  thumbnail?: string;
}

export interface RecentSnapshot {
  id: string;
  data: ProjectFile;
  handle?: BrowserHandle;
  dirty?: boolean;
}
export type RecentAssociation = Pick<RecentSnapshot, 'handle' | 'dirty'> & {
  thumbnail?: string;
};

interface RecentState {
  items: RecentProjectMeta[];
  loading: boolean;
  ready: boolean;
  error: string;
}

export const MAX_RECENT_PROJECTS = 12;
let dbName = 'alpha0-recents';
const STORE_META = 'meta';
const STORE_SNAPSHOTS = 'snapshots';

export const useRecentProjects = create<RecentState>(() => ({
  items: [],
  loading: false,
  ready: false,
  error: '',
}));

let dbPromise: Promise<IDBDatabase> | null = null;
let queue: Promise<void> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/** Point the store at another user's database (see userProfiles) and reset
 * its cached connection, queue and items. Callers re-hydrate right after. */
export function useRecentsDatabase(name: string): void {
  if (name === dbName) return;
  dbName = name;
  dbPromise = null;
  queue = Promise.resolve();
  useRecentProjects.setState({ items: [], loading: false, ready: false, error: '' });
}

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(Error('Browser storage is unavailable'));
        return;
      }
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS))
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? Error('Could not open recent projects'));
      request.onblocked = () => reject(Error('Recent project storage is blocked'));
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? Error('Storage request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? Error('Storage transaction failed'));
    tx.onabort = () => reject(tx.error ?? Error('Storage transaction aborted'));
  });
}

function sortItems(items: RecentProjectMeta[]): RecentProjectMeta[] {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
}

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function metaFrom(
  file: ProjectFile,
  existing?: RecentProjectMeta,
  thumbnail?: string
): RecentProjectMeta {
  const project = file.project;
  const scene = project.scenes[project.root] ?? Object.values(project.scenes)[0];
  const now = Date.now();
  return {
    id: project.uid,
    name: (project.name || 'Untitled').trim().slice(0, 120) || 'Untitled',
    updatedAt: now,
    createdAt: existing?.createdAt ?? now,
    width: Number.isFinite(scene?.w) ? Math.round(scene.w) : 1920,
    height: Number.isFinite(scene?.h) ? Math.round(scene.h) : 1080,
    fps: Number.isFinite(scene?.fps) ? scene.fps : 24,
    frames: Number.isFinite(scene?.n) ? Math.round(scene.n) : 0,
    media: project.media?.length ?? 0,
    scenes: Object.keys(project.scenes ?? {}).length,
    ...(file.mode ? { mode: file.mode } : {}),
    ...(existing?.mode && !file.mode ? { mode: existing.mode } : {}),
    ...(thumbnail ? { thumbnail } : existing?.thumbnail ? { thumbnail: existing.thumbnail } : {}),
  };
}

async function readMeta(db: IDBDatabase): Promise<RecentProjectMeta[]> {
  const tx = db.transaction(STORE_META, 'readonly');
  const all = await request(tx.objectStore(STORE_META).getAll() as IDBRequest<RecentProjectMeta[]>);
  await done(tx);
  return sortItems(all);
}

async function deleteEntry(db: IDBDatabase, id: string): Promise<void> {
  const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
  tx.objectStore(STORE_META).delete(id);
  tx.objectStore(STORE_SNAPSHOTS).delete(id);
  await done(tx);
}

async function writeRecent(
  db: IDBDatabase,
  file: ProjectFile,
  association: RecentAssociation = {}
): Promise<void> {
  const current = await readMeta(db);
  const existing = current.find((item) => item.id === file.project.uid);
  const meta = metaFrom(file, existing, association.thumbnail);
  const items = sortItems([meta, ...current.filter((item) => item.id !== meta.id)]);
  // Never evict another project to make room: snapshots can be the only copy.
  // If storage is full, surface the error and leave all existing entries intact.
  try {
    const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
    try {
      tx.objectStore(STORE_META).put(meta);
      tx.objectStore(STORE_SNAPSHOTS).put({
        id: meta.id,
        data: file,
        ...association,
      } satisfies RecentSnapshot);
    } catch (error) {
      // A synchronous DataCloneError must not leave the metadata write queued
      // in a transaction that can commit without its matching snapshot.
      tx.abort();
      throw error;
    }
    await done(tx);
  } catch (error) {
    if (!association.handle || !(error instanceof Error) || error.name !== 'DataCloneError') throw error;
    const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
    tx.objectStore(STORE_META).put(meta);
    tx.objectStore(STORE_SNAPSHOTS).put({
      id: meta.id,
      data: file,
      dirty: association.dirty,
    } satisfies RecentSnapshot);
    await done(tx);
  }
  useRecentProjects.setState({ items, ready: true, error: '' });
}

export function hydrateRecentProjects(): Promise<void> {
  useRecentProjects.setState({ loading: true, error: '' });
  return enqueue(async () => {
    try {
      const db = await openDb();
      const items = await readMeta(db);
      useRecentProjects.setState({ items, loading: false, ready: true, error: '' });
    } catch (error) {
      useRecentProjects.setState({
        loading: false,
        ready: true,
        error: message(error, 'Recent projects are unavailable in this browser'),
      });
    }
  });
}

export function saveRecentProjectSnapshot(
  file: ProjectFile,
  association: RecentAssociation = {}
): Promise<void> {
  if (!file?.project?.uid) return Promise.reject(Error('Project data is unavailable'));
  // Snapshot the plain project data before the queue so later edits cannot change it.
  const snapshot = structuredClone(file);
  return enqueue(async () => {
    const db = await openDb();
    await writeRecent(db, snapshot, association);
  });
}

export function rememberRecentProject(file: ProjectFile, association: RecentAssociation = {}): Promise<void> {
  if (!file?.project?.uid) return Promise.resolve();
  return saveRecentProjectSnapshot(file, association).catch((error) => {
    useRecentProjects.setState({ error: message(error, 'Could not update recent projects') });
  });
}

export function rememberExistingProject(
  file: ProjectFile,
  association: RecentAssociation = {}
): Promise<void> {
  const id = file?.project?.uid;
  if (!id) return Promise.resolve();
  const snapshot = structuredClone(file);
  return enqueue(async () => {
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_META, 'readonly');
      const existing = await request(
        tx.objectStore(STORE_META).get(id) as IDBRequest<RecentProjectMeta | undefined>
      );
      await done(tx);
      if (existing) await writeRecent(db, snapshot, association);
    } catch (error) {
      useRecentProjects.setState({ error: message(error, 'Could not update recent projects') });
    }
  });
}

export function getRecentSnapshot(id: string): Promise<RecentSnapshot | null> {
  return enqueue(async () => {
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const snapshot = await request(
        tx.objectStore(STORE_SNAPSHOTS).get(id) as IDBRequest<RecentSnapshot | undefined>
      );
      await done(tx);
      return snapshot ?? null;
    } catch {
      return null;
    }
  });
}

export function removeRecentProject(id: string): Promise<void> {
  return enqueue(async () => {
    try {
      const db = await openDb();
      await deleteEntry(db, id);
      const items = await readMeta(db);
      useRecentProjects.setState({ items, error: '', ready: true });
    } catch (error) {
      useRecentProjects.setState({ error: message(error, 'Could not remove the recent project') });
    }
  });
}

export function clearRecentProjects(): Promise<void> {
  return enqueue(async () => {
    try {
      const db = await openDb();
      const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_SNAPSHOTS).clear();
      await done(tx);
      useRecentProjects.setState({ items: [], error: '', ready: true });
    } catch (error) {
      useRecentProjects.setState({ error: message(error, 'Could not clear recent projects') });
    }
  });
}
