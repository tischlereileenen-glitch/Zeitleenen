import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, type Employee } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Star, Calendar as CalendarIcon, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmProvider";
import { getReadableTextColor, getTintedStatusTextColor } from "@/lib/colorContrast";
import {
  format, startOfMonth, endOfMonth, eachDayOfInterval, getDay, isSameDay,
  startOfWeek, endOfWeek, addDays, addMonths, subMonths, addWeeks, subWeeks,
  startOfYear, endOfYear, addYears, subYears,
} from "date-fns";
import { de } from "date-fns/locale";
import { offlineInsert } from "@/lib/offlineMutate";

type View = "tag" | "woche" | "monat" | "jahr";
type Holiday = { date: string; name: string; factor: number };
type Vacation = { employee_id: string; start_date: string; end_date: string; type: string; half_day: boolean; note?: string | null };

// Eigene Farb-Klassen je Abwesenheitstyp (passend zur Monatsübersicht)
const VAC_BG: Record<string, string> = {
  urlaub: "vac-urlaub-bg",
  krank: "vac-krank-bg",
  sonderurlaub: "vac-sonderurlaub-bg",
  schule: "vac-schule-bg",
  unbezahlt: "vac-unbezahlt-bg",
};
const VAC_TEXT: Record<string, string> = {
  urlaub: "vac-urlaub-text",
  krank: "vac-krank-text",
  sonderurlaub: "vac-sonderurlaub-text",
  schule: "vac-schule-text",
  unbezahlt: "vac-unbezahlt-text",
};

const TYPE_LABELS: Record<string, string> = {
  urlaub: "U", krank: "K", sonderurlaub: "SU", unbezahlt: "–", schule: "S",
};
const TYPE_NAMES: Record<string, string> = {
  urlaub: "Urlaub", krank: "Krank", sonderurlaub: "Sonderurlaub",
  unbezahlt: "Unbezahlt", schule: "Schule / Fortbildung",
};

