-- 12 Dec 2026 — LoCarb MCP («وصولي في Claude»), part 1: who may see what.
-- Staff connect their own Claude to LoCarb (custom connector `locarb-mcp`), sign in with their portal account,
-- and get READ-ONLY data for their department only. Owners (app_role = admin) see every department.
--
-- Departments = permissions in permission_catalog (app = 'claude'), given to roles in roles.permissions
-- (roles page of the HR app) or to one employee in claude_grants (owners, from locarbkw.com/my/claude/).
-- Salaries, payslips, phone numbers, civil IDs and customer personal data are NOT in any department.
-- A terminated employee (employees.active = false) loses everything at once: every check reads employees.active.
--
-- Nothing here changes how any existing page works. Additive only.

-- 1) departments -------------------------------------------------------------------------------------------
insert into public.permission_catalog(app, key, label, sort_order)
select v.app, v.key, v.label, v.so from (values
  ('claude', 'claude_ops',       'Claude · مدير العمليات: كل أقسام Claude تحت (بدون الرواتب والبيانات الشخصية)', 700),
  ('claude', 'claude_media',     'Claude · الميديا والتسويق: المنيو والسعرات، الأطباق الأكثر طلبًا، صوت العميل، الحملات الإعلانية', 701),
  ('claude', 'claude_inventory', 'Claude · المخزون والمشتريات: الأرصدة، الحركات والتالف، فواتير الموردين، طلبات الفروع', 702),
  ('claude', 'claude_finance',   'Claude · المالية والمبيعات: مبيعات الفروع، تكلفة الأكل، تكلفة الأطباق والهامش، مبيعات الفاكيوم، أرصدة الموردين', 703),
  ('claude', 'claude_kitchen',   'Claude · المطبخ: الوصفات والمقادير وطريقة الطبخ والسعرات', 704),
  ('claude', 'claude_staff',     'Claude · الموظفين: الأسماء والأدوار والفروع والحضور والإجازات (بدون رواتب أو أرقام شخصية)', 705),
  ('claude', 'claude_fleet',     'Claude · السيارات: مكان السيارات وتنبيهات GPS', 706),
  ('claude', 'claude_subs',      'Claude · الاشتراكات: أعداد الاشتراكات والطلبات والتقييمات (بدون بيانات العملاء)', 707)
) v(app, key, label, so)
where not exists (select 1 from public.permission_catalog c where c.key = v.key);

-- 2) one-person extra access (owners open it from the page) ---------------------------------------------------
create table if not exists public.claude_grants (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  scope       text not null check (scope in ('claude_ops','claude_media','claude_inventory','claude_finance',
                                              'claude_kitchen','claude_staff','claude_fleet','claude_subs')),
  note        text,
  granted_by  uuid references public.employees(id),
  created_at  timestamptz not null default now(),
  unique (employee_id, scope)
);
alter table public.claude_grants enable row level security;
drop policy if exists claude_grants_owner_read on public.claude_grants;
create policy claude_grants_owner_read on public.claude_grants for select to authenticated using (private.is_owner());
revoke all on public.claude_grants from anon;

-- 3) who asked what (written by the edge function with the service key; owners read it) -------------------------
create table if not exists public.mcp_audit (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid,
  employee_id uuid,
  client_id   text,
  tool        text not null,
  args        jsonb,
  ok          boolean not null default true,
  rows        integer,
  ms          integer,
  error       text
);
create index if not exists mcp_audit_emp_at on public.mcp_audit(employee_id, at desc);
create index if not exists mcp_audit_at on public.mcp_audit(at desc);
alter table public.mcp_audit enable row level security;
drop policy if exists mcp_audit_owner_read on public.mcp_audit;
create policy mcp_audit_owner_read on public.mcp_audit for select to authenticated using (private.is_owner());
revoke all on public.mcp_audit from anon;

-- 4) helpers -------------------------------------------------------------------------------------------------
create or replace function private.mcp_all_scopes() returns text[]
 language sql immutable set search_path to 'public'
as $$ select array['claude_media','claude_inventory','claude_finance','claude_kitchen','claude_staff','claude_fleet','claude_subs']::text[] $$;

-- effective departments of the signed-in person (owners and claude_ops = all)
create or replace function private.mcp_scopes() returns text[]
 language sql stable security definer set search_path to 'public'
as $$
  with me as (
    select e.id, e.app_role = 'admin' as own, coalesce(r.permissions, '{}'::text[]) as p
      from employees e left join roles r on r.id = e.role_id
     where e.user_id = auth.uid() and e.active),
  raw as (
    select s from me, unnest(me.p) s where s like 'claude\_%'
    union
    select g.scope from claude_grants g join me on me.id = g.employee_id)
  select case
    when not exists (select 1 from me) then '{}'::text[]
    when (select own from me) or exists (select 1 from raw where s = 'claude_ops') then private.mcp_all_scopes()
    else coalesce((select array_agg(distinct s order by s) from raw where s = any(private.mcp_all_scopes())), '{}'::text[])
  end
