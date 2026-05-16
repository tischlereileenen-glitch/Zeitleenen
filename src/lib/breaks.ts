/**
 * Pausen-Verwaltung gemäß ArbZG §4 / §16:
 *
 * - Globale Standard-Pausen werden in `break_settings` gepflegt
 *   (z.B. "Pause 10:00–10:30").
 * - Pro Mitarbeiter und Tag kann eine Pause via `break_overrides`
 *   abgewichen werden:
 *     - skipped=true     → an dem Tag NICHT genommen
 *     - start/end gesetzt → abweichende Uhrzeit
 *     - sonst             → Standardzeiten gelten
 *
 * Pausen zählen NICHT als bezahlte Arbeitszeit und gehen daher
 * NICHT ins Stunden-Total (`time_entries.hours`) ein. Sie dienen
 * ausschließlich der gesetzlich vorgeschriebenen Dokumentation.
 */

export type BreakSetting = {
  id: string;
  label: string;
  start_time: string; // "HH:MM" oder "HH:MM:SS"
  end_time: string;
  sort_order: number;
  active: boolean;
};

export type BreakOverride = {
  id: string;
  employee_id: string;
  date: string; // "YYYY-MM-DD"
  break_setting_id: string;
  skipped: boolean;
  start_time: string | null;
  end_time: string | null;
  note: string | null;
};

/** Effektive Pause für einen Tag — nach Anwendung eines möglichen Overrides. */
export type EffectiveBreak = {
  setting: BreakSetting;
  override: BreakOverride | null;
  skipped: boolean;
  startTime: string; // "HH:MM"
  endTime: string;   // "HH:MM"
  durationMinutes: number;
  note: string | null;
};

/** "HH:MM" oder "HH:MM:SS" → Minuten seit 00:00. */
export function timeToMinutes(t: string): number {
  const [hh = "0", mm = "0"] = t.split(":");
  return parseInt(hh, 10) * 60 + parseInt(mm, 10);
}

/** Minuten → "HH:MM". */
export function minutesToTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Normalisiert beliebigen Time-String auf "HH:MM". */
export function normalizeTime(t: string): string {
  return minutesToTime(timeToMinutes(t));
}

/** Dauer in Minuten zwischen zwei "HH:MM"-Strings. */
export function diffMinutes(start: string, end: string): number {
  return Math.max(0, timeToMinutes(end) - timeToMinutes(start));
}

/**
 * Liefert für genau einen Tag die effektiven Pausen,
 * indem aktive Standard-Pausen mit ggf. vorhandenen Overrides
 * verschmolzen werden.
 */
export function buildEffectiveBreaks(
  settings: BreakSetting[],
  overridesForDay: BreakOverride[],
): EffectiveBreak[] {
  const overrideBySettingId = new Map<string, BreakOverride>();
  overridesForDay.forEach((o) => overrideBySettingId.set(o.break_setting_id, o));

  return settings
    .filter((s) => s.active)
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => {
      const ov = overrideBySettingId.get(s.id) ?? null;
      const skipped = ov?.skipped ?? false;
      const startTime = normalizeTime(ov?.start_time ?? s.start_time);
      const endTime = normalizeTime(ov?.end_time ?? s.end_time);
      return {
        setting: s,
        override: ov,
        skipped,
        startTime,
        endTime,
        durationMinutes: skipped ? 0 : diffMinutes(startTime, endTime),
        note: ov?.note ?? null,
      };
    });
}

/** Summe der nicht übersprungenen Pausen-Minuten. */
export function totalBreakMinutes(effective: EffectiveBreak[]): number {
  return effective.reduce((s, b) => s + (b.skipped ? 0 : b.durationMinutes), 0);
}

/**
 * Soll an einem Tag überhaupt eine Pause angezeigt werden?
 * Regel: nur wenn an dem Tag Arbeitsstunden erfasst sind UND
 * kein ganzer Feiertag UND keine ganztägige Abwesenheit
 * (Urlaub, Krank, Sonderurlaub, Schule, Unbezahlt).
 */
export function shouldShowBreaksForDay(opts: {
  hasWorkEntries: boolean;
  isFullHoliday: boolean;
  fullDayAbsence: boolean;
}): boolean {
  if (!opts.hasWorkEntries) return false;
  if (opts.isFullHoliday) return false;
  if (opts.fullDayAbsence) return false;
  return true;
}