export default function Kalender() {
  const { current, employees } = useAuth();
  const confirm = useConfirm();
  const [view, setView] = useState<View>("monat");
  const [cursor, setCursor] = useState(new Date());
  const [filterEmp, setFilterEmp] = useState<string>("alle");
  const [detailEmp, setDetailEmp] = useState<Employee | null>(null);

  // Urlaubs-Dialog State
  const [vacDialog, setVacDialog] = useState<{
    open: boolean; empId: string; start: string; end: string; type: string; halfDay: boolean; note: string;
  }>({ open: false, empId: "", start: "", end: "", type: "urlaub", halfDay: false, note: "" });

  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [vacations, setVacations] = useState<Vacation[]>([]);

  // Daten für das ganze Jahr — für Jahresansicht und Detail-Sheet
  const [yearHolidays, setYearHolidays] = useState<Holiday[]>([]);
  const [yearVacations, setYearVacations] = useState<Vacation[]>([]);

  const range = useMemo(() => {
    if (view === "tag") return { start: cursor, end: cursor };
    if (view === "woche") return { start: startOfWeek(cursor, { weekStartsOn: 1 }), end: endOfWeek(cursor, { weekStartsOn: 1 }) };
    if (view === "jahr") return { start: startOfYear(cursor), end: endOfYear(cursor) };
    return { start: startOfMonth(cursor), end: endOfMonth(cursor) };
  }, [view, cursor]);

  const days = useMemo(() => eachDayOfInterval(range), [range]);

  const reload = async () => {
    const s = format(range.start, "yyyy-MM-dd");
    const e = format(range.end, "yyyy-MM-dd");
    const [h, v] = await Promise.all([
      supabase.from("holidays").select("date,name,factor").gte("date", s).lte("date", e),
      supabase.from("vacation_entries").select("employee_id,start_date,end_date,type,half_day,note")
        .or(`and(start_date.lte.${e},end_date.gte.${s})`),
    ]);
    setHolidays((h.data ?? []) as Holiday[]);
    setVacations((v.data ?? []) as Vacation[]);
  };

  const reloadYear = async () => {
    const ys = format(startOfYear(cursor), "yyyy-MM-dd");
    const ye = format(endOfYear(cursor), "yyyy-MM-dd");
    const [h, v] = await Promise.all([
      supabase.from("holidays").select("date,name,factor").gte("date", ys).lte("date", ye),
      supabase.from("vacation_entries").select("employee_id,start_date,end_date,type,half_day,note")
        .or(`and(start_date.lte.${ye},end_date.gte.${ys})`),
    ]);
    setYearHolidays((h.data ?? []) as Holiday[]);
    setYearVacations((v.data ?? []) as Vacation[]);
  };

  useEffect(() => { reload(); }, [range.start, range.end]);
  useEffect(() => { reloadYear(); }, [cursor.getFullYear()]);

  const openVacDialog = (iso: string, empId?: string) => {
    setVacDialog({
      open: true,
      empId: empId ?? current?.id ?? "",
      start: iso,
      end: iso,
      type: "urlaub",
      halfDay: false,
      note: "",
    });
  };

  const saveVacation = async () => {
    if (!vacDialog.empId) { toast.error("Bitte Mitarbeiter wählen"); return; }
    if (!vacDialog.start || !vacDialog.end) { toast.error("Bitte Datum wählen"); return; }
    if (vacDialog.end < vacDialog.start) { toast.error("Enddatum vor Startdatum"); return; }
    const result = await offlineInsert("vacation_entries", {
      employee_id: vacDialog.empId,
      start_date: vacDialog.start,
      end_date: vacDialog.end,
      type: vacDialog.type,
      half_day: vacDialog.halfDay,
      note: vacDialog.note || null,
    });
    if (result.queued) {
      toast.success("Offline gespeichert – wird synchronisiert");
      setVacations((prev) => [...prev, {
        employee_id: vacDialog.empId, start_date: vacDialog.start, end_date: vacDialog.end,
        type: vacDialog.type, half_day: vacDialog.halfDay, note: vacDialog.note || null,
      }]);
      setYearVacations((prev) => [...prev, {
        employee_id: vacDialog.empId, start_date: vacDialog.start, end_date: vacDialog.end,
        type: vacDialog.type, half_day: vacDialog.halfDay, note: vacDialog.note || null,
      }]);
    } else {
      toast.success("Eintrag gespeichert");
      await Promise.all([reload(), reloadYear()]);
    }
    setVacDialog({ ...vacDialog, open: false });
  };

  const deleteVacationsOnDay = async (empId: string, iso: string) => {
    const ok = await confirm({ title: "Abwesenheit an diesem Tag löschen?" });
    if (!ok) return;
    if (navigator.onLine) {
      const { error } = await supabase
        .from("vacation_entries")
        .delete()
        .eq("employee_id", empId)
        .lte("start_date", iso)
        .gte("end_date", iso);
      if (error) { toast.error("Fehler beim Löschen"); return; }
      toast.success("Gelöscht");
      await Promise.all([reload(), reloadYear()]);
    } else {
      toast.error("Löschen nur online möglich");
    }
  };

  const empFiltered = filterEmp === "alle" ? employees : employees.filter((e) => e.id === filterEmp);

  const navigate = (dir: -1 | 1) => {
    if (view === "tag") setCursor(addDays(cursor, dir));
    else if (view === "woche") setCursor(dir > 0 ? addWeeks(cursor, 1) : subWeeks(cursor, 1));
    else if (view === "jahr") setCursor(dir > 0 ? addYears(cursor, 1) : subYears(cursor, 1));
    else setCursor(dir > 0 ? addMonths(cursor, 1) : subMonths(cursor, 1));
  };

  const getDayInfo = (d: Date, holidayList: Holiday[] = holidays) => {
    const iso = format(d, "yyyy-MM-dd");
    const dow = getDay(d);
    const isWeekend = dow === 0 || dow === 6;
    const isSunday = dow === 0;
    const holiday = holidayList.find((h) => h.date === iso);
    return { iso, dow, isWeekend, isSunday, holiday, isToday: isSameDay(d, new Date()) };
  };

  const vacationFor = (empId: string, iso: string, list: Vacation[] = vacations) => {
    return list.find(
      // "schule" wird in der Kalenderübersicht NICHT angezeigt (nur im Urlaubsplaner)
      (v) => v.employee_id === empId && v.type !== "schule" && v.start_date <= iso && v.end_date >= iso,
    );
  };

  const headerLabel =
    view === "tag"
      ? format(cursor, "EEEE, dd. MMMM yyyy", { locale: de })
      : view === "woche"
        ? `KW ${format(cursor, "I", { locale: de })} · ${format(range.start, "dd.MM.")} – ${format(range.end, "dd.MM.yyyy")}`
        : view === "jahr"
          ? format(cursor, "yyyy")
          : format(cursor, "MMMM yyyy", { locale: de });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Kalenderübersicht</h1>
        <div className="flex flex-wrap gap-2">
          <Select value={filterEmp} onValueChange={setFilterEmp}>
            <SelectTrigger className="h-11 w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="alle">Alle Mitarbeiter</SelectItem>
              {employees.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Tabs
            value={view}
            onValueChange={(v) => {
              const next = v as View;
              // Beim Wechsel zur Jahresansicht direkt zum aktuellen Tag springen
              if (next === "jahr") setCursor(new Date());
              setView(next);
            }}
          >
            <TabsList className="h-11">
              <TabsTrigger value="tag">Tag</TabsTrigger>
              <TabsTrigger value="woche">Woche</TabsTrigger>
              <TabsTrigger value="monat">Monat</TabsTrigger>
              <TabsTrigger value="jahr">Jahr</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      <Card className="shadow-soft">
        <CardHeader>
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label="Zurück">
              <ChevronLeft />
            </Button>
            <CardTitle className="text-center text-base md:text-xl">{headerLabel}</CardTitle>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" onClick={() => setCursor(new Date())} className="h-9">Heute</Button>
              <Button variant="ghost" size="icon" onClick={() => navigate(1)} aria-label="Vor">
                <ChevronRight />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Legende — Stunden gibt's hier nirgends, nur Status-Markierungen */}
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="outline" className="gap-1 week-holiday-bg week-holiday-text border">
              <Star className="h-3 w-3" /> Feiertag
            </Badge>
            <Badge variant="outline" className="week-sat-bg">Samstag</Badge>
            <Badge variant="outline" className="week-sun-bg week-sun-text border">Sonntag</Badge>
            <Badge variant="outline" className="vac-urlaub-bg vac-urlaub-text border">U Urlaub</Badge>
            <Badge variant="outline" className="vac-krank-bg vac-krank-text border">K Krank</Badge>
            <Badge variant="outline" className="vac-sonderurlaub-bg vac-sonderurlaub-text border">SU Sonderurlaub</Badge>
            <Badge variant="outline" className="vac-unbezahlt-bg vac-unbezahlt-text border">– Unbezahlt</Badge>
          </div>

          {/* Monatsansicht: Grid mit allen Mitarbeitern pro Tag */}
          {view === "monat" && (() => {
            // Maximale Anzahl Abwesenheiten pro Tag im Monat ermitteln,
            // damit ALLE Tageskästchen die gleiche Höhe bekommen.
            let maxVacsPerDay = 0;
            days.forEach((d) => {
              const iso = format(d, "yyyy-MM-dd");
              const cnt = empFiltered.filter((e) => vacationFor(e.id, iso)).length;
              if (cnt > maxVacsPerDay) maxVacsPerDay = cnt;
            });
            // Basis-Höhe (Datum + ggf. Feiertagsname) + 22px pro Abwesenheits-Zeile
            const baseMin = 80;
            const perRow = 22;
            const cellMinHeight = Math.max(baseMin, 40 + maxVacsPerDay * perRow);

            return (
              <>
                <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted-foreground">
                  {["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"].map((d) => (
                    <div key={d} className="py-1 truncate" title={d}>
                      <span className="hidden md:inline">{d}</span>
                      <span className="md:hidden">{d.slice(0, 2)}</span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: (getDay(range.start) + 6) % 7 }).map((_, i) => <div key={`pad-${i}`} />)}
                  {days.map((d) => {
                    const info = getDayInfo(d);
                    const dayVacs = empFiltered
                      .map((emp) => ({ emp, vac: vacationFor(emp.id, info.iso) }))
                      .filter((x) => x.vac) as { emp: Employee; vac: Vacation }[];
                    const isRealHoliday = info.holiday && Number(info.holiday.factor) > 0;
                    return (
                      <div
                        key={info.iso}
                        style={{ minHeight: `${cellMinHeight}px` }}
                        className={cn(
                          "group rounded-lg border p-1 text-xs transition-colors relative",
                          info.isSunday && "week-sun-bg",
                          info.isWeekend && !info.isSunday && "week-sat-bg",
                          isRealHoliday && "week-holiday-bg",
                          info.isToday && "ring-2 ring-primary ring-offset-1",
                          !info.isWeekend && !isRealHoliday && "bg-card",
                        )}
                        title={info.holiday?.name}
                      >
                        <div className="flex items-center justify-between">
                          <span className={cn("font-bold", info.isSunday && "week-sun-text", isRealHoliday && "week-holiday-text")}>
                            {format(d, "d")}
                          </span>
                          <div className="flex items-center gap-0.5">
                            {isRealHoliday && <Star className="h-3 w-3 week-holiday-text" />}
                            {current && (
                              <button
                                type="button"
                                onClick={(ev) => { ev.stopPropagation(); openVacDialog(info.iso); }}
                                className="opacity-0 group-hover:opacity-100 hover:bg-primary/20 rounded p-0.5 transition-opacity"
                                title="Urlaub / Abwesenheit eintragen"
                                aria-label="Eintragen"
                              >
                                <Plus className="h-3 w-3 text-primary" />
                              </button>
                            )}
                          </div>
                        </div>
                        {info.holiday && (
                          <div className={cn("truncate text-[9px] font-semibold", isRealHoliday ? "week-holiday-text" : "text-muted-foreground italic")} title={info.holiday.name}>
                            {info.holiday.name}
                          </div>
                        )}
                        <div className="mt-0.5 flex flex-col gap-0.5">
                          {dayVacs.map(({ emp, vac }) => {
                            const typeName = TYPE_NAMES[vac!.type] ?? vac!.type;
                            return (
                              <button
                                key={emp.id}
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  if (ev.shiftKey && (current?.is_admin || current?.id === emp.id)) {
                                    deleteVacationsOnDay(emp.id, info.iso);
                                  } else {
                                    setDetailEmp(emp);
                                  }
                                }}
                                style={{
                                  backgroundColor: `#${emp.color}33`,
                                  borderColor: `#${emp.color}`,
                                  color: getTintedStatusTextColor(),
                                }}
                                className="flex min-h-6 items-center rounded border-2 px-1 py-0.5 text-[11px] font-bold leading-tight hover:bg-secondary/70"
                                title={`${emp.name} – ${typeName}${vac!.half_day ? " (½)" : ""}\nKlick: Details · Shift+Klick: Löschen`}
                              >
                                <span className="truncate">
                                  {emp.name[0]} · {typeName}{vac!.half_day && " ½"}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}

          {/* Wochenansicht: Spalten = Tage, Zeilen = Mitarbeiter — KEINE Stunden, nur Status */}
          {view === "woche" && (
            <div className="w-full overflow-x-auto">
              <table className="w-full border-collapse table-fixed text-xs sm:text-sm">
                <colgroup>
                  <col className="w-[16%]" />
                  {days.map((d) => (
                    <col key={format(d, "yyyy-MM-dd")} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    <th className="border-b p-2 text-left text-xs">Mitarbeiter</th>
                    {days.map((d) => {
                      const info = getDayInfo(d);
                      const isRealHoliday = info.holiday && Number(info.holiday.factor) > 0;
                      return (
                        <th
                          key={info.iso}
                          className={cn(
                            "border-b p-2 text-center text-xs",
                            info.isSunday && "week-sun-bg week-sun-text",
                            info.isWeekend && !info.isSunday && "week-sat-bg",
                            isRealHoliday && "week-holiday-bg week-holiday-text",
                            info.isToday && "ring-2 ring-primary ring-inset",
                          )}
                          title={info.holiday?.name}
                        >
                          <div className="font-semibold">{format(d, "EEEE", { locale: de })}</div>
                          <div className="text-base font-bold">{format(d, "d")}</div>
                          {isRealHoliday && <Star className="mx-auto h-3 w-3" />}
                          {info.holiday && !isRealHoliday && (
                            <div className="text-[9px] italic text-muted-foreground truncate">{info.holiday.name}</div>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {empFiltered.map((emp) => (
                    <tr key={emp.id} className="hover:bg-muted/30">
                      <td className="border-b p-2">
                        <button
                          type="button"
                          onClick={() => setDetailEmp(emp)}
                          className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-accent"
                          title="Mitarbeiter-Details öffnen"
                        >
                          <span className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold"
                            style={{ backgroundColor: `#${emp.color}`, color: getReadableTextColor(emp.color) }}>
                            {emp.name[0]}
                          </span>
                          <span className="text-xs font-medium">{emp.name}</span>
                        </button>
                      </td>
                      {days.map((d) => {
                        const info = getDayInfo(d);
                        const vac = vacationFor(emp.id, info.iso);
                        const canEdit = current?.is_admin || current?.id === emp.id;
                        return (
                          <td
                            key={info.iso}
                            className={cn(
                              "border-b p-1 text-center hover:bg-accent/40",
                              canEdit && "cursor-pointer",
                              info.isSunday && "week-sun-bg",
                              info.isWeekend && !info.isSunday && "week-sat-bg",
                              info.holiday && Number(info.holiday.factor) > 0 && "week-holiday-bg",
                            )}
                            onClick={(ev) => {
                              if (vac) {
                                if (ev.shiftKey && canEdit) deleteVacationsOnDay(emp.id, info.iso);
                                else setDetailEmp(emp);
                              } else if (canEdit) {
                                openVacDialog(info.iso, emp.id);
                              } else {
                                setDetailEmp(emp);
                              }
                            }}
                            title={vac ? "Klick: Details · Shift+Klick: Löschen" : canEdit ? "Klick: Urlaub eintragen" : ""}
                          >
                            {vac ? (
                              <Badge
                                variant="outline"
                                className="w-full justify-center border-2 px-1 text-[10px] font-bold leading-tight whitespace-normal break-words"
                                style={{
                                  backgroundColor: `#${emp.color}33`,
                                  borderColor: `#${emp.color}`,
                                  color: getTintedStatusTextColor(),
                                }}
                                title={`${emp.name} – ${TYPE_NAMES[vac.type] ?? vac.type}${vac.half_day ? " (½)" : ""}`}
                              >
                                <span>
                                  {TYPE_NAMES[vac.type] ?? vac.type}{vac.half_day && " ½"}
                                </span>
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground">·</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Tagesansicht: Pro Mitarbeiter Status — KEINE Stunden, keine Projekt-Liste */}
          {view === "tag" && (
            <div className="space-y-3">
              {(() => {
                const info = getDayInfo(cursor);
                const isRealHoliday = info.holiday && Number(info.holiday.factor) > 0;
                return (
                  <div
                    className={cn(
                      "rounded-lg border p-3 text-sm",
                      info.isSunday && "week-sun-bg week-sun-text",
                      info.isWeekend && !info.isSunday && "week-sat-bg",
                      isRealHoliday && "week-holiday-bg week-holiday-text",
                    )}
                  >
                    {isRealHoliday && <div className="font-bold week-holiday-text">★ {info.holiday!.name}</div>}
                    {info.holiday && !isRealHoliday && <div className="font-medium italic text-muted-foreground">{info.holiday.name}</div>}
                    {info.isSunday && !isRealHoliday && <div className="font-medium week-sun-text">Sonntag</div>}
                    {info.isWeekend && !info.isSunday && !isRealHoliday && <div className="font-medium">Wochenende</div>}
                    {!info.isWeekend && !info.holiday && <div className="text-muted-foreground">Werktag</div>}
                  </div>
                );
              })()}
              {empFiltered.map((emp) => {
                const info = getDayInfo(cursor);
                const vac = vacationFor(emp.id, info.iso);
                return (
                  <div key={emp.id} className="rounded-lg border bg-card p-3 shadow-soft">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDetailEmp(emp)}
                        className="flex flex-1 items-center gap-2 rounded px-1 py-0.5 hover:bg-accent"
                        title="Mitarbeiter-Details öffnen"
                      >
                        <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold"
                          style={{ backgroundColor: `#${emp.color}`, color: getReadableTextColor(emp.color) }}>{emp.name[0]}</span>
                        <span className="flex-1 text-left font-semibold">{emp.name}</span>
                      </button>
                      {vac ? (
                        <Badge
                          variant="outline"
                          className="border-2 font-bold"
                          style={{
                            backgroundColor: `#${emp.color}33`,
                            borderColor: `#${emp.color}`,
                            color: getTintedStatusTextColor(),
                          }}
                        >
                          <span>{TYPE_LABELS[vac.type]} {TYPE_NAMES[vac.type] ?? vac.type}{vac.half_day && " (½)"}</span>
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">anwesend</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Jahresansicht: 12 Mini-Monate, nur Feiertage/Wochenenden/Abwesenheiten */}
          {view === "jahr" && (
            <YearView
              year={cursor.getFullYear()}
              empFiltered={empFiltered}
              filterEmp={filterEmp}
              holidays={yearHolidays}
              vacations={yearVacations}
              onSelectMonth={(m) => {
                const today = new Date();
                const year = cursor.getFullYear();
                // Wenn der angeklickte Monat der aktuelle Monat ist, auf "heute" springen
                const target = (year === today.getFullYear() && m === today.getMonth())
                  ? today
                  : new Date(year, m, 1);
                setCursor(target);
                setView("monat");
              }}
              onSelectEmployee={setDetailEmp}
            />
          )}
        </CardContent>
      </Card>

      <EmployeeDetailSheet
        emp={detailEmp}
        onClose={() => setDetailEmp(null)}
        cursor={cursor}
        yearVacations={yearVacations}
        holidays={yearHolidays}
      />

      {/* Schnell-Eintrag Urlaub/Abwesenheit direkt aus dem Kalender */}
      <Dialog open={vacDialog.open} onOpenChange={(o) => setVacDialog({ ...vacDialog, open: o })}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Urlaub / Abwesenheit eintragen</DialogTitle>
            <DialogDescription>
              Wird sofort übernommen und im Urlaubsplaner angezeigt.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Mitarbeiter</Label>
              <Select
                value={vacDialog.empId}
                onValueChange={(v) => setVacDialog({ ...vacDialog, empId: v })}
                disabled={!current?.is_admin}
              >
                <SelectTrigger className="h-11"><SelectValue placeholder="Wählen…" /></SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!current?.is_admin && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Du kannst nur eigene Einträge anlegen.
                </p>
              )}
            </div>
            <div>
              <Label>Art</Label>
              <Select value={vacDialog.type} onValueChange={(v) => setVacDialog({ ...vacDialog, type: v })}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="urlaub">Urlaub</SelectItem>
                  <SelectItem value="krank">Krank</SelectItem>
                  <SelectItem value="sonderurlaub">Sonderurlaub</SelectItem>
                  <SelectItem value="unbezahlt">Unbezahlt</SelectItem>
                  <SelectItem value="schule">Schule / Fortbildung</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Von</Label>
                <Input
                  type="date"
                  value={vacDialog.start}
                  onChange={(e) => setVacDialog({ ...vacDialog, start: e.target.value })}
                  className="h-11"
                />
              </div>
              <div>
                <Label>Bis</Label>
                <Input
                  type="date"
                  value={vacDialog.end}
                  onChange={(e) => setVacDialog({ ...vacDialog, end: e.target.value })}
                  className="h-11"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={vacDialog.halfDay}
                onChange={(e) => setVacDialog({ ...vacDialog, halfDay: e.target.checked })}
                className="h-4 w-4"
              />
              Nur halber Tag
            </label>
            <div>
              <Label>Notiz (optional)</Label>
              <Textarea
                value={vacDialog.note}
                onChange={(e) => setVacDialog({ ...vacDialog, note: e.target.value })}
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={saveVacation} className="h-11 w-full">Speichern</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ===== Jahresansicht: 12 kleine Monate =====
function YearView({
  year, empFiltered, filterEmp, holidays, vacations, onSelectMonth, onSelectEmployee,
}: {
  year: number;
  empFiltered: Employee[];
  filterEmp: string;
  holidays: Holiday[];
  vacations: Vacation[];
  onSelectMonth: (m: number) => void;
  onSelectEmployee: (e: Employee) => void;
}) {
  const months = Array.from({ length: 12 }, (_, i) => i);
  const today = new Date();
  const isCurrentYear = year === today.getFullYear();
  const currentMonth = today.getMonth();
  const currentMonthRef = React.useRef<HTMLButtonElement | null>(null);

  // Beim Öffnen der Jahresansicht zur aktuellen Monatskachel scrollen
  React.useEffect(() => {
    if (!isCurrentYear) return;
    const el = currentMonthRef.current;
    if (!el) return;
    // kleine Verzögerung, damit das Grid sicher gerendert ist
    const t = window.setTimeout(() => {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
    return () => window.clearTimeout(t);
  }, [isCurrentYear, year]);

  // Sammelt alle Markierungen für einen Tag: Feiertag (oben) + alle abwesenden Mitarbeiter
  // "schule" wird in der Kalenderübersicht ausgeblendet
  const getDayMarks = (iso: string) => {
    const holiday = holidays.find((h) => h.date === iso);
    const absences = empFiltered
      .map((emp) => {
        const v = vacations.find(
          (vv) => vv.employee_id === emp.id && vv.type !== "schule" && vv.start_date <= iso && vv.end_date >= iso,
        );
        return v ? { emp, vac: v } : null;
      })
      .filter((x): x is { emp: Employee; vac: Vacation } => x !== null);
    return { holiday, absences };
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Klick auf einen Monat öffnet die Monatsansicht. {filterEmp === "alle" ? "Bei mehreren Abwesenden wird das Feld farblich aufgeteilt." : "Nur ausgewählter Mitarbeiter."}
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {months.map((m) => {
          const monthStart = startOfMonth(new Date(year, m, 1));
          const monthEnd = endOfMonth(monthStart);
          const monthDays = eachDayOfInterval({ start: monthStart, end: monthEnd });
          const padStart = (getDay(monthStart) + 6) % 7;
          const isCurrent = isCurrentYear && m === currentMonth;
          return (
            <button
              key={m}
              ref={isCurrent ? currentMonthRef : undefined}
              type="button"
              onClick={() => onSelectMonth(m)}
              className={cn(
                "rounded-lg border bg-card p-3 text-left shadow-soft transition-colors hover:bg-accent/30",
                isCurrent && "ring-2 ring-primary",
              )}
            >
              <div className="mb-2 flex items-center justify-between text-sm font-bold">
                <span>{format(monthStart, "MMMM", { locale: de })}</span>
                {isCurrent && (
                  <span className="rounded bg-primary px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-primary-foreground">
                    Heute
                  </span>
                )}
              </div>
              <div className="grid grid-cols-7 gap-px text-center text-[8px] font-semibold text-muted-foreground">
                {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((d) => <div key={d}>{d}</div>)}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-px">
                {Array.from({ length: padStart }).map((_, i) => <div key={`p-${i}`} />)}
                {monthDays.map((d) => {
                  const iso = format(d, "yyyy-MM-dd");
                  const dow = getDay(d);
                  const isSunday = dow === 0;
                  const isWeekend = dow === 0 || dow === 6;
                  const { holiday, absences } = getDayMarks(iso);
                  const today = isSameDay(d, new Date());
                  const hasAbsences = absences.length > 0;

                  // Hintergrund: bei mehreren Abwesenden conic-gradient (Tortenstücke),
                  // bei einem Mitarbeiter Vollfläche, sonst Feiertag/Wochenende/Sonntag.
                  let bgStyle: React.CSSProperties | undefined;
                  let bgClass = "bg-transparent text-foreground";

                  if (hasAbsences) {
                    if (absences.length === 1) {
                      const c = absences[0].emp.color;
                      bgStyle = {
                        backgroundColor: `#${c}66`,
                        borderColor: `#${c}`,
                        color: getTintedStatusTextColor(),
                      };
                      bgClass = "";
                    } else {
                      // Tortenstücke pro Mitarbeiter
                      const step = 100 / absences.length;
                      const stops = absences
                        .map((a, i) => `#${a.emp.color}cc ${i * step}% ${(i + 1) * step}%`)
                        .join(", ");
                      bgStyle = {
                        background: `conic-gradient(${stops})`,
                        borderColor: "hsl(var(--border))",
                      };
                      bgClass = "text-foreground";
                    }
                  } else if (holiday && Number(holiday.factor) > 0) {
                    bgClass = "week-holiday-bg week-holiday-text";
                  } else if (isSunday) {
                    bgClass = "week-sun-bg week-sun-text";
                  } else if (isWeekend) {
                    bgClass = "week-sat-bg";
                  }

                  const titleParts: string[] = [format(d, "dd.MM.yyyy")];
                  if (holiday) titleParts.push(Number(holiday.factor) > 0 ? `★ ${holiday.name}` : holiday.name);
                  absences.forEach((a) => {
                    titleParts.push(`${a.emp.name}: ${TYPE_NAMES[a.vac.type] ?? a.vac.type}${a.vac.half_day ? " (½)" : ""}`);
                  });

                  return (
                    <div
                      key={iso}
                      className={cn(
                        "relative flex aspect-square min-h-5 items-center justify-center rounded-sm border border-transparent text-[10px] font-bold",
                        bgClass,
                        today && "ring-1 ring-primary",
                      )}
                      style={bgStyle}
                      title={titleParts.join("\n")}
                    >
                      {/* Lesbarkeit: bei Tortenstücken weißer Kreis hinter der Zahl */}
                      {hasAbsences && absences.length > 1 ? (
                        <span className="relative z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-card/90 font-bold text-foreground shadow-sm">
                          {format(d, "d")}
                        </span>
                      ) : (
                        <span>{format(d, "d")}</span>
                      )}
                      {/* Punkt-Indikator für Anzahl bei >1 */}
                      {absences.length > 1 && (
                        <span className="absolute -bottom-0.5 right-0 z-10 flex h-3 min-w-[12px] items-center justify-center rounded-full bg-foreground px-1 text-[8px] font-bold leading-none text-background">
                          {absences.length}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </button>
          );
        })}
      </div>

      {/* Mitarbeiter-Liste mit Klick auf Detail (Abwesenheits-Übersicht im Sheet) */}
      {filterEmp === "alle" && empFiltered.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-muted-foreground">Mitarbeiter-Details öffnen</h3>
          <div className="flex flex-wrap gap-2">
            {empFiltered.map((emp) => (
              <button
                key={emp.id}
                type="button"
                onClick={() => onSelectEmployee(emp)}
                className="flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs hover:bg-accent"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold"
                  style={{ backgroundColor: `#${emp.color}`, color: getReadableTextColor(emp.color) }}>
                  {emp.name[0]}
                </span>
                {emp.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ===== Mitarbeiter-Detail Sheet — nur Abwesenheits-Übersicht, KEINE Stunden =====
function EmployeeDetailSheet({
  emp, onClose, cursor, yearVacations, holidays,
}: {
  emp: Employee | null;
  onClose: () => void;
  cursor: Date;
  yearVacations: Vacation[];
  holidays: Holiday[];
}) {
  const year = cursor.getFullYear();

  const myVacs = useMemo(
    // "schule" in der Kalenderübersicht ausblenden
    () => emp ? yearVacations.filter((v) => v.employee_id === emp.id && v.type !== "schule") : [],
    [emp, yearVacations],
  );

  const holiSet = useMemo(() => new Set(holidays.map((h) => h.date)), [holidays]);

  const countWorkdays = (start: string, end: string) => {
    const s = new Date(start);
    const e = new Date(end);
    let c = 0;
    for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
      const dow = d.getDay();
      const iso = format(d, "yyyy-MM-dd");
      if (dow !== 0 && dow !== 6 && !holiSet.has(iso)) c++;
    }
    return c;
  };

  // Tage je Typ (ohne Schule — wird in der Kalenderübersicht nicht angezeigt)
  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = { urlaub: 0, krank: 0, sonderurlaub: 0, unbezahlt: 0 };
    for (const v of myVacs) {
      const t = countWorkdays(v.start_date, v.end_date) * (v.half_day ? 0.5 : 1);
      if (counts[v.type] !== undefined) counts[v.type] += t;
    }
    return counts;
  }, [myVacs, holiSet]);

  return (
    <Sheet open={!!emp} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {emp && (
          <>
            <SheetHeader>
              <div className="flex items-center gap-3">
                <span
                  className="flex h-12 w-12 items-center justify-center rounded-full text-base font-bold"
                  style={{ backgroundColor: `#${emp.color}`, color: getReadableTextColor(emp.color) }}
                >
                  {emp.name[0]}
                </span>
                <div>
                  <SheetTitle className="text-xl">{emp.name}</SheetTitle>
                  <SheetDescription>Abwesenheiten {year}</SheetDescription>
                </div>
              </div>
            </SheetHeader>

            <div className="mt-6 space-y-6">
              {/* Tage je Typ — KEINE Stunden */}
              <div className="grid grid-cols-2 gap-3">
                {(["urlaub", "krank", "sonderurlaub", "unbezahlt"] as const).map((t) => (
                  <div key={t} className={cn("rounded-lg border p-3", VAC_BG[t])}>
                    <div className={cn("text-xs", VAC_TEXT[t])}>{TYPE_NAMES[t]}</div>
                    <div className={cn("mt-1 text-2xl font-bold tabular-nums", VAC_TEXT[t])}>
                      {tagCounts[t]} <span className="text-sm font-normal">Tage</span>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <CalendarIcon className="h-4 w-4" /> Alle Einträge {year}
                </h3>
                <div className="space-y-1">
                  {myVacs.length === 0 && (
                    <div className="text-xs text-muted-foreground">Keine Einträge</div>
                  )}
                  {myVacs
                    .sort((a, b) => a.start_date.localeCompare(b.start_date))
                    .map((v, i) => (
                      <div key={i} className="flex items-center justify-between rounded border bg-card px-2 py-1 text-xs">
                        <Badge variant="outline" className={cn("border", VAC_BG[v.type], VAC_TEXT[v.type])}>
                          {TYPE_LABELS[v.type]} {TYPE_NAMES[v.type] ?? v.type}
                        </Badge>
                        <span className="text-muted-foreground">
                          {format(new Date(v.start_date), "dd.MM.")}
                          {v.start_date !== v.end_date && ` – ${format(new Date(v.end_date), "dd.MM.yyyy")}`}
                          {v.half_day && " (½)"}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
