-- Stage 2 of moving WhatsApp from Rabt to Meta (Badr 23/12/2026, «ابدأ المرحلة الثانية»). APP project ismnxzvywbhboxgiiuqh.
-- A store-only table for the new Meta listener (edge fn wa-meta-hook). Nothing reads it yet; it changes nothing in the bot or the portal.
-- Undo: drop table public.wa_meta_events; drop function public.meta_hook_info(); select cron.unschedule('locarb-wa-meta-purge');
--       delete from private_settings where key in ('meta_verify_token','meta_app_secret','meta_access_token'); and restore secret_set's old key list.

create table if not exists public.wa_meta_events (
  id bigserial primary key,
  received_at timestamptz not null default now(),
  field text not null,                 -- 'messages' (customer → us) or 'smb_message_echoes' (team typed it in the phone app)
  wamid text not null,
  from_me boolean not null default false,
  phone text,
  msg_type text,
  body text,
  context_id text,                     -- the quoted message (WhatsApp "reply")
  context_from text,
  phone_number_id text,
  ts timestamptz,
  payload jsonb,
  constraint wa_meta_events_field_wamid unique (field, wamid)
);
create index if not exists wa_meta_events_phone_ts on public.wa_meta_events (phone, ts desc);
alter table public.wa_meta_events enable row level security;   -- no policies: service role only
revoke all on public.wa_meta_events from anon, authenticated;
revoke all on sequence public.wa_meta_events_id_seq from anon, authenticated;

-- The handshake word Meta sends back when the webhook is added (not a password; only proves the URL is ours).
insert into public.private_settings (key, value)
select 'meta_verify_token', encode(extensions.gen_random_bytes(24), 'hex')
where not exists (select 1 from public.private_settings where key = 'meta_verify_token');

-- Owners can now save the two Meta keys from the dashboard's keys panel (same panel as Rabt's keys).
CREATE OR REPLACE FUNCTION public.secret_set(p_key text, p_value text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_staff(array['owner']::staff_role[]) then raise exception 'للمالك بس'; end if;
  if p_key not in ('tap_secret_key','rabt_api_key','rabt_webhook_secret','ai_api_key',
                   'smtp_host','smtp_port','smtp_user','smtp_pass','smtp_from','otp_demo_phone','otp_demo_code',
                   'meta_app_secret','meta_access_token') then raise exception 'مفتاح غير معروف'; end if;
  if coalesce(trim(p_value), '') = '' then delete from private_settings where key = p_key;
  else insert into private_settings(key, value) values (p_key, trim(p_value)) on conflict (key) do update set value = excluded.value, updated_at = now(); end if;
  insert into settings(key, value) values ('tap_enabled', to_jsonb(exists(select 1 from private_settings where key = 'tap_secret_key')))
  on conflict (key) do update set value = excluded.value;
  perform alert_add('danger', 'secret', 'تغيّر مفتاح (' || p_key || ')', null, null, null, null, (select name from staff where user_id = auth.uid()));
end $function$;

-- What the owner pastes into the Meta app's webhook screen, and whether anything has arrived. Owners only.
create or replace function public.meta_hook_info()
returns jsonb language plpgsql security definer set search_path to 'public' stable as $$
begin
  if not public.is_staff(array['owner']::staff_role[]) then raise exception 'للمالك بس'; end if;
  return jsonb_build_object(
    'callback_url', 'https://ismnxzvywbhboxgiiuqh.supabase.co/functions/v1/wa-meta-hook',
    'verify_token', (select value from private_settings where key = 'meta_verify_token'),
    'waba_id', '508547042337383',
    'events_24h', (select count(*) from wa_meta_events where received_at > now() - interval '24 hours'),
    'echoes_24h', (select count(*) from wa_meta_events where field = 'smb_message_echoes' and received_at > now() - interval '24 hours'),
    'quotes_24h', (select count(*) from wa_meta_events where context_id is not null and received_at > now() - interval '24 hours'),
    'last_at', (select max(received_at) from wa_meta_events));
end $$;
revoke all on function public.meta_hook_info() from public, anon;
grant execute on function public.meta_hook_info() to authenticated;

-- Keep customer messages here 30 days only (it is a test copy; the real record stays in wa_messages).
select cron.schedule('locarb-wa-meta-purge', '17 0 * * *', $$delete from public.wa_meta_events where received_at < now() - interval '30 days'$$);
