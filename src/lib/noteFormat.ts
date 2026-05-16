import {
  cleanMaterialUnitValue,
  DEFAULT_MATERIAL_UNIT,
  DEFAULT_MATERIAL_UNITS,
  type MaterialUnit,
} from "@/lib/materialUnits";

/**
 * Hilfsfunktionen, um Notizen, die als strukturierte Materialliste gespeichert
 * sind, wieder lesbar zu machen. Format kommt aus NoteBoard.tsx.
 */
const MARKER = "##MATLIST##";

export type MaterialRow = {
  /** Hauptposition (z.B. "1" für „Schrank 1") */
  pos: number;
  /** Unterposition (z.B. 1 → 1.1, 2 → 1.2). 0/undefined = keine Unterpos. */
  subPos?: number;
  teil: string;
  stueck: string;
  /** Einheit für die Menge: "Stk" (Default), "m", "m²", "lfm", "kg" usw. */
  einheit?: string;
  laenge: string;
  breite: string;
  dicke: string;
  /** Zuschnitt-Länge (optional, für Werkstatt-Holzliste) */
  zLaenge?: string;
  /** Zuschnitt-Breite (optional, für Werkstatt-Holzliste) */
  zBreite?: string;
  /** Häkchen für „Zuschnittmaß berechnen (Länge+8 / Breite+8)" */
  zCheck?: boolean;
  bemerkung: string;
  /** Zuschnitt erledigt */
  cut?: boolean;
  /** Kantenbearbeitung erledigt */
  edge?: boolean;
  /** CNC-Bearbeitung erledigt */
  cnc?: boolean;
  /** Zusammenbau erledigt */
  assembly?: boolean;
};

/** Reihenfolge & Anzeige der Bearbeitungs-Stages pro Werkstück */
export const STAGE_KEYS = ["cut", "edge", "cnc", "assembly"] as const;
export type StageKey = typeof STAGE_KEYS[number];
export const STAGE_LABEL: Record<StageKey, string> = {
  cut: "ZS",
  edge: "KA",
  cnc: "CNC",
  assembly: "ZB",
};
export const STAGE_TITLE: Record<StageKey, string> = {
  cut: "Zuschnitt",
  edge: "Kantenbearbeitung",
  cnc: "CNC-Bearbeitung",
  assembly: "Zusammenbau",
};

/** Verfügbare Standard-Einheiten für die Menge in der Holzliste. */
export const UNIT_OPTIONS = DEFAULT_MATERIAL_UNITS.map((u) => u.value);
export const DEFAULT_UNIT = DEFAULT_MATERIAL_UNIT;
export type UnitOption = string;

/** Vollname pro Standard-Einheit (für Tooltip/Title in der Auswahl). */
export const UNIT_LABEL: Record<string, string> = Object.fromEntries(
  DEFAULT_MATERIAL_UNITS.map((u: MaterialUnit) => [u.value, u.label]),
);

export type ParsedNote = {
  rows: MaterialRow[];
  extra: string;
  /** true = es wurde strukturiert gespeichert (auch wenn rows leer) */
  structured: boolean;
};

/** Anzeige-Label für Position, z.B. "1" oder "1.2" */
export function posLabel(r: { pos: number; subPos?: number }): string {
  if (r.subPos && r.subPos > 0) return `${r.pos}.${r.subPos}`;
  return String(r.pos);
}

export function parseNote(value: string | null | undefined): ParsedNote {
  if (!value) return { rows: [], extra: "", structured: false };
  if (!value.startsWith(MARKER)) {
    return { rows: [], extra: value, structured: false };
  }
  try {
    const data = JSON.parse(value.slice(MARKER.length));
    return {
      rows: Array.isArray(data?.rows)
        ? data.rows.map((r: any, i: number) => ({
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
          }))
        : [],
      extra: String(data?.extra ?? ""),
      structured: true,
    };
  } catch {
    return { rows: [], extra: value, structured: false };
  }
}

/**
 * Schreibt eine ParsedNote zurück in den serialisierten String. Leere Listen
 * mit leerem Extra werden zu null serialisiert (entspricht „keine Notiz").
 */
export function serializeNote(p: { rows: MaterialRow[]; extra?: string }): string | null {
  const rows = p.rows.map((r) => ({
    pos: r.pos,
    subPos: r.subPos && r.subPos > 0 ? r.subPos : undefined,
    teil: r.teil,
    stueck: r.stueck,
    einheit: cleanMaterialUnitValue(r.einheit, DEFAULT_MATERIAL_UNITS) !== DEFAULT_UNIT ? cleanMaterialUnitValue(r.einheit, DEFAULT_MATERIAL_UNITS) : undefined,
    laenge: r.laenge,
    breite: r.breite,
    dicke: r.dicke,
    zLaenge: r.zLaenge && r.zLaenge.trim() ? r.zLaenge : undefined,
    zBreite: r.zBreite && r.zBreite.trim() ? r.zBreite : undefined,
    zCheck: r.zCheck ? true : undefined,
    bemerkung: r.bemerkung,
    cut: r.cut ? true : undefined,
    edge: r.edge ? true : undefined,
    cnc: r.cnc ? true : undefined,
    assembly: r.assembly ? true : undefined,
  }));
  const extra = (p.extra ?? "").trim();
  if (rows.length === 0 && !extra) return null;
  return MARKER + JSON.stringify({ rows, extra });
}

/** Einzeilige Zusammenfassung – nützlich für Listen / Tabellenzellen / CSV. */
export function noteToText(value: string | null | undefined): string {
  const p = parseNote(value);
  const parts: string[] = [];
  for (const r of p.rows) {
    const dims = [r.laenge, r.breite, r.dicke].filter(Boolean).join("×");
    const unit = r.einheit && r.einheit.trim() ? r.einheit : DEFAULT_UNIT;
    const head =
      `${posLabel(r)}.` +
      (r.teil ? ` ${r.teil}` : "") +
      ` ${r.stueck || "?"} ${unit}` +
      (dims ? ` ${dims}` : "");
    parts.push(r.bemerkung ? `${head} (${r.bemerkung})` : head);
  }
  if (p.extra.trim()) parts.push(p.extra.replace(/\n+/g, " · "));
  return parts.join(" · ");
}
