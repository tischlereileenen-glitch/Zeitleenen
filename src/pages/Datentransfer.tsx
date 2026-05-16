import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Download, Upload, Lock, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";

// Tabellen, die exportiert / importiert werden. Reihenfolge wichtig beim Import,
// damit Fremdschlüssel (z.B. time_entries -> employees/projects/activities) da sind.
const TABLES = [
  "employees",
  "projects",
  "activities",
  "work_descriptions",
  "holidays",
  "break_settings",
  "break_overrides",
  "employee_balances",
  "vacation_entries",
  "time_entries",
  "settings",
] as const;

type TableName = typeof TABLES[number];
type ExportFile = {
  __format: "leenen-zeit-export";
  __version: 1;
  exportedAt: string;
  data: Record<TableName, unknown[]>;
};

const IMPORT_PIN = "1234";

export default function Datentransfer() {
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pin, setPin] = useState("");
  const [pinOk, setPinOk] = useState(false);
  const [progress, setProgress] = useState<string[]>([]);
  const [mode, setMode] = useState<"replace" | "merge">("merge");

  async function fetchAll(table: TableName): Promise<unknown[]> {
    const all: unknown[] = [];
    const pageSize = 1000;
    let from = 0;
    // Batchweise (Limit 1000 pro Query).
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .range(from, from + pageSize - 1);
      if (error) throw new Error(`${table}: ${error.message}`);
      const rows = data ?? [];
      all.push(...rows);
      if (rows.length < pageSize) break;
      from += pageSize;
    }
    return all;
  }

  const handleExport = async () => {
    setExporting(true);
    try {
      const data: Record<string, unknown[]> = {};
      for (const t of TABLES) {
        const rows = await fetchAll(t);
        data[t] = rows;
      }
      const file: ExportFile = {
        __format: "leenen-zeit-export",
        __version: 1,
        exportedAt: new Date().toISOString(),
        data: data as Record<TableName, unknown[]>,
      };
      const blob = new Blob([JSON.stringify(file, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      a.download = `leenen-zeit-export_${ts}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Export fertig", description: "JSON-Datei wurde heruntergeladen." });
    } catch (e) {
      toast({
        title: "Export fehlgeschlagen",
        description: (e as Error).message,
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  const checkPin = () => {
    if (pin === IMPORT_PIN) {
      setPinOk(true);
      toast({ title: "Import freigeschaltet" });
    } else {
      toast({ title: "Falscher PIN", variant: "destructive" });
      setPin("");
    }
  };

  const log = (m: string) => setProgress((p) => [...p, m]);

  const handleImport = async (file: File) => {
    setImporting(true);
    setProgress([]);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportFile;
      if (parsed.__format !== "leenen-zeit-export") {
        throw new Error("Ungültiges Datei-Format. Bitte eine Export-JSON dieser App verwenden.");
      }

      if (mode === "replace") {
        log("⚠️  Ersetz-Modus: Lösche zuerst alle bestehenden Daten…");
        // Reverse-Reihenfolge wegen Abhängigkeiten
        for (const t of [...TABLES].reverse()) {
          const { error } = await supabase
            .from(t)
            .delete()
            .not("id", "is", null);
          // settings hat keine id-Spalte, fallback:
          if (error && t === "settings") {
            const { error: e2 } = await supabase.from("settings").delete().not("key", "is", null);
            if (e2) throw new Error(`Löschen ${t}: ${e2.message}`);
          } else if (error) {
            throw new Error(`Löschen ${t}: ${error.message}`);
          }
          log(`  · ${t} geleert`);
        }
      }

      for (const t of TABLES) {
        const rows = (parsed.data?.[t] ?? []) as Record<string, unknown>[];
        if (!rows.length) {
          log(`${t}: 0 Datensätze (übersprungen)`);
          continue;
        }
        // In 500er-Batches einfügen / aktualisieren.
        const batchSize = 500;
        let done = 0;
        for (let i = 0; i < rows.length; i += batchSize) {
          const batch = rows.slice(i, i + batchSize);
          const onConflict = t === "settings" ? "key" : "id";
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { error } = await (supabase.from(t) as any)
            .upsert(batch, { onConflict });
          if (error) throw new Error(`${t}: ${error.message}`);
          done += batch.length;
        }
        log(`${t}: ${done} Datensätze übernommen`);
      }
      log("✅ Import abgeschlossen.");
      toast({ title: "Import erfolgreich", description: "Alle Daten wurden übernommen." });
    } catch (e) {
      log(`❌ Fehler: ${(e as Error).message}`);
      toast({
        title: "Import fehlgeschlagen",
        description: (e as Error).message,
        variant: "destructive",
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold">Datenübertragung</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Daten zwischen zwei Versionen dieser App übertragen — per JSON-Datei.
        </p>
      </div>

      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="h-5 w-5" /> Export (alle Daten)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Lädt eine JSON-Datei mit allen Mitarbeitern, Projekten, Tätigkeiten,
            Zeiteinträgen, Urlaubseinträgen, Pausen, Feiertagen und Einstellungen
            herunter.
          </p>
          <Button
            onClick={handleExport}
            disabled={exporting}
            className="h-12 w-full sm:w-auto"
          >
            <Download className="mr-2 h-4 w-4" />
            {exporting ? "Exportiere…" : "Alle Daten als JSON herunterladen"}
          </Button>
        </CardContent>
      </Card>

      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5" /> Import (PIN-geschützt)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!pinOk ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <span>
                  Der Import überschreibt bzw. ergänzt Daten in <b>diesem</b> Projekt.
                  Bitte PIN eingeben, um freizuschalten.
                </span>
              </div>
              <div>
                <Label htmlFor="pin">PIN</Label>
                <div className="mt-1 flex gap-2">
                  <Input
                    id="pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                    onKeyDown={(e) => e.key === "Enter" && checkPin()}
                    className="h-12 w-32 text-center text-lg tracking-widest"
                  />
                  <Button onClick={checkPin} className="h-12">
                    Freischalten
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-md border border-success/40 bg-success/10 p-3 text-sm">
                <CheckCircle2 className="h-4 w-4 text-success" />
                Import freigeschaltet.
              </div>

              <div className="space-y-2">
                <Label>Modus</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <label
                    className={`flex flex-1 cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${
                      mode === "merge"
                        ? "border-primary bg-primary/5"
                        : "border-border"
                    }`}
                  >
                    <input
                      type="radio"
                      checked={mode === "merge"}
                      onChange={() => setMode("merge")}
                      className="mt-0.5"
                    />
                    <span>
                      <b>Zusammenführen</b> (empfohlen) – vorhandene Datensätze mit
                      gleicher ID werden aktualisiert, neue ergänzt.
                    </span>
                  </label>
                  <label
                    className={`flex flex-1 cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${
                      mode === "replace"
                        ? "border-destructive bg-destructive/5"
                        : "border-border"
                    }`}
                  >
                    <input
                      type="radio"
                      checked={mode === "replace"}
                      onChange={() => setMode("replace")}
                      className="mt-0.5"
                    />
                    <span>
                      <b>Komplett ersetzen</b> – ALLE bestehenden Daten in diesem
                      Projekt werden zuerst gelöscht.
                    </span>
                  </label>
                </div>
              </div>

              {mode === "replace" && (
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                  <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />
                  Achtung: Im Ersetz-Modus werden alle aktuellen Daten unwiderruflich
                  gelöscht und durch die JSON-Datei ersetzt.
                </div>
              )}

              <div>
                <Label htmlFor="file">JSON-Datei auswählen</Label>
                <Input
                  id="file"
                  type="file"
                  accept="application/json,.json"
                  disabled={importing}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImport(f);
                    e.target.value = "";
                  }}
                  className="mt-1 h-12"
                />
              </div>

              {progress.length > 0 && (
                <div className="rounded-md border bg-muted/40 p-3 text-xs font-mono max-h-64 overflow-auto whitespace-pre-wrap">
                  {progress.join("\n")}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
