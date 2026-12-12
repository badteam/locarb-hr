-- APP project (ismnxzvywbhboxgiiuqh) — NOT the HR project.
-- Subscription totals for the LoCarb Claude connector (claude-app edge function).
-- Counts only: no customer names, phones, addresses or notes. Revenue only when p_fin.
-- Called only by the claude-app function with the service role.

create or replace function public.claude_subs_stats(p_days integer default 30, p_fin boolean default false)
 returns jsonb language sql stable security definer set search_path to 'public'
as $$
with p as (select greatest(1, least(90, coalesce(p_days, 30)))::int as days),
d as (select (now() at time zone 'Asia/Kuwait')::date as today,
             (now() at time zone 'Asia/Kuwait')::date - (select days from p) as since),
live as (select s.* from subscriptions s, d where s.status = 'active' and d.today between s.start_date and s.end_date)
select jsonb_build_object(
 'days', (select days from p), 'from', (select since from d), 'to', (select today from d),
 'active_now', (select count(*) from live),
 'active_by_plan', (select coalesce(jsonb_agg(jsonb_build_object('plan', plan, 'subscriptions', n) order by n desc), '[]'::jsonb)
    from (select coalesce(pl.name_ar, '—') as plan, count(*) n from live l left join plans pl on pl.id = l.plan_id group by 1) x),
 'by_status_now', (select jsonb_object_agg(status, n) from (select status::text, count(*) n from subscriptions group by 1) x),
 'new_in_period', (select count(*) from subscriptions s, d where (s.created_at at time zone 'Asia/Kuwait')::date > d.since and s.status <> 'pending_payment'),
 'new_by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'new', n) order by day), '[]'::jsonb)
    from (select (s.created_at at time zone 'Asia/Kuwait')::date as day, count(*) n from subscriptions s, d
          where (s.created_at at time zone 'Asia/Kuwait')::date > d.since and s.status <> 'pending_payment' group by 1) x),
 'cancelled_in_period', (select count(*) from subscriptions s, d where (s.cancelled_at at time zone 'Asia/Kuwait')::date > d.since),
 'ending_next_7_days', (select count(*) from live l, d where l.end_date between d.today and d.today + 7),
 'deliveries', (select jsonb_object_agg(status, n) from (select o.status::text, count(*) n from orders o, d
    where o.day > d.since and o.day <= d.today group by 1) x),
 'ratings', (select jsonb_build_object('count', count(*), 'average', round(avg(o.rating)::numeric, 2),
    'stars', jsonb_build_object('1', count(*) filter (where o.rating = 1), '2', count(*) filter (where o.rating = 2),
      '3', count(*) filter (where o.rating = 3), '4', count(*) filter (where o.rating = 4), '5', count(*) filter (where o.rating = 5)))
    from orders o, d where o.rating is not null and (o.rated_at at time zone 'Asia/Kuwait')::date > d.since),
 'revenue', case when p_fin then (select jsonb_build_object('paid_kwd', round(coalesce(sum(s.total), 0), 3), 'paid_subscriptions', count(*),
    'average_kwd', round(avg(s.total), 3), 'refunds_kwd', (select round(coalesce(sum(refund_amount), 0), 3) from subscriptions c, d
       where (c.cancelled_at at time zone 'Asia/Kuwait')::date > d.since))
    from subscriptions s, d where (s.paid_at at time zone 'Asia/Kuwait')::date > d.since) end
);
$$;

revoke all on function public.claude_subs_stats(integer, boolean) from public, anon, authenticated;
grant execute on function public.claude_subs_stats(integer, boolean) to service_role;

-- ROLLBACK:
-- drop function if exists public.claude_subs_stats(integer, boolean);
