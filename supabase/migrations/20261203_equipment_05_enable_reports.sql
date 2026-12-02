-- Badr 2026-12-03 "فعّل": staff and branch managers can report broken equipment (QR page). HR already has the equipment permissions.
update public.roles set permissions = array_append(coalesce(permissions, '{}'), 'equipment_report')
 where name in ('موظف', 'مدير فرع') and not ('equipment_report' = any(coalesce(permissions, '{}')));
