-- Employee ID cards (print + QR check) and CV collection with AI reading.

-- a volatile default fills every existing row with its own token while the column is added (no row triggers fire)
alter table public.employees add column if not exists card_token text default substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);
create unique index if not exists employees_card_token on public.employees(card_token);

alter table public.payroll_settings add column if not exists cv_excluded_titles text[] not null default '{كاشير,سايق}';
alter table public.payroll_settings add column if not exists card_logo text;          -- small image as a data URL, set from the ID cards page

-- public QR check: is this card a current LoCarb employee? (name, job, branch only)
create or replace function public.verify_card(p_token text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('name', coalesce(nullif(e.name_en, ''), e.full_name), 'name_ar', e.name_ar, 'job_title', e.job_title,
                           'branch', b.name, 'branch_en', b.name_en, 'active', e.active)
  from employees e left join branches b on b.id = e.branch_id
  where e.card_token = p_token and length(coalesce(p_token, '')) >= 12
$$;
grant execute on function public.verify_card(text) to anon, authenticated;

create or replace function public.set_card_logo(p_logo text)
returns void language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_hr() then raise exception 'not allowed'; end if;
  if p_logo is not null and (length(p_logo) > 400000 or p_logo not like 'data:image/%') then raise exception 'bad logo'; end if;
  update payroll_settings set card_logo = p_logo where id = 1;
end $$;
create or replace function public.card_logo()
returns text language sql stable security definer set search_path = public as $$ select card_logo from payroll_settings where id = 1 $$;
grant execute on function public.set_card_logo(text), public.card_logo() to authenticated;

-- ---------- CVs ----------
create table if not exists public.employee_cvs (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  file_path text not null,
  uploaded_at timestamptz not null default now(),
  status text not null default 'reading' check (status in ('reading','read','failed')),
  summary jsonb,
  error text,
  archived boolean not null default false
);
create index if not exists employee_cvs_emp on public.employee_cvs(employee_id) where not archived;
alter table public.employee_cvs enable row level security;
drop policy if exists "cv read" on public.employee_cvs;
create policy "cv read" on public.employee_cvs for select to authenticated using (
  employee_id = (select private.current_employee_id()) or private.is_hr()
  or private.perm_on_branch('view_employees', (select e.branch_id from employees e where e.id = employee_id)));

-- who is asked for a CV: everyone active except the excluded job titles (cashier, driver by default), drivers and the owner
create or replace function private.cv_needed(e public.employees)
returns boolean language sql stable security definer set search_path = public as $$
  select e.active and e.app_role <> 'admin' and not coalesce(e.is_driver, false)
     and coalesce(trim(e.job_title), '') <> all(coalesce((select s.cv_excluded_titles from payroll_settings s where s.id = 1), '{}'))
$$;

create or replace function public.my_cv_status()
returns json language sql stable security definer set search_path = public, private as $$
  select json_build_object('needed', private.cv_needed(e),
    'cv', (select json_build_object('id', c.id, 'status', c.status, 'uploaded_at', c.uploaded_at) from employee_cvs c
           where c.employee_id = e.id and not c.archived order by c.uploaded_at desc limit 1))
  from employees e where e.user_id = auth.uid() and e.active
$$;

-- the employee registers the file he uploaded to employee-docs/<his id>/cv/...; the previous CV is archived
create or replace function public.register_my_cv(p_path text)
returns uuid language plpgsql security definer set search_path = public, private as $$
declare me uuid := private.current_employee_id(); new_id uuid;
begin
  if me is null then raise exception 'not an active employee'; end if;
  if p_path is null or p_path not like me::text || '/cv/%' then raise exception 'bad path'; end if;
  update employee_cvs set archived = true where employee_id = me and not archived;
  insert into employee_cvs(employee_id, file_path) values (me, p_path) returning employee_cvs.id into new_id;
  insert into notifications(for_hr, title, body, link)
  select true, 'CV جديد', e.full_name || ' رفع سيرته الذاتية', '/cvs' from employees e where e.id = me;
  return new_id;
end $$;

-- HR list: everyone asked for a CV (plus anyone who sent one), with the latest reading
create or replace function public.cv_overview()
returns table(employee_id uuid, full_name text, job_title text, branch_id uuid, language text, needed boolean, has_login boolean,
              cv_id uuid, file_path text, status text, summary jsonb, uploaded_at timestamptz, requested_at timestamptz)
language sql stable security definer set search_path = public, private as $$
  select e.id, e.full_name, e.job_title, e.branch_id, e.language, private.cv_needed(e), e.user_id is not null,
         c.id, c.file_path, c.status, c.summary, c.uploaded_at,
         (select max(n.created_at) from notifications n where n.employee_id = e.id and n.kind = 'cv_request')
  from employees e
  left join lateral (select * from employee_cvs x where x.employee_id = e.id and not x.archived order by x.uploaded_at desc limit 1) c on true
  where e.active and (private.is_hr() or private.perm_on_branch('view_employees', e.branch_id))
    and (private.cv_needed(e) or c.id is not null)
  order by (c.id is null) desc, e.full_name
$$;

create or replace function public.request_cvs(p_ids uuid[])
returns int language plpgsql security definer set search_path = public, private as $$
declare n int;
begin
  if not private.is_hr() then raise exception 'not allowed'; end if;
  insert into notifications(employee_id, title, body, link, kind, params)
  select e.id, 'ارفع سيرتك الذاتية (CV)', 'فرصة للترقية والتطوير: ارفع سيرتك الذاتية من الصفحة الرئيسية.', '/', 'cv_request', '{}'::jsonb
  from employees e
  where e.id = any(p_ids) and e.active and e.user_id is not null and private.cv_needed(e)
    and not exists (select 1 from employee_cvs c where c.employee_id = e.id and not c.archived);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.request_photos(p_ids uuid[])
returns int language plpgsql security definer set search_path = public, private as $$
declare n int;
begin
  if not private.is_hr() then raise exception 'not allowed'; end if;
  insert into notifications(employee_id, title, body, link, kind, params)
  select e.id, 'ارفع صورتك الشخصية', 'نحتاج صورتك الشخصية لكرت الموظف. ارفعها من الصفحة الرئيسية.', '/', 'photo_request', '{}'::jsonb
  from employees e
  where e.id = any(p_ids) and e.active and e.user_id is not null and e.personal_pic_path is null and e.pending_pic_path is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- the reader (edge function read-cv, service role) saves its result
create or replace function public.save_cv_reading(p_id uuid, p_status text, p_summary jsonb, p_error text)
returns void language sql security definer set search_path = public as $$
  update employee_cvs set status = p_status, summary = p_summary, error = p_error where id = p_id
$$;
revoke all on function public.save_cv_reading(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.save_cv_reading(uuid, text, jsonb, text) to service_role;

grant execute on function public.my_cv_status(), public.register_my_cv(text), public.cv_overview(), public.request_cvs(uuid[]), public.request_photos(uuid[]) to authenticated;

-- job titles that are not asked for a CV (HR edits them on the CVs page)
create or replace function public.cv_settings()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('excluded', cv_excluded_titles) from payroll_settings where id = 1
$$;
create or replace function public.set_cv_excluded_titles(p_titles text[])
returns void language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_hr() then raise exception 'not allowed'; end if;
  update payroll_settings set cv_excluded_titles = coalesce(p_titles, '{}') where id = 1;
end $$;
grant execute on function public.cv_settings(), public.set_cv_excluded_titles(text[]) to authenticated;
