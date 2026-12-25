-- Applied live 26 Dec 2026 after Badr's yes (00:13): Manar opens the print page for all branches.
-- Print-only permission: opens the branch sticker card at /equipment and nothing else.
-- No fault alerts, no reports, no editing, no prices, serials or technician phones.
insert into public.permission_catalog (key, label, sort_order, app)
values ('equipment_stickers', 'طباعة ستيكرات المعدات بس (بدون تعديل ولا تنبيهات)', 26, 'hr') on conflict (key) do nothing;

create or replace function public.equipment_sticker_list() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'code', q.code, 'branch_id', q.branch_id, 'kind', q.kind, 'name', q.name,
           'name_en', q.name_en, 'sticker_name', q.sticker_name, 'sticker_note', q.sticker_note, 'brand', q.brand, 'model', q.model,
           'min_temp', q.min_temp, 'max_temp', q.max_temp, 'status', q.status, 'has_sticker', q.has_sticker) order by q.code), '[]'::jsonb)
    from equipment q
   where q.active and q.has_sticker and private.perm_on_branch('equipment_stickers', q.branch_id)
$$;
revoke all on function public.equipment_sticker_list() from public, anon;
grant execute on function public.equipment_sticker_list() to authenticated;

update public.roles set permissions = array_append(permissions, 'equipment_stickers')
 where name = 'مدير الفروع' and not ('equipment_stickers' = any(permissions));
