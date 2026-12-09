-- 20261210_keys_02_overview_badr_only
-- The keys page list (sanad_overview: last 4 + usage) = Badr only too. Only the keys page calls it.
do $$ declare d text; begin
  d := pg_get_functiondef('public.sanad_overview'::regproc);
  if position('private.is_owner()' in d) = 0 then raise exception 'no owner check'; end if;
  execute replace(d, 'private.is_owner()', 'private.is_keys_admin()');
end $$;
-- ROLLBACK: same block with the two names swapped.
