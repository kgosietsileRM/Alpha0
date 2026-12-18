import { create } from 'zustand';
import type { ProjectFile } from '@/model/types';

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
  thumbnail?: string;
}

interface RecentSnapshot {
  id: string;
  data: ProjectFile;
}

interface RecentState {
  items: RecentProjectMeta[];
  loading: boolean;
  ready: boolean;
  error: string;
}

export const MAX_RECENT_PROJECTS = 12;
const DB_NAME = 'alpha0-recents';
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

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(Error('Browser storage is unavailable'));
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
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

function metaFrom(file: ProjectFile, existing?: RecentProjectMeta): RecentProjectMeta {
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

async function pruneTo(db: IDBDatabase, keep: Set<string>): Promise<void> {
  const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
  const meta = tx.objectStore(STORE_META);
  const snapshots = tx.objectStore(STORE_SNAPSHOTS);
  await Promise.all([
    new Promise<void>((resolve, reject) => {
      const keys = meta.getAllKeys();
      keys.onsuccess = () => {
        for (const key of keys.result) if (!keep.has(String(key))) meta.delete(key);
        resolve();
      };
      keys.onerror = () => reject(keys.error ?? Error('Storage request failed'));
    }),
    new Promise<void>((resolve, reject) => {
      const keys = snapshots.getAllKeys();
      keys.onsuccess = () => {
        for (const key of keys.result) if (!keep.has(String(key))) snapshots.delete(key);
        resolve();
      };
      keys.onerror = () => reject(keys.error ?? Error('Storage request failed'));
    }),
  ]);
  await done(tx);
}

async function writeRecent(db: IDBDatabase, file: ProjectFile): Promise<void> {
  const current = await readMeta(db);
  const existing = current.find((item) => item.id === file.project.uid);
  const meta = metaFrom(file, existing);
  let keep = sortItems([meta, ...current.filter((item) => item.id !== meta.id)]).slice(
    0,
    MAX_RECENT_PROJECTS
  );
  for (let attempt = 0; attempt <= MAX_RECENT_PROJECTS; attempt++) {
    try {
      const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
      tx.objectStore(STORE_META).put(meta);
      tx.objectStore(STORE_SNAPSHOTS).put({ id: meta.id, data: file } satisfies RecentSnapshot);
      await done(tx);
      await pruneTo(db, new Set(keep.map((item) => item.id)));
      useRecentProjects.setState({ items: keep, ready: true, error: '' });
      return;
    } catch (error) {
      const oldest = keep[keep.length - 1];
      if (!oldest || keep.length <= 1 || oldest.id === meta.id) throw error;
      await deleteEntry(db, oldest.id).catch(() => undefined);
      keep = keep.slice(0, -1);
    }
  }
}

export function hydrateRecentProjects(): Promise<void> {
  useRecentProjects.setState({ loading: true, error: '' });
  return enqueue(async () => {
    try {
      const db = await openDb();
      const items = (await readMeta(db)).slice(0, MAX_RECENT_PROJECTS);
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

export function rememberRecentProject(file: ProjectFile): Promise<void> {
  if (!file?.project?.uid) return Promise.resolve();
  // Snapshot the plain project data before the queue so later edits cannot change it.
  const snapshot = structuredClone(file);
  return enqueue(async () => {
    try {
      const db = await openDb();
      await writeRecent(db, snapshot);
    } catch (error) {
      useRecentProjects.setState({ error: message(error, 'Could not update recent projects') });
    }
  });
}

export function rememberExistingProject(file: ProjectFile): Promise<void> {
  const id = file?.project?.uid;
  if (!id) return Promise.resolve();
  const snapshot = structuredClone(file);
  return enqueue(async () => {
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_META, 'readonly');
      const existing = await request(tx.objectStore(STORE_META).get(id) as IDBRequest<
        RecentProjectMeta | undefined
      >);
      await done(tx);
      if (existing) await writeRecent(db, snapshot);
    } catch (error) {
      useRecentProjects.setState({ error: message(error, 'Could not update recent projects') });
    }
  });
}

export function getRecentProject(id: string): Promise<ProjectFile | null> {
  return enqueue(async () => {
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const snapshot = await request(tx.objectStore(STORE_SNAPSHOTS).get(id) as IDBRequest<
        RecentSnapshot | undefined
      >);
      await done(tx);
      return snapshot?.data ?? null;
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
      const items = (await readMeta(db)).slice(0, MAX_RECENT_PROJECTS);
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
