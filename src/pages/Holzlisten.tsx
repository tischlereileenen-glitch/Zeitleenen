import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import ProjectPicker from "@/components/ProjectPicker";
import { parseNote, posLabel, serializeNote, STAGE_KEYS, STAGE_LABEL, STAGE_TITLE, type MaterialRow, type StageKey } from "@/lib/noteFormat";
import { cleanMaterialUnitValue, DEFAULT_MATERIAL_UNITS, loadMaterialUnits, materialUnitOptionText, materialUnitTitle, type MaterialUnit } from "@/lib/materialUnits";
import { offlineInsert, offlineUpdate } from "@/lib/offlineMutate";
import { cn } from "@/lib/utils";
import { Loader2, ListChecks, Pencil, StickyNote, Printer, Hammer, Plus, Check, X, Trash2 } from "lucide-react";
import HolzlisteDialog, { type HolzlisteEntry } from "@/components/HolzlisteDialog";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmProvider";

type EntryRow = {
  id: string;
  date: string;
  hours: number;
  note: string | null;
  description: string | null;
  employee_id: string;
  activity_id: string;
  project_id: string;
};

type Activity = { id: string; code: string; label: string };
type RowRef = { entryId: string; rowIndex: number; pos: number; subPos: number };
type SaveEditResult = { entries: EntryRow[]; pos: number; subPos: number };
type ProjectLite = {
  id: string; projektnummer: string; kunde: string; projektname: string; archived?: boolean;
};

/**
 * Rechnet eine Maßangabe + 8 (Zuschnittzugabe).
 * Akzeptiert "1200", "1200,5", "1.200,5". Gibt formatierten String zurück
 * (Komma als Dezimaltrenner) oder null, wenn keine Zahl erkennbar.
 */
function addEight(value: string): string | null {
  const cleaned = value.trim().replace(/\./g, "").replace(",", ".");
  const n = parseFloat(cleaned);
  if (!Number.isFinite(n)) return null;
  const r = n + 8;
  // Ganzzahlig ohne Nachkommastellen anzeigen, sonst Komma
  return Number.isInteger(r) ? String(r) : String(r).replace(".", ",");
}

