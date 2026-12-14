-- 14 Dec 2026, Badr: split the remaining new-system trial rounds equally among ALL call-centre staff
-- (Adham, Muhammad Jalil, Muhammad Al-Shammari, Mansour) before the new deadline, Wednesday 16 Dec 10 pm (moved from 14 Dec), and pop each
-- person's own list up in the HR app (PopupNotice) and the portal /my (new popup, same branch).
-- NOT APPLIED. Run it only after Badr says yes. Safe to re-run: moves only untouched rounds, and skips
-- anyone who already has this popup (trial_key app-test-split-2026-12-14).
-- Rollback: see 20261214_app_test_split_popup_ROLLBACK.sql
begin;

-- 1) Mansour back on the test team (he was taken off on 8 Dec; Badr now wants everyone in).
insert into public.app_test_testers(employee_id, sort)
select e.id, 1 from public.employees e where e.id = 'e0148265-09eb-489f-9630-5c0557060105' and e.active
on conflict (employee_id) do nothing;

-- 2) 7 untouched rounds go to Mansour, so each of the four has 7 rounds left:
--    from Jalil 12, 13, 24, 25 (he started 0 on 14 Dec, so it stays with him) · from Al-Shammari 7, 23 · from Adham 26.
--    Every person keeps at least one KNET and one card payment. A round someone already started stays with them.
update public.app_test_runs u set employee_id = 'e0148265-09eb-489f-9630-5c0557060105', updated_at = now()
where u.status = 'todo' and (
     (u.sort in (12, 13, 24, 25) and u.employee_id = 'a4bc1755-2aa2-4484-b8ea-add0cc0e22bf')
  or (u.sort in (7, 23)         and u.employee_id = '22dbf921-d6d6-4f0f-8f1a-650d54f519d3')
  or (u.sort = 26               and u.employee_id = 'b288148b-d1e5-423d-8db2-23b075334011'));

-- 3) The 12 Dec reminder ("none done yet") is out of date: close the unread copies so the new list shows first.
update public.notifications set read_at = now()
where read_at is null and params->>'trial_key' = 'app-test-deadline-2026-12-14';

-- 4) One popup per person with their own rounds (read from the table, so it matches their page exactly).
with words(ar, en_txt) as (values
  ('خسارة وزن','Weight loss'),('فتنس','Fitness'),('ضخامة','Bulking'),('دعم إبر التنحيف','Weight-loss injection support'),
  ('خطة مخصصة','Custom plan'),('يوم واحد','One day'),('وجبتين وسناك بدون ويك إند','2 meals + 1 snack (no weekend)'),
  ('3 وجبات وسناك بدون ويك إند','3 meals + 1 snack (no weekend)'),('وجبتين وسناك','2 meals + 1 snack'),
  ('وجبتين و2 سناك','2 meals + 2 snacks'),('4 وجبات و2 سناك','4 meals + 2 snacks'),('3 وجبات و2 سناك','3 meals + 2 snacks'),
  ('4 وجبات وسناك','4 meals + 1 snack'),('الباقة الشهرية للسيدات','Monthly package for women'),
  ('الباقة الشهرية للرجال','Monthly package for men'),('وجبات غير محدودة بالجرامات','Unlimited meals by grams'),
  ('كي نت: خلّيها تفشل مرة وبعدين ادفع صح','KNET: let it fail once, then pay correctly'),('كي نت','KNET'),
  ('فيزا','Visa'),('ماستركارد','Mastercard'),('رابط دفع','Payment link'),('كاش (تفعيل من الإدارة)','Cash (activated by management)')
), dur(k, ar, en) as (values
  ('d1','يوم واحد','One day'),('w1','أسبوع','One week'),('w2','أسبوعين','Two weeks'),
  ('nw','شهر بدون ويكند','One month, no weekend'),('nf','شهر بدون جمعة','One month, no Friday')
), who(id, hi) as (values
  ('b288148b-d1e5-423d-8db2-23b075334011'::uuid, 'أدهم'),
  ('a4bc1755-2aa2-4484-b8ea-add0cc0e22bf'::uuid, 'محمد جليل'),
  ('22dbf921-d6d6-4f0f-8f1a-650d54f519d3'::uuid, 'محمد الشمري'),
  ('e0148265-09eb-489f-9630-5c0557060105'::uuid, 'منصور')
), lst as (
  select w.id, w.hi, count(u.id) as n,
    string_agg(row_number_ar, E'\n' order by rn) as ar_list,
    string_agg(row_number_en, E'\n' order by rn) as en_list
  from who w join lateral (
    select u.id, row_number() over (order by u.sort) as rn,
      row_number() over (order by u.sort) || '- ' || u.plan_cat || ' · ' || u.plan_name || case when u.plan_name = d.ar then '' else ' · ' || d.ar end || ' · ' || u.pay_method as row_number_ar,
      row_number() over (order by u.sort) || '. ' || coalesce((select en_txt from words where ar = u.plan_cat), u.plan_cat) || ' · '
        || coalesce((select en_txt from words where ar = u.plan_name), u.plan_name) || case when u.plan_name = d.ar then '' else ' · ' || d.en end || ' · '
        || coalesce((select en_txt from words where ar = u.pay_method), u.pay_method) as row_number_en
    from public.app_test_runs u join dur d on d.k = u.duration_key
    where u.employee_id = w.id and u.status <> 'done') u on true
  group by w.id, w.hi
)
insert into public.notifications(employee_id, kind, title, body, link, params)
select l.id, 'info', 'تجربة النظام الجديد: جولاتك قبل الأربعاء الساعة 10 مساءً',
  'هلا ' || l.hi || '،' || E'\n'
  || 'آخر موعد لتجربة النظام الجديد يوم الأربعاء 16 ديسمبر، الساعة 10 مساءً، والإطلاق واقف عليها.' || E'\n'
  || 'وزّعنا الجولات الباقية عليكم الأربعة بالتساوي: أدهم، محمد جليل، محمد الشمري، ومنصور.' || E'\n\n'
  || 'جولاتك (' || l.n || '):' || E'\n' || l.ar_list || E'\n\n'
  || 'افتح صفحة «تجربة النظام الجديد» وخلّصها بالترتيب. الدفع تجريبي وما ينخصم شي.' || E'\n'
  || 'إذا ما ضغطت «جاهز» للحين، اضغطه أول ما تفتح الصفحة.' || E'\n'
  || 'شكراً لكم',
  '/app-test',
  jsonb_build_object('popup', true, 'trial_key', 'app-test-split-2026-12-14', 'portal_app', 'apptest',
    'title_tr', jsonb_build_object('en', 'New system trial: your runs before Wednesday 10 pm'),
    'tr', jsonb_build_object('en',
      'Hi,' || E'\n'
      || 'The deadline for the new system trial is Wednesday 16 December at 10 pm, and the launch is waiting on it.' || E'\n'
      || 'We split the remaining runs equally between the four of you: Adham, Muhammad Jalil, Muhammad Al-Shammari and Mansour.' || E'\n\n'
      || 'Your runs (' || l.n || '):' || E'\n' || l.en_list || E'\n\n'
      || 'Open the "New system trial" page and finish them in order. These are test payments and nothing is charged.' || E'\n'
      || 'If you haven''t tapped "Ready" yet, tap it when you open the page.' || E'\n'
      || 'Thank you'))
from lst l
where l.n > 0
  and not exists (select 1 from public.notifications x where x.employee_id = l.id and x.params->>'trial_key' = 'app-test-split-2026-12-14');

commit;
