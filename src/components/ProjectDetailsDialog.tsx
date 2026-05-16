import { useEffect, useMemo, useState, useCallback } from "react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { parseNote } from "@/lib/noteFormat";
import { Loader2, StickyNote, ListChecks, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import EntryEditDialog, { type EditEntry } from "@/components/EntryEditDialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: {
    id: string;
    projektnummer: string;
    kunde: string;
    projektname: string;
  } | null;
};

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
type WorkDesc = { id: string; label: string };
type ProjectLite = { id: string; projektnummer: string; kunde: string; projektname: string; archived?: boolean };

export default function ProjectDetailsDialog({ open, onOpenChange, project }: Props) {
  const { employees, current } = useAuth();
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [descriptions, setDescriptions] = useState<WorkDesc[]>([]);
  const [allProjects, setAllProjects] = useState<ProjectLite[]>([]);
  const [editEntry, setEditEntry] = useState<EditEntry | null>(null);

  const reload = useCallback(async () => {
    if (!project) return;
    setLoading(true);
    const [e, a, d, p] = await Promise.all([
      supabase
        .from("time_entries")
        .select("id,date,hours,note,description,employee_id,activity_id,project_id")
        .eq("project_id", project.id)
        .order("date", { ascending: false }),
      supabase.from("activities").select("id,code,label").order("sort_order"),
      supabase.from("work_descriptions").select("id,label").order("sort_order"),
      supabase.from("projects").select("id,projektnummer,kunde,projektname,archived"),
    ]);
    setEntries((e.data ?? []) as EntryRow[]);
    setActivities((a.data ?? []) as Activity[]);
    setDescriptions((d.data ?? []) as WorkDesc[]);
    setAllProjects((p.data ?? []) as ProjectLite[]);
    setLoading(false);
  }, [project]);

  useEffect(() => {
    if (!open || !project) return;
    reload();
  }, [open, project, reload]);

  const empById = useMemo(() => {
    const m = new Map<string, { name: string; color: string }>();
    for (const e of employees) m.set(e.id, { name: e.name, color: e.color });
    return m;
  }, [employees]);

  const actById = useMemo(() => {
    const m = new Map<string, Activity>();
    for (const a of activities) m.set(a.id, a);
    return m;
  }, [activities]);

  const withNotes = useMemo(
    () => entries.filter((e) => (e.note ?? "").trim().length > 0),
    [entries],
  );

  const totalHours = useMemo(
    () => entries.reduce((s, e) => s + Number(e.hours || 0), 0),
    [entries],
  );

  const activeProjects = useMemo(
    () => allProjects.filter((p) => !p.archived),
    [allProjects],
  );

  // === Gesamt-Holzliste: alle Zeilen aus allen Notizen zusammenführen ===
  // Gruppieren nach normalisiertem Teil + Länge × Breite × Dicke.
  // Stückzahl wird summiert, Bemerkungen + Quellen werden gesammelt.
  const mergedList = useMemo(() => {
    type Merged = {
      key: string;
      teil: string;
      laenge: string;
      breite: string;
      dicke: string;
      stueckSum: number;
      stueckTexts: string[]; // falls Stk nicht numerisch
      bemerkungen: string[];
      sources: { name: string; date: string }[];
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

      for (const r of parsed.rows) {
        const key = [norm(r.teil), norm(r.laenge), norm(r.breite), norm(r.dicke)].join("|");
        let m = map.get(key);
        if (!m) {
          m = {
            key,
            teil: r.teil || "—",
            laenge: r.laenge,
            breite: r.breite,
            dicke: r.dicke,
            stueckSum: 0,
            stueckTexts: [],
            bemerkungen: [],
            sources: [],
          };
          map.set(key, m);
        }
        const stk = parseFloat((r.stueck || "").replace(",", "."));
        if (Number.isFinite(stk)) {
          m.stueckSum += stk;
        } else if (r.stueck.trim()) {
          m.stueckTexts.push(r.stueck.trim());
        }
        if (r.bemerkung.trim()) m.bemerkungen.push(r.bemerkung.trim());
        m.sources.push(src);
      }
      if (parsed.extra.trim()) {
        extras.push({ ...src, text: parsed.extra.trim() });
      }
    }

    const rows = Array.from(map.values()).sort((a, b) =>
      a.teil.localeCompare(b.teil, "de") || a.laenge.localeCompare(b.laenge),
    );
    return { rows, extras };
  }, [withNotes, empById]);

  const canEdit = (e: EntryRow) =>
    !!current && (current.is_admin || current.id === e.employee_id);

  const openEdit = (e: EntryRow) => {
    setEditEntry({
      id: e.id,
      date: e.date,
      hours: Number(e.hours),
      description: e.description,
      note: e.note,
      project_id: e.project_id,
      activity_id: e.activity_id,
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-primary">{project?.projektnummer}</span>
              <span className="text-muted-foreground">·</span>
              <span>{project?.kunde || "—"}</span>
              {project?.projektname && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span className="font-normal">{project.projektname}</span>
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {loading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Lade Einträge…
                </span>
              ) : (
                <span>
                  {entries.length} Eintrag(e) · {totalHours.toFixed(2).replace(".", ",")} Std gesamt ·{" "}
                  {withNotes.length} mit Notiz/Holzliste
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          {!loading && withNotes.length === 0 && (
            <div className="rounded-md border border-dashed border-border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
              <StickyNote className="mx-auto mb-2 h-6 w-6 opacity-50" />
              Keine Notizen oder Holzlisten zu diesem Projekt vorhanden.
            </div>
          )}

          {/* Gesamt-Holzliste (zusammengeführt aus allen Einträgen) */}
          {mergedList.rows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-primary">
                  Gesamt-Holzliste ({mergedList.rows.length} Position{mergedList.rows.length !== 1 ? "en" : ""})
                </h3>
                <span className="text-xs text-muted-foreground">
                  zusammengeführt aus {withNotes.length} Eintrag{withNotes.length !== 1 ? "en" : ""}
                </span>
              </div>
              <div className="overflow-hidden rounded-md border border-primary/30 bg-card">
                <div
                  className={cn(
                    "holzlisten-table-header grid h-10 items-center gap-1 rounded-t-md px-2 text-[10px]",
                    "grid-cols-[24px_1.6fr_44px_1fr_1fr_1fr]",
                  )}
                >
                  <div className="text-center">Pos</div>
                  <div>Teil</div>
                  <div className="text-center">Σ Stk</div>
                  <div className="text-center">Länge</div>
                  <div className="text-center">Breite</div>
                  <div className="text-center">Dicke</div>
                </div>
                {mergedList.rows.map((r, idx) => {
                  const stkText = r.stueckSum > 0
                    ? String(r.stueckSum).replace(".", ",")
                    : (r.stueckTexts[0] ?? "–");
                  const stkExtra = r.stueckSum > 0 && r.stueckTexts.length > 0
                    ? ` (+${r.stueckTexts.join(", ")})`
                    : "";
                  return (
                    <div key={r.key}>
                      <div
                        className={cn(
                          "grid items-center gap-1 border-b border-primary/10 px-2 py-1.5 text-sm last:border-b-0",
                          "grid-cols-[24px_1.6fr_44px_1fr_1fr_1fr]",
                        )}
                      >
                        <div className="text-center text-xs font-bold text-primary">{idx + 1}</div>
                        <div className="truncate font-medium" title={r.teil}>{r.teil}</div>
                        <div className="text-center font-bold">{stkText}{stkExtra}</div>
                        <div className="text-center">{r.laenge || "–"}</div>
                        <div className="text-center">{r.breite || "–"}</div>
                        <div className="text-center">{r.dicke || "–"}</div>
                      </div>
                      {r.bemerkungen.length > 0 && (
                        <div className="border-b border-primary/10 px-2 pb-1 pl-7 text-xs italic text-muted-foreground last:border-b-0">
                          ↳ {Array.from(new Set(r.bemerkungen)).join(" · ")}
                        </div>
                      )}
                      <div className="border-b border-primary/5 px-2 pb-1 pl-7 text-[10px] text-muted-foreground/80 last:border-b-0">
                        Quellen: {r.sources.map((s) => `${s.name} ${s.date}`).join(", ")}
                      </div>
                    </div>
                  );
                })}
              </div>
              {mergedList.extras.length > 0 && (
                <div className="rounded-md bg-muted/40 p-2 text-sm">
                  <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <ListChecks className="h-3.5 w-3.5" /> Sonstige Notizen
                  </div>
                  <ul className="space-y-1">
                    {mergedList.extras.map((x, i) => (
                      <li key={i} className="text-xs">
                        <span className="text-muted-foreground">[{x.name} · {x.date}]</span>{" "}
                        <span className="whitespace-pre-wrap">{x.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Einzeleinträge zum Bearbeiten (einklappbar) */}
          {withNotes.length > 0 && (
            <details className="group rounded-lg border border-border bg-background">
              <summary className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2">
                  <Pencil className="h-4 w-4 text-muted-foreground" />
                  Einzeleinträge bearbeiten ({withNotes.length})
                </span>
                <span className="text-xs text-muted-foreground">
                  <span className="group-open:hidden">›</span>
                  <span className="hidden group-open:inline">⌄</span>
                </span>
              </summary>
              <div className="space-y-3 border-t border-border p-3">
                {withNotes.map((e) => {
                  const emp = empById.get(e.employee_id);
                  const act = actById.get(e.activity_id);
                  const parsed = parseNote(e.note);
                  const dateFmt = new Date(e.date).toLocaleDateString("de-DE", {
                    day: "2-digit", month: "2-digit", year: "numeric",
                  });
                  return (
                    <div
                      key={e.id}
                      className="rounded-lg border border-border bg-card p-3"
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          {emp && (
                            <span
                              className="inline-block h-3 w-3 rounded-full border border-border"
                              style={{ backgroundColor: `#${emp.color}` }}
                            />
                          )}
                          <span className="font-medium">{emp?.name ?? "—"}</span>
                          <span className="text-muted-foreground">·</span>
                          <span>{dateFmt}</span>
                          <span className="text-muted-foreground">·</span>
                          <span className="font-mono text-xs">
                            {Number(e.hours).toFixed(2).replace(".", ",")} h
                          </span>
                          {act && (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                              {act.code}
                            </span>
                          )}
                        </div>
                        {canEdit(e) && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8"
                            onClick={() => openEdit(e)}
                          >
                            <Pencil className="mr-1 h-3.5 w-3.5" /> Bearbeiten
                          </Button>
                        )}
                      </div>

                      {parsed.rows.length > 0 && (
                        <div className="text-xs text-muted-foreground">
                          {parsed.rows.length} Position{parsed.rows.length !== 1 ? "en" : ""}:{" "}
                          {parsed.rows.map((r) => `${r.stueck || "?"}× ${r.teil || "?"}`).join(" · ")}
                        </div>
                      )}
                      {parsed.extra.trim() && (
                        <div className="mt-1 text-xs italic text-muted-foreground">
                          „{parsed.extra}"
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </details>
          )}
        </DialogContent>
      </Dialog>

      <EntryEditDialog
        open={!!editEntry}
        onOpenChange={(o) => { if (!o) setEditEntry(null); }}
        entry={editEntry}
        projects={activeProjects}
        allProjects={allProjects}
        activities={activities}
        descriptions={descriptions}
        onSaved={() => {
          setEditEntry(null);
          reload();
        }}
      />
    </>
  );
}
