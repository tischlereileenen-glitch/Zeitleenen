import { describe, expect, it } from "vitest";
import { findYearTableIntegrityMismatches } from "./yearTableIntegrity";

describe("Jahrestabelle Daten-Integrität", () => {
  it("verlangt, dass AWH/Abwesenheit als eigener time_entries-Eintrag in den Zeilen bleibt", () => {
    const entries = [
      { id: "work", date: "2026-04-28", hours: 3.5 },
      { id: "awh", date: "2026-04-28", hours: -4 },
    ];

    const rows = [
      { iso: "2026-04-28", entry: entries[0] },
      { iso: "2026-04-28", entry: entries[1] },
    ];

    expect(findYearTableIntegrityMismatches(entries, rows)).toEqual([]);
  });

  it("meldet einen Fehler, wenn AWH am selben Tag aus der Jahrestabelle herausgefiltert wurde", () => {
    const entries = [
      { id: "work", date: "2026-04-28", hours: 3.5 },
      { id: "awh", date: "2026-04-28", hours: -4 },
    ];

    const rows = [
      { iso: "2026-04-28", entry: entries[0] },
    ];

    expect(findYearTableIntegrityMismatches(entries, rows)).toEqual([
      {
        date: "2026-04-28",
        source: { count: 2, total: 7.5 },
        table: { count: 1, total: 3.5 },
      },
    ]);
  });
});