$$;

create or replace function private.mcp_has(p text) returns boolean
 language sql stable security definer set search_path to 'public'
as $$ select p = any(private.mcp_scopes()) $$;

-- raise «no access» unless the person has at least one of the departments
create or replace function private.mcp_need(variadic p text[]) returns void
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not (private.mcp_scopes() && p) then
    raise exception 'no_access: this needs one of %', array_to_string(p, ', ') using errcode = '42501';
  end if;
end $$;

-- branch by (part of) its Arabic or English name; null = all branches
create or replace function private.mcp_branch(p text) returns uuid
 language plpgsql stable security definer set search_path to 'public'
as $$
declare v uuid; q text := nullif(trim(coalesce(p, '')), '');
begin
  if q is null then return null; end if;
  select id into v from branches
   where name ilike '%' || q || '%' or name_en ilike '%' || q || '%' or foodics_name ilike '%' || q || '%'
   order by active desc, length(name) limit 1;
  if v is null then raise exception 'branch_not_found: %', q using errcode = '22023'; end if;
  return v;
end $$;

-- 5) the person's own card: name, role and departments ------------------------------------------------------
create or replace function public.mcp_me() returns json
 language sql stable security definer set search_path to 'public'
as $$
  select json_build_object(
    'employee_id', e.id,
    'name', e.full_name,
    'job_title', e.job_title,
    'role', case when e.app_role = 'admin' then 'المالك' else r.name end,
    'branch', b.name,
    'language', coalesce(e.language, 'ar'),
    'is_owner', e.app_role = 'admin',
    'scopes', private.mcp_scopes(),
    'departments', (select coalesce(json_agg(json_build_object('key', c.key, 'label', c.label) order by c.sort_order), '[]'::json)
                      from permission_catalog c where c.key = any(private.mcp_scopes())))
    from employees e left join roles r on r.id = e.role_id left join branches b on b.id = e.branch_id
   where e.user_id = auth.uid() and e.active
$$;

-- my last questions (for «وصولي في Claude»)
create or replace function public.claude_my_usage() returns json
 language sql stable security definer set search_path to 'public'
as $$
  select coalesce(json_agg(x), '[]'::json) from (
    select a.at, a.tool, a.ok from mcp_audit a
     where a.employee_id = (select id from employees where user_id = auth.uid() and active)
     order by a.at desc limit 20) x
$$;

-- 6) owners: everybody's access + open/close extra access ----------------------------------------------------
create or replace function public.claude_access_admin() returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
declare r json;
begin
  if not private.is_owner() then raise exception 'owners only' using errcode = '42501'; end if;
  select json_build_object(
    'departments', (select json_agg(json_build_object('key', key, 'label', label) order by sort_order) from permission_catalog where app = 'claude'),
    'roles', (select coalesce(json_agg(json_build_object('id', ro.id, 'name', ro.name,
                       'scopes', (select coalesce(array_agg(s order by s), '{}') from unnest(ro.permissions) s where s like 'claude\_%'),
                       'people', (select count(*) from employees e where e.role_id = ro.id and e.active)) order by ro.name), '[]'::json)
                from roles ro),
    'people', (select coalesce(json_agg(p order by p->>'name'), '[]'::json) from (
       select json_build_object(
         'employee_id', e.id, 'name', e.full_name, 'role', ro.name, 'branch', b.name, 'is_owner', e.app_role = 'admin',
         'has_login', e.user_id is not null,
         'role_scopes', (select coalesce(array_agg(s order by s), '{}') from unnest(coalesce(ro.permissions, '{}')) s where s like 'claude\_%'),
         'grants', (select coalesce(json_agg(json_build_object('id', g.id, 'scope', g.scope, 'at', g.created_at) order by g.scope), '[]'::json)
                      from claude_grants g where g.employee_id = e.id),
         'last_use', (select max(a.at) from mcp_audit a where a.employee_id = e.id),
         'uses_30d', (select count(*) from mcp_audit a where a.employee_id = e.id and a.at > now() - interval '30 days')) p
         from employees e left join roles ro on ro.id = e.role_id left join branches b on b.id = e.branch_id
        where e.active) q),
    'recent', (select coalesce(json_agg(x), '[]'::json) from (
       select a.at, a.tool, a.ok, a.rows, e.full_name as name from mcp_audit a left join employees e on e.id = a.employee_id
        order by a.at desc limit 50) x)
  ) into r;
  return r;
