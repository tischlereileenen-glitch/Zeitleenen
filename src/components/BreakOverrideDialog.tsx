import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { normalizeTime, diffMinutes, type EffectiveBreak } from "@/lib/breaks";
import { RotateCcw } from "lucide-react";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  effective: EffectiveBreak | null;
  employeeId: string;
  date: string; // YYYY-MM-DD
  onSaved: () => void;
};

export default function BreakOverrideDialog({
  open, onOpenChange, effective, employeeId, date, onSaved,
}: Props) {
  const [skipped, setSkipped] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!effective) return;
    setSkipped(effective.skipped);
    setStart(effective.startTime);
    setEnd(effective.endTime);
    setNote(effective.note ?? "");
  }, [effective]);

  if (!effective) return null;

  const standardStart = normalizeTime(effective.setting.start_time);
  const standardEnd = normalizeTime(effective.setting.end_time);
  const isModifiedTimes = start !== standardStart || end !== standardEnd;
  const hasOverride = !!effective.override;

  const save = async () => {
    if (!skipped && diffMinutes(start, end) <= 0) {
      return toast.error("Ende muss nach Beginn liegen");
    }
    setBusy(true);
    // Wenn nichts vom Standard abweicht und keine Notiz → Override löschen
    const matchesStandard = !skipped && start === standardStart && end === standardEnd && !note.trim();
    if (matchesStandard) {
      if (effective.override) {
        await supabase.from("break_overrides").delete().eq("id", effective.override.id);
      }
    } else {
      const payload = {
        employee_id: employeeId,
        date,
        break_setting_id: effective.setting.id,
        skipped,
        start_time: skipped ? null : (isModifiedTimes ? start : null),
        end_time: skipped ? null : (isModifiedTimes ? end : null),
        note: note.trim() || null,
      };
      if (effective.override) {
        const { error } = await supabase
          .from("break_overrides")
          .update(payload)
          .eq("id", effective.override.id);
        if (error) {
          setBusy(false);
          return toast.error(error.message);
        }
      } else {
        const { error } = await supabase.from("break_overrides").insert(payload);
        if (error) {
          setBusy(false);
          return toast.error(error.message);
        }
      }
    }
    setBusy(false);
    toast.success("Pause aktualisiert");
    onOpenChange(false);
    onSaved();
  };

  const reset = async () => {
    if (!effective.override) {
      onOpenChange(false);
      return;
    }
    setBusy(true);
    await supabase.from("break_overrides").delete().eq("id", effective.override.id);
    setBusy(false);
    toast.success("Auf Standard zurückgesetzt");
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Pause „{effective.setting.label}" anpassen</DialogTitle>
          <DialogDescription>
            Datum: {date} · Standard: {standardStart}–{standardEnd}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label className="font-semibold">Pause an diesem Tag übersprungen</Label>
              <p className="text-xs text-muted-foreground">Z.B. weil durchgearbeitet wurde.</p>
            </div>
            <Switch checked={skipped} onCheckedChange={setSkipped} />
          </div>

          {!skipped && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Beginn</Label>
                <Input
                  type="time"
                  value={start}
                  onChange={(e) => setStart(normalizeTime(e.target.value))}
                  className="h-11"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Ende</Label>
                <Input
                  type="time"
                  value={end}
                  onChange={(e) => setEnd(normalizeTime(e.target.value))}
                  className="h-11"
                />
              </div>
            </div>
          )}

          {!skipped && (
            <div className="text-xs text-muted-foreground">
              Dauer: <span className="font-mono font-semibold">{diffMinutes(start, end)} min</span>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-xs">Notiz (optional)</Label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="z.B. Grund für Abweichung"
              rows={2}
            />
          </div>
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          {hasOverride ? (
            <Button variant="outline" onClick={reset} disabled={busy}>
              <RotateCcw className="mr-1 h-4 w-4" /> Auf Standard zurücksetzen
            </Button>
          ) : <span />}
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
