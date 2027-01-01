-- 1 Jan 2027 — «مهام الشفت» test copy: who sees it.
-- Badr, 1 Jan 22:06: «شغلها وأحمد حامد بعد والملاك».
-- Owners (app_role admin) already pass private.is_owner(). This gives the inspector permission to the two roles
-- that hold Manar (مدير الفروع) and Ahmed Hamed (مدير HR). Today those roles hold 3 active people: Manar, Ahmed and
-- one owner, so nobody else sees the page.
update public.roles set permissions = array_append(coalesce(permissions, '{}'), 'shift_tasks_inspect')
 where name in ('مدير الفروع', 'مدير HR') and not ('shift_tasks_inspect' = any(coalesce(permissions, '{}')));
-- ROLLBACK: update public.roles set permissions = array_remove(permissions, 'shift_tasks_inspect') where name in ('مدير الفروع', 'مدير HR');
-- (20270101_shift_tasks_test_ROLLBACK.sql also removes it from every role.)
