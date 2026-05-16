import { useEffect, useMemo, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Trash2, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { offlineInsert, offlineUpdate, offlineDelete } from "@/lib/offlineMutate";
import ProjectPicker from "@/components/ProjectPicker";
import NoteBoard from "@/components/NoteBoard";
import { useAuth } from "@/hooks/useAuth";
import { nextProjectNumber } from "@/lib/projectArchive";
import { useConfirm } from "@/components/ConfirmProvider";

type Project = {
  id: string; projektnummer: string; kunde: string; projektname: string; archived?: boolean;
};
type Activity = { id: string; code: string; label: string };

export type HolzlisteEntry = {
  id: string;
  date: string;
  note: string | null;
  project_id: string;
  employee_id: string;
  activity_id: string;
  hours: number;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null => neue Holzliste */
  entry: HolzlisteEntry | null;
  /** Aktive Projekte für Auswahl */
  projects: Project[];
  /** Alle Projekte inkl. archiviert */
  allProjects: Project[];
  activities: Activity[];
  /** Vorausgewähltes Projekt beim Anlegen */
  defaultProjectId?: string;
  /** Callback nach Speichern/Löschen */
  onSaved: () => void;
  /** Callback wenn neues Projekt angelegt wurde, damit Liste aktualisiert wird */
  onProjectsChanged?: () => void;
};

export default function HolzlisteDialog({
  open, onOpenChange, entry, projects, allProjects, activities,
  defaultProjectId, onSaved, onProjectsChanged,
}: Props) {
  const { current, employees } = useAuth();
  const confirm = useConfirm();

  const [projectId, setProjectId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  // Neues-Projekt-Bereich
  const [showNewProj, setShowNewProj] = useState(false);
  const [npNummer, setNpNummer] = useState("");
  const [npKunde, setNpKunde] = useState("");
  const [npName, setNpName] = useState("");
  const [savingNp, setSavingNp] = useState(false);

  const isEdit = !!entry;

  // Bevorzugte Tätigkeit für Holzlisten finden (Code "HL" / "HOLZ" / Label enthält "Holz")
  const holzActivity = useMemo<Activity | null>(() => {
    if (activities.length === 0) return null;
    const byCode = activities.find(
      (a) => /^h(olz)?l?$|holz/i.test(a.code) || /holz/i.test(a.label),
    );
    return byCode ?? activities[0];
  }, [activities]);

  useEffect(() => {
    if (!open) return;
    if (entry) {
      setProjectId(entry.project_id);
      setEmployeeId(entry.employee_id);
      setDate(entry.date);
      setNote(entry.note ?? "");
    } else {
      setProjectId(defaultProjectId ?? "");
      setEmployeeId(current?.id ?? "");
      setDate(new Date().toISOString().slice(0, 10));
      setNote("");
    }
    setShowNewProj(false);
    // Vorschlag für die nächste Projektnummer auf Basis aller bekannten Projekte
    setNpNummer(nextProjectNumber(allProjects));
    setNpKunde(""); setNpName("");
  }, [open, entry, defaultProjectId, current?.id, allProjects]);

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.active !== false),
    [employees],
  );

  const canPickEmployee = !!current?.is_admin;

  const createNewProject = async () => {
    const nummer = npNummer.trim();
    if (!nummer) {
      toast.error("Projektnummer ist Pflicht");
      return;
    }
    setSavingNp(true);
    try {
      const { data, error } = await supabase
        .from("projects")
        .insert({
          projektnummer: nummer,
          kunde: npKunde.trim(),
          projektname: npName.trim(),
        })
        .select()
        .single();
      if (error) throw error;
      toast.success(`Projekt ${data!.projektnummer} angelegt`);
      setProjectId(data!.id);
      setShowNewProj(false);
      // Nächste Vorschlagsnummer schon mal hochzählen
      setNpNummer(nextProjectNumber([...allProjects, data!]));
      setNpKunde(""); setNpName("");
      onProjectsChanged?.();
    } catch (e: any) {
      toast.error("Fehler: " + (e?.message ?? "unbekannt"));
    } finally {
      setSavingNp(false);
    }
  };

  const save = async () => {
    if (!projectId) {
      toast.error("Bitte Projekt wählen");
      return;
    }
    if (!employeeId) {
      toast.error("Bitte Mitarbeiter wählen");
      return;
    }
    if (!holzActivity) {
      toast.error("Keine Tätigkeit verfügbar – bitte zuerst Stammdaten anlegen");
      return;
    }
    if (!note.trim()) {
      toast.error("Bitte Holzliste / Notiz erfassen");
      return;
    }
    setBusy(true);
    try {
      if (isEdit && entry) {
        await offlineUpdate("time_entries", entry.id, {
          project_id: projectId,
          employee_id: employeeId,
          date,
          note,
        });
        toast.success("Holzliste aktualisiert");
      } else {
        await offlineInsert("time_entries", {
          project_id: projectId,
          employee_id: employeeId,
          activity_id: holzActivity.id,
          date,
          hours: 0,
          note,
          description: null,
        });
        toast.success("Holzliste angelegt");
      }
      onOpenChange(false);
      onSaved();
    } catch (e: any) {
      toast.error("Fehler beim Speichern: " + (e?.message ?? "unbekannt"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!entry) return;
    const ok = await confirm({ title: "Diese Holzliste wirklich löschen?" });
    if (!ok) return;
    setBusy(true);
    await offlineDelete("time_entries", entry.id);
    setBusy(false);
    toast.success("Holzliste gelöscht");
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Holzliste bearbeiten" : "Neue Holzliste"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Projekt */}
          <div className="space-y-1.5 text-left">
            <div className="flex items-center justify-between gap-2">
              <Label>Projekt</Label>
              {!isEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setShowNewProj((v) => !v)}
                >
                  <Plus className="mr-1 h-3 w-3" />
                  {showNewProj ? "Abbrechen" : "Neues Projekt"}
                </Button>
              )}
            </div>

            {showNewProj ? (
              <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <Label className="text-xs">Projektnr.*</Label>
                    <Input
                      value={npNummer}
                      onChange={(e) => setNpNummer(e.target.value)}
                      placeholder="z.B. 25-042"
                      className="h-10"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Kunde</Label>
                    <Input
                      value={npKunde}
                      onChange={(e) => setNpKunde(e.target.value)}
                      placeholder="Kundenname"
                      className="h-10"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Projektname</Label>
                    <Input
                      value={npName}
                      onChange={(e) => setNpName(e.target.value)}
                      placeholder="z.B. Küche"
                      className="h-10"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    onClick={createNewProject}
                    disabled={savingNp}
                    className="bg-wood"
                  >
                    {savingNp ? "Anlegen…" : "Projekt anlegen"}
                  </Button>
                </div>
              </div>
            ) : (
              <ProjectPicker
                value={projectId}
                onChange={setProjectId}
                projects={projects}
                allProjects={allProjects}
                placeholder="Projekt suchen…"
                triggerClassName="h-11"
              />
            )}
          </div>

          {/* Datum + Mitarbeiter */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 text-left">
              <Label>Datum</Label>
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-11"
              />
            </div>
            <div className="space-y-1.5 text-left">
              <Label>Mitarbeiter</Label>
              {canPickEmployee ? (
                <Select value={employeeId} onValueChange={setEmployeeId}>
                  <SelectTrigger className="h-11">
                    <SelectValue placeholder="Mitarbeiter…" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeEmployees.map((e) => (
                      <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={current?.name ?? ""}
                  disabled
                  className="h-11"
                />
              )}
            </div>
          </div>

          {/* Holzliste */}
          <div className="space-y-1.5 text-left">
            <Label>Holzliste</Label>
            <NoteBoard
              value={note}
              onChange={setNote}
              suggestions={[]}
              placeholder="Teile, Stück und Maße eintragen…"
            />
          </div>
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          {isEdit ? (
            <Button
              variant="outline"
              onClick={remove}
              disabled={busy}
              className="text-destructive"
            >
              <Trash2 className="mr-1 h-4 w-4" /> Löschen
            </Button>
          ) : <div />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Abbrechen
            </Button>
            <Button onClick={save} disabled={busy} className="bg-wood">
              {busy ? "Speichern…" : "Speichern"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
