-- Short skills form for staff with no CV (taps only, in the employee's language).
-- HR sends it (request_skills_form) -> card on the employee's home page -> answers saved here and turned into
-- the same summary shape the CV reader (read-cv) makes, so the org map / CVs page sees everyone.
-- Nothing is shown to any employee until HR sends the request. Answers are the employee's own words (not verified).

create table if not exists public.employee_skill_forms (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  requested_at timestamptz,
  requested_by uuid references public.employees(id) on delete set null,
  answers jsonb,
  summary jsonb,
  lang text,
  submitted_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.employee_skill_forms enable row level security;
drop policy if exists "skills form read" on public.employee_skill_forms;
create policy "skills form read" on public.employee_skill_forms for select to authenticated using (
  employee_id = (select private.current_employee_id()) or private.is_hr()
  or private.perm_on_branch('view_employees', (select e.branch_id from employees e where e.id = employee_id)));
-- no insert/update/delete policies: only the functions below write

-- code -> Arabic label (for HR) + English word (same style as the CV reader's skills list)
create or replace function private.skills_dict()
returns jsonb language sql immutable as $$ select '{
 "jobs": {"chef":["شيف / طبّاخ","Chef / cook"],"cook_asst":["مساعد شيف","Assistant cook"],"pastry":["حلويات / مخبوزات","Pastry / bakery"],
   "butcher":["قصّاب","Butcher"],"packing":["تغليف","Packing"],"cashier":["كاشير / مبيعات","Cashier / sales"],"waiter":["خدمة زبائن","Waiter / service"],
   "driver":["سايق / توصيل","Driver / delivery"],"store":["مخزن","Store / warehouse"],"cleaner":["تنظيف","Cleaning / steward"],
   "supervisor":["مشرف فريق","Supervisor / team leader"],"manager":["مدير مطعم / فرع","Restaurant / branch manager"],"office":["شغل مكتب","Office / admin"],"other":["شغل ثاني","Other"]},
 "cuisines": {"arabic":["عربي / خليجي","Arabic"],"indian":["هندي","Indian"],"continental":["كونتيننتال","Continental"],"italian":["إيطالي","Italian"],
   "asian":["آسيوي","Asian"],"grill":["مشاوي","Grill"],"salads":["سلطات وصوصات","Salads / sauces"],"healthy":["صحي / دايت","Healthy / diet"],
   "pastry":["حلويات","Desserts"],"bakery":["خبز ومعجنات","Bakery"],"breakfast":["فطور وسندويشات","Breakfast / sandwiches"]},
 "skills": {"lead_team":["إدارة فريق","team leading"],"train":["تدريب الجدد","training staff"],"inventory":["جرد ومخزون","inventory"],
   "ordering":["طلب بضاعة ومشتريات","purchasing"],"food_safety":["سلامة غذاء","food safety"],"portioning":["وزن الحصص","portioning"],
   "computer":["كمبيوتر / إكسل","computer / Excel"],"pos":["كاشير / POS","POS"],"customer":["تعامل مع الزباين","customer service"],
   "phone_sales":["مبيعات تلفون / واتساب","phone / WhatsApp sales"],"social_media":["تصوير وسوشال","social media"],"maintenance":["صيانة","maintenance"],
   "kuwait_routes":["يعرف مناطق الكويت","Kuwait routes"],"accounting":["حسابات","accounting"]},
 "langs": {"ar":["عربي","Arabic"],"en":["إنجليزي","English"],"hi":["هندي","Hindi"],"ne":["نيبالي","Nepali"],"ml":["مالايالام","Malayalam"],
   "ta":["تاميل","Tamil"],"ur":["أوردو","Urdu"],"bn":["بنغالي","Bengali"],"tl":["فلبيني","Filipino"],"si":["سنهالي","Sinhala"],"sw":["سواحيلي","Swahili"],"other":["لغة ثانية","Other"]},
 "certs": {"kw_light":["رخصة كويتية خفيف","Kuwait driving licence (light)"],"kw_heavy":["رخصة كويتية ثقيل","Kuwait driving licence (heavy)"],
   "home_licence":["رخصة من بلده","Home-country driving licence"],"food_safety":["شهادة سلامة غذاء","Food safety certificate"],
   "culinary":["دبلوم طبخ / فندقة","Culinary diploma"],"first_aid":["إسعافات أولية","First aid"],"computer_cert":["شهادة كمبيوتر","Computer certificate"],"none":["ما عنده","None"]},
 "edu": {"none":["ما درس","No schooling"],"school":["ابتدائي / متوسط","Primary / middle school"],"high_school":["ثانوي","High school"],
   "diploma":["دبلوم / معهد","Diploma"],"university":["جامعة","University"]},
 "goal": {"master":["يتقن شغله الحالي أكثر","master current job"],"lead":["يبي يصير مشرف / مسؤول فريق","become a team leader"],
   "new_section":["يتعلم قسم جديد بالمطبخ","learn a new kitchen section"],"other_dept":["ينتقل لقسم ثاني","move to another department"]},
 "years": {"none":0,"lt1":0.5,"1_3":2,"3_5":4,"5_10":7,"10p":12}
}'::jsonb $$;

-- answers -> summary in the CV reader's shape (+ source = form). Unknown codes are dropped.
create or replace function private.skills_summary(a jsonb)
returns jsonb language plpgsql immutable as $$
declare d jsonb := private.skills_dict(); ye numeric; yk numeric; jobs text[]; cuis text[]; sk text[]; langs text[]; certs text[];
  jobs_ar text; goal_ar text; fits text; promo text;
begin
  ye := (d->'years'->>(a->>'exp'))::numeric;
  yk := (d->'years'->>(a->>'kitchen'))::numeric;
  select array_agg(d->'jobs'->c->>1) into jobs from jsonb_array_elements_text(coalesce(a->'jobs','[]')) c where d->'jobs' ? c;
  select string_agg(d->'jobs'->c->>0, '، ') into jobs_ar from jsonb_array_elements_text(coalesce(a->'jobs','[]')) c where d->'jobs' ? c;
  select array_agg(d->'cuisines'->c->>1) into cuis from jsonb_array_elements_text(coalesce(a->'cuisines','[]')) c where d->'cuisines' ? c;
  select array_agg(d->'skills'->c->>1) into sk from jsonb_array_elements_text(coalesce(a->'skills','[]')) c where d->'skills' ? c;
  select array_agg(d->'langs'->c->>1) into langs from jsonb_array_elements_text(coalesce(a->'langs','[]')) c where d->'langs' ? c;
  select array_agg(d->'certs'->c->>1) into certs from jsonb_array_elements_text(coalesce(a->'certs','[]')) c where d->'certs' ? c and c <> 'none';
  goal_ar := d->'goal'->(a->>'goal')->>0;

  fits := case
    when a->>'goal' = 'lead' and (coalesce(yk,0) >= 4 or a->'jobs' ?| array['supervisor','manager']) then 'مرشح مشرف / مسؤول فريق (للمقابلة)'
    when a->'jobs' ? 'chef' and coalesce(yk,0) >= 4 then 'شيف قسم'
    when a->'jobs' ? 'store' or a->'skills' ?| array['inventory','ordering'] then 'مخزن / مشتريات'
    when a->'certs' ?| array['kw_light','kw_heavy'] then 'سايق (عنده رخصة كويتية)'
    when a->'skills' ?| array['phone_sales','customer'] and a->'langs' ? 'ar' then 'كول سنتر / خدمة عملاء'
    else null end;
  promo := case
    when a->>'goal' = 'lead' and coalesce(yk,0) >= 4 then 'يقول إن عنده خبرة مطابخ ٥ سنين أو أكثر ويبي يشرف على فريق: يستاهل مقابلة واختبار.'
    when a->>'goal' = 'lead' then 'يبي يصير مشرف، لكن خبرته اللي ذكرها قليلة: جرّبه بمهمة صغيرة أول.'
    when a->'jobs' ?| array['supervisor','manager'] then 'يقول إنه اشتغل مشرف أو مدير قبل: تأكّد بمقابلة.'
    else 'ما فيه شي واضح فوق شغله الحالي من إجاباته.' end;

  return jsonb_strip_nulls(jsonb_build_object(
    'source', 'form', 'is_cv', true,
    'years_experience', ye, 'kitchen_years', yk,
    'jobs', (select jsonb_agg(jsonb_build_object('title', x)) from unnest(jobs) x),
    'skills', to_jsonb(coalesce(sk, '{}') || coalesce(cuis, '{}')),
    'cuisines', to_jsonb(cuis), 'languages', to_jsonb(langs), 'certificates', to_jsonb(certs),
    'education', d->'edu'->(a->>'edu')->>1,
    'goal', a->>'goal',
    'summary_ar', 'من نموذج المهارات (كلام الموظف نفسه، غير موثّق): خبرة '
      || coalesce(d->'years'->>(a->>'exp'), '؟') || ' سنة تقريباً، منها ' || coalesce(d->'years'->>(a->>'kitchen'), '؟') || ' بالمطابخ'
      || coalesce('. اشتغل: ' || jobs_ar, '') || coalesce('. يطمح: ' || goal_ar, '') || '.',
    'fits_ar', fits, 'promotion_note_ar', promo,
    'note', nullif(left(btrim(coalesce(a->>'note','')), 300), '')));
end $$;

-- which language the form should open in: Nepali/Hindi if they picked it in the app, else by nationality
-- (Nepal -> Nepali, Arab countries -> Arabic, others -> English). India stays English: many staff from the south
-- don't read Hindi; the form shows the 4 languages as buttons so each person can switch with one tap.
create or replace function private.skills_lang(p_lang text, p_nat text)
returns text language sql immutable as $$
  select case
    when p_lang in ('ne', 'hi') then p_lang
    when p_nat ilike '%نيبال%' or p_nat ilike 'nepal%' then 'ne'
    when p_nat in ('مصر','سوريا','الأردن','لبنان','فلسطين','العراق','اليمن','السودان','الكويت','السعودية','البحرين','قطر','الإمارات','عمان','عُمان','المغرب','تونس','الجزائر','ليبيا') then 'ar'
    when p_nat is null and p_lang = 'ar' then 'ar'
    else 'en' end
$$;

-- employee: should the card show, and in which language?
create or replace function public.my_skills_form()
returns json language sql stable security definer set search_path = public, private as $$
  select json_build_object('show', f.requested_at is not null and f.submitted_at is null, 'submitted', f.submitted_at is not null,
                           'lang', private.skills_lang(e.language, e.nationality))
  from employees e left join employee_skill_forms f on f.employee_id = e.id
  where e.user_id = auth.uid() and e.active
$$;

-- employee: save answers (only codes from the dictionary are kept; the note is plain text for HR, never read by AI)
create or replace function public.save_my_skills_form(p_answers jsonb, p_lang text)
returns void language plpgsql security definer set search_path = public, private as $$
declare me uuid := private.current_employee_id(); d jsonb := private.skills_dict(); a jsonb := '{}'; k text;
begin
  if me is null then raise exception 'not an active employee'; end if;
  if jsonb_typeof(p_answers) <> 'object' then raise exception 'bad answers'; end if;
  foreach k in array array['exp','kitchen','edu','goal'] loop
    if d->(case k when 'exp' then 'years' when 'kitchen' then 'years' else k end) ? (p_answers->>k) then a := a || jsonb_build_object(k, p_answers->>k); end if;
  end loop;
  foreach k in array array['jobs','cuisines','skills','langs','certs'] loop
    if jsonb_typeof(p_answers->k) = 'array' then
      a := a || jsonb_build_object(k, coalesce((select jsonb_agg(distinct c) from jsonb_array_elements_text(p_answers->k) c where d->k ? c), '[]'::jsonb));
    end if;
  end loop;
  if not (a ? 'exp') then raise exception 'missing answers'; end if;
  if nullif(btrim(coalesce(p_answers->>'note', '')), '') is not null then a := a || jsonb_build_object('note', left(btrim(p_answers->>'note'), 300)); end if;

  insert into employee_skill_forms(employee_id, answers, summary, lang, submitted_at, updated_at)
  values (me, a, private.skills_summary(a), left(coalesce(p_lang, 'ar'), 5), now(), now())
  on conflict (employee_id) do update set answers = excluded.answers, summary = excluded.summary, lang = excluded.lang,
    submitted_at = excluded.submitted_at, updated_at = now();
  insert into notifications(for_hr, title, body, link)
  select true, 'نموذج مهارات جديد', e.full_name || ' عبّى نموذج المهارات', '/cvs' from employees e where e.id = me;
end $$;

-- HR: send the form to these employees (card on their home page + a notification in their language)
create or replace function public.request_skills_form(p_ids uuid[])
returns int language plpgsql security definer set search_path = public, private as $$
declare n int;
begin
  if not private.is_hr() then raise exception 'not allowed'; end if;
  with t as (
    insert into employee_skill_forms(employee_id, requested_at, requested_by)
    select e.id, now(), private.current_employee_id() from employees e
    where e.id = any(p_ids) and e.active and e.user_id is not null
    on conflict (employee_id) do update set requested_at = now(), requested_by = excluded.requested_by, updated_at = now()
      where employee_skill_forms.submitted_at is null
    returning employee_id)
  insert into notifications(employee_id, title, body, link, kind, params)
  select t.employee_id, 'عرّفنا على خبرتك (دقيقتين)', 'فرصة للترقية: جاوب ٩ أسئلة سريعة بالضغط من الصفحة الرئيسية.', '/', 'skills_request',
         jsonb_build_object('ui_lang', private.skills_lang(e.language, e.nationality))   -- push goes out in the form's language
  from t join employees e on e.id = t.employee_id;
  get diagnostics n = row_count;
  return n;
end $$;

-- HR: everyone active with their skills picture: CV reading if any, else the form, else nothing yet
create or replace function public.skills_overview()
returns table(employee_id uuid, full_name text, job_title text, branch_id uuid, language text, is_driver boolean, has_login boolean,
              source text, summary jsonb, requested_at timestamptz, submitted_at timestamptz)
language sql stable security definer set search_path = public, private as $$
  select e.id, e.full_name, e.job_title, e.branch_id, e.language, coalesce(e.is_driver, false), e.user_id is not null,
         case when c.summary is not null then 'cv' when f.submitted_at is not null then 'form' end,
         coalesce(c.summary, f.summary), f.requested_at, f.submitted_at
  from employees e
  left join lateral (select x.summary from employee_cvs x where x.employee_id = e.id and not x.archived and x.status = 'read' order by x.uploaded_at desc limit 1) c on true
  left join employee_skill_forms f on f.employee_id = e.id
  where e.active and e.app_role <> 'admin' and (private.is_hr() or private.perm_on_branch('view_employees', e.branch_id))
  order by e.full_name
$$;

revoke all on function public.my_skills_form(), public.save_my_skills_form(jsonb, text), public.request_skills_form(uuid[]), public.skills_overview() from public, anon;
grant execute on function public.my_skills_form(), public.save_my_skills_form(jsonb, text), public.request_skills_form(uuid[]), public.skills_overview() to authenticated;

-- ROLLBACK:
-- drop function if exists public.skills_overview(), public.request_skills_form(uuid[]), public.save_my_skills_form(jsonb, text), public.my_skills_form();
-- drop function if exists private.skills_summary(jsonb), private.skills_dict(), private.skills_lang(text, text);
-- drop table if exists public.employee_skill_forms;   -- deletes submitted answers: export them first
-- delete from notifications where kind = 'skills_request';
