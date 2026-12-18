-- 18 Dec 2026 (Badr): vacuum «أقرب وقت» delivery by a cutoff hour instead of «24 hours».
--   order before 18:00 Kuwait -> tomorrow; from 18:00 -> the day after; an off day (Friday) moves it to the next day.
--   deliver_at = that date at the first delivery window hour (8:00 now).
-- Active only while vacuum_config.delivery has 'asap_cutoff' (set at the end). Without it the old 24 h rule stays.
-- NOT APPLIED until Badr approves the test page. Backups taken below.

create table if not exists private.bak20261218_vacuum_delivery as
  select now() at_, pg_get_functiondef('public.vacuum_place_order'::regproc) place_order,
         pg_get_functiondef('public.vacuum_set_delivery'::regproc) set_delivery,
         (select delivery from public.vacuum_config where id = 1) delivery;

do $$ declare d text; o text; n text; begin
  d := pg_get_functiondef('public.vacuum_place_order'::regproc);
  o := $o$    v_at := now() + make_interval(hours => coalesce((c.delivery->>'asap_hours')::int, 24));$o$;
  n := $n$    if c.delivery ? 'asap_cutoff' then
      v_local := ((now() at time zone 'Asia/Kuwait')::date
                  + case when extract(hour from now() at time zone 'Asia/Kuwait') < (c.delivery->>'asap_cutoff')::int then 1 else 2 end)
                 + make_interval(hours => coalesce((c.delivery->'windows'->0->>0)::int, 8));
      v_at := v_local at time zone 'Asia/Kuwait';
    else
      v_at := now() + make_interval(hours => coalesce((c.delivery->>'asap_hours')::int, 24));
    end if;$n$;
  if position(o in d) = 0 then raise exception 'vacuum_place_order changed, re-check before applying'; end if;
  execute replace(d, o, n);

  d := pg_get_functiondef('public.vacuum_set_delivery'::regproc);
  o := $o$'asap_hours', (p->>'asap_hours')::int,$o$;
  n := $n$'asap_hours', (p->>'asap_hours')::int, 'asap_cutoff', least(greatest(coalesce((p->>'asap_cutoff')::int, ((select delivery from vacuum_config where id = 1)->>'asap_cutoff')::int, 18), 0), 23),$n$;
  if position(o in d) = 0 then raise exception 'vacuum_set_delivery changed, re-check before applying'; end if;
  execute replace(d, o, n);
end $$;

update public.vacuum_config set delivery = delivery || '{"asap_cutoff": 18}'::jsonb, updated_at = now() where id = 1;

-- ROLLBACK: update vacuum_config set delivery = delivery - 'asap_cutoff' where id = 1;  (old 24 h rule is back at once)
--           full: execute the functions saved in private.bak20261218_vacuum_delivery.
