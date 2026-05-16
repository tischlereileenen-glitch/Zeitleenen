import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Trash2, Coffee, Check, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmProvider";
import { normalizeTime, diffMinutes, type BreakSetting } from "@/lib/breaks";

type Props = { isAdmin: boolean };

export default function BreaksAdmin({ isAdmin }: Props) {
  const [breaks, setBreaks] = useState<BreakSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [newBreak, setNewBreak] = useState({ label: "Pause", start_time: "10:00", end_time: "10:30" });
  const [editId, setEditId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{ label: string; start_time: string; end_time: string } | null>(null);
  const confirm = useConfirm();

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("break_settings")
      .select("*")
      .order("sort_order");
    setBreaks((data ?? []) as BreakSetting[]);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!isAdmin) return toast.error("Nur Admins");
    const label = newBreak.label.trim() || "Pause";
    const start = normalizeTime(newBreak.start_time);
    const end = normalizeTime(newBreak.end_time);
    if (diffMinutes(start, end) <= 0) return toast.error("Ende muss nach Beginn liegen");
    const maxOrder = Math.max(0, ...breaks.map((b) => b.sort_order ?? 0));
    const { error } = await supabase.from("break_settings").insert({
      label, start_time: start, end_time: end, sort_order: maxOrder + 1,
    });
    if (error) return toast.error(error.message);
    toast.success("Pause angelegt");
    setNewBreak({ label: "Pause", start_time: "10:00", end_time: "10:30" });
    load();
  };

  const toggleActive = async (b: BreakSetting) => {
    if (!isAdmin) return toast.error("Nur Admins");
    const { error } = await supabase
      .from("break_settings")
      .update({ active: !b.active })
      .eq("id", b.id);
    if (error) return toast.error(error.message);
    load();
  };

  const startEdit = (b: BreakSetting) => {
    setEditId(b.id);
    setEditDraft({
      label: b.label,
      start_time: normalizeTime(b.start_time),
      end_time: normalizeTime(b.end_time),
    });
  };

  const saveEdit = async () => {
    if (!isAdmin || !editId || !editDraft) return;
    const label = editDraft.label.trim() || "Pause";
    const start = normalizeTime(editDraft.start_time);
    const end = normalizeTime(editDraft.end_time);
    if (diffMinutes(start, end) <= 0) return toast.error("Ende muss nach Beginn liegen");
    const { error } = await supabase
      .from("break_settings")
      .update({ label, start_time: start, end_time: end })
      .eq("id", editId);
    if (error) return toast.error(error.message);
    toast.success("Pause aktualisiert");
    setEditId(null);
    setEditDraft(null);
    load();
  };

  const remove = async (b: BreakSetting) => {
    if (!isAdmin) return toast.error("Nur Admins");
    const ok = await confirm({
      title: "Pause wirklich löschen?",
      description: `${b.label} (${normalizeTime(b.start_time)}–${normalizeTime(b.end_time)}) wird endgültig entfernt. Bereits dokumentierte Tages-Overrides werden ebenfalls gelöscht.`,
      confirmLabel: "Wirklich löschen",
    });
    if (!ok) return;
    const { error } = await supabase.from("break_settings").delete().eq("id", b.id);
    if (error) return toast.error(error.message);
    toast.success("Pause gelöscht");
    load();
  };

  return (
    <div className="space-y-4">
      <Card className="shadow-soft border-primary/20 bg-primary/5">
        <CardContent className="p-4 text-xs space-y-1">
          <div className="font-semibold flex items-center gap-2">
            <Coffee className="h-4 w-4" /> Standard-Pausen (rechtskonforme Dokumentation nach ArbZG §4)
          </div>
          <div className="text-muted-foreground">
            Diese Pausen werden automatisch jeden Arbeitstag bei jedem Mitarbeiter dokumentiert
            (außer an Urlaub-/Krank-/Feiertagen). Pro Tag kann der Mitarbeiter eine Pause
            individuell überspringen oder die Zeiten ändern.
          </div>
          <div className="text-muted-foreground">
            <strong>Gesetzliche Mindestpausen:</strong> ab 6 h Arbeitszeit 30 min, ab 9 h Arbeitszeit 45 min.
            Pausen zählen nicht als bezahlte Arbeitszeit.
          </div>
        </CardContent>
      </Card>

      {isAdmin && (
        <Card className="shadow-soft">
          <CardHeader><CardTitle>Neue Standard-Pause</CardTitle></CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <div className="space-y-1">
              <Label className="text-xs">Bezeichnung</Label>
              <Input
                placeholder="z.B. Frühstück"
                value={newBreak.label}
                onChange={(e) => setNewBreak({ ...newBreak, label: e.target.value })}
                className="h-11"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Beginn</Label>
              <Input
                type="time"
                value={newBreak.start_time}
                onChange={(e) => setNewBreak({ ...newBreak, start_time: e.target.value })}
                className="h-11"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Ende</Label>
              <Input
                type="time"
                value={newBreak.end_time}
                onChange={(e) => setNewBreak({ ...newBreak, end_time: e.target.value })}
                className="h-11"
              />
            </div>
            <div className="flex items-end">
              <Button onClick={add} className="h-11 w-full bg-wood">Anlegen</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="shadow-soft">
        <CardContent className="p-0">
          <Table className="table-fixed w-full">
            <colgroup>
              <col />
              <col className="w-[14%]" />
              <col className="w-[14%]" />
              <col className="w-[14%]" />
              <col className="w-[12%]" />
              <col className="w-[18%]" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>Bezeichnung</TableHead>
                <TableHead>Beginn</TableHead>
                <TableHead>Ende</TableHead>
                <TableHead>Dauer</TableHead>
                <TableHead>Aktiv</TableHead>
                <TableHead className="text-right">Aktion</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && (
                <TableRow><TableCell colSpan={6} className="py-6 text-center text-sm text-muted-foreground">Lädt…</TableCell></TableRow>
              )}
              {!loading && breaks.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-sm text-muted-foreground">
                    Noch keine Pausen angelegt.
                  </TableCell>
                </TableRow>
              )}
              {breaks.map((b) => {
                const isEditing = editId === b.id;
                const start = normalizeTime(b.start_time);
                const end = normalizeTime(b.end_time);
                const dur = diffMinutes(start, end);
                return (
                  <TableRow key={b.id} className={!b.active ? "opacity-50" : ""}>
                    <TableCell>
                      {isEditing ? (
                        <Input
                          value={editDraft?.label ?? ""}
                          onChange={(e) => setEditDraft({ ...editDraft!, label: e.target.value })}
                          className="h-9"
                        />
                      ) : b.label}
                    </TableCell>
                    <TableCell className="font-mono">
                      {isEditing ? (
                        <Input
                          type="time"
                          value={editDraft?.start_time ?? ""}
                          onChange={(e) => setEditDraft({ ...editDraft!, start_time: e.target.value })}
                          className="h-9 w-full"
                        />
                      ) : start}
                    </TableCell>
                    <TableCell className="font-mono">
                      {isEditing ? (
                        <Input
                          type="time"
                          value={editDraft?.end_time ?? ""}
                          onChange={(e) => setEditDraft({ ...editDraft!, end_time: e.target.value })}
                          className="h-9 w-full"
                        />
                      ) : end}
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground">{dur} min</TableCell>
                    <TableCell>
                      <Switch
                        checked={b.active}
                        onCheckedChange={() => toggleActive(b)}
                        disabled={!isAdmin}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      {isAdmin && (
                        <div className="flex justify-end gap-1">
                          {isEditing ? (
                            <>
                              <Button variant="ghost" size="icon" onClick={saveEdit} aria-label="Speichern">
                                <Check className="h-4 w-4 text-success" />
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => { setEditId(null); setEditDraft(null); }}>
                                Abbruch
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button variant="ghost" size="icon" onClick={() => startEdit(b)} aria-label="Bearbeiten">
                                <Pencil className="h-4 w-4 text-primary" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => remove(b)} aria-label="Löschen">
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
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
