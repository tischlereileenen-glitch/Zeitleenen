/**
 * Vollautomatische Jahresend-Übernahme von Resturlaub und Überstunden.
 *
 * Läuft beim ersten Aufruf der Urlaubsseite im neuen Jahr und überträgt
 * für jedes Mitarbeiter+Vorjahr-Paar:
 *
 *   - Übrigen Resturlaub Vorjahr (nach Verrechnung)
 *   - Übrige Überstunden Vorjahr (nach Verrechnung) + Überstundensaldo
 *     des laufenden (= des Vorjahres bezogen auf das neue Jahr) Jahres
 *
 * → in das `employee_balances`-Konto des neuen Jahres
 *   (vacation_days_carryover + overtime_carryover).
 *
 * Markierung in `settings`-Tabelle, damit nichts doppelt gemacht wird:
 *   key = "year_rollover_done_<jahr>"  ("jahr" = das NEUE Jahr)
 *   value = ISO-Timestamp
 */
import { supabase } from "@/integrations/supabase/client";
import { eachDayOfInterval, endOfYear, format, getDay, getMonth, parseISO, startOfYear } from "date-fns";
import { applyHolidayFactor, getDailyTargetHours, getSalaryType, countWorkdays } from "./workSchedule";
import { allocateVacation } from "./vacationAllocation";
import { startOfMonth as startOfMonthFn, endOfMonth as endOfMonthFn } from "date-fns";
import { sumHours } from "./awh";

const ROLLOVER_SETTINGS_KEY_PREFIX = "year_rollover_done_";

let rolloverPromise: Promise<void> | null = null;

/**
 * Idempotent: prüft, ob für das aktuelle Kalenderjahr bereits ein
 * Rollover stattgefunden hat. Wenn nicht, wird er ausgeführt.
 *
 * Mehrfachaufrufe innerhalb derselben Session werden zusammengelegt.
 */
export function ensureYearRollover(): Promise<void> {
  if (rolloverPromise) return rolloverPromise;
  rolloverPromise = runYearRollover().catch((e) => {
    // Fehler nicht eskalieren — die App soll weiterlaufen
    console.warn("[year-rollover] failed:", e);
  }).finally(() => {
    // Nach Abschluss freigeben, damit ein erneuter Aufruf in der nächsten
    // Session (z.B. nach Reload an einem späteren Tag) wieder prüft.
    setTimeout(() => { rolloverPromise = null; }, 30_000);
  });
  return rolloverPromise;
}

