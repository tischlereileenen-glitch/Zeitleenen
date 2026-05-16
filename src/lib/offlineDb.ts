// IndexedDB-Wrapper für Offline-Cache + Outbox
import { openDB, type IDBPDatabase } from "idb";

export type OutboxOp = {
  id?: number;
  table: "time_entries" | "vacation_entries" | "projects";
  op: "insert" | "update" | "delete";
  payload: any; // für insert/update: Datensatz; für delete: { id }
  tempId?: string; // für insert: lokal generierte UUID, damit UI sofort anzeigt
  createdAt: number;
  attempts: number;
  lastError?: string;
};

const DB_NAME = "leenen-offline";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        // Cache-Stores für Read-Daten
        if (!db.objectStoreNames.contains("cache")) {
          db.createObjectStore("cache"); // key: string, value: any
        }
        if (!db.objectStoreNames.contains("outbox")) {
          db.createObjectStore("outbox", { keyPath: "id", autoIncrement: true });
        }
      },
    });
  }
  return dbPromise;
}

// ---------- Cache ----------
export async function cacheSet(key: string, value: any) {
  const db = await getDb();
  await db.put("cache", value, key);
}

export async function cacheGet<T = any>(key: string): Promise<T | undefined> {
  const db = await getDb();
  return db.get("cache", key);
}

// ---------- Outbox ----------
export async function outboxAdd(op: Omit<OutboxOp, "id" | "createdAt" | "attempts">) {
  const db = await getDb();
  const full: OutboxOp = {
    ...op,
    createdAt: Date.now(),
    attempts: 0,
  };
  await db.add("outbox", full);
  notifyOutboxChanged();
}

export async function outboxAll(): Promise<OutboxOp[]> {
  const db = await getDb();
  return db.getAll("outbox");
}

export async function outboxRemove(id: number) {
  const db = await getDb();
  await db.delete("outbox", id);
  notifyOutboxChanged();
}

export async function outboxUpdate(op: OutboxOp) {
  const db = await getDb();
  await db.put("outbox", op);
  notifyOutboxChanged();
}

export async function outboxCount(): Promise<number> {
  const db = await getDb();
  return db.count("outbox");
}

// ---------- Event-System ----------
const listeners = new Set<() => void>();
export function onOutboxChanged(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
function notifyOutboxChanged() {
  listeners.forEach((cb) => cb());
}

// UUID-Generator für temporäre IDs (Browser-nativ)
export function tempUuid(): string {
  return crypto.randomUUID();
}
