// Gemeinsame Aggregations-Logik für AWH-Stunden (Abwesenheit).
// Wird sowohl in der Tagestabelle (Monat.tsx) als auch indirekt in der
// Jahrestabelle verwendet. Stunden sind in der DB NEGATIV gespeichert,
// werden für die Anzeige aber stets als Math.abs aufaddiert.
//
// WICHTIG: Diese Funktion ist Bestandteil eines Integrationstests, der
// sicherstellt, dass AWH zwischen Tages- und Jahrestabelle konsistent ist.
// Nicht entfernen.

export type AwhProjectLike = { id: string; projektnummer?: string | null };
export type AwhEntryLike = { date: string; hours: number | string; project_id?: string | null };

export function getAwhProjectIds(projects: AwhProjectLike[]): Set<string> {
  return new Set(
    projects
      .filter((p) => (p.projektnummer ?? "").trim().toLowerCase() === "awh")
      .map((p) => p.id),
  );
}

/** Aggregiert AWH-Stunden pro Tag (immer positiv). */
export function aggregateAwhByDay(
  entries: AwhEntryLike[],
  projects: AwhProjectLike[],
): Record<string, number> {
  const awhIds = getAwhProjectIds(projects);
  const map: Record<string, number> = {};
  for (const e of entries) {
    if (!e.project_id || !awhIds.has(e.project_id)) continue;
    map[e.date] = (map[e.date] ?? 0) + Math.abs(Number(e.hours));
  }
  return map;
}
