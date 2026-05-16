-- Soft-delete Feld für Mitarbeiter
ALTER TABLE public.employees
ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

-- DELETE-Policy hinzufügen (für komplettes Löschen wenn keine Daten mehr existieren)
CREATE POLICY "employees_delete" ON public.employees
FOR DELETE USING (true);