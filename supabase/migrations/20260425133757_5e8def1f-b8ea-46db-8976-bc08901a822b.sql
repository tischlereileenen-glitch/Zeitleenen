ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS salary_type text NOT NULL DEFAULT 'vollzeit',
  ADD COLUMN IF NOT EXISTS monthly_hours numeric NOT NULL DEFAULT 0;

ALTER TABLE public.employees
  ADD CONSTRAINT employees_salary_type_check
  CHECK (salary_type IN ('vollzeit', 'monatlich'));