-- Pins with a reminder day (Badr, 2026-12-14): «نعمل pin نحددلو يوم ويذكرنا … اي حاجه محتاجه تذكير».
-- Reusable for any page: a pin points at one record (kind + ref_id), has an optional day and a short note.
-- On that day at 10:00 Kuwait, everyone with the page's permission gets a portal notification (and a phone push,
-- through the existing notifications_push trigger). The reminder carries only the record's label (for an applicant:
-- name and job) and the note; long digit runs in the note are hidden so no ID or passport number goes out.
-- First kind: 'applicant' (المتقدمين من برّا, permission manage_employees). Rollback: 20261214_pins_reminders_ROLLBACK.sql
create table if not exists public.pins (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('applicant')),
  ref_id uuid not null,
  label text not null,
  note text check (char_length(note) <= 200),
  remind_on date,
  audience_perm text not null,
  link text,
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  reminded_at timestamptz,
  done_at timestamptz
);
create unique index if not exists pins_one_open on public.pins (kind, ref_id) where done_at is null;
create index if not exists pins_due on public.pins (remind_on) where done_at is null and reminded_at is null;
alter table public.pins enable row level security;  -- no policies: only the functions below read or write it
revoke all on public.pins from anon, authenticated;

-- which permission each kind needs, and the label/link the reminder shows
create or replace function private.pin_target(p_kind text, p_ref uuid, out perm text, out label text, out link text)
language plpgsql stable security definer set search_path = public, private as $$
begin
  if p_kind = 'applicant' then
    perm := 'manage_employees'; link := '/cvs';
    select left(coalesce(nullif(a.full_name, ''), 'متقدم') || coalesce(' · ' || coalesce(a.best_role_ar, a.applied_role), ''), 120)
      into label from job_applicants a where a.id = p_ref;
  end if;
end $$;

create or replace function public.pin_set(p_kind text, p_ref uuid, p_remind_on date, p_note text)
returns jsonb language plpgsql security definer set search_path = public, private as $$
declare t record; v_id uuid;
begin
  select * into t from private.pin_target(p_kind, p_ref);
  if t.perm is null or not private.has_perm(t.perm) then raise exception 'not allowed'; end if;
  if t.label is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if p_remind_on is not null and p_remind_on < (now() at time zone 'Asia/Kuwait')::date then
    return jsonb_build_object('ok', false, 'code', 'past_day');
  end if;
  update pins set remind_on = p_remind_on, note = nullif(left(trim(coalesce(p_note, '')), 200), ''), label = t.label,
         reminded_at = null
   where kind = p_kind and ref_id = p_ref and done_at is null
  returning id into v_id;
  if v_id is null then
    insert into pins (kind, ref_id, label, note, remind_on, audience_perm, link, created_by)
    values (p_kind, p_ref, t.label, nullif(left(trim(coalesce(p_note, '')), 200), ''), p_remind_on, t.perm, t.link,
            private.current_employee_id())
    returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.pin_clear(p_kind text, p_ref uuid)
returns void language plpgsql security definer set search_path = public, private as $$
declare t record;
begin
  select * into t from private.pin_target(p_kind, p_ref);
  if t.perm is null or not private.has_perm(t.perm) then raise exception 'not allowed'; end if;
  update pins set done_at = now() where kind = p_kind and ref_id = p_ref and done_at is null;
end $$;

create or replace function public.pins_list(p_kind text)
returns table (ref_id uuid, remind_on date, note text, reminded_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = public, private as $$
  select p.ref_id, p.remind_on, p.note, p.reminded_at, p.created_at from pins p
  where p.kind = p_kind and p.done_at is null and private.has_perm(p.audience_perm)
  order by p.remind_on nulls last, p.created_at desc
$$;

revoke all on function public.pin_set(text, uuid, date, text), public.pin_clear(text, uuid), public.pins_list(text) from public, anon;
grant execute on function public.pin_set(text, uuid, date, text), public.pin_clear(text, uuid), public.pins_list(text) to authenticated;
revoke all on function private.pin_target(text, uuid) from public, anon, authenticated;

-- daily at 10:00 Kuwait: one notification per due pin, to everyone with the page's permission
create or replace function private.pins_remind()
returns void language plpgsql security definer set search_path = public, private as $$
begin
  with due as (
    update pins set reminded_at = now()
     where done_at is null and reminded_at is null and remind_on is not null
       and remind_on <= (now() at time zone 'Asia/Kuwait')::date
    returning label, note, audience_perm, link)
  insert into notifications (audience_perm, title, body, link)
  select audience_perm, '📌 تذكير: ' || label,
         coalesce(regexp_replace(note, '\d{6,}', '•••', 'g'), 'اليوم موعد التذكير اللي حطيتوه.'), link
  from due;
end $$;
revoke all on function private.pins_remind() from public, anon, authenticated;
select cron.schedule('pins-remind', '0 7 * * *', 'select private.pins_remind()');
