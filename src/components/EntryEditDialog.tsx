import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { offlineUpdate, offlineDelete } from "@/lib/offlineMutate";
import ProjectPicker from "@/components/ProjectPicker";
import NoteBoard from "@/components/NoteBoard";
import { useConfirm } from "@/components/ConfirmProvider";
import { applyAwhSign } from "@/lib/awh";
import WorkDescriptionCombobox from "@/components/WorkDescriptionCombobox";
import { ensureWorkDescription } from "@/lib/ensureWorkDescription";

export type EditEntry = {
  id: string;
  date: string;
  hours: number;
  description: string | null;
  note: string | null;
  project_id: string;
  activity_id: string;
};

type Project = { id: string; projektnummer: string; kunde: string; projektname: string; archived?: boolean };
type Activity = { id: string; code: string; label: string };
type WorkDesc = { id: string; label: string };

const normalizeAutoKey = (value?: string | null) => (value ?? "").trim().toLowerCase();

const findAbsenceActivity = (activities: Activity[]) => (
  activities.find((a) => normalizeAutoKey(a.code) === "ab")
    ?? activities.find((a) => normalizeAutoKey(a.label).includes("abwesenheit"))
);

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: EditEntry | null;
  projects: Project[];
  /** Optional: alle Projekte inkl. archivierter (z.B. für Bearbeitung alter Einträge) */
  allProjects?: Project[];
  activities: Activity[];
  descriptions: WorkDesc[];
  onSaved: () => void;
};

export default function EntryEditDialog({
  open, onOpenChange, entry, projects, allProjects, activities, descriptions, onSaved,
}: Props) {
  const [hours, setHours] = useState("");
  const [projectId, setProjectId] = useState("");
  const [activityId, setActivityId] = useState("");
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  useEffect(() => {
    if (!entry) return;
    // Im Eingabefeld immer positiv anzeigen — das Vorzeichen wird beim
    // Speichern automatisch anhand des Projekts (AWH) gesetzt.
    setHours(String(Math.abs(Number(entry.hours))));
    setProjectId(entry.project_id);
    setActivityId(entry.activity_id);
    setDescription(entry.description ?? "");
    setNote(entry.note ?? "");
  }, [entry]);

  useEffect(() => {
    const allKnownProjects = allProjects ?? projects;
    const proj = allKnownProjects.find((p) => p.id === projectId);
    if (normalizeAutoKey(proj?.projektnummer) !== "awh") return;

    const target = findAbsenceActivity(activities);
    if (target && activityId !== target.id) setActivityId(target.id);
  }, [projectId, projects, allProjects, activities, activityId]);

  if (!entry) return null;

  const save = async () => {
    if (!projectId || !activityId) {
      toast.error("Projekt und Tätigkeit sind Pflicht");
      return;
    }
    const h = parseFloat(hours.replace(",", "."));
    if (!h || h <= 0 || h > 24) {
      toast.error("Dauer ungültig");
      return;
    }
    setBusy(true);
    const cleanedDesc = description && description !== "__none__" ? description : null;
    const finalDescription = await ensureWorkDescription(cleanedDesc, descriptions);
    // Falls AWH – Abwesenheit gewählt ist, Stunden negativ speichern.
    const allKnownProjects = allProjects ?? projects;
    const proj = allKnownProjects.find((p) => p.id === projectId);
    const signedHours = applyAwhSign(h, proj);
    const r = await offlineUpdate("time_entries", entry.id, {
      hours: signedHours,
      project_id: projectId,
      activity_id: activityId,
      description: finalDescription,
      note: note || null,
    });
    setBusy(false);
    toast.success(r.queued ? "Offline gespeichert – wird synchronisiert" : "Eintrag aktualisiert");
    onOpenChange(false);
    onSaved();
  };

  const remove = async () => {
    const ok = await confirm({ title: "Diesen Eintrag wirklich löschen?" });
    if (!ok) return;
    setBusy(true);
    const r = await offlineDelete("time_entries", entry.id);
    setBusy(false);
    toast.success(r.queued ? "Löschen offline vorgemerkt" : "Eintrag gelöscht");
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Eintrag bearbeiten</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="text-xs text-muted-foreground">Datum: {entry.date}</div>

          <div className="space-y-1.5">
            <Label>Dauer (Stunden)</Label>
            <Input
              type="text"
              inputMode="decimal"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className="h-11 text-lg"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Projekt</Label>
            <ProjectPicker
              value={projectId}
              onChange={setProjectId}
              projects={projects}
              allProjects={allProjects}
              placeholder="Projekt suchen…"
              triggerClassName="h-11"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Tätigkeit</Label>
            <Select value={activityId} onValueChange={setActivityId}>
              <SelectTrigger className="h-11"><SelectValue placeholder="Tätigkeit…" /></SelectTrigger>
              <SelectContent className="max-h-72">
                {activities.map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Was gemacht (optional)</Label>
            <WorkDescriptionCombobox
              value={description}
              onChange={setDescription}
              options={descriptions}
              className="h-11"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-foreground font-bold">Holzliste (optional)</Label>
            <NoteBoard
              value={note}
              onChange={setNote}
              suggestions={descriptions.map((d) => ({ id: d.id, label: d.label }))}
              placeholder="Eigene Notiz tippen…"
            />
          </div>
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button variant="outline" onClick={remove} disabled={busy} className="text-destructive">
            <Trash2 className="mr-1 h-4 w-4" /> Löschen
          </Button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Abbrechen</Button>
            <Button onClick={save} disabled={busy} className="bg-wood">
              {busy ? "Speichern…" : "Speichern"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
