/**
 * Rechtssichere Soll-Stunden-Berechnung für Tischlerei Leenen.
 *
 * Vereinbarte Wochenarbeitszeit (Vollzeit = 40h):
 *   Montag    8,5 h
 *   Dienstag  8,5 h
 *   Mittwoch  8,5 h
 *   Donnerstag 8,5 h
 *   Freitag   6,0 h
 *   Samstag   0
 *   Sonntag   0
 *
 * Abweichende vertragliche Wochenstunden (z.B. Teilzeit) werden
 * proportional zu diesem Muster skaliert.
 *
 * Feiertage reduzieren das Tagessoll entsprechend ihres Faktors
 * (1.0 = ganzer Tag frei, 0.5 = halber Tag frei).
 *
 * Urlaub und Krankheit reduzieren das Soll NICHT — stattdessen
 * werden die für diesen Tag geplanten Stunden als geleistete
 * Arbeitszeit gutgeschrieben (siehe getDailyTargetHours + Logik
 * in Monat.tsx / Ueberstunden.tsx).
 */

// Vollzeit-Wochenmuster: getDay() liefert 0=So, 1=Mo, ..., 6=Sa
// Index entspricht getDay()-Wert.
const FULLTIME_PATTERN: readonly number[] = [
  0,    // So
  8.5,  // Mo
  8.5,  // Di
  8.5,  // Mi
  8.5,  // Do
  6.0,  // Fr
  0,    // Sa
];

const FULLTIME_WEEKLY = 40;

/**
 * Liefert die vertraglich vorgesehenen Sollstunden für einen Wochentag.
 * Skaliert proportional, falls weeklyHours von 40 abweicht.
 *
 * @param dayOfWeek  Ergebnis von date-fns getDay() — 0=So ... 6=Sa
 * @param weeklyHours Vertragliche Wochenstunden des Mitarbeiters
 */
export function getDailyTargetHours(dayOfWeek: number, weeklyHours: number): number {
  const base = FULLTIME_PATTERN[dayOfWeek] ?? 0;
  if (weeklyHours === FULLTIME_WEEKLY) return base;
  return base * (weeklyHours / FULLTIME_WEEKLY);
}

/**
 * Wendet einen Feiertags-Faktor auf das Tagessoll an.
 * factor = 1.0 → Tag komplett frei (Soll = 0)
 * factor = 0.5 → halber Feiertag (Soll halbiert)
 * factor = 0   → kein Feiertag (Soll bleibt)
 */
export function applyHolidayFactor(target: number, holidayFactor: number): number {
  return target * Math.max(0, 1 - holidayFactor);
}

/** Anzeigename für Tagesplan, z.B. für Erklärungstexte. */
export const WEEKLY_SCHEDULE_LABEL = "Mo–Do je 8,5 h · Fr 6,0 h (= 40 h/Woche)";

// ---------------------------------------------------------------------------
// Lohn-Typ-Logik (Vollzeit vs. Monatsstunden / Minijob / Teilzeit)
// ---------------------------------------------------------------------------
//
// Vollzeit ('vollzeit'): Festes Tages-Soll laut FULLTIME_PATTERN, skaliert
//   auf vertragliche Wochenstunden. Urlaub/Krank werden mit Tagessoll
//   gutgeschrieben. Feiertage reduzieren das Tagessoll. Überstunden täglich.
//
// Monatlich ('monatlich'): KEIN festes Tages-Soll — die Mitarbeiter (z.B.
//   Minijob, flexible Teilzeit) tragen ihre Stunden frei ein, wenn sie da
//   sind. Soll wird NUR auf Monatsbasis verglichen: Monats-Ist vs. die in
//   Stammdaten hinterlegten Monatsstunden. Urlaub/Krank werden mit
//   monthly_hours / arbeitstage_des_monats anteilig gutgeschrieben.

export type SalaryType = "vollzeit" | "monatlich";

export type EmployeeScheduleInfo = {
  salary_type?: SalaryType | string | null;
  weekly_hours?: number | null;
  monthly_hours?: number | null;
};

export function getSalaryType(emp: EmployeeScheduleInfo | null | undefined): SalaryType {
  return emp?.salary_type === "monatlich" ? "monatlich" : "vollzeit";
}

/**
 * Anzahl regulärer Arbeitstage (Mo–Fr) in einem Datums-Array,
 * abzüglich ganzer Feiertage. Halbe Feiertage zählen als 0,5.
 *
 * Wird genutzt, um bei Monatslohn das Tagessoll für Urlaub/Krank
 * zu berechnen: monthly_hours / arbeitstage.
 */
export function countWorkdays(
  days: Date[],
  holidayFactorByIso: Map<string, number>,
  isoFormatter: (d: Date) => string,
): number {
  let count = 0;
  for (const d of days) {
    const dow = d.getDay();
    // Mo–Fr (1–5) zählen als Arbeitstage
    if (dow === 0 || dow === 6) continue;
    const f = holidayFactorByIso.get(isoFormatter(d)) ?? 0;
    if (f >= 1) continue; // ganzer Feiertag → kein Arbeitstag
    count += f === 0 ? 1 : (1 - f); // halber Feiertag → 0,5
  }
  return count;
}
