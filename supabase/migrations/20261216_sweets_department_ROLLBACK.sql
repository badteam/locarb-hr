-- ROLLBACK for 20261216_sweets_department.sql (only while it has no stock, orders or production)
update public.branches set active = false where name = 'قسم الحلويات';
