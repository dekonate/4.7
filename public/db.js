const DB_NAME = 'offline-tracker-db';
const DB_VERSION = 1;

export function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'opId', autoIncrement: true });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function runStore(storeName, mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = action(store);

    let result;
    req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || req.error);
  });
}

export const getAllTasks = () => runStore('tasks', 'readonly', s => s.getAll());
export const putTask = (task) => runStore('tasks', 'readwrite', s => s.put(task));
export const deleteTaskLocal = (id) => runStore('tasks', 'readwrite', s => s.delete(id));

export async function replaceAllSyncedTasks(serverTasks) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tasks', 'readwrite');
    const store = tx.objectStore('tasks');
    const req = store.getAll();

    req.onsuccess = () => {
      const local = req.result;

      for (const t of local) {
        if (t.syncStatus === 'pending') continue;
        const server = serverTasks.find(s => s.id === t.id);
        if (!server) {
          store.delete(t.id);
        } else {
          store.put({ ...server, syncStatus: 'synced' });
        }
      }
      for (const s of serverTasks) {
        if (!local.some(l => l.id === s.id)) {
          store.put({ ...s, syncStatus: 'synced' });
        }
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export const enqueueOp = (op) => runStore('outbox', 'readwrite', s => s.add(op));
export const getOutbox = () => runStore('outbox', 'readonly', s => s.getAll());
export const removeOp = (opId) => runStore('outbox', 'readwrite', s => s.delete(opId));
export const updateOp = (op) => runStore('outbox', 'readwrite', s => s.put(op));
