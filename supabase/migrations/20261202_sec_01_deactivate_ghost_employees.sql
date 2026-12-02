-- Security fix 1a (Badr approved 2026-12-02).
-- Three employee records that are not real people were still "active" with no login,
-- so the public activate-account function could have created a login for them.
-- They are kept (payslip / leave / notification rows point to them) and only marked inactive.
--   aa043b22-605f-4948-9d36-8c841b89a0a6  Tariq Muhammad Amin Hanafi
--   6373ab83-00fe-4f33-b51b-861b6ca67191  راجيب باله
--   26f63de7-1368-4097-87bc-d169f6c69861  "admin" (role مدير HR, branch manager flag, no phone, no login)
-- Checked: none of them ever punched/attended, none is in private.tg_owners, no function
-- refers to them by id/email. "admin" only received branch-manager punch alerts that nobody
-- could read (no login); punch_alert always also notifies manage_attendance holders.
--
-- Backup: private.employees_backup_20261202 (full rows before the change)
-- Rollback:
--   update public.employees e set active = b.active from private.employees_backup_20261202 b where b.id = e.id;

create table if not exists private.employees_backup_20261202 as
  select now() as backed_up_at, e.* from public.employees e where false;
alter table private.employees_backup_20261202 enable row level security;

insert into private.employees_backup_20261202
  select now(), e.* from public.employees e
  where e.id in ('aa043b22-605f-4948-9d36-8c841b89a0a6','6373ab83-00fe-4f33-b51b-861b6ca67191','26f63de7-1368-4097-87bc-d169f6c69861');

update public.employees set active = false
 where id in ('aa043b22-605f-4948-9d36-8c841b89a0a6','6373ab83-00fe-4f33-b51b-861b6ca67191','26f63de7-1368-4097-87bc-d169f6c69861')
   and user_id is null;
