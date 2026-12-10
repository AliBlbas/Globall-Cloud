-- Dashboard template leftovers: empty bodies, 0 dependents, 0 callers in repo.
-- Original definitions were: CREATE FUNCTION public.function_() / function_(p_id uuid) / function_name()
-- RETURNS void LANGUAGE plpgsql with an empty body ("Write your function logic here").
DROP FUNCTION IF EXISTS public.function_();
DROP FUNCTION IF EXISTS public.function_(uuid);
DROP FUNCTION IF EXISTS public.function_name();
