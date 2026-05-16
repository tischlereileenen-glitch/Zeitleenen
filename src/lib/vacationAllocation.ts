/**
 * Verrechnungs-Logik für Urlaubstage gegen drei Töpfe:
 *
 *   1. Überstunden Vorjahr (in Stunden)   ─┐
 *   2. Resturlaub Vorjahr  (in Tagen)     ├─ in dieser Reihenfolge "verbrauchen"
 *   3. Jahresurlaub        (in Tagen)     ─┘
 *
 * Pro genommenem Urlaubstag wird der Soll-Stundenwert des konkreten
 * Wochentags zugrunde gelegt (Mo–Do = 8,5 h, Fr = 6 h, anteilig bei
 * Teilzeit / halbem Tag / Feiertag-Faktor).
 *
 * Die Funktion läuft chronologisch: zuerst der früheste Urlaubstag des
 * Jahres → der bekommt die Überstunden zugewiesen, danach der nächste
 * usw. Nur reine "urlaub"-Einträge werden gegen die Töpfe gerechnet —
 * Krank/Sonderurlaub/Schule bleiben außen vor.
 */
import { eachDayOfInterval, format, getDay, parseISO } from "date-fns";
import { applyHolidayFactor, getDailyTargetHours } from "./workSchedule";

export type VacationLike = {
  start_date: string;
  end_date: string;
  type: string;
  half_day: boolean;
};

export type AllocationInput = {
  /** Vacation-Einträge des Mitarbeiters (alle Typen — wir filtern auf "urlaub"). */
  vacations: VacationLike[];
  /** Feiertage des Jahres (ISO-Datum → factor 0..1). */
  holidayFactorByIso: Map<string, number>;
  /** Vertragliche Wochenstunden (für Teilzeit-Skalierung). */
  weeklyHours: number;
  /** Stunden im "Überstunden Vorjahr"-Topf. */
  overtimeCarryoverHours: number;
  /** Tage im "Resturlaub Vorjahr"-Topf. */
  restCarryoverDays: number;
  /** Tage im "Jahresurlaub"-Topf. */
  yearlyVacationDays: number;
  /** Jahr, auf das beschränkt wird (Tage außerhalb werden ignoriert). */
  year: number;
  /**
   * Stunden, die der Mitarbeiter als Reserve im Überstundenkonto behalten
   * möchte (0..60). Werden NICHT für Urlaubs-Verrechnung herangezogen.
   * Optional, Default 0.
   */
  overtimeReserveHours?: number;
};

export type AllocationResult = {
  /** Genommene Urlaubstage gesamt im Jahr (anteilig, halbe Tage = 0,5). */
  takenDays: number;
  /** Stunden aus dem Überstunden-Vorjahr-Topf, die verbraucht wurden. */
  usedOvertimeHours: number;
  /** Tage aus dem Resturlaub-Vorjahr-Topf, die verbraucht wurden. */
  usedRestDays: number;
  /** Tage aus dem Jahresurlaub-Topf, die verbraucht wurden. */
  usedYearlyDays: number;
  /** Verbleibende Stunden im Überstunden-Vorjahr-Topf. */
  remainingOvertimeHours: number;
  /** Verbleibende Tage im Resturlaub-Vorjahr-Topf. */
  remainingRestDays: number;
  /** Verbleibende Tage im Jahresurlaub-Topf. */
  remainingYearlyDays: number;
};

/**
 * Hilfsfunktion: pro Datum eines "urlaub"-Eintrags den anteiligen Tageswert
 * (in "Tagen") und die zugehörigen Soll-Stunden ermitteln.
 *
 * Liefert eine Liste { iso, dayShare, hourShare } chronologisch sortiert,
 * begrenzt auf das angegebene Jahr.
 */
