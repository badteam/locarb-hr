-- 24 Dec 2026 — LoCarb connector: owners' own Claude can READ the legal cases (Badr: «ابدأ», 24 Dec, test copy first).
-- Two read-only functions behind the `legal_cases` and `legal_case` tools of supabase/functions/locarb-mcp.
--   • Owners only, checked twice in the database: private.is_owner() here, and the tables' own owner-only RLS
--     (both functions are SECURITY INVOKER, so RLS always applies to the caller).
--   • STABLE: Postgres refuses any insert/update/delete inside them, and PostgREST runs them READ ONLY.
--   • Civil ID, passport, bank account / IBAN, card, phone and birth-date values are masked (private.legal_mask):
--     the answer goes into each owner's own Claude account. The originals stay in the portal only.
--   • No file paths or links to the papers; lawyers' phone and address stay in the portal.
-- No table, policy or existing function is changed. Rollback: 20261224_mcp_legal_ROLLBACK.sql

-- 1) hide personal identifiers in any text taken from the papers -------------------------------------------------
create or replace function private.legal_mask(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare t text := p; h constant text := '[رقم محجوب]';
begin
  if t is null or t !~ '[0-9٠-٩۰-۹]' then return t; end if;
  -- invisible direction marks can split a number in two
  t := regexp_replace(t, '[\u200b-\u200f\u202a-\u202e\u2066-\u2069]', '', 'g');
  -- labelled values, also when written with spaces or dashes between the digits
  t := regexp_replace(t, '((?:مدني[ةه]?|civil(?: id)?)[^0-9٠-٩۰-۹]{0,20})[0-9٠-٩۰-۹](?:[ .\-]?[0-9٠-٩۰-۹]){11}(?![0-9٠-٩۰-۹])', '\1' || h, 'gi');
  t := regexp_replace(t, '((?:جواز|passport(?: no\.?| number)?)[^0-9A-Za-z٠-٩۰-۹]{0,20})[A-Za-z]{0,2}[0-9٠-٩۰-۹]{6,9}(?![0-9٠-٩۰-۹])', '\1' || h, 'gi');
  t := regexp_replace(t, '((?:رقم الحساب|حساب رقم|حساب بنكي|الحساب البنكي|حسابه|account(?: no\.?| number)?|a/c)[^0-9٠-٩۰-۹]{0,20})[0-9٠-٩۰-۹](?:[ \-]?[0-9٠-٩۰-۹]){5,}', '\1' || h, 'gi');
  t := regexp_replace(t, '((?:هاتف|تليفون|تلفون|جوال|موبايل|نقال|محمول|واتساب|واتس|phone|mobile|tel|whatsapp)[^0-9٠-٩۰-۹]{0,15})[0-9٠-٩۰-۹](?:[ \-]?[0-9٠-٩۰-۹]){7}(?![0-9٠-٩۰-۹])', '\1' || h, 'gi');
  t := regexp_replace(t, '(?:\+|00|٠٠)(?:965|٩٦٥)[ \-]?[0-9٠-٩۰-۹](?:[ \-]?[0-9٠-٩۰-۹]){7}', h, 'g');
  t := regexp_replace(t, '((?:الميلاد|المولود|مواليد|birth)[^0-9٠-٩۰-۹]{0,12})[0-9٠-٩۰-۹]{1,4}[/.\-][0-9٠-٩۰-۹]{1,2}[/.\-][0-9٠-٩۰-۹]{1,4}', '\1[تاريخ محجوب]', 'gi');
  -- unlabelled: IBAN, card (4-4-4-4), and any run of 10+ digits (civil ID = 12). Court numbers have 8 or 9 and stay.
  t := regexp_replace(t, 'KW[0-9]{2}(?:[ ]?[A-Z0-9]){10,26}', h, 'gi');
  t := regexp_replace(t, '(?<![0-9٠-٩۰-۹])[0-9٠-٩۰-۹]{4}(?:[ \-][0-9٠-٩۰-۹]{4}){3}(?![0-9٠-٩۰-۹])', h, 'g');
  t := regexp_replace(t, '[0-9٠-٩۰-۹]{10,}', h, 'g');
  return t;
end $$;

-- 2) same letters and digits whatever way they were typed (search only) --------------------------------------------
create or replace function private.legal_norm(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩أإآىة', '0123456789ااايه'))
$$;

revoke all on function private.legal_mask(text), private.legal_norm(text) from public, anon;
grant execute on function private.legal_mask(text), private.legal_norm(text) to authenticated;

-- 3) the list -----------------------------------------------------------------------------------------------------
create or replace function public.mcp_legal_cases(p_q text default null, p_box text default null, p_status text default null)
returns jsonb language plpgsql stable security invoker set search_path = 'public' as $$
declare
  q text := nullif(private.legal_norm(trim(p_q)), '');
  d date := (now() at time zone 'Asia/Kuwait')::date;
  boxes constant jsonb := '{"municipality":"البلدية","manpower":"الشؤون","labour":"عمالي","misdemeanor":"جنح عادية","commercial_misdemeanor":"جنح تجارية","traffic":"مرور","other":"غير مصنفة"}';
  sts constant jsonb := '{"pre":"قبل الرفع","filed":"مرفوعة","hearing":"جلسات","expert":"عند الخبير","judgment":"حكم","appeal":"استئناف","execution":"تنفيذ","closed":"مقفلة"}';
