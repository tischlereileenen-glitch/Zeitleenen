import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, sha256 } from "@/hooks/useAuth";
import { cacheGet, cacheSet } from "@/lib/offlineDb";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Trash2, KeyRound, UserPlus, Power, PowerOff, Search, X, Archive, Pencil, ArrowUp, ArrowDown, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { autoArchiveProjects, projectYearFromNumber } from "@/lib/projectArchive";
import ColorPicker from "@/components/ColorPicker";
import ProjectDetailsDialog from "@/components/ProjectDetailsDialog";
import BreaksAdmin from "@/components/BreaksAdmin";
import { useConfirm } from "@/components/ConfirmProvider";
import {
  DEFAULT_MATERIAL_UNITS,
  normalizeMaterialUnits,
  parseMaterialUnits,
  saveMaterialUnits,
  type MaterialUnit,
} from "@/lib/materialUnits";


type Project = { id: string; projektnummer: string; kunde: string; projektname: string; archived: boolean };
type Holiday = { id: string; date: string; name: string; factor: number };
type Activity = { id: string; code: string; label: string; sort_order: number };

const TIMEOUT_OPTIONS = [5, 15, 30, 60, 120, 240];

export default function Stammdaten() {
  const { current, employees, refresh } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [newProj, setNewProj] = useState({ projektnummer: "", kunde: "", projektname: "" });
  const [newHol, setNewHol] = useState({ date: "", name: "", factor: "1" });
  const [newAct, setNewAct] = useState({ code: "", label: "" });
  const [units, setUnits] = useState<MaterialUnit[]>(DEFAULT_MATERIAL_UNITS);
  const [newUnit, setNewUnit] = useState({ value: "", label: "" });
  const [editUnit, setEditUnit] = useState<{ original: string; value: string; label: string } | null>(null);
  const [pinChange, setPinChange] = useState<{ id: string; pin: string }>({ id: "", pin: "" });
  const [newEmp, setNewEmp] = useState({ name: "", color: "9DC3E6", weekly_hours: "40", monthly_hours: "0", salary_type: "vollzeit" as "vollzeit" | "monatlich", pin: "", is_admin: false });
  const [deleteCandidate, setDeleteCandidate] = useState<{ id: string; name: string; entries: number } | null>(null);
  const [inactivityMin, setInactivityMin] = useState<number>(30);
  const [savingTimeout, setSavingTimeout] = useState(false);
  const [searchProjects, setSearchProjects] = useState("");
  const [searchHolidays, setSearchHolidays] = useState("");
  const [holidayYear, setHolidayYear] = useState<number>(new Date().getFullYear());
  const [searchActivities, setSearchActivities] = useState("");
  const [searchEmployees, setSearchEmployees] = useState("");
  const [editEmp, setEditEmp] = useState<{
    id: string; name: string; color: string; weekly_hours: string; monthly_hours: string; salary_type: "vollzeit" | "monatlich"; is_admin: boolean; sort_order: string;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [detailProject, setDetailProject] = useState<Project | null>(null);
  // Inline-Edit States für Projekte / Feiertage / Tätigkeiten (Admin)
  const [editProjId, setEditProjId] = useState<string | null>(null);
  const [editProjDraft, setEditProjDraft] = useState<{ projektnummer: string; kunde: string; projektname: string } | null>(null);
  const [editHolId, setEditHolId] = useState<string | null>(null);
  const [editHolDraft, setEditHolDraft] = useState<{ date: string; name: string; factor: string } | null>(null);
  const [editActId, setEditActId] = useState<string | null>(null);
  const [editActDraft, setEditActDraft] = useState<{ code: string; label: string } | null>(null);
  const confirm = useConfirm();

  const startEditProject = (p: Project) => {
    setEditProjId(p.id);
    setEditProjDraft({ projektnummer: p.projektnummer, kunde: p.kunde, projektname: p.projektname });
  };
  const saveEditProject = async () => {
    if (!isAdmin || !editProjId || !editProjDraft) return;
    const projektnummer = editProjDraft.projektnummer.trim();
    if (!projektnummer) return toast.error("Projektnummer fehlt");
    const { error } = await supabase
      .from("projects")
      .update({
        projektnummer,
        kunde: editProjDraft.kunde.trim(),
        projektname: editProjDraft.projektname.trim(),
      })
      .eq("id", editProjId);
    if (error) return toast.error(error.message);
    toast.success("Projekt gespeichert");
    setEditProjId(null);
    setEditProjDraft(null);
    load();
  };

  const startEditHoliday = (h: Holiday) => {
    setEditHolId(h.id);
    setEditHolDraft({ date: h.date, name: h.name, factor: String(h.factor) });
  };
  const saveEditHoliday = async () => {
    if (!isAdmin || !editHolId || !editHolDraft) return;
    if (!editHolDraft.date || !editHolDraft.name.trim()) return toast.error("Datum & Name fehlen");
    const factor = parseFloat(editHolDraft.factor.replace(",", "."));
    if (!Number.isFinite(factor)) return toast.error("Faktor ungültig");
    const { error } = await supabase
      .from("holidays")
      .update({ date: editHolDraft.date, name: editHolDraft.name.trim(), factor })
      .eq("id", editHolId);
    if (error) return toast.error(error.message);
    toast.success("Feiertag gespeichert");
    setEditHolId(null);
    setEditHolDraft(null);
    load();
  };

  const startEditActivity = (a: Activity) => {
    setEditActId(a.id);
    setEditActDraft({ code: a.code, label: a.label });
  };
  const saveEditActivity = async () => {
    if (!isAdmin || !editActId || !editActDraft) return;
    const code = editActDraft.code.trim();
    const label = editActDraft.label.trim();
    if (!code || !label) return toast.error("Code & Bezeichnung sind Pflicht");
    const { error } = await supabase
      .from("activities")
      .update({ code, label })
      .eq("id", editActId);
    if (error) return toast.error(error.message);
    toast.success("Tätigkeit gespeichert");
    setEditActId(null);
    setEditActDraft(null);
    load();
  };

  const isAdmin = current?.is_admin === true;

  const load = async () => {
    const [p, h, s, a, u] = await Promise.all([
      supabase.from("projects").select("*").order("projektnummer", { ascending: false }),
      supabase.from("holidays").select("*").order("date"),
      supabase.from("settings").select("value").eq("key", "inactivity_timeout_min").maybeSingle(),
      supabase.from("activities").select("*").order("sort_order"),
      supabase.from("settings").select("value").eq("key", "material_units").maybeSingle(),
    ]);
    if (p.data) {
      let list = p.data as Project[];
      // Auto-Archivierung: Projekte aus Vorjahren archivieren (nur Admins, nur einmal pro Session)
      if (isAdmin) {
        const archived = await autoArchiveProjects(list);
        if (archived > 0) {
          toast.success(`${archived} Projekt(e) aus Vorjahren ins Archiv verschoben`);
          list = list.map((pr) =>
            projectYearFromNumber(pr.projektnummer) !== null &&
            (projectYearFromNumber(pr.projektnummer) ?? 0) < new Date().getFullYear() &&
            !pr.archived
              ? { ...pr, archived: true }
              : pr,
          );
        }
      }
      setProjects(list);
    }
    if (h.data) setHolidays(h.data as Holiday[]);
    if (a.data) setActivities(a.data as Activity[]);
    setUnits(parseMaterialUnits(u.data?.value));
    const parsed = s.data?.value ? parseInt(s.data.value, 10) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) setInactivityMin(parsed);
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [isAdmin]);

  const saveInactivityTimeout = async (min: number) => {
    if (!isAdmin) return toast.error("Nur Admins");
    setSavingTimeout(true);
    const { error } = await supabase
      .from("settings")
      .upsert({ key: "inactivity_timeout_min", value: String(min) }, { onConflict: "key" });
    setSavingTimeout(false);
    if (error) return toast.error(error.message);
    setInactivityMin(min);
    // Cache sofort aktualisieren, damit useAuth den neuen Wert auch offline kennt
    await cacheSet("inactivity_timeout_min", min);
    toast.success(`Auto-Logout auf ${min} Min gesetzt`);
  };

  const addProject = async () => {
    if (!newProj.projektnummer.trim()) return toast.error("Projektnummer fehlt");
    const { error } = await supabase.from("projects").insert(newProj);
    if (error) return toast.error(error.message);
    toast.success("Projekt angelegt");
    setNewProj({ projektnummer: "", kunde: "", projektname: "" });
    load();
  };

  const toggleArchive = async (p: Project) => {
    if (!isAdmin) return toast.error("Nur Admins");
    await supabase.from("projects").update({ archived: !p.archived }).eq("id", p.id);
    load();
  };

  const deleteProject = async (p: Project) => {
    if (!isAdmin) return toast.error("Nur Admins dürfen Projekte löschen");
    // Anzahl Zeit-Einträge prüfen, damit Admin weiß, was mit gelöscht wird
    const { count } = await supabase
      .from("time_entries")
      .select("id", { count: "exact", head: true })
      .eq("project_id", p.id);
    const entryCount = count ?? 0;
    const ok = await confirm({
      title: `Projekt ${p.projektnummer} wirklich löschen?`,
      description:
        entryCount > 0
          ? `Achtung: Dieses Projekt hat noch ${entryCount} Zeit-/Holzlisten-Eintrag${entryCount === 1 ? "" : "e"}. Diese werden mitgelöscht und können nicht wiederhergestellt werden.`
          : "Das Projekt wird unwiderruflich entfernt. Diese Aktion kann nicht rückgängig gemacht werden.",
      confirmLabel: "Wirklich löschen",
    });
    if (!ok) return;
    // Erst Zeit-Einträge löschen (kein FK-Constraint, aber sauberer)
    if (entryCount > 0) {
      const { error: teErr } = await supabase
        .from("time_entries")
        .delete()
        .eq("project_id", p.id);
      if (teErr) return toast.error("Fehler beim Löschen der Zeit-Einträge: " + teErr.message);
    }
    const { error } = await supabase.from("projects").delete().eq("id", p.id);
    if (error) return toast.error("Fehler beim Löschen: " + error.message);
    toast.success(`Projekt ${p.projektnummer} gelöscht`);
    load();
  };

  const addHoliday = async () => {
    if (!isAdmin) return toast.error("Nur Admins dürfen Feiertage anlegen");
    if (!newHol.date || !newHol.name) return toast.error("Datum & Name fehlen");
    const { error } = await supabase.from("holidays").insert({
      date: newHol.date,
      name: newHol.name,
      factor: parseFloat(newHol.factor.replace(",", ".")),
    });
    if (error) return toast.error(error.message);
    setNewHol({ date: "", name: "", factor: "1" });
    load();
  };

  const removeHoliday = async (id: string) => {
    if (!isAdmin) return toast.error("Nur Admins");
    const hol = holidays.find((h) => h.id === id);
    const ok = await confirm({
      title: "Feiertag wirklich löschen?",
      description: hol ? `${hol.name} (${hol.date}) wird endgültig entfernt.` : undefined,
    });
    if (!ok) return;
    await supabase.from("holidays").delete().eq("id", id);
    toast.success("Feiertag gelöscht");
    load();
  };

  const addActivity = async () => {
    if (!isAdmin) return toast.error("Nur Admins dürfen Tätigkeiten anlegen");
    const code = newAct.code.trim();
    const label = newAct.label.trim();
    if (!code || !label) return toast.error("Code und Bezeichnung sind Pflicht");
    const maxOrder = Math.max(0, ...activities.map((a) => a.sort_order ?? 0));
    const { error } = await supabase.from("activities").insert({ code, label, sort_order: maxOrder + 1 });
    if (error) return toast.error(error.message);
    toast.success("Tätigkeit angelegt");
    setNewAct({ code: "", label: "" });
    load();
  };

  const removeActivity = async (id: string) => {
    if (!isAdmin) return toast.error("Nur Admins");
    const act = activities.find((a) => a.id === id);
    const ok = await confirm({
      title: "Tätigkeit wirklich löschen?",
      description: act ? `${act.code} – ${act.label} wird endgültig entfernt.` : undefined,
    });
    if (!ok) return;
    const { error } = await supabase.from("activities").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Tätigkeit gelöscht");
    load();
  };

  const addMaterialUnit = async () => {
    if (!isAdmin) return toast.error("Nur Admins");
    const value = newUnit.value.trim();
    const label = newUnit.label.trim() || value;
    if (!value) return toast.error("Kürzel fehlt");
    if (units.some((u) => u.value.toLowerCase() === value.toLowerCase())) {
      return toast.error("Diese Einheit gibt es schon");
    }
    try {
      const saved = await saveMaterialUnits([...units, { value, label }]);
      setUnits(saved);
      setNewUnit({ value: "", label: "" });
      toast.success("Einheit angelegt");
    } catch (e: any) {
      toast.error(e?.message ?? "Einheit konnte nicht gespeichert werden");
    }
  };

  const updateMaterialUnit = async (oldValue: string, next: { value: string; label: string }) => {
    if (!isAdmin) return toast.error("Nur Admins");
    const value = next.value.trim();
    const label = next.label.trim() || value;
    if (!value) return toast.error("Kürzel fehlt");
    if (
      value.toLowerCase() !== oldValue.toLowerCase() &&
      units.some((u) => u.value.toLowerCase() === value.toLowerCase())
    ) {
      return toast.error("Kürzel existiert bereits");
    }
    try {
      const updated = units.map((u) => (u.value === oldValue ? { value, label } : u));
      const saved = await saveMaterialUnits(updated);
      setUnits(saved);
      toast.success("Einheit aktualisiert");
    } catch (e: any) {
      toast.error(e?.message ?? "Einheit konnte nicht gespeichert werden");
    }
  };

  const moveMaterialUnit = async (value: string, direction: -1 | 1) => {
    if (!isAdmin) return;
    const idx = units.findIndex((u) => u.value === value);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= units.length) return;
    const next = [...units];
    [next[idx], next[target]] = [next[target], next[idx]];
    try {
      const saved = await saveMaterialUnits(next);
      setUnits(saved);
    } catch (e: any) {
      toast.error(e?.message ?? "Reihenfolge konnte nicht gespeichert werden");
    }
  };

  const removeMaterialUnit = async (value: string) => {
    if (!isAdmin) return toast.error("Nur Admins");
    if (units.length <= 1) return toast.error("Mindestens eine Einheit muss bleiben");
    const ok = await confirm({ title: `Einheit ${value} wirklich löschen?` });
    if (!ok) return;
    try {
      const saved = await saveMaterialUnits(units.filter((u) => u.value !== value));
      setUnits(saved);
      toast.success("Einheit gelöscht");
    } catch (e: any) {
      toast.error(e?.message ?? "Einheit konnte nicht gelöscht werden");
    }
  };

  const resetMaterialUnits = async () => {
    if (!isAdmin) return toast.error("Nur Admins");
    const ok = await confirm({
      title: "Einheiten auf Standard zurücksetzen?",
      description: "Alle eigenen Einheiten werden ersetzt.",
    });
    if (!ok) return;
    try {
      const saved = await saveMaterialUnits(normalizeMaterialUnits(DEFAULT_MATERIAL_UNITS));
      setUnits(saved);
      toast.success("Einheiten zurückgesetzt");
    } catch (e: any) {
      toast.error(e?.message ?? "Einheiten konnten nicht gespeichert werden");
    }
  };

  const getAdminAuth = async (): Promise<{ admin_id: string; admin_pin_hash: string } | null> => {
    if (!current) return null;
    const pinMap = (await cacheGet<Record<string, string>>("employee_pins")) ?? {};
    const admin_pin_hash = pinMap[current.id];
    if (!admin_pin_hash) {
      toast.error("Bitte erneut einloggen, um Änderungen vorzunehmen");
      return null;
    }
    return { admin_id: current.id, admin_pin_hash };
  };

  const changePin = async () => {
    if (!isAdmin) return toast.error("Nur Admins dürfen PINs ändern");
    if (!pinChange.id || pinChange.pin.length !== 4 || !/^\d{4}$/.test(pinChange.pin)) {
      return toast.error("PIN muss 4 Ziffern haben");
    }
    const auth = await getAdminAuth();
    if (!auth) return;
    const { data, error } = await supabase.functions.invoke("set-pin", {
      body: {
        action: "change_pin",
        ...auth,
        target_id: pinChange.id,
        new_pin: pinChange.pin,
      },
    });
    if (error || !data?.ok) return toast.error(data?.error ?? error?.message ?? "Fehler");
    toast.success("PIN geändert");
    setPinChange({ id: "", pin: "" });
    refresh();
  };

  const addEmployee = async () => {
    if (!isAdmin) return toast.error("Nur Admins dürfen Mitarbeiter anlegen");
    if (!newEmp.name.trim()) return toast.error("Name fehlt");
    if (!/^\d{4}$/.test(newEmp.pin)) return toast.error("PIN muss 4 Ziffern haben");
    const color = newEmp.color.replace(/^#/, "").toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(color)) return toast.error("Farbe muss 6-stelliger Hex sein");
    const auth = await getAdminAuth();
    if (!auth) return;
    const maxOrder = Math.max(0, ...employees.map((e) => e.sort_order));
    const monthly = parseFloat(newEmp.monthly_hours.replace(",", ".")) || 0;
    const { data, error } = await supabase.functions.invoke("set-pin", {
      body: {
        action: "create_employee",
        ...auth,
        name: newEmp.name.trim(),
        color,
        pin: newEmp.pin,
        weekly_hours: parseFloat(newEmp.weekly_hours.replace(",", ".")) || 40,
        is_admin: newEmp.is_admin,
        sort_order: maxOrder + 1,
        salary_type: newEmp.salary_type,
        monthly_hours: monthly,
      },
    });
    if (error || !data?.ok) return toast.error(data?.error ?? error?.message ?? "Fehler");
    toast.success("Mitarbeiter angelegt");
    setNewEmp({ name: "", color: "9DC3E6", weekly_hours: "40", monthly_hours: "0", salary_type: "vollzeit", pin: "", is_admin: false });
    refresh();
  };

  const toggleActive = async (id: string, active: boolean) => {
    if (!isAdmin) return toast.error("Nur Admins");
    const { error } = await supabase.from("employees").update({ active: !active } as any).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success(active ? "Deaktiviert" : "Aktiviert");
    refresh();
  };

  const openEdit = (e: typeof employees[number]) => {
    if (!isAdmin) return toast.error("Nur Admins");
    setEditEmp({
      id: e.id,
      name: e.name,
      color: e.color,
      weekly_hours: String(e.weekly_hours),
      monthly_hours: String((e as any).monthly_hours ?? 0),
      salary_type: ((e as any).salary_type === "monatlich" ? "monatlich" : "vollzeit"),
      is_admin: e.is_admin,
      sort_order: String(e.sort_order),
    });
  };

  const saveEdit = async () => {
    if (!isAdmin || !editEmp) return;
    const name = editEmp.name.trim();
    if (!name) return toast.error("Name darf nicht leer sein");
    const color = editEmp.color.replace(/^#/, "").toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(color)) return toast.error("Farbe muss 6-stelliger Hex sein");
    const weekly = parseFloat(editEmp.weekly_hours.replace(",", "."));
    if (!Number.isFinite(weekly) || weekly < 0 || weekly > 80) {
      return toast.error("Wochenstunden ungültig (0–80)");
    }
    const monthly = parseFloat(editEmp.monthly_hours.replace(",", "."));
    if (!Number.isFinite(monthly) || monthly < 0 || monthly > 350) {
      return toast.error("Monatsstunden ungültig (0–350)");
    }
    if (editEmp.salary_type === "monatlich" && monthly <= 0) {
      return toast.error("Bei Monatslohn bitte Monatsstunden eintragen");
    }
    const sortOrder = parseInt(editEmp.sort_order, 10);
    if (!Number.isFinite(sortOrder)) return toast.error("Sortierung ungültig");

    // Schutz: wenn der eigene Admin-Status entfernt würde, prüfen, ob noch ein anderer Admin übrig bleibt
    if (editEmp.id === current?.id && !editEmp.is_admin) {
      const otherAdmins = employees.filter((e) => e.id !== current?.id && e.is_admin && e.active !== false);
      if (otherAdmins.length === 0) {
        return toast.error("Du bist der einzige aktive Admin – Admin-Rechte können nicht entfernt werden");
      }
    }

    setSavingEdit(true);
    const { error } = await supabase
      .from("employees")
      .update({
        name,
        color,
        weekly_hours: weekly,
        monthly_hours: monthly,
        salary_type: editEmp.salary_type,
        is_admin: editEmp.is_admin,
        sort_order: sortOrder,
      } as any)
      .eq("id", editEmp.id);
    setSavingEdit(false);
    if (error) return toast.error(error.message);
    toast.success("Mitarbeiter gespeichert");
    setEditEmp(null);
    refresh();
  };

  const askDelete = async (id: string, name: string) => {
    if (!isAdmin) return toast.error("Nur Admins");
    if (id === current?.id) return toast.error("Du kannst dich nicht selbst löschen");
    // Anzahl Einträge zählen
    const [t, v] = await Promise.all([
      supabase.from("time_entries").select("id", { count: "exact", head: true }).eq("employee_id", id),
      supabase.from("vacation_entries").select("id", { count: "exact", head: true }).eq("employee_id", id),
    ]);
    const entries = (t.count ?? 0) + (v.count ?? 0);
    setDeleteCandidate({ id, name, entries });
  };

  const confirmDelete = async () => {
    if (!isAdmin) {
      setDeleteCandidate(null);
      return toast.error("Nur Admins");
    }
    if (!deleteCandidate) return;
    if (deleteCandidate.entries > 0) {
      // Schutz: nur deaktivieren statt löschen
      await supabase.from("employees").update({ active: false } as any).eq("id", deleteCandidate.id);
      toast.success(`${deleteCandidate.name} deaktiviert (Daten bleiben erhalten)`);
    } else {
      const { error } = await supabase.from("employees").delete().eq("id", deleteCandidate.id);
      if (error) return toast.error(error.message);
      toast.success("Mitarbeiter gelöscht");
    }
    setDeleteCandidate(null);
    refresh();
  };

  const norm = (s: string) => s.toLowerCase().trim();

  const filteredProjects = projects.filter((p) => {
    const q = norm(searchProjects);
    if (!q) return true;
    return (
      p.projektnummer.toLowerCase().includes(q) ||
      p.kunde.toLowerCase().includes(q) ||
      p.projektname.toLowerCase().includes(q)
    );
  });
  const filteredHolidays = holidays.filter((h) => {
    // Jahr aus dem Datum (YYYY-MM-DD) ziehen und gegen den gewählten Jahresfilter prüfen
    const y = parseInt(h.date.slice(0, 4), 10);
    if (y !== holidayYear) return false;
    const q = norm(searchHolidays);
    if (!q) return true;
    return h.name.toLowerCase().includes(q) || h.date.includes(q);
  });
  // Verfügbare Jahre für den Jahres-Umschalter (alle Jahre in denen Feiertage existieren + aktuelles Jahr)
  const holidayYears = Array.from(
    new Set<number>([
      new Date().getFullYear(),
      ...holidays.map((h) => parseInt(h.date.slice(0, 4), 10)).filter((n) => Number.isFinite(n)),
    ]),
  ).sort((a, b) => b - a);
  const filteredActivities = activities.filter((a) => {
    const q = norm(searchActivities);
    if (!q) return true;
    return a.code.toLowerCase().includes(q) || a.label.toLowerCase().includes(q);
  });
  const filteredEmployees = employees.filter((e) => {
    const q = norm(searchEmployees);
    if (!q) return true;
    return e.name.toLowerCase().includes(q);
  });

  const activeProjects = filteredProjects.filter((p) => !p.archived);
  const archivedProjects = filteredProjects.filter((p) => p.archived);

  const SearchBar = ({
    value, onChange, placeholder,
  }: { value: string; onChange: (v: string) => void; placeholder: string }) => (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pl-9 pr-9"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          aria-label="Suche leeren"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Stammdaten</h1>

      {!isAdmin && (
        <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          Nur Admins können Stammdaten ändern. Du kannst die Übersicht (Projekte, Feiertage, Mitarbeiter) ansehen, damit du weißt, womit gearbeitet wird.
        </div>
      )}

      {isAdmin && (
        <Card className="shadow-soft">
          <CardHeader>
            <CardTitle>Sicherheit · Auto-Logout</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <Label className="text-sm">Inaktivität bis Logout:</Label>
            <select
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={inactivityMin}
              disabled={savingTimeout}
              onChange={(e) => saveInactivityTimeout(parseInt(e.target.value, 10))}
            >
              {TIMEOUT_OPTIONS.map((m) => (
                <option key={m} value={m}>{m} Minuten</option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">
              Gilt für alle Mitarbeiter. Wirkt nach dem nächsten Login bzw. der nächsten Aktivität.
            </span>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="projekte">
        <TabsList>
          <TabsTrigger value="projekte">Projekte</TabsTrigger>
          <TabsTrigger value="feiertage">Feiertage</TabsTrigger>
          <TabsTrigger value="taetigkeiten">Tätigkeiten</TabsTrigger>
          <TabsTrigger value="einheiten">Einheiten</TabsTrigger>
          <TabsTrigger value="pausen">Pausen</TabsTrigger>
          <TabsTrigger value="mitarbeiter">Mitarbeiter</TabsTrigger>
        </TabsList>

        <TabsContent value="projekte" className="space-y-4">
          <Card className="shadow-soft">
            <CardHeader><CardTitle>Neues Projekt</CardTitle></CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-4">
              <Input
                placeholder="Projektnr."
                value={newProj.projektnummer}
                onChange={(e) => setNewProj({ ...newProj, projektnummer: e.target.value })}
              />
              <Input
                placeholder="Kunde"
                value={newProj.kunde}
                onChange={(e) => setNewProj({ ...newProj, kunde: e.target.value })}
              />
              <Input
                placeholder="Projektname"
                value={newProj.projektname}
                onChange={(e) => setNewProj({ ...newProj, projektname: e.target.value })}
              />
              <Button onClick={addProject} className="bg-wood">Anlegen</Button>
            </CardContent>
          </Card>

          <Card className="shadow-soft">
            <CardContent className="p-3">
              <SearchBar
                value={searchProjects}
                onChange={setSearchProjects}
                placeholder="Projekte suchen (Nr., Kunde, Name)…"
              />
              <p className="mt-2 text-xs text-muted-foreground">
                Tipp: Auf ein Projekt klicken, um alle Notizen und Holzlisten dazu zu sehen.
                Projekte werden nach Jahresende automatisch ins Archiv verschoben (anhand der ersten 2 Ziffern der Nr.).
                Die Suche oben durchsucht beide Listen.
              </p>
            </CardContent>
          </Card>

          <Card className="shadow-soft">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Aktive Projekte ({activeProjects.length})</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nummer</TableHead>
                    <TableHead>Kunde</TableHead>
                    <TableHead>Projekt</TableHead>
                    <TableHead className="text-right">Aktion</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activeProjects.map((p) => {
                    const isEditing = editProjId === p.id;
                    return (
                    <TableRow
                      key={p.id}
                      className={cn(!isEditing && "cursor-pointer hover:bg-muted/50")}
                      onClick={() => { if (!isEditing) setDetailProject(p); }}
                    >
                      <TableCell className="font-mono whitespace-nowrap" onClick={(e) => isEditing && e.stopPropagation()}>
                        {isEditing ? (
                          <Input
                            value={editProjDraft!.projektnummer}
                            onChange={(e) => setEditProjDraft({ ...editProjDraft!, projektnummer: e.target.value })}
                            className="h-9"
                          />
                        ) : p.projektnummer}
                      </TableCell>
                      <TableCell title={p.kunde} onClick={(e) => isEditing && e.stopPropagation()}>
                        {isEditing ? (
                          <Input
                            value={editProjDraft!.kunde}
                            onChange={(e) => setEditProjDraft({ ...editProjDraft!, kunde: e.target.value })}
                            className="h-9"
                          />
                        ) : p.kunde}
                      </TableCell>
                      <TableCell title={p.projektname} onClick={(e) => isEditing && e.stopPropagation()}>
                        {isEditing ? (
                          <Input
                            value={editProjDraft!.projektname}
                            onChange={(e) => setEditProjDraft({ ...editProjDraft!, projektname: e.target.value })}
                            className="h-9"
                          />
                        ) : p.projektname}
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        {isAdmin ? (
                          <div className="flex items-center justify-end gap-1">
                            {isEditing ? (
                              <>
                                <Button size="icon" variant="ghost" onClick={saveEditProject} aria-label="Speichern">
                                  <Check className="h-4 w-4 text-success" />
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => { setEditProjId(null); setEditProjDraft(null); }}>
                                  Abbruch
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button variant="ghost" size="icon" aria-label="Bearbeiten" onClick={() => startEditProject(p)}>
                                  <Pencil className="h-4 w-4 text-primary" />
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => toggleArchive(p)}>
                                  Archivieren
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label="Projekt löschen"
                                  onClick={() => deleteProject(p)}
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Aktiv</span>
                        )}
                      </TableCell>
                    </TableRow>
                    );
                  })}
                  {activeProjects.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="py-6 text-center text-sm text-muted-foreground">
                        {searchProjects ? "Keine aktiven Treffer" : "Keine aktiven Projekte"}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="shadow-soft border-muted">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-muted-foreground">
                <Archive className="h-4 w-4" /> Archiv ({archivedProjects.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 p-3">
              {archivedProjects.length === 0 ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  {searchProjects ? "Keine archivierten Treffer" : "Archiv ist leer"}
                </div>
              ) : (
                (() => {
                  // Gruppieren nach Jahr (aus Projektnummer-Präfix). Unbekanntes Jahr → "Sonstige".
                  const groups = new Map<string, Project[]>();
                  for (const p of archivedProjects) {
                    const y = projectYearFromNumber(p.projektnummer);
                    const key = y !== null ? String(y) : "Sonstige";
                    if (!groups.has(key)) groups.set(key, []);
                    groups.get(key)!.push(p);
                  }
                  // Jüngstes Jahr zuerst, "Sonstige" ans Ende
                  const sortedKeys = Array.from(groups.keys()).sort((a, b) => {
                    if (a === "Sonstige") return 1;
                    if (b === "Sonstige") return -1;
                    return parseInt(b, 10) - parseInt(a, 10);
                  });
                  // Bei aktiver Suche: Ordner aufgeklappt darstellen, sonst zugeklappt
                  const openByDefault = !!searchProjects;
                  return sortedKeys.map((key) => {
                    const list = groups.get(key)!;
                    return (
                      <details
                        key={key}
                        open={openByDefault}
                        className="group rounded-md border border-border bg-background"
                      >
                        <summary className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                          <span className="flex items-center gap-2">
                            <Archive className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-90" />
                            <span>Archiv {key}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                              {list.length}
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {/* Hinweis-Pfeil: zugeklappt = ›, offen = ⌄ */}
                            <span className="group-open:hidden">›</span>
                            <span className="hidden group-open:inline">⌄</span>
                          </span>
                        </summary>
                        <div className="border-t border-border">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Nummer</TableHead>
                                <TableHead>Kunde</TableHead>
                                <TableHead>Projekt</TableHead>
                                <TableHead className="text-right">Aktion</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {list.map((p) => {
                                const isEditing = editProjId === p.id;
                                return (
                                <TableRow
                                  key={p.id}
                                  className={cn("opacity-70 hover:opacity-100", !isEditing && "cursor-pointer hover:bg-muted/50")}
                                  onClick={() => { if (!isEditing) setDetailProject(p); }}
                                >
                                  <TableCell className="font-mono whitespace-nowrap" onClick={(e) => isEditing && e.stopPropagation()}>
                                    {isEditing ? (
                                      <Input value={editProjDraft!.projektnummer} onChange={(e) => setEditProjDraft({ ...editProjDraft!, projektnummer: e.target.value })} className="h-9" />
                                    ) : p.projektnummer}
                                  </TableCell>
                                  <TableCell title={p.kunde} onClick={(e) => isEditing && e.stopPropagation()}>
                                    {isEditing ? (
                                      <Input value={editProjDraft!.kunde} onChange={(e) => setEditProjDraft({ ...editProjDraft!, kunde: e.target.value })} className="h-9" />
                                    ) : p.kunde}
                                  </TableCell>
                                  <TableCell title={p.projektname} onClick={(e) => isEditing && e.stopPropagation()}>
                                    {isEditing ? (
                                      <Input value={editProjDraft!.projektname} onChange={(e) => setEditProjDraft({ ...editProjDraft!, projektname: e.target.value })} className="h-9" />
                                    ) : p.projektname}
                                  </TableCell>
                                  <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                                    {isAdmin ? (
                                      <div className="flex items-center justify-end gap-1">
                                        {isEditing ? (
                                          <>
                                            <Button size="icon" variant="ghost" onClick={saveEditProject} aria-label="Speichern">
                                              <Check className="h-4 w-4 text-success" />
                                            </Button>
                                            <Button size="sm" variant="ghost" onClick={() => { setEditProjId(null); setEditProjDraft(null); }}>
                                              Abbruch
                                            </Button>
                                          </>
                                        ) : (
                                          <>
                                            <Button variant="ghost" size="icon" aria-label="Bearbeiten" onClick={() => startEditProject(p)}>
                                              <Pencil className="h-4 w-4 text-primary" />
                                            </Button>
                                            <Button variant="ghost" size="sm" onClick={() => toggleArchive(p)}>
                                              Reaktivieren
                                            </Button>
                                            <Button
                                              variant="ghost"
                                              size="icon"
                                              aria-label="Projekt löschen"
                                              onClick={() => deleteProject(p)}
                                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                            >
                                              <Trash2 className="h-4 w-4" />
                                            </Button>
                                          </>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-xs text-muted-foreground">Archiviert</span>
                                    )}
                                  </TableCell>
                                </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      </details>
                    );
                  });
                })()
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="feiertage" className="space-y-4">
          {isAdmin && (
          <Card className="shadow-soft">
            <CardHeader><CardTitle>Neuer Feiertag</CardTitle></CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-4">
              <Input type="date" value={newHol.date} onChange={(e) => setNewHol({ ...newHol, date: e.target.value })} />
              <Input placeholder="Name" value={newHol.name} onChange={(e) => setNewHol({ ...newHol, name: e.target.value })} />
              <Input
                placeholder="Faktor (1=ganz, 0.5=halb)"
                value={newHol.factor}
                onChange={(e) => setNewHol({ ...newHol, factor: e.target.value })}
              />
              <Button onClick={addHoliday} className="bg-wood">Anlegen</Button>
            </CardContent>
          </Card>
          )}

          <Card className="shadow-soft">
            <CardContent className="p-3 space-y-3">
              {/* Jahres-Umschalter: standardmäßig nur das aktuelle Jahr; andere Jahre per Pfeiltasten oder Schnell-Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setHolidayYear((y) => y - 1)}
                    aria-label="Vorjahr"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="min-w-[60px] text-center text-lg font-bold">{holidayYear}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setHolidayYear((y) => y + 1)}
                    aria-label="Nächstes Jahr"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {holidayYears.map((y) => (
                    <Button
                      key={y}
                      size="sm"
                      variant={y === holidayYear ? "default" : "outline"}
                      onClick={() => setHolidayYear(y)}
                      className={y === holidayYear ? "bg-wood" : ""}
                    >
                      {y}
                    </Button>
                  ))}
                  {holidayYear !== new Date().getFullYear() && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setHolidayYear(new Date().getFullYear())}
                    >
                      Aktuelles Jahr
                    </Button>
                  )}
                </div>
              </div>
              <SearchBar
                value={searchHolidays}
                onChange={setSearchHolidays}
                placeholder="Feiertage suchen (Name oder Datum)…"
              />
            </CardContent>
          </Card>

          <Card className="shadow-soft">
            <CardContent className="p-0">
              <Table className="table-fixed w-full">
                <colgroup>
                  <col className="w-[18%]" />
                  <col />
                  <col className="w-[12%]" />
                  <col className="w-[22%]" />
                </colgroup>
                <TableHeader>
                  <TableRow>
                    <TableHead>Datum</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Faktor</TableHead>
                    <TableHead className="text-right">Aktion</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredHolidays.map((h) => {
                    const isEditing = editHolId === h.id;
                    return (
                    <TableRow key={h.id}>
                      <TableCell className="tabular-nums">
                        {isEditing ? (
                          <Input type="date" value={editHolDraft!.date} onChange={(e) => setEditHolDraft({ ...editHolDraft!, date: e.target.value })} className="h-9" />
                        ) : h.date}
                      </TableCell>
                      <TableCell className="break-words">
                        {isEditing ? (
                          <Input value={editHolDraft!.name} onChange={(e) => setEditHolDraft({ ...editHolDraft!, name: e.target.value })} className="h-9" />
                        ) : h.name}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {isEditing ? (
                          <Input value={editHolDraft!.factor} onChange={(e) => setEditHolDraft({ ...editHolDraft!, factor: e.target.value })} className="h-9" inputMode="decimal" />
                        ) : h.factor}
                      </TableCell>
                      <TableCell className="text-right">
                        {isAdmin && (
                          <div className="flex items-center justify-end gap-1">
                            {isEditing ? (
                              <>
                                <Button variant="ghost" size="icon" onClick={saveEditHoliday} aria-label="Speichern">
                                  <Check className="h-4 w-4 text-success" />
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => { setEditHolId(null); setEditHolDraft(null); }}>
                                  Abbruch
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button variant="ghost" size="icon" onClick={() => startEditHoliday(h)} aria-label="Bearbeiten">
                                  <Pencil className="h-4 w-4 text-primary" />
                                </Button>
                                <Button variant="ghost" size="icon" onClick={() => removeHoliday(h.id)} aria-label="Löschen">
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                    );
                  })}
                  {filteredHolidays.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="py-6 text-center text-sm text-muted-foreground">
                        Keine Treffer
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="taetigkeiten" className="space-y-4">
          {isAdmin && (
            <Card className="shadow-soft">
              <CardHeader><CardTitle>Neue Tätigkeit</CardTitle></CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-4">
                <Input
                  placeholder="Code (z.B. AB)"
                  value={newAct.code}
                  onChange={(e) => setNewAct({ ...newAct, code: e.target.value })}
                  maxLength={8}
                />
                <Input
                  className="md:col-span-2"
                  placeholder="Bezeichnung (z.B. AB - Abwesenheit)"
                  value={newAct.label}
                  onChange={(e) => setNewAct({ ...newAct, label: e.target.value })}
                />
                <Button onClick={addActivity} className="bg-wood">Anlegen</Button>
              </CardContent>
            </Card>
          )}

          <Card className="shadow-soft">
            <CardContent className="p-3">
              <SearchBar
                value={searchActivities}
                onChange={setSearchActivities}
                placeholder="Tätigkeiten suchen (Code oder Bezeichnung)…"
              />
            </CardContent>
          </Card>

          <Card className="shadow-soft">
            <CardContent className="p-0">
              <Table className="table-fixed w-full">
                <colgroup>
                  <col className="w-[18%]" />
                  <col />
                  <col className="w-[24%]" />
                </colgroup>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Bezeichnung</TableHead>
                    <TableHead className="text-right">Aktion</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredActivities.map((a) => {
                    const isEditing = editActId === a.id;
                    return (
                    <TableRow key={a.id}>
                      <TableCell className="font-mono break-words">
                        {isEditing ? (
                          <Input value={editActDraft!.code} onChange={(e) => setEditActDraft({ ...editActDraft!, code: e.target.value })} className="h-9" maxLength={8} />
                        ) : a.code}
                      </TableCell>
                      <TableCell className="break-words">
                        {isEditing ? (
                          <Input value={editActDraft!.label} onChange={(e) => setEditActDraft({ ...editActDraft!, label: e.target.value })} className="h-9" />
                        ) : a.label}
                      </TableCell>
                      <TableCell className="text-right">
                        {isAdmin && (
                          <div className="flex items-center justify-end gap-1">
                            {isEditing ? (
                              <>
                                <Button variant="ghost" size="icon" onClick={saveEditActivity} aria-label="Speichern">
                                  <Check className="h-4 w-4 text-success" />
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => { setEditActId(null); setEditActDraft(null); }}>
                                  Abbruch
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button variant="ghost" size="icon" onClick={() => startEditActivity(a)} aria-label="Bearbeiten">
                                  <Pencil className="h-4 w-4 text-primary" />
                                </Button>
                                <Button variant="ghost" size="icon" onClick={() => removeActivity(a.id)} aria-label="Löschen">
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                    );
                  })}
                  {filteredActivities.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="py-6 text-center text-sm text-muted-foreground">
                        Keine Treffer
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="einheiten" className="space-y-4">
          {isAdmin && (
            <Card className="shadow-soft">
              <CardHeader><CardTitle>Neue Einheit</CardTitle></CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-4">
                <Input
                  placeholder="Kürzel (z.B. l)"
                  value={newUnit.value}
                  onChange={(e) => setNewUnit({ ...newUnit, value: e.target.value })}
                  maxLength={12}
                />
                <Input
                  className="md:col-span-2"
                  placeholder="Bezeichnung (z.B. Liter)"
                  value={newUnit.label}
                  onChange={(e) => setNewUnit({ ...newUnit, label: e.target.value })}
                />
                <Button onClick={addMaterialUnit} className="bg-wood">Anlegen</Button>
              </CardContent>
            </Card>
          )}

          <Card className="shadow-soft">
            <CardContent className="p-0">
              <Table className="table-fixed w-full">
                <colgroup>
                  <col className="w-[18%]" />
                  <col />
                  <col className="w-[28%]" />
                </colgroup>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kürzel</TableHead>
                    <TableHead>Bezeichnung</TableHead>
                    <TableHead className="text-right">Aktion</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {units.map((u, idx) => {
                    const isEditing = editUnit?.original === u.value;
                    return (
                      <TableRow key={u.value}>
                        <TableCell className="font-mono">
                          {isEditing ? (
                            <Input
                              value={editUnit!.value}
                              onChange={(e) => setEditUnit({ ...editUnit!, value: e.target.value })}
                              maxLength={12}
                              className="h-9"
                            />
                          ) : (
                            u.value
                          )}
                        </TableCell>
                        <TableCell>
                          {isEditing ? (
                            <Input
                              value={editUnit!.label}
                              onChange={(e) => setEditUnit({ ...editUnit!, label: e.target.value })}
                              className="h-9"
                            />
                          ) : (
                            u.label
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {!isAdmin && <span className="text-xs text-muted-foreground">—</span>}
                          {isAdmin && isEditing && (
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                className="bg-wood"
                                onClick={async () => {
                                  await updateMaterialUnit(u.value, { value: editUnit!.value, label: editUnit!.label });
                                  setEditUnit(null);
                                }}
                              >
                                <Check className="mr-1 h-4 w-4" /> Speichern
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setEditUnit(null)}>
                                Abbrechen
                              </Button>
                            </div>
                          )}
                          {isAdmin && !isEditing && (
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={idx === 0}
                                onClick={() => moveMaterialUnit(u.value, -1)}
                                aria-label="Nach oben"
                              >
                                <ArrowUp className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={idx === units.length - 1}
                                onClick={() => moveMaterialUnit(u.value, 1)}
                                aria-label="Nach unten"
                              >
                                <ArrowDown className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setEditUnit({ original: u.value, value: u.value, label: u.label })}
                                aria-label="Bearbeiten"
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={units.length <= 1}
                                onClick={() => removeMaterialUnit(u.value)}
                                aria-label="Löschen"
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              {isAdmin && (
                <div className="border-t border-border p-3 text-right">
                  <Button variant="outline" size="sm" onClick={resetMaterialUnits}>
                    Standardliste wiederherstellen
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pausen" className="space-y-4">
          <BreaksAdmin isAdmin={isAdmin} />
        </TabsContent>

        <TabsContent value="mitarbeiter" className="space-y-4">
          {isAdmin && (
            <Card className="shadow-soft">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <UserPlus className="h-5 w-5" /> Neuer Mitarbeiter
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-6">
                <div className="space-y-1.5 md:col-span-2">
                  <Label>Name</Label>
                  <Input value={newEmp.name} onChange={(e) => setNewEmp({ ...newEmp, name: e.target.value })} />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <ColorPicker
                    value={newEmp.color}
                    onChange={(hex) => setNewEmp({ ...newEmp, color: hex })}
                    usedHexes={employees.map((e) => e.color)}
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label>Lohn-Typ</Label>
                  <select
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={newEmp.salary_type}
                    onChange={(e) => setNewEmp({ ...newEmp, salary_type: e.target.value as "vollzeit" | "monatlich" })}
                  >
                    <option value="vollzeit">Vollzeit / Wochenstunden</option>
                    <option value="monatlich">Monatsstunden (Minijob/Teilzeit)</option>
                  </select>
                </div>
                {newEmp.salary_type === "vollzeit" ? (
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>Wochenstd.</Label>
                    <Input
                      inputMode="decimal"
                      value={newEmp.weekly_hours}
                      onChange={(e) => setNewEmp({ ...newEmp, weekly_hours: e.target.value })}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      40 = Vollzeit (Mo–Do 8,5 h, Fr 6 h). Abweichende Werte werden proportional skaliert.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>Monatsstd.</Label>
                    <Input
                      inputMode="decimal"
                      value={newEmp.monthly_hours}
                      onChange={(e) => setNewEmp({ ...newEmp, monthly_hours: e.target.value })}
                      placeholder="z.B. 40"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Soll wird nur monatlich verglichen. Tagessoll = 0 (Stunden frei eintragbar).
                    </p>
                  </div>
                )}
                <div className="space-y-1.5 md:col-span-1">
                  <Label>PIN (4 Ziffern)</Label>
                  <Input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={newEmp.pin}
                    onChange={(e) => setNewEmp({ ...newEmp, pin: e.target.value.replace(/\D/g, "") })}
                  />
                </div>
                <div className="flex items-end justify-between gap-3 md:col-span-1">
                  <div className="flex items-center gap-2">
                    <Switch checked={newEmp.is_admin} onCheckedChange={(v) => setNewEmp({ ...newEmp, is_admin: v })} />
                    <Label className="text-xs">Admin</Label>
                  </div>
                </div>
                <div className="md:col-span-6">
                  <Button onClick={addEmployee} className="bg-wood">Mitarbeiter anlegen</Button>
                </div>
              </CardContent>
            </Card>
          )}

          {isAdmin && (
          <Card className="shadow-soft">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="h-5 w-5" /> PIN ändern
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Mitarbeiter</Label>
                <select
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={pinChange.id}
                  onChange={(e) => setPinChange({ ...pinChange, id: e.target.value })}
                >
                  <option value="">Wählen…</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}{e.active === false ? " (inaktiv)" : ""}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Neue PIN (4 Ziffern)</Label>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinChange.pin}
                  onChange={(e) => setPinChange({ ...pinChange, pin: e.target.value.replace(/\D/g, "") })}
                />
              </div>
              <div className="flex items-end">
                <Button onClick={changePin} className="h-10 w-full bg-wood">Speichern</Button>
              </div>
            </CardContent>
          </Card>
          )}

          <Card className="shadow-soft">
            <CardContent className="p-3">
              <SearchBar
                value={searchEmployees}
                onChange={setSearchEmployees}
                placeholder="Mitarbeiter suchen (Name)…"
              />
            </CardContent>
          </Card>

          <Card className="shadow-soft">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Farbe</TableHead>
                    <TableHead>Soll</TableHead>
                    <TableHead>Admin</TableHead>
                    <TableHead>Status</TableHead>
                    {isAdmin && <TableHead className="text-right">Aktionen</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEmployees.map((e) => (
                    <TableRow key={e.id} className={e.active === false ? "opacity-50" : ""}>
                      <TableCell className="font-medium">{e.name}</TableCell>
                      <TableCell>
                        <span className="inline-block h-5 w-10 rounded" style={{ backgroundColor: `#${e.color}` }} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {(e as any).salary_type === "monatlich"
                          ? <span title="Monatsstunden">{Number((e as any).monthly_hours ?? 0)} h/Mon.</span>
                          : <span title="Wochenstunden">{e.weekly_hours} h/Wo.</span>}
                      </TableCell>
                      <TableCell>{e.is_admin ? "Ja" : "Nein"}</TableCell>
                      <TableCell>
                        {e.active === false ? (
                          <span className="text-xs text-muted-foreground">Inaktiv</span>
                        ) : (
                          <span className="text-xs text-green-700">Aktiv</span>
                        )}
                      </TableCell>
                      {isAdmin && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="icon" title="Bearbeiten" onClick={() => openEdit(e)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title={e.active === false ? "Aktivieren" : "Deaktivieren"}
                              onClick={() => toggleActive(e.id, e.active !== false)}
                            >
                              {e.active === false
                                ? <Power className="h-4 w-4 text-green-700" />
                                : <PowerOff className="h-4 w-4 text-muted-foreground" />}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Löschen"
                              onClick={() => askDelete(e.id, e.name)}
                              disabled={e.id === current?.id}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                  {filteredEmployees.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={isAdmin ? 6 : 5} className="py-6 text-center text-sm text-muted-foreground">
                        Keine Treffer
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <AlertDialog open={!!deleteCandidate} onOpenChange={(o) => !o && setDeleteCandidate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteCandidate && deleteCandidate.entries > 0
                ? `${deleteCandidate.name} deaktivieren?`
                : `${deleteCandidate?.name} löschen?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteCandidate && deleteCandidate.entries > 0 ? (
                <>
                  <strong>{deleteCandidate.name}</strong> hat <strong>{deleteCandidate.entries}</strong> Einträge
                  (Zeit & Urlaub) in der Dokumentation. Diese bleiben erhalten.
                  <br /><br />
                  Der Mitarbeiter wird nur <strong>deaktiviert</strong> und nicht mehr in Auswahllisten angezeigt.
                  Alle historischen Daten bleiben in den Auswertungen, der Jahrestabelle und im Kalender sichtbar.
                </>
              ) : (
                <>
                  <strong>{deleteCandidate?.name}</strong> hat keine Einträge und kann komplett gelöscht werden.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>
              {deleteCandidate && deleteCandidate.entries > 0 ? "Deaktivieren" : "Löschen"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!editEmp} onOpenChange={(o) => !o && setEditEmp(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Mitarbeiter bearbeiten</DialogTitle>
            <DialogDescription>
              Name, Farbe, Wochenstunden, Sortierung und Admin-Status ändern.
              Die PIN wird separat über „PIN ändern" gesetzt.
            </DialogDescription>
          </DialogHeader>
          {editEmp && (
            <div className="grid gap-3">
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input
                  value={editEmp.name}
                  onChange={(e) => setEditEmp({ ...editEmp, name: e.target.value })}
                />
              </div>
              <ColorPicker
                value={editEmp.color}
                onChange={(hex) => setEditEmp({ ...editEmp, color: hex })}
                label="Farbe (RAL)"
                usedHexes={employees.filter((e) => e.id !== editEmp.id).map((e) => e.color)}
              />
              <div className="space-y-1.5">
                <Label>Lohn-Typ</Label>
                <select
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={editEmp.salary_type}
                  onChange={(e) => setEditEmp({ ...editEmp, salary_type: e.target.value as "vollzeit" | "monatlich" })}
                >
                  <option value="vollzeit">Vollzeit / Wochenstunden</option>
                  <option value="monatlich">Monatsstunden (Minijob/Teilzeit)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {editEmp.salary_type === "vollzeit" ? (
                  <div className="space-y-1.5">
                    <Label>Wochenstd.</Label>
                    <Input
                      inputMode="decimal"
                      value={editEmp.weekly_hours}
                      onChange={(e) => setEditEmp({ ...editEmp, weekly_hours: e.target.value })}
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label>Monatsstd.</Label>
                    <Input
                      inputMode="decimal"
                      value={editEmp.monthly_hours}
                      onChange={(e) => setEditEmp({ ...editEmp, monthly_hours: e.target.value })}
                    />
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label>Sortierung</Label>
                  <Input
                    type="number"
                    value={editEmp.sort_order}
                    onChange={(e) => setEditEmp({ ...editEmp, sort_order: e.target.value })}
                  />
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {editEmp.salary_type === "vollzeit"
                  ? "Vollzeit: Tagessoll Mo–Do 8,5 h, Fr 6 h (skaliert auf Wochenstd.). Urlaub/Krank werden mit Tagessoll gutgeschrieben."
                  : "Monatslohn: Kein festes Tagessoll. Soll wird nur monatlich verglichen. Urlaub/Krank zählen anteilig (Monatsstd. ÷ Arbeitstage)."}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <Switch
                  checked={editEmp.is_admin}
                  onCheckedChange={(v) => setEditEmp({ ...editEmp, is_admin: v })}
                />
                <Label className="text-sm">Admin-Rechte</Label>
              </div>
              {editEmp.id === current?.id && (
                <p className="text-xs text-muted-foreground">
                  Hinweis: Du bearbeitest dich selbst. Wenn du der einzige Admin bist,
                  kannst du dir die Admin-Rechte nicht entziehen.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditEmp(null)} disabled={savingEdit}>
              Abbrechen
            </Button>
            <Button onClick={saveEdit} disabled={savingEdit} className="bg-wood">
              {savingEdit ? "Speichert…" : "Speichern"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ProjectDetailsDialog
        open={!!detailProject}
        onOpenChange={(o) => { if (!o) setDetailProject(null); }}
        project={detailProject}
      />
    </div>
  );
}
