-- External job applicants ("المتقدمين من برّا"): people outside LoCarb who sent a CV, with an evaluation
-- of who fits which LoCarb job. Shown as a third tab on the CVs page (/cvs). Badr asked for it 2026-12-09.
-- Additive only: one new table and two RPCs. No existing table is changed.
-- The table has RLS on and NO policies: everything goes through the RPCs below (HR only).
-- Applicant data itself is NOT in this file (this repo is public); it is loaded straight into the database.

create table if not exists public.job_applicants (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text,
  phone text,
  location text,
  applied_role text,                         -- what they applied for, in their words
  applied_at timestamptz,                    -- when the CV arrived
  source text not null default 'email',      -- email / walk-in / referral / website
  source_link text,                          -- link to the email in the LoCarb mailbox
  cv_file text,                              -- original file name
  best_role_ar text,                         -- best LoCarb job for them
  verdict text not null default 'maybe' check (verdict in ('fit','maybe','no')),
  score int check (score between 0 and 10),
  years_experience numeric,
  summary_ar text,
  strengths text[] not null default '{}',
  concerns text[] not null default '{}',
  status text not null default 'new' check (status in ('new','contacted','interview','hired','rejected')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.job_applicants enable row level security;

create or replace function public.applicants_list()
returns setof public.job_applicants
language sql stable security definer set search_path = public, private as $$
  select * from job_applicants
  where private.is_hr()
  order by case verdict when 'fit' then 0 when 'maybe' then 1 else 2 end, score desc nulls last, applied_at desc nulls last
$$;

create or replace function public.set_applicant_status(p_id uuid, p_status text, p_notes text)
returns void language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_hr() then raise exception 'not allowed'; end if;
  update job_applicants set status = p_status, notes = coalesce(p_notes, notes), updated_at = now() where id = p_id;
end $$;

revoke all on function public.applicants_list(), public.set_applicant_status(uuid, text, text) from public, anon;
grant execute on function public.applicants_list(), public.set_applicant_status(uuid, text, text) to authenticated;
