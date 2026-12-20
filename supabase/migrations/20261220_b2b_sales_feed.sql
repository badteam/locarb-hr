-- 20 Dec 2026: sales feed from B2B MERX (Odoo, locarb.saasmerx.com) after the move from Foodics on 17 Dec 2026.
-- b2b-sales-sync (edge function, pg_cron every 30 min) reads pos.order with the owner's B2B API key
-- (private.app_secrets 'b2b_api_key' + 'b2b_login', set from the portal Settings page) and calls public.b2b_apply.
-- b2b_sales_daily keeps one row per branch, day (Kuwait) and channel; sales_daily gets the day total (source 'b2b').
-- Channel 'foodics' holds what still lands on Foodics after the move (pre-move apps on 17 Dec, Jabriya's old till, Snoonu).
-- Rollback: 20261220_b2b_sales_feed_ROLLBACK.sql

alter table public.sales_daily drop constraint if exists sales_daily_source_check;
alter table public.sales_daily add constraint sales_daily_source_check
  check (source = any (array['excel','foodics','manual','b2b','grubtech']));

create table if not exists public.b2b_sales_daily (
  branch_id uuid not null references public.branches(id),
  sale_date date not null,
  channel text not null check (channel in ('counter','talabat','keeta','deliveroo','other_app','foodics')),
  order_count int not null default 0,
  net_sales numeric not null default 0,
  refund_amount numeric not null default 0,
  synced_at timestamptz not null default now(),
  primary key (branch_id, sale_date, channel)
);
alter table public.b2b_sales_daily enable row level security;
drop policy if exists b2b_sales_owner_read on public.b2b_sales_daily;
create policy b2b_sales_owner_read on public.b2b_sales_daily for select to authenticated using (private.is_owner());

create table if not exists private.b2b_branch_map (
  pattern text primary key,           -- matched (case-insensitive) inside the B2B till name (pos.config)
  branch_id uuid not null references public.branches(id)
);
insert into private.b2b_branch_map(pattern, branch_id)
select v.p, b.id from (values ('JABRIA','الجابرية'),('SABAH','صباح السالم'),('MAHBOUL','المهبولة'),('ARDIA','العارضيه'),('JAHRA','الجهراء')) v(p, n)
join public.branches b on trim(b.name) = v.n
on conflict (pattern) do nothing;

create table if not exists private.b2b_sync_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  ok boolean not null,
  orders int,
  days text,
  unknown_tills text[],
  error text
);

-- p_rows: [{"d":"YYYY-MM-DD","till":"<pos.config name>","ch":"talabat","n":12,"net":45.5,"ref":0}, ...]
create or replace function public.b2b_apply(p_rows jsonb, p_from date, p_to date, p_channel_set text[] default array['counter','talabat','keeta','deliveroo','other_app'])
returns json language plpgsql security definer set search_path = public, private as $$
declare v_from date := greatest(p_from, date '2026-12-17'); v_n int; v_unknown text[];
begin
  if p_to < v_from then return json_build_object('rows', 0, 'skipped', 'before 17 Dec'); end if;
  create temp table _r on commit drop as
    select r.d, (select m.branch_id from private.b2b_branch_map m where upper(r.till) like '%' || m.pattern || '%' order by length(m.pattern) desc limit 1) branch_id,
           r.till, r.ch, coalesce(r.n,0) n, coalesce(r.net,0) net, coalesce(r.ref,0) ref
    from jsonb_to_recordset(p_rows) as r(d date, till text, ch text, n int, net numeric, ref numeric)
    where r.d between v_from and p_to and r.ch = any(p_channel_set);
  select array_agg(distinct till) into v_unknown from _r where branch_id is null;
  -- refresh the window: rows of these channels that no longer exist in B2B go to zero
  update b2b_sales_daily s set order_count = 0, net_sales = 0, refund_amount = 0, synced_at = now()
   where s.sale_date between v_from and p_to and s.channel = any(p_channel_set)
     and not exists (select 1 from _r where _r.branch_id = s.branch_id and _r.d = s.sale_date and _r.ch = s.channel);
  insert into b2b_sales_daily(branch_id, sale_date, channel, order_count, net_sales, refund_amount, synced_at)
  select branch_id, d, ch, sum(n), round(sum(net),3), round(sum(ref),3), now() from _r where branch_id is not null group by 1,2,3
  on conflict (branch_id, sale_date, channel) do update set order_count = excluded.order_count, net_sales = excluded.net_sales,
    refund_amount = excluded.refund_amount, synced_at = now();
  get diagnostics v_n = row_count;
  insert into sales_daily(branch_id, sale_date, net_sales, gross_sales, order_count, return_amount, source)
  select branch_id, sale_date, round(sum(net_sales),3), round(sum(net_sales + refund_amount),3), sum(order_count), round(sum(refund_amount),3), 'b2b'
    from b2b_sales_daily where sale_date between v_from and p_to group by 1,2
  on conflict (branch_id, sale_date) do update set net_sales = excluded.net_sales, gross_sales = excluded.gross_sales,
    order_count = excluded.order_count, return_amount = excluded.return_amount, discount_amount = null, void_amount = null,
    source = 'b2b', imported_at = now();
  return json_build_object('rows', v_n, 'from', v_from, 'to', p_to, 'unknown_tills', coalesce(v_unknown, '{}'));
