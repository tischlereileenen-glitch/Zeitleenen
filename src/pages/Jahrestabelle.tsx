import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Download, Search, Star, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  format, eachDayOfInterval, startOfYear, endOfYear, getDay, isSameDay,
} from "date-fns";
import { de } from "date-fns/locale";
import EntryEditDialog, { type EditEntry } from "@/components/EntryEditDialog";
import { noteToText } from "@/lib/noteFormat";
import { cacheGet, outboxAll } from "@/lib/offlineDb";
import {
  buildEffectiveBreaks,
  shouldShowBreaksForDay,
  type BreakSetting,
  type BreakOverride,
  type EffectiveBreak,
} from "@/lib/breaks";
import BreakOverrideDialog from "@/components/BreakOverrideDialog";
import { Coffee } from "lucide-react";
import { isAwhProject, sumHours } from "@/lib/awh";
import { findYearTableIntegrityMismatches } from "@/lib/yearTableIntegrity";

type Holiday = { date: string; name: string; factor: number };
type Project = { id: string; projektnummer: string; projektname: string; kunde: string; archived?: boolean };
type Activity = { id: string; label: string; code: string };
type Vacation = {
  employee_id: string; start_date: string; end_date: string;
  type: string; half_day: boolean; note: string | null;
};
type Entry = {
  id: string; date: string; hours: number; employee_id: string;
  project_id: string; activity_id: string; description?: string | null; note: string | null;
};
type CachedEntry = Partial<Entry> & {
  id: string;
  hours: number | string;
  projects?: { id: string };
  activities?: { id: string };
};

const TYPE_LABEL: Record<string, string> = {
  urlaub: "Urlaub", krank: "Krank", sonderurlaub: "Sonderurlaub",
  unbezahlt: "Unbezahlt", schule: "Schule/Fortbildung",
};
const TYPE_COLOR: Record<string, string> = {
  urlaub: "bg-success/15 text-success border-success/30",
  krank: "bg-destructive/15 text-destructive border-destructive/30",
  sonderurlaub: "bg-accent/30",
  unbezahlt: "bg-muted text-muted-foreground",
  schule: "bg-primary/15 text-primary border-primary/30",
};

