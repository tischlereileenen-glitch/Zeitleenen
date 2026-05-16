// Helfer für das spezielle "AWH – Abwesenheit"-Projekt.
// WICHTIG / NICHT ENTFERNEN: AWH ist ein vollwertiger time_entries-Eintrag.
// In der Datenbank bleibt AWH negativ gespeichert.
//
// GOLDENE REGEL (Sichtbarkeit vs. Berechnung):
//  - SICHTBARKEIT: AWH muss in jeder Tabelle (Tag/Monat/Jahr) als eigene
//    Zeile mit seinem Betrag (positiv) angezeigt werden.
//    -> dafür `displayHours` (= Math.abs) verwenden, NUR für einzelne Zellen.
//  - BERECHNUNG/SUMME: AWH zählt mit dem Wert 0 in jede Gesamtsumme.
//    -> dafür `sumHours` verwenden. Dies gilt für Tages-, Monats-,
//       Jahres- und Auswertungssummen.
//
// Niemals einen globalen Filter einbauen, der AWH-Zeilen entfernt.
// Niemals die Anzeige der einzelnen Zeile auf 0 reduzieren.

type ProjectLike = {
  projektnummer?: string | null;
  projektname?: string | null;
  kunde?: string | null;
} | null | undefined;

/** Erkennt das AWH-Projekt zuverlässig anhand der Projektnummer. */
export function isAwhProject(project: ProjectLike): boolean {
  if (!project) return false;
  const nr = (project.projektnummer ?? "").trim().toLowerCase();
  return nr === "awh";
}

/**
 * Wandelt eine vom Benutzer eingegebene (positive) Stundenzahl ggf. in einen
 * negativen Wert um, wenn das gewählte Projekt "AWH – Abwesenheit" ist.
 */
export function applyAwhSign(hours: number, project: ProjectLike): number {
  const abs = Math.abs(hours);
  return isAwhProject(project) ? -abs : abs;
}

/**
 * ANZEIGE-Helper für eine einzelne Zelle/Zeile: AWH wird als positiver
 * Betrag dargestellt (damit die Information sichtbar bleibt).
 * NICHT für Summen verwenden!
 */
export function displayHours(hours: number | string | null | undefined): number {
  return Math.abs(Number(hours ?? 0));
}

/**
 * SUMMEN-Helper: AWH-Stunden zählen mit 0, alles andere normal (positiv).
 * Erkennung primär über `isAwh`-Flag (vom Aufrufer gesetzt) oder über
 * negatives Vorzeichen in der DB als Fallback (AWH wird negativ gespeichert).
 *
 * Beispiel:
 *   const total = entries.reduce(
 *     (s, e) => s + sumHours(e.hours, isAwhProject(e.project)),
 *     0,
 *   );
 */
export function sumHours(
  hours: number | string | null | undefined,
  isAwh?: boolean,
): number {
  const n = Number(hours ?? 0);
  if (isAwh) return 0;
  // Fallback: negative Werte stammen aus AWH-Einträgen → ignorieren.
  if (n < 0) return 0;
  return n;
}
