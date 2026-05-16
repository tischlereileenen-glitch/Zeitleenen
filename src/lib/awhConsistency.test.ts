import { describe, expect, it } from "vitest";
import { aggregateAwhByDay, getAwhProjectIds } from "./awhAggregation";
import { findYearTableIntegrityMismatches } from "./yearTableIntegrity";
import { displayHours, sumHours, isAwhProject } from "./awh";

// Integrationstest: AWH-Konsistenz zwischen Tagestabelle (Monat) und Jahrestabelle.
//
// Hintergrund: AWH ("Abwesenheit") ist ein normaler time_entries-Datensatz mit
// negativ gespeicherten Stunden. Beide Sichten MÜSSEN aus derselben Quelle die
// identischen AWH-Stunden pro Tag ableiten — sonst verschwindet AWH wieder
// (z.B. am 28.04.) aus der Jahresübersicht.
//
// WICHTIG / NICHT ENTFERNEN: Dieser Test ist die Schutzschicht gegen
// versehentliches Herausfiltern von AWH bei Refactorings.

type Entry = {
  id: string;
  date: string;
  hours: number;
  project_id: string;
};

type Project = { id: string; projektnummer: string };

const projects: Project[] = [
  { id: "p-awh", projektnummer: "AWH" },
  { id: "p-work", projektnummer: "2025-01" },
];

// Simuliert die Jahrestabellen-Zeilen-Konstruktion: jeder time_entries-
// Datensatz wird zu genau einer Zeile (entry pro Tag), inkl. AWH.
function buildYearTableRows(entries: Entry[]) {
  return entries.map((e) => ({ iso: e.date, entry: e }));
}

// Aggregiert AWH-Stunden aus den Jahrestabellen-Zeilen — exakt wie es die
// UI tun würde, wenn sie pro Tag die AWH-Zeilen aufsummiert.
function aggregateAwhFromYearRows(
  rows: ReturnType<typeof buildYearTableRows>,
  projectsList: Project[],
): Record<string, number> {
  const awhIds = getAwhProjectIds(projectsList);
  const map: Record<string, number> = {};
  for (const r of rows) {
    if (!r.entry) continue;
    if (!awhIds.has(r.entry.project_id)) continue;
    map[r.iso] = (map[r.iso] ?? 0) + Math.abs(Number(r.entry.hours));
  }
  return map;
}

describe("AWH Integration: Tagestabelle ↔ Jahrestabelle", () => {
  const entries: Entry[] = [
    { id: "e1", date: "2026-04-27", hours: 8, project_id: "p-work" },
    { id: "e2", date: "2026-04-28", hours: 3.5, project_id: "p-work" },
    { id: "e3", date: "2026-04-28", hours: -4, project_id: "p-awh" },
    { id: "e4", date: "2026-04-29", hours: -8, project_id: "p-awh" },
    { id: "e5", date: "2026-04-30", hours: -2, project_id: "p-awh" },
    { id: "e6", date: "2026-04-30", hours: -2, project_id: "p-awh" },
  ];

  it("liefert für jeden Tag identische AWH-Stunden in Tages- und Jahrestabelle", () => {
    const tages = aggregateAwhByDay(entries, projects);
    const jahresRows = buildYearTableRows(entries);
    const jahres = aggregateAwhFromYearRows(jahresRows, projects);

    // Erwartete Werte (immer positiv aggregiert):
    expect(tages).toEqual({
      "2026-04-28": 4,
      "2026-04-29": 8,
      "2026-04-30": 4,
    });
    // Beide Sichten müssen exakt übereinstimmen.
    expect(jahres).toEqual(tages);
  });

  it("schlägt fehl, wenn die Jahrestabelle AWH-Einträge herausfiltert", () => {
    // Simuliere einen Bug: die Jahrestabelle entfernt AWH am 28.04.
    const buggyRows = buildYearTableRows(entries).filter(
      (r) => !(r.iso === "2026-04-28" && r.entry?.project_id === "p-awh"),
    );
    const tages = aggregateAwhByDay(entries, projects);
    const jahres = aggregateAwhFromYearRows(buggyRows, projects);

    expect(jahres).not.toEqual(tages);

    // Auch die Daten-Integritäts-Prüfung der Jahrestabelle muss anschlagen.
    const mismatches = findYearTableIntegrityMismatches(entries, buggyRows);
    expect(mismatches.some((m) => m.date === "2026-04-28")).toBe(true);
  });

  it("behandelt Tage ohne AWH konsistent (kein Eintrag in der Map)", () => {
    const onlyWork: Entry[] = [
      { id: "w1", date: "2026-05-01", hours: 8, project_id: "p-work" },
    ];
    const tages = aggregateAwhByDay(onlyWork, projects);
    const jahres = aggregateAwhFromYearRows(buildYearTableRows(onlyWork), projects);
    expect(tages).toEqual({});
    expect(jahres).toEqual({});
  });

  it("GOLDENE REGEL: AWH bleibt sichtbar, zählt aber 0 in jeder Gesamtsumme", () => {
    // Beispiel User-Vorgabe:
    //   Projekt A: 4,00 h | Projekt B: 3,50 h | Abwesenheit: 1,00 h
    //   Liste zeigt 3 Zeilen, Gesamtsumme = 7,50 h
    const sample = [
      { id: "a", date: "2026-04-28", hours: 4, project_id: "p-work" },
      { id: "b", date: "2026-04-28", hours: 3.5, project_id: "p-work" },
      { id: "c", date: "2026-04-28", hours: -1, project_id: "p-awh" }, // AWH negativ in DB
    ];
    const projById = new Map(projects.map((p) => [p.id, p]));

    // Sichtbarkeit: alle Zeilen bleiben, AWH wird positiv (1.00) angezeigt.
    const visibleRows = sample.map((e) => ({
      ...e,
      shown: displayHours(e.hours),
    }));
    expect(visibleRows.length).toBe(3);
    expect(visibleRows[2].shown).toBe(1);

    // Berechnung: AWH zählt 0 → Summe = 7.5
    const total = sample.reduce(
      (s, e) => s + sumHours(e.hours, isAwhProject(projById.get(e.project_id))),
      0,
    );
    expect(total).toBe(7.5);

    // Fallback ohne Flag (negative Werte werden 0):
    const totalFallback = sample.reduce((s, e) => s + sumHours(e.hours), 0);
    expect(totalFallback).toBe(7.5);
  });

  it("AWH-Tageszeilen bleiben in der Jahrestabelle erhalten (Sichtbarkeit nicht antasten)", () => {
    // Auch wenn AWH zur Summe 0 beiträgt, müssen die Zeilen vorhanden sein.
    const dayEntries = entries.filter((e) => e.date === "2026-04-28");
    const rows = buildYearTableRows(dayEntries);
    expect(rows.length).toBe(dayEntries.length); // 2 Zeilen (Arbeit + AWH)
    expect(rows.some((r) => r.entry.project_id === "p-awh")).toBe(true);
  });
});
