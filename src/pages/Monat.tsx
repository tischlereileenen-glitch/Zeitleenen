import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ChevronLeft, ChevronRight, TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { format, startOfMonth, endOfMonth, eachDayOfInterval, getDay, isSameDay, parseISO } from "date-fns";
import { de } from "date-fns/locale";
import { getDailyTargetHours, applyHolidayFactor, WEEKLY_SCHEDULE_LABEL, getSalaryType, countWorkdays } from "@/lib/workSchedule";
import { aggregateAwhByDay } from "@/lib/awhAggregation";
import { isAwhProject } from "@/lib/awh";

type Holiday = { date: string; name: string; factor: number };
type Vacation = { employee_id: string; start_date: string; end_date: string; type: string; half_day: boolean };
type Project = { id: string; projektnummer: string };

export default function Monat() {
  const { current, activeEmployees: employees } = useAuth();
  const [employeeId, setEmployeeId] = useState<string>("");
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth()); // 0-11
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [vacations, setVacations] = useState<Vacation[]>([]);
  const [hoursByDay, setHoursByDay] = useState<Record<string, number>>({});
  // Tage, an denen mind. ein AWH-Eintrag (Abwesenheit) liegt
  const [awhByDay, setAwhByDay] = useState<Record<string, number>>({});
  const [weeklyHours, setWeeklyHours] = useState(40);
  const [monthlyHours, setMonthlyHours] = useState(0);
  const [salaryType, setSalaryType] = useState<"vollzeit" | "monatlich">("vollzeit");

  useEffect(() => {
    if (current && !employeeId) setEmployeeId(current.id);
  }, [current, employeeId]);

  const monthStart = useMemo(() => new Date(year, month, 1), [year, month]);
  const monthEnd = useMemo(() => endOfMonth(monthStart), [monthStart]);
  const days = useMemo(
    () => eachDayOfInterval({ start: monthStart, end: monthEnd }),
    [monthStart, monthEnd],
  );

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("holidays")
        .select("date,name,factor")
        .gte("date", format(monthStart, "yyyy-MM-dd"))
        .lte("date", format(monthEnd, "yyyy-MM-dd"));
      setHolidays((data ?? []) as Holiday[]);
    })();
  }, [monthStart, monthEnd]);

  useEffect(() => {
    (async () => {
      if (!employeeId) return;
      const ms = format(monthStart, "yyyy-MM-dd");
      const me = format(monthEnd, "yyyy-MM-dd");
      const [t, v, p] = await Promise.all([
        supabase
          .from("time_entries")
          .select("date,hours,project_id")
          .eq("employee_id", employeeId)
          .gte("date", ms).lte("date", me),
        supabase
          .from("vacation_entries")
          .select("employee_id,start_date,end_date,type,half_day")
          .eq("employee_id", employeeId)
          .or(`and(start_date.lte.${me},end_date.gte.${ms})`),
        supabase.from("projects").select("id,projektnummer"),
      ]);
      const projects = ((p.data ?? []) as Project[]);
      const map: Record<string, number> = {};
      const projById = new Map(projects.map((pr) => [pr.id, pr]));
      (t.data ?? []).forEach((r: any) => {
        // GOLDENE REGEL: AWH ist sichtbar (eigene Tageszelle/Badge),
        // zählt aber NICHT in die Soll/Ist-Bilanz. AWH-Einträge sind
        // negativ in der DB → werden hier mit 0 addiert.
        const isAwh = isAwhProject(projById.get(r.project_id));
        if (isAwh) return;
        map[r.date] = (map[r.date] ?? 0) + Number(r.hours);
      });
      // AWH-Aggregation über gemeinsame Helper-Funktion (Konsistenz mit Jahrestabelle).
      const awhMap = aggregateAwhByDay((t.data ?? []) as any[], projects);
      setHoursByDay(map);
      setAwhByDay(awhMap);
      setVacations((v.data ?? []) as Vacation[]);
      const emp = employees.find((e) => e.id === employeeId);
      if (emp) {
        setWeeklyHours(Number(emp.weekly_hours));
        setMonthlyHours(Number((emp as any).monthly_hours ?? 0));
        setSalaryType(getSalaryType(emp as any));
      }
    })();
  }, [employeeId, monthStart, monthEnd, employees]);

  // Lookup: ist an diesem Tag Urlaub/Krank/Sonderurlaub?
  const vacByDay = useMemo(() => {
    const map = new Map<string, Vacation>();
    vacations.forEach((v) => {
      // parseISO statt new Date(): vermeidet UTC-Verschiebung in lokalen Zeitzonen
      const start = parseISO(v.start_date);
      const end = parseISO(v.end_date);
      eachDayOfInterval({ start, end }).forEach((d) => {
        map.set(format(d, "yyyy-MM-dd"), v);
      });
    });
    return map;
  }, [vacations]);

  // Soll/Ist – konsistent zur Überstunden-Logik:
  // - Ganzer Feiertag: bilanzneutral (Soll=0, Ist=0)
  // - Halber Feiertag: Soll halbiert
  // - Urlaub/Krank: Tagessoll wird als Ist gutgeschrieben (Mo-Do 8,5h, Fr 6h)
  const stats = useMemo(() => {
    const isoOf = (d: Date) => format(d, "yyyy-MM-dd");

    // ---- Monatslohn-Logik (Minijob/Teilzeit ohne festes Tagessoll) ----
    if (salaryType === "monatlich") {
      // Soll = Monatsstunden (konstant), unabhängig vom Monat.
      // Anteil pro Urlaubs-/Kranktag = monthly / arbeitstage_des_monats.
      const holMap = new Map(holidays.map((h) => [h.date, Number(h.factor)]));
      const workdays = countWorkdays(days, holMap, isoOf);
      const perDay = workdays > 0 ? monthlyHours / workdays : 0;

      let ist = 0;
      let workDaysCounted = 0;
      days.forEach((d) => {
        const iso = isoOf(d);
        const h = holidays.find((x) => x.date === iso);
        // Ganzer Feiertag: bilanzneutral (keine Stunden zählen)
        if (h && Number(h.factor) >= 1) return;

        const vac = vacByDay.get(iso);
        if (vac) {
          ist += vac.half_day ? perDay / 2 : perDay;
        } else {
          // erfasste Stunden zählen IMMER (auch Sa/So bei Sonderschichten)
          ist += hoursByDay[iso] ?? 0;
        }
        const dow = d.getDay();
        if (dow !== 0 && dow !== 6) {
          workDaysCounted += h ? 0.5 : 1;
        }
      });
      return { soll: monthlyHours, ist, saldo: ist - monthlyHours, workDays: workDaysCounted };
    }

    // ---- Vollzeit-Logik (festes Tagessoll Mo–Do 8,5h, Fr 6h) ----
    let soll = 0;
    let ist = 0;
    let workDays = 0;
    days.forEach((d) => {
      const dow = getDay(d);
      const iso = isoOf(d);
      const h = holidays.find((x) => x.date === iso);
      const baseTarget = getDailyTargetHours(dow, weeklyHours);

      if (baseTarget <= 0) {
        ist += hoursByDay[iso] ?? 0;
        return;
      }

      if (h && Number(h.factor) >= 1) return;

      const tagSoll = h ? applyHolidayFactor(baseTarget, Number(h.factor)) : baseTarget;
      soll += tagSoll;

      const vac = vacByDay.get(iso);
      const dayHours = hoursByDay[iso] ?? 0;
      if (vac) {
        ist += vac.half_day ? tagSoll / 2 : tagSoll;
      } else {
        ist += dayHours;
      }

      if (baseTarget > 0) {
        const factor = tagSoll / baseTarget;
        workDays += factor;
      }
    });
    return { soll, ist, saldo: ist - soll, workDays };
  }, [days, holidays, hoursByDay, vacByDay, weeklyHours, monthlyHours, salaryType]);

  const goPrev = () => {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else setMonth((m) => m - 1);
  };
  const goNext = () => {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else setMonth((m) => m + 1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Monatsübersicht</h1>
        <Select value={employeeId} onValueChange={setEmployeeId}>
          <SelectTrigger className="h-11 w-full sm:w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {employees.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card className="shadow-soft">
        <CardHeader>
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="icon" onClick={goPrev} aria-label="Vorheriger Monat">
              <ChevronLeft />
            </Button>
            <CardTitle className="text-center">
              {format(monthStart, "MMMM yyyy", { locale: de })}
            </CardTitle>
            <Button variant="ghost" size="icon" onClick={goNext} aria-label="Nächster Monat">
              <ChevronRight />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Soll" value={`${stats.soll.toFixed(2)}h`} />
            <Stat label="Ist" value={`${stats.ist.toFixed(2)}h`} />
            <Stat
              label="Saldo"
              value={`${stats.saldo >= 0 ? "+" : ""}${stats.saldo.toFixed(2)}h`}
              tone={stats.saldo >= 0 ? "success" : "destructive"}
              icon={stats.saldo >= 0 ? TrendingUp : TrendingDown}
            />
            <Stat label="Arbeitstage" value={stats.workDays.toFixed(1)} />
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted-foreground">
            {["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"].map((d) => (
              <div key={d} className="py-1" title={d}>
                <span className="hidden md:inline">{d}</span>
                <span className="md:hidden">{d.slice(0, 2)}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: (getDay(monthStart) + 6) % 7 }).map((_, i) => (
              <div key={`pad-${i}`} />
            ))}
            {days.map((d) => {
              const iso = format(d, "yyyy-MM-dd");
              const dow = getDay(d);
              const isSunday = dow === 0;
              const isSaturday = dow === 6;
              const holiday = holidays.find((h) => h.date === iso);
              const isRealHoliday = holiday && Number(holiday.factor) > 0;
              const vac = vacByDay.get(iso);
              const ist = hoursByDay[iso] ?? 0;
              const isToday = isSameDay(d, new Date());
              const baseTarget = salaryType === "monatlich" ? 0 : getDailyTargetHours(dow, weeklyHours);
              const target = isRealHoliday && salaryType === "vollzeit"
                ? applyHolidayFactor(baseTarget, holiday!.factor)
                : baseTarget;
              const isFullHoliday = isRealHoliday && Number(holiday!.factor) >= 1;
              const awhHours = awhByDay[iso] ?? 0;
              const hasAwh = awhHours > 0;

              // Bei Monatslohn: kein Tagessoll. Urlaub/Krank-Anzeige
              // ist informativ; Anteil wird bereits in stats berechnet.
              const displayIst = vac && !isFullHoliday && salaryType === "vollzeit"
                ? (vac.half_day ? target / 2 : target)
                : ist;
              const ok = salaryType === "vollzeit" && displayIst >= target && target > 0;
              const vacLetter = vac?.type === "urlaub" ? "U"
                : vac?.type === "krank" ? "K"
                : vac?.type === "sonderurlaub" ? "SU"
                : vac?.type === "schule" ? "S"
                : vac?.type === "unbezahlt" ? "–"
                : null;
              const vacName = vac ? (
                vac.type === "urlaub" ? "Urlaub"
                : vac.type === "krank" ? "Krank"
                : vac.type === "sonderurlaub" ? "Sonderurlaub"
                : vac.type === "schule" ? "Schule"
                : vac.type === "unbezahlt" ? "Unbezahlt"
                : vac.type
              ) : null;
              const vacBgClass = vac?.type === "urlaub" ? "vac-urlaub-bg"
                : vac?.type === "krank" ? "vac-krank-bg"
                : vac?.type === "sonderurlaub" ? "vac-sonderurlaub-bg"
                : vac?.type === "schule" ? "vac-schule-bg"
                : vac?.type === "unbezahlt" ? "vac-unbezahlt-bg"
                : "";
              const vacTextClass = vac?.type === "urlaub" ? "vac-urlaub-text"
                : vac?.type === "krank" ? "vac-krank-text"
                : vac?.type === "sonderurlaub" ? "vac-sonderurlaub-text"
                : vac?.type === "schule" ? "vac-schule-text"
                : vac?.type === "unbezahlt" ? "vac-unbezahlt-text"
                : "";
              return (
                <div
                  key={iso}
                  className={cn(
                    "relative flex aspect-square min-h-0 flex-col items-center justify-center overflow-hidden rounded-lg border p-1 text-center text-xs transition-colors md:p-2 md:text-sm",
                    isSaturday && "week-sat-bg",
                    isSunday && "week-sun-bg week-sun-text",
                    isRealHoliday && "week-holiday-bg week-holiday-text",
                    vac && !isFullHoliday && vacBgClass,
                    !vac && hasAwh && !isFullHoliday && "bg-destructive/15 border-destructive/40",
                    isToday && "ring-2 ring-primary ring-offset-1",
                    !isSaturday && !isSunday && !isRealHoliday && !vac && !hasAwh && "bg-card",
                  )}
                  title={
                    isFullHoliday
                      ? `${holiday?.name} · arbeitsfrei (±0)`
                      : salaryType === "monatlich"
                        ? (vac ? `${vacName}${vac.half_day ? " (½)" : ""}` : hasAwh ? `Abwesenheit (${awhHours.toFixed(2)}h)` : holiday ? holiday.name : (ist > 0 ? `Erfasst: ${ist.toFixed(2)}h` : "Kein festes Tagessoll"))
                        : vac
                          ? `${vacName}${vac.half_day ? " (½)" : ""} · gutgeschrieben: ${(vac.half_day ? target / 2 : target).toFixed(2)}h`
                          : hasAwh
                            ? `Abwesenheit (AWH): ${awhHours.toFixed(2)}h · Soll: ${target.toFixed(2)}h`
                            : isRealHoliday
                              ? `${holiday!.name} · Soll: ${target.toFixed(2)}h`
                              : holiday
                                ? `${holiday.name} · Soll: ${target.toFixed(2)}h`
                                : `Soll: ${target.toFixed(2)}h`
                  }
                >
                  <span className="text-[11px] font-semibold leading-none md:text-sm">{format(d, "d")}</span>
                  {vacLetter && !isFullHoliday && (
                    <span className={cn("mt-0.5 max-w-full truncate text-[10px] font-bold leading-tight md:text-xs", vacTextClass)}>
                      {vacName}{vac?.half_day && " ½"}
                    </span>
                  )}
                  {!vac && hasAwh && !isFullHoliday && (
                    <span className="mt-0.5 max-w-full truncate text-[10px] font-bold leading-tight text-destructive md:text-xs">
                      AWH
                    </span>
                  )}
                  {displayIst > 0 && !isFullHoliday && !vac && (
                    <span className={cn("mt-0.5 text-[10px] font-bold tabular-nums md:text-sm",
                      salaryType === "monatlich" ? "text-primary" : (ok ? "text-success" : "text-primary"),
                    )}>
                      {displayIst.toFixed(2)}
                    </span>
                  )}
                  {isRealHoliday && (
                    <span className="text-[8px] leading-none vac-feiertag-text md:text-xs">★</span>
                  )}
                  {holiday && !isRealHoliday && (
                    <span className="mt-0.5 max-w-full truncate text-[8px] italic leading-tight text-muted-foreground md:text-[10px]" title={holiday.name}>
                      {holiday.name}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap gap-2 text-[10px]">
            <span className="rounded border vac-urlaub-bg px-2 py-1 vac-urlaub-text font-semibold">U = Urlaub</span>
            <span className="rounded border vac-krank-bg px-2 py-1 vac-krank-text font-semibold">K = Krank</span>
            <span className="rounded border vac-schule-bg px-2 py-1 vac-schule-text font-semibold">S = Schule / Fortbildung</span>
            <span className="rounded border vac-sonderurlaub-bg px-2 py-1 vac-sonderurlaub-text font-semibold">SU = Sonderurlaub</span>
            <span className="rounded border vac-unbezahlt-bg px-2 py-1 vac-unbezahlt-text font-semibold">– = Unbezahlt</span>
            <span className="rounded border bg-destructive/15 text-destructive border-destructive/40 px-2 py-1 font-semibold">AWH = Abwesenheit</span>
            <span className="rounded border week-sat-bg px-2 py-1 font-semibold">Samstag</span>
            <span className="rounded border week-sun-bg px-2 py-1 week-sun-text font-semibold">Sonntag</span>
            <span className="rounded border week-holiday-bg px-2 py-1 week-holiday-text font-semibold">★ = Feiertag</span>
          </div>

          {holidays.length > 0 && (
            <div className="mt-4 rounded-lg bg-warning/10 p-3 text-xs">
              <div className="mb-1 font-semibold text-warning">Feiertage in diesem Monat:</div>
              <ul className="space-y-0.5 text-muted-foreground">
                {holidays.map((h) => (
                  <li key={h.date}>
                    {format(new Date(h.date), "dd.MM.")} – {h.name}
                    {Number(h.factor) === 0 && ` (nur Beschriftung)`}
                    {Number(h.factor) > 0 && Number(h.factor) < 1 && ` (halber Tag)`}
                    {Number(h.factor) >= 1 && ` (bilanzneutral)`}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 rounded-lg bg-muted/40 p-3 text-[11px] text-muted-foreground space-y-1">
            {salaryType === "monatlich" ? (
              <>
                <div><strong>Lohn-Typ:</strong> Monatsstunden ({monthlyHours} h/Monat) — kein festes Tagessoll. Stunden werden frei je Anwesenheitstag eingetragen.</div>
                <div><strong>Urlaub & Krank:</strong> Werden anteilig gutgeschrieben (Monatsstd. ÷ Arbeitstage des Monats).</div>
                <div><strong>Soll-Vergleich:</strong> Erfolgt nur monatlich, nicht pro Tag.</div>
              </>
            ) : (
              <>
                <div><strong>Soll-Berechnung:</strong> {WEEKLY_SCHEDULE_LABEL}{weeklyHours !== 40 && ` · skaliert auf ${weeklyHours} h/Woche`}</div>
                <div><strong>Urlaub & Krank:</strong> Werden mit dem konkreten Tagessoll gutgeschrieben (Mo–Do 8,5h, Fr 6h).</div>
                <div><strong>Feiertage (ganz):</strong> Bilanzneutral ±0 — Soll und Ist sind 0.</div>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({
  label, value, tone, icon: Icon,
}: { label: string; value: string; tone?: "success" | "destructive"; icon?: any }) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-4 shadow-soft",
        tone === "success" && "border-success/30 bg-success/5",
        tone === "destructive" && "border-destructive/30 bg-destructive/5",
      )}
    >
      <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
        {label}
        {Icon && <Icon className={cn("h-4 w-4", tone === "success" ? "text-success" : "text-destructive")} />}
      </div>
      <div
        className={cn(
          "mt-1 text-2xl font-bold tabular-nums",
          tone === "success" && "text-success",
          tone === "destructive" && "text-destructive",
        )}
      >
        {value}
      </div>
    </div>
  );
}
