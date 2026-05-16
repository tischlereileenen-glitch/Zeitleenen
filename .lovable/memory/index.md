# Project Memory

## Core
Tischlerei Leenen Zeiterfassung. PIN-Login (4-stellig, SHA-256), kein Supabase-Auth. Mitarbeiter im LocalStorage als Session.
RLS bewusst offen (USING true) — User-Anforderung: "Alle sehen alles", "Jeder darf Projekte anlegen". Linter-Warns akzeptiert.
Design: warmes Handwerker-Holz, mobile-first, große Touch-Targets (min h-12).
Soll Vollzeit (salary_type='vollzeit'): Mo–Do 8,5h / Fr 6h = 40h/Woche. Skaliert proportional bei abweichenden weekly_hours. Feiertag-Faktor reduziert Soll (1=ganz frei, 0.5=halb).
Soll Monatslohn (salary_type='monatlich', z.B. Minijob/Teilzeit): KEIN festes Tagessoll. Soll = monthly_hours pro Monat. Urlaub/Krank = monthly_hours / arbeitstage_des_monats. Stunden frei pro Tag eintragbar.
Projekte: Nr. beginnt mit 2 Ziffern = Jahr ('25-…' = 2025). Auto-Archivierung beim Stammdaten-Laden, sobald Jahr < aktuelles Jahr (nur Admin, einmal pro Session). Projekt-Auswahl überall via ProjectPicker (Suchfeld + Toggle "Archiv einbeziehen").
AWH-Projekt (projektnummer='AWH', "Abwesenheit"): Tätigkeit automatisch "AB - Abwesenheit", aber Stunden NICHT automatisch füllen. Stunden werden in time_entries.hours weiterhin NEGATIV gespeichert (Helper src/lib/awh.ts: isAwhProject/applyAwhSign – Edit-Dialog zeigt/speichert via Math.abs + applyAwhSign). ANZEIGE überall positiv via Math.abs (Dashboard Tagesnetto + Listenwert, Jahrestabelle dayTotal/yearTotal/monthTotals/Zeilen-Std/CSV). Monatsansicht (src/pages/Monat.tsx) bleibt UNVERÄNDERT als "Single Source of Truth". AWH-Badge im Dashboard bleibt destructive-rot zur visuellen Kennzeichnung.
AWH/Jahrestabelle ist feststehend: time_entries dürfen dort nur nach Mitarbeiter+Datum geladen/gruppiert werden; AWH nie filtern/verstecken, immer eigene sichtbare Zeile.
Abwesenheits-Projekte (Urlaub/Krank/Schule/Sonderurlaub): Eingabefeld "Dauer" wird automatisch mit dem Tagessoll befüllt und reagiert auf Datums-/Projektwechsel (state autoFilledHours im Dashboard). Sobald hours !== autoFilledHours → Automatik pausiert. Speichert weiterhin als vacation_entry; halfDay = h < dailyTarget * 0.75.
