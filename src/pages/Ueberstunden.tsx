import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import {
  format, startOfYear, endOfYear, eachDayOfInterval, getDay, getMonth, parseISO,
} from "date-fns";
import { de } from "date-fns/locale";
import { toast } from "sonner";
import { getDailyTargetHours, applyHolidayFactor, WEEKLY_SCHEDULE_LABEL, getSalaryType, countWorkdays } from "@/lib/workSchedule";
import { endOfMonth as endOfMonthFn, startOfMonth as startOfMonthFn } from "date-fns";
import { sumHours } from "@/lib/awh";

type Holiday = { date: string; factor: number };
type TimeEntry = { date: string; hours: number; employee_id: string };
type Vacation = { employee_id: string; start_date: string; end_date: string; type: string; half_day: boolean };
type Balance = { employee_id: string; year: number; overtime_carryover: number };

const MONAT_NAMEN = ["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"];

export default function Ueberstunden() {
  const { employees, current } = useAuth();
  const isAdmin = !!current?.is_admin;
  // Mitarbeiter sehen nur sich selbst, Admin sieht alle
  const visibleEmployees = useMemo(
    () => (isAdmin ? employees : employees.filter((e) => e.id === current?.id)),
    [isAdmin, employees, current?.id],
  );
  const [year, setYear] = useState(new Date().getFullYear());
  const [empId, setEmpId] = useState<string>(current?.id ?? "");
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [vacations, setVacations] = useState<Vacation[]>([]);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Nicht-Admin: empId immer auf eigenen User zwingen
    if (!isAdmin && current?.id && empId !== current.id) {
      setEmpId(current.id);
      return;
    }
    if (!empId && visibleEmployees.length > 0) setEmpId(visibleEmployees[0].id);
  }, [visibleEmployees, empId, isAdmin, current?.id]);

  const employee = useMemo(() => employees.find((e) => e.id === empId), [employees, empId]);

  useEffect(() => {
    if (!empId) return;
    (async () => {
      setLoading(true);
      const ys = `${year}-01-01`;
      const ye = `${year}-12-31`;
      const [h, t, v, b] = await Promise.all([
        supabase.from("holidays").select("date,factor").gte("date", ys).lte("date", ye),
        supabase.from("time_entries").select("date,hours,employee_id").eq("employee_id", empId).gte("date", ys).lte("date", ye),
        supabase.from("vacation_entries").select("employee_id,start_date,end_date,type,half_day").eq("employee_id", empId)
          .or(`and(start_date.lte.${ye},end_date.gte.${ys})`),
        supabase.from("employee_balances").select("employee_id,year,overtime_carryover").eq("employee_id", empId).eq("year", year).maybeSingle(),
      ]);
      setHolidays((h.data ?? []) as Holiday[]);
      setEntries((t.data ?? []) as TimeEntry[]);
      setVacations((v.data ?? []) as Vacation[]);
      setBalance((b.data as Balance) ?? null);
      setLoading(false);
    })();
  }, [empId, year]);

  // Berechnung: für jeden Monat Soll- und Iststunden
  const months = useMemo(() => {
    if (!employee) return [];
    const weeklyHours = Number(employee.weekly_hours);
    const monthlyHoursContract = Number((employee as any).monthly_hours ?? 0);
    const salType = getSalaryType(employee as any);
    const yearStart = startOfYear(new Date(year, 0, 1));
    const yearEnd = endOfYear(new Date(year, 0, 1));
    const allDays = eachDayOfInterval({ start: yearStart, end: yearEnd });

    const holMap = new Map(holidays.map((h) => [h.date, Number(h.factor)]));

    // Vacation lookup per ISO date
    const vacMap = new Map<string, Vacation>();
    vacations.forEach((v) => {
      const start = parseISO(v.start_date);
      const end = parseISO(v.end_date);
      eachDayOfInterval({ start, end }).forEach((d) => {
        vacMap.set(format(d, "yyyy-MM-dd"), v);
      });
    });

    const entriesByDate = new Map<string, number>();
    entries.forEach((e) => {
      const iso = e.date;
      // GOLDENE REGEL: AWH (negativ in der DB) zählt mit 0 in Soll/Ist-Bilanz.
      // sumHours kapselt das (negativer Wert → 0).
      entriesByDate.set(iso, (entriesByDate.get(iso) ?? 0) + sumHours(e.hours));
    });

    const result = MONAT_NAMEN.map((name, idx) => ({
      idx, name, soll: 0, ist: 0, urlaubTage: 0, krankTage: 0, feiertage: 0, arbeitstage: 0,
    }));

    // ============ MONATSLOHN-LOGIK ============
    if (salType === "monatlich") {
      // Pro Monat: Soll = monthly_hours, Arbeitstage anteilig (Mo–Fr ohne ganze Feiertage),
      // Urlaub/Krank = monthly_hours / arbeitstage_des_monats.
      for (let m = 0; m < 12; m++) {
        const mStart = startOfMonthFn(new Date(year, m, 1));
        const mEnd = endOfMonthFn(mStart);
        const monthDays = eachDayOfInterval({ start: mStart, end: mEnd });
        const wd = countWorkdays(monthDays, holMap, (d) => format(d, "yyyy-MM-dd"));
        const perDay = wd > 0 ? monthlyHoursContract / wd : 0;

        let ist = 0;
        let feiertage = 0;
        let urlaub = 0;
        let krank = 0;
        monthDays.forEach((d) => {
          const iso = format(d, "yyyy-MM-dd");
          const dow = d.getDay();
          const f = holMap.get(iso);
          if (f !== undefined) feiertage += f >= 1 ? 1 : 0.5;
          // ganzer Feiertag = bilanzneutral
          if (f !== undefined && f >= 1) return;
          const vac = vacMap.get(iso);
          if (vac) {
            if (vac.type === "urlaub") urlaub += vac.half_day ? 0.5 : 1;
            if (vac.type === "krank") krank += vac.half_day ? 0.5 : 1;
            ist += vac.half_day ? perDay / 2 : perDay;
          } else {
            // erfasste Stunden zählen immer (auch Sa/So)
            ist += entriesByDate.get(iso) ?? 0;
          }
          // Arbeitstage = Mo–Fr ohne ganze Feiertage
          if (dow !== 0 && dow !== 6 && (f === undefined || f < 1)) {
            result[m].arbeitstage += f ? 0.5 : 1;
          }
        });
        result[m].soll = monthlyHoursContract;
        result[m].ist = ist;
        result[m].feiertage = feiertage;
        result[m].urlaubTage = urlaub;
        result[m].krankTage = krank;
      }
      return result;
    }

    // ============ VOLLZEIT-LOGIK ============
    allDays.forEach((d) => {
      const iso = format(d, "yyyy-MM-dd");
      const dow = getDay(d);
      const m = getMonth(d);
      const baseTarget = getDailyTargetHours(dow, weeklyHours);
      const isWorkday = baseTarget > 0;

      if (!isWorkday) {
        result[m].ist += entriesByDate.get(iso) ?? 0;
        return;
      }

      const holFactor = holMap.get(iso);
      const vac = vacMap.get(iso);
      const dayTarget = holFactor !== undefined
        ? applyHolidayFactor(baseTarget, holFactor)
        : baseTarget;

      if (holFactor !== undefined) {
        result[m].feiertage += holFactor >= 1 ? 1 : 0.5;
      }

      if (holFactor !== undefined && holFactor >= 1) {
        return;
      }

      if (vac) {
        if (vac.type === "urlaub") result[m].urlaubTage += vac.half_day ? 0.5 : 1;
        if (vac.type === "krank") result[m].krankTage += vac.half_day ? 0.5 : 1;
        result[m].ist += vac.half_day ? dayTarget / 2 : dayTarget;
      } else {
        result[m].ist += entriesByDate.get(iso) ?? 0;
      }
      result[m].soll += dayTarget;
      if (dayTarget > 0) result[m].arbeitstage += 1;
    });

    return result;
  }, [employee, holidays, entries, vacations, year]);

  const carryover = Number(balance?.overtime_carryover ?? 0);

  const monthsWithDiff = useMemo(() => {
    let kum = 0;
    return months.map((m) => {
      const diff = m.ist - m.soll;
      kum += diff;
      return { ...m, diff, kumuliert: kum };
    });
  }, [months]);

  const totals = useMemo(() => {
    const soll = months.reduce((s, m) => s + m.soll, 0);
    const ist = months.reduce((s, m) => s + m.ist, 0);
    const urlaubTage = months.reduce((s, m) => s + m.urlaubTage, 0);
    const krankTage = months.reduce((s, m) => s + m.krankTage, 0);
    const feiertage = months.reduce((s, m) => s + m.feiertage, 0);
    return { soll, ist, diff: ist - soll, urlaubTage, krankTage, feiertage, endstand: carryover + (ist - soll) };
  }, [months, carryover]);

  const exportCSV = () => {
    const head = ["Monat","Arbeitstage","Feiertage","Urlaub (Tg)","Krank (Tg)","Soll (h)","Ist (h)","Differenz (h)","Kumuliert (h)"];
    const lines = monthsWithDiff.map((m) => [
      m.name, m.arbeitstage, m.feiertage, m.urlaubTage, m.krankTage,
      m.soll.toFixed(2), m.ist.toFixed(2), m.diff.toFixed(2), m.kumuliert.toFixed(2),
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"));
    const summary = ["GESAMT","","",totals.urlaubTage, totals.krankTage,
      totals.soll.toFixed(2), totals.ist.toFixed(2), totals.diff.toFixed(2), totals.endstand.toFixed(2)
    ].map((v) => `"${v}"`).join(";");
    const csv = "\uFEFF" + [`Übertrag aus Vorjahr;${carryover.toFixed(2)} h`, "", head.join(";"), ...lines, summary].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ueberstunden_${employee?.name ?? "mitarbeiter"}_${year}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success("CSV exportiert");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Überstunden – Detailliert</h1>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Select value={empId} onValueChange={setEmpId}>
              <SelectTrigger className="h-11 w-52"><SelectValue placeholder="Mitarbeiter" /></SelectTrigger>
              <SelectContent>
                {visibleEmployees.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => setYear((y) => y - 1)} aria-label="Vorjahr">
              <ChevronLeft />
            </Button>
            <span className="min-w-[60px] text-center text-lg font-bold">{year}</span>
            <Button variant="ghost" size="icon" onClick={() => setYear((y) => y + 1)} aria-label="Nächstes Jahr">
              <ChevronRight />
            </Button>
          </div>
          <Button variant="outline" onClick={exportCSV} className="h-11">
            <Download className="mr-2 h-4 w-4" /> CSV
          </Button>
        </div>
      </div>

      {/* Übersichtskarten */}
      <div className="grid gap-3 md:grid-cols-4">
        <Card className="shadow-soft">
          <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Übertrag Vorjahr</CardTitle></CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${carryover >= 0 ? "text-success" : "text-destructive"}`}>
              {carryover >= 0 ? "+" : ""}{carryover.toFixed(2)} h
            </div>
          </CardContent>
        </Card>
        <Card className="shadow-soft">
          <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Soll {year}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{totals.soll.toFixed(2)} h</div></CardContent>
        </Card>
        <Card className="shadow-soft">
          <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Ist {year}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-primary">{totals.ist.toFixed(2)} h</div></CardContent>
        </Card>
        <Card className="shadow-soft border-2 border-primary/30">
          <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Endstand</CardTitle></CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${totals.endstand >= 0 ? "text-success" : "text-destructive"}`}>
              {totals.endstand >= 0 ? "+" : ""}{totals.endstand.toFixed(2)} h
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle className="text-base">
            Monatliche Aufschlüsselung
            {employee && (
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                · {employee.name} ·{" "}
                {getSalaryType(employee as any) === "monatlich"
                  ? `${Number((employee as any).monthly_hours ?? 0)} h/Monat (Monatslohn)`
                  : `${employee.weekly_hours} h/Woche`}
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-muted-foreground">Lädt…</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Monat</TableHead>
                    <TableHead className="text-right">Arbeitstage</TableHead>
                    <TableHead className="text-right">Feiertage</TableHead>
                    <TableHead className="text-right">Urlaub</TableHead>
                    <TableHead className="text-right">Krank</TableHead>
                    <TableHead className="text-right">Soll (h)</TableHead>
                    <TableHead className="text-right">Ist (h)</TableHead>
                    <TableHead className="text-right">Differenz</TableHead>
                    <TableHead className="text-right bg-muted">Kumuliert</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="bg-muted/40 italic">
                    <TableCell colSpan={8} className="font-medium">Übertrag aus Vorjahr</TableCell>
                    <TableCell className={`text-right font-bold tabular-nums ${carryover >= 0 ? "text-success" : "text-destructive"}`}>
                      {carryover >= 0 ? "+" : ""}{carryover.toFixed(2)}
                    </TableCell>
                  </TableRow>
                  {monthsWithDiff.map((m) => {
                    const isCurrentMonth = year === new Date().getFullYear() && m.idx === new Date().getMonth();
                    return (
                      <TableRow key={m.idx} className={isCurrentMonth ? "bg-primary/5" : ""}>
                        <TableCell className="font-medium whitespace-nowrap">
                          {m.name}
                          {isCurrentMonth && <Badge variant="outline" className="ml-2 text-[9px]">aktuell</Badge>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{m.arbeitstage}</TableCell>
                        <TableCell className="text-right tabular-nums text-warning">{m.feiertage > 0 ? m.feiertage : "–"}</TableCell>
                        <TableCell className="text-right tabular-nums text-success">{m.urlaubTage > 0 ? m.urlaubTage : "–"}</TableCell>
                        <TableCell className="text-right tabular-nums text-destructive">{m.krankTage > 0 ? m.krankTage : "–"}</TableCell>
                        <TableCell className="text-right tabular-nums">{m.soll.toFixed(2)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-primary">{m.ist.toFixed(2)}</TableCell>
                        <TableCell className={`text-right font-bold tabular-nums ${m.diff >= 0 ? "text-success" : "text-destructive"}`}>
                          {m.diff >= 0 ? "+" : ""}{m.diff.toFixed(2)}
                        </TableCell>
                        <TableCell className={`text-right font-bold tabular-nums bg-muted/50 ${m.kumuliert >= 0 ? "text-success" : "text-destructive"}`}>
                          {m.kumuliert >= 0 ? "+" : ""}{m.kumuliert.toFixed(2)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow className="bg-muted font-bold">
                    <TableCell>Jahressumme</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {months.reduce((s, m) => s + m.arbeitstage, 0)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-warning">{totals.feiertage}</TableCell>
                    <TableCell className="text-right tabular-nums text-success">{totals.urlaubTage}</TableCell>
                    <TableCell className="text-right tabular-nums text-destructive">{totals.krankTage}</TableCell>
                    <TableCell className="text-right tabular-nums">{totals.soll.toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular-nums text-primary">{totals.ist.toFixed(2)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${totals.diff >= 0 ? "text-success" : "text-destructive"}`}>
                      {totals.diff >= 0 ? "+" : ""}{totals.diff.toFixed(2)}
                    </TableCell>
                    <TableCell className={`text-right tabular-nums ${totals.endstand >= 0 ? "text-success" : "text-destructive"}`}>
                      {totals.endstand >= 0 ? "+" : ""}{totals.endstand.toFixed(2)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="bg-muted/30 shadow-soft">
        <CardContent className="pt-6 text-xs text-muted-foreground space-y-1">
          <p><strong>Berechnungslogik:</strong></p>
          {employee && getSalaryType(employee as any) === "monatlich" ? (
            <>
              <p>• <strong>Lohn-Typ Monatsstunden:</strong> Soll je Monat = vertragliche Monatsstunden ({Number((employee as any).monthly_hours ?? 0)} h). Kein festes Tagessoll.</p>
              <p>• Urlaub/Krank werden anteilig gutgeschrieben: Monatsstd. ÷ Arbeitstage des jeweiligen Monats (Mo–Fr ohne ganze Feiertage).</p>
              <p>• Erfasste Stunden je Tag werden direkt summiert (auch Sa/So bei Sonderschichten).</p>
              <p>• Ganze Feiertage sind bilanzneutral (Tag fällt aus der Berechnung).</p>
              <p>• Differenz = Ist − Soll je Monat. Kumuliert = laufende Summe inkl. Vorjahres-Übertrag.</p>
            </>
          ) : (
            <>
              <p>• Tagessoll laut Arbeitsvertrag: {WEEKLY_SCHEDULE_LABEL}. Bei abweichenden Wochenstunden wird das Muster proportional skaliert.</p>
              <p>• <strong>Feiertage sind bilanzneutral (±0):</strong> Bei ganzen Feiertagen ist Soll = 0 und eingetragene Stunden zählen NICHT in die Monatssumme. Halbe Feiertage reduzieren das Soll entsprechend.</p>
              <p>• Urlaubs- und Kranktage werden mit dem konkreten Tagessoll (z.B. 6 h an einem Freitag) als geleistete Stunden gewertet.</p>
              <p>• Differenz = Ist − Soll. Kumuliert = laufende Summe inkl. Vorjahres-Übertrag.</p>
            </>
          )}
          <p>• Übertrag aus Vorjahr kann unter <strong>Urlaub</strong> je Mitarbeiter eingestellt werden.</p>
        </CardContent>
      </Card>
    </div>
  );
}
