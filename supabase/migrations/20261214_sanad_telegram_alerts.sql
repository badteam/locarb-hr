-- سند → تليجرام (14 Dec 2026, Claude for Badr). NOT APPLIED until Badr says yes.
-- What it adds:
-- * monitor_settings: tg_enabled (OFF by default), tg_repeat_minutes (5), tg_chat_ids (empty = Badr's private chat with the owners bot).
-- * monitor_incidents: Telegram bookkeeping per incident (how many alerts, last send, the last alert's message ids,
--   when/who pressed «أوقف التنبيه», when the «رجع يشتغل» message went out).
-- * public.monitor_tg_recipients(): chat ids to alert (service role only).
-- * public.monitor_tg_ack(first id, last id, telegram user): stops the repeats for the incidents of one alert message
--   (service role only; only an active owner in private.tg_owners can stop it).
-- The sending itself is in the edge function monitor-run (v4); the button press is caught by owners-telegram-in (v2).
-- Uses the existing owners bot (token already in private.app_secrets 'tg_bot_token'): no new bot, no new secret.

alter table public.monitor_settings
  add column if not exists tg_enabled boolean not null default false,
  add column if not exists tg_repeat_minutes int not null default 5,
  add column if not exists tg_chat_ids bigint[];

do $$ begin
  alter table public.monitor_settings add constraint monitor_settings_tg_repeat_chk check (tg_repeat_minutes between 1 and 120);
exception when duplicate_object then null; end $$;

alter table public.monitor_incidents
  add column if not exists tg_sent_count int not null default 0,
  add column if not exists tg_last_sent_at timestamptz,
  add column if not exists tg_last_msgs jsonb not null default '[]'::jsonb,
  add column if not exists tg_acked_at timestamptz,
  add column if not exists tg_acked_by bigint,
  add column if not exists tg_up_sent_at timestamptz;

create or replace function public.monitor_tg_recipients()
returns bigint[]
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare ids bigint[];
begin
  if coalesce(current_setting('request.jwt.claims', true)::json->>'role', '') <> 'service_role' then
    raise exception 'not allowed';
  end if;
  select tg_chat_ids into ids from monitor_settings where id = 1;
  if ids is null or cardinality(ids) = 0 then
    select array_agg(tg_user_id) into ids from private.tg_owners where is_badr and active and tg_user_id is not null;
  end if;
  return coalesce(ids, '{}');
end $$;

create or replace function public.monitor_tg_ack(p_from bigint, p_to bigint, p_uid bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare who text; names jsonb; msgs jsonb; n int;
begin
  -- One alert message can list several incidents: its button carries the first and last incident id.
  -- Pressing it stops the repeats for every not-yet-stopped incident in that range.
  if coalesce(current_setting('request.jwt.claims', true)::json->>'role', '') <> 'service_role' then
    raise exception 'not allowed';
  end if;
  select name into who from private.tg_owners where tg_user_id = p_uid and active;
  if who is null then return jsonb_build_object('ok', false, 'reason', 'not_owner'); end if;
  if p_to < p_from or p_to - p_from > 500 then return jsonb_build_object('ok', false, 'reason', 'bad_range'); end if;
  with upd as (
    update monitor_incidents i set tg_acked_at = now(), tg_acked_by = p_uid
     where i.id between p_from and p_to and i.tg_acked_at is null and i.tg_sent_count > 0
    returning i.id, i.target_id, i.tg_last_msgs
  )
  select count(*), coalesce(jsonb_agg(distinct t.name), '[]'), coalesce(jsonb_agg(u.tg_last_msgs), '[]')
    into n, names, msgs
    from upd u join monitor_targets t on t.id = u.target_id;
  return jsonb_build_object('ok', true, 'stopped', n, 'names', names, 'msgs', msgs, 'by', who);
end $$;

revoke all on function public.monitor_tg_recipients() from public, anon, authenticated;
revoke all on function public.monitor_tg_ack(bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.monitor_tg_recipients() to service_role;
grant execute on function public.monitor_tg_ack(bigint, bigint, bigint) to service_role;

-- ROLLBACK:
-- drop function if exists public.monitor_tg_ack(bigint, bigint, bigint);
-- drop function if exists public.monitor_tg_recipients();
-- alter table public.monitor_incidents drop column if exists tg_sent_count, drop column if exists tg_last_sent_at,
--   drop column if exists tg_last_msgs, drop column if exists tg_acked_at, drop column if exists tg_acked_by,
--   drop column if exists tg_up_sent_at;
-- alter table public.monitor_settings drop constraint if exists monitor_settings_tg_repeat_chk,
--   drop column if exists tg_enabled, drop column if exists tg_repeat_minutes, drop column if exists tg_chat_ids;
-- (Quick off switch without rollback: update public.monitor_settings set tg_enabled = false where id = 1;)