end $$;
revoke all on function public.b2b_apply(jsonb, date, date, text[]) from public, anon, authenticated;
grant execute on function public.b2b_apply(jsonb, date, date, text[]) to service_role;

create or replace function public.b2b_log(p_ok boolean, p_orders int, p_days text, p_unknown text[], p_error text)
returns void language sql security definer set search_path = private as $$
  insert into private.b2b_sync_log(ok, orders, days, unknown_tills, error) values (p_ok, p_orders, p_days, p_unknown, left(p_error, 500));
  delete from private.b2b_sync_log where at < now() - interval '30 days';
$$;
revoke all on function public.b2b_log(boolean, int, text, text[], text) from public, anon, authenticated;
grant execute on function public.b2b_log(boolean, int, text, text[], text) to service_role;

-- settings: the owner can save the B2B login + API key (never readable back, only the last 4)
create or replace function public.set_app_secret(p_key text, p_value text)
 returns json language plpgsql security definer set search_path to 'public', 'private' as $function$
begin
  if not private.is_keys_admin() then raise exception 'only the owner can change settings'; end if;
  if p_key not in ('anthropic_api_key', 'b2b_api_key', 'b2b_login') then raise exception 'unknown setting'; end if;
  if coalesce(trim(p_value),'') = '' then
    delete from private.app_secrets where key = p_key;
  else
    insert into private.app_secrets(key, value, updated_by, updated_at) values (p_key, trim(p_value), private.current_employee_id(), now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  end if;
  return public.app_settings_status();
end $function$;

create or replace function public.app_settings_status()
 returns json language sql stable security definer set search_path to 'public', 'private' as $function$
  select case when private.is_owner() then json_build_object(
    'anthropic_api_key', (select json_build_object('set', true, 'last4', right(value, 4), 'updated_at', s.updated_at, 'updated_by', e.full_name)
                          from private.app_secrets s left join employees e on e.id = s.updated_by where s.key = 'anthropic_api_key'),
    'b2b_api_key', (select json_build_object('set', true, 'last4', right(value, 4), 'updated_at', s.updated_at, 'updated_by', e.full_name)
                          from private.app_secrets s left join employees e on e.id = s.updated_by where s.key = 'b2b_api_key'),
    'b2b_login', (select value from private.app_secrets where key = 'b2b_login'),
    'b2b_last_sync', (select json_build_object('at', at, 'ok', ok, 'orders', orders, 'error', error) from private.b2b_sync_log order by id desc limit 1),
    'b2b_last_ok', (select max(at) from private.b2b_sync_log where ok)
  ) else null end
$function$;

-- token for pg_cron -> edge function
insert into private.app_secrets(key, value, updated_at)
values ('b2b_sync_token', encode(gen_random_bytes(24), 'hex'), now())
on conflict (key) do nothing;

select cron.unschedule('b2b-sales-sync') where exists (select 1 from cron.job where jobname = 'b2b-sales-sync');
select cron.schedule('b2b-sales-sync', '7,37 * * * *', $c$
select net.http_post(
  url := 'https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/b2b-sales-sync',
  headers := jsonb_build_object('Content-Type','application/json','x-cron-token',(select value from private.app_secrets where key='b2b_sync_token')),
  body := '{}'::jsonb, timeout_milliseconds := 120000)
$c$);
