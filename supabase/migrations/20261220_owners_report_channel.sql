-- Owners report channel — APPLIED 20 Dec 2026 on Badr's yes. Topic «📊 تقرير الملاك» = thread 1189, registered in private.tg_topics key owners_report.
-- Lets Claude's nightly owners report reach the owners' Telegram group (both Badr and Abdullah are linked
-- to the owners bot there) and lets Claude read the owners' replies back. Reuses the existing DB-side send
-- pipeline (private.tg_notify_parts + tg_send_part + the tg-notify-retry cron). No new bot, no new token.

-- 1) a part can now go to any chat (null chat = the owners group, exactly as before)
alter table private.tg_notify_parts add column if not exists chat bigint;

create or replace function private.tg_send_part(p_id bigint)
returns void language plpgsql security definer set search_path to 'private', 'public' as $$
declare p record; bot text := (select value from private.app_secrets where key='tg_bot_token');
begin
  select * into p from private.tg_notify_parts where id=p_id;
  update private.tg_notify_parts set tries=tries+1, req = net.http_post(url := 'https://api.telegram.org/bot'||bot||'/sendMessage',
    body := jsonb_strip_nulls(jsonb_build_object('chat_id', coalesce(p.chat, -1005896172855),
              'message_thread_id', nullif(p.thread, 0), 'text', p.body, 'disable_web_page_preview', true)),
    headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 20000) where id=p_id;
end $$;

-- 2) post a message from Claude.
--    p_target = 'badr'  -> Badr's private chat with the bot only (for tests)
--             = 'group' -> the owners group, in the topic tg_topics.key='owners_report' (General if none)
create or replace function private.owners_post(p_target text, p_text text)
returns jsonb language plpgsql security definer set search_path to 'private', 'public' as $$
declare grp constant bigint := -1005896172855; v_chat bigint; v_thread int; rest text := coalesce(p_text,'');
  part text; cut int; pid bigint; n int := 0;
begin
  if length(trim(rest)) = 0 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if p_target = 'badr' then
    select tg_user_id into v_chat from private.tg_owners where is_badr and active limit 1;
    if v_chat is null then return jsonb_build_object('ok', false, 'error', 'badr not linked'); end if;
  elsif p_target = 'group' then
    v_chat := grp;
    select thread_id into v_thread from private.tg_topics where chat_id = grp and key = 'owners_report' and active limit 1;
  else
    return jsonb_build_object('ok', false, 'error', 'target must be badr or group');
  end if;
  while length(rest) > 0 loop
    if length(rest) > 3800 then cut := 3800 - position(E'\n' in reverse(left(rest,3800))) + 1; if cut < 1900 then cut := 3800; end if;
    else cut := length(rest); end if;
    part := left(rest, cut); rest := substr(rest, cut+1);
    insert into private.tg_notify_parts(chat, thread, body) values (v_chat, coalesce(v_thread, 0), part) returning id into pid;
    perform private.tg_send_part(pid); n := n + 1;
  end loop;
  -- the bot's team (نوره…) sees the report in its history, so a reply to it in the group gets a sensible answer
  if p_target = 'group' then
    insert into private.tg_messages(chat_id, thread_id, tg_user_id, role, content)
    values (grp, coalesce(v_thread, 0), null, 'assistant', '[تقرير الملاك من Claude] ' || left(p_text, 6000));
  end if;
  return jsonb_build_object('ok', true, 'parts', n, 'target', p_target, 'thread', coalesce(v_thread, 0));
end $$;

-- 3) what the owners other than Badr wrote in the group since a time (Claude reads this to tell Badr)
create or replace function private.owners_replies(p_since timestamptz)
returns table(who text, topic text, at_kuwait timestamp, said text)
language sql stable security definer set search_path to 'private', 'public' as $$
  select o.name, coalesce(t.title_ar, 'عام'), m.created_at at time zone 'Asia/Kuwait', m.content
    from private.tg_messages m
    join private.tg_owners o on o.tg_user_id = m.tg_user_id and not o.is_badr and o.active
    left join private.tg_topics t on t.chat_id = m.chat_id and t.thread_id = m.thread_id and t.active
   where m.chat_id = -1005896172855 and m.role = 'user' and m.created_at > p_since
   order by m.created_at;
$$;

revoke all on function private.owners_post(text, text) from public, anon, authenticated;
revoke all on function private.owners_replies(timestamptz) from public, anon, authenticated;

-- 4) one-time, after the yes: make the «📊 تقرير الملاك» topic and register it (run by hand, two steps):
--   select net.http_post(url := 'https://api.telegram.org/bot'||(select value from private.app_secrets where key='tg_bot_token')||'/createForumTopic',
--     body := jsonb_build_object('chat_id', -1005896172855, 'name', '📊 تقرير الملاك'), headers := '{"Content-Type":"application/json"}'::jsonb);
--   -- then read message_thread_id from net._http_response for that id and:
--   insert into private.tg_topics(chat_id, thread_id, key, title_ar, active) values (-1005896172855, <thread>, 'owners_report', 'تقرير الملاك', true);
