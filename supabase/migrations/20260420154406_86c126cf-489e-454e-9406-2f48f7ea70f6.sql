-- Revoke direct access to pin_hash column from public roles
-- Service role (used by edge functions) retains full access automatically
REVOKE SELECT (pin_hash) ON public.employees FROM anon, authenticated;
REVOKE INSERT (pin_hash) ON public.employees FROM anon, authenticated;
REVOKE UPDATE (pin_hash) ON public.employees FROM anon, authenticated;