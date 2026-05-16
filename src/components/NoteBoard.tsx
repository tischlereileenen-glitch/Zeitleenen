import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, X, Pencil, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { rememberTeil, suggestTeile } from "@/lib/teileMemory";
import { posLabel, type MaterialRow } from "@/lib/noteFormat";
import {
  cleanMaterialUnitValue,
  DEFAULT_MATERIAL_UNIT,
  DEFAULT_MATERIAL_UNITS,
  loadMaterialUnits,
  materialUnitOptionText,
  materialUnitTitle,
  type MaterialUnit,
} from "@/lib/materialUnits";

const DEFAULT_UNIT = DEFAULT_MATERIAL_UNIT;

type NoteData = { rows: MaterialRow[] };

type Props = {
  value: string;
  onChange: (next: string) => void;
  /** wird ignoriert, nur für API-Kompatibilität */
  suggestions?: { id: string; label: string }[];
  placeholder?: string;
  className?: string;
};

const MARKER = "##MATLIST##";

function parseValue(value: string): NoteData {
  if (!value || !value.startsWith(MARKER)) return { rows: [] };
  try {
    const data = JSON.parse(value.slice(MARKER.length));
    if (data && Array.isArray(data.rows)) {
      return {
        rows: data.rows.map((r: any, i: number) => ({
          pos: Number(r.pos ?? i + 1) || i + 1,
          subPos:
            r.subPos !== undefined && r.subPos !== null && r.subPos !== ""
              ? Number(r.subPos) || 0
              : 0,
          teil: String(r.teil ?? ""),
          stueck: String(r.stueck ?? ""),
          einheit: cleanMaterialUnitValue(r.einheit, DEFAULT_MATERIAL_UNITS),
          laenge: String(r.laenge ?? ""),
          breite: String(r.breite ?? ""),
          dicke: String(r.dicke ?? ""),
          zLaenge: String(r.zLaenge ?? ""),
          zBreite: String(r.zBreite ?? ""),
          zCheck: !!r.zCheck,
          bemerkung: String(r.bemerkung ?? ""),
          cut: !!r.cut,
          edge: !!r.edge,
          cnc: !!r.cnc,
          assembly: !!r.assembly,
        })),
      };
    }
  } catch {
    /* ignore */
  }
  return { rows: [] };
}

/**
 * Berechnet Maß + 8 (Zuschnittzugabe). Akzeptiert "1200", "1200,5", "1.200,5".
 * Gibt formatierten String mit Komma als Dezimaltrenner zurück, oder undefined.
 */
function addEightMeasure(value: string): string | undefined {
  const cleaned = (value ?? "").trim().replace(/\./g, "").replace(",", ".");
  const n = parseFloat(cleaned);
  if (!Number.isFinite(n)) return undefined;
  const r = n + 8;
  return Number.isInteger(r) ? String(r) : String(r).replace(".", ",");
}

function serialize(data: NoteData): string {
  if (data.rows.length === 0) return "";
  const rows = data.rows.map((r) => {
    // Wenn Häkchen gesetzt → Z-Maße automatisch aus L/B + 8 berechnen,
    // damit die Werkstatt-Holzliste die Werte direkt sieht.
    const zL = r.zCheck ? addEightMeasure(r.laenge) : (r.zLaenge && r.zLaenge.trim() ? r.zLaenge : undefined);
    const zB = r.zCheck ? addEightMeasure(r.breite) : (r.zBreite && r.zBreite.trim() ? r.zBreite : undefined);
    return {
      pos: r.pos,
      subPos: r.subPos && r.subPos > 0 ? r.subPos : undefined,
      teil: r.teil,
      stueck: r.stueck,
      einheit: cleanMaterialUnitValue(r.einheit, DEFAULT_MATERIAL_UNITS) !== DEFAULT_UNIT ? cleanMaterialUnitValue(r.einheit, DEFAULT_MATERIAL_UNITS) : undefined,
      laenge: r.laenge,
      breite: r.breite,
      dicke: r.dicke,
      zLaenge: zL,
      zBreite: zB,
      zCheck: r.zCheck ? true : undefined,
      bemerkung: r.bemerkung,
      cut: r.cut ? true : undefined,
      edge: r.edge ? true : undefined,
      cnc: r.cnc ? true : undefined,
      assembly: r.assembly ? true : undefined,
    };
  });
  return MARKER + JSON.stringify({ rows });
}

