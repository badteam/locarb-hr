-- حصر المعدات (Badr approved 2026-12-02): every employee (role موظف, and branch managers) photographs the equipment
-- in their branch, the AI names it, they add where it is. Owners / equipment managers review: approve (creates the
-- unit with its sticker code), mark duplicate, or reject. Additive only.

create table if not exists public.equipment_census (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  employee_id uuid references public.employees(id),
  kind text not null default 'other' check (kind in ('fridge','freezer','chiller','grill','charcoal','oven','micro','other')),
  name text, station text, location_note text,
  brand text, model text, serial_no text,
  photo_path text not null, plate_path text,
  ai jsonb,                                            -- what the AI read from the photos
  status text not null default 'pending' check (status in ('pending','approved','duplicate','rejected')),
  equipment_id uuid references public.equipment(id),  -- the unit it became / duplicates
  reviewed_by uuid references public.employees(id), reviewed_at timestamptz, review_note text,
  created_at timestamptz not null default now()
);
create index if not exists equipment_census_branch_idx on public.equipment_census(branch_id, status, created_at desc);

insert into public.permission_catalog(key, label, sort_order, app) values
  ('equipment_census', 'حصر المعدات: تصوير أجهزة الفرع وإضافتها', 24, 'hr')
on conflict (key) do nothing;
update public.roles set permissions = array_append(coalesce(permissions, '{}'), 'equipment_census')
 where name in ('موظف', 'مدير فرع') and not ('equipment_census' = any(coalesce(permissions, '{}')));

-- the branch an employee is standing in now: open punch today, else their own branch
create or replace function private.census_branch() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select a.branch_id from attendance a join employees e on e.id = a.employee_id
      where e.user_id = auth.uid() and a.check_in_at > now() - interval '16 hours' and a.check_out_at is null
      order by a.check_in_at desc limit 1),
    (select branch_id from employees where user_id = auth.uid() and active))
$$;

create or replace function private.census_can_see(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select private.equipment_can_see(b) or (private.has_perm('equipment_census') and b = private.census_branch())
$$;

alter table public.equipment_census enable row level security;
drop policy if exists equipment_census_read on public.equipment_census;
create policy equipment_census_read on public.equipment_census for select to authenticated using (private.census_can_see(branch_id));

-- photos for the census live in the same private bucket, <branch_id>/census/...
create or replace function private.equipment_folder_ok(f text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when f ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then private.census_can_see(f::uuid) else false end
$$;
drop policy if exists "equipment upload" on storage.objects;
create policy "equipment upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'equipment' and (private.equipment_folder_ok((storage.foldername(name))[1]) or private.has_perm('equipment_report')));

create or replace function public.census_submit(p_photo text, p_plate text, p_kind text, p_name text, p_station text, p_location text,
                                               p_brand text default null, p_model text default null, p_serial text default null, p_ai jsonb default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := private.current_employee_id(); b uuid := private.census_branch(); rid uuid; k text := coalesce(nullif(p_kind, ''), 'other');
begin
  if me is null or not (private.has_perm('equipment_census') or private.perm_on_branch('manage_equipment', b)) then raise exception 'not allowed'; end if;
  if b is null then raise exception 'no branch'; end if;
  if coalesce(p_photo, '') not like b::text || '/census/%' then raise exception 'bad photo'; end if;
  if p_plate is not null and p_plate not like b::text || '/census/%' then raise exception 'bad photo'; end if;
  if k not in ('fridge','freezer','chiller','grill','charcoal','oven','micro','other') then k := 'other'; end if;
  insert into equipment_census(branch_id, employee_id, kind, name, station, location_note, brand, model, serial_no, photo_path, plate_path, ai)
  values (b, me, k, left(nullif(btrim(p_name), ''), 120), nullif(p_station, ''), left(nullif(btrim(p_location), ''), 200),
          left(nullif(btrim(p_brand), ''), 80), left(nullif(btrim(p_model), ''), 80), left(nullif(btrim(p_serial), ''), 80), p_photo, p_plate, p_ai)
  returning id into rid;
  return rid;
end $$;
revoke all on function public.census_submit(text, text, text, text, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.census_submit(text, text, text, text, text, text, text, text, text, jsonb) to authenticated;

-- review: approve (→ new unit, keeps the photos), duplicate (of an existing unit), reject
create or replace function public.census_review(p_id uuid, p_action text, p_equipment uuid default null, p_note text default null,
                                               p_kind text default null, p_name text default null, p_station text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := private.current_employee_id(); c equipment_census; eid uuid;
begin
  select * into c from equipment_census where id = p_id;
  if c.id is null then raise exception 'not found'; end if;
  if not private.perm_on_branch('manage_equipment', c.branch_id) then raise exception 'not allowed'; end if;
  if c.status <> 'pending' then raise exception 'already reviewed'; end if;
  if p_action = 'approve' then
    insert into equipment(branch_id, kind, name, station, location_note, brand, model, serial_no, photo_path, plate_path, created_by, notes)
    values (c.branch_id, coalesce(nullif(p_kind, ''), c.kind), coalesce(nullif(btrim(p_name), ''), c.name), coalesce(nullif(p_station, ''), c.station),
            c.location_note, c.brand, c.model, c.serial_no, c.photo_path, c.plate_path, me, 'من الحصر')
    returning id into eid;
    update equipment_census set status = 'approved', equipment_id = eid, reviewed_by = me, reviewed_at = now(), review_note = p_note where id = p_id;
  elsif p_action = 'duplicate' then
    update equipment_census set status = 'duplicate', equipment_id = p_equipment, reviewed_by = me, reviewed_at = now(), review_note = p_note where id = p_id;
  elsif p_action = 'reject' then
    update equipment_census set status = 'rejected', reviewed_by = me, reviewed_at = now(), review_note = p_note where id = p_id;
  else raise exception 'bad action'; end if;
  return eid;
end $$;
revoke all on function public.census_review(uuid, text, uuid, text, text, text, text) from public, anon;
grant execute on function public.census_review(uuid, text, uuid, text, text, text, text) to authenticated;
