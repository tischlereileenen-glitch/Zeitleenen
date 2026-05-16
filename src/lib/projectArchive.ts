// Hilfen für die Projekt-Archivierung nach Jahresende.
// Konvention: Projektnummer beginnt mit zwei Ziffern für das Jahr (z.B. "25-123" → 2025).

import { supabase } from "@/integrations/supabase/client";

export type ProjectLike = {
  id: string;
  projektnummer: string;
  archived: boolean;
};

/**
 * Liest die ersten beiden Zeichen der Projektnummer als Jahr (20YY).
 * Liefert null, wenn keine zwei Ziffern am Anfang stehen.
 */
export function projectYearFromNumber(projektnummer: string): number | null {
  if (!projektnummer) return null;
  const m = projektnummer.trim().match(/^(\d{2})/);
  if (!m) return null;
  return 2000 + parseInt(m[1], 10);
}

/**
 * Schlägt die nächste freie Projektnummer im Format "JJNNN" vor (z.B. "26001").
 * - Nimmt die zwei letzten Stellen des aktuellen Jahres als Präfix.
 * - Sucht alle existierenden Projekte mit diesem Präfix, ermittelt die höchste laufende Nummer
 *   und zählt um eins hoch (mindestens 001, dreistellig aufgefüllt).
 * - Wenn noch keins existiert, beginnt sie bei JJ001.
 */
export function nextProjectNumber(
  existing: { projektnummer: string }[],
  reference: Date = new Date(),
): string {
  const yearTwo = String(reference.getFullYear()).slice(-2);
  const re = new RegExp(`^${yearTwo}(\\d{1,})$`);
  let max = 0;
  for (const p of existing) {
    const m = (p.projektnummer || "").trim().match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  const next = max + 1;
  return `${yearTwo}${String(next).padStart(3, "0")}`;
}

/**
 * Liefert die IDs aller Projekte, die nach unserer Konvention
 * archiviert werden sollten (Jahr < aktuelles Jahr) und es noch nicht sind.
 * Standard-Referenzdatum: heute.
 */
export function projectsToAutoArchive(
  projects: ProjectLike[],
  reference: Date = new Date(),
): string[] {
  const currentYear = reference.getFullYear();
  return projects
    .filter((p) => {
      if (p.archived) return false;
      const y = projectYearFromNumber(p.projektnummer);
      return y !== null && y < currentYear;
    })
    .map((p) => p.id);
}

/**
 * Markiert die übergebenen Projekt-IDs als archiviert.
 * Nutzt einen In-Memory-Guard, damit die Aktion pro Session/Page-Load nur einmal ausgeführt wird.
 */
let autoArchiveGuardKey = "";

export async function autoArchiveProjects(projects: ProjectLike[]): Promise<number> {
  const ids = projectsToAutoArchive(projects);
  if (ids.length === 0) return 0;

  // Verhindert, dass das gleiche Set in derselben Session erneut gefeuert wird.
  const key = ids.slice().sort().join(",");
  if (key === autoArchiveGuardKey) return 0;
  autoArchiveGuardKey = key;

  const { error } = await supabase
    .from("projects")
    .update({ archived: true })
    .in("id", ids);

  if (error) {
    // Bei Fehler Guard zurücksetzen, damit ein Retry möglich bleibt.
    autoArchiveGuardKey = "";
    console.error("Auto-Archivierung fehlgeschlagen:", error);
    return 0;
  }
  return ids.length;
}
