-- A photo with every phone punch (Badr 28 Dec 2026: «ابدأ بالاثنين», trial only; live waits for his word).
-- check_in() and check_out() are not touched: the photo is added right after the punch, so a camera or network
-- problem can never stop somebody from punching. A punch without a photo is shown as such.
begin;

create table public.punch_selfies (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.attendance(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  kind text not null check (kind in ('in', 'out')),
  how text not null check (how in ('live', 'file', 'none')),            -- live = taken on the page; file = through the phone's camera app
  reason text check (reason in ('denied', 'no_camera', 'failed', 'upload')), -- only when there is no photo
  path text unique,                                                      -- emptied when the photo is deleted for age
  created_at timestamptz not null default now(),
  unique (attendance_id, kind),
  check ((how = 'none') = (reason is not null)),
  check (how <> 'none' or path is null)
);
create index punch_selfies_employee on public.punch_selfies(employee_id);
alter table public.punch_selfies enable row level security;
revoke all on public.punch_selfies from anon, authenticated;
grant select on public.punch_selfies to authenticated;
-- whoever may see the punch may see its photo: the person, their branch manager, HR, the owners
create policy "with the punch" on public.punch_selfies for select to authenticated
  using (exists (select 1 from public.attendance a where a.id = attendance_id));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('punch-selfies', 'punch-selfies', false, 307200, array['image/jpeg']);
create policy "selfie upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'punch-selfies' and (storage.foldername(name))[1] = (private.current_employee_id())::text);
create policy "selfie read" on storage.objects for select to authenticated
  using (bucket_id = 'punch-selfies' and ((storage.foldername(name))[1] = (private.current_employee_id())::text
    or exists (select 1 from public.punch_selfies s where s.path = objects.name)));
-- no update and no delete: a photo can't be swapped after the punch, not even by its owner

create function public.add_punch_selfie(p_attendance uuid, p_kind text, p_path text default null, p_how text default 'none', p_reason text default null)
returns void language plpgsql security definer set search_path to 'public', 'private' as $$
declare me uuid := private.current_employee_id(); a attendance; at_time timestamptz;
begin
  if me is null then raise exception 'not an active employee'; end if;
  select * into a from attendance where id = p_attendance and employee_id = me;
  if a.id is null or a.method is distinct from 'app' then raise exception 'no such punch'; end if;
  at_time := case p_kind when 'in' then a.check_in_at when 'out' then a.check_out_at end;
  if at_time is null or at_time < now() - interval '15 minutes' then raise exception 'too late for a photo'; end if;
  if p_path is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'punch-selfies' and o.name = p_path
      and split_part(o.name, '/', 1) = me::text and o.created_at > now() - interval '20 minutes') then raise exception 'photo not found'; end if;
  if p_path is null and p_how <> 'none' then raise exception 'photo not found'; end if;
  insert into punch_selfies(attendance_id, employee_id, kind, how, reason, path)
    values (a.id, me, p_kind, p_how, case when p_how = 'none' then coalesce(p_reason, 'failed') end, p_path)
  on conflict (attendance_id, kind) do update set how = excluded.how, reason = excluded.reason, path = excluded.path, created_at = now()
    where punch_selfies.how = 'none' and excluded.how <> 'none';           -- a late upload may fill a gap; a photo is never replaced
end $$;
revoke all on function public.add_punch_selfie(uuid, text, text, text, text) from public, anon;
grant execute on function public.add_punch_selfie(uuid, text, text, text, text) to authenticated;

-- Photos are deleted after this many days (edge function selfie-cleanup, once a day). The line «had a photo» stays.
create function private.selfie_keep_days() returns integer language sql immutable as $$ select 45 $$;
create function public.selfies_expired(p_limit integer default 500) returns setof text language sql stable security definer set search_path to 'public', 'private' as $$
  select name from storage.objects where bucket_id = 'punch-selfies' and created_at < now() - make_interval(days => private.selfie_keep_days()) order by created_at limit least(p_limit, 1000) $$;
create function public.selfies_deleted(p_paths text[]) returns void language sql security definer set search_path to 'public' as $$
  update punch_selfies set path = null where path = any(p_paths) $$;
revoke all on function public.selfies_expired(integer), public.selfies_deleted(text[]) from public, anon, authenticated;
grant execute on function public.selfies_expired(integer), public.selfies_deleted(text[]) to service_role;
commit;

-- After deploying the edge function selfie-cleanup (same key pattern as the other cron calls):
--   select cron.schedule('selfie-cleanup', '40 0 * * *', $$ select net.http_post(url := '<project>/functions/v1/selfie-cleanup', headers := <the usual cron header>) $$);
-- ROLLBACK (empty the bucket from the Storage page first):
--   drop policy "selfie upload own" on storage.objects; drop policy "selfie read" on storage.objects;
--   drop function public.add_punch_selfie(uuid, text, text, text, text), public.selfies_expired(integer), public.selfies_deleted(text[]), private.selfie_keep_days();
--   drop table public.punch_selfies; delete from storage.buckets where id = 'punch-selfies';