async function runYearRollover(): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;

  const currentYear = new Date().getFullYear();
  const previousYear = currentYear - 1;
  const settingsKey = `${ROLLOVER_SETTINGS_KEY_PREFIX}${currentYear}`;

  // 1. Bereits gelaufen?
  const { data: existing } = await supabase
    .from("settings")
    .select("value")
    .eq("key", settingsKey)
    .maybeSingle();
  if (existing?.value) return;

  // 2. Stammdaten für die Rollover-Berechnung laden
  const ys = `${previousYear}-01-01`;
  const ye = `${previousYear}-12-31`;
  const [empRes, holRes, vacRes, balRes, entRes] = await Promise.all([
    supabase.from("employees").select("id,weekly_hours,salary_type,monthly_hours,active"),
    supabase.from("holidays").select("date,factor").gte("date", ys).lte("date", ye),
    supabase.from("vacation_entries").select("employee_id,start_date,end_date,type,half_day")
      .or(`and(start_date.lte.${ye},end_date.gte.${ys})`),
    supabase.from("employee_balances").select("*").in("year", [previousYear, currentYear]),
    supabase.from("time_entries").select("employee_id,date,hours").gte("date", ys).lte("date", ye),
  ]);

  if (empRes.error || holRes.error || vacRes.error || balRes.error || entRes.error) {
    throw new Error("Rollover: Datenabruf fehlgeschlagen");
  }

  const employees = empRes.data ?? [];
  const holidays = holRes.data ?? [];
  const vacations = vacRes.data ?? [];
  const balances = balRes.data ?? [];
  const entries = entRes.data ?? [];

  const holMap = new Map<string, number>(
    holidays.map((h: any) => [h.date as string, Number(h.factor)]),
  );

  // Pro Mitarbeiter: neue Übertragswerte berechnen und ins neue Jahr schreiben
  for (const emp of employees) {
    const empVacs = vacations.filter((v: any) => v.employee_id === emp.id);
    const empEntries = entries.filter((e: any) => e.employee_id === emp.id);
    const prevBal = balances.find(
      (b: any) => b.employee_id === emp.id && b.year === previousYear,
    );
    const newBal = balances.find(
      (b: any) => b.employee_id === emp.id && b.year === currentYear,
    );

    const overtimeStart = Number(prevBal?.overtime_carryover ?? 0);
    const restStart = Number(prevBal?.vacation_days_carryover ?? 0);
    const yearlyStart = Number(prevBal?.vacation_days_year ?? 30);
    const overtimeReserve = Number((prevBal as any)?.overtime_reserve_hours ?? 0);

    // a) Verrechnung der Vorjahres-Urlaube → übrige Töpfe
    const alloc = allocateVacation({
      vacations: empVacs as any,
      holidayFactorByIso: holMap,
      weeklyHours: Number(emp.weekly_hours) || 40,
      overtimeCarryoverHours: overtimeStart,
      restCarryoverDays: restStart,
      yearlyVacationDays: yearlyStart,
      overtimeReserveHours: overtimeReserve,
      year: previousYear,
    });

    // b) Überstundensaldo des Vorjahres berechnen
    const overtimeBalance = computeYearOvertimeBalance({
      employee: emp,
      entries: empEntries,
      vacations: empVacs,
      holidayFactorByIso: holMap,
      year: previousYear,
    });

    // c) Neue Übertragswerte
    //    - Resturlaub Vorjahr (neues Jahr) = übriger Resturlaub-VJ + übriger Jahresurlaub
    //    - Überstunden Vorjahr (neues Jahr) = übrige Überstunden-VJ + Überstundensaldo VJ
    const newRestCarryover = round2(alloc.remainingRestDays + alloc.remainingYearlyDays);
    const newOvertimeCarryover = round2(alloc.remainingOvertimeHours + overtimeBalance);

    if (newBal?.id) {
      // Vorhandenes neues Jahr: nur die Carryover-Felder updaten,
      // den Jahresurlaub des neuen Jahres NICHT überschreiben.
      await supabase
        .from("employee_balances")
        .update({
          vacation_days_carryover: newRestCarryover,
          overtime_carryover: newOvertimeCarryover,
        } as any)
        .eq("id", newBal.id);
    } else {
      await supabase.from("employee_balances").insert({
        employee_id: emp.id,
        year: currentYear,
        // Jahresurlaub-Default = der vom Vorjahr (oder 30)
        vacation_days_year: yearlyStart > 0 ? yearlyStart : 30,
        vacation_days_carryover: newRestCarryover,
        overtime_carryover: newOvertimeCarryover,
      } as any);
    }
  }

  // 3. Markierung setzen, damit nichts doppelt läuft
  await supabase
    .from("settings")
    .upsert({ key: settingsKey, value: new Date().toISOString() } as any, { onConflict: "key" });
}

// ---------------------------------------------------------------------------
// Überstundensaldo eines kompletten Jahres berechnen
// (gleiche Logik wie in src/pages/Ueberstunden.tsx — hier dupliziert, damit
//  der Rollover ohne UI-Komponenten funktioniert)
// ---------------------------------------------------------------------------

type OvertimeInput = {
  employee: any;
  entries: { date: string; hours: number }[];
  vacations: { start_date: string; end_date: string; type: string; half_day: boolean }[];
  holidayFactorByIso: Map<string, number>;
  year: number;
};

