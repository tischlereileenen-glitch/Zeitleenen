/**
 * Merkliste für „Teil"-Bezeichnungen in der Materialliste.
 * - Speichert eindeutige Begriffe + Häufigkeit (count) + letzte Nutzung (lastUsed) im LocalStorage.
 * - Liefert Vorschläge per Präfix-Suche (case-insensitive), sortiert nach Häufigkeit (dann zuletzt benutzt).
 * - Startet mit gängigen Tischler-Begriffen.
 * - Migriert automatisch das alte Format (string[]).
 */
const STORAGE_KEY = "matlist_teile_v2";
const LEGACY_KEY = "matlist_teile_v1";

type TeilEntry = {
  /** Anzeigeform (Original-Schreibweise) */
  label: string;
  /** Wie oft schon benutzt */
  count: number;
  /** Zeitstempel der letzten Nutzung (ms) */
  lastUsed: number;
};

const DEFAULTS = [
  "Bein", "Zarge", "Platte", "Boden", "Deckel", "Rückwand", "Seitenwand",
  "Tür", "Schubladenboden", "Schubladenfront", "Schubladenseite",
  "Front", "Blende", "Sockel", "Leiste", "Friese",
  "Riegel", "Sprosse", "Pfosten", "Fachboden", "Einlegeboden",
  "Korpus", "Streifen", "Kantel", "Brett", "Bohle",
];

function read(): TeilEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        return arr
          .map((x: any): TeilEntry | null => {
            if (!x) return null;
            // Neues Format
            if (typeof x === "object" && typeof x.label === "string") {
              return {
                label: String(x.label),
                count: Number.isFinite(x.count) ? Math.max(0, Number(x.count)) : 0,
                lastUsed: Number.isFinite(x.lastUsed) ? Number(x.lastUsed) : 0,
              };
            }
            // Sicherheitsnetz: String drin
            if (typeof x === "string") {
              return { label: x, count: 0, lastUsed: 0 };
            }
            return null;
          })
          .filter((x): x is TeilEntry => !!x && !!x.label.trim());
      }
    }
    // Migration aus altem Format
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const arr = JSON.parse(legacy);
      if (Array.isArray(arr)) {
        const migrated: TeilEntry[] = arr
          .filter((x) => typeof x === "string")
          .map((label: string) => ({ label, count: 0, lastUsed: 0 }));
        write(migrated);
        return migrated;
      }
    }
  } catch {
    /* ignore */
  }
  return [];
}

function write(items: TeilEntry[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* ignore quota errors */
  }
}

/** Interner Lookup: Map (lowercase → entry), Defaults werden mit count=0/lastUsed=0 ergänzt. */
function buildMap(): Map<string, TeilEntry> {
  const stored = read();
  const map = new Map<string, TeilEntry>();
  // Defaults zuerst (werden ggf. von gespeicherten Werten überschrieben)
  for (const label of DEFAULTS) {
    map.set(label.toLowerCase(), { label, count: 0, lastUsed: 0 });
  }
  for (const e of stored) {
    const k = e.label.trim().toLowerCase();
    if (!k) continue;
    const existing = map.get(k);
    if (existing) {
      // Original-Schreibweise des Defaults beibehalten, aber count/lastUsed aus Storage übernehmen
      map.set(k, { label: existing.label, count: e.count, lastUsed: e.lastUsed });
    } else {
      map.set(k, { label: e.label.trim(), count: e.count, lastUsed: e.lastUsed });
    }
  }
  return map;
}

/**
 * Sortierung: zuerst Häufigkeit (desc), dann zuletzt benutzt (desc), dann alphabetisch.
 */
function sortByUsage(a: TeilEntry, b: TeilEntry): number {
  if (b.count !== a.count) return b.count - a.count;
  if (b.lastUsed !== a.lastUsed) return b.lastUsed - a.lastUsed;
  return a.label.localeCompare(b.label, "de");
}

/** Alle bekannten Teile (Defaults + benutzerdefiniert), eindeutig & nach Nutzung sortiert. */
export function getAllTeile(): string[] {
  return Array.from(buildMap().values()).sort(sortByUsage).map((e) => e.label);
}

/**
 * Neuen Begriff merken bzw. Zähler erhöhen.
 * Wird bei jedem Speichern einer Materialzeile aufgerufen.
 */
export function rememberTeil(value: string) {
  const v = value.trim();
  if (!v) return;
  const map = buildMap();
  const k = v.toLowerCase();
  const existing = map.get(k);
  const next: TeilEntry = existing
    ? { label: existing.label, count: existing.count + 1, lastUsed: Date.now() }
    : { label: v, count: 1, lastUsed: Date.now() };
  map.set(k, next);
  // Defaults mit count=0/lastUsed=0 nicht persistieren — spart Platz.
  const toPersist = Array.from(map.values()).filter(
    (e) => e.count > 0 || e.lastUsed > 0 || !DEFAULTS.some((d) => d.toLowerCase() === e.label.toLowerCase()),
  );
  write(toPersist);
}

/**
 * Vorschläge zu einer (Teil-)Eingabe.
 * Reihenfolge:
 *   1) Präfix-Treffer, sortiert nach Häufigkeit/letzte Nutzung
 *   2) „enthält"-Treffer, sortiert nach Häufigkeit/letzte Nutzung
 * Bei leerer Eingabe → Top-Liste der meistgenutzten Begriffe.
 */
export function suggestTeile(query: string, limit = 8): string[] {
  const q = query.trim().toLowerCase();
  const all = Array.from(buildMap().values());
  if (!q) {
    return all.sort(sortByUsage).slice(0, limit).map((e) => e.label);
  }
  const starts = all
    .filter((e) => e.label.toLowerCase().startsWith(q))
    .sort(sortByUsage);
  const contains = all
    .filter((e) => !e.label.toLowerCase().startsWith(q) && e.label.toLowerCase().includes(q))
    .sort(sortByUsage);
  return [...starts, ...contains].slice(0, limit).map((e) => e.label);
}
