export type LocalItem = { id: string; name: string; type: string; file: File; installed?: boolean };
function localDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('alpha0-content', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('items', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function localItems(): Promise<LocalItem[]> {
  const db = await localDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction('items').objectStore('items').getAll();
    req.onsuccess = () => {
      db.close();
      resolve(req.result as LocalItem[]);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}
export async function localWrite(item: LocalItem | string) {
  const db = await localDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('items', 'readwrite'),
      store = tx.objectStore('items');
    if (typeof item === 'string') store.delete(item);
    else store.put(item);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
