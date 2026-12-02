-- the census page asks which branch the employee is in (open punch today, else their own branch)
create or replace function public.census_my_branch() returns uuid
language sql stable security definer set search_path = public as $$
  select case when private.has_perm('equipment_census') or private.is_owner() or private.has_perm('manage_equipment') then private.census_branch() end
$$;
revoke all on function public.census_my_branch() from public, anon;
grant execute on function public.census_my_branch() to authenticated;
