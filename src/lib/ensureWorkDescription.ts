import { supabase } from "@/integrations/supabase/client";

/**
 * Stellt sicher, dass ein „Was gemacht"-Begriff in der Tabelle work_descriptions
 * existiert. Wenn der Begriff (case-insensitive) noch nicht in der übergebenen
 * Liste vorhanden ist, wird er angelegt und an das Ende sortiert.
 *
 * Gibt den finalen Label-Text zurück (Original-Schreibweise wenn schon vorhanden,
 * sonst der eingegebene Text getrimmt). Fehler werden geschluckt, damit das
 * Speichern des Zeit-Eintrags nicht blockiert wird.
 */
export async function ensureWorkDescription(
  raw: string | null | undefined,
  existing: { id: string; label: string }[],
): Promise<string | null> {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  const match = existing.find(
    (d) => d.label.trim().toLowerCase() === trimmed.toLowerCase(),
  );
  if (match) return match.label;
  try {
    const maxSort = existing.reduce(
      (m, d) => Math.max(m, (d as any).sort_order ?? 0),
      0,
    );
    await supabase
      .from("work_descriptions")
      .insert({ label: trimmed, sort_order: maxSort + 1 });
  } catch {
    /* nicht blockierend */
  }
  return trimmed;
}