export default function Holzlisten() {
  const { employees, current } = useAuth();
  const [allProjects, setAllProjects] = useState<ProjectLite[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [projectId, setProjectId] = useState<string>("");
  const [entries, setEntries] = useState<EntryRow[]>([]);
  /** IDs aller Projekte, zu denen mind. eine Notiz/Holzliste existiert */
  const [projectsWithNotes, setProjectsWithNotes] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [bigMode, setBigMode] = useState(true);
  const [filterText, setFilterText] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editEntry, setEditEntry] = useState<HolzlisteEntry | null>(null);
  /** Welche zusammengeführten Positionen werden gerade aktualisiert */
  const [pendingDone, setPendingDone] = useState<Set<string>>(new Set());
  /** Lokale Häkchen-Auswahl pro Position (vorläufig, Funktion folgt) */
  const [checkedRows, setCheckedRows] = useState<Set<string>>(new Set());
  const [units, setUnits] = useState<MaterialUnit[]>(DEFAULT_MATERIAL_UNITS);
  /** Inline-Bearbeiten: welche merged-Zeile (key) wird gerade editiert */
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    pos: string;
    subPos: string;
    teil: string;
    stueck: string;
    einheit: string;
    laenge: string;
    breite: string;
    dicke: string;
    bemerkung: string;
    zCheck: boolean;
  } | null>(null);
  const confirm = useConfirm();

  // Projekt- und Aktivitätenstamm laden
  const reloadProjects = useCallback(async () => {
    const [p, a] = await Promise.all([
      supabase.from("projects").select("id,projektnummer,kunde,projektname,archived").order("projektnummer", { ascending: false }),
      supabase.from("activities").select("id,code,label").order("sort_order"),
    ]);
    setAllProjects((p.data ?? []) as ProjectLite[]);
    setActivities((a.data ?? []) as Activity[]);
  }, []);

  // Welche Projekte haben eine echte (strukturierte) Holzliste mit mind. 1 Position?
  const reloadProjectsWithNotes = useCallback(async () => {
    const { data } = await supabase
      .from("time_entries")
      .select("project_id,note")
      .not("note", "is", null);
    const ids = new Set<string>();
    for (const r of (data ?? []) as { project_id: string; note: string | null }[]) {
      const p = parseNote(r.note);
      if (p.structured && p.rows.length > 0) ids.add(r.project_id);
    }
    setProjectsWithNotes(ids);
  }, []);

  useEffect(() => {
    reloadProjects();
    reloadProjectsWithNotes();
  }, [reloadProjects, reloadProjectsWithNotes]);

  useEffect(() => {
    let active = true;
    const refreshUnits = () => {
      loadMaterialUnits().then((loaded) => {
        if (active) setUnits(loaded);
      });
    };
    refreshUnits();
    window.addEventListener("material-units-changed", refreshUnits);
    return () => {
      active = false;
      window.removeEventListener("material-units-changed", refreshUnits);
    };
  }, []);

  const reloadEntries = useCallback(async () => {
    if (!projectId) { setEntries([]); return; }
    setLoading(true);
    const { data } = await supabase
      .from("time_entries")
      .select("id,date,hours,note,description,employee_id,activity_id,project_id")
      .eq("project_id", projectId)
      .order("date", { ascending: false });
    setEntries((data ?? []) as EntryRow[]);
    setLoading(false);
  }, [projectId]);

  useEffect(() => { reloadEntries(); }, [reloadEntries]);

  const project = useMemo(
    () => allProjects.find((p) => p.id === projectId) ?? null,
    [allProjects, projectId],
  );

  const empById = useMemo(() => {
    const m = new Map<string, { name: string; color: string }>();
    for (const e of employees) m.set(e.id, { name: e.name, color: e.color });
    return m;
  }, [employees]);

  // Nur Projekte, die auch eine Holzliste/Notiz haben — und für die Auswahl nicht archiviert
  const projectsForPicker = useMemo(
    () => allProjects.filter((p) => !p.archived && projectsWithNotes.has(p.id)),
    [allProjects, projectsWithNotes],
  );
  const allProjectsForPicker = useMemo(
    () => allProjects.filter((p) => projectsWithNotes.has(p.id) || p.id === projectId),
    [allProjects, projectsWithNotes, projectId],
  );

  // Aktive (nicht archivierte) Projekte – für den Anlege-Dialog
  const activeProjects = useMemo(
    () => allProjects.filter((p) => !p.archived),
    [allProjects],
  );

  // Nur Einträge mit echter strukturierter Holzliste (mind. 1 Position)
  const withNotes = useMemo(
    () => entries.filter((e) => {
      const p = parseNote(e.note);
      return p.structured && p.rows.length > 0;
    }),
    [entries],
  );

  // Zusammengeführte Holzliste – nur für das aktuelle Projekt
  const merged = useMemo(() => {
    type Merged = {
      key: string;
      pos: number;
      subPos: number;
      teil: string;
      laenge: string;
      breite: string;
      dicke: string;
      zLaenge: string;
      zBreite: string;
      stueckSum: number;
      stueckTexts: string[];
      einheit: string;
      bemerkungen: string[];
      sources: { name: string; date: string }[];
      /** entry-id + Identifier der Quell-Zeile innerhalb dieses Eintrags */
      sourceRefs: RowRef[];
      /** Pro Stage: true wenn ALLE Quell-Zeilen in diesem Stage erledigt sind */
      stages: Record<StageKey, boolean>;
      /** Komplett erledigt = alle 4 Stages erledigt */
      complete: boolean;
      totalCount: number;
    };
    const map = new Map<string, Merged>();
    const norm = (s: string) => s.trim().toLowerCase();
    const extras: { name: string; date: string; text: string }[] = [];

    for (const e of withNotes) {
      const parsed = parseNote(e.note);
      const emp = empById.get(e.employee_id);
      const dateFmt = new Date(e.date).toLocaleDateString("de-DE", {
        day: "2-digit", month: "2-digit", year: "2-digit",
      });
      const src = { name: emp?.name ?? "—", date: dateFmt };
      parsed.rows.forEach((r, rowIndex) => {
        const sub = r.subPos ?? 0;
        const unit = cleanMaterialUnitValue(r.einheit, units);
        const key = [
          String(r.pos).padStart(4, "0"),
          String(sub).padStart(3, "0"),
          norm(r.teil), norm(r.laenge), norm(r.breite), norm(r.dicke),
          norm(unit),
        ].join("|");
        let m = map.get(key);
        if (!m) {
          m = {
            key, pos: r.pos, subPos: sub,
            teil: r.teil || "—", laenge: r.laenge, breite: r.breite, dicke: r.dicke,
            zLaenge: r.zLaenge ?? "", zBreite: r.zBreite ?? "",
            stueckSum: 0, stueckTexts: [], einheit: unit,
            bemerkungen: [], sources: [], sourceRefs: [],
            stages: { cut: true, edge: true, cnc: true, assembly: true },
            complete: true, totalCount: 0,
          };
          map.set(key, m);
        }
        // Z-Maße aus späteren Quellzeilen übernehmen, falls noch leer
        if (!m.zLaenge && r.zLaenge) m.zLaenge = r.zLaenge;
        if (!m.zBreite && r.zBreite) m.zBreite = r.zBreite;
        const stk = parseFloat((r.stueck || "").replace(",", "."));
        if (Number.isFinite(stk)) m.stueckSum += stk;
        else if (r.stueck.trim()) m.stueckTexts.push(r.stueck.trim());
        if (r.bemerkung.trim()) m.bemerkungen.push(r.bemerkung.trim());
        m.sources.push(src);
        m.sourceRefs.push({ entryId: e.id, rowIndex, pos: r.pos, subPos: sub });
        m.totalCount++;
        for (const sk of STAGE_KEYS) {
          if (!r[sk]) m.stages[sk] = false;
        }
        if (!STAGE_KEYS.every((sk) => r[sk])) m.complete = false;
      });
      if (parsed.extra.trim()) extras.push({ ...src, text: parsed.extra.trim() });
    }
    const rows = Array.from(map.values()).sort(
      (a, b) =>
        a.pos - b.pos ||
        a.subPos - b.subPos ||
        a.teil.localeCompare(b.teil, "de") ||
        a.laenge.localeCompare(b.laenge),
    );
    return { rows, extras };
  }, [withNotes, empById]);

  const filteredRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return merged.rows;
    return merged.rows.filter((r) =>
      r.teil.toLowerCase().includes(q) ||
      r.laenge.toLowerCase().includes(q) ||
      r.breite.toLowerCase().includes(q) ||
      r.dicke.toLowerCase().includes(q) ||
      r.bemerkungen.some((b) => b.toLowerCase().includes(q)),
    );
  }, [merged.rows, filterText]);

  // Setzt das Stage-Flag für alle Quell-Zeilen einer zusammengeführten Position.
  const toggleStage = useCallback(async (
    mergedKey: string,
    stage: StageKey,
    refs: RowRef[],
    nextValue: boolean,
  ) => {
    const pendKey = `${mergedKey}::${stage}`;
    setPendingDone((s) => new Set(s).add(pendKey));
    const byEntry = new Map<string, RowRef[]>();
    for (const r of refs) {
      if (!byEntry.has(r.entryId)) byEntry.set(r.entryId, []);
      byEntry.get(r.entryId)!.push(r);
    }
    try {
      await Promise.all(
        Array.from(byEntry.entries()).map(async ([entryId, targets]) => {
          const entry = entries.find((e) => e.id === entryId);
          if (!entry) return;
          const parsed = parseNote(entry.note);
          if (!parsed.structured) return;
          const newRows: MaterialRow[] = parsed.rows.map((r, rowIndex) => {
            const hit = targets.some((t) => t.rowIndex === rowIndex);
            return hit ? { ...r, [stage]: nextValue } : r;
          });
          const newNote = serializeNote({ rows: newRows, extra: parsed.extra });
          await offlineUpdate("time_entries", entryId, { note: newNote });
        }),
      );
      setEntries((prev) =>
        prev.map((e) => {
          const targets = byEntry.get(e.id);
          if (!targets) return e;
          const parsed = parseNote(e.note);
          if (!parsed.structured) return e;
          const newRows: MaterialRow[] = parsed.rows.map((r, rowIndex) => {
            const hit = targets.some((t) => t.rowIndex === rowIndex);
            return hit ? { ...r, [stage]: nextValue } : r;
          });
          return { ...e, note: serializeNote({ rows: newRows, extra: parsed.extra }) };
        }),
      );
    } finally {
      setPendingDone((s) => {
        const n = new Set(s);
        n.delete(pendKey);
        return n;
      });
    }
  }, [entries]);

  const updateUnit = useCallback(async (
    mergedKey: string,
    refs: RowRef[],
    nextUnit: string,
  ) => {
    const pendKey = `${mergedKey}::unit`;
    setPendingDone((s) => new Set(s).add(pendKey));
    const byEntry = new Map<string, RowRef[]>();
    for (const r of refs) {
      if (!byEntry.has(r.entryId)) byEntry.set(r.entryId, []);
      byEntry.get(r.entryId)!.push(r);
    }
    try {
      await Promise.all(
        Array.from(byEntry.entries()).map(async ([entryId, targets]) => {
          const entry = entries.find((e) => e.id === entryId);
          if (!entry) return;
          const parsed = parseNote(entry.note);
          if (!parsed.structured) return;
          const newRows: MaterialRow[] = parsed.rows.map((r, rowIndex) => {
            const hit = targets.some((t) => t.rowIndex === rowIndex);
            return hit ? { ...r, einheit: nextUnit } : r;
          });
          const newNote = serializeNote({ rows: newRows, extra: parsed.extra });
          await offlineUpdate("time_entries", entryId, { note: newNote });
        }),
      );
      setEntries((prev) =>
        prev.map((e) => {
          const targets = byEntry.get(e.id);
          if (!targets) return e;
          const parsed = parseNote(e.note);
          if (!parsed.structured) return e;
          const newRows: MaterialRow[] = parsed.rows.map((r, rowIndex) => {
            const hit = targets.some((t) => t.rowIndex === rowIndex);
            return hit ? { ...r, einheit: nextUnit } : r;
          });
          return { ...e, note: serializeNote({ rows: newRows, extra: parsed.extra }) };
        }),
      );
    } finally {
      setPendingDone((s) => {
        const n = new Set(s);
        n.delete(pendKey);
        return n;
      });
    }
  }, [entries]);

  /**
   * Inline-Bearbeitung: Bezeichnung / Menge / Maße / Bemerkung einer
   * zusammengeführten Position aktualisieren. Da die Position aus mehreren
   * Quell-Zeilen (verteilt über mehrere Einträge) bestehen kann, konsolidieren
   * wir die Bearbeitung auf den ÄLTESTEN Quell-Eintrag: dort wird die
   * Position mit den neuen Werten überschrieben (oder neu angelegt), in allen
   * anderen Quell-Einträgen wird die entsprechende Zeile entfernt. So bleibt
   * die zusammengeführte Ansicht eindeutig.
   */
  const updateMergedRow = useCallback(async (
    refs: RowRef[],
    next: {
      pos?: number; subPos?: number;
      teil: string; stueck: string; einheit: string;
      laenge: string; breite: string; dicke: string; bemerkung: string;
      zCheck?: boolean;
    },
  ) => {
    if (refs.length === 0) return;
    const refEntries = refs
      .map((r) => entries.find((e) => e.id === r.entryId))
      .filter((e): e is EntryRow => !!e);
    if (refEntries.length === 0) return;
    const master = [...refEntries].sort((a, b) => a.date.localeCompare(b.date))[0];
    const masterRefs = refs.filter((r) => r.entryId === master.id);
    const otherRefs = refs.filter((r) => r.entryId !== master.id);

    const masterParsed = parseNote(master.note);
    let written = false;
    const newMasterRows: MaterialRow[] = [];
    masterParsed.rows.forEach((r, rowIndex) => {
      const isHit = masterRefs.some((m) => m.rowIndex === rowIndex);
      if (!isHit) {
        newMasterRows.push(r);
        return;
      }
      if (!written) {
        newMasterRows.push({
          ...r,
          pos: next.pos ?? r.pos,
          subPos: next.subPos ?? r.subPos,
          teil: next.teil,
          stueck: next.stueck,
          einheit: next.einheit,
          laenge: next.laenge,
          breite: next.breite,
          dicke: next.dicke,
          bemerkung: next.bemerkung,
          zCheck: next.zCheck ?? r.zCheck,
        });
        written = true;
      }
    });
    if (!written) {
      const refRow = refs[0];
      newMasterRows.push({
        pos: next.pos ?? refRow.pos,
        subPos: next.subPos ?? refRow.subPos,
        teil: next.teil,
        stueck: next.stueck,
        einheit: next.einheit,
        laenge: next.laenge,
        breite: next.breite,
        dicke: next.dicke,
        bemerkung: next.bemerkung,
        zCheck: next.zCheck,
      });
    }
    const newMasterNote = serializeNote({ rows: newMasterRows, extra: masterParsed.extra });

    const otherByEntry = new Map<string, RowRef[]>();
    for (const r of otherRefs) {
      if (!otherByEntry.has(r.entryId)) otherByEntry.set(r.entryId, []);
      otherByEntry.get(r.entryId)!.push(r);
    }
    const otherUpdates: { entryId: string; note: string | null }[] = [];
    for (const [entryId, targets] of otherByEntry.entries()) {
      const e = entries.find((x) => x.id === entryId);
      if (!e) continue;
      const parsed = parseNote(e.note);
      const filtered = parsed.rows.filter((_, rowIndex) => !targets.some((t) => t.rowIndex === rowIndex));
      otherUpdates.push({
        entryId,
        note: serializeNote({ rows: filtered, extra: parsed.extra }),
      });
    }

    try {
      await Promise.all([
        offlineUpdate("time_entries", master.id, { note: newMasterNote }),
        ...otherUpdates.map((u) => offlineUpdate("time_entries", u.entryId, { note: u.note })),
      ]);
      const nextEntries = entries.map((e) => {
        if (e.id === master.id) return { ...e, note: newMasterNote };
        const upd = otherUpdates.find((u) => u.entryId === e.id);
        if (upd) return { ...e, note: upd.note };
        return e;
      });
      setEntries(nextEntries);
      toast.success("Position aktualisiert");
      return nextEntries;
    } catch (err: any) {
      toast.error("Fehler: " + (err?.message ?? "unbekannt"));
      return null;
    }
  }, [entries]);
  const deleteMergedRow = useCallback(async (
    refs: RowRef[],
  ) => {
    if (refs.length === 0) return;
    const ok = await confirm({
      title: "Position löschen?",
      description: "Die Position wird aus der Holzliste entfernt.",
    });
    if (!ok) return;
    const byEntry = new Map<string, RowRef[]>();
    for (const r of refs) {
      if (!byEntry.has(r.entryId)) byEntry.set(r.entryId, []);
      byEntry.get(r.entryId)!.push(r);
    }
    const updates: { entryId: string; note: string | null }[] = [];
    for (const [entryId, targets] of byEntry.entries()) {
      const e = entries.find((x) => x.id === entryId);
      if (!e) continue;
      const parsed = parseNote(e.note);
      const filtered = parsed.rows.filter((_, rowIndex) => !targets.some((t) => t.rowIndex === rowIndex));
      updates.push({
        entryId,
        note: serializeNote({ rows: filtered, extra: parsed.extra }),
      });
    }
    try {
      await Promise.all(
        updates.map((u) => offlineUpdate("time_entries", u.entryId, { note: u.note })),
      );
      setEntries((prev) =>
        prev.map((e) => {
          const upd = updates.find((u) => u.entryId === e.id);
          return upd ? { ...e, note: upd.note } : e;
        }),
      );
      toast.success("Position gelöscht");
    } catch (err: any) {
      toast.error("Fehler: " + (err?.message ?? "unbekannt"));
    }
  }, [entries, confirm]);

  const startEditRow = (r: {
    key: string; pos: number; subPos: number; teil: string; stueckSum: number; stueckTexts: string[];
    laenge: string; breite: string; dicke: string; einheit: string; bemerkungen: string[];
  }) => {
    setEditKey(r.key);
    const stueck = r.stueckSum > 0
      ? String(r.stueckSum).replace(".", ",")
      : (r.stueckTexts[0] ?? "");
    setEditDraft({
      pos: String(r.pos),
      subPos: r.subPos > 0 ? String(r.subPos) : "",
      teil: r.teil === "—" ? "" : r.teil,
      stueck,
      einheit: cleanMaterialUnitValue(r.einheit, units),
      laenge: r.laenge,
      breite: r.breite,
      dicke: r.dicke,
      bemerkung: Array.from(new Set(r.bemerkungen)).join(" · "),
      zCheck: checkedRows.has(r.key),
    });
  };

  const cancelEditRow = () => {
    setEditKey(null);
    setEditDraft(null);
  };

  /**
   * Speichert den aktuellen Edit-Draft für die übergebene merged-Zeile.
   * Liefert true zurück bei Erfolg, false wenn Validierung fehlschlägt.
   * Wird von Häkchen-Button und Enter-Tastendruck genutzt.
   */
  const saveEditRow = async (
    refs: RowRef[],
    fallbackTeil: string,
    rowKey: string,
  ): Promise<SaveEditResult | null> => {
    if (!editDraft) return null;
    const posNum = parseInt(editDraft.pos, 10);
    const subNum = editDraft.subPos.trim() ? parseInt(editDraft.subPos, 10) : 0;
    const cleanSubNum = Number.isFinite(subNum) && subNum > 0 ? subNum : 0;
    if (!Number.isFinite(posNum) || posNum < 1) {
      toast.error("Position muss eine Zahl ≥ 1 sein");
      return null;
    }
    const nextEntries = await updateMergedRow(refs, {
      pos: posNum,
      subPos: cleanSubNum,
      teil: editDraft.teil.trim() || fallbackTeil,
      stueck: editDraft.stueck.trim(),
      einheit: cleanMaterialUnitValue(editDraft.einheit, units),
      laenge: editDraft.laenge.trim(),
      breite: editDraft.breite.trim(),
      dicke: editDraft.dicke.trim(),
      bemerkung: editDraft.bemerkung.trim(),
      zCheck: editDraft.zCheck,
    });
    if (!nextEntries) return null;
    setCheckedRows((prev) => {
      const next = new Set(prev);
      if (editDraft.zCheck) next.add(rowKey);
      else next.delete(rowKey);
      return next;
    });
    cancelEditRow();
    return { entries: nextEntries, pos: posNum, subPos: cleanSubNum };
  };

  /**
   * Fügt eine leere neue Position direkt zur Holzliste hinzu und öffnet sie
   * sofort im Inline-Edit-Modus. Wenn schon Quell-Einträge existieren, wird
   * sie an den NEUESTEN angehängt; sonst wird ein neuer time_entries-Eintrag
   * mit hours=0 angelegt.
   */
  const addEmptyRow = useCallback(async (
    baseEntries = entries,
    after?: { pos: number; subPos: number },
  ) => {
    if (!projectId) return;
    // Holz-Tätigkeit ermitteln (Code/Label enthält "holz", sonst erste)
    const holzActivity = activities.find(
      (a) => /^h(olz)?l?$|holz/i.test(a.code) || /holz/i.test(a.label),
    ) ?? activities[0];
    if (!holzActivity) {
      toast.error("Keine Tätigkeit verfügbar – bitte Stammdaten anlegen");
      return;
    }

    const baseWithNotes = baseEntries.filter((e) => {
      const p = parseNote(e.note);
      return p.structured && p.rows.length > 0;
    });

    const allRows = baseWithNotes.flatMap((entry) => parseNote(entry.note).rows);
    let nextPos = 1;
    let nextSubPos = 0;
    if (after?.subPos && after.subPos > 0) {
      nextPos = after.pos;
      const usedSubs = allRows
        .filter((row) => row.pos === after.pos)
        .map((row) => row.subPos ?? 0);
      nextSubPos = Math.max(0, ...usedSubs) + 1;
    } else {
      const usedPos = new Set<number>();
      for (const row of allRows) usedPos.add(row.pos);
      while (usedPos.has(nextPos)) nextPos++;
    }

    const unit = DEFAULT_MATERIAL_UNITS[0]?.value ?? "Stk";
    const newRow: MaterialRow = {
      pos: nextPos,
      subPos: nextSubPos,
      teil: "",
      stueck: "",
      einheit: unit,
      laenge: "",
      breite: "",
      dicke: "",
      bemerkung: "",
    };

    try {
      // Ziel-Eintrag: neuester vorhandener mit strukturierter Holzliste, sonst neuer
      const targets = [...baseWithNotes].sort((a, b) => b.date.localeCompare(a.date));
      const target = targets[0];
      if (target) {
        const parsed = parseNote(target.note);
        const newRows = [...parsed.rows, newRow];
        const newNote = serializeNote({ rows: newRows, extra: parsed.extra });
        await offlineUpdate("time_entries", target.id, { note: newNote });
        setEntries((prev) =>
          prev.map((e) => (e.id === target.id ? { ...e, note: newNote } : e)),
        );
      } else {
        // Erste Holzliste für dieses Projekt
        if (!current?.id) {
          toast.error("Nicht angemeldet");
          return;
        }
        const newNote = serializeNote({ rows: [newRow], extra: "" });
        await offlineInsert("time_entries", {
          project_id: projectId,
          employee_id: current.id,
          activity_id: holzActivity.id,
          date: new Date().toISOString().slice(0, 10),
          hours: 0,
          note: newNote,
          description: null,
        });
        await reloadEntries();
        await reloadProjectsWithNotes();
      }
      // Direkt im Edit-Modus öffnen — Key analog zur merged-Logik.
      const norm = (s: string) => s.trim().toLowerCase();
      const key = [
        String(nextPos).padStart(4, "0"),
        String(nextSubPos).padStart(3, "0"),
        norm(""), norm(""), norm(""), norm(""), norm(unit),
      ].join("|");
      setEditKey(key);
      setEditDraft({
        pos: String(nextPos), subPos: nextSubPos > 0 ? String(nextSubPos) : "",
        teil: "", stueck: "", einheit: unit,
        laenge: "", breite: "", dicke: "", bemerkung: "",
        zCheck: false,
      });
      toast.success(`Position ${nextSubPos > 0 ? `${nextPos}.${nextSubPos}` : nextPos} hinzugefügt`);
    } catch (err: any) {
      toast.error("Fehler: " + (err?.message ?? "unbekannt"));
    }
  }, [entries, projectId, activities, current?.id, reloadEntries, reloadProjectsWithNotes]);

  const openNew = () => {
    setEditEntry(null);
    setDialogOpen(true);
  };

  const handleSaved = async () => {
    setEditEntry(null);
    await Promise.all([reloadEntries(), reloadProjectsWithNotes()]);
  };

  // Spalten: Pos | UPos | Bezeichnung | Menge | Einh | L | B | D | ☑ | Z-L | Z-B | ZS | KA | CNC | ZB | Aktionen
  // Responsive: auf Mobile schmal & Bezeichnung flexibel; ab lg großzügiger.
  // Letzte Spalte ist breit genug für bis zu 3 Icons (Speichern / Speichern+Neu / Abbrechen).
  const colsClass =
    "grid-cols-[20px_20px_minmax(0,1.4fr)_28px_36px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_22px_minmax(0,1fr)_minmax(0,1fr)_22px_22px_22px_22px_72px] " +
    "lg:grid-cols-[22px_22px_minmax(0,1.6fr)_32px_38px_1fr_1fr_1fr_24px_1fr_1fr_24px_24px_24px_24px_84px]";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-base font-bold sm:text-2xl tracking-tight text-foreground">
          <Hammer className="h-6 w-6 text-primary" /> Holzlisten · Werkstatt
        </h1>
        <div className="flex items-center gap-2">
          <Label htmlFor="big-mode" className="text-sm">Groß lesbar</Label>
          <Switch id="big-mode" checked={bigMode} onCheckedChange={setBigMode} />
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            disabled={!project || merged.rows.length === 0}
          >
            <Printer className="mr-1 h-4 w-4" /> Drucken
          </Button>
          <Button size="sm" onClick={openNew} className="bg-wood">
            <Plus className="mr-1 h-4 w-4" /> Neue Holzliste
          </Button>
        </div>
      </div>

      <Card className="shadow-soft">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Projekt wählen</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <ProjectPicker
            value={projectId}
            onChange={setProjectId}
            projects={projectsForPicker}
            allProjects={allProjectsForPicker}
            placeholder={
              projectsForPicker.length === 0
                ? 'Noch keine Holzlisten vorhanden – „Neue Holzliste" anlegen'
                : "Projekt mit Holzliste suchen…"
            }
            triggerClassName="h-12 text-base"
          />
          {project && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded bg-primary/10 px-2 py-1 font-mono font-bold text-primary bg-yellow-700">
                {project.projektnummer}
              </span>
              <span className="font-medium">{project.kunde || "—"}</span>
              {project.projektname && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span>{project.projektname}</span>
                </>
              )}
              {project.archived && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                  archiviert
                </span>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            In der Auswahl erscheinen nur Projekte, zu denen bereits mindestens eine Holzliste vorhanden ist
            ({projectsForPicker.length} Projekt{projectsForPicker.length !== 1 ? "e" : ""}).
          </p>
        </CardContent>
      </Card>

      {projectId && (
        <Card className="shadow-soft print:shadow-none print:border-0">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">
                Gesamt-Holzliste{" "}
                <span className="text-muted-foreground">
                  ({merged.rows.length} Position{merged.rows.length !== 1 ? "en" : ""})
                </span>
              </CardTitle>
              {merged.rows.length > 0 && (
                <Input
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter (Bezeichnung, Maß, Bemerkung)…"
                  className="h-9 w-full max-w-xs print:hidden"
                />
              )}
            </div>
            {withNotes.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 print:hidden">
                {/* Legende der 4 Bearbeitungs-Stages */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-semibold uppercase tracking-wide">Kürzel:</span>
                  {STAGE_KEYS.map((sk) => (
                    <span key={sk} className="inline-flex items-center gap-1">
                      <span className="rounded px-1.5 py-0.5 font-bold bg-yellow-700 text-white">
                        {STAGE_LABEL[sk]}
                      </span>
                      <span>= {STAGE_TITLE[sk]}</span>
                    </span>
                  ))}
                </div>
                <span className="hidden text-xs italic text-muted-foreground sm:inline">
                  Tipp: Stift-Symbol zum Bearbeiten
                </span>
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" /> Lade Daten…
              </div>
            ) : merged.rows.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
                <StickyNote className="mx-auto mb-2 h-8 w-8 opacity-50" />
                <p className="mb-3">Keine Holzlisten/Notizen für dieses Projekt vorhanden.</p>
                <Button size="sm" onClick={() => addEmptyRow()} className="bg-wood">
                  <Plus className="mr-1 h-4 w-4" /> Erste Position anlegen
                </Button>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-md border border-primary/30 bg-card">
                  <div className="w-full lg:min-w-[1100px]">
                  <div
                    className={cn(
                      "holzlisten-table-header grid h-12 items-center gap-1 rounded-t-md px-2 sm:gap-2 sm:px-3",
                      bigMode ? "text-sm lg:text-base" : "text-[11px] sm:text-xs lg:text-sm",
                      colsClass,
                    )}
                  >
                    <div className="text-center">Pos</div>
                    <div className="text-center">UP</div>
                    <div className="text-center">Bez.</div>
                    <div className="text-center">Me.</div>
                    <div className="text-center">Einh.</div>
                    <div className="text-center">Länge</div>
                    <div className="text-center">Breite</div>
                    <div className="text-center">Dicke</div>
                    <div aria-hidden="true" />
                    <div className="text-center" title="Zuschnitt-Länge">
                      Z-<wbr />Länge
                    </div>
                    <div className="text-center" title="Zuschnitt-Breite">
                      Z-<wbr />Breite
                    </div>
                    {STAGE_KEYS.map((sk) => (
                      <div key={sk} className="text-center" title={STAGE_TITLE[sk]}>
                        {STAGE_LABEL[sk]}
                      </div>
                    ))}
                    <div className="text-center print:hidden" title="Bearbeiten/Löschen" />
                  </div>
                  {filteredRows.map((r, idx) => {
                    const showPos = idx === 0 || filteredRows[idx - 1].pos !== r.pos;
                    const stkText = r.stueckSum > 0
                      ? String(r.stueckSum).replace(".", ",")
                      : (r.stueckTexts[0] ?? "–");
                    const stkExtra = r.stueckSum > 0 && r.stueckTexts.length > 0
                      ? ` (+${r.stueckTexts.join(", ")})`
                      : "";
                    const isPending = (sk: StageKey) => pendingDone.has(`${r.key}::${sk}`);
                    const isEditing = editKey === r.key && editDraft !== null;

                    return (
                      <div
                        key={r.key}
                        className={cn(
                          "border-b border-primary/10 last:border-b-0 transition-colors",
                          r.complete && !isEditing && "bg-primary/5",
                          isEditing && "bg-accent/50 ring-1 ring-primary/40",
                        )}
                      >
                        <div
                          className={cn(
                            "grid items-center gap-1 sm:gap-2 px-2 sm:px-3 py-2 bg-white",
                            bigMode ? "text-sm sm:text-base lg:text-lg" : "text-xs sm:text-sm",
                            showPos && idx > 0 && "border-t border-primary/20",
                            colsClass,
                          )}
                        >
                          {isEditing ? (
                            <Input
                              value={editDraft!.pos}
                              onChange={(e) => setEditDraft({ ...editDraft!, pos: e.target.value.replace(/[^\d]/g, "") })}
                              inputMode="numeric"
                              className="h-9 px-1 text-center text-sm font-bold"
                              aria-label="Position"
                              title="Hauptposition (z.B. 1, 2, 3)"
                            />
                          ) : (
                            <div className="text-center font-bold text-primary tabular-nums">
                              {showPos ? r.pos : ""}
                            </div>
                          )}
                          {isEditing ? (
                            <Input
                              value={editDraft!.subPos}
                              onChange={(e) => setEditDraft({ ...editDraft!, subPos: e.target.value.replace(/[^\d]/g, "") })}
                              inputMode="numeric"
                              placeholder="—"
                              className="h-9 px-1 text-center text-sm"
                              aria-label="Unterposition"
                              title="Unterposition (z.B. 1 → wird zu 1.1). Leer lassen für keine."
                            />
                          ) : (
                            <div className="text-center font-semibold text-primary/80 tabular-nums">
                              {r.subPos > 0 ? `.${r.subPos}` : (showPos ? "" : "")}
                            </div>
                          )}

                          {/* Bezeichnung */}
                          {isEditing ? (
                            <Input
                              value={editDraft!.teil}
                              onChange={(e) => setEditDraft({ ...editDraft!, teil: e.target.value })}
                              className="h-9 px-2 text-sm"
                              autoFocus
                            />
                          ) : (
                            <div
                              className={cn(
                                "font-semibold break-words leading-snug",
                                r.complete && "text-muted-foreground line-through",
                              )}
                              title={r.teil}
                            >
                              {r.teil}
                            </div>
                          )}

                          {/* Menge */}
                          {isEditing ? (
                            <Input
                              value={editDraft!.stueck}
                              onChange={(e) => setEditDraft({ ...editDraft!, stueck: e.target.value })}
                              inputMode="decimal"
                              className="h-9 px-1 text-center text-sm"
                            />
                          ) : (
                            <div className={cn(
                              "text-center font-bold",
                              r.complete && "text-muted-foreground line-through",
                            )}>
                              {stkText}
                              {stkExtra && (
                                <span className="ml-1 text-xs font-normal text-muted-foreground">
                                  {stkExtra}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Einheit – im Edit-Modus an editDraft gebunden */}
                          <select
                            value={isEditing ? editDraft!.einheit : cleanMaterialUnitValue(r.einheit, units)}
                            disabled={pendingDone.has(`${r.key}::unit`)}
                            onChange={(e) => {
                              if (isEditing) {
                                setEditDraft({ ...editDraft!, einheit: e.target.value });
                              } else {
                                updateUnit(r.key, r.sourceRefs, e.target.value);
                              }
                            }}
                            className="h-9 w-full rounded-md border border-input bg-background px-1 text-center text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 print:border-0 print:bg-transparent"
                            aria-label={`Einheit für Pos. ${posLabel(r)} ändern`}
                            title={materialUnitTitle(units, isEditing ? editDraft!.einheit : cleanMaterialUnitValue(r.einheit, units))}
                          >
                            {units.map((u) => (
                              <option key={u.value} value={u.value}>
                                {materialUnitOptionText(u)}
                              </option>
                            ))}
                          </select>

                          {/* Länge / Breite / Dicke */}
                          {isEditing ? (
                            <>
                              <Input
                                value={editDraft!.laenge}
                                onChange={(e) => setEditDraft({ ...editDraft!, laenge: e.target.value })}
                                inputMode="decimal"
                                className="h-9 px-1 text-center text-sm"
                              />
                              <Input
                                value={editDraft!.breite}
                                onChange={(e) => setEditDraft({ ...editDraft!, breite: e.target.value })}
                                inputMode="decimal"
                                className="h-9 px-1 text-center text-sm"
                              />
                              <Input
                                value={editDraft!.dicke}
                                onChange={(e) => setEditDraft({ ...editDraft!, dicke: e.target.value })}
                                inputMode="decimal"
                                className="h-9 px-1 text-center text-sm"
                              />
                            </>
                          ) : (
                            <>
                              <div className={cn(
                                "text-center tabular-nums",
                                r.complete && "text-muted-foreground line-through",
                              )}>{r.laenge || "–"}</div>
                              <div className={cn(
                                "text-center tabular-nums",
                                r.complete && "text-muted-foreground line-through",
                              )}>{r.breite || "–"}</div>
                              <div className={cn(
                                "text-center tabular-nums",
                                r.complete && "text-muted-foreground line-through",
                              )}>{r.dicke || "–"}</div>
                            </>
                          )}

                          {/* Z-Maß-Häkchen + Anzeigen */}
                          <div className="flex items-center justify-center">
                            <Checkbox
                              checked={isEditing ? editDraft!.zCheck : checkedRows.has(r.key)}
                              onCheckedChange={(v) => {
                                if (isEditing) {
                                  setEditDraft({ ...editDraft!, zCheck: v === true });
                                } else {
                                  setCheckedRows((prev) => {
                                    const next = new Set(prev);
                                    if (v === true) next.add(r.key);
                                    else next.delete(r.key);
                                    return next;
                                  });
                                }
                              }}
                              className="h-3.5 w-3.5"
                              aria-label={`Zuschnittmaß für Pos. ${posLabel(r)} berechnen`}
                            />
                          </div>
                          <div className={cn(
                            "text-center tabular-nums",
                            r.complete && "text-muted-foreground line-through",
                          )}>{(isEditing ? editDraft!.zCheck : checkedRows.has(r.key)) ? (addEight(isEditing ? editDraft!.laenge : r.laenge) ?? "–") : "–"}</div>
                          <div className={cn(
                            "text-center tabular-nums",
                            r.complete && "text-muted-foreground line-through",
                          )}>{(isEditing ? editDraft!.zCheck : checkedRows.has(r.key)) ? (addEight(isEditing ? editDraft!.breite : r.breite) ?? "–") : "–"}</div>

                          {/* Stages */}
                          {STAGE_KEYS.map((sk) => (
                            <div key={sk} className="flex flex-col items-center justify-center gap-0.5">
                              <Checkbox
                                checked={r.stages[sk]}
                                disabled={isPending(sk) || isEditing}
                                onCheckedChange={(v) =>
                                  toggleStage(r.key, sk, r.sourceRefs, v === true)
                                }
                                className={cn(bigMode && "h-6 w-6")}
                                aria-label={`${STAGE_TITLE[sk]} für Pos. ${posLabel(r)} ${r.stages[sk] ? "rückgängig" : "erledigt"}`}
                              />
                              <span className="text-[9px] font-semibold uppercase leading-none text-muted-foreground">
                                {STAGE_LABEL[sk]}
                              </span>
                            </div>
                          ))}

                          {/* Aktionen: Bearbeiten / Löschen bzw. Speichern / Abbrechen */}
                          <div className="flex items-center justify-end gap-1 print:hidden">
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => saveEditRow(r.sourceRefs, r.teil, r.key)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary hover:bg-primary/20"
                                  aria-label="Speichern"
                                  title="Speichern"
                                >
                                  <Check className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const result = await saveEditRow(r.sourceRefs, r.teil, r.key);
                                    if (result) await addEmptyRow(result.entries, { pos: result.pos, subPos: result.subPos });
                                  }}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary text-white hover:bg-primary/90"
                                  aria-label="Speichern und nächste Position"
                                  title="Speichern und nächste Position anlegen"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelEditRow}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-background/60 hover:text-foreground"
                                  aria-label="Abbrechen"
                                  title="Abbrechen"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEditRow(r)}
                                  className="rounded p-1 text-muted-foreground/70 hover:bg-background/40 hover:text-primary"
                                  aria-label={`Position ${posLabel(r)} bearbeiten`}
                                  title="Bearbeiten"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteMergedRow(r.sourceRefs)}
                                  className="rounded p-1 text-muted-foreground/70 hover:bg-background/40 hover:text-destructive"
                                  aria-label={`Position ${posLabel(r)} löschen`}
                                  title="Löschen"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Bemerkung-Zeile + Pos-Schnellauswahl (im Edit-Modus) */}
                        {isEditing ? (
                          <div className="space-y-1.5 px-3 pb-2 pl-20 print:hidden">
                            {/* Schnellauswahl: zu welcher Hauptposition soll diese Zeile? */}
                            {(() => {
                              const existingMainPositions = Array.from(
                                new Set(merged.rows.map((row) => row.pos)),
                              ).sort((a, b) => a - b);
                              const nextMainPos = (existingMainPositions[existingMainPositions.length - 1] ?? 0) + 1;
                              const currentPosNum = parseInt(editDraft!.pos, 10);
                              return (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                                    zu Pos.:
                                  </span>
                                  {existingMainPositions.map((p) => (
                                    <button
                                      key={p}
                                      type="button"
                                      onClick={() => {
                                        const subs = merged.rows
                                          .filter((row) => row.pos === p)
                                          .map((row) => row.subPos ?? 0);
                                        const maxSub = Math.max(0, ...subs);
                                        // Wenn man auf eine andere Hauptpos wechselt, nächste freie Unterpos vorschlagen
                                        setEditDraft({
                                          ...editDraft!,
                                          pos: String(p),
                                          subPos: maxSub > 0 ? String(maxSub + 1) : "",
                                        });
                                      }}
                                      className={cn(
                                        "rounded border px-2 py-1 text-sm font-bold",
                                        currentPosNum === p
                                          ? "border-primary bg-primary text-white"
                                          : "border-border bg-background text-foreground hover:bg-primary/10",
                                      )}
                                    >
                                      {p}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditDraft({
                                        ...editDraft!,
                                        pos: String(nextMainPos),
                                        subPos: "",
                                      });
                                    }}
                                    className="rounded border border-dashed border-primary/60 px-2 py-1 text-sm font-bold text-foreground hover:bg-primary/10"
                                  >
                                    + neue Pos {nextMainPos}
                                  </button>
                                </div>
                              );
                            })()}
                            <Input
                              value={editDraft!.bemerkung}
                              onChange={(e) => setEditDraft({ ...editDraft!, bemerkung: e.target.value })}
                              placeholder="Bemerkung (optional)"
                              className="h-9 text-sm"
                              onKeyDown={async (e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  await saveEditRow(r.sourceRefs, r.teil, r.key);
                                } else if (e.key === "Escape") {
                                  cancelEditRow();
                                }
                              }}
                            />
                          </div>
                        ) : (
                          r.bemerkungen.length > 0 && (
                            <div className={cn(
                              "px-3 pb-1 pl-20 italic text-muted-foreground",
                              bigMode ? "text-sm" : "text-xs",
                            )}>
                              ↳ {Array.from(new Set(r.bemerkungen)).join(" · ")}
                            </div>
                          )
                        )}
                      </div>
                    );
                  })}
                  {filteredRows.length === 0 && (
                    <div className="p-4 text-center text-sm text-muted-foreground">
                      Keine Treffer für „{filterText}"
                    </div>
                  )}
                  </div>
                </div>

                <div className="flex justify-center print:hidden">
                  <Button
                    size="sm"
                    onClick={() => addEmptyRow()}
                    className="h-10 bg-wood"
                  >
                    <Plus className="mr-1 h-4 w-4" /> Neue Position
                  </Button>
                </div>

                {merged.extras.length > 0 && (
                  <div className="rounded-md bg-muted/40 p-3">
                    <div className="mb-2 flex items-center gap-1 text-sm font-semibold text-muted-foreground">
                      <ListChecks className="h-4 w-4" /> Sonstige Notizen
                    </div>
                    <ul className="space-y-1 text-sm">
                      {merged.extras.map((x, i) => (
                        <li key={i}>
                          <span className="text-xs text-muted-foreground">
                            [{x.name} · {x.date}]
                          </span>{" "}
                          <span className="whitespace-pre-wrap">{x.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
      <HolzlisteDialog
        open={dialogOpen}
        onOpenChange={(o) => { setDialogOpen(o); if (!o) setEditEntry(null); }}
        entry={editEntry}
        projects={activeProjects}
        allProjects={allProjects}
        activities={activities}
        defaultProjectId={projectId || undefined}
        onSaved={handleSaved}
        onProjectsChanged={reloadProjects}
      />
    </div>
  );
}
