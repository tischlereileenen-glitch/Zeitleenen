import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Trash2, Plus, Plane, Stethoscope, Heart, Ban, GraduationCap, HelpCircle, Calculator, AlertTriangle, CheckCircle2, Hourglass } from "lucide-react";
import { toast } from "sonner";
import { format, eachDayOfInterval, parseISO, getDay } from "date-fns";
import { de } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmProvider";
import { allocateVacation } from "@/lib/vacationAllocation";
import { computeYearOvertimeBalance, ensureYearRollover } from "@/lib/yearRollover";
import { getReadableTextColor } from "@/lib/colorContrast";

type Vacation = {
  id: string;
  employee_id: string;
  start_date: string;
  end_date: string;
  type: string;
  half_day: boolean;
  note: string | null;
  status: string;
};

type Balance = {
  id?: string;
  employee_id: string;
  year: number;
  vacation_days_year: number;
  vacation_days_carryover: number;
  overtime_carryover: number;
  overtime_reserve_hours: number;
};

const TYPE_META: Record<string, { label: string; color: string; icon: any }> = {
  urlaub: { label: "Urlaub", color: "bg-success/15 text-success border-success/30", icon: Plane },
  krank: { label: "Krank", color: "bg-destructive/15 text-destructive border-destructive/30", icon: Stethoscope },
  sonderurlaub: { label: "Sonderurlaub", color: "bg-accent/20 text-accent-foreground border-accent/40", icon: Heart },
  unbezahlt: { label: "Unbezahlt", color: "bg-muted text-muted-foreground border-border", icon: Ban },
  schule: { label: "Schule/Fortbildung", color: "bg-primary/15 text-primary border-primary/30", icon: GraduationCap },
};

function PoolBox({
  label, unit, total, used, remaining, colorClass,
}: {
  label: string;
  unit: string;
  total: number;
  used: number;
  remaining: number;
  colorClass: string;
}) {
  return (
    <div className={cn("rounded-md border p-2 text-xs", colorClass)}>
      <div className="font-semibold">{label}</div>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className="text-muted-foreground">Gesamt:</span>
        <span className="font-medium tabular-nums">{total.toFixed(unit === "h" ? 2 : 1)} {unit}</span>
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-muted-foreground">Verbraucht:</span>
        <span className="font-medium tabular-nums">{used.toFixed(unit === "h" ? 2 : 1)} {unit}</span>
      </div>
      <div className="flex items-baseline justify-between gap-2 border-t border-border/50 pt-1 mt-1">
        <span className="text-muted-foreground">Übrig:</span>
        <span className={cn(
          "text-base font-bold tabular-nums",
          remaining < 0 && "text-destructive",
        )}>
          {remaining.toFixed(unit === "h" ? 2 : 1)} {unit}
        </span>
      </div>
    </div>
  );
}

