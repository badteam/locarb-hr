-- Undo 20261214_job_apply_bulk.sql: back to 3 a day per device (hit counted before the duplicate check), no staff upload.
drop function if exists public.job_apply_staff(jsonb);
-- then re-run supabase/migrations/20261212_job_apply_cv_only.sql to restore the old job_apply_submit