begin
  if not private.is_owner() then
    raise exception 'no_access: the legal cases are for owners only' using errcode = '42501';
  end if;
  if p_box is not null and not boxes ? p_box then raise exception 'unknown box'; end if;
  if p_status is not null and p_status not in ('open', 'closed') then raise exception 'status must be open or closed'; end if;
  return jsonb_build_object(
    'today', d,
    'open_count', (select count(*) from legal_cases where status <> 'closed'),
    'closed_count', (select count(*) from legal_cases where status = 'closed'),
    'order', 'newest added first',
    'cases', coalesce((
      select jsonb_agg(s.x order by s.created_at desc) from (
        select c.created_at, jsonb_strip_nulls(jsonb_build_object(
          'id', c.id,
          'title', private.legal_mask(c.title),
          'box', boxes ->> c.box,
          'status', sts ->> c.status,
          'our_role', c.our_role,
          'case_number', private.legal_mask(c.case_number),
          'auto_number', private.legal_mask(c.auto_number),
          'court', nullif(c.court, ''),
          'opponent', private.legal_mask(nullif(c.opponent, '')),
          'lawyer', coalesce(c.lawyer_record_name, nullif(c.lawyer_name, '')),
          'added_on', (c.created_at at time zone 'Asia/Kuwait')::date,
          -- the date on the case card can be behind: a postponement read from a paper counts too
          'next_hearing', least(case when c.next_hearing >= d then c.next_hearing end,
             (select min(e.event_date) from legal_events e where e.case_id = c.id and e.event_date >= d and e.kind in ('hearing', 'postponement'))),
          'last_hearing_recorded', case when c.next_hearing < d then c.next_hearing end,
          'next_reminder', c.next_reminder,
          'last_event', (select jsonb_build_object('date', e.event_date, 'title', private.legal_mask(e.title), 'confirmed', e.confirmed)
                           from legal_events e where e.case_id = c.id and e.event_date <= d
                          order by e.event_date desc, e.created_at desc limit 1),
          'papers', c.files_count,
          'risk', c.risk,
          'details_checked_by_owner', not c.needs_review)) x
        from legal_case_cards c
        where (p_box is null or c.box = p_box)
          and (p_status is null or (c.status = 'closed') = (p_status = 'closed'))
          and (q is null
               or strpos(private.legal_norm(concat_ws(' ', c.title, c.opponent, c.case_number, c.auto_number, c.court, c.circuit,
                         c.lawyer_name, c.lawyer_record_name, c.law_office, c.summary)), q) > 0
               or exists (select 1 from legal_events e where e.case_id = c.id
                           and strpos(private.legal_norm(concat_ws(' ', e.title, e.details)), q) > 0)
               or exists (select 1 from legal_files f where f.case_id = c.id
                           and strpos(private.legal_norm(concat_ws(' ', f.ai_data ->> 'summary_ar', f.extracted_text, f.pasted_text)), q) > 0))
        order by c.created_at desc
        limit 100) s), '[]'::jsonb));
end $$;

-- 4) one case -----------------------------------------------------------------------------------------------------
create or replace function public.mcp_legal_case(p_case text, p_text boolean default false)
returns jsonb language plpgsql stable security invoker set search_path = 'public' as $$
declare
  k text := nullif(private.legal_norm(trim(p_case)), '');
  ids uuid[];
  c record;
  d date := (now() at time zone 'Asia/Kuwait')::date;
