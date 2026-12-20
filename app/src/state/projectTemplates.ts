import { create } from 'zustand';
import { uid } from '@/model/math';
import type { ProjectFile } from '@/model/types';

export interface ProjectTemplateMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  width: number;
  height: number;
  fps: number;
  frames: number;
  media: number;
  scenes: number;
  thumbnail?: string;
}

export interface ProjectTemplateSnapshot {
  id: string;
  data: ProjectFile;
}

interface TemplateState {
  items: ProjectTemplateMeta[];
  loading: boolean;
  ready: boolean;
  error: string;
}

export const MAX_PROJECT_TEMPLATES = 24;
let dbName = 'alpha0-templates';
const STORE_META = 'meta';
const STORE_SNAPSHOTS = 'snapshots';

export const useProjectTemplates = create<TemplateState>(() => ({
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
export function useTemplatesDatabase(name: string): void {
  if (name === dbName) return;
  dbName = name;
  dbPromise = null;
  queue = Promise.resolve();
  useProjectTemplates.setState({ items: [], loading: false, ready: false, error: '' });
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
      request.onerror = () => reject(request.error ?? Error('Could not open project templates'));
      request.onblocked = () => reject(Error('Project template storage is blocked'));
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

function sortItems(items: ProjectTemplateMeta[]): ProjectTemplateMeta[] {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
}

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Metadata for a saved template. The template id is independent of the source
 * project uid so the same project can be saved as several templates, and so
 * opening a template (which assigns a fresh project uid) never collides. */
export function createTemplateMeta(
  file: ProjectFile,
  id: string,
  thumbnail?: string,
  at = Date.now()
): ProjectTemplateMeta {
  const project = file.project;
  const scene = project.scenes[project.root] ?? Object.values(project.scenes)[0];
  return {
    id,
    name: (project.name || 'Untitled').trim().slice(0, 120) || 'Untitled',
    createdAt: at,
    updatedAt: at,
    width: Number.isFinite(scene?.w) ? Math.round(scene.w) : 1920,
    height: Number.isFinite(scene?.h) ? Math.round(scene.h) : 1080,
    fps: Number.isFinite(scene?.fps) ? scene.fps : 24,
    frames: Number.isFinite(scene?.n) ? Math.round(scene.n) : 0,
    media: project.media?.length ?? 0,
    scenes: Object.keys(project.scenes ?? {}).length,
    ...(thumbnail ? { thumbnail } : {}),
  };
}

async function readMeta(db: IDBDatabase): Promise<ProjectTemplateMeta[]> {
  const tx = db.transaction(STORE_META, 'readonly');
  const all = await request(tx.objectStore(STORE_META).getAll() as IDBRequest<ProjectTemplateMeta[]>);
  await done(tx);
  return sortItems(all);
}

async function deleteEntry(db: IDBDatabase, id: string): Promise<void> {
  const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
  tx.objectStore(STORE_META).delete(id);
  tx.objectStore(STORE_SNAPSHOTS).delete(id);
  await done(tx);
}

async function writeTemplate(
  db: IDBDatabase,
  file: ProjectFile,
  id: string,
  thumbnail?: string
): Promise<ProjectTemplateMeta> {
  const meta = createTemplateMeta(file, id, thumbnail);
  const current = await readMeta(db);
  const items = sortItems([meta, ...current.filter((item) => item.id !== meta.id)]);
  // Templates are derivative copies (the source project remains intact), so
  // the oldest ones may be evicted beyond the cap.
  const kept = items.slice(0, MAX_PROJECT_TEMPLATES);
  const evicted = items.slice(MAX_PROJECT_TEMPLATES);
  const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
  try {
    tx.objectStore(STORE_META).put(meta);
    tx.objectStore(STORE_SNAPSHOTS).put({ id: meta.id, data: file } satisfies ProjectTemplateSnapshot);
    for (const stale of evicted) {
      tx.objectStore(STORE_META).delete(stale.id);
      tx.objectStore(STORE_SNAPSHOTS).delete(stale.id);
    }
  } catch (error) {
    // A synchronous DataCloneError must not leave the metadata write queued
    // in a transaction that can commit without its matching snapshot.
    tx.abort();
    throw error;
  }
  await done(tx);
  useProjectTemplates.setState({ items: kept, ready: true, error: '' });
  return meta;
}

export function hydrateProjectTemplates(): Promise<void> {
  useProjectTemplates.setState({ loading: true, error: '' });
  return enqueue(async () => {
    try {
      const db = await openDb();
      const items = await readMeta(db);
      useProjectTemplates.setState({ items, loading: false, ready: true, error: '' });
    } catch (error) {
      useProjectTemplates.setState({
        loading: false,
        ready: true,
        error: message(error, 'Project templates are unavailable in this browser'),
      });
    }
  });
}

/** Save a copy of the given project document as a new template on this device. */
export function rememberProjectTemplate(file: ProjectFile, thumbnail?: string): Promise<boolean> {
  if (!file?.project?.uid) return Promise.resolve(false);
  // Snapshot the plain project data before the queue so later edits cannot change it.
  const snapshot = structuredClone(file);
  const id = uid();
  return enqueue(async () => {
    try {
      const db = await openDb();
      await writeTemplate(db, snapshot, id, thumbnail);
      return true;
    } catch (error) {
      useProjectTemplates.setState({ error: message(error, 'Could not save the template') });
      return false;
    }
  });
}

export function getProjectTemplateSnapshot(id: string): Promise<ProjectTemplateSnapshot | null> {
  return enqueue(async () => {
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const snapshot = await request(
        tx.objectStore(STORE_SNAPSHOTS).get(id) as IDBRequest<ProjectTemplateSnapshot | undefined>
      );
      await done(tx);
      return snapshot ?? null;
    } catch {
      return null;
    }
  });
}

export function renameProjectTemplate(id: string, name: string): Promise<boolean> {
  const clean = name.trim().slice(0, 120);
  if (!clean) return Promise.resolve(false);
  return enqueue(async () => {
    try {
      const db = await openDb();
      const tx = db.transaction(STORE_META, 'readonly');
      const existing = await request(
        tx.objectStore(STORE_META).get(id) as IDBRequest<ProjectTemplateMeta | undefined>
      );
      await done(tx);
      if (!existing) return false;
      const renamed = { ...existing, name: clean };
      const writeTx = db.transaction(STORE_META, 'readwrite');
      writeTx.objectStore(STORE_META).put(renamed);
      await done(writeTx);
      const items = useProjectTemplates.getState().items.map((item) => (item.id === id ? renamed : item));
      useProjectTemplates.setState({ items: sortItems(items), error: '', ready: true });
      return true;
    } catch (error) {
      useProjectTemplates.setState({ error: message(error, 'Could not rename the template') });
      return false;
    }
  });
}

export function removeProjectTemplate(id: string): Promise<void> {
  return enqueue(async () => {
    try {
      const db = await openDb();
      await deleteEntry(db, id);
      const items = await readMeta(db);
      useProjectTemplates.setState({ items, error: '', ready: true });
    } catch (error) {
      useProjectTemplates.setState({ error: message(error, 'Could not remove the template') });
    }
  });
}

export function clearProjectTemplates(): Promise<void> {
  return enqueue(async () => {
    try {
      const db = await openDb();
      const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], 'readwrite');
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_SNAPSHOTS).clear();
      await done(tx);
      useProjectTemplates.setState({ items: [], error: '', ready: true });
    } catch (error) {
      useProjectTemplates.setState({ error: message(error, 'Could not clear project templates') });
    }
  });
}
