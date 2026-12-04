-- حصر المعدات: edit / delete a submission (Badr asked 2026-12-04).
-- While a census entry is still pending, the employee who took it (or a branch equipment manager / owner)
-- can fix the type, name, station, place, and replace the photo or the serial-plate photo, or delete it.
-- Once reviewed (approved / duplicate / rejected) it is locked; an approved unit is edited from the equipment list.

create or replace function public.census_update(p_id uuid, p_photo text, p_plate text, p_kind text, p_name text, p_station text, p_location text,
                                               p_brand text default null, p_model text default null, p_serial text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := private.current_employee_id(); c equipment_census; k text := coalesce(nullif(p_kind, ''), 'other');
begin
  select * into c from equipment_census where id = p_id for update;
  if c.id is null then raise exception 'not found'; end if;
  if me is null or not (c.employee_id = me or private.perm_on_branch('manage_equipment', c.branch_id)) then raise exception 'not allowed'; end if;
  if c.status <> 'pending' then raise exception 'already reviewed'; end if;
  if coalesce(p_photo, '') not like c.branch_id::text || '/%' then raise exception 'bad photo'; end if;
  if p_plate is not null and p_plate not like c.branch_id::text || '/%' then raise exception 'bad photo'; end if;
  if k not in ('fridge','freezer','chiller','grill','charcoal','oven','micro','other') then k := 'other'; end if;
  update equipment_census set
    photo_path = p_photo, plate_path = p_plate, kind = k,
    name = left(nullif(btrim(p_name), ''), 120), station = nullif(p_station, ''), location_note = left(nullif(btrim(p_location), ''), 200),
    brand = left(nullif(btrim(p_brand), ''), 80), model = left(nullif(btrim(p_model), ''), 80), serial_no = left(nullif(btrim(p_serial), ''), 80)
  where id = p_id;
  return p_id;
end $$;

create or replace function public.census_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := private.current_employee_id(); c equipment_census;
begin
  select * into c from equipment_census where id = p_id for update;
  if c.id is null then raise exception 'not found'; end if;
  if me is null or not (c.employee_id = me or private.perm_on_branch('manage_equipment', c.branch_id)) then raise exception 'not allowed'; end if;
  if c.status <> 'pending' then raise exception 'already reviewed'; end if;
  delete from equipment_census where id = p_id;
end $$;

revoke all on function public.census_update(uuid, text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.census_delete(uuid) from public, anon;
grant execute on function public.census_update(uuid, text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.census_delete(uuid) to authenticated;
