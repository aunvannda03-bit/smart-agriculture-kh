// A small document-store interface used by the Firebase-mode backend.
// Production: Cloud Firestore (firestoreStore). Tests: an in-memory store with the same behaviour.
// Queries only filter; the backend sorts and limits in code, so no composite Firestore indexes are needed.

export type Data = Record<string, unknown>;
export type Op = '==' | 'in' | 'array-contains';
export type Filter = [field: string, op: Op, value: unknown];
export interface Row { id: string; data: Data }
export type Write =
  | { type: 'set'; path: string; data: Data; merge?: boolean }
  | { type: 'update'; path: string; data: Data }
  | { type: 'delete'; path: string };

export interface Store {
  get(path: string): Promise<Data | null>;
  query(collection: string, filters?: Filter[]): Promise<Row[]>;
  /** New random document ID in `collection` (not yet written). */
  newId(collection: string): string;
  /** All writes succeed or none do. */
  commit(writes: Write[]): Promise<void>;
}

const matches = (d: Data, [f, op, v]: Filter) =>
  op === '==' ? d[f] === v
  : op === 'in' ? (v as unknown[]).includes(d[f])
  : Array.isArray(d[f]) && (d[f] as unknown[]).includes(v);

/** In-memory store for tests and previews. Paths are "collection/id[/sub/id...]". */
export function memoryStore(seed: Record<string, Data> = {}): Store & { dump(): Record<string, Data> } {
  const docs = new Map<string, Data>(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  let n = 0;
  return {
    async get(path) { const d = docs.get(path); return d ? structuredClone(d) : null; },
    async query(collection, filters = []) {
      const depth = collection.split('/').length + 1;
      const out: Row[] = [];
      for (const [path, data] of docs) {
        if (!path.startsWith(`${collection}/`) || path.split('/').length !== depth) continue;
        if (filters.every((f) => matches(data, f))) out.push({ id: path.split('/').pop()!, data: structuredClone(data) });
      }
      return out;
    },
    newId: () => `id${String(++n).padStart(6, '0')}${Math.random().toString(36).slice(2, 8)}`,
    async commit(writes) {
      for (const w of writes) if (w.type === 'update' && !docs.has(w.path)) throw Object.assign(new Error('not-found'), { code: 'not-found' });
      for (const w of writes) {
        if (w.type === 'delete') docs.delete(w.path);
        else if (w.type === 'set') docs.set(w.path, structuredClone(w.merge ? { ...docs.get(w.path), ...w.data } : w.data));
        else docs.set(w.path, { ...docs.get(w.path), ...structuredClone(w.data) });
      }
    },
    dump: () => Object.fromEntries(docs),
  };
}

/** Cloud Firestore implementation (Firebase JS SDK, loaded lazily). */
export async function firestoreStore(): Promise<Store> {
  const fs = await import('firebase/firestore');
  const { firebaseApp } = await import('../firebase');
  const app = await firebaseApp();
  // Offline cache: farmers keep working without signal; writes sync when the phone reconnects.
  let db: import('firebase/firestore').Firestore;
  try {
    db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch {
    db = fs.getFirestore(app);
  }
  const clean = (d: Data) => JSON.parse(JSON.stringify(d)) as Data; // drops undefined
  return {
    async get(path) {
      const s = await fs.getDoc(fs.doc(db, path));
      return s.exists() ? (s.data() as Data) : null;
    },
    async query(collection, filters = []) {
      const q = fs.query(fs.collection(db, collection), ...filters.map(([f, op, v]) => fs.where(f, op, v)));
      return (await fs.getDocs(q)).docs.map((d) => ({ id: d.id, data: d.data() as Data }));
    },
    newId: (collection) => fs.doc(fs.collection(db, collection)).id,
    async commit(writes) {
      const b = fs.writeBatch(db);
      for (const w of writes) {
        const ref = fs.doc(db, w.path);
        if (w.type === 'delete') b.delete(ref);
        else if (w.type === 'set') b.set(ref, clean(w.data), { merge: !!w.merge });
        else b.update(ref, clean(w.data));
      }
      // Offline, Firestore keeps the writes on the phone and only confirms once it is back online:
      // wait a few seconds for the server, then carry on (the local cache already has the change).
      const done = b.commit();
      const queued = await Promise.race([done.then(() => false), new Promise<boolean>((r) => setTimeout(() => r(true), 6000))]);
      if (queued) done.catch((e) => console.warn('[sync] write rejected after reconnecting', e));
    },
  };
}
