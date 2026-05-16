ALTER TABLE public.employee_balances
ADD COLUMN IF NOT EXISTS overtime_reserve_hours numeric NOT NULL DEFAULT 0;

-- Begrenzung 0..60 in Zehnerschritten (per Trigger statt CHECK, damit flexibel)
CREATE OR REPLACE FUNCTION public.validate_overtime_reserve()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.overtime_reserve_hours IS NULL THEN
    NEW.overtime_reserve_hours := 0;
  END IF;
  IF NEW.overtime_reserve_hours < 0 THEN
    NEW.overtime_reserve_hours := 0;
  END IF;
  IF NEW.overtime_reserve_hours > 60 THEN
    NEW.overtime_reserve_hours := 60;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_overtime_reserve ON public.employee_balances;
CREATE TRIGGER trg_validate_overtime_reserve
BEFORE INSERT OR UPDATE ON public.employee_balances
FOR EACH ROW
EXECUTE FUNCTION public.validate_overtime_reserve();