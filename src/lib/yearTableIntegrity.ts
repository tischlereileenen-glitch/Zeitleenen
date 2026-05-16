type EntryLike = {
  id?: string | null;
  date: string;
  hours: number | string;
};

type RowLike<TEntry extends EntryLike = EntryLike> = {
  iso: string;
  entry?: TEntry;
};

export type DayIntegritySummary = {
  count: number;
  total: number;
};

export type YearTableIntegrityMismatch = {
  date: string;
  source: DayIntegritySummary;
  table: DayIntegritySummary;
};

const emptySummary = (): DayIntegritySummary => ({ count: 0, total: 0 });

const addToSummary = (summary: DayIntegritySummary, hours: number | string) => ({
  count: summary.count + 1,
  total: summary.total + Math.abs(Number(hours)),
});

export function summarizeEntriesByDate<TEntry extends EntryLike>(entries: TEntry[]) {
  return entries.reduce<Record<string, DayIntegritySummary>>((acc, entry) => {
    acc[entry.date] = addToSummary(acc[entry.date] ?? emptySummary(), entry.hours);
    return acc;
  }, {});
}

export function summarizeRowsByDate<TEntry extends EntryLike>(rows: RowLike<TEntry>[]) {
  return rows.reduce<Record<string, DayIntegritySummary>>((acc, row) => {
    if (!row.entry) return acc;
    acc[row.iso] = addToSummary(acc[row.iso] ?? emptySummary(), row.entry.hours);
    return acc;
  }, {});
}

export function findYearTableIntegrityMismatches<TEntry extends EntryLike>(
  entries: TEntry[],
  rows: RowLike<TEntry>[],
): YearTableIntegrityMismatch[] {
  const source = summarizeEntriesByDate(entries);
  const table = summarizeRowsByDate(rows);
  const allDates = new Set([...Object.keys(source), ...Object.keys(table)]);

  return [...allDates]
    .sort()
    .flatMap((date) => {
      const sourceDay = source[date] ?? emptySummary();
      const tableDay = table[date] ?? emptySummary();
      const totalDiff = Math.abs(sourceDay.total - tableDay.total);
      if (sourceDay.count === tableDay.count && totalDiff < 0.0001) return [];
      return [{ date, source: sourceDay, table: tableDay }];
    });
}