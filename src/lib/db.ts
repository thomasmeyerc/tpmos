import type { Item, LogEntry, Note } from './types';

export interface Rows {
  items?: Item[];
  logs?: LogEntry[];
  notes?: Note[];
}

export interface Loaded {
  items: Item[];
  logs: LogEntry[];
  notes: Note[];
  meta: Record<string, unknown>;
}

/** Where a device keeps its own copy of the data. */
export interface Persistence {
  /** False when data lives only in memory and is lost when the app closes. */
  readonly durable: boolean;
  loadAll(): Promise<Loaded>;
  put(rows: Rows): Promise<void>;
  setMeta(key: string, value: unknown): Promise<void>;
}

export class MemoryPersistence implements Persistence {
  readonly durable = false;
  items = new Map<string, Item>();
  logs = new Map<string, LogEntry>();
  notes = new Map<string, Note>();
  meta: Record<string, unknown> = {};

  async loadAll(): Promise<Loaded> {
    return {
      items: [...this.items.values()],
      logs: [...this.logs.values()],
      notes: [...this.notes.values()],
      meta: { ...this.meta },
    };
  }
  async put(rows: Rows) {
    for (const i of rows.items ?? []) this.items.set(i.id, i);
    for (const l of rows.logs ?? []) this.logs.set(l.id, l);
    for (const n of rows.notes ?? []) this.notes.set(n.id, n);
  }
  async setMeta(key: string, value: unknown) {
    this.meta[key] = value;
  }
}

/** Kept from the app's first name, so data entered before the rename is still found. */
const DB_NAME = 'workos';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export class IdbPersistence implements Persistence {
  readonly durable = true;
  private db: Promise<IDBDatabase>;

  constructor() {
    this.db = new Promise((resolve, reject) => {
      // Version 2 added notes. Each store is created only if missing, so older copies upgrade.
      const open = indexedDB.open(DB_NAME, 2);
      open.onupgradeneeded = () => {
        const db = open.result;
        for (const name of ['items', 'logs', 'notes']) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }

  async loadAll(): Promise<Loaded> {
    const db = await this.db;
    const tx = db.transaction(['items', 'logs', 'notes', 'meta'], 'readonly');
    const metaStore = tx.objectStore('meta');
    const [items, logs, notes, keys, values] = await Promise.all([
      request(tx.objectStore('items').getAll() as IDBRequest<Item[]>),
      request(tx.objectStore('logs').getAll() as IDBRequest<LogEntry[]>),
      request(tx.objectStore('notes').getAll() as IDBRequest<Note[]>),
      request(metaStore.getAllKeys()),
      request(metaStore.getAll()),
    ]);
    const meta: Record<string, unknown> = {};
    keys.forEach((k, i) => (meta[String(k)] = values[i]));
    return { items, logs, notes, meta };
  }

  async put(rows: Rows) {
    const db = await this.db;
    const tx = db.transaction(['items', 'logs', 'notes'], 'readwrite');
    for (const i of rows.items ?? []) tx.objectStore('items').put(i);
    for (const l of rows.logs ?? []) tx.objectStore('logs').put(l);
    for (const n of rows.notes ?? []) tx.objectStore('notes').put(n);
    await done(tx);
  }

  async setMeta(key: string, value: unknown) {
    const db = await this.db;
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put(value, key);
    await done(tx);
  }
}

export function defaultPersistence(): Persistence {
  try {
    if (typeof indexedDB !== 'undefined') return new IdbPersistence();
  } catch {
    // Storage is blocked (some private windows). Fall through to memory.
  }
  return new MemoryPersistence();
}