/** Sortiert Zeilen nach Pos, dann SubPos */
function sortRows(rows: MaterialRow[]): MaterialRow[] {
  return [...rows].sort(
    (a, b) => a.pos - b.pos || (a.subPos ?? 0) - (b.subPos ?? 0),
  );
}

const emptyRow = (pos: number, subPos = 0): MaterialRow => ({
  pos, subPos, teil: "", stueck: "", einheit: DEFAULT_UNIT,
  laenge: "", breite: "", dicke: "", bemerkung: "",
});

export default function NoteBoard({ value, onChange, className }: Props) {
  const data = useMemo(() => ({ rows: sortRows(parseValue(value).rows) }), [value]);
  const [units, setUnits] = useState<MaterialUnit[]>(DEFAULT_MATERIAL_UNITS);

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

  // Hauptpositionen, die schon in der Liste vorkommen (für Schnellauswahl)
  const existingMainPositions = useMemo(() => {
    const set = new Set<number>();
    for (const r of data.rows) set.add(r.pos);
    return Array.from(set).sort((a, b) => a - b);
  }, [data.rows]);

  const nextMainPos = (existingMainPositions[existingMainPositions.length - 1] ?? 0) + 1;

  const [draft, setDraft] = useState<MaterialRow>(() => emptyRow(1));
  const [posInput, setPosInput] = useState<string>("1");
  const [subPosInput, setSubPosInput] = useState<string>("");
  const [teilFocus, setTeilFocus] = useState(false);
  const blurTimer = useRef<number | null>(null);

  // Bearbeitungs-State: welche Zeile (key=pos.subPos) wird gerade editiert
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editRow, setEditRow] = useState<MaterialRow | null>(null);
  const [editPosInput, setEditPosInput] = useState("");
  const [editSubPosInput, setEditSubPosInput] = useState("");

  const teilSuggestions = useMemo(
    () => (teilFocus ? suggestTeile(draft.teil, 8) : []),
    [teilFocus, draft.teil],
  );

  const rowKey = (r: MaterialRow) => `${r.pos}.${r.subPos ?? 0}`;

  const addRow = () => {
    const hasContent =
      draft.teil.trim() || draft.stueck.trim() || draft.laenge.trim() ||
      draft.breite.trim() || draft.dicke.trim() || draft.bemerkung.trim();
    if (!hasContent) return;
    const pos = Math.max(1, parseInt(posInput, 10) || nextMainPos);
    const sp = parseInt(subPosInput, 10);
    const subPos = Number.isFinite(sp) && sp > 0 ? sp : 0;
    if (draft.teil.trim()) rememberTeil(draft.teil);
    const row: MaterialRow = { ...draft, pos, subPos };
    const newRows = sortRows([...data.rows, row]);
    onChange(serialize({ rows: newRows }));
    // Vorbelegung nach dem Hinzufügen:
    // - Hatte die Zeile eine Unterposition (z.B. 1.1) → nächste freie Unterpos. (1.2) vorschlagen.
    // - Sonst (reine Hauptpos.):
    //     • autoNextMainPos=true (Holzliste) → automatisch zur nächsten Hauptpos. springen
    //     • autoNextMainPos=false (Materialliste) → bei der gleichen Hauptpos. bleiben
    let nextPos = pos;
    let nextSubInput = "";
    if (subPos > 0) {
      const usedSubs = newRows
        .filter((r) => r.pos === pos)
        .map((r) => r.subPos ?? 0);
      const maxSub = Math.max(0, ...usedSubs);
      nextSubInput = String(maxSub + 1);
    } else {
      const usedMains = newRows.map((r) => r.pos);
      nextPos = Math.max(0, ...usedMains) + 1;
    }
    setDraft(emptyRow(nextPos, 0));
    setPosInput(String(nextPos));
    setSubPosInput(nextSubInput);
  };

  const pickTeil = (label: string) => {
    setDraft((d) => ({ ...d, teil: label }));
    setTeilFocus(false);
  };

  const removeRow = (r: MaterialRow) => {
    const filtered = data.rows.filter((x) => rowKey(x) !== rowKey(r));
    onChange(serialize({ rows: filtered }));
    if (editKey === rowKey(r)) {
      setEditKey(null);
      setEditRow(null);
    }
  };

  const startEdit = (r: MaterialRow) => {
    setEditKey(rowKey(r));
    setEditRow({ ...r });
    setEditPosInput(String(r.pos));
    setEditSubPosInput(r.subPos && r.subPos > 0 ? String(r.subPos) : "");
  };

  const cancelEdit = () => {
    setEditKey(null);
    setEditRow(null);
  };

  const saveEdit = () => {
    if (!editRow || editKey === null) return;
    if (editRow.teil.trim()) rememberTeil(editRow.teil);
    const newPos = Math.max(1, parseInt(editPosInput, 10) || editRow.pos);
    const sp = parseInt(editSubPosInput, 10);
    const newSub = Number.isFinite(sp) && sp > 0 ? sp : 0;
    const updated = data.rows.map((r) =>
      rowKey(r) === editKey ? { ...editRow, pos: newPos, subPos: newSub } : r,
    );
    onChange(serialize({ rows: sortRows(updated) }));
    setEditKey(null);
    setEditRow(null);
  };

  // Spalten: Pos | UPos | Bezeichnung | Menge | Einh | L | B | D | ☑ | Aktionen
  // Responsive: Bezeichnung nimmt verfügbaren Platz, Zahlen-Spalten kompakt mit Mindestbreite.
  const cols =
    "grid-cols-[26px_28px_minmax(0,1.3fr)_32px_44px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_22px_44px] " +
    "sm:grid-cols-[30px_34px_minmax(0,1.4fr)_36px_50px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_24px_50px]";

  /** Häkchen für „Zuschnittmaß berechnen" einer bestehenden Zeile umschalten */
  const toggleZCheck = (r: MaterialRow, next: boolean) => {
    const updated = data.rows.map((x) =>
      rowKey(x) === rowKey(r) ? { ...x, zCheck: next } : x,
    );
    onChange(serialize({ rows: updated }));
  };

  return (
    <div className={cn("space-y-2", className)}>
      <div className="overflow-hidden rounded-md border border-primary/30 bg-card shadow-soft">
        <div
          className={cn(
            "holzlisten-table-header grid h-12 items-center gap-1 rounded-t-md px-2 text-sm",
            cols,
          )}
        >
          <div className="text-center">Pos</div>
          <div className="pl-2 text-center">UP</div>
          <div className="text-center">Bez.</div>
          <div className="text-center">Me.</div>
          <div className="text-center">Einh.</div>
          <div className="text-center">Länge</div>
          <div className="text-center">Breite</div>
          <div className="text-center">Dicke</div>
          <div aria-hidden="true" />
          <div aria-hidden="true" />
        </div>

        {/* Bestehende Zeilen */}
        {data.rows.map((r) => {
          const k = rowKey(r);
          const isEditing = editKey === k && editRow;
          if (isEditing) {
            return (
              <div
                key={k}
                className={cn(
                  "grid items-center gap-1 border-b border-primary/15 bg-primary/5 px-2 py-1.5 text-sm",
                  cols,
                )}
              >
                <Input
                  value={editPosInput}
                  onChange={(e) => setEditPosInput(e.target.value.replace(/[^0-9]/g, ""))}
                  inputMode="numeric"
                  className="h-9 px-1 text-center text-sm"
                />
                <Input
                  value={editSubPosInput}
                  onChange={(e) => setEditSubPosInput(e.target.value.replace(/[^0-9]/g, ""))}
                  inputMode="numeric"
                  placeholder="–"
                  className="h-9 px-1 text-center text-sm"
                />
                <Input
                  value={editRow!.teil}
                  onChange={(e) => setEditRow({ ...editRow!, teil: e.target.value })}
                  className="h-9 px-2 text-sm"
                  autoComplete="off"
                />
                <Input
                  value={editRow!.stueck}
                  onChange={(e) => setEditRow({ ...editRow!, stueck: e.target.value })}
                  inputMode="numeric"
                  className="h-9 px-1 text-center text-sm"
                />
                <select
                  value={editRow!.einheit ?? DEFAULT_UNIT}
                  onChange={(e) => setEditRow({ ...editRow!, einheit: e.target.value })}
                  className="h-9 w-full rounded-md border border-input bg-background px-1 text-center text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  aria-label="Einheit"
                  title={materialUnitTitle(units, editRow!.einheit ?? DEFAULT_UNIT)}
                >
                  {units.map((u) => (
                    <option key={u.value} value={u.value}>
                      {materialUnitOptionText(u)}
                    </option>
                  ))}
                </select>
                <Input
                  value={editRow!.laenge}
                  onChange={(e) => setEditRow({ ...editRow!, laenge: e.target.value })}
                  inputMode="decimal"
                  className="h-9 px-1 text-center text-sm"
                />
                <Input
                  value={editRow!.breite}
                  onChange={(e) => setEditRow({ ...editRow!, breite: e.target.value })}
                  inputMode="decimal"
                  className="h-9 px-1 text-center text-sm"
                />
                <Input
                  value={editRow!.dicke}
                  onChange={(e) => setEditRow({ ...editRow!, dicke: e.target.value })}
                  inputMode="decimal"
                  className="h-9 px-1 text-center text-sm"
                />
                <div className="flex items-center justify-center">
                  <Checkbox
                    checked={!!editRow!.zCheck}
                    onCheckedChange={(v) => setEditRow({ ...editRow!, zCheck: v === true })}
                    className="h-3.5 w-3.5"
                    aria-label="Zuschnittmaß berechnen"
                  />
                </div>
                <div className="flex items-center justify-end gap-0.5">
                  <button
                    type="button"
                    onClick={saveEdit}
                    className="rounded p-1 text-primary hover:bg-primary/15"
                    aria-label="Speichern"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    className="rounded p-1 text-muted-foreground hover:bg-background/40"
                    aria-label="Abbrechen"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="col-span-10 pt-1">
                  <Input
                    value={editRow!.bemerkung}
                    onChange={(e) => setEditRow({ ...editRow!, bemerkung: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        saveEdit();
                      }
                    }}
                    placeholder="Bemerkung zur Position (optional)"
                    className="h-9 text-sm"
                  />
                </div>
              </div>
            );
          }

          return (
            <div
              key={k}
              className={cn("grid items-center gap-1 border-b border-primary/15 px-2 py-1 text-sm", cols)}
            >
              <div className="text-center text-xs font-bold text-primary">{r.pos}</div>
              <div className="pl-2 text-center text-xs font-bold text-primary/70">
                {r.subPos && r.subPos > 0 ? `.${r.subPos}` : ""}
              </div>
              <div className="break-words font-medium leading-snug" title={r.teil}>{r.teil || "–"}</div>
              <div className="text-center font-medium">{r.stueck || "–"}</div>
              <div className="text-center text-xs text-muted-foreground">
                {cleanMaterialUnitValue(r.einheit, units)}
              </div>
              <div className="text-center">{r.laenge || "–"}</div>
              <div className="text-center">{r.breite || "–"}</div>
              <div className="text-center">{r.dicke || "–"}</div>
              <div className="flex items-center justify-center">
                <Checkbox
                  checked={!!r.zCheck}
                  onCheckedChange={(v) => toggleZCheck(r, v === true)}
                  className="h-3.5 w-3.5"
                  aria-label={`Zuschnittmaß für Pos. ${posLabel(r)} berechnen`}
                />
              </div>
              <div className="flex items-center justify-end gap-0.5">
                <button
                  type="button"
                  onClick={() => startEdit(r)}
                  className="rounded p-1 text-muted-foreground/70 hover:bg-background/40 hover:text-primary"
                  aria-label={`Position ${posLabel(r)} bearbeiten`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeRow(r)}
                  className="rounded p-1 text-muted-foreground/70 hover:bg-background/40 hover:text-destructive"
                  aria-label={`Position ${posLabel(r)} entfernen`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {r.bemerkung && (
                <div className="col-span-10 -mt-0.5 pl-12 text-xs italic text-muted-foreground">
                  ↳ {r.bemerkung}
                </div>
              )}
            </div>
          );
        })}

        {/* Eingabezeile */}
        <div className={cn("grid items-center gap-1 border-t border-primary/20 bg-muted/30 px-2 py-2", cols)}>
          <Input
            value={posInput}
            onChange={(e) => setPosInput(e.target.value.replace(/[^0-9]/g, ""))}
            inputMode="numeric"
            placeholder={String(nextMainPos)}
            className="h-9 px-1 text-center text-sm font-bold text-primary"
            aria-label="Hauptposition"
          />
          <Input
            value={subPosInput}
            onChange={(e) => setSubPosInput(e.target.value.replace(/[^0-9]/g, ""))}
            inputMode="numeric"
            placeholder="–"
            className="h-9 px-1 text-center text-sm text-primary/70"
            aria-label="Unterposition (optional)"
          />
          <div className="relative">
            <Input
              value={draft.teil}
              onChange={(e) => setDraft({ ...draft, teil: e.target.value })}
              onFocus={() => {
                if (blurTimer.current) window.clearTimeout(blurTimer.current);
                setTeilFocus(true);
              }}
              onBlur={() => {
                blurTimer.current = window.setTimeout(() => setTeilFocus(false), 120);
              }}
              placeholder="z.B. Bein"
              className="h-9 px-2 text-sm"
              autoComplete="off"
            />
            {teilSuggestions.length > 0 && (
              <ul className="absolute left-0 top-[calc(100%+2px)] z-50 max-h-56 w-max min-w-full overflow-auto rounded-md border border-border bg-popover py-1 text-sm shadow-elevated">
                {teilSuggestions.map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pickTeil(s);
                      }}
                      className="block w-full px-3 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
                    >
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Input
            value={draft.stueck}
            onChange={(e) => setDraft({ ...draft, stueck: e.target.value })}
            inputMode="numeric"
            placeholder="0"
            className="h-9 px-1 text-center text-sm"
          />
          <select
            value={draft.einheit ?? DEFAULT_UNIT}
            onChange={(e) => setDraft({ ...draft, einheit: e.target.value })}
            className="h-9 w-full rounded-md border border-input bg-background px-1 text-center text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            aria-label="Einheit"
            title={materialUnitTitle(units, draft.einheit ?? DEFAULT_UNIT)}
          >
            {units.map((u) => (
              <option key={u.value} value={u.value}>
                {materialUnitOptionText(u)}
              </option>
            ))}
          </select>
          <Input
            value={draft.laenge}
            onChange={(e) => setDraft({ ...draft, laenge: e.target.value })}
            inputMode="decimal"
            placeholder="mm"
            className="h-9 px-1 text-center text-sm"
          />
          <Input
            value={draft.breite}
            onChange={(e) => setDraft({ ...draft, breite: e.target.value })}
            inputMode="decimal"
            placeholder="mm"
            className="h-9 px-1 text-center text-sm"
          />
          <Input
            value={draft.dicke}
            onChange={(e) => setDraft({ ...draft, dicke: e.target.value })}
            inputMode="decimal"
            placeholder="mm"
            className="h-9 px-1 text-center text-sm"
          />
          <div className="flex items-center justify-center">
            <Checkbox
              checked={!!draft.zCheck}
              onCheckedChange={(v) => setDraft({ ...draft, zCheck: v === true })}
              className="h-3.5 w-3.5"
              aria-label="Zuschnittmaß berechnen"
            />
          </div>
          <Button
            type="button"
            onClick={addRow}
            className="h-9 w-9 justify-self-end bg-wood p-0 text-primary-foreground"
            aria-label="Position hinzufügen"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>

        {/* Schnellauswahl bestehender Hauptpositionen */}
        {existingMainPositions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 bg-muted/30 px-2 pb-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-foreground">
              zu Pos.:
            </span>
            {existingMainPositions.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPosInput(String(p));
                  // Nächste freie Unterpos für diese Hauptpos vorschlagen
                  const subs = data.rows
                    .filter((r) => r.pos === p)
                    .map((r) => r.subPos ?? 0);
                  const maxSub = Math.max(0, ...subs);
                  setSubPosInput(maxSub > 0 ? String(maxSub + 1) : "1");
                }}
                className={cn(
                  "rounded border px-2 py-1 text-sm font-bold",
                  parseInt(posInput, 10) === p
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground hover:bg-primary/10",
                )}
              >
                {p}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setPosInput(String(nextMainPos));
                setSubPosInput("");
              }}
              className="rounded border border-dashed border-primary/60 px-2 py-1 text-sm font-bold text-foreground hover:bg-primary/10"
            >
              + neue Pos {nextMainPos}
            </button>
          </div>
        )}

        {/* Bemerkung zur aktuellen Zeile */}
        <div className="bg-muted/30 px-2 pb-2">
          <Input
            value={draft.bemerkung}
            onChange={(e) => setDraft({ ...draft, bemerkung: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addRow();
              }
            }}
            placeholder="Bemerkung zur Position (optional)"
            className="h-9 text-sm"
          />
        </div>
      </div>
    </div>
  );
}
