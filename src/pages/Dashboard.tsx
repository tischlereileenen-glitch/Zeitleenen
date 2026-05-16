import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { Plus, Trash2, Clock, Pencil, Users, Coffee } from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { offlineInsert, offlineDelete } from "@/lib/offlineMutate";
import { getCachedStatic, refreshStaticCache } from "@/lib/sync";
import { cacheGet, cacheSet, outboxAll } from "@/lib/offlineDb";
import EntryEditDialog, { type EditEntry } from "@/components/EntryEditDialog";
import ProjectPicker from "@/components/ProjectPicker";
import NoteBoard from "@/components/NoteBoard";
import BreakOverrideDialog from "@/components/BreakOverrideDialog";
import { nextProjectNumber } from "@/lib/projectArchive";
import { noteToText } from "@/lib/noteFormat";
import { getDailyTargetHours, getSalaryType } from "@/lib/workSchedule";
import {
  buildEffectiveBreaks,
  shouldShowBreaksForDay,
  totalBreakMinutes,
  type BreakSetting,
  type BreakOverride,
  type EffectiveBreak,
} from "@/lib/breaks";
import { useConfirm } from "@/components/ConfirmProvider";
import { applyAwhSign, isAwhProject } from "@/lib/awh";
import WorkDescriptionCombobox from "@/components/WorkDescriptionCombobox";
import { ensureWorkDescription } from "@/lib/ensureWorkDescription";

// Mapping: Projekt-Nr (lowercase) → Auto-Tätigkeits-Code, der bei Auswahl gesetzt wird.
// Gilt für ALLE Abwesenheits-Projekte (inkl. AWH), damit der Nutzer die
// Tätigkeit nicht jedes Mal manuell auswählen muss.
const PROJECT_AUTO_ACTIVITY: Record<string, string> = {
  urlaub: "AB",
  krank: "AB",
  schule: "AB",
  sonderurlaub: "AB",
  awh: "AB",
};

const normalizeAutoKey = (value?: string | null) => (value ?? "").trim().toLowerCase();

const getProjectAutoActivityCode = (project?: Project | null) => {
  if (!project) return null;
  return PROJECT_AUTO_ACTIVITY[normalizeAutoKey(project.projektnummer)] ?? null;
};

const findAutoActivity = (list: Activity[], code: string) => {
  const wanted = normalizeAutoKey(code);
  return list.find((a) => normalizeAutoKey(a.code) === wanted)
    ?? (wanted === "ab" ? list.find((a) => normalizeAutoKey(a.label).includes("abwesenheit")) : undefined);
};

// Projekte, bei denen Stunden + vacation_entry automatisch erzeugt werden
// (Tagessoll-Vorbelegung). AWH gehört bewusst NICHT dazu — dort trägt der
// Nutzer die Stunden selbst ein.
const AUTO_FILL_ABSENCE = new Set(["urlaub", "krank", "schule", "sonderurlaub"]);

type Project = { id: string; projektnummer: string; kunde: string; projektname: string; archived?: boolean };
type Activity = { id: string; code: string; label: string };
type WorkDesc = { id: string; label: string };
type Entry = {
  id: string;
  date: string;
  hours: number;
  description: string | null;
  note: string | null;
  project_id?: string;
  activity_id?: string;
  projects: Project;
  activities: Activity;
};

