
-- Urlaubseinträge (Urlaub, Krank, Sonderurlaub, etc.)
CREATE TABLE public.vacation_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  type text NOT NULL DEFAULT 'urlaub',
  half_day boolean NOT NULL DEFAULT false,
  note text,
  status text NOT NULL DEFAULT 'genehmigt',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (type IN ('urlaub','krank','sonderurlaub','unbezahlt','schule'))
);

CREATE INDEX idx_vacation_entries_employee ON public.vacation_entries(employee_id);
CREATE INDEX idx_vacation_entries_dates ON public.vacation_entries(start_date, end_date);

ALTER TABLE public.vacation_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY vacation_entries_all ON public.vacation_entries
  FOR ALL USING (true) WITH CHECK (true);

CREATE TRIGGER set_vacation_entries_updated_at
  BEFORE UPDATE ON public.vacation_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Jahres-Kontingente pro Mitarbeiter
CREATE TABLE public.employee_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  year integer NOT NULL,
  vacation_days_year numeric NOT NULL DEFAULT 30,
  vacation_days_carryover numeric NOT NULL DEFAULT 0,
  overtime_carryover numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(employee_id, year)
);

ALTER TABLE public.employee_balances ENABLE ROW LEVEL SECURITY;

CREATE POLICY employee_balances_all ON public.employee_balances
  FOR ALL USING (true) WITH CHECK (true);

CREATE TRIGGER set_employee_balances_updated_at
  BEFORE UPDATE ON public.employee_balances
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
