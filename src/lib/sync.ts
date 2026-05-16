// Sync-Engine: Outbox abarbeiten + Stammdaten cachen
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  cacheGet,
  cacheSet,
  onOutboxChanged,
  outboxAll,
  outboxCount,
  outboxRemove,
  outboxUpdate,
  type OutboxOp,
} from "./offlineDb";

let isSyncing = false;
let onlineListenerAttached = false;

// Maximale Fehlversuche pro Operation, bevor sie aus der Outbox entfernt
// wird. Das verhindert, dass kaputte Ops (z.B. FK-Verletzung, gelöschtes
// Projekt) die Outbox dauerhaft blockieren und der Badge ewig "X offen"
// anzeigt.
const MAX_ATTEMPTS = 5;

export type SyncStatus = {
  online: boolean;
  syncing: boolean;
  pending: number;
  lastSync?: number;
  lastError?: string;
};

const statusListeners = new Set<(s: SyncStatus) => void>();
let currentStatus: SyncStatus = {
  online: typeof navigator !== "undefined" ? navigator.onLine : true,
  syncing: false,
  pending: 0,
};

export function getSyncStatus(): SyncStatus {
  return currentStatus;
}

export function onSyncStatus(cb: (s: SyncStatus) => void) {
  statusListeners.add(cb);
  cb(currentStatus);
  return () => {
    statusListeners.delete(cb);
  };
}

function setStatus(patch: Partial<SyncStatus>) {
  currentStatus = { ...currentStatus, ...patch };
  statusListeners.forEach((cb) => cb(currentStatus));
}

async function refreshPendingCount() {
  try {
    const n = await outboxCount();
    if (n !== currentStatus.pending) setStatus({ pending: n });
  } catch {
    // ignore
  }
}

// ---------- Stammdaten-Cache aktualisieren ----------
export async function refreshStaticCache() {
  if (!navigator.onLine) return;
  try {
    const [emp, proj, act, holi, wd] = await Promise.all([
      supabase.from("employees").select("id,name,color,is_admin,weekly_hours,sort_order,active").order("sort_order"),
      supabase.from("projects").select("*").order("projektnummer", { ascending: false }),
      supabase.from("activities").select("*").order("sort_order"),
      supabase.from("holidays").select("*").order("date"),
      supabase.from("work_descriptions").select("*").order("sort_order"),
    ]);
    if (emp.data) await cacheSet("employees", emp.data);
    if (proj.data) await cacheSet("projects", proj.data);
    if (act.data) await cacheSet("activities", act.data);
    if (holi.data) await cacheSet("holidays", holi.data);
    if (wd.data) await cacheSet("work_descriptions", wd.data);
    setStatus({ lastSync: Date.now() });
  } catch (e: any) {
    setStatus({ lastError: e?.message ?? String(e) });
  }
}

export async function getCachedStatic<T = any>(key: string): Promise<T[]> {
  return ((await cacheGet<T[]>(key)) ?? []) as T[];
}

// ---------- Outbox abarbeiten ----------
export async function processOutbox(): Promise<{ ok: number; failed: number; dropped: number }> {
  if (isSyncing) return { ok: 0, failed: 0, dropped: 0 };
  if (!navigator.onLine) return { ok: 0, failed: 0, dropped: 0 };
  isSyncing = true;
  setStatus({ syncing: true });
  let ok = 0;
  let failed = 0;
  let dropped = 0;

  // Map: tempId (lokale UUID des Insert) → echte Server-UUID nach Erfolg.
  // Folge-Updates/Deletes auf dieselbe tempId nutzen die echte ID.
  const tempIdToReal = new Map<string, string>();

  try {
    // Strikt nach Einfüge-Reihenfolge (auto-increment id) abarbeiten, damit
    // Insert vor Update vor Delete für denselben Datensatz läuft.
    const ops = (await outboxAll()).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    setStatus({ pending: ops.length, lastError: undefined });

    for (const op of ops) {
      try {
        // tempId-Auflösung: Wenn diese Op sich auf einen Datensatz bezieht,
        // dessen Insert in dieser Runde gerade durchging, die echte ID
        // einsetzen.
        const resolved = resolveTempIds(op, tempIdToReal);
        const result = await execOp(resolved);
        if (result?.kind === "insert" && resolved.tempId && result.realId) {
          tempIdToReal.set(resolved.tempId, result.realId);
        }
        await outboxRemove(op.id!);
        ok++;
      } catch (e: any) {
        const attempts = op.attempts + 1;
        const lastError = e?.message ?? String(e);
        if (attempts >= MAX_ATTEMPTS) {
          // Aufgeben, damit der "X offen"-Zähler nicht ewig hängenbleibt.
          await outboxRemove(op.id!);
          dropped++;
          // eslint-disable-next-line no-console
          console.warn("[sync] Op nach", attempts, "Versuchen verworfen:", op.table, op.op, lastError);
        } else {
          const updated: OutboxOp = { ...op, attempts, lastError };
          await outboxUpdate(updated);
          setStatus({ lastError });
          failed++;
        }
      }
    }
  } finally {
    const remaining = await outboxCount();
    setStatus({ syncing: false, pending: remaining });
    isSyncing = false;
  }

  if (ok > 0 || dropped > 0) {
    await refreshStaticCache();
    try {
      window.dispatchEvent(
        new CustomEvent("leenen:synced", { detail: { ok, failed, dropped } }),
      );
    } catch {
      // ignore
    }
  }

  if (ok > 0 && failed === 0 && dropped === 0) {
    setStatus({ lastError: undefined });
    toast.success(`${ok} Änderung(en) synchronisiert`);
  } else if (dropped > 0) {
    toast.error(`${dropped} Änderung(en) konnten nicht synchronisiert werden`);
  } else if (failed > 0) {
    toast.error(`${failed} Sync-Fehler – wird automatisch erneut versucht`);
  }

  return { ok, failed, dropped };
}

// Ersetzt rekursiv alle vorkommenden tempIds durch echte Server-UUIDs.
function resolveTempIds(op: OutboxOp, map: Map<string, string>): OutboxOp {
  if (map.size === 0) return op;
  const replaceId = (id: any) => (typeof id === "string" && map.has(id) ? map.get(id)! : id);
  const payload = { ...(op.payload ?? {}) };
  if (payload.id) payload.id = replaceId(payload.id);
  // Foreign-Keys, die ggf. auf gerade erst angelegte Einträge zeigen
  for (const k of ["project_id", "activity_id", "employee_id"]) {
    if (payload[k]) payload[k] = replaceId(payload[k]);
  }
  return { ...op, payload };
}

async function execOp(
  op: OutboxOp,
): Promise<{ kind: "insert"; realId?: string } | { kind: "other" }> {
  if (op.op === "insert") {
    // tempId aus Payload entfernen, Supabase generiert echte UUID
    const { id: _ignore, ...payload } = op.payload ?? {};
    const { data, error } = await (supabase.from(op.table) as any)
      .insert(payload)
      .select("id")
      .single();
    if (error) throw error;
    return { kind: "insert", realId: data?.id };
  } else if (op.op === "update") {
    const { id, ...rest } = op.payload;
    if (!id) throw new Error("Update ohne id");
    const { error } = await (supabase.from(op.table) as any).update(rest).eq("id", id);
    if (error) throw error;
    return { kind: "other" };
  } else if (op.op === "delete") {
    const { id } = op.payload;
    if (!id) throw new Error("Delete ohne id");
    const { error } = await (supabase.from(op.table) as any).delete().eq("id", id);
    if (error) throw error;
    return { kind: "other" };
  }
  return { kind: "other" };
}

// ---------- Auto-Sync ----------
export function initSync() {
  if (onlineListenerAttached) return;
  onlineListenerAttached = true;

  const handleOnline = async () => {
    setStatus({ online: true });
    await processOutbox();
  };
  const handleOffline = () => setStatus({ online: false });

  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);

  // Status sofort aus IndexedDB initialisieren — sonst zeigt der Badge
  // beim App-Start fälschlich "0 offen", obwohl noch alte Ops liegen.
  refreshPendingCount();

  // Auf jede Outbox-Änderung sofort den Pending-Zähler aktualisieren
  // (vorher passierte das nur indirekt über processOutbox).
  onOutboxChanged(() => {
    refreshPendingCount();
  });

  // Beim Sichtbar-Werden des Tabs (z.B. App in den Hintergrund → wieder
  // vorne) sofort syncen, damit Nutzer auf anderen Geräten nicht warten
  // müssen, bis die nächste 60s-Runde durch ist.
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        processOutbox();
      }
    });
  }

  // Initial
  if (navigator.onLine) {
    refreshStaticCache().then(() => processOutbox());
  }

  // Periodischer Sync alle 20s (war 60s — zu lang für Mehrgeräte-Nutzung)
  setInterval(() => {
    if (navigator.onLine) processOutbox();
  }, 20_000);
}
