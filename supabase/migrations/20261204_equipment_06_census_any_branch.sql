-- حصر المعدات: موظف بصلاحية "equipment_census_any" (مدير الفروع) يختار أي فرع ويحصر فيه.
-- الاختيار ينحفظ 12 ساعة، وبعدها يرجع للفرع اللي مبصّم فيه أو فرعه الأساسي.
create table if not exists private.census_pick (
  user_id uuid primary key,
  branch_id uuid not null references public.branches(id) on delete cascade,
  at timestamptz not null default now()
);
revoke all on private.census_pick from public, anon, authenticated;

create or replace function private.census_roam() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select private.is_owner() or private.has_perm('equipment_census_any') or private.has_perm('manage_equipment')
$$;

create or replace function private.census_branch() returns uuid
language sql stable security definer set search_path to 'public' as $$
  select coalesce(
    (select p.branch_id from private.census_pick p join branches br on br.id = p.branch_id and br.active
      where p.user_id = auth.uid() and p.at > now() - interval '12 hours' and private.census_roam()),
    (select a.branch_id from attendance a join employees e on e.id = a.employee_id
      where e.user_id = auth.uid() and a.check_in_at > now() - interval '16 hours' and a.check_out_at is null
      order by a.check_in_at desc limit 1),
    (select branch_id from employees where user_id = auth.uid() and active))
$$;

create or replace function public.census_can_roam() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select auth.uid() is not null and private.census_roam()
$$;

create or replace function public.census_branches() returns table(id uuid, name text, name_en text)
language sql stable security definer set search_path to 'public' as $$
  select b.id, b.name, b.name_en from branches b where b.active and private.census_roam() order by b.name
$$;

create or replace function public.census_set_branch(p_branch uuid) returns uuid
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is null or not private.census_roam() then raise exception 'not allowed'; end if;
  if not exists (select 1 from branches where id = p_branch and active) then raise exception 'no branch'; end if;
  insert into private.census_pick(user_id, branch_id, at) values (auth.uid(), p_branch, now())
  on conflict (user_id) do update set branch_id = excluded.branch_id, at = now();
  return p_branch;
end $$;

revoke all on function public.census_can_roam(), public.census_branches(), public.census_set_branch(uuid) from public, anon;
grant execute on function public.census_can_roam(), public.census_branches(), public.census_set_branch(uuid) to authenticated;

insert into public.permission_catalog(app, key, label, sort_order)
values ('hr', 'equipment_census_any', 'حصر المعدات في أي فرع (يختار الفرع بنفسه)', 25)
on conflict do nothing;

-- منار (دور مدير الفروع، هي الوحيدة فيه)
update public.roles set permissions = array_append(permissions, 'equipment_census_any')
where name = 'مدير الفروع' and not ('equipment_census_any' = any(coalesce(permissions, '{}')));
