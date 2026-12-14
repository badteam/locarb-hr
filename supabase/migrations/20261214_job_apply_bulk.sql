-- Careers form on locarbkw.com/links refused CVs from one person who held many (Badr, 2026-12-14).
-- 1) job_apply_submit: a refused duplicate no longer uses up the device's daily allowance (the hit is
--    recorded only when an application is really saved), and the allowance goes from 3 to 5 a day.
--    The 80-a-day total for the website stays.
-- 2) job_apply_staff: HR uploads many CVs at once from the portal (السير الذاتية ← المتقدمين من برّا).
--    Only HR (private.is_hr()), no device or daily limit, the same CV file is still saved once (source 'hr_upload').
-- Additive: same signature for job_apply_submit, one new function. Rollback: 20261214_job_apply_bulk_ROLLBACK.sql

create or replace function public.job_apply_submit(p jsonb, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path = public, private as $$
declare
  v_phone text := regexp_replace(coalesce(p->>'phone',''), '\D', '', 'g');
  v_name text := left(trim(coalesce(p->>'full_name','')), 80);
  v_sha text := nullif(p->>'cv_sha', '');
  v_id uuid;
begin
  if v_phone ~ '^965\d{8}$' then v_phone := substr(v_phone, 4); end if;
  if v_sha is null then
    if length(v_name) < 2 or length(v_phone) not between 8 and 15 then
      return jsonb_build_object('ok', false, 'code', 'bad_input');
    end if;
  else
    if v_sha !~ '^[0-9a-f]{64}$' or (v_phone <> '' and length(v_phone) not between 8 and 15) then
      return jsonb_build_object('ok', false, 'code', 'bad_input');
    end if;
  end if;
  delete from private.job_apply_hits where at < now() - interval '7 days';
  if (select count(*) from private.job_apply_hits where ip_hash = p_ip_hash and at > now() - interval '1 day') >= 5 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  if (select count(*) from job_applicants where source = 'website' and created_at > now() - interval '1 day') >= 80 then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;
  if v_phone <> '' and exists (select 1 from job_applicants where regexp_replace(coalesce(phone,''), '\D', '', 'g') in (v_phone, '965' || v_phone)
             and created_at > now() - interval '30 days') then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  if v_sha is not null and exists (select 1 from job_applicants where cv_sha = v_sha and created_at > now() - interval '30 days') then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  -- counted only now, so a refused duplicate does not use up the allowance
  insert into private.job_apply_hits (ip_hash) values (p_ip_hash);
  insert into job_applicants (full_name, email, phone, location, applied_role, applied_at, source, message, verdict, status, ai_status, cv_sha)
  values (case when length(v_name) >= 2 then v_name else 'متقدم من الموقع' end,
          nullif(left(trim(coalesce(p->>'email','')), 120), ''), nullif(v_phone, ''),
          nullif(left(trim(coalesce(p->>'location','')), 80), ''), nullif(left(trim(coalesce(p->>'applied_role','')), 80), ''),
          now(), 'website', nullif(left(trim(coalesce(p->>'message','')), 800), ''), 'maybe', 'new', 'pending', v_sha)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.job_apply_submit(jsonb, text) from public, anon, authenticated;
grant execute on function public.job_apply_submit(jsonb, text) to service_role;

create or replace function public.job_apply_staff(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, private as $$
declare
  v_sha text := nullif(p->>'cv_sha', '');
  v_id uuid;
begin
  if not private.is_hr() then raise exception 'not allowed'; end if;
  if v_sha is null or v_sha !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'bad_input');
  end if;
  if exists (select 1 from job_applicants where cv_sha = v_sha) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  insert into job_applicants (full_name, applied_role, applied_at, source, verdict, status, ai_status, cv_sha)
  values ('سيرة رفعها فريق التوظيف', nullif(left(trim(coalesce(p->>'applied_role','')), 80), ''),
          now(), 'hr_upload', 'maybe', 'new', 'pending', v_sha)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.job_apply_staff(jsonb) from public, anon;
grant execute on function public.job_apply_staff(jsonb) to authenticated;
