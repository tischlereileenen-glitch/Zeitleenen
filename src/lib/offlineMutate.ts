// Offline-fähige Schreibhilfen: erst lokal, dann Sync
import { supabase } from "@/integrations/supabase/client";
import { outboxAdd, outboxAll, outboxRemove, outboxUpdate, tempUuid } from "./offlineDb";
import { processOutbox } from "./sync";

type Table = "time_entries" | "vacation_entries" | "projects";

async function patchQueuedInsert<T extends Record<string, any>>(table: Table, id: string, patch: T) {
  const ops = await outboxAll();
  const queuedInsert = ops.find(
    (op) => op.table === table
      && op.op === "insert"
      && (op.tempId === id || op.payload?.id === id),
  );
  if (!queuedInsert) return false;
  await outboxUpdate({
    ...queuedInsert,
    payload: { ...(queuedInsert.payload ?? {}), ...patch },
  });
  return true;
}

async function removeQueuedInsert(table: Table, id: string) {
  const ops = await outboxAll();
  const queuedInsert = ops.find(
    (op) => op.table === table
      && op.op === "insert"
      && (op.tempId === id || op.payload?.id === id),
  );
  if (!queuedInsert?.id) return false;
  await outboxRemove(queuedInsert.id);
  return true;
}

/**
 * Insert mit Offline-Fallback.
 * Online → direkt zu Supabase, gibt den Server-Datensatz zurück.
 * Offline → in Outbox + lokale UUID, gibt Payload mit tempId zurück.
 */
export async function offlineInsert<T extends Record<string, any>>(
  table: Table,
  payload: T,
): Promise<{ data: T & { id: string }; queued: boolean }> {
  if (navigator.onLine) {
    try {
      const { data, error } = await (supabase.from(table) as any)
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      return { data, queued: false };
    } catch (e) {
      // Falls Online-Insert fehlschlägt (z.B. flackernder Empfang), in Outbox
    }
  }
  const tempId = tempUuid();
  const withId = { id: tempId, ...payload } as T & { id: string };
  await outboxAdd({ table, op: "insert", payload: withId, tempId });
  return { data: withId, queued: true };
}

export async function offlineDelete(table: Table, id: string): Promise<{ queued: boolean }> {
  if (await removeQueuedInsert(table, id)) return { queued: true };

  if (navigator.onLine) {
    try {
      const { error } = await (supabase.from(table) as any).delete().eq("id", id);
      if (error) throw error;
      return { queued: false };
    } catch {
      // fallback
    }
  }
  await outboxAdd({ table, op: "delete", payload: { id } });
  return { queued: true };
}

export async function offlineUpdate<T extends Record<string, any>>(
  table: Table,
  id: string,
  patch: T,
): Promise<{ queued: boolean }> {
  if (await patchQueuedInsert(table, id, patch)) return { queued: true };

  if (navigator.onLine) {
    try {
      const { error } = await (supabase.from(table) as any).update(patch).eq("id", id);
      if (error) throw error;
      return { queued: false };
    } catch {
      // fallback
    }
  }
  await outboxAdd({ table, op: "update", payload: { id, ...patch } });
  return { queued: true };
}

/** Manuell synchronisieren (für Sync-Button). */
export async function syncNow() {
  return processOutbox();
}
