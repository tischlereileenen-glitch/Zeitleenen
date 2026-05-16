-- Standard-Pausen (global, gelten für alle Mitarbeiter)
CREATE TABLE public.break_settings (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  label TEXT NOT NULL DEFAULT 'Pause',
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT break_settings_time_order CHECK (end_time > start_time)
);

ALTER TABLE public.break_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY break_settings_all ON public.break_settings FOR ALL USING (true) WITH CHECK (true);

CREATE TRIGGER break_settings_updated_at
BEFORE UPDATE ON public.break_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Tages-Overrides: pro Mitarbeiter + Datum + Pause kann abgewichen werden.
-- skipped=true → Pause wurde an dem Tag nicht genommen.
-- start_time/end_time NULL → Standardzeiten gelten; gefüllt → abweichende Zeiten.
CREATE TABLE public.break_overrides (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  break_setting_id UUID NOT NULL REFERENCES public.break_settings(id) ON DELETE CASCADE,
  skipped BOOLEAN NOT NULL DEFAULT false,
  start_time TIME,
  end_time TIME,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, date, break_setting_id),
  CONSTRAINT break_overrides_time_order CHECK (
    start_time IS NULL OR end_time IS NULL OR end_time > start_time
  )
);

ALTER TABLE public.break_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY break_overrides_all ON public.break_overrides FOR ALL USING (true) WITH CHECK (true);

CREATE TRIGGER break_overrides_updated_at
BEFORE UPDATE ON public.break_overrides
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX idx_break_overrides_emp_date ON public.break_overrides(employee_id, date);

-- Eure tägliche Standard-Pause direkt anlegen
INSERT INTO public.break_settings (label, start_time, end_time, sort_order)
VALUES ('Pause', '10:00', '10:30', 0);