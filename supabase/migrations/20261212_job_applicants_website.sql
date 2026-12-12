-- "قدّم على وظيفة" on the public links page (locarbkw.com/links). Badr asked for it 2026-12-12.
-- Applications land in the same table HR already uses for external applicants (job_applicants, CVs page → المتقدمين من برّا).
-- Additive only: four new columns, one private table, one private bucket, one service-role RPC, one storage read policy.
-- Nothing here is callable by the public directly: the page talks to the edge function apply-job, which uses the service role.

-- 1) new columns on the existing table
alter table public.job_applicants
  add column if not exists cv_path text,                 -- file in bucket job-cvs (website applications)
  add column if not exists message text,                 -- what the applicant wrote about their experience
  add column if not exists ai_status text check (ai_status in ('pending','read','failed')),
  add column if not exists ai_flagged boolean not null default false; -- file tried to instruct the AI

-- 2) anti-spam log (hashed IP only, never the raw IP); rows older than 7 days are cleared on each submit
create table if not exists private.job_apply_hits (
  ip_hash text not null,
  at timestamptz not null default now()
);
create index if not exists job_apply_hits_ip_at on private.job_apply_hits (ip_hash, at);
create index if not exists job_applicants_phone_created on public.job_applicants (phone, created_at);

-- 3) private bucket for website CVs: 5 MB, PDF / Word / photo only. No public URL, no upload policy (service role uploads).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('job-cvs', 'job-cvs', false, 5242880,
  array['application/pdf','image/jpeg','image/png','image/webp',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "job cvs hr read" on storage.objects;
create policy "job cvs hr read" on storage.objects for select to authenticated
  using (bucket_id = 'job-cvs' and private.is_hr());

-- 4) one atomic submit: spam limits + insert. Service role only (called by the edge function).
--    Limits: 3 per device/IP per day, same phone once per 30 days, 80 website applications per day in total.
create or replace function public.job_apply_submit(p jsonb, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path = public, private as $$
declare v_phone text := regexp_replace(coalesce(p->>'phone',''), '\D', '', 'g'); v_id uuid;
begin
  if v_phone ~ '^965\d{8}$' then v_phone := substr(v_phone, 4); end if;
  if length(trim(coalesce(p->>'full_name',''))) < 2 or length(v_phone) not between 8 and 15 then
    return jsonb_build_object('ok', false, 'code', 'bad_input');
  end if;
  delete from private.job_apply_hits where at < now() - interval '7 days';
  if (select count(*) from private.job_apply_hits where ip_hash = p_ip_hash and at > now() - interval '1 day') >= 3 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  if (select count(*) from job_applicants where source = 'website' and created_at > now() - interval '1 day') >= 80 then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;
  insert into private.job_apply_hits (ip_hash) values (p_ip_hash);
  if exists (select 1 from job_applicants where regexp_replace(coalesce(phone,''), '\D', '', 'g') in (v_phone, '965' || v_phone)
             and created_at > now() - interval '30 days') then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  insert into job_applicants (full_name, email, phone, location, applied_role, applied_at, source, message, verdict, status, ai_status)
  values (left(trim(p->>'full_name'), 80), nullif(left(trim(coalesce(p->>'email','')), 120), ''), v_phone,
          nullif(left(trim(coalesce(p->>'location','')), 80), ''), nullif(left(trim(coalesce(p->>'applied_role','')), 80), ''),
          now(), 'website', nullif(left(trim(coalesce(p->>'message','')), 800), ''), 'maybe', 'new', 'pending')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

revoke all on function public.job_apply_submit(jsonb, text) from public, anon, authenticated;
grant execute on function public.job_apply_submit(jsonb, text) to service_role;
