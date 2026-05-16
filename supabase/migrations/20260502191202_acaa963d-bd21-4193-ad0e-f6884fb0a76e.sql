ALTER TABLE public.time_entries
DROP CONSTRAINT IF EXISTS time_entries_hours_check;

ALTER TABLE public.time_entries
ADD CONSTRAINT time_entries_hours_check
CHECK (hours >= -24 AND hours <= 24);

COMMENT ON CONSTRAINT time_entries_hours_check ON public.time_entries
IS 'AWH/Abwesenheit wird bewusst als negativer time_entries.hours-Wert gespeichert; negative Werte duerfen nicht blockiert werden.';