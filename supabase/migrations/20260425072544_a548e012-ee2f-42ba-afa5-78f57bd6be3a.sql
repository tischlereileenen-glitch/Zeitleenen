ALTER TABLE public.time_entries DROP CONSTRAINT IF EXISTS time_entries_hours_check;
ALTER TABLE public.time_entries ADD CONSTRAINT time_entries_hours_check CHECK (hours >= 0 AND hours <= 24);