// The last project of each tool, kept in this browser so that closing the page does not lose it. It never leaves the
// device. Every function rejects when the browser keeps nothing: private windows, or no room left.

export interface Kept { project: Blob; at: number }

const STORE = 'projects';

function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => {
    const opening = indexedDB.open('amoeba-projects', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onerror = () => fail(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      const end = (settle: () => void) => () => {
        db.close();
        settle();
      };
      transaction.oncomplete = end(() => ok(request.result));
      transaction.onerror = transaction.onabort = end(() => fail(transaction.error));
    };
  });
}

export const keep = (tool: string, project: Blob, at: number): Promise<unknown> => withStore('readwrite', (store) => store.put({ project, at } satisfies Kept, tool));
export const kept = (tool: string): Promise<Kept | undefined> => withStore<Kept | undefined>('readonly', (store) => store.get(tool));
export const forget = (tool: string): Promise<unknown> => withStore('readwrite', (store) => store.delete(tool));