begin
  if not private.is_owner() then
    raise exception 'no_access: the legal cases are for owners only' using errcode = '42501';
  end if;
  if k is null then raise exception 'say which case: its id, number, or a word from its title'; end if;

  -- id, then exact court number, then a word in the title / other side / numbers
  select array_agg(id) into ids from legal_cases where id::text = k;
  if ids is null then
    select array_agg(id) into ids from legal_cases where k in (private.legal_norm(case_number), private.legal_norm(auto_number));
  end if;
  if ids is null then
    select array_agg(id order by created_at desc) into ids from legal_cases
     where strpos(private.legal_norm(concat_ws(' ', title, opponent, case_number, auto_number)), k) > 0;
  end if;
  if ids is null then
    return jsonb_build_object('found', 0, 'note', 'No case matches. Use legal_cases to search inside the papers too.');
  end if;
  if cardinality(ids) > 1 then
    return jsonb_build_object('found', cardinality(ids), 'note', 'More than one case matches: ask which one, then call again with its id.',
      'matches', (select jsonb_agg(jsonb_build_object('id', m.id, 'title', private.legal_mask(m.title),
                    'added_on', (m.created_at at time zone 'Asia/Kuwait')::date) order by m.created_at desc)
                    from (select * from legal_cases where id = any(ids) order by created_at desc limit 20) m));
  end if;

  select * into c from legal_case_cards where id = ids[1];
  return jsonb_build_object(
    'found', 1,
    'today', d,
    'case', jsonb_strip_nulls(jsonb_build_object(
      'id', c.id, 'title', private.legal_mask(c.title), 'box', c.box, 'area', c.area, 'status', c.status, 'our_role', c.our_role,
      'case_number', private.legal_mask(c.case_number), 'auto_number', private.legal_mask(c.auto_number),
      'court', nullif(c.court, ''), 'circuit', private.legal_mask(c.circuit), 'judge', nullif(c.judge, ''),
      'opponent', private.legal_mask(nullif(c.opponent, '')), 'opponent_lawyer', private.legal_mask(nullif(c.opponent_lawyer, '')),
      'added_on', (c.created_at at time zone 'Asia/Kuwait')::date,
      'closed_on', (c.closed_at at time zone 'Asia/Kuwait')::date,
      -- the date on the case card can be behind: a postponement read from a paper counts too
          'next_hearing', least(case when c.next_hearing >= d then c.next_hearing end,
             (select min(e.event_date) from legal_events e where e.case_id = c.id and e.event_date >= d and e.kind in ('hearing', 'postponement'))),
      'last_hearing_recorded', case when c.next_hearing < d then c.next_hearing end,
      'claimed_kd', c.claimed_amount, 'likely_kd', c.likely_amount, 'fees_agreed_kd', c.fees_total, 'fees_paid_kd', c.fees_paid,
      'summary', private.legal_mask(nullif(c.summary, '')), 'lessons', private.legal_mask(nullif(c.lessons, '')),
      'details_checked_by_owner', not c.needs_review)),
    'lawyer', (select jsonb_strip_nulls(jsonb_build_object('name', coalesce(l.name, nullif(c.lawyer_name, '')), 'office', coalesce(l.office, nullif(c.law_office, '')),
                  'contract_start', l.contract_start, 'contract_end', l.contract_end, 'contact', 'in the portal only'))
                 from (select 1) one left join legal_lawyers l on l.id = c.lawyer_id),
    'events', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('date', e.event_date, 'kind', e.kind,
                  'title', private.legal_mask(e.title), 'details', private.legal_mask(left(e.details, 1500)), 'confirmed', e.confirmed))
                  order by e.event_date desc nulls last, e.created_at desc)
                 from (select * from legal_events where case_id = c.id order by event_date desc nulls last, created_at desc limit 100) e), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('due', r.due_date, 'title', private.legal_mask(r.title), 'confirmed', r.confirmed)
                  order by r.due_date) from legal_reminders r where r.case_id = c.id and not r.done), '[]'::jsonb),
    'owners_notes', coalesce((select jsonb_agg(jsonb_build_object('owner', trim(o.full_name), 'note', private.legal_mask(n.body),
                  'updated_on', (n.updated_at at time zone 'Asia/Kuwait')::date) order by n.updated_at desc)
                 from legal_owner_notes n left join employees o on o.id = n.owner_id where n.case_id = c.id and n.body <> ''), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object('by', trim(o.full_name), 'text', private.legal_mask(m.body),
                  'on', (m.created_at at time zone 'Asia/Kuwait')::date) order by m.created_at desc)
                 from (select * from legal_comments where case_id = c.id order by created_at desc limit 50) m
                 left join employees o on o.id = m.author), '[]'::jsonb),
    'council', (select private.legal_mask(left(a.result -> 'joint' ->> 'summary', 3000)) from legal_analyses a
                 where a.case_id = c.id order by a.created_at desc limit 1),
    'papers', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                  'name', private.legal_mask(f.file_name), 'kind', f.kind, 'paper_date', f.doc_date,
                  'added_on', (f.created_at at time zone 'Asia/Kuwait')::date,
                  'read', f.ai_status = 'done',
                  'summary', private.legal_mask(f.ai_data ->> 'summary_ar'),
                  'text', case when p_text then private.legal_mask(left(coalesce(nullif(f.extracted_text, ''), f.pasted_text), 6000)) end))
                  order by coalesce(f.doc_date, f.created_at::date) desc)
                 from (select * from legal_files where case_id = c.id order by created_at desc limit 40) f), '[]'::jsonb));
end $$;

revoke all on function public.mcp_legal_cases(text, text, text), public.mcp_legal_case(text, boolean) from public, anon;
grant execute on function public.mcp_legal_cases(text, text, text), public.mcp_legal_case(text, boolean) to authenticated;
