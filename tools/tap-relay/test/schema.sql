create schema private; create schema sanad;
create table roles(id int primary key, permissions text[]);
create table employees(id int primary key, full_name text, app_role text, role_id int, user_id uuid, active bool);
create table notifications(id serial, employee_id int, title text, body text, link text);
create table sanad.api_keys(id text, last4 text, active bool);
create table private.app_secrets(key text primary key, value text, updated_by uuid, updated_at timestamptz default now());
create table private.tap_charges(charge_id text primary key, slot text not null, status text, amount numeric, currency text, refunded numeric,
  charged_at timestamptz, customer_name text, customer_phone text, method text, description text, receipt text, order_ref text, raw_fee numeric, synced_at timestamptz default now());
create table private.tap_sync_log(slot text, from_ts timestamptz, to_ts timestamptz, rows int, pages int, note text);
create table private.tap_refunds(id uuid primary key default gen_random_uuid(), slot text, charge_id text, charge_amount numeric, currency text default 'KWD',
  charge_at timestamptz, customer_name text, customer_phone text, description text, amount numeric, reason text, status text default 'pending', requested_by uuid,
  requested_by_name text, requested_at timestamptz default now(), decided_by uuid, decided_by_name text, decided_at timestamptz, decision_note text, tap_refund_id text, tap_status text, error text);
create function private.notify_perm(text,text,text,text) returns void language sql as 'select null::void';
create function public.tap_service_secret(p_slot text) returns text language sql as $$ select case when p_slot in ('68020531','68020530','897543') then 'sk_test_fake_key_'||p_slot end $$;
insert into roles values (1,'{refunds}');
insert into employees values (1,'Staff','employee',1,'11111111-1111-1111-1111-111111111111',true);
insert into employees values (2,'Owner','admin',null,'22222222-2222-2222-2222-222222222222',true);
create unique index tap_refunds_one_open on private.tap_refunds(charge_id) where status in ('pending','processing');
-- our copy stops 14 days ago, as it did on the live system
insert into private.tap_charges(charge_id,slot,status,amount,currency,charged_at,customer_phone,synced_at)
  values ('chg_OLD','897543','CAPTURED',10,'KWD',now()-interval '40 days','96555550001',now()-interval '14 days');
