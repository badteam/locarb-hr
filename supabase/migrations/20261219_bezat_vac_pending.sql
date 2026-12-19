-- 19 Dec 2026 (Claude, approved by Badr «ضيف»)
-- 1) Bug fix: private.bezat_ref_vac looked up the friend's first order with
--    vacuum_orders.customer_id = customers.id, but vacuum_orders.customer_id holds vacuum_customers.id.
--    So no friend gift (1,000) and no referrer points were ever paid. Match by phone instead.
-- 2) New private.bezat_vac_pending(customer): Bezat a customer will get when his open vacuum orders
--    are delivered (order points + first-order gift + quantity gift + friend-code gift).
--    vacuum_profile() returns it as bezat.vac_pending, shown on /vacuum/me under the balance.
-- ROLLBACK: see 20261219_bezat_vac_pending_ROLLBACK.sql (restores private.bak20261219_bezat_ref_vac
--    and private.bak20261219_vacuum_profile, drops private.bezat_vac_pending).

do $$ begin
  execute replace(pg_get_functiondef('private.bezat_ref_vac(uuid,uuid,boolean)'::regprocedure),
                  'private.bezat_ref_vac(', 'private.bak20261219_bezat_ref_vac(');
  execute replace(pg_get_functiondef('public.vacuum_profile()'::regprocedure),
                  'public.vacuum_profile(', 'private.bak20261219_vacuum_profile(');
end $$;

do $$
declare d text := pg_get_functiondef('private.bezat_ref_vac(uuid,uuid,boolean)'::regprocedure);
        old text := $o$   where customer_id = p_cid and status <> 'cancel'$o$;
        new text := $n$   where private.bezat_norm_phone(phone) = private.bezat_norm_phone((select phone from customers where id = p_cid))
     and status <> 'cancel'$n$;
begin
  if position(old in d) = 0 then raise exception 'bezat_ref_vac: expected text not found'; end if;
  execute replace(d, old, new);
end $$;

create or replace function private.bezat_vac_pending(p_cid uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'private' as $$
declare c bezat_config; v_phone text; o record; r bezat_referrals; v_out jsonb := '[]'::jsonb;
        v_pts int; v_earn int; v_wel int; v_qty int; v_ref int; v_first_done boolean; v_ref_first uuid;
        v_gift_used boolean := false; v_ref_used boolean := false;
begin
  select * into c from bezat_config where id = 1;
  if p_cid is null or not coalesce(c."on", false) then return v_out; end if;
  select private.bezat_norm_phone(phone) into v_phone from customers where id = p_cid;
  if v_phone is null then return v_out; end if;
  select * into r from bezat_referrals where friend_id = p_cid;
  -- the friend's first valid order since the code was used (same rule as bezat_ref_vac)
  if r.friend_id is not null then
    select id into v_ref_first from vacuum_orders
     where private.bezat_norm_phone(phone) = v_phone and status <> 'cancel' and coalesce(pay_status,'') <> 'failed'
       and created_at >= r.created_at - interval '1 hour' order by created_at, no limit 1;
  end if;
  v_first_done := exists (select 1 from bezat_ledger l where l.customer_id = p_cid and l.cat = 'gift' group by l.ref having sum(l.delta_points) > 0);

  for o in select * from vacuum_orders x
            where private.bezat_norm_phone(x.phone) = v_phone and x.status not in ('done', 'cancel')
              and coalesce(x.pay_status, '') <> 'failed' and (x.pay_status = 'paid' or x.pay <> 'tap')
              and x.created_at > now() - interval '21 days'
            order by x.created_at, x.no loop
    v_earn := private.bezat_earn_for(o.total - coalesce(o.delivery_fee, 0));
    v_wel := 0; v_qty := 0; v_ref := 0;
    if not v_first_done and not v_gift_used and c.welcome_gift_points > 0
       and not exists (select 1 from vacuum_orders x where x.id <> o.id and private.bezat_norm_phone(x.phone) = v_phone
                         and x.status <> 'cancel' and (x.pay_status = 'paid' or x.status = 'done') and x.created_at < o.created_at) then
      v_wel := c.welcome_gift_points; v_gift_used := true;
    end if;
    if c.qty_bonus_points > 0 and c.qty_bonus_since is not null and o.created_at >= c.qty_bonus_since
       and coalesce(o.meals_count, 0) >= c.qty_bonus_meals then v_qty := c.qty_bonus_points; end if;
    if r.friend_id is not null and r.vac_new and not v_ref_used and r.status <> 'rejected' and c.referral_on and o.id = v_ref_first
       and coalesce(o.special_kd, 0) = 0 and private.bezat_ref_open(r.referrer_id)
       and not exists (select 1 from bezat_ledger where customer_id = p_cid and source = 'referral_friend' and delta_points > 0) then
      v_ref := coalesce((private.bezat_ref_rule(r.referrer_id)).friend_points, c.referral_friend_points, 1000); v_ref_used := true;
    end if;
    v_pts := v_earn + v_wel + v_qty + greatest(v_ref, 0);
    if v_pts > 0 then
      v_out := v_out || jsonb_build_object('no', o.no, 'points', v_pts, 'earn', v_earn, 'welcome', v_wel, 'qty', v_qty, 'friend', greatest(v_ref, 0));
    end if;
  end loop;
  return v_out;
exception when others then return '[]'::jsonb;
end $$;
revoke all on function private.bezat_vac_pending(uuid) from public, anon, authenticated;

do $$
declare d text := pg_get_functiondef('public.vacuum_profile()'::regprocedure);
        old text := $o$'pending', private.bezat_sub_pending(v_cid),$o$;
        new text := $n$'pending', private.bezat_sub_pending(v_cid), 'vac_pending', private.bezat_vac_pending(v_cid),$n$;
begin
  if position(old in d) = 0 then raise exception 'vacuum_profile: expected text not found'; end if;
  execute replace(d, old, new);
end $$;
