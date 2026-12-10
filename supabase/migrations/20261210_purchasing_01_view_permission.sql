-- 20261210_purchasing_01_view_permission
-- Badr (10 Dec 2026): Manar (role مدير الفروع, the only person in it) can open «مشتريات» and follow it, read-only.
insert into permission_catalog(key, label, sort_order, app)
values ('purchasing_view', 'مشتريات: مشاهدة ومتابعة (بدون تعديل)', 900, 'purchasing')
on conflict (key) do update set label = excluded.label, app = excluded.app;
update roles set permissions = array_append(permissions, 'purchasing_view')
 where name = 'مدير الفروع' and not ('purchasing_view' = any(coalesce(permissions,'{}')));
create policy purchasing_view_read on public.proc_cases     for select using (private.has_perm('purchasing_view'));
create policy purchasing_view_read on public.proc_suppliers for select using (private.has_perm('purchasing_view'));
create policy purchasing_view_read on public.proc_events    for select using (private.has_perm('purchasing_view'));
create policy purchasing_view_read on public.proc_questions for select using (private.has_perm('purchasing_view'));
create policy purchasing_view_read on public.proc_files     for select using (private.has_perm('purchasing_view'));
create policy procurement_view_read on storage.objects for select using (bucket_id = 'procurement' and private.has_perm('purchasing_view'));
-- ROLLBACK: drop the 6 policies; remove 'purchasing_view' from the role; delete the catalog row.
