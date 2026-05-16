import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Download, FileText, ChevronRight, AlertTriangle, Share2 } from "lucide-react";
import { format } from "date-fns";
import jsPDF from "jspdf";
import { noteToText } from "@/lib/noteFormat";
import autoTable from "jspdf-autotable";
import { toast } from "sonner";
import ProjectPicker from "@/components/ProjectPicker";
import { displayHours, sumHours, isAwhProject } from "@/lib/awh";

type Row = {
  id: string;
  date: string;
  hours: number;
  description: string | null;
  note: string | null;
  employees: { id: string; name: string };
  projects: { id: string; projektnummer: string; kunde: string; projektname: string };
  activities: { id: string; code: string; label: string };
};

type VacRow = {
  employee_id: string;
  start_date: string;
  end_date: string;
  type: string;
  half_day: boolean;
};

const VAC_TYPE_LABEL: Record<string, string> = {
  urlaub: "Urlaub", krank: "Krank", sonderurlaub: "Sonderurlaub",
  unbezahlt: "Unbezahlt", schule: "Schule/Fortbildung",
};

const DAILY_HOUR_LIMIT = 11;

type ProjectLite = { id: string; projektnummer: string; kunde: string; projektname: string; archived?: boolean };

export default function Auswertung() {
  const { employees } = useAuth();
  const [from, setFrom] = useState(format(new Date(new Date().getFullYear(), 0, 1), "yyyy-MM-dd"));
  const [to, setTo] = useState(format(new Date(), "yyyy-MM-dd"));
  const [employeeId, setEmployeeId] = useState<string>("all");
  const [rows, setRows] = useState<Row[]>([]);
  const [vacRows, setVacRows] = useState<VacRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [detailProjectId, setDetailProjectId] = useState<string | null>(null);

  // Projekte (für Export-Dialog)
  const [projects, setProjects] = useState<ProjectLite[]>([]);

  // Export-Dialog State
  // Suche & Sortierung im "Nach Projekt"-Tab
  const [projSearch, setProjSearch] = useState("");
  const [projSort, setProjSort] = useState<"hours_desc" | "nummer_asc" | "nummer_desc" | "kunde_asc" | "name_asc">("hours_desc");

  const [exportOpen, setExportOpen] = useState(false);
  const [exFrom, setExFrom] = useState(from);
  const [exTo, setExTo] = useState(to);
  const [exEmployeeId, setExEmployeeId] = useState<string>("all");
  const [exProjectId, setExProjectId] = useState<string>("all");
  const [exBusy, setExBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    let q = supabase
      .from("time_entries")
      .select(
        "id,date,hours,description,note,employees(id,name),projects(id,projektnummer,kunde,projektname),activities(id,code,label)",
      )
      .gte("date", from)
      .lte("date", to)
      .order("date", { ascending: false });
    if (employeeId !== "all") q = q.eq("employee_id", employeeId);

    let vq = supabase
      .from("vacation_entries")
      .select("employee_id,start_date,end_date,type,half_day")
      .or(`and(start_date.lte.${to},end_date.gte.${from})`);
    if (employeeId !== "all") vq = vq.eq("employee_id", employeeId);

    const [{ data, error }, { data: vData, error: vErr }] = await Promise.all([q, vq]);
    setLoading(false);
    if (error) return toast.error(error.message);
    if (vErr) toast.error(vErr.message);
    setRows((data ?? []) as any);
    setVacRows((vData ?? []) as VacRow[]);
  };

  useEffect(() => {
    load();
    // Projekte einmalig laden (für Export-Dialog)
    supabase
      .from("projects")
      .select("id,projektnummer,kunde,projektname,archived")
      .order("projektnummer", { ascending: false })
      .then(({ data }) => setProjects((data ?? []) as ProjectLite[]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // GOLDENE REGEL: AWH bleibt sichtbar, zählt aber 0 in jeder Summe.
  const totalHours = rows.reduce((s, r) => s + sumHours(r.hours, isAwhProject(r.projects)), 0);

  const byProject = useMemo(() => {
    const m = new Map<string, { proj: Row["projects"]; hours: number; count: number }>();
    rows.forEach((r) => {
      const key = r.projects.id;
      const cur = m.get(key) ?? { proj: r.projects, hours: 0, count: 0 };
      cur.hours += sumHours(r.hours, isAwhProject(r.projects));
      cur.count += 1;
      m.set(key, cur);
    });
    return Array.from(m.values()).sort((a, b) => b.hours - a.hours);
  }, [rows]);

  const byProjectFiltered = useMemo(() => {
    const q = projSearch.trim().toLowerCase();
    let list = q
      ? byProject.filter((b) =>
          b.proj.projektnummer.toLowerCase().includes(q) ||
          (b.proj.kunde ?? "").toLowerCase().includes(q) ||
          (b.proj.projektname ?? "").toLowerCase().includes(q),
        )
      : byProject.slice();
    const cmp = (a: string, b: string) => a.localeCompare(b, "de", { numeric: true });
    switch (projSort) {
      case "nummer_asc": list.sort((a, b) => cmp(a.proj.projektnummer, b.proj.projektnummer)); break;
      case "nummer_desc": list.sort((a, b) => cmp(b.proj.projektnummer, a.proj.projektnummer)); break;
      case "kunde_asc": list.sort((a, b) => cmp(a.proj.kunde ?? "", b.proj.kunde ?? "")); break;
      case "name_asc": list.sort((a, b) => cmp(a.proj.projektname ?? "", b.proj.projektname ?? "")); break;
      case "hours_desc": default: list.sort((a, b) => b.hours - a.hours); break;
    }
    return list;
  }, [byProject, projSearch, projSort]);

  const byEmployee = useMemo(() => {
    const m = new Map<string, { emp: Row["employees"]; hours: number; count: number }>();
    rows.forEach((r) => {
      const key = r.employees.id;
      const cur = m.get(key) ?? { emp: r.employees, hours: 0, count: 0 };
      cur.hours += sumHours(r.hours, isAwhProject(r.projects));
      cur.count += 1;
      m.set(key, cur);
    });
    return Array.from(m.values()).sort((a, b) => b.hours - a.hours);
  }, [rows]);

  // Plausibilitäts-Check: Tage > Limit & Doppelbuchungen (time_entry + vacation_entry am selben Tag)
  const audit = useMemo(() => {
    // 1) Tage > 11h pro Mitarbeiter
    const dayMap = new Map<string, { date: string; emp: Row["employees"]; hours: number; entries: Row[] }>();
    rows.forEach((r) => {
      const key = `${r.employees.id}|${r.date}`;
      const cur = dayMap.get(key) ?? { date: r.date, emp: r.employees, hours: 0, entries: [] };
      cur.hours += sumHours(r.hours, isAwhProject(r.projects));
      cur.entries.push(r);
      dayMap.set(key, cur);
    });
    const overLimit = Array.from(dayMap.values())
      .filter((d) => d.hours > DAILY_HOUR_LIMIT)
      .sort((a, b) => b.hours - a.hours);

    // 2) Doppelbuchungen: time_entry an einem Tag, an dem ein vacation_entry existiert
    const empNameMap = new Map<string, string>();
    rows.forEach((r) => empNameMap.set(r.employees.id, r.employees.name));

    const conflicts: { date: string; empId: string; empName: string; vacType: string; halfDay: boolean; hours: number; entries: Row[] }[] = [];
    vacRows.forEach((v) => {
      // alle Tage des Vac-Zeitraums durchgehen, aber auf Filter-Range begrenzen
      const vStart = v.start_date < from ? from : v.start_date;
      const vEnd = v.end_date > to ? to : v.end_date;
      // String-Iteration via Date
      const s = new Date(vStart + "T00:00:00");
      const e = new Date(vEnd + "T00:00:00");
      for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
        const iso = format(d, "yyyy-MM-dd");
        const key = `${v.employee_id}|${iso}`;
        const dayHit = dayMap.get(key);
        if (dayHit && dayHit.hours > 0) {
          conflicts.push({
            date: iso,
            empId: v.employee_id,
            empName: dayHit.emp.name,
            vacType: v.type,
            halfDay: v.half_day,
            hours: dayHit.hours,
            entries: dayHit.entries,
          });
        }
      }
    });
    // Duplikate (gleicher Tag + Mitarbeiter) zusammenfassen
    const conflictMap = new Map<string, typeof conflicts[number]>();
    conflicts.forEach((c) => {
      const k = `${c.empId}|${c.date}`;
      if (!conflictMap.has(k)) conflictMap.set(k, c);
    });
    const conflictList = Array.from(conflictMap.values()).sort((a, b) => b.date.localeCompare(a.date));

    return { overLimit, conflicts: conflictList };
  }, [rows, vacRows, from, to]);


  // Detail-Aggregation für ein Projekt: Mitarbeiter × Tätigkeit (wie in Excel)
  const projectDetail = useMemo(() => {
    if (!detailProjectId) return null;
    const projRows = rows.filter((r) => r.projects.id === detailProjectId);
    if (projRows.length === 0) return null;

    const proj = projRows[0].projects;
    const empSet = new Map<string, string>(); // id -> name
    const actSet = new Map<string, string>(); // id -> label
    projRows.forEach((r) => {
      empSet.set(r.employees.id, r.employees.name);
      actSet.set(r.activities.id, r.activities.label);
    });

    // Matrix: emp_id -> act_id -> hours
    const matrix = new Map<string, Map<string, number>>();
    projRows.forEach((r) => {
      const m = matrix.get(r.employees.id) ?? new Map();
      m.set(r.activities.id, (m.get(r.activities.id) ?? 0) + sumHours(r.hours, isAwhProject(r.projects)));
      matrix.set(r.employees.id, m);
    });

    const acts = Array.from(actSet.entries()).sort((a, b) => a[1].localeCompare(b[1]));
    const emps = Array.from(empSet.entries()).sort((a, b) => a[1].localeCompare(b[1]));
    const totalAll = projRows.reduce((s, r) => s + sumHours(r.hours, isAwhProject(r.projects)), 0);

    // Spalten-Summen pro Tätigkeit
    const actTotals = new Map<string, number>();
    acts.forEach(([aid]) => {
      let s = 0;
      emps.forEach(([eid]) => { s += matrix.get(eid)?.get(aid) ?? 0; });
      actTotals.set(aid, s);
    });

    // Zeilen-Summen pro Mitarbeiter
    const empTotals = new Map<string, number>();
    emps.forEach(([eid]) => {
      let s = 0;
      acts.forEach(([aid]) => { s += matrix.get(eid)?.get(aid) ?? 0; });
      empTotals.set(eid, s);
    });

    return { proj, acts, emps, matrix, totalAll, actTotals, empTotals, entries: projRows };
  }, [detailProjectId, rows]);

  const exportCSV = () => {
    const head = ["Datum", "Mitarbeiter", "Projektnr", "Kunde", "Projektname", "Tätigkeit", "Was gemacht", "Stunden", "Notiz"];
    const lines = rows.map((r) =>
      [
        r.date,
        r.employees.name,
        r.projects.projektnummer,
        r.projects.kunde,
        r.projects.projektname,
        r.activities.label,
        r.description ?? "",
        displayHours(r.hours).toFixed(2).replace(".", ","),
        noteToText(r.note),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(";"),
    );
    const csv = "\uFEFF" + [head.join(";"), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `auswertung_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const exportPDF = () => {
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(14);
    doc.text("Tischlerei Leenen – Stundenauswertung", 14, 14);
    doc.setFontSize(10);
    doc.text(
      `Zeitraum: ${format(new Date(from), "dd.MM.yyyy")} – ${format(new Date(to), "dd.MM.yyyy")}` +
        (employeeId !== "all"
          ? ` · Mitarbeiter: ${employees.find((e) => e.id === employeeId)?.name}`
          : "") +
        ` · Gesamt: ${totalHours.toFixed(2)} h`,
      14,
      20,
    );

    autoTable(doc, {
      startY: 26,
      head: [["Projekt", "Kunde", "Stunden", "Einträge"]],
      body: byProject.map((b) => [
        `${b.proj.projektnummer} ${b.proj.projektname}`,
        b.proj.kunde,
        b.hours.toFixed(2),
        String(b.count),
      ]),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [120, 70, 30] },
    });

    autoTable(doc, {
      head: [["Mitarbeiter", "Stunden", "Einträge"]],
      body: byEmployee.map((b) => [b.emp.name, b.hours.toFixed(2), String(b.count)]),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [120, 70, 30] },
    });

    doc.save(`auswertung_${from}_${to}.pdf`);
  };

  // ---------- Generischer Export (Dialog) ----------
  const fetchExportRows = async (): Promise<Row[]> => {
    let q = supabase
      .from("time_entries")
      .select(
        "id,date,hours,description,note,employees(id,name),projects(id,projektnummer,kunde,projektname),activities(id,code,label)",
      )
      .gte("date", exFrom)
      .lte("date", exTo)
      .order("date", { ascending: true });
    if (exEmployeeId !== "all") q = q.eq("employee_id", exEmployeeId);
    if (exProjectId !== "all") q = q.eq("project_id", exProjectId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []) as any;
  };

  const exportTitleSuffix = () => {
    const parts: string[] = [];
    if (exEmployeeId !== "all") {
      const n = employees.find((e) => e.id === exEmployeeId)?.name;
      if (n) parts.push(`MA: ${n}`);
    }
    if (exProjectId !== "all") {
      const p = projects.find((x) => x.id === exProjectId);
      if (p) parts.push(`Projekt: ${p.projektnummer}`);
    }
    return parts.length ? " · " + parts.join(" · ") : "";
  };

  const fileSlug = () => {
    const parts = [exFrom, exTo];
    if (exEmployeeId !== "all") {
      const n = employees.find((e) => e.id === exEmployeeId)?.name?.replace(/\s+/g, "-");
      if (n) parts.push(n);
    }
    if (exProjectId !== "all") {
      const p = projects.find((x) => x.id === exProjectId);
      if (p) parts.push(p.projektnummer);
    }
    return parts.join("_");
  };

  const runExportCSV = async () => {
    setExBusy(true);
    try {
      const data = await fetchExportRows();
      const head = ["Datum", "Mitarbeiter", "Projektnr", "Kunde", "Projektname", "Tätigkeit", "Was gemacht", "Stunden", "Notiz"];
      const lines = data.map((r) =>
        [
          r.date,
          r.employees.name,
          r.projects.projektnummer,
          r.projects.kunde,
          r.projects.projektname,
          r.activities.label,
          r.description ?? "",
          displayHours(r.hours).toFixed(2).replace(".", ","),
          noteToText(r.note),
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(";"),
      );
      const csv = "\uFEFF" + [head.join(";"), ...lines].join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `export_${fileSlug()}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`${data.length} Einträge exportiert`);
      setExportOpen(false);
    } catch (e: any) {
      toast.error(e.message ?? "Export fehlgeschlagen");
    } finally {
      setExBusy(false);
    }
  };

  const runExportPDF = async () => {
    setExBusy(true);
    try {
      const data = await fetchExportRows();
      const total = data.reduce((s, r) => s + sumHours(r.hours, isAwhProject(r.projects)), 0);

      const projMap = new Map<string, { proj: Row["projects"]; hours: number; count: number }>();
      const empMap = new Map<string, { emp: Row["employees"]; hours: number; count: number }>();
      data.forEach((r) => {
        const awh = isAwhProject(r.projects);
        const h = sumHours(r.hours, awh);
        const pk = r.projects.id;
        const pCur = projMap.get(pk) ?? { proj: r.projects, hours: 0, count: 0 };
        pCur.hours += h; pCur.count += 1; projMap.set(pk, pCur);
        const ek = r.employees.id;
        const eCur = empMap.get(ek) ?? { emp: r.employees, hours: 0, count: 0 };
        eCur.hours += h; eCur.count += 1; empMap.set(ek, eCur);
      });
      const proj = Array.from(projMap.values()).sort((a, b) => b.hours - a.hours);
      const emp = Array.from(empMap.values()).sort((a, b) => b.hours - a.hours);

      const doc = new jsPDF({ orientation: "landscape" });
      doc.setFontSize(14);
      doc.text("Tischlerei Leenen – Stundenexport", 14, 14);
      doc.setFontSize(10);
      doc.text(
        `Zeitraum: ${format(new Date(exFrom), "dd.MM.yyyy")} – ${format(new Date(exTo), "dd.MM.yyyy")}` +
          exportTitleSuffix() +
          ` · Gesamt: ${total.toFixed(2)} h (${data.length} Einträge)`,
        14, 20,
      );

      autoTable(doc, {
        startY: 26,
        head: [["Projekt", "Kunde", "Stunden", "Einträge"]],
        body: proj.map((b) => [
          `${b.proj.projektnummer} ${b.proj.projektname}`,
          b.proj.kunde,
          b.hours.toFixed(2),
          String(b.count),
        ]),
        styles: { fontSize: 9 },
        headStyles: { fillColor: [120, 70, 30] },
      });

      autoTable(doc, {
        head: [["Mitarbeiter", "Stunden", "Einträge"]],
        body: emp.map((b) => [b.emp.name, b.hours.toFixed(2), String(b.count)]),
        styles: { fontSize: 9 },
        headStyles: { fillColor: [120, 70, 30] },
      });

      autoTable(doc, {
        head: [["Datum", "Mitarbeiter", "Projektnr", "Kunde", "Tätigkeit", "Was", "Std"]],
        body: data.map((r) => [
          format(new Date(r.date), "dd.MM.yyyy"),
          r.employees.name,
          r.projects.projektnummer,
          r.projects.kunde,
          r.activities.label,
          r.description ?? "",
          displayHours(r.hours).toFixed(2),
        ]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [120, 70, 30] },
      });

      doc.save(`export_${fileSlug()}.pdf`);
      toast.success(`${data.length} Einträge exportiert`);
      setExportOpen(false);
    } catch (e: any) {
      toast.error(e.message ?? "Export fehlgeschlagen");
    } finally {
      setExBusy(false);
    }
  };

  const openExport = () => {
    setExFrom(from);
    setExTo(to);
    setExEmployeeId(employeeId);
    setExProjectId("all");
    setExportOpen(true);
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Auswertung</h1>

      <Card className="shadow-soft">
        <CardContent className="grid gap-3 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label>Von</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-11 w-full" />
          </div>
          <div className="space-y-1.5">
            <Label>Bis</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-11 w-full" />
          </div>
          <div className="space-y-1.5">
            <Label>Mitarbeiter</Label>
            <Select value={employeeId} onValueChange={setEmployeeId}>
              <SelectTrigger className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alle</SelectItem>
                {employees.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button onClick={load} disabled={loading} className="h-11 w-full bg-wood">
              {loading ? "Lädt…" : "Aktualisieren"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-lg font-semibold">
          Gesamt: <span className="text-primary">{totalHours.toFixed(2)} h</span>{" "}
          <span className="text-sm font-normal text-muted-foreground">({rows.length} Einträge)</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportCSV} className="h-10">
            <Download className="mr-2 h-4 w-4" /> CSV
          </Button>
          <Button variant="outline" onClick={exportPDF} className="h-10">
            <FileText className="mr-2 h-4 w-4" /> PDF
          </Button>
          <Button onClick={openExport} className="h-10 bg-wood">
            <Share2 className="mr-2 h-4 w-4" /> Export…
          </Button>
        </div>
      </div>

      <Tabs defaultValue="projekt">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="projekt">Nach Projekt</TabsTrigger>
          <TabsTrigger value="mitarbeiter">Nach Mitarbeiter</TabsTrigger>
          <TabsTrigger value="alle">Alle Einträge</TabsTrigger>
          <TabsTrigger value="audit" className="gap-1">
            {(audit.overLimit.length + audit.conflicts.length) > 0 && (
              <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
            )}
            Prüfung
            {(audit.overLimit.length + audit.conflicts.length) > 0 && (
              <span className="ml-1 rounded-full bg-destructive px-1.5 text-[10px] font-bold text-destructive-foreground">
                {audit.overLimit.length + audit.conflicts.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="projekt">
          <Card className="shadow-soft">
            <CardContent className="space-y-3 p-3">
              <div className="grid gap-2 sm:grid-cols-[1fr_220px]">
                <Input
                  placeholder="Suchen (Nr., Kunde, Projektname)…"
                  value={projSearch}
                  onChange={(e) => setProjSearch(e.target.value)}
                  className="h-11"
                />
                <Select value={projSort} onValueChange={(v) => setProjSort(v as typeof projSort)}>
                  <SelectTrigger className="h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="hours_desc">Stunden (absteigend)</SelectItem>
                    <SelectItem value="nummer_asc">Projektnummer (aufsteigend)</SelectItem>
                    <SelectItem value="nummer_desc">Projektnummer (absteigend)</SelectItem>
                    <SelectItem value="kunde_asc">Kunde (A–Z)</SelectItem>
                    <SelectItem value="name_asc">Projektname (A–Z)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="-mx-3 overflow-x-auto">
              <Table className="min-w-[680px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Nummer</TableHead>
                    <TableHead>Kunde</TableHead>
                    <TableHead>Projektname</TableHead>
                    <TableHead className="text-right">Einträge</TableHead>
                    <TableHead className="text-right">Stunden</TableHead>
                    <TableHead className="w-10"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byProjectFiltered.map((b) => (
                    <TableRow
                      key={b.proj.id}
                      className="cursor-pointer"
                      onClick={() => setDetailProjectId(b.proj.id)}
                    >
                      <TableCell className="font-mono whitespace-nowrap">{b.proj.projektnummer}</TableCell>
                      <TableCell title={b.proj.kunde}>{b.proj.kunde}</TableCell>
                      <TableCell title={b.proj.projektname}>{b.proj.projektname}</TableCell>
                      <TableCell className="text-right tabular-nums">{b.count}</TableCell>
                      <TableCell className="text-right font-bold tabular-nums">{b.hours.toFixed(2)}</TableCell>
                      <TableCell><ChevronRight className="h-4 w-4 text-muted-foreground" /></TableCell>
                    </TableRow>
                  ))}
                  {byProjectFiltered.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                        {byProject.length === 0 ? "Keine Daten im Zeitraum." : "Keine Treffer für die Suche."}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="mitarbeiter">
          <Card className="shadow-soft">
            <CardContent className="p-0">
              <Table className="min-w-[480px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Mitarbeiter</TableHead>
                    <TableHead className="text-right">Einträge</TableHead>
                    <TableHead className="text-right">Stunden</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byEmployee.map((b) => (
                    <TableRow key={b.emp.id}>
                      <TableCell className="font-medium">{b.emp.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{b.count}</TableCell>
                      <TableCell className="text-right font-bold tabular-nums">{b.hours.toFixed(2)}</TableCell>
                    </TableRow>
                  ))}
                  {byEmployee.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="py-8 text-center text-muted-foreground">
                        Keine Daten im Zeitraum.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="alle">
          <Card className="shadow-soft">
            <CardContent className="p-0">
              <Table className="min-w-[720px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Datum</TableHead>
                    <TableHead>Mitarbeiter</TableHead>
                    <TableHead>Projekt</TableHead>
                    <TableHead>Tätigkeit</TableHead>
                    <TableHead className="text-right">Std</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="tabular-nums whitespace-nowrap">{format(new Date(r.date), "dd.MM.yyyy")}</TableCell>
                      <TableCell>{r.employees.name}</TableCell>
                      <TableCell>
                        <span className="font-mono">{r.projects.projektnummer}</span>
                        <span className="text-muted-foreground"> · {r.projects.kunde}</span>
                      </TableCell>
                      <TableCell className="text-xs">{r.activities.label}</TableCell>
                      <TableCell className="text-right font-bold tabular-nums">{displayHours(r.hours).toFixed(2)}</TableCell>
                    </TableRow>
                  ))}
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                        Keine Daten im Zeitraum.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <div className="space-y-4">
            {audit.overLimit.length === 0 && audit.conflicts.length === 0 ? (
              <Card className="shadow-soft border-success/30 bg-success/5">
                <CardContent className="py-8 text-center text-sm">
                  <div className="font-semibold text-success">Alles plausibel ✓</div>
                  <div className="mt-1 text-muted-foreground">
                    Keine Tage über {DAILY_HOUR_LIMIT} h und keine Doppelbuchungen
                    (Stunden + Urlaub/Krank am selben Tag) im Zeitraum.
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {audit.conflicts.length > 0 && (
              <Card className="shadow-soft border-destructive/40">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base text-destructive">
                    <AlertTriangle className="h-4 w-4" />
                    Doppelbuchungen ({audit.conflicts.length})
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    An diesen Tagen existieren sowohl Stunden-Einträge als auch ein Urlaub/Krank-Eintrag.
                    Das führt zu Doppelzählungen in der Stundenbilanz. Bitte die überflüssigen
                    Stunden-Einträge im Dashboard löschen.
                  </p>
                </CardHeader>
                <CardContent className="p-0">
                  <Table className="min-w-[720px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[110px]">Datum</TableHead>
                        <TableHead className="w-[160px]">Mitarbeiter</TableHead>
                        <TableHead className="w-[140px]">Abwesenheit</TableHead>
                        <TableHead className="w-[110px] text-right">Erfasste Std.</TableHead>
                        <TableHead>Projekte</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {audit.conflicts.map((c) => (
                        <TableRow key={`${c.empId}-${c.date}`} className="bg-destructive/5">
                          <TableCell className="font-medium tabular-nums whitespace-nowrap">
                            {format(new Date(c.date), "dd.MM.yyyy")}
                          </TableCell>
                          <TableCell className="break-words">{c.empName}</TableCell>
                          <TableCell>
                            <span className="rounded border border-success/30 bg-success/10 px-2 py-0.5 text-xs whitespace-nowrap">
                              {VAC_TYPE_LABEL[c.vacType] ?? c.vacType}{c.halfDay && " ½"}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-bold tabular-nums text-destructive">
                            {c.hours.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground break-words">
                            {c.entries.map((e) => e.projects.projektnummer).join(", ")}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}

            {audit.overLimit.length > 0 && (
              <Card className="shadow-soft border-warning/40">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base text-warning">
                    <AlertTriangle className="h-4 w-4" />
                    Tage über {DAILY_HOUR_LIMIT} h ({audit.overLimit.length})
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    An diesen Tagen wurden mehr als {DAILY_HOUR_LIMIT} Stunden erfasst.
                    Bitte prüfen, ob das korrekt ist (ArbZG erlaubt regulär max. 10 h, in Ausnahmen 12 h).
                  </p>
                </CardHeader>
                <CardContent className="p-0">
                  <Table className="min-w-[720px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[110px]">Datum</TableHead>
                        <TableHead className="w-[180px]">Mitarbeiter</TableHead>
                        <TableHead className="w-[100px] text-right">Stunden</TableHead>
                        <TableHead className="w-[100px] text-right">Einträge</TableHead>
                        <TableHead>Projekte</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {audit.overLimit.map((d) => (
                        <TableRow key={`${d.emp.id}-${d.date}`} className="bg-warning/5">
                          <TableCell className="font-medium tabular-nums whitespace-nowrap">
                            {format(new Date(d.date), "dd.MM.yyyy")}
                          </TableCell>
                          <TableCell className="break-words">{d.emp.name}</TableCell>
                          <TableCell className="text-right font-bold tabular-nums text-warning">
                            {d.hours.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{d.entries.length}</TableCell>
                          <TableCell className="text-xs text-muted-foreground break-words">
                            {Array.from(new Set(d.entries.map((e) => e.projects.projektnummer))).join(", ")}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Projekt-Detail-Dialog: Mitarbeiter × Tätigkeit Matrix wie in Excel */}
      <Dialog open={!!detailProjectId} onOpenChange={(o) => !o && setDetailProjectId(null)}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          {projectDetail && (
            <>
              <DialogHeader>
                <DialogTitle className="font-mono">
                  {projectDetail.proj.projektnummer} · {projectDetail.proj.projektname}
                </DialogTitle>
                <DialogDescription>
                  Kunde: <strong>{projectDetail.proj.kunde}</strong> · Gesamt:{" "}
                  <strong className="text-primary">{projectDetail.totalAll.toFixed(2)} h</strong>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-6">
                {/* Matrix-Tabelle: Mitarbeiter × Tätigkeit */}
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Stunden pro Mitarbeiter & Tätigkeit</h3>
                  <div className="w-full overflow-x-auto rounded-lg border">
                    <Table className="min-w-[640px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Mitarbeiter</TableHead>
                          {projectDetail.acts.map(([aid, label]) => (
                            <TableHead key={aid} className="text-right">{label}</TableHead>
                          ))}
                          <TableHead className="text-right bg-muted">Summe</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {projectDetail.emps.map(([eid, name]) => (
                          <TableRow key={eid}>
                            <TableCell className="font-medium">{name}</TableCell>
                            {projectDetail.acts.map(([aid]) => {
                              const v = projectDetail.matrix.get(eid)?.get(aid) ?? 0;
                              return (
                                <TableCell key={aid} className="text-right tabular-nums">
                                  {v > 0 ? v.toFixed(2) : <span className="text-muted-foreground">–</span>}
                                </TableCell>
                              );
                            })}
                            <TableCell className="text-right font-bold bg-muted/50">
                              {(projectDetail.empTotals.get(eid) ?? 0).toFixed(2)}
                            </TableCell>
                          </TableRow>
                        ))}
                        <TableRow className="bg-muted font-bold">
                          <TableCell>Summe</TableCell>
                          {projectDetail.acts.map(([aid]) => (
                            <TableCell key={aid} className="text-right tabular-nums">
                              {(projectDetail.actTotals.get(aid) ?? 0).toFixed(2)}
                            </TableCell>
                          ))}
                          <TableCell className="text-right text-primary">
                            {projectDetail.totalAll.toFixed(2)}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </div>
                </div>

                {/* Einzeleinträge zum Projekt */}
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Alle Einträge ({projectDetail.entries.length})</h3>
                  <div className="w-full overflow-x-auto rounded-lg border">
                    <Table className="min-w-[720px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Datum</TableHead>
                          <TableHead>Mitarbeiter</TableHead>
                          <TableHead>Tätigkeit</TableHead>
                          <TableHead>Was gemacht</TableHead>
                          <TableHead className="text-right">Std</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {projectDetail.entries
                          .sort((a, b) => b.date.localeCompare(a.date))
                          .map((r) => (
                            <TableRow key={r.id}>
                              <TableCell className="whitespace-nowrap">{format(new Date(r.date), "dd.MM.yyyy")}</TableCell>
                              <TableCell>{r.employees.name}</TableCell>
                              <TableCell className="text-xs">{r.activities.label}</TableCell>
                              <TableCell className="text-xs text-muted-foreground">{r.description ?? "–"}</TableCell>
                              <TableCell className="text-right font-bold tabular-nums">
                                {displayHours(r.hours).toFixed(2)}
                              </TableCell>
                            </TableRow>
                          ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Export-Dialog */}
      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Export</DialogTitle>
            <DialogDescription>
              Wähle Zeitraum, Projekt und Mitarbeiter für den Export.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Von</Label>
                <Input type="date" value={exFrom} onChange={(e) => setExFrom(e.target.value)} className="h-11" />
              </div>
              <div className="space-y-1.5">
                <Label>Bis</Label>
                <Input type="date" value={exTo} onChange={(e) => setExTo(e.target.value)} className="h-11" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Mitarbeiter</Label>
              <Select value={exEmployeeId} onValueChange={setExEmployeeId}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value="all">Alle Mitarbeiter</SelectItem>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Projekt</Label>
                <Button
                  type="button"
                  variant={exProjectId === "all" ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setExProjectId("all")}
                >
                  Alle Projekte
                </Button>
              </div>
              {exProjectId === "all" ? (
                <div className="rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">
                  Alle Projekte (inkl. Archiv) werden exportiert.
                </div>
              ) : (
                <ProjectPicker
                  value={exProjectId}
                  onChange={setExProjectId}
                  projects={projects.filter((p) => !p.archived)}
                  allProjects={projects}
                  placeholder="Einzelnes Projekt suchen…"
                  triggerClassName="h-11"
                />
              )}
              <p className="text-[11px] text-muted-foreground">
                Tipp: Im Picker das Archiv einschalten, um auch alte Projekte zu wählen.
              </p>
            </div>
          </div>

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => setExportOpen(false)} disabled={exBusy}>
              Abbrechen
            </Button>
            <Button variant="outline" onClick={runExportCSV} disabled={exBusy}>
              <Download className="mr-2 h-4 w-4" /> CSV
            </Button>
            <Button onClick={runExportPDF} disabled={exBusy} className="bg-wood">
              <FileText className="mr-2 h-4 w-4" /> PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
