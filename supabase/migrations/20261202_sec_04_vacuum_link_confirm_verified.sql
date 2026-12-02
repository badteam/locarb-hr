-- Security fix 4 (Badr approved 2026-12-02): second vacuum account-takeover path.
-- Before: public.vacuum_link_confirm (called by the vacuum shop "حسابي" page) let ANY signed-in account
-- (e.g. Google) link a phone number to itself with no proof when the number had no orders yet, or no
-- customer row at all. Numbers with past orders needed an order number, but vacuum order numbers are
-- short sequential "V1473"-style numbers (guessable, printed on receipts/WhatsApp), so that was not
-- real proof either.
-- After: a phone can be linked to an account ONLY when that account is the WhatsApp-verified account for
-- the same number (email <phone>@phone.locarbkw.com, created by vac-wa-login only after the WhatsApp
-- code is checked). Everyone else gets {ok:false, error:'need_wa_verify', message:'لازم تأكد رقمك برمز الواتساب أول'}.
-- The order-number check is dropped (p_order_no is still accepted so the page keeps working, but ignored).
-- Accounts already linked to that phone still succeed (name update), 'taken' / 'already_linked' /
-- 'bad_phone' unchanged. Path forward for users: sign in on the shop with the WhatsApp code
-- (vac-wa-login) — it links the number to the WhatsApp account automatically.
-- vac-wa-login, vac_otp_*, vacuum-order: unchanged.
--
-- Backup: private.fn_backups row name = 'public.vacuum_link_confirm before sec_04 20261202'
-- Rollback:
--   do $r$ begin execute (select def from private.fn_backups
--     where name = 'public.vacuum_link_confirm before sec_04 20261202' order by saved_at desc limit 1); end $r$;

insert into private.fn_backups(name, def)
select 'public.vacuum_link_confirm before sec_04 20261202', pg_get_functiondef('public.vacuum_link_confirm(text,text,text)'::regprocedure);

create or replace function public.vacuum_link_confirm(p_phone text, p_name text default null::text, p_order_no text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'private'
as $function$
declare v_uid uuid := auth.uid(); v_phone text := private.vac_phone(private.vac_digits(p_phone));
  c vacuum_customers; u auth.users;
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  if v_phone is null or length(v_phone) <> 8 then return jsonb_build_object('ok', false, 'error', 'bad_phone'); end if;
  if exists (select 1 from vacuum_customers where user_id = v_uid and phone <> v_phone) then
    return jsonb_build_object('ok', false, 'error', 'already_linked');
  end if;
  select * into u from auth.users where id = v_uid;
  select * into c from vacuum_customers where phone = v_phone;
  if c.id is not null and c.user_id is not null and c.user_id <> v_uid then
    return jsonb_build_object('ok', false, 'error', 'taken');
  end if;
  -- proof: already this account's number, or this account is the WhatsApp-verified account for the number
  if not (coalesce(c.user_id = v_uid, false) or lower(coalesce(u.email, '')) = v_phone || '@phone.locarbkw.com') then
    return jsonb_build_object('ok', false, 'error', 'need_wa_verify',
      'message', 'لازم تأكد رقمك برمز الواتساب أول', 'message_en', 'Please verify your number with the WhatsApp code first');
  end if;
  if c.id is not null then
    update vacuum_customers set user_id = v_uid, email = coalesce(u.email, email),
      name = coalesce(nullif(trim(p_name),''), name, u.raw_user_meta_data->>'full_name'),
      auth_provider = coalesce(auth_provider, 'whatsapp'), linked_at = coalesce(linked_at, now()), updated_at = now()
    where id = c.id;
  else
    insert into vacuum_customers(phone, name, email, user_id, auth_provider, linked_at)
    values (v_phone, coalesce(nullif(trim(p_name),''), u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
            u.email, v_uid, 'whatsapp', now());
  end if;
  return jsonb_build_object('ok', true, 'me', public.vacuum_me());
end $function$;

revoke all on function public.vacuum_link_confirm(text, text, text) from public, anon;
grant execute on function public.vacuum_link_confirm(text, text, text) to authenticated, service_role;
