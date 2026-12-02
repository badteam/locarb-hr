-- Security fix 3 (Badr approved 2026-12-02): vacuum account takeover.
-- Before: when a signed-in customer (e.g. Google) placed a vacuum order with a phone number that had
-- no earlier orders, private.vacuum_attach_user linked that phone's customer record to the account
-- without any proof the person owns the phone. Whoever typed a stranger's new number first would then
-- see that number's later orders (name, address) in their account.
-- After: the order itself is still tied to the account that placed it (vacuum_orders.user_id), but the
-- phone/customer record is linked ONLY when the account proved the phone through the WhatsApp code login
-- (vac-wa-login creates the account as <phone>@phone.locarbkw.com only after the code is verified).
-- Accounts that already own the phone need nothing. Google accounts can still link an older number
-- through the existing order-number check (vacuum_link_confirm) — unchanged.
-- vacuum-order edge function: unchanged.
--
-- Backup: private.fn_backups row name = 'private.vacuum_attach_user before sec_03 20261202'
-- Rollback:
--   do $r$ begin execute (select def from private.fn_backups
--     where name = 'private.vacuum_attach_user before sec_03 20261202' order by saved_at desc limit 1); end $r$;

insert into private.fn_backups(name, def)
select 'private.vacuum_attach_user before sec_03 20261202', pg_get_functiondef('private.vacuum_attach_user(text,uuid)'::regprocedure);

create or replace function private.vacuum_attach_user(p_no text, p_uid uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'private'
as $function$
declare o vacuum_orders; c vacuum_customers; u auth.users;
begin
  if p_uid is null then return; end if;
  select * into o from vacuum_orders where no = p_no;
  if o.id is null then return; end if;
  -- the order belongs to the account that placed it
  update vacuum_orders set user_id = p_uid where id = o.id;
  select * into c from vacuum_customers where id = o.customer_id;
  if c.id is null or c.user_id is not null then return; end if;   -- already owned (by this account or another): leave it
  if exists (select 1 from vacuum_customers where user_id = p_uid) then return; end if;
  select * into u from auth.users where id = p_uid;
  -- link the phone only with proof: the account was created by the WhatsApp code login for this exact number
  if u.id is null or lower(coalesce(u.email, '')) <> c.phone || '@phone.locarbkw.com' then return; end if;
  update vacuum_customers set user_id = p_uid, email = coalesce(u.email, email),
    auth_provider = coalesce(auth_provider, 'whatsapp'), linked_at = now(), updated_at = now() where id = c.id;
end $function$;

revoke all on function private.vacuum_attach_user(text, uuid) from public, anon, authenticated;
