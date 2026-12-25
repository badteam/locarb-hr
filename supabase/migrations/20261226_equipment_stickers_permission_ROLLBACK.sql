-- undo 20261226_equipment_stickers_permission.sql
update public.roles set permissions = array_remove(permissions, 'equipment_stickers') where 'equipment_stickers' = any(permissions);
drop function if exists public.equipment_sticker_list();
delete from public.permission_catalog where key = 'equipment_stickers';
