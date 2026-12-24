-- Empty stand-in for the live tables this change touches (same column names and checks, 23 Dec 2026). Made-up customers only.
set client_min_messages = warning;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema private; create schema cron; create schema net;
create table cron.job(jobname text, schedule text, command text);
create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ insert into cron.job values (a, b, c) returning 1::bigint $$;
create function cron.unschedule(a text) returns boolean language sql as $$ delete from cron.job where jobname = a returning true $$;
create table net._http_response(id bigint primary key, status_code int, content text);
create sequence net.q;
create table net.sent(id bigint, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.sent values (nextval('net.q'), body) returning id $$;
create table private.app_secrets(key text, value text);
create table customers(id uuid primary key default gen_random_uuid(), phone text, name text, created_at timestamptz default now(), bezat_hold boolean not null default false, ref_code text);
create table customer_links(customer_id uuid, source text, external_id text, info jsonb);
create table employees(id uuid, name_ar text, full_name text);
create table vacuum_orders(id uuid default gen_random_uuid(), no text, phone text, status text, pay text default 'tap', pay_status text, total numeric default 20, created_at timestamptz);
create table private.bezat_sub_sync(sub_id text, customer_id uuid, paid_at timestamptz, cancelled_at timestamptz, end_date date, status text);
create table bezat_config(id int primary key, "on" boolean default true, redeem_on boolean default true, min_redeem_points int default 500, point_value_kd numeric default .001, expire_months int default 1, expire_grace_from timestamptz);
insert into bezat_config(id) values (1);
create table bezat_ledger(id bigint generated always as identity primary key, customer_id uuid references customers(id), delta_points int check (delta_points <> 0), reason text check (reason in ('earn','redeem','gift','adjust','expire','refund')),
  cat text default 'manual' check (cat in ('earn','redeem','gift','manual')), source text default 'vacuum', ref text, note text, actor text, actor_emp uuid, created_at timestamptz default now());
create table bezat_notify_rules(kind text primary key, title_ar text, on_ boolean default false, auto boolean default false, message text, params jsonb default '{}', updated_at timestamptz, updated_by uuid);
create table bezat_notify_queue(id bigint generated always as identity primary key, kind text, customer_id uuid references customers(id), message text, gift_points int default 0, status text default 'pending', channel text, created_at timestamptz default now(), decided_by uuid, decided_at timestamptz, sent_at timestamptz, err text);
create table bezat_wa_outbox(id bigint generated always as identity primary key, order_no text, kind text default 'receipt', phone text, template text, vars jsonb, payload jsonb, status text check (status in ('dry_run','queued','sent','failed','skipped')), req_id bigint, resp text, created_at timestamptz default now(), sent_at timestamptz, unique(order_no, kind));
create table private.bezat_pass_regs(device_id text, serial uuid, push_token text);
create table private.bezat_pass_state(serial uuid primary key, message text);
create function private.bezat_pass_touch(p_cid uuid, p_message text default null) returns void language sql as $$ insert into private.bezat_pass_state values (p_cid, p_message) on conflict (serial) do update set message = excluded.message $$;
create function private.bezat_norm_phone(p text) returns text language sql immutable as $$ select right(regexp_replace(coalesce(p,''),'\D','','g'),8) $$;
create function private.bezat_balance(p_customer uuid) returns int language sql stable as $$ select coalesce(sum(delta_points),0)::int from bezat_ledger where customer_id = p_customer $$;
-- text carriers: only the lines the migration edits
create function private.bezat_expire_run() returns int language sql as $$ select 0 $$;
create function private.bezat_notify_send(p_id bigint) returns void language sql as $$ select $$;
create function public.bezat_pass_data(p_ticket text) returns jsonb language plpgsql as $f$ declare cu customers; v_pend int := 0; begin select * into cu from customers where phone = p_ticket; return jsonb_build_object('pending', v_pend, 'hold', cu.bezat_hold, 'x', 1); end $f$;
create function public.vacuum_profile() returns jsonb language plpgsql as $f$ declare cfg bezat_config; v_cid uuid; begin select id into v_cid from customers limit 1; return jsonb_build_object('bezat', jsonb_build_object('on', coalesce(cfg."on", false), 'b', 1)); end $f$;
create function private.vacuum_offer_info() returns json language sql as $f$ select json_build_object('rule_ar', 'البيزات هدية من لوكارب مو فلوس، لا تذكر لها قيمة بالدينار. رصيدك صالح شهر من آخر طلب، وكل طلب يجدد رصيدك كامل شهر ويزيد عليه بيزات جديدة، وإذا مر شهر بدون طلب ينتهي الرصيد كامل. ما نقدر نمدد أكثر من شهر لأن عروضنا مرتبطة بأسعار السوق وتقلباتها.', 'say_ar', 'وصاحب الكود ياخذ بيزات على أول طلب لصاحبه بس. بعض أكواد') $f$;