export function computeYearOvertimeBalance(input: OvertimeInput): number {
  const { employee, entries, vacations, holidayFactorByIso: holMap, year } = input;
  const weeklyHours = Number(employee.weekly_hours) || 0;
  const monthlyHoursContract = Number(employee.monthly_hours ?? 0);
  const salType = getSalaryType(employee);

  // Nur abgeschlossene Monate berücksichtigen.
  // - Vergangene Jahre: alle 12 Monate (m=0..11)
  // - Laufendes Jahr:    nur Monate VOR dem aktuellen (m < currentMonth)
  // - Zukünftige Jahre:  keine
  const now = new Date();
  const currentYear = now.getFullYear();
  let lastMonthExclusive: number;
  if (year < currentYear) lastMonthExclusive = 12;
  else if (year > currentYear) lastMonthExclusive = 0;
  else lastMonthExclusive = now.getMonth(); // 0=Januar → im April (3) zählen Jan/Feb/Mär

  if (lastMonthExclusive <= 0) return 0;

  const rangeStart = startOfMonthFn(new Date(year, 0, 1));
  const rangeEnd = endOfMonthFn(new Date(year, lastMonthExclusive - 1, 1));
  const allDays = eachDayOfInterval({ start: rangeStart, end: rangeEnd });

  const vacMap = new Map<string, { type: string; half_day: boolean }>();
  vacations.forEach((v) => {
    const start = parseISO(v.start_date);
    const end = parseISO(v.end_date);
    eachDayOfInterval({ start, end }).forEach((d) => {
      vacMap.set(format(d, "yyyy-MM-dd"), { type: v.type, half_day: v.half_day });
    });
  });

  const entriesByDate = new Map<string, number>();
  entries.forEach((e) => {
    // GOLDENE REGEL: AWH (negativ in der DB) zählt mit 0 in den Jahressaldo.
    // sumHours mappt negative Werte automatisch auf 0.
    entriesByDate.set(e.date, (entriesByDate.get(e.date) ?? 0) + sumHours(e.hours));
  });

  let totalSoll = 0;
  let totalIst = 0;

  if (salType === "monatlich") {
    for (let m = 0; m < lastMonthExclusive; m++) {
      const mStart = startOfMonthFn(new Date(year, m, 1));
      const mEnd = endOfMonthFn(mStart);
      const monthDays = eachDayOfInterval({ start: mStart, end: mEnd });
      const wd = countWorkdays(monthDays, holMap, (d) => format(d, "yyyy-MM-dd"));
      const perDay = wd > 0 ? monthlyHoursContract / wd : 0;
      let ist = 0;
      monthDays.forEach((d) => {
        const iso = format(d, "yyyy-MM-dd");
        const f = holMap.get(iso);
        if (f !== undefined && f >= 1) return;
        const vac = vacMap.get(iso);
        if (vac) {
          ist += vac.half_day ? perDay / 2 : perDay;
        } else {
          ist += entriesByDate.get(iso) ?? 0;
        }
      });
      totalSoll += monthlyHoursContract;
      totalIst += ist;
    }
    return round2(totalIst - totalSoll);
  }

  // Vollzeit
  allDays.forEach((d) => {
    const iso = format(d, "yyyy-MM-dd");
    const dow = getDay(d);
    const baseTarget = getDailyTargetHours(dow, weeklyHours);
    const isWorkday = baseTarget > 0;
    if (!isWorkday) {
      totalIst += entriesByDate.get(iso) ?? 0;
      return;
    }
    const holFactor = holMap.get(iso);
    const vac = vacMap.get(iso);
    const dayTarget = holFactor !== undefined
      ? applyHolidayFactor(baseTarget, holFactor)
      : baseTarget;
    if (holFactor !== undefined && holFactor >= 1) return;
    if (vac) {
      totalIst += vac.half_day ? dayTarget / 2 : dayTarget;
    } else {
      totalIst += entriesByDate.get(iso) ?? 0;
    }
    totalSoll += dayTarget;
  });

  return round2(totalIst - totalSoll);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
