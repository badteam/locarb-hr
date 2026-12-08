-- Badr asked 2026-12-08: remind Ahmed (HR manager) every day about the bags quotation until it is done.
-- One notification a day at 10:00 Kuwait. To stop it: select cron.unschedule('ahmed-bags-reminder');
select cron.schedule('ahmed-bags-reminder', '0 7 * * *', $job$
  insert into public.notifications(employee_id, title, body)
  select e.id, 'تذكير يومي من بدر: تسعيرة الأكياس',
         'أحمد، لا تنسى تسعيرة الأكياس اللي طلبها بدر. إذا جهزت دزّها له اليوم، وإذا في شي معطّلها خبّره.'
  from public.employees e
  where e.id = '070c3ed5-22d2-4399-9fbc-ec03f5829976' and e.active
$job$);