function expandVacationDays(
  vacations: VacationLike[],
  holidayFactorByIso: Map<string, number>,
  weeklyHours: number,
  year: number,
): { iso: string; dayShare: number; hourShare: number }[] {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const out: { iso: string; dayShare: number; hourShare: number }[] = [];

  for (const v of vacations) {
    if (v.type !== "urlaub") continue;

    let s = v.start_date;
    let e = v.end_date;
    if (e < yearStart || s > yearEnd) continue;
    if (s < yearStart) s = yearStart;
    if (e > yearEnd) e = yearEnd;

    const days = eachDayOfInterval({ start: parseISO(s), end: parseISO(e) });
    for (const d of days) {
      const dow = getDay(d);
      // Wochenenden zählen nicht
      if (dow === 0 || dow === 6) continue;
      const iso = format(d, "yyyy-MM-dd");
      const holFactor = holidayFactorByIso.get(iso);
      // Ganzer Feiertag → kein Urlaubstag verbraucht
      if (holFactor !== undefined && holFactor >= 1) continue;

      const baseTarget = getDailyTargetHours(dow, weeklyHours);
      // Tagessoll nach Feiertagsfaktor
      const dayTargetHours = holFactor !== undefined
        ? applyHolidayFactor(baseTarget, holFactor)
        : baseTarget;
      // Anteil "Tag": ganzer (1) oder halber (0,5), bei halbem Feiertag (0,5)
      let dayShare = holFactor !== undefined ? 1 - holFactor : 1;
      let hourShare = dayTargetHours;

      if (v.half_day) {
        // Halber Urlaubstag bei Mehrtagseintrag würde keinen Sinn machen,
        // aber wir folgen der bestehenden countWorkdays-Konvention:
        // halb_day cap = 0,5 für den GESAMTEN Eintrag. Wir geben hier nur den
        // ersten qualifizierten Tag mit 0,5 zurück.
        dayShare = Math.min(dayShare, 0.5);
        hourShare = hourShare * 0.5;
        out.push({ iso, dayShare, hourShare });
        // Bei half_day: nur 1 Tagesanteil, dann nächster Eintrag
        break;
      }

      out.push({ iso, dayShare, hourShare });
    }
  }

  // Chronologisch sortieren — wichtig für die "ersten Tage zuerst"-Regel
  out.sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0));
  return out;
}

export function allocateVacation(input: AllocationInput): AllocationResult {
  const expanded = expandVacationDays(
    input.vacations,
    input.holidayFactorByIso,
    input.weeklyHours,
    input.year,
  );

  let remOvertime = Math.max(0, Number(input.overtimeCarryoverHours) || 0);
  let remRest = Math.max(0, Number(input.restCarryoverDays) || 0);
  let remYearly = Math.max(0, Number(input.yearlyVacationDays) || 0);
  // Reserve auf 0..60 begrenzen und nur bis zum tatsächlich vorhandenen
  // Bestand wirksam (nie mehr "blockieren" als überhaupt da ist).
  const reserveRequested = Math.max(0, Math.min(60, Number(input.overtimeReserveHours) || 0));
  const reserve = Math.min(reserveRequested, remOvertime);
  const startOvertime = remOvertime;
  const startRest = remRest;
  const startYearly = remYearly;

  let taken = 0;

  for (const day of expanded) {
    taken += day.dayShare;

    // 1. Überstunden Vorjahr: nur verbrauchen, wenn die kompletten
    //    Sollstunden des Tages aus dem Topf gedeckt sind UND ohne die
    //    festgelegte Reserve anzutasten.
    const overtimeAvailable = remOvertime - reserve;
    if (day.hourShare > 0 && overtimeAvailable + 1e-9 >= day.hourShare) {
      remOvertime -= day.hourShare;
      continue;
    }

    // 2. Resturlaub Vorjahr
    if (remRest + 1e-9 >= day.dayShare) {
      remRest -= day.dayShare;
      continue;
    }

    // 3. Jahresurlaub (kann auch ins Negative gehen → "über Soll")
    remYearly -= day.dayShare;
  }

  return {
    takenDays: round2(taken),
    usedOvertimeHours: round2(startOvertime - remOvertime),
    usedRestDays: round2(startRest - remRest),
    usedYearlyDays: round2(startYearly - remYearly),
    remainingOvertimeHours: round2(remOvertime),
    remainingRestDays: round2(remRest),
    remainingYearlyDays: round2(remYearly),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
