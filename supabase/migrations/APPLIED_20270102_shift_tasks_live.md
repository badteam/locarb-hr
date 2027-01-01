# 20270102_shift_tasks_live: applied

- Applied to the HR database on 2 Jan 2027 (~00:05 Kuwait) through the Supabase connector, after Badr's «جرّب مرة ثانية» and Allow.
- Checked after: 5 live branches (from 2027-01-02 06:00 Kuwait), 10 shift rows, cron `shift-tasks-live` every 10 minutes, trigger `trg_shift_tasks` on attendance, Sabah morning supervisor set.
- Stop in one step: `delete from public.shift_task_live;` (full undo in 20270102_shift_tasks_live_ROLLBACK.sql).