end $$;

create or replace function public.claude_grant_set(p_employee uuid, p_scope text, p_on boolean, p_note text default null)
 returns json language plpgsql volatile security definer set search_path to 'public'
as $$
declare me uuid;
begin
  if not private.is_owner() then raise exception 'owners only' using errcode = '42501'; end if;
  if p_scope not in ('claude_ops','claude_media','claude_inventory','claude_finance','claude_kitchen','claude_staff','claude_fleet','claude_subs') then
    raise exception 'bad scope' using errcode = '22023'; end if;
  if not exists (select 1 from employees where id = p_employee and active) then raise exception 'no such employee' using errcode = '22023'; end if;
  select id into me from employees where user_id = auth.uid() and active;
  if p_on then
    insert into claude_grants(employee_id, scope, note, granted_by) values (p_employee, p_scope, nullif(trim(coalesce(p_note, '')), ''), me)
      on conflict (employee_id, scope) do nothing;
  else
    delete from claude_grants where employee_id = p_employee and scope = p_scope;
  end if;
  insert into mcp_audit(user_id, employee_id, tool, args) values (auth.uid(), me, 'grant_set',
    json_build_object('employee_id', p_employee, 'scope', p_scope, 'on', p_on)::jsonb);
  return public.claude_access_admin();
end $$;

-- 7) portal button + default departments for roles ----------------------------------------------------------
insert into public.portal_apps(key, name, url, icon, sort_order, active)
select 'claude', 'وصولي في Claude', 'https://locarbkw.com/my/claude/', 'web', 46, true
where not exists (select 1 from public.portal_apps where key = 'claude');

insert into public.roles(name, description, permissions, branch_scope, is_system)
select 'مدير العمليات', 'يشوف كل بيانات التشغيل في Claude (قراءة فقط، بدون رواتب)', array['portal_access','claude_ops'], 'all', false
where not exists (select 1 from public.roles where name = 'مدير العمليات');
insert into public.roles(name, description, permissions, branch_scope, is_system)
select 'الميديا والتسويق', 'المنيو والسعرات والأطباق الأكثر طلبًا وصوت العميل والحملات في Claude (قراءة فقط)', array['portal_access','claude_media'], 'all', false
where not exists (select 1 from public.roles where name = 'الميديا والتسويق');

-- backup of the roles' permissions before adding Claude departments
create table if not exists private.roles_bak_20261212_claude as select id, name, permissions from public.roles;

update public.roles set permissions = permissions || array['claude_finance','claude_inventory']
 where id = 'bb156d89-3200-4f2a-9425-d2cb12e1607a' and not ('claude_finance' = any(permissions));                 -- محاسب
update public.roles set permissions = permissions || array['claude_inventory']
 where id in ('5f5376cd-d351-43c1-93c3-bf3d9203afb7',   -- مسؤول المخزون
              '9a780840-85c6-4e32-8c4b-03a947a0b25e',   -- مسؤول المخزون + كول سنتر
              '83de0b1a-20b1-4380-b5bd-3b8482fd063b')   -- مسؤول المخزون + حلواني
   and not ('claude_inventory' = any(permissions));
update public.roles set permissions = permissions || array['claude_kitchen']
 where id = '3d187936-c769-4e52-9222-ef5760b3efe8' and not ('claude_kitchen' = any(permissions));                 -- شيف
update public.roles set permissions = permissions || array['claude_staff']
 where id = '9485a2cb-8c70-4df5-b6d6-f16d918302f0' and not ('claude_staff' = any(permissions));                   -- مدير HR

-- 8) privileges ------------------------------------------------------------------------------------------------
revoke all on function public.mcp_me(), public.claude_my_usage(), public.claude_access_admin(),
                       public.claude_grant_set(uuid, text, boolean, text) from public, anon;
grant execute on function public.mcp_me(), public.claude_my_usage(), public.claude_access_admin(),
                          public.claude_grant_set(uuid, text, boolean, text) to authenticated;

-- ROLLBACK:
-- update public.roles r set permissions = b.permissions from private.roles_bak_20261212_claude b where b.id = r.id;
-- delete from public.roles where name in ('مدير العمليات','الميديا والتسويق') and not exists (select 1 from public.employees e where e.role_id = roles.id);
-- delete from public.portal_apps where key = 'claude';
-- drop function if exists public.claude_grant_set(uuid,text,boolean,text), public.claude_access_admin(), public.claude_my_usage(), public.mcp_me(),
--   private.mcp_branch(text), private.mcp_need(text[]), private.mcp_has(text), private.mcp_scopes(), private.mcp_all_scopes();
-- drop table if exists public.mcp_audit, public.claude_grants;
-- delete from public.permission_catalog where app = 'claude';
