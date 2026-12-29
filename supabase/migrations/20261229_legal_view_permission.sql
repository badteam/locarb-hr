-- 29 Dec 2026 (Badr: «عبد الرحمن جميل المندوب اعمل له صلاحية الشؤون القانونية ... يشوف كل حاجة فيها، نماذج، عايز يطبع»)
-- Two new permissions for «الشؤون القانونية», so the section can be given to a role from the roles page:
--   legal_view  : read everything in the section (cases, papers, dates, owners' notes, comments, lawyers and fees, resignations)
--   legal_forms : fill, save and print the forms (company details stay owners-only to change)
-- Writing cases, uploading/deleting papers, comments, owners' notes, lawyers, fees, AI reading and deciding resignations stay owners-only.
-- Given to the role «مندوب المعاملات» only (its one member: عبدالرحمن جميل). Nobody else changes.
-- Backup before: private.roles_bak_20261229, private.permission_catalog_bak_20261229, private.legal_policies_bak_20261229
-- Rollback: 20261229_legal_view_permission_ROLLBACK.sql

insert into public.permission_catalog(key, label, sort_order, app) values
  ('legal_view',  'الشؤون القانونية: مشاهدة كل شي (القضايا والأوراق والمواعيد وملاحظات الملاك والمحامين والأتعاب والاستقالات) بدون تعديل', 640, 'legal'),
  ('legal_forms', 'الشؤون القانونية: تعبئة النماذج وحفظها وطباعتها (بيانات الشركة يعدلها المالك بس)', 641, 'legal')
on conflict (key) do update set label = excluded.label, sort_order = excluded.sort_order, app = excluded.app;

-- read everything in the section
do $$
declare t text;
begin
  foreach t in array array['legal_analyses','legal_cases','legal_comments','legal_events','legal_files','legal_lawyers',
                           'legal_owner_notes','legal_payments','legal_reminders'] loop
    execute format('drop policy if exists "legal_view read" on public.%I', t);
    execute format('create policy "legal_view read" on public.%I for select to authenticated using (private.has_perm(''legal_view''))', t);
  end loop;
end $$;

drop policy if exists "legal_view read" on public.legal_settings;
create policy "legal_view read" on public.legal_settings for select to authenticated
  using (private.has_perm('legal_view') or private.has_perm('legal_forms'));

drop policy if exists "legal_view read" on public.resignations;
create policy "legal_view read" on public.resignations for select to authenticated using (private.has_perm('legal_view'));

-- forms: read, add and edit their own (no delete)
drop policy if exists "legal_forms read" on public.legal_forms;
create policy "legal_forms read" on public.legal_forms for select to authenticated
  using (private.has_perm('legal_forms') or private.has_perm('legal_view'));
drop policy if exists "legal_forms add" on public.legal_forms;
create policy "legal_forms add" on public.legal_forms for insert to authenticated
  with check (private.has_perm('legal_forms') and created_by = private.current_employee_id());
drop policy if exists "legal_forms edit own" on public.legal_forms;
create policy "legal_forms edit own" on public.legal_forms for update to authenticated
  using (private.has_perm('legal_forms') and created_by = private.current_employee_id())
  with check (private.has_perm('legal_forms') and created_by = private.current_employee_id());

-- the private papers bucket: open (read only)
drop policy if exists "legal_view read files" on storage.objects;
create policy "legal_view read files" on storage.objects for select to authenticated
  using (bucket_id = 'legal' and private.has_perm('legal_view'));

-- resignation signatures only (not any other signature)
drop policy if exists "legal_view read resignation signatures" on storage.objects;
create policy "legal_view read resignation signatures" on storage.objects for select to authenticated
  using (bucket_id = 'signatures' and private.has_perm('legal_view')
         and exists (select 1 from public.resignations r where r.signature_path = storage.objects.name));

-- owners' names over their notes
create or replace function public.legal_owners()
 returns table(id uuid, full_name text)
 language sql stable security definer set search_path to 'public'
as $function$
  select e.id, e.full_name from public.employees e
  where (private.is_owner() or private.has_perm('legal_view')) and e.app_role = 'admin' and e.active order by e.full_name $function$;

-- give it to «مندوب المعاملات» (one member)
do $$
declare n int;
begin
  select count(*) into n from public.employees where role_id = 'a04e03ec-95e1-4c3f-855e-d90214839eac' and active;
  if n <> 1 then raise exception 'expected one member in مندوب المعاملات, found %', n; end if;
  update public.roles
     set permissions = (select array_agg(distinct p) from unnest(permissions || array['legal_view','legal_forms']) p)
   where id = 'a04e03ec-95e1-4c3f-855e-d90214839eac';
end $$;