export default function Jahrestabelle() {
  const { current, activeEmployees: employees } = useAuth();
  const [employeeId, setEmployeeId] = useState<string>("");
  const [year, setYear] = useState(new Date().getFullYear());
  const [search, setSearch] = useState("");
  const [hideEmpty, setHideEmpty] = useState(false);

  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [descriptions, setDescriptions] = useState<{ id: string; label: string }[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [vacations, setVacations] = useState<Vacation[]>([]);
  const [breakSettings, setBreakSettings] = useState<BreakSetting[]>([]);
  const [breakOverrides, setBreakOverrides] = useState<BreakOverride[]>([]);
  const [editBreak, setEditBreak] = useState<{ eff: EffectiveBreak; date: string } | null>(null);
  const todayRowRef = useRef<HTMLTableRowElement | null>(null);
  const [editEntry, setEditEntry] = useState<EditEntry | null>(null);

  useEffect(() => {
    if (current && !employeeId) setEmployeeId(current.id);
  }, [current, employeeId]);

  useEffect(() => {
    (async () => {
      const ys = `${year}-01-01`;
      const ye = `${year}-12-31`;
      const [p, a, w, bs] = await Promise.all([
        supabase.from("projects").select("id,projektnummer,projektname,kunde,archived"),
        supabase.from("activities").select("id,label,code").order("sort_order"),
        supabase.from("work_descriptions").select("id,label").order("sort_order"),
        supabase.from("break_settings").select("*").order("sort_order"),
      ]);
      setProjects((p.data ?? []) as Project[]);
      setActivities((a.data ?? []) as Activity[]);
      setDescriptions((w.data ?? []) as { id: string; label: string }[]);
      setBreakSettings((bs.data ?? []) as BreakSetting[]);

      const [h, v] = await Promise.all([
        supabase.from("holidays").select("date,name,factor").gte("date", ys).lte("date", ye),
        supabase.from("vacation_entries")
          .select("employee_id,start_date,end_date,type,half_day,note")
          .or(`and(start_date.lte.${ye},end_date.gte.${ys})`),
      ]);
      setHolidays((h.data ?? []) as Holiday[]);
      setVacations((v.data ?? []) as Vacation[]);
    })();
  }, [year]);

  const loadEntries = async () => {
    if (!employeeId) { setEntries([]); setBreakOverrides([]); return; }
    const ys = `${year}-01-01`;
    const ye = `${year}-12-31`;
      const [te, bo] = await Promise.all([
      supabase
        .from("time_entries")
        .select("id,date,hours,employee_id,project_id,activity_id,note,description")
        .eq("employee_id", employeeId)
        .gte("date", ys).lte("date", ye)
        .order("date"),
      supabase
        .from("break_overrides")
        .select("*")
        .eq("employee_id", employeeId)
        .gte("date", ys).lte("date", ye),
    ]);
    // WICHTIG / NICHT ENTFERNEN:
    // AWH („Abwesenheit“) ist ein normaler time_entries-Datensatz mit Projekt-Nr. AWH
    // und muss in der Jahrestabelle 1:1 wie in der Tagesansicht erscheinen.
    // Deshalb wird hier ausschließlich nach Mitarbeiter + Datum gefiltert – niemals
    // nach Stunden-Vorzeichen, Tätigkeit, Projekt-Typ oder „Abwesenheit“.
    const serverEntries = (te.data ?? []) as Entry[];

    // Zusätzlich noch nicht synchronisierte Inserts/Updates aus der Outbox
    // mit einbeziehen, damit Einträge (insbesondere AWH-Abwesenheit) auch
    // dann in der Jahrestabelle erscheinen, wenn sie offline angelegt
    // wurden und noch nicht zum Server gegangen sind. Konsistent zur
    // Tagesansicht, die ebenfalls Pending-Einträge anzeigt.
    let merged = serverEntries;
    try {
      const ops = await outboxAll();
      const pendingDeleteIds = new Set(
        ops
          .filter((o) => o.op === "delete" && o.table === "time_entries")
          .map((o) => String(o.payload?.id ?? "")),
      );
      // Updates aus der Outbox auf Server-Einträge anwenden
      const pendingUpdates = ops.filter(
        (o) => o.op === "update" && o.table === "time_entries",
      );
      merged = serverEntries
        .filter((e) => !pendingDeleteIds.has(e.id))
        .map((e) => {
          const upd = pendingUpdates.find(
            (o) => String(o.payload?.id ?? "") === e.id,
          );
          return upd ? ({ ...e, ...upd.payload } as Entry) : e;
        });

      // Inserts aus der Outbox hinzufügen (nur für aktuellen Mitarbeiter & Jahr)
      const inserts = ops
        .filter((o) => o.op === "insert" && o.table === "time_entries")
        .map((o) => o.payload as Entry)
        .filter(
          (p) =>
            p &&
            p.employee_id === employeeId &&
            typeof p.date === "string" &&
            p.date >= ys &&
            p.date <= ye,
        );
      const existingIds = new Set(merged.map((e) => e.id));
      for (const ins of inserts) {
        if (!existingIds.has(ins.id)) merged.push(ins);
      }
      merged.sort((a, b) => a.date.localeCompare(b.date));
    } catch {
      // Outbox unzugänglich → wir zeigen wenigstens die Server-Daten.
    }

    // Die Tagesansicht hält offline/fehlgeschlagene lokale Einträge zusätzlich
    // im Tages-Cache. Diese müssen in der Jahrestabelle ebenfalls gemappt
    // werden, sonst sieht der Nutzer sie in „Zeiterfassung“, aber nicht am
    // selben Datum im Jahresrückblick (z.B. AWH am 28.04.).
    try {
      const dates = eachDayOfInterval({
        start: startOfYear(new Date(year, 0, 1)),
        end: endOfYear(new Date(year, 0, 1)),
      }).map((d) => format(d, "yyyy-MM-dd"));
      const cachedByDay = await Promise.all(
        dates.map(async (iso) => {
          const [pending, deleted] = await Promise.all([
            cacheGet<CachedEntry[]>(`time_entries_pending_${employeeId}_${iso}`),
            cacheGet<string[]>(`time_entries_deleted_${employeeId}_${iso}`),
          ]);
          const deletedIds = new Set(deleted ?? []);
          return (pending ?? [])
            .filter((e) => e?.id && !deletedIds.has(String(e.id)))
            .map((e) => ({ ...e, date: e.date ?? iso }));
        }),
      );
      const existingIds = new Set(merged.map((e) => e.id));
      const sameContentExists = (entry: Entry) => merged.some((e) =>
        e.date === entry.date &&
        e.project_id === entry.project_id &&
        e.activity_id === entry.activity_id &&
        Math.abs(Number(e.hours)) === Math.abs(Number(entry.hours)) &&
        (e.description ?? null) === (entry.description ?? null) &&
        (e.note ?? null) === (entry.note ?? null),
      );

      cachedByDay.flat().forEach((raw) => {
        const projectId = raw.project_id ?? raw.projects?.id;
        const activityId = raw.activity_id ?? raw.activities?.id;
        const normalized: Entry | null = projectId && activityId
          ? {
              id: String(raw.id),
              date: String(raw.date),
              hours: Number(raw.hours),
              employee_id: raw.employee_id ?? employeeId,
              project_id: projectId,
              activity_id: activityId,
              description: raw.description ?? null,
              note: raw.note ?? null,
            }
          : null;
        if (!normalized || normalized.employee_id !== employeeId) return;
        if (normalized.date < ys || normalized.date > ye) return;
        if (existingIds.has(normalized.id) || sameContentExists(normalized)) return;
        merged.push(normalized);
        existingIds.add(normalized.id);
      });
      merged.sort((a, b) => a.date.localeCompare(b.date));
    } catch {
      // Cache unzugänglich → Server/Outbox-Daten bleiben sichtbar.
    }

    setEntries(merged);
    setBreakOverrides((bo.data ?? []) as BreakOverride[]);
  };

  useEffect(() => {
    loadEntries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId, year]);

  // Scroll zum heutigen Tag, wenn aktuelles Jahr angezeigt wird
  useEffect(() => {
    if (year !== new Date().getFullYear()) return;
    const t = setTimeout(() => {
      todayRowRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 150);
    return () => clearTimeout(t);
  }, [entries, year, employeeId]);

  const days = useMemo(
    () => eachDayOfInterval({ start: startOfYear(new Date(year, 0, 1)), end: endOfYear(new Date(year, 0, 1)) }),
    [year],
  );

  const projMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const actMap = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);

  // Erkennt einen Eintrag als AWH-Abwesenheit anhand des Projekts.
  const isAwhEntry = (e?: Entry) => {
    if (!e) return false;
    const p = projMap.get(e.project_id);
    return isAwhProject(p);
  };

  const vacationFor = useCallback((iso: string) =>
    vacations.find((v) => v.employee_id === employeeId && v.start_date <= iso && v.end_date >= iso),
  [vacations, employeeId]);

  // Aufgebaute Zeilen wie in der Excel: pro Tag eine oder mehrere Zeilen
  // (1 pro Eintrag + 1 pro Abwesenheit + ggf. 1 pro Standard-Pause, sonst 1 leer).
  const rows = useMemo(() => {
    const out: {
      iso: string; date: Date; isWeekend: boolean; isSunday: boolean;
      holiday?: Holiday; vac?: Vacation;
      entry?: Entry; absence?: Vacation; breakInfo?: EffectiveBreak;
      rowSpan: number; isFirst: boolean; dayTotal: number;
    }[] = [];
    for (const d of days) {
      const iso = format(d, "yyyy-MM-dd");
      const dow = getDay(d);
      const isWeekend = dow === 0 || dow === 6;
      const isSunday = dow === 0;
      const holiday = holidays.find((h) => h.date === iso);
      const vac = vacationFor(iso);
      // Daten-Integrität: AWH/Abwesenheit ist ein vollwertiger time_entries-
      // Datensatz. Diese Tagesliste darf ausschließlich nach Datum gruppieren;
      // kein Filter nach Projekt, Vorzeichen oder Tätigkeit, sonst fehlen Zeilen
      // in der Jahrestabelle gegenüber der Tagesansicht.
      const dayEntries = entries.filter((e) => e.date === iso);
      // GOLDENE REGEL: AWH-Zeilen bleiben sichtbar (siehe absenceRows / dayEntries
      // unten), zählen aber mathematisch mit 0 in die Tages-/Jahres-/Monatssumme.
      // sumHours kapselt diese Logik (AWH → 0, sonst Betrag).
      const dayTotal = dayEntries.reduce(
        (s, e) => s + sumHours(e.hours, isAwhProject(projMap.get(e.project_id))),
        0,
      );

      // Pausen nur an echten Arbeitstagen (Stunden eingetragen, kein Feiertag,
      // keine ganztägige Abwesenheit) anzeigen — Pausen-Zeiten zählen NICHT
      // ins Stunden-Total und werden nur zu Dokumentationszwecken angezeigt.
      const isFullHoliday = !!holiday && Number(holiday.factor) === 1;
      const fullDayAbsence = !!vac && !vac.half_day;
      const showBreaks = shouldShowBreaksForDay({
        hasWorkEntries: dayEntries.length > 0,
        isFullHoliday,
        fullDayAbsence,
      });
      const dayOverrides = breakOverrides.filter((o) => o.date === iso);
      const effBreaks = showBreaks
        ? buildEffectiveBreaks(breakSettings, dayOverrides)
        : [];
      // Abwesenheit darf nie nur im kleinen Tages-Badge versteckt sein: sie
      // bekommt immer eine eigene sichtbare Zeile – auch wenn am selben Tag
      // Arbeits- oder Pauseneinträge existieren.
      const absenceRows = vac ? [vac] : [];
      const totalSubRows = dayEntries.length + absenceRows.length + effBreaks.length;

      if (totalSubRows === 0) {
        out.push({ iso, date: d, isWeekend, isSunday, holiday, vac, rowSpan: 1, isFirst: true, dayTotal: 0 });
      } else {
        let idx = 0;
        dayEntries.forEach((entry) => {
          out.push({
            iso, date: d, isWeekend, isSunday, holiday, vac,
            entry, rowSpan: totalSubRows, isFirst: idx === 0, dayTotal,
          });
          idx++;
        });
        absenceRows.forEach((absence) => {
          out.push({
            iso, date: d, isWeekend, isSunday, holiday, vac,
            absence, rowSpan: totalSubRows, isFirst: idx === 0, dayTotal,
          });
          idx++;
        });
        effBreaks.forEach((breakInfo) => {
          out.push({
            iso, date: d, isWeekend, isSunday, holiday, vac,
            breakInfo, rowSpan: totalSubRows, isFirst: idx === 0, dayTotal,
          });
          idx++;
        });
      }
    }
    return out;
  }, [days, entries, holidays, vacationFor, breakSettings, breakOverrides]);

  useEffect(() => {
    // Sicherheitsprüfung: Jede Tagesansicht-Zeile aus time_entries muss auch
    // als Jahrestabellen-Zeile existieren. Das schützt insbesondere AWH am
    // 28.04. und zukünftige Abwesenheiten vor versehentlichem Herausfiltern.
    const mismatches = findYearTableIntegrityMismatches(entries, rows);
    if (mismatches.length > 0) {
      console.error("[Jahrestabelle] Daten-Integritätsfehler: time_entries fehlen in Tabellenzeilen", mismatches);
    }
  }, [entries, rows]);

  const filteredRows = useMemo(() => {
    let r = rows;
    if (hideEmpty) r = r.filter((row) => row.entry || row.breakInfo || row.vac || row.holiday);
    if (search.trim()) {
      const q = search.toLowerCase();
      r = r.filter((row) => {
        if (row.breakInfo) return "pause".includes(q) || row.breakInfo.setting.label.toLowerCase().includes(q);
        if (row.absence) {
          const label = TYPE_LABEL[row.absence.type] ?? row.absence.type;
          return (
            "abwesenheit".includes(q) ||
            label.toLowerCase().includes(q) ||
            row.absence.type.toLowerCase().includes(q) ||
            row.absence.note?.toLowerCase().includes(q) ||
            false
          );
        }
        if (!row.entry) return row.vac?.note?.toLowerCase().includes(q) || false;
        const p = projMap.get(row.entry.project_id);
        const a = actMap.get(row.entry.activity_id);
        const isAwh = isAwhEntry(row.entry);
        return (
          (isAwh && ("awh".includes(q) || "abwesenheit".includes(q))) ||
          p?.projektnummer.toLowerCase().includes(q) ||
          p?.projektname.toLowerCase().includes(q) ||
          p?.kunde.toLowerCase().includes(q) ||
          a?.label.toLowerCase().includes(q) ||
          noteToText(row.entry.note).toLowerCase().includes(q) ||
          false
        );
      });
    }
    return r;
  }, [rows, hideEmpty, search, projMap, actMap]);

  // GOLDENE REGEL: AWH-Einträge bleiben in den Zeilen sichtbar (siehe rows-
  // Aufbau oben), zählen aber für Jahres-/Monatssumme mit 0.
  const yearTotal = entries.reduce(
    (s, e) => s + sumHours(e.hours, isAwhProject(projMap.get(e.project_id))),
    0,
  );
  const monthTotals = useMemo(() => {
    const arr = Array(12).fill(0);
    entries.forEach((e) => {
      arr[new Date(e.date).getMonth()] += sumHours(
        e.hours,
        isAwhProject(projMap.get(e.project_id)),
      );
    });
    return arr;
  }, [entries, projMap]);

  const exportCSV = () => {
    const emp = employees.find((e) => e.id === employeeId);
    const header = ["Datum", "Tag", "Projektnummer", "Kunde", "Projektname", "Tätigkeit", "Was gemacht", "Stunden"];
    const lines = [header.join(";")];
    rows.forEach((r) => {
      const tag = format(r.date, "EEEE", { locale: de });
      const datum = format(r.date, "dd.MM.yyyy");
      if (r.entry) {
        const p = projMap.get(r.entry.project_id);
        const a = actMap.get(r.entry.activity_id);
        lines.push([
          datum, tag,
          p?.projektnummer ?? "", p?.kunde ?? "", p?.projektname ?? "",
          a?.label ?? "", noteToText(r.entry.note).replace(/[\r\n;]/g, " "),
          Math.abs(Number(r.entry.hours)).toFixed(2).replace(".", ","),
        ].map((c) => `"${c}"`).join(";"));
      } else if (r.breakInfo) {
        const b = r.breakInfo;
        const txt = b.skipped
          ? `Pause „${b.setting.label}" übersprungen${b.note ? " · " + b.note : ""}`
          : `Pause „${b.setting.label}" ${b.startTime}–${b.endTime} (${b.durationMinutes} min, unbezahlt)${b.note ? " · " + b.note : ""}`;
        lines.push([
          datum, tag, "", "", "", "Pause",
          txt.replace(/[\r\n;]/g, " "), "",
        ].map((c) => `"${c}"`).join(";"));
      } else if (r.vac) {
        lines.push([
          datum, tag, "", "", TYPE_LABEL[r.vac.type] ?? r.vac.type,
          r.vac.half_day ? "½ Tag" : "",
          (r.vac.note ?? "").replace(/[\r\n;]/g, " "), "",
        ].map((c) => `"${c}"`).join(";"));
      } else {
        lines.push([datum, tag, "", "", r.holiday?.name ?? "", "", "", ""]
          .map((c) => `"${c}"`).join(";"));
      }
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Jahrestabelle_${emp?.name ?? "Mitarbeiter"}_${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const empName = employees.find((e) => e.id === employeeId)?.name ?? "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Jahrestabelle</h1>
        <div className="flex flex-wrap gap-2">
          <Select value={employeeId} onValueChange={setEmployeeId}>
            <SelectTrigger className="h-11 w-44"><SelectValue placeholder="Mitarbeiter" /></SelectTrigger>
            <SelectContent>
              {employees.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
            <SelectTrigger className="h-11 w-28"><SelectValue /></SelectTrigger>
            <SelectContent>
              {[2024, 2025, 2026, 2027].map((y) => (
                <SelectItem key={y} value={String(y)}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" className="h-11" onClick={exportCSV}>
            <Download className="mr-1 h-4 w-4" /> CSV
          </Button>
        </div>
      </div>

      {/* Übersicht oben */}
      <Card className="shadow-soft">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {empName} · {year} · Gesamt: {yearTotal.toFixed(1)}h
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
            {monthTotals.map((h, i) => (
              <div
                key={i}
                className={cn(
                  "rounded-md border bg-muted/30 p-2 text-center",
                  h > 0 && "bg-primary/10 border-primary/20",
                )}
              >
                <div className="text-[10px] uppercase text-muted-foreground">
                  {format(new Date(year, i, 1), "MMM", { locale: de })}
                </div>
                <div className="text-sm font-bold tabular-nums">{h.toFixed(1)}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Suche: Projekt, Kunde, Tätigkeit, Notiz…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 pl-9"
          />
        </div>
        <label className="flex items-center gap-2 text-sm whitespace-nowrap">
          <input
            type="checkbox"
            checked={hideEmpty}
            onChange={(e) => setHideEmpty(e.target.checked)}
            className="h-4 w-4"
          />
          Nur Tage mit Einträgen
        </label>
      </div>

      {/* Jahrestabelle */}
      <Card className="shadow-soft">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] table-fixed border-collapse text-xs lg:text-sm">
              <colgroup>
                <col className="w-[76px]" />
                <col className="w-[92px]" />
                <col className="w-[110px]" />
                <col className="w-[180px]" />
                <col className="w-[220px]" />
                <col className="w-[150px]" />
                <col />
                <col className="w-[86px]" />
                <col className="w-[86px]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="border-b-2 border-border">
                  <th className="p-2 text-left font-semibold">Datum</th>
                  <th className="p-2 text-left font-semibold">Tag</th>
                  <th className="p-2 text-left font-semibold">Projekt-Nr.</th>
                  <th className="p-2 text-left font-semibold">Kunde</th>
                  <th className="p-2 text-left font-semibold">Projektname</th>
                  <th className="p-2 text-left font-semibold">Tätigkeit</th>
                  <th className="p-2 text-left font-semibold">Was gemacht</th>
                  <th className="p-2 text-right font-semibold">Std.</th>
                  <th className="p-2 text-right font-semibold">Σ Tag</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r, i) => {
                  const p = r.entry ? projMap.get(r.entry.project_id) : undefined;
                  const a = r.entry ? actMap.get(r.entry.activity_id) : undefined;
                  const isToday = isSameDay(r.date, new Date());
                  const rowIsAwh = isAwhEntry(r.entry);
                  return (
                    <tr
                      key={`${r.iso}-${i}`}
                      ref={isToday && r.isFirst ? todayRowRef : undefined}
                      className={cn(
                        "border-b border-border/60 hover:bg-accent/20",
                        r.isSunday && "bg-destructive/5",
                        r.isWeekend && !r.isSunday && "bg-muted/40",
                        r.holiday && Number(r.holiday.factor) > 0 && "bg-warning/10",
                        r.absence && "bg-card text-destructive hover:bg-card",
                        rowIsAwh && "awh-row",
                        isToday && r.isFirst && "ring-1 ring-primary ring-inset",
                      )}
                    >
                      {r.isFirst && (
                        <>
                          <td
                            rowSpan={r.rowSpan}
                            className={cn(
                              "border-r border-border/60 p-2 align-top font-bold tabular-nums",
                              r.isSunday && "text-destructive",
                              r.holiday && Number(r.holiday.factor) > 0 && "text-warning",
                            )}
                          >
                            {format(r.date, "dd.MM.")}
                          </td>
                          <td
                            rowSpan={r.rowSpan}
                            className="border-r border-border/60 p-2 align-top text-muted-foreground"
                          >
                            <div>{format(r.date, "EE", { locale: de })}</div>
                            {r.holiday && Number(r.holiday.factor) > 0 && (
                              <Badge variant="outline" className="mt-1 gap-1 bg-warning/15 text-warning border-warning/40 text-[10px]">
                                <Star className="h-2.5 w-2.5" />{r.holiday.name}
                              </Badge>
                            )}
                            {r.holiday && Number(r.holiday.factor) === 0 && (
                              <Badge variant="outline" className="mt-1 text-[10px] italic text-muted-foreground border-muted-foreground/30">
                                {r.holiday.name}
                              </Badge>
                            )}
                            {r.vac && (
                              <Badge variant="outline" className={cn("mt-1 text-[10px]", TYPE_COLOR[r.vac.type])}>
                                {TYPE_LABEL[r.vac.type] ?? r.vac.type}{r.vac.half_day && " ½"}
                              </Badge>
                            )}
                          </td>
                        </>
                      )}

                      {r.entry && (
                        <>
                          <td className="p-2 font-mono text-[11px] lg:text-xs break-words">{p?.projektnummer ?? "—"}</td>
                          <td className="p-2 break-words" title={p?.kunde ?? ""}>{p?.kunde ?? ""}</td>
                          <td className="p-2 break-words" title={p?.projektname ?? ""}>{p?.projektname ?? (rowIsAwh ? "Abwesenheit" : "")}</td>
                          <td className="p-2 break-words">
                            {a && (
                              <Badge variant="outline" className="font-mono text-[10px]">
                                {a.code}
                              </Badge>
                            )}
                            <span className="ml-1">{a?.label}</span>
                          </td>
                          <td className="p-2 break-words text-muted-foreground">{noteToText(r.entry.note)}</td>
                          <td className="p-2 text-right font-bold tabular-nums">
                            <button
                              type="button"
                              onClick={() => setEditEntry({
                                id: r.entry!.id,
                                date: r.entry!.date,
                                hours: Number(r.entry!.hours),
                                description: r.entry!.description ?? null,
                                note: r.entry!.note,
                                project_id: r.entry!.project_id,
                                activity_id: r.entry!.activity_id,
                              })}
                              className="inline-flex items-center gap-1 rounded px-1 hover:bg-accent/50"
                              title="Bearbeiten"
                            >
                              <Pencil className="h-3 w-3 text-primary" />
                              {Math.abs(Number(r.entry.hours)).toFixed(2)}
                            </button>
                          </td>
                        </>
                      )}
                      {r.breakInfo && (
                        <>
                          <td className="p-2 font-mono text-[11px] break-text">—</td>
                          <td className="p-2 break-text italic">Pause</td>
                          <td className="p-2 break-text italic break-words">{r.breakInfo.setting.label}</td>
                          <td className="p-2">
                            <Badge variant="outline" className="gap-1 break-bg break-text border-[hsl(var(--break-color)/0.4)] text-[10px]">
                              <Coffee className="h-2.5 w-2.5" />
                              {r.breakInfo.skipped ? "übersprungen" : `${r.breakInfo.startTime}–${r.breakInfo.endTime}`}
                            </Badge>
                          </td>
                          <td className="p-2 break-words text-muted-foreground italic">
                            {r.breakInfo.skipped
                              ? "an diesem Tag nicht genommen"
                              : `${r.breakInfo.durationMinutes} min, unbezahlt`}
                            {r.breakInfo.note ? ` · ${r.breakInfo.note}` : ""}
                          </td>
                          <td className="p-2 text-right tabular-nums">
                            <button
                              type="button"
                              onClick={() => setEditBreak({ eff: r.breakInfo!, date: r.iso })}
                              className="inline-flex items-center gap-1 rounded px-1 text-muted-foreground hover:bg-accent/50"
                              title="Pause anpassen"
                            >
                              <Pencil className="h-3 w-3" />
                              <span className="text-[10px]">Pause</span>
                            </button>
                          </td>
                        </>
                      )}
                      {r.absence && (
                        <td colSpan={6} className="p-2 font-bold text-destructive italic">
                          {TYPE_LABEL[r.absence.type] ?? r.absence.type}
                          {r.absence.half_day ? " (½)" : ""}
                          {r.absence.note ? ` · ${r.absence.note}` : ""}
                        </td>
                      )}
                      {!r.entry && !r.absence && !r.breakInfo && r.isFirst && (
                        <td colSpan={6} className="p-2 text-muted-foreground italic">
                          {r.vac
                            ? `${TYPE_LABEL[r.vac.type] ?? r.vac.type}${r.vac.half_day ? " (½)" : ""}${r.vac.note ? " · " + r.vac.note : ""}`
                            : r.holiday
                              ? `Feiertag: ${r.holiday.name}`
                              : r.isWeekend
                                ? (r.isSunday ? "Sonntag" : "Samstag")
                                : "—"}
                        </td>
                      )}
                      {r.isFirst && (
                        <td
                          rowSpan={r.rowSpan}
                          className={cn(
                            "border-l border-border/60 p-2 text-right align-top font-bold tabular-nums",
                            r.dayTotal > 0 ? "text-primary" : "text-muted-foreground",
                          )}
                        >
                          {r.dayTotal > 0 ? r.dayTotal.toFixed(2) : "–"}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-sm text-muted-foreground">
                      Keine Einträge gefunden.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="sticky bottom-0 bg-card">
                <tr className="border-t-2 border-border font-bold">
                  <td colSpan={7} className="p-2 text-right">Jahressumme {year}</td>
                  <td className="p-2 text-right tabular-nums text-primary">
                    {yearTotal.toFixed(2)}h
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Karten-Ansicht entfernt: Tabelle ist auf allen Größen sichtbar (horizontal scrollbar) */}

      <EntryEditDialog
        open={!!editEntry}
        onOpenChange={(o) => { if (!o) setEditEntry(null); }}
        entry={editEntry}
        projects={projects.filter((p) => !p.archived)}
        allProjects={projects}
        activities={activities}
        descriptions={descriptions}
        onSaved={loadEntries}
      />

      <BreakOverrideDialog
        open={!!editBreak}
        onOpenChange={(o) => { if (!o) setEditBreak(null); }}
        effective={editBreak?.eff ?? null}
        employeeId={employeeId}
        date={editBreak?.date ?? ""}
        onSaved={loadEntries}
      />
    </div>
  );
}