export default function Urlaub() {
  const { current, employees } = useAuth();
  const confirm = useConfirm();
  const [year, setYear] = useState(new Date().getFullYear());
  const [vacations, setVacations] = useState<Vacation[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [holidays, setHolidays] = useState<{ date: string; factor: number }[]>([]);
  const [timeEntries, setTimeEntries] = useState<{ employee_id: string; date: string; hours: number }[]>([]);
  const [open, setOpen] = useState(false);

  // Form
  const [empId, setEmpId] = useState("");
  const [start, setStart] = useState(format(new Date(), "yyyy-MM-dd"));
  const [end, setEnd] = useState(format(new Date(), "yyyy-MM-dd"));
  const [type, setType] = useState("urlaub");
  const [halfDay, setHalfDay] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (current && !empId) setEmpId(current.id);
  }, [current, empId]);

  const load = async () => {
    const start = `${year}-01-01`;
    const end = `${year}-12-31`;
    const [v, b, h, t] = await Promise.all([
      // Auch jahresübergreifende Urlaube laden, die das aktuelle Jahr berühren
      supabase.from("vacation_entries").select("*")
        .or(`and(start_date.lte.${end},end_date.gte.${start})`)
        .order("start_date"),
      supabase.from("employee_balances").select("*").eq("year", year),
      supabase.from("holidays").select("date,factor").gte("date", start).lte("date", end),
      // Zeiteinträge des Jahres — für die Berechnung des laufenden Überstundensaldos
      supabase.from("time_entries").select("employee_id,date,hours").gte("date", start).lte("date", end),
    ]);
    setVacations((v.data ?? []) as Vacation[]);
    setBalances((b.data ?? []) as Balance[]);
    setHolidays((h.data ?? []) as any);
    setTimeEntries((t.data ?? []) as any);
  };

  // Beim ersten Mount: Jahresend-Übernahme automatisch ausführen, falls
  // wir ein neues Jahr betreten und die Übernahme noch aussteht.
  useEffect(() => {
    ensureYearRollover().finally(() => {
      load();
    });
    // Nur beim Mount — bei Jahres-Wechsel im Selector wird über den
    // nächsten useEffect neu geladen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [year]);

  // Zählt Werktage eines Vac-Eintrags, optional begrenzt auf Jahresgrenzen
  const countWorkdays = (s: string, e: string, half: boolean, clipToYear = false) => {
    let startStr = s, endStr = e;
    if (clipToYear) {
      const ys = `${year}-01-01`, ye = `${year}-12-31`;
      if (endStr < ys || startStr > ye) return 0;
      if (startStr < ys) startStr = ys;
      if (endStr > ye) endStr = ye;
    }
    const days = eachDayOfInterval({ start: parseISO(startStr), end: parseISO(endStr) });
    let n = 0;
    days.forEach((d) => {
      const dow = getDay(d);
      if (dow === 0 || dow === 6) return;
      const iso = format(d, "yyyy-MM-dd");
      const h = holidays.find((x) => x.date === iso);
      if (h && h.factor >= 1) return;
      n += h ? 1 - h.factor : 1;
    });
    return half ? Math.min(n, 0.5) : n;
  };

  const usedByEmployee = useMemo(() => {
    const map: Record<string, number> = {};
    vacations
      .filter((v) => v.type === "urlaub")
      .forEach((v) => {
        // Nur Anteile innerhalb des angezeigten Jahres zählen
        map[v.employee_id] = (map[v.employee_id] ?? 0) + countWorkdays(v.start_date, v.end_date, v.half_day, true);
      });
    return map;
  }, [vacations, holidays, year]);

  // Feiertags-Map (für Verrechnung gegen Töpfe)
  const holidayFactorByIso = useMemo(() => {
    const m = new Map<string, number>();
    holidays.forEach((h) => m.set(h.date, Number(h.factor)));
    return m;
  }, [holidays]);

  // Pro Mitarbeiter: Verrechnung Überstd-VJ → Resturlaub-VJ → Jahresurlaub
  const allocationByEmployee = useMemo(() => {
    const map: Record<string, ReturnType<typeof allocateVacation>> = {};
    employees.forEach((emp) => {
      const bal =
        balances.find((b) => b.employee_id === emp.id) ?? {
          employee_id: emp.id,
          year,
          vacation_days_year: 30,
          vacation_days_carryover: 0,
          overtime_carryover: 0,
          overtime_reserve_hours: 0,
        };
      const empVacs = vacations.filter((v) => v.employee_id === emp.id);
      map[emp.id] = allocateVacation({
        vacations: empVacs,
        holidayFactorByIso,
        weeklyHours: Number(emp.weekly_hours) || 40,
        overtimeCarryoverHours: Number(bal.overtime_carryover) || 0,
        restCarryoverDays: Number(bal.vacation_days_carryover) || 0,
        yearlyVacationDays: Number(bal.vacation_days_year) || 0,
        overtimeReserveHours: Number((bal as any).overtime_reserve_hours) || 0,
        year,
      });
    });
    return map;
  }, [vacations, balances, employees, holidayFactorByIso, year]);

  // Pro Mitarbeiter: aktueller (kumulativer) Überstundensaldo des Jahres
  // — nur Anzeige, NICHT in die Verrechnung einbezogen.
  const currentOvertimeByEmployee = useMemo(() => {
    const map: Record<string, number> = {};
    employees.forEach((emp) => {
      const empEntries = timeEntries.filter((t) => t.employee_id === emp.id);
      const empVacs = vacations.filter((v) => v.employee_id === emp.id);
      map[emp.id] = computeYearOvertimeBalance({
        employee: emp as any,
        entries: empEntries,
        vacations: empVacs,
        holidayFactorByIso,
        year,
      });
    });
    return map;
  }, [timeEntries, vacations, employees, holidayFactorByIso, year]);

  const submit = async () => {
    if (!current) {
      toast.error("Nicht angemeldet");
      return;
    }
    if (!empId || !start || !end) {
      toast.error("Bitte alle Felder ausfüllen");
      return;
    }
    if (end < start) {
      toast.error("Enddatum vor Startdatum");
      return;
    }
    // Mitarbeiter dürfen nur für sich selbst Urlaub eintragen
    const targetEmployeeId = current.is_admin ? empId : current.id;
    const { error } = await supabase.from("vacation_entries").insert({
      employee_id: targetEmployeeId,
      start_date: start,
      end_date: end,
      type,
      half_day: halfDay,
      note: note || null,
    });
    if (error) {
      toast.error("Fehler beim Speichern");
      return;
    }
    toast.success("Eintrag gespeichert");
    setOpen(false);
    setNote("");
    setHalfDay(false);
    load();
  };

  const remove = async (id: string) => {
    const entry = vacations.find((v) => v.id === id);
    const isOwn = entry && current && entry.employee_id === current.id;
    if (!current?.is_admin && !isOwn) {
      toast.error("Du darfst nur eigene Einträge löschen");
      return;
    }
    // Bereits angetretene/vergangene Einträge dürfen NICHT mehr gelöscht werden
    // (weder Mitarbeiter noch Admin). Maßgeblich ist das Startdatum: liegt es
    // heute oder früher, gilt der Urlaub als „genommen".
    if (entry) {
      const todayIso = format(new Date(), "yyyy-MM-dd");
      if (entry.start_date <= todayIso) {
        toast.error("Bereits genommene Einträge können nicht mehr gelöscht werden");
        return;
      }
    }
    const ok = await confirm({ title: "Eintrag wirklich löschen?" });
    if (!ok) return;
    await supabase.from("vacation_entries").delete().eq("id", id);
    load();
  };

  const updateBalance = async (
    employee_id: string,
    field: "vacation_days_year" | "vacation_days_carryover" | "overtime_carryover" | "overtime_reserve_hours",
    value: number,
    opts: { allowSelf?: boolean } = {},
  ) => {
    // Reserve darf der Mitarbeiter selbst setzen — alle anderen Felder nur Admin
    const isReserve = field === "overtime_reserve_hours";
    const isOwn = current?.id === employee_id;
    const allowed = current?.is_admin || (isReserve && isOwn && opts.allowSelf);
    if (!allowed) {
      toast.error(isReserve ? "Du darfst nur deine eigene Reserve ändern" : "Nur Admins dürfen Kontingente ändern");
      load();
      return;
    }
    const existing = balances.find((b) => b.employee_id === employee_id);
    if (existing) {
      const patch: Record<string, number> = { [field]: value };
      await supabase
        .from("employee_balances")
        .update(patch as any)
        .eq("employee_id", employee_id)
        .eq("year", year);
    } else {
      const row = {
        employee_id,
        year,
        vacation_days_year: 30,
        vacation_days_carryover: 0,
        overtime_carryover: 0,
        overtime_reserve_hours: 0,
      };
      (row as any)[field] = value;
      await supabase.from("employee_balances").insert(row);
    }
    load();
  };

  const getBalance = (eid: string): Balance => {
    return (
      balances.find((b) => b.employee_id === eid) ?? {
        employee_id: eid,
        year,
        vacation_days_year: 30,
        vacation_days_carryover: 0,
        overtime_carryover: 0,
        overtime_reserve_hours: 0,
      }
    );
  };

  const [helpOpen, setHelpOpen] = useState(false);

  // Interaktiver Urlaubs-Rechner im Hilfe-Dialog
  const [calcMode, setCalcMode] = useState<"teilzeit" | "minijob_fest" | "minijob_avg">("teilzeit");
  const [calcInputType, setCalcInputType] = useState<"tage" | "stunden">("tage");
  const [calcDays, setCalcDays] = useState("3");          // Arbeitstage/Woche bei Teilzeit oder Minijob fest
  const [calcAvgDays, setCalcAvgDays] = useState("1.5"); // Ø Arbeitstage/Woche bei wechselnden Tagen
  const [calcFulltimeDays, setCalcFulltimeDays] = useState("30"); // Vollzeit-Anspruch als Basis
  // Stunden-Eingabe: gesamte Wochenstunden + Stunden pro Arbeitstag → Arbeitstage/Woche
  const [calcWeeklyHours, setCalcWeeklyHours] = useState("10");
  const [calcHoursPerDay, setCalcHoursPerDay] = useState("5");

  const calcResult = useMemo(() => {
    const base = parseFloat(calcFulltimeDays.replace(",", ".")) || 0;
    let days = 0;
    if (calcInputType === "stunden") {
      const wh = parseFloat(calcWeeklyHours.replace(",", ".")) || 0;
      const hpd = parseFloat(calcHoursPerDay.replace(",", ".")) || 0;
      if (wh > 0 && hpd > 0) days = wh / hpd;
    } else {
      const daysInput = calcMode === "minijob_avg" ? calcAvgDays : calcDays;
      days = parseFloat(daysInput.replace(",", ".")) || 0;
    }
    if (base <= 0 || days <= 0) return null;
    // Auf max. 5 Arbeitstage begrenzen (mehr als 5/Woche gibt's nicht)
    const daysCapped = Math.min(days, 5);
    const result = (base / 5) * daysCapped;
    // Auf halbe Tage runden (üblich)
    const rounded = Math.round(result * 2) / 2;
    // Gesetzlicher Mindestanspruch: 4 Wochen × Arbeitstage/Woche (BUrlG § 3)
    const legalMin = 4 * daysCapped;
    const legalMinRounded = Math.round(legalMin * 2) / 2;
    const belowMin = rounded < legalMinRounded - 0.01;
    return {
      raw: result,
      rounded,
      base,
      days: daysCapped,
      daysRaw: days,
      legalMin: legalMinRounded,
      belowMin,
      finalValue: belowMin ? legalMinRounded : rounded,
    };
  }, [calcMode, calcInputType, calcDays, calcAvgDays, calcFulltimeDays, calcWeeklyHours, calcHoursPerDay]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Urlaubsplaner</h1>
        <div className="flex gap-2">
          {current?.is_admin && (
            <Button
              variant="outline"
              className="h-11"
              onClick={() => setHelpOpen(true)}
              aria-label="Wie Urlaub bei Vollzeit, Teilzeit und Minijob berechnen"
            >
              <HelpCircle className="mr-1 h-4 w-4" /> Wie rechnen?
            </Button>
          )}
          <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
            <SelectTrigger className="h-11 w-28"><SelectValue /></SelectTrigger>
            <SelectContent>
              {[2025, 2026, 2027].map((y) => (
                <SelectItem key={y} value={String(y)}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button className="h-11"><Plus className="mr-1 h-4 w-4" /> Neuer Eintrag</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Urlaub / Abwesenheit</DialogTitle></DialogHeader>
              <div className="space-y-4">
                <div>
                  <Label>Mitarbeiter</Label>
                  <Select
                    value={current?.is_admin ? empId : current?.id ?? ""}
                    onValueChange={setEmpId}
                    disabled={!current?.is_admin}
                  >
                    <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(current?.is_admin ? employees : employees.filter((e) => e.id === current?.id)).map((e) => (
                        <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!current?.is_admin && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Du kannst nur Einträge für dich selbst anlegen.
                    </p>
                  )}
                </div>
                <div>
                  <Label>Art</Label>
                  <Select value={type} onValueChange={setType}>
                    <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(TYPE_META).map(([k, m]) => (
                        <SelectItem key={k} value={k}>{m.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Von</Label>
                    <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-11" />
                  </div>
                  <div>
                    <Label>Bis</Label>
                    <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="h-11" />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={halfDay} onChange={(e) => setHalfDay(e.target.checked)} className="h-4 w-4" />
                  Nur halber Tag
                </label>
                <div>
                  <Label>Notiz (optional)</Label>
                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
                </div>
              </div>
              <DialogFooter>
                <Button onClick={submit} className="h-11 w-full">Speichern</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {!current?.is_admin && (
        <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          Du kannst eigene Urlaube/Abwesenheiten eintragen und – solange sie noch nicht begonnen haben – wieder löschen. Bereits genommene Einträge bleiben erhalten. Die Urlaubskonten (Jahresurlaub, Resturlaub, Überstunden) kann nur der Admin ändern.
        </div>
      )}

      {/* Kontingente */}
      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle>Urlaubskonten {year}</CardTitle>
          <p className="text-xs text-muted-foreground">
            Genommene Urlaubstage werden in dieser Reihenfolge verbraucht:{" "}
            <strong>1. Überstunden Vorjahr</strong> →{" "}
            <strong>2. Resturlaub Vorjahr</strong> →{" "}
            <strong>3. Jahresurlaub</strong>. Jeder Mitarbeiter kann zusätzlich
            eine <strong>Überstunden-Reserve</strong> (0–60 h) festlegen, die
            nicht in Urlaub umgerechnet wird.
          </p>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {(current?.is_admin ? employees : employees.filter((e) => e.id === current?.id)).map((emp) => {
              const bal = getBalance(emp.id);
              const alloc = allocationByEmployee[emp.id] ?? {
                takenDays: 0,
                usedOvertimeHours: 0,
                usedRestDays: 0,
                usedYearlyDays: 0,
                remainingOvertimeHours: Number(bal.overtime_carryover) || 0,
                remainingRestDays: Number(bal.vacation_days_carryover) || 0,
                remainingYearlyDays: Number(bal.vacation_days_year) || 0,
              };
              const currentOvertime = currentOvertimeByEmployee[emp.id] ?? 0;
              const salaryType = (emp as any).salary_type === "monatlich" ? "monatlich" : "vollzeit";
              const weekly = Number(emp.weekly_hours) || 0;
              return (
                <div key={emp.id} className="rounded-lg border bg-card p-3">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold"
                      style={{ backgroundColor: `#${emp.color}`, color: getReadableTextColor(emp.color) }}>
                      {emp.name[0]}
                    </span>
                    <div className="flex-1 font-semibold">{emp.name}</div>
                    <Badge variant="outline" className="text-xs">
                      {salaryType === "monatlich"
                        ? `Monatslohn · ${Number((emp as any).monthly_hours ?? 0)} h/Mon.`
                        : weekly === 40
                          ? "Vollzeit · 40 h/Wo."
                          : `Teilzeit · ${weekly} h/Wo.`}
                    </Badge>
                    <Badge variant="outline" className={cn(alloc.remainingYearlyDays < 0 && "border-destructive text-destructive")}>
                      Genommen: {alloc.takenDays.toFixed(1)} Tage
                    </Badge>
                  </div>

                  {/* Eingabefelder für Töpfe (nur Admin änderbar) */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div>
                      <Label className="text-xs">Jahresurlaub</Label>
                      <Input
                        key={`vy-${emp.id}-${year}-${bal.vacation_days_year}`}
                        type="number"
                        step="0.5"
                        defaultValue={bal.vacation_days_year}
                        onBlur={(e) => updateBalance(emp.id, "vacation_days_year", Number(e.target.value))}
                        className="h-10"
                        disabled={!current?.is_admin}
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Resturlaub Vorjahr</Label>
                      <Input
                        key={`vc-${emp.id}-${year}-${bal.vacation_days_carryover}`}
                        type="number"
                        step="0.5"
                        defaultValue={bal.vacation_days_carryover}
                        onBlur={(e) => updateBalance(emp.id, "vacation_days_carryover", Number(e.target.value))}
                        className="h-10"
                        disabled={!current?.is_admin}
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Überstd. Vorjahr (h)</Label>
                      <Input
                        key={`oc-${emp.id}-${year}-${bal.overtime_carryover}`}
                        type="number"
                        step="0.25"
                        defaultValue={bal.overtime_carryover}
                        onBlur={(e) => updateBalance(emp.id, "overtime_carryover", Number(e.target.value))}
                        className="h-10"
                        disabled={!current?.is_admin}
                      />
                    </div>
                  </div>

                  {/* Verrechnungs-Aufschlüsselung */}
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <PoolBox
                      label="Überstd. Vorjahr"
                      unit="h"
                      total={Number(bal.overtime_carryover) || 0}
                      used={alloc.usedOvertimeHours}
                      remaining={alloc.remainingOvertimeHours}
                      colorClass="border-primary/40 bg-primary/5"
                    />
                    <PoolBox
                      label="Resturlaub Vorjahr"
                      unit="Tg"
                      total={Number(bal.vacation_days_carryover) || 0}
                      used={alloc.usedRestDays}
                      remaining={alloc.remainingRestDays}
                      colorClass="border-warning/40 bg-warning/10"
                    />
                    <PoolBox
                      label="Jahresurlaub"
                      unit="Tg"
                      total={Number(bal.vacation_days_year) || 0}
                      used={alloc.usedYearlyDays}
                      remaining={alloc.remainingYearlyDays}
                      colorClass="border-success/40 bg-success/10"
                    />
                  </div>

                  {/* Überstunden-Reserve: Mitarbeiter darf für sich selbst, Admin für alle */}
                  {(() => {
                    const reserve = Number((bal as any).overtime_reserve_hours) || 0;
                    const canEdit = current?.is_admin || current?.id === emp.id;
                    return (
                      <div className="mt-3 rounded-md border border-primary/30 bg-primary/5 p-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs">
                            <div className="font-semibold">Überstunden-Reserve</div>
                            <div className="text-muted-foreground">
                              Wird <strong>nicht</strong> in Urlaubstage umgerechnet (Rücklage).
                            </div>
                          </div>
                          <Badge variant="outline" className="font-bold tabular-nums">
                            {reserve} h
                          </Badge>
                        </div>
                        <div className="mt-2 grid grid-cols-7 gap-1">
                          {[0, 10, 20, 30, 40, 50, 60].map((h) => (
                            <button
                              key={h}
                              type="button"
                              disabled={!canEdit}
                              onClick={() => updateBalance(emp.id, "overtime_reserve_hours", h, { allowSelf: true })}
                              className={cn(
                                "h-10 rounded-md border text-xs font-medium transition-colors",
                                reserve === h
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-card hover:bg-muted",
                                !canEdit && "cursor-not-allowed opacity-60",
                              )}
                              aria-label={`${h} Stunden Reserve`}
                            >
                              {h}
                            </button>
                          ))}
                        </div>
                        {!canEdit && (
                          <p className="mt-1 text-[10px] text-muted-foreground">
                            Nur der Mitarbeiter selbst (oder Admin) darf die Reserve setzen.
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {/* Aktueller Überstundensaldo des laufenden Jahres */}
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-dashed bg-muted/30 p-2 text-xs">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Hourglass className="h-3.5 w-3.5" />
                      <span>
                        Überstundensaldo {year} (nur abgeschlossene Monate, wird Ende des Jahres automatisch übernommen):
                      </span>
                    </div>
                    <span className={cn(
                      "font-bold tabular-nums",
                      currentOvertime >= 0 ? "text-success" : "text-destructive",
                    )}>
                      {currentOvertime >= 0 ? "+" : ""}{currentOvertime.toFixed(2)} h
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>


      {/* Eintragsliste */}
      <Card className="shadow-soft">
        <CardHeader><CardTitle>Abwesenheiten {year}</CardTitle></CardHeader>
        <CardContent>
          {(() => {
            const visibleVacations = current?.is_admin
              ? vacations
              : vacations.filter((v) => v.employee_id === current?.id);
            if (visibleVacations.length === 0) {
              return <div className="py-8 text-center text-sm text-muted-foreground">Noch keine Einträge</div>;
            }
            return (
              <div className="space-y-2">
                {visibleVacations.map((v) => {
                  const emp = employees.find((e) => e.id === v.employee_id);
                  const meta = TYPE_META[v.type] ?? TYPE_META.urlaub;
                  const Icon = meta.icon;
                  const days = countWorkdays(v.start_date, v.end_date, v.half_day);
                  const isOwn = v.employee_id === current?.id;
                  const todayIso = format(new Date(), "yyyy-MM-dd");
                  const alreadyTaken = v.start_date <= todayIso;
                  const canDelete = (current?.is_admin || isOwn) && !alreadyTaken;
                  return (
                    <div key={v.id} className="flex items-center gap-3 rounded-lg border bg-card p-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                        style={{ backgroundColor: `#${emp?.color ?? "ccc"}`, color: getReadableTextColor(emp?.color) }}>
                        {emp?.name[0]}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          {emp?.name}
                          <Badge variant="outline" className={cn("gap-1", meta.color)}>
                            <Icon className="h-3 w-3" />{meta.label}
                          </Badge>
                          {alreadyTaken && (
                            <Badge variant="secondary" className="text-[10px]">genommen</Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {format(parseISO(v.start_date), "dd.MM.yyyy", { locale: de })}
                          {v.start_date !== v.end_date && ` – ${format(parseISO(v.end_date), "dd.MM.yyyy", { locale: de })}`}
                          {" · "}{days.toFixed(1)} {days === 1 ? "Tag" : "Tage"}
                          {v.half_day && " (halb)"}
                        </div>
                        {v.note && <div className="mt-1 text-xs italic text-muted-foreground">{v.note}</div>}
                      </div>
                      {canDelete && (
                        <Button variant="ghost" size="icon" onClick={() => remove(v.id)} aria-label="Löschen">
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </CardContent>
      </Card>

      {/* Hilfe-Dialog: Wie Urlaubstage berechnen? */}
      <Dialog open={helpOpen && !!current?.is_admin} onOpenChange={setHelpOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Calculator className="h-5 w-5 text-primary" />
              Urlaubstage richtig berechnen & eintragen
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-5 text-sm leading-relaxed">
            <section className="space-y-2">
              <h3 className="font-bold text-base">Grundregel</h3>
              <p className="text-muted-foreground">
                Urlaub wird in <strong>Arbeitstagen</strong> gezählt, nicht in Stunden.
                Das gesetzliche Minimum (BUrlG, 5-Tage-Woche) sind <strong>20 Tage/Jahr</strong>,
                üblich in der Tischlerei sind <strong>30 Tage/Jahr</strong>.
              </p>
              <div className="rounded-md border bg-muted/40 p-3 font-mono text-xs">
                Anspruch = (Jahresurlaub bei Vollzeit ÷ 5) × Arbeitstage pro Woche
              </div>
            </section>

            {/* Interaktiver Rechner */}
            <section className="space-y-3 rounded-lg border-2 border-primary/40 bg-primary/5 p-3">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Calculator className="h-4 w-4 text-primary" />
                Urlaubs-Rechner
              </h3>
              <p className="text-xs text-muted-foreground">
                Modus wählen, Werte eingeben — der Anspruch wird automatisch berechnet.
              </p>

              <div className="grid grid-cols-1 gap-2">
                <Label className="text-xs">Modus</Label>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { v: "teilzeit", l: "Teilzeit" },
                    { v: "minijob_fest", l: "Minijob fest" },
                    { v: "minijob_avg", l: "Minijob Ø" },
                  ].map((m) => (
                    <button
                      key={m.v}
                      type="button"
                      onClick={() => setCalcMode(m.v as any)}
                      className={cn(
                        "h-10 rounded-md border text-xs font-medium transition-colors",
                        calcMode === m.v
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card hover:bg-muted",
                      )}
                    >
                      {m.l}
                    </button>
                  ))}
                </div>
              </div>

              <Tabs value={calcInputType} onValueChange={(v) => setCalcInputType(v as "tage" | "stunden")}>
                <TabsList className="grid w-full grid-cols-2 h-10">
                  <TabsTrigger value="tage" className="text-xs">Eingabe in Tagen</TabsTrigger>
                  <TabsTrigger value="stunden" className="text-xs">Eingabe in Stunden</TabsTrigger>
                </TabsList>

                <TabsContent value="tage" className="mt-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="text-xs">Vollzeit-Urlaub (Basis)</Label>
                      <Input
                        type="number"
                        step="1"
                        min="0"
                        inputMode="decimal"
                        value={calcFulltimeDays}
                        onChange={(e) => setCalcFulltimeDays(e.target.value)}
                        className="h-11"
                      />
                      <p className="mt-1 text-[10px] text-muted-foreground">üblich: 30</p>
                    </div>
                    <div>
                      <Label className="text-xs">
                        {calcMode === "minijob_avg" ? "Ø Tage/Woche" : "Arbeitstage/Woche"}
                      </Label>
                      <Input
                        type="number"
                        step="0.5"
                        min="0"
                        max="7"
                        inputMode="decimal"
                        value={calcMode === "minijob_avg" ? calcAvgDays : calcDays}
                        onChange={(e) => {
                          if (calcMode === "minijob_avg") setCalcAvgDays(e.target.value);
                          else setCalcDays(e.target.value);
                        }}
                        className="h-11"
                      />
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {calcMode === "minijob_avg" ? "z.B. 1,5" : "z.B. 3"}
                      </p>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="stunden" className="mt-3">
                  <div className="grid grid-cols-1 gap-3">
                    <div>
                      <Label className="text-xs">Vollzeit-Urlaub (Basis)</Label>
                      <Input
                        type="number"
                        step="1"
                        min="0"
                        inputMode="decimal"
                        value={calcFulltimeDays}
                        onChange={(e) => setCalcFulltimeDays(e.target.value)}
                        className="h-11"
                      />
                      <p className="mt-1 text-[10px] text-muted-foreground">üblich: 30</p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs">Stunden/Woche</Label>
                        <Input
                          type="number"
                          step="0.5"
                          min="0"
                          inputMode="decimal"
                          value={calcWeeklyHours}
                          onChange={(e) => setCalcWeeklyHours(e.target.value)}
                          className="h-11"
                        />
                        <p className="mt-1 text-[10px] text-muted-foreground">z.B. 10 (Minijob 40 h/Monat)</p>
                      </div>
                      <div>
                        <Label className="text-xs">Stunden pro Arbeitstag</Label>
                        <Input
                          type="number"
                          step="0.5"
                          min="0"
                          inputMode="decimal"
                          value={calcHoursPerDay}
                          onChange={(e) => setCalcHoursPerDay(e.target.value)}
                          className="h-11"
                        />
                        <p className="mt-1 text-[10px] text-muted-foreground">z.B. 5 → 2 Tage/Woche</p>
                      </div>
                    </div>
                    {calcResult && (
                      <div className="rounded-md border bg-muted/40 p-2 text-[11px] text-muted-foreground font-mono">
                        Umrechnung: {calcWeeklyHours} h ÷ {calcHoursPerDay} h = {calcResult.daysRaw.toFixed(2)} Arbeitstage/Woche
                        {calcResult.daysRaw > 5 && " (auf 5 begrenzt)"}
                      </div>
                    )}
                  </div>
                </TabsContent>
              </Tabs>

              {calcResult && (
                <div className="rounded-md border bg-card p-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold">Berechnet (anteilig):</span>
                    <span className="text-2xl font-bold tabular-nums text-primary">
                      {calcResult.rounded.toFixed(1)} <span className="text-sm font-normal text-muted-foreground">Tage</span>
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    {calcResult.base} ÷ 5 × {calcResult.days} = {calcResult.raw.toFixed(2)}
                    {calcResult.raw !== calcResult.rounded && ` → gerundet ${calcResult.rounded.toFixed(1)}`}
                  </div>

                  <div className="flex items-baseline justify-between gap-2 border-t pt-2">
                    <span className="text-xs text-muted-foreground">Gesetzl. Mindestanspruch (BUrlG):</span>
                    <span className="text-sm font-semibold tabular-nums">
                      {calcResult.legalMin.toFixed(1)} Tage
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    4 Wochen × {calcResult.days} Tage/Woche = {calcResult.legalMin.toFixed(1)}
                  </div>

                  {calcResult.belowMin ? (
                    <Alert variant="destructive" className="py-2">
                      <AlertTriangle className="h-4 w-4" />
                      <AlertDescription className="text-xs">
                        Berechneter Wert ({calcResult.rounded.toFixed(1)}) liegt <strong>unter dem gesetzlichen Mindestanspruch</strong>.
                        Bitte mindestens <strong>{calcResult.legalMin.toFixed(1)} Tage</strong> eintragen.
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Alert className="py-2 border-primary/40 bg-primary/5">
                      <CheckCircle2 className="h-4 w-4 text-primary" />
                      <AlertDescription className="text-xs">
                        Wert liegt über dem gesetzlichen Minimum — passt.
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="rounded-md bg-primary/10 border border-primary/30 p-2">
                    <p className="text-xs">
                      👉 Eintragen als <strong>„Jahresurlaub"</strong>:{" "}
                      <span className="text-base font-bold text-primary tabular-nums">
                        {calcResult.finalValue.toFixed(1)} Tage
                      </span>
                    </p>
                  </div>
                </div>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="font-bold text-base">1. Vollzeit (40 h, Mo–Fr)</h3>
              <p>Voller Anspruch — z.B. <strong>30 Tage</strong>. Jeder eingetragene Urlaubstag zählt 1 Tag.</p>
            </section>

            <section className="space-y-2">
              <h3 className="font-bold text-base">2. Teilzeit (feste Tage, weniger Stunden)</h3>
              <p>
                Wer an allen 5 Werktagen arbeitet (nur weniger Stunden pro Tag), bekommt <strong>volle 30 Tage</strong>.
                Wer weniger Tage arbeitet, bekommt anteilig:
              </p>
              <div className="rounded-md border bg-card p-3">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left">
                      <th className="py-1 pr-2">Arbeitstage/Woche</th>
                      <th className="py-1 pr-2">Anspruch (bei 30 Vollzeit-Tagen)</th>
                      <th className="py-1">Rechnung</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    <tr><td className="py-1">5</td><td className="py-1">30 Tage</td><td className="py-1 text-muted-foreground">30 ÷ 5 × 5</td></tr>
                    <tr><td className="py-1">4</td><td className="py-1">24 Tage</td><td className="py-1 text-muted-foreground">30 ÷ 5 × 4</td></tr>
                    <tr><td className="py-1">3</td><td className="py-1">18 Tage</td><td className="py-1 text-muted-foreground">30 ÷ 5 × 3</td></tr>
                    <tr><td className="py-1">2</td><td className="py-1">12 Tage</td><td className="py-1 text-muted-foreground">30 ÷ 5 × 2</td></tr>
                    <tr><td className="py-1">1</td><td className="py-1">6 Tage</td><td className="py-1 text-muted-foreground">30 ÷ 5 × 1</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">
                <strong>Wichtig:</strong> Bei Teilzeit mit festen Tagen einfach den passenden Wert oben in „Jahresurlaub" eintragen.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="font-bold text-base">3. Minijob / flexibler Monatslohn</h3>
              <p>
                Auch Minijobber haben <strong>vollen Urlaubsanspruch</strong> — anteilig zu ihren Arbeitstagen.
                Da bei Monatslohn die Tage oft variieren, gibt es zwei gängige Wege:
              </p>
              <div className="space-y-2 pl-4">
                <div>
                  <p className="font-semibold">a) Feste Arbeitstage pro Woche (häufigster Fall)</p>
                  <p className="text-muted-foreground text-xs">
                    Z.B. immer Di + Do = 2 Tage/Woche → <strong>12 Urlaubstage/Jahr</strong>.
                    Trag „12" oben in „Jahresurlaub" ein. Bei Urlaub einfach die freien Tage eintragen.
                  </p>
                </div>
                <div>
                  <p className="font-semibold">b) Wechselnde Tage</p>
                  <p className="text-muted-foreground text-xs">
                    Durchschnittliche Arbeitstage/Woche der letzten 3 Monate ermitteln, dann gleiche Formel:
                    <br />
                    <span className="font-mono">Anspruch = 30 ÷ 5 × Ø-Arbeitstage</span>
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Beispiel: Ø 1,5 Tage/Woche → 30 ÷ 5 × 1,5 = <strong>9 Tage/Jahr</strong>.
                  </p>
                </div>
              </div>
              <div className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-foreground">
                <strong>Stunden vs. Tage:</strong> Bei Monatslohn werden Überstunden monatlich gerechnet
                (Ist-Stunden vs. vereinbarte Monatsstunden) — Urlaub bleibt aber immer in <strong>Tagen</strong>.
                Ein Urlaubstag = ein Tag, an dem normalerweise gearbeitet worden wäre.
              </div>
            </section>

            {/* Tarif Tischlerhandwerk NRW — Berufsjahr-Staffelung */}
            <section className="space-y-2 rounded-lg border-2 border-accent/40 bg-accent/5 p-3">
              <h3 className="font-bold text-base flex items-center gap-2">
                🪚 Tarif Tischlerhandwerk NRW
              </h3>
              <p className="text-xs text-muted-foreground">
                Im Holz- und kunststoffverarbeitenden Handwerk (Tischlerhandwerk) NRW richtet sich
                der Urlaubsanspruch nach <strong>Berufsjahren</strong> (Quelle: Tarifregister NRW,
                Stand Mai 2025: <strong>26–31 Arbeitstage</strong>, gestaffelt nach Berufsjahren).
                Die Staffelung erhöht sich nach dem Lehrabschluss in der Regel <strong>alle 2 Jahre</strong>
                um einen Tag, bis zum tariflichen Höchstsatz.
              </p>
              <div className="rounded-md border bg-card p-3">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left">
                      <th className="py-1 pr-2">Berufsjahr (nach Gesellenprüfung)</th>
                      <th className="py-1">Urlaubstage / Jahr</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    <tr><td className="py-1">1. Berufsjahr (Lehre / Anfangsjahr)</td><td className="py-1">26 Tage</td></tr>
                    <tr><td className="py-1">2.–3. Berufsjahr</td><td className="py-1">27 Tage</td></tr>
                    <tr><td className="py-1">4.–5. Berufsjahr</td><td className="py-1">28 Tage</td></tr>
                    <tr><td className="py-1">6.–7. Berufsjahr</td><td className="py-1">29 Tage</td></tr>
                    <tr><td className="py-1">8.–9. Berufsjahr</td><td className="py-1">30 Tage</td></tr>
                    <tr><td className="py-1">ab 10. Berufsjahr</td><td className="py-1 font-semibold">31 Tage (Höchstsatz)</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-foreground space-y-1">
                <p>
                  <strong>Wichtig:</strong> Die genaue Stufung (welches Berufsjahr → wie viele Tage)
                  steht im aktuellen <strong>Manteltarifvertrag (MTV) Tischlerhandwerk Nordwestdeutschland</strong>.
                  Diese Tabelle zeigt das übliche Schema — bitte mit dem aktuell gültigen MTV
                  (über Tischler NRW / die Innung) abgleichen, falls einzelne Stufen abweichen.
                </p>
                <p>
                  <strong>Jugendliche unter 18:</strong> nach Jugendarbeitsschutzgesetz mind.
                  25–30 Werktage je nach Alter (16 J. → 27 WT, 17 J. → 25 WT, ≥18 J. → tariflich).
                </p>
                <p>
                  <strong>Schwerbehinderte:</strong> + 5 zusätzliche Arbeitstage gesetzlicher
                  Zusatzurlaub (§ 208 SGB IX).
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                💡 Bei Teilzeit/Minijob den passenden Tarif-Wert (z.B. 28) als „Vollzeit-Basis"
                im Rechner oben eintragen — der Anspruch wird dann anteilig berechnet.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="font-bold text-base">4. Eintragen im System</h3>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>Oben rechts auf <strong>„Neuer Eintrag"</strong> klicken.</li>
                <li>Mitarbeiter, Art (Urlaub/Krank/…), Von–Bis wählen.</li>
                <li>Wochenenden und ganze Feiertage werden automatisch <strong>nicht</strong> mitgezählt.</li>
                <li>Halbe Tage über die Checkbox „Nur halber Tag".</li>
                <li>Das Feld <strong>„Genommen"</strong> oben aktualisiert sich automatisch.</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h3 className="font-bold text-base">5. Wer darf was?</h3>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>Jeder Mitarbeiter kann eigene Einträge anlegen.</li>
                <li>Nur Admin kann Einträge anderer löschen und Kontingente ändern.</li>
              </ul>
            </section>
          </div>
          <DialogFooter>
            <Button onClick={() => setHelpOpen(false)} className="h-11 w-full">Verstanden</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