export default function Dashboard() {
  const { current, activeEmployees } = useAuth();
  const isAdmin = current?.is_admin === true;
  const confirm = useConfirm();
  const [targetEmployeeId, setTargetEmployeeId] = useState<string>("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [allProjects, setAllProjects] = useState<Project[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [descriptions, setDescriptions] = useState<WorkDesc[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [pendingEntries, setPendingEntries] = useState<Entry[]>([]); // optimistische Offline-Einträge
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [projectId, setProjectId] = useState("");
  const [activityId, setActivityId] = useState("");
  const [description, setDescription] = useState("");
  const [hours, setHours] = useState("");
  // Letzter automatisch befüllter Wert (für Urlaub/Krank etc.).
  // Solange `hours` exakt diesem Wert entspricht, gilt der Eintrag als
  // "noch nicht manuell verändert" und darf bei Datums-/Projektwechsel
  // automatisch aktualisiert werden. Sobald der Benutzer das Feld editiert,
  // weichen die Werte ab → Automatik pausiert für diesen Eintrag.
  const [autoFilledHours, setAutoFilledHours] = useState<string>("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [newProjOpen, setNewProjOpen] = useState(false);
  const [newProj, setNewProj] = useState({ projektnummer: "", kunde: "", projektname: "" });
  const [newActOpen, setNewActOpen] = useState(false);
  const [newAct, setNewAct] = useState({ code: "", label: "" });
  const [editEntry, setEditEntry] = useState<EditEntry | null>(null);

  // Pausen
  const [breakSettings, setBreakSettings] = useState<BreakSetting[]>([]);
  const [breakOverrides, setBreakOverrides] = useState<BreakOverride[]>([]);
  const [editBreak, setEditBreak] = useState<EffectiveBreak | null>(null);

  // Standard: man selbst – ohne Auswahl bleibt es bei sich
  useEffect(() => {
    if (current && !targetEmployeeId) setTargetEmployeeId(current.id);
  }, [current, targetEmployeeId]);

  const targetEmployee = useMemo(
    () => activeEmployees.find((e) => e.id === targetEmployeeId) ?? current,
    [activeEmployees, targetEmployeeId, current],
  );
  const isOtherUser = !!current && targetEmployeeId && targetEmployeeId !== current.id;

  const selectedProject = useMemo(
    () => allProjects.find((p) => p.id === projectId) ?? projects.find((p) => p.id === projectId),
    [allProjects, projects, projectId],
  );

  // Ist das gewählte Projekt eines, das Auto-Stunden-Vorbelegung bekommt
  // (Urlaub/Krank/Schule/Sonderurlaub — NICHT AWH).
  const isAbsenceProject = useMemo(() => {
    if (!selectedProject) return false;
    const key = (selectedProject.projektnummer || "").trim().toLowerCase();
    return AUTO_FILL_ABSENCE.has(key);
  }, [selectedProject]);

  // Tagessoll für den ausgewählten Mitarbeiter am gewählten Datum.
  // - Vollzeit: laut Wochenmuster (Mo–Do 8,5 h, Fr 6 h bei 40 h/Woche)
  // - Monatslohn (Minijob/Teilzeit): kein festes Tagessoll. Für die
  //   automatische Vorbelegung bei Urlaub/Krank wird Monatsstd. ÷ 21,67
  //   (statistischer Monatsdurchschnitt) angesetzt. Im Monat/Überstunden
  //   wird dann mit den tatsächlichen Arbeitstagen exakt gerechnet.
  const dailyTarget = useMemo(() => {
    if (!targetEmployee) return 0;
    if (getSalaryType(targetEmployee as any) === "monatlich") {
      const monthly = Number((targetEmployee as any).monthly_hours ?? 0);
      return monthly > 0 ? monthly / 21.67 : 0;
    }
    const weekly = Number(targetEmployee?.weekly_hours ?? 40);
    const [y, m, d] = date.split("-").map(Number);
    const dt = new Date(y, (m ?? 1) - 1, d ?? 1);
    return getDailyTargetHours(dt.getDay(), weekly);
  }, [targetEmployee, date]);

  // Auto-Befüllung der Dauer bei Abwesenheits-Projekten (Urlaub/Krank/Schule/Sonderurlaub).
  // Reagiert auf Wechsel von Datum, Projekt und Mitarbeiter.
  // Pausiert automatisch, sobald der Nutzer den Wert manuell verändert hat
  // (erkannt am Vergleich mit dem zuletzt automatisch gesetzten Wert).
  useEffect(() => {
    if (!isAbsenceProject) {
      // Wechsel weg von einem Abwesenheits-Projekt: wenn das Feld noch
      // exakt den auto-gesetzten Wert enthält, wieder leeren — sonst hätte
      // der Nutzer einen Fremdwert im Feld stehen.
      if (autoFilledHours && hours === autoFilledHours) {
        setHours("");
        setAutoFilledHours("");
      }
      return;
    }
    if (dailyTarget <= 0) return;
    // Format wie im Eingabefeld: deutsches Komma, 2 Nachkommastellen
    const next = dailyTarget.toFixed(2).replace(".", ",");
    // Nur überschreiben, wenn Feld leer ist ODER noch unverändert seit
    // dem letzten Auto-Fill (= keine manuelle Eingabe).
    if (hours === "" || hours === autoFilledHours) {
      setHours(next);
      setAutoFilledHours(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAbsenceProject, dailyTarget]);

  // Auto-Tätigkeit auch dann nachziehen, wenn Projekte/Tätigkeiten erst nach
  // der Projektauswahl aus Cache/Backend geladen werden.
  useEffect(() => {
    const autoCode = getProjectAutoActivityCode(selectedProject);
    if (!autoCode) return;
    const target = findAutoActivity(activities, autoCode);
    if (target && activityId !== target.id) setActivityId(target.id);
  }, [selectedProject, activities, activityId]);


  const loadStatic = async () => {
    if (navigator.onLine) {
      const [pAll, a, w] = await Promise.all([
        supabase.from("projects").select("*").order("projektnummer", { ascending: false }),
        supabase.from("activities").select("*").order("sort_order"),
        supabase.from("work_descriptions").select("*").order("sort_order"),
      ]);
      if (pAll.data) {
        const list = pAll.data as Project[];
        setAllProjects(list);
        setProjects(list.filter((p) => !p.archived));
      }
      if (a.data) setActivities(a.data as Activity[]);
      if (w.data) setDescriptions(w.data as WorkDesc[]);
      // Cache mit-aktualisieren
      refreshStaticCache();
    } else {
      const [pAll, a, w] = await Promise.all([
        getCachedStatic<Project & { archived?: boolean }>("projects"),
        getCachedStatic<Activity>("activities"),
        getCachedStatic<WorkDesc>("work_descriptions"),
      ]);
      setAllProjects(pAll);
      setProjects(pAll.filter((p) => !p.archived));
      setActivities(a);
      setDescriptions(w);
    }
  };

  const entriesCacheKey = () =>
    targetEmployeeId ? `time_entries_day_${targetEmployeeId}_${date}` : null;
  const pendingCacheKey = () =>
    targetEmployeeId ? `time_entries_pending_${targetEmployeeId}_${date}` : null;
  const deletedCacheKey = () =>
    targetEmployeeId ? `time_entries_deleted_${targetEmployeeId}_${date}` : null;

  const loadEntries = async () => {
    if (!targetEmployeeId) return;
    const ckey = entriesCacheKey()!;
    const pkey = pendingCacheKey()!;
    const dkey = deletedCacheKey()!;

    // Lösch-Marker nur respektieren, solange das passende Delete noch in
    // der Outbox liegt. Sonst: stale Marker aufräumen, sonst bleiben
    // Einträge dauerhaft unsichtbar (Hauptursache für „Eintrag fehlt").
    const allDeletedIds = (await cacheGet<string[]>(dkey)) ?? [];
    let deletedIds = allDeletedIds;
    let ops = [] as Awaited<ReturnType<typeof outboxAll>>;
    try {
      ops = await outboxAll();
    } catch {
      ops = [];
    }

    if (allDeletedIds.length > 0) {
      try {
        const pendingDeleteIds = new Set(
          ops
            .filter((o) => o.op === "delete" && o.table === "time_entries")
            .map((o) => String(o.payload?.id ?? "")),
        );
        deletedIds = allDeletedIds.filter((id) => pendingDeleteIds.has(id));
        if (deletedIds.length !== allDeletedIds.length) {
          await cacheSet(dkey, deletedIds);
        }
      } catch {
        // Im Zweifel lieber anzeigen als verstecken
        deletedIds = [];
      }
    }

    const pendingRaw = (await cacheGet<Entry[]>(pkey)) ?? [];
    const pending = pendingRaw.flatMap((entry) => {
      const queuedInsert = ops.find(
        (o) => o.table === "time_entries"
          && o.op === "insert"
          && (o.tempId === entry.id || o.payload?.id === entry.id),
      );
      if (!queuedInsert) return [];
      const payload = queuedInsert.payload ?? {};
      const nextProjectId = payload.project_id ?? entry.project_id ?? entry.projects?.id;
      const nextActivityId = payload.activity_id ?? entry.activity_id ?? entry.activities?.id;
      const nextProject = allProjects.find((p) => p.id === nextProjectId)
        ?? projects.find((p) => p.id === nextProjectId)
        ?? entry.projects;
      const nextActivity = activities.find((a) => a.id === nextActivityId) ?? entry.activities;
      return [{
        ...entry,
        ...payload,
        id: entry.id,
        date: payload.date ?? entry.date,
        hours: Number(payload.hours ?? entry.hours),
        description: payload.description ?? entry.description,
        note: payload.note ?? entry.note,
        project_id: nextProjectId,
        activity_id: nextActivityId,
        projects: nextProject,
        activities: nextActivity,
      } as Entry];
    });
    if (pendingRaw.length > 0) {
      await cacheSet(pkey, pending);
    }
    setPendingEntries(pending);

    const cached = (await cacheGet<Entry[]>(ckey)) ?? [];
    setEntries(cached.filter((e) => !deletedIds.includes(e.id)));

    if (!navigator.onLine) return;

    const { data } = await supabase
      .from("time_entries")
      .select("id,date,hours,description,note,project_id,activity_id,projects(id,projektnummer,kunde,projektname),activities(id,code,label)")
      .eq("employee_id", targetEmployeeId)
      .eq("date", date)
      .order("created_at");
    if (data) {
      const list = data as any as Entry[];
      await cacheSet(ckey, list);
      const stillDeleted = deletedIds.filter((id) => list.some((e) => e.id === id));
      if (stillDeleted.length !== deletedIds.length) {
        await cacheSet(dkey, stillDeleted);
      }
      setEntries(list.filter((e) => !stillDeleted.includes(e.id)));

      // Pending aufräumen: entfernen, sobald ein passender Server-Eintrag
      // existiert. Match per ID ODER Inhalt (Stunden+Projekt+Tätigkeit),
      // damit Duplikate nach Sync verschwinden — auch wenn der Server
      // eine neue UUID vergeben hat.
      const serverIds = new Set(list.map((e) => e.id));
      const cleanedPending = pending.filter((p) => {
        if (serverIds.has(p.id)) return false;
        const dup = list.some(
          (e) =>
            Math.abs(Number(e.hours)) === Math.abs(Number(p.hours)) &&
            e.projects?.id === p.projects?.id &&
            e.activities?.id === p.activities?.id,
        );
        return !dup;
      });
      if (cleanedPending.length !== pending.length) {
        await cacheSet(pkey, cleanedPending);
        setPendingEntries(cleanedPending);
      }
    }
  };

  // Pausen laden (Standard-Pausen + Tages-Overrides)
  const loadBreaks = async () => {
    if (!navigator.onLine) {
      const cachedSettings = (await cacheGet<BreakSetting[]>("break_settings")) ?? [];
      setBreakSettings(cachedSettings);
      // Overrides offline ggf. leer — Override-Bearbeitung erfordert Online
      return;
    }
    const [s, o] = await Promise.all([
      supabase.from("break_settings").select("*").order("sort_order"),
      targetEmployeeId
        ? supabase.from("break_overrides")
            .select("*")
            .eq("employee_id", targetEmployeeId)
            .eq("date", date)
        : Promise.resolve({ data: [] as BreakOverride[] }),
    ]);
    if (s.data) {
      setBreakSettings(s.data as BreakSetting[]);
      await cacheSet("break_settings", s.data);
    }
    setBreakOverrides(((o as any).data ?? []) as BreakOverride[]);
  };

  useEffect(() => {
    loadStatic();
  }, []);
  useEffect(() => {
    loadEntries();
    loadBreaks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetEmployeeId, date]);

  // Bei Online-Werden ODER nach erfolgreichem Sync: alles neu laden
  useEffect(() => {
    const handler = () => {
      loadStatic();
      loadEntries();
      loadBreaks();
    };
    window.addEventListener("online", handler);
    window.addEventListener("leenen:synced", handler as EventListener);
    return () => {
      window.removeEventListener("online", handler);
      window.removeEventListener("leenen:synced", handler as EventListener);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetEmployeeId, date]);

  const visibleEntries = [...entries, ...pendingEntries];
  // Tages-Netto: AWH-Einträge (in der DB negativ gespeichert) werden hier
  // wie bei Monatsübersicht/Jahrestabelle als positiver Bestandteil der
  // Arbeitszeit gezählt – Pausen sind davon nicht betroffen, die werden
  // separat angezeigt und nicht summiert.
  const totalToday = visibleEntries.reduce((s, e) => s + Math.abs(Number(e.hours)), 0);

  // Mapping: Projekt → Abwesenheits-Typ (vacation_entries)
  const VACATION_PROJECT_MAP: Record<string, string> = {
    urlaub: "urlaub",
    krank: "krank",
    schule: "schule",
    sonderurlaub: "sonderurlaub",
  };

  const getVacationType = (proj?: Project) => {
    if (!proj) return null;
    const key = (proj.projektnummer || "").trim().toLowerCase();
    return VACATION_PROJECT_MAP[key] ?? null;
  };

  // Effektive Pausen für diesen Tag (nach Anwendung von Overrides)
  const effectiveBreaks = useMemo(
    () => buildEffectiveBreaks(breakSettings, breakOverrides),
    [breakSettings, breakOverrides],
  );

  // Pausen werden nur an "echten" Arbeitstagen angezeigt:
  // mind. ein Eintrag mit Stunden > 0, der KEIN Urlaub/Krank/Schule/Sonderurlaub ist.
  const showBreaksToday = useMemo(() => {
    const hasRealWork = visibleEntries.some(
      (e) => Number(e.hours) > 0 && !getVacationType(e.projects),
    );
    const hasFullDayAbsence = visibleEntries.some((e) => !!getVacationType(e.projects));
    return shouldShowBreaksForDay({
      hasWorkEntries: hasRealWork,
      isFullHoliday: false, // wird im Monat geprüft, hier reicht die Tagesliste
      fullDayAbsence: hasFullDayAbsence,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleEntries]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetEmployeeId) return;
    const proj = allProjects.find((p) => p.id === projectId) ?? projects.find((p) => p.id === projectId);
    const vacType = getVacationType(proj);
    const autoActivity = findAutoActivity(activities, getProjectAutoActivityCode(proj) ?? "");
    const effectiveActivityId = activityId || autoActivity?.id || "";
    // Bei Urlaub/Krank/Schule/Sonderurlaub: KEINE Tätigkeit nötig.
    // Die Dauer ist standardmäßig automatisch befüllt (Tagessoll), kann
    // aber vom Nutzer überschrieben werden (z.B. nur 4h krank).
    if (!projectId || (!vacType && !effectiveActivityId) || !hours) {
      toast.error(vacType ? "Bitte Projekt und Dauer angeben" : "Bitte Projekt, Tätigkeit und Dauer angeben");
      return;
    }

    const h = parseFloat(hours.replace(",", "."));
    if (!h || h <= 0 || h > 24) {
      toast.error("Dauer ungültig");
      return;
    }
    setBusy(true);

    // SONDERFALL Urlaub/Krank/Schule: NUR vacation_entry, KEIN time_entry.
    // So wird der Tag nur einmal als Ist gezählt (über das Tagessoll in Monat.tsx).
    if (vacType) {
      if (!navigator.onLine) {
        setBusy(false);
        toast.error("Urlaub/Krank/Schule erfordert eine Online-Verbindung");
        return;
      }
      const halfDay = h < dailyTarget * 0.75;
      const { data: existing } = await supabase
        .from("vacation_entries")
        .select("id")
        .eq("employee_id", targetEmployeeId)
        .eq("type", vacType)
        .lte("start_date", date)
        .gte("end_date", date)
        .maybeSingle();
      if (existing) {
        setBusy(false);
        toast.error(`${vacType} ist für diesen Tag bereits eingetragen`);
        return;
      }
      const { error } = await supabase.from("vacation_entries").insert({
        employee_id: targetEmployeeId,
        start_date: date,
        end_date: date,
        type: vacType,
        half_day: halfDay,
        note: note || null,
      });
      setBusy(false);
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(`${vacType}${halfDay ? " (½)" : ""} im Kalender eingetragen`);
      setHours("");
      setAutoFilledHours("");
      setNote("");
      setDescription("");
      loadEntries();
      return;
    }

    // Normaler Arbeits-Eintrag
    // AWH – Abwesenheit: Stunden negativ speichern, damit sie automatisch
    // von allen Tages-/Wochen-/Monatssummen abgezogen werden.
    const signedHours = applyAwhSign(h, proj);

    // Lern-Funktion: neuen „Was gemacht"-Begriff in DB ergänzen, falls noch nicht vorhanden.
    const finalDescription = await ensureWorkDescription(description, descriptions);
    if (finalDescription && !descriptions.some((d) => d.label === finalDescription)) {
      // lokale Liste sofort ergänzen, damit Vorschläge sofort zur Verfügung stehen
      setDescriptions((prev) => [...prev, { id: `tmp-${Date.now()}`, label: finalDescription } as WorkDesc]);
      // im Hintergrund frisch laden
      supabase.from("work_descriptions").select("*").order("sort_order").then(({ data }) => {
        if (data) setDescriptions(data as WorkDesc[]);
      });
    }

    const result = await offlineInsert("time_entries", {
      employee_id: targetEmployeeId,
      date,
      project_id: projectId,
      activity_id: effectiveActivityId,
      description: finalDescription,
      hours: signedHours,
      note: note || null,
    });

    setBusy(false);

    if (result.queued) {
      const act = activities.find((a) => a.id === effectiveActivityId);
      if (proj && act) {
        const newPending: Entry = {
          id: result.data.id,
          date, hours: signedHours,
          description: finalDescription,
          note: note || null,
          projects: proj,
          activities: act,
        } as Entry;
        const next = [...pendingEntries, newPending];
        setPendingEntries(next);
        const pkey = pendingCacheKey();
        if (pkey) await cacheSet(pkey, next);
      }
      toast.success(`${Math.abs(signedHours)}h offline gespeichert – wird synchronisiert`);
    } else {
      toast.success(`${Math.abs(signedHours)}h erfasst`);
      loadEntries();
    }
    setHours("");
    setAutoFilledHours("");
    setNote("");
    setDescription("");
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: "Eintrag wirklich löschen?",
      description: "Dieser Zeit-Eintrag wird unwiderruflich entfernt.",
    });
    if (!ok) return;
    // Pending-Eintrag direkt aus State + Cache entfernen
    if (pendingEntries.some((e) => e.id === id)) {
      const next = pendingEntries.filter((e) => e.id !== id);
      setPendingEntries(next);
      const pkey = pendingCacheKey();
      if (pkey) await cacheSet(pkey, next);
      await offlineDelete("time_entries", id);
      toast.success("Offline-Eintrag verworfen");
      return;
    }
    // Wenn der zu löschende Eintrag ein Urlaubs-Projekt war, auch
    // den passenden vacation_entry an diesem Tag entfernen
    const entry = entries.find((e) => e.id === id);
    const vacType = entry ? getVacationType(entry.projects) : null;

    // Optimistisch: sofort aus Anzeige entfernen + Lösch-Marker persistieren
    setEntries((prev) => prev.filter((e) => e.id !== id));
    const dkey = deletedCacheKey();
    if (dkey) {
      const prev = (await cacheGet<string[]>(dkey)) ?? [];
      if (!prev.includes(id)) await cacheSet(dkey, [...prev, id]);
    }

    const r = await offlineDelete("time_entries", id);

    if (vacType && entry && navigator.onLine) {
      await supabase
        .from("vacation_entries")
        .delete()
        .eq("employee_id", targetEmployeeId)
        .eq("type", vacType)
        .eq("start_date", entry.date)
        .eq("end_date", entry.date);
    }

    if (r.queued) toast.success("Löschen offline vorgemerkt");
    else toast.success("Eintrag gelöscht");
    loadEntries();
  };

  const createProject = async () => {
    if (!newProj.projektnummer.trim()) return toast.error("Projektnummer fehlt");
    const { data, error } = await supabase
      .from("projects")
      .insert(newProj)
      .select()
      .single();
    if (error) return toast.error(error.message);
    toast.success("Projekt angelegt");
    await loadStatic();
    setProjectId((data as Project).id);
    setNewProj({ projektnummer: "", kunde: "", projektname: "" });
    setNewProjOpen(false);
  };

  const createActivity = async () => {
    if (!isAdmin) return toast.error("Nur Admins dürfen Tätigkeiten anlegen");
    const code = newAct.code.trim();
    const label = newAct.label.trim();
    if (!code || !label) return toast.error("Code und Bezeichnung sind Pflicht");
    const maxOrder = Math.max(0, ...activities.map((a: any) => a.sort_order ?? 0));
    const { data, error } = await supabase
      .from("activities")
      .insert({ code, label, sort_order: maxOrder + 1 })
      .select()
      .single();
    if (error) return toast.error(error.message);
    toast.success("Tätigkeit angelegt");
    await loadStatic();
    setActivityId((data as Activity).id);
    setNewAct({ code: "", label: "" });
    setNewActOpen(false);
  };

  // Auto-Tätigkeit bei Projekt-Auswahl setzen (Urlaub/Krank/Schule → AB)
  const handleProjectChange = (newProjectId: string) => {
    setProjectId(newProjectId);
    const proj = allProjects.find((p) => p.id === newProjectId) ?? projects.find((p) => p.id === newProjectId);
    if (!proj) return;
    const autoCode = getProjectAutoActivityCode(proj);
    if (autoCode) {
      const target = findAutoActivity(activities, autoCode);
      if (target) setActivityId(target.id);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Hallo {current?.name}!</h1>
          <p className="text-sm text-muted-foreground">
            {format(new Date(date), "EEEE, dd. MMMM yyyy", { locale: de })} ·{" "}
            <span className="font-semibold text-primary">{totalToday.toFixed(2)}h heute</span>
            {isOtherUser && targetEmployee && (
              <> · <span className="font-semibold">für {targetEmployee.name}</span></>
            )}
          </p>
        </div>
        <div className="flex w-full flex-col items-stretch gap-1 sm:w-auto">
          <Label className="flex items-center gap-1 text-xs text-muted-foreground">
            <Users className="h-3 w-3" /> Mitarbeiter
          </Label>
          <Select value={targetEmployeeId} onValueChange={setTargetEmployeeId}>
            <SelectTrigger className="h-11 w-full sm:w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              {activeEmployees.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name}{e.id === current?.id ? " (du)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {isOtherUser && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground">
          ⚠ Du bearbeitest gerade Einträge von <strong>{targetEmployee?.name}</strong>.
          Klick oben rechts auf deinen Namen, um zu deinen eigenen zurückzukehren.
        </div>
      )}

      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-5 w-5" /> Neuer Eintrag
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="date">Datum</Label>
              <Input
                id="date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-12 w-full"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="hours">Dauer (Stunden)</Label>
              <Input
                id="hours"
                type="text"
                inputMode="decimal"
                placeholder="z.B. 1.5 oder 0,75"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className="h-12 w-full text-lg"
              />
              {isAbsenceProject && (
                <p className="text-xs text-muted-foreground">
                  Automatisch befüllt mit dem Tagessoll ({dailyTarget.toFixed(2).replace(".", ",")} h).
                  {hours !== autoFilledHours && hours !== "" && (
                    <span className="ml-1 text-primary">Manuell überschrieben.</span>
                  )}
                </p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label>Projekt</Label>
                <Dialog
                  open={newProjOpen}
                  onOpenChange={(open) => {
                    setNewProjOpen(open);
                    if (open) {
                      // Beim Öffnen: nächste freie Nr. für aktuelles Jahr vorschlagen
                      setNewProj({
                        projektnummer: nextProjectNumber(allProjects),
                        kunde: "",
                        projektname: "",
                      });
                    }
                  }}
                >
                  <DialogTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="h-7 text-xs">
                      <Plus className="mr-1 h-3 w-3" /> Neu
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Neues Projekt</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3">
                      <div>
                        <Label>Projektnummer</Label>
                        <Input
                          value={newProj.projektnummer}
                          onChange={(e) => setNewProj({ ...newProj, projektnummer: e.target.value })}
                          placeholder="z.B. 26001"
                          className="font-mono"
                        />
                        <p className="mt-1 text-xs text-muted-foreground">
                          Vorschlag: nächste freie Nr. für {new Date().getFullYear()} — kann überschrieben werden.
                        </p>
                      </div>
                      <div>
                        <Label>Kunde</Label>
                        <Input
                          value={newProj.kunde}
                          onChange={(e) => setNewProj({ ...newProj, kunde: e.target.value })}
                        />
                      </div>
                      <div>
                        <Label>Projektname</Label>
                        <Input
                          value={newProj.projektname}
                          onChange={(e) => setNewProj({ ...newProj, projektname: e.target.value })}
                        />
                      </div>
                    </div>
                    <DialogFooter>
                      <Button onClick={createProject}>Anlegen</Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
              <ProjectPicker
                value={projectId}
                onChange={handleProjectChange}
                projects={projects}
                allProjects={allProjects}
                placeholder="Projekt suchen oder wählen…"
              />
              {selectedProject && (
                <div className="rounded-lg bg-secondary/60 px-3 py-2 text-sm">
                  <div className="font-semibold text-foreground">{selectedProject.kunde || "—"}</div>
                  <div className="text-muted-foreground">{selectedProject.projektname || "—"}</div>
                </div>
              )}
            </div>

            {isAbsenceProject ? (
              <div className="space-y-1.5">
                <Label>Tätigkeit</Label>
                <div className="flex h-12 items-center rounded-md border border-dashed border-border bg-muted/40 px-3 text-sm text-muted-foreground">
                  Nicht nötig bei {selectedProject?.projektnummer} – wird automatisch übernommen.
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>Tätigkeit</Label>
                  {isAdmin && (
                    <Dialog open={newActOpen} onOpenChange={setNewActOpen}>
                      <DialogTrigger asChild>
                        <Button type="button" variant="ghost" size="sm" className="h-7 text-xs">
                          <Plus className="mr-1 h-3 w-3" /> Neu
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Neue Tätigkeit</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-3">
                          <div>
                            <Label>Code (Kurzform)</Label>
                            <Input
                              value={newAct.code}
                              onChange={(e) => setNewAct({ ...newAct, code: e.target.value })}
                              placeholder="z.B. AB"
                              maxLength={8}
                            />
                          </div>
                          <div>
                            <Label>Bezeichnung (in Auswahlliste)</Label>
                            <Input
                              value={newAct.label}
                              onChange={(e) => setNewAct({ ...newAct, label: e.target.value })}
                              placeholder="z.B. AB - Abwesenheit"
                            />
                          </div>
                        </div>
                        <DialogFooter>
                          <Button onClick={createActivity}>Anlegen</Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  )}
                </div>
                <Select value={activityId} onValueChange={setActivityId}>
                  <SelectTrigger className="h-12">
                    <SelectValue placeholder="Tätigkeit…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {activities.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Was gemacht (optional)</Label>
              <WorkDescriptionCombobox
                value={description}
                onChange={setDescription}
                options={descriptions}
                className="h-12"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label>Holzliste (optional)</Label>
              <NoteBoard
                value={note}
                onChange={setNote}
                suggestions={descriptions.map((d) => ({ id: d.id, label: d.label }))}
                placeholder="Eigene Notiz tippen…"
              />
            </div>

            <div className="sm:col-span-2">
              <Button type="submit" disabled={busy} className="h-12 w-full bg-wood text-base font-semibold shadow-wood">
                {busy ? "Speichern…" : "Eintrag speichern"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5" /> Heute erfasst ({visibleEntries.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {visibleEntries.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              Noch keine Einträge für diesen Tag.
            </p>
          ) : (
            <ul className="w-full divide-y divide-border">
              {visibleEntries.map((e) => (
                <li key={e.id} className="flex w-full items-start gap-3 p-3 sm:p-4">
                  <div className={cn(
                    "flex h-12 w-16 shrink-0 flex-col items-center justify-center rounded-lg shadow-sm",
                    Number(e.hours) < 0
                      ? "bg-destructive text-destructive-foreground"
                      : "bg-wood text-primary-foreground",
                  )}>
                    {/* Anzeige immer positiv – AWH bleibt durch die rote Badge-Farbe als Abwesenheit erkennbar */}
                    <span className="text-base font-bold tabular-nums">{Math.abs(Number(e.hours)).toFixed(2).replace(".", ",")}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wide">Std</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-sm font-bold text-foreground">
                        {e.projects.projektnummer}
                      </span>
                      <span className="break-words text-sm font-semibold text-foreground">{e.projects.kunde}</span>
                    </div>
                    <div className="break-words text-sm font-semibold text-foreground">{e.projects.projektname}</div>
                    <div className="mt-0.5 break-words text-xs font-medium text-foreground/80">
                      {e.activities.label}
                      {e.description && ` · ${e.description}`}
                    </div>
                    {e.note && (
                      <div className="mt-1 break-words text-xs font-medium italic text-foreground/75">
                        „{noteToText(e.note)}"
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setEditEntry({
                        id: e.id,
                        date: e.date,
                        hours: Number(e.hours),
                        description: e.description,
                        note: e.note,
                        project_id: e.project_id ?? e.projects.id,
                        activity_id: e.activity_id ?? e.activities.id,
                      })}
                      aria-label="Bearbeiten"
                    >
                      <Pencil className="h-4 w-4 text-primary" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => remove(e.id)} aria-label="Löschen">
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </li>
              ))}

              {/* Pausen-Zeilen — nur an echten Arbeitstagen, gesetzlich vorgeschriebene Doku (ArbZG §16) */}
              {showBreaksToday && effectiveBreaks.map((b) => (
                <li key={`break-${b.setting.id}`} className="flex w-full items-start gap-3 p-3 sm:p-4">
                  <div className={cn(
                    "flex h-12 w-16 shrink-0 flex-col items-center justify-center rounded-lg",
                    b.skipped
                      ? "break-skipped-bg text-muted-foreground line-through"
                      : "break-bg break-text",
                  )}>
                    <Coffee className="h-4 w-4" />
                    <span className="mt-0.5 text-[10px] font-semibold">
                      {b.skipped ? "—" : `${b.durationMinutes}m`}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="break-words text-sm font-semibold text-foreground">
                        {b.setting.label}
                      </span>
                      {b.skipped ? (
                        <span className="text-xs italic text-muted-foreground">
                          übersprungen
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-muted-foreground">
                          {b.startTime}–{b.endTime}
                        </span>
                      )}
                      {b.override && !b.skipped && (
                        <span className="text-[10px] uppercase tracking-wide text-primary">
                          angepasst
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      Pause · zählt nicht zur Arbeitszeit
                    </div>
                    {b.note && (
                      <div className="mt-1 break-words text-xs italic text-muted-foreground">
                        „{b.note}"
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setEditBreak(b)}
                      aria-label="Pause anpassen"
                      disabled={!targetEmployeeId || !navigator.onLine}
                      title={!navigator.onLine ? "Offline nicht änderbar" : "Pause anpassen"}
                    >
                      <Pencil className="h-4 w-4 text-primary" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {showBreaksToday && effectiveBreaks.length > 0 && (
            <div className="border-t p-3 text-[11px] text-muted-foreground sm:p-4">
              Gesamtpause heute: <span className="font-mono font-semibold">{totalBreakMinutes(effectiveBreaks)} min</span>
              {" "}· Arbeitszeit (netto): <span className="font-mono font-semibold">{totalToday.toFixed(2)} h</span>
            </div>
          )}
        </CardContent>
      </Card>

      <EntryEditDialog
        open={!!editEntry}
        onOpenChange={(o) => { if (!o) setEditEntry(null); }}
        entry={editEntry}
        projects={projects}
        allProjects={allProjects}
        activities={activities}
        descriptions={descriptions}
        onSaved={loadEntries}
      />

      <BreakOverrideDialog
        open={!!editBreak}
        onOpenChange={(o) => { if (!o) setEditBreak(null); }}
        effective={editBreak}
        employeeId={targetEmployeeId}
        date={date}
        onSaved={loadBreaks}
      />
    </div>
  );
}
