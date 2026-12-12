-- 12 Dec 2026 (applied live). One-off repairs (e.g. «صيانة جريل») that do not repeat.
-- Why: Ahmed uploading a maintenance invoice in «الرفع الذكي» could only pick an existing recurring item; there was no "other".
-- Now: interval_months may be NULL = one-off repair (no next_due, no alerts); the view shows status 'repair'.
-- Backup of the old view text: private.bak20261212_maint_status_view.
alter table public.maintenance_items alter column interval_months drop not null;

create or replace view public.maintenance_status as
 SELECT i.id, i.branch_id, i.name, i.interval_months, i.remind_days_before, i.last_done, i.next_due, i.notes, i.active, i.last_alert_stage, i.created_at,
    b.name AS branch_name,
    (i.next_due - ((now() AT TIME ZONE 'Asia/Kuwait'::text))::date) AS days_left,
        CASE
            WHEN i.interval_months IS NULL THEN 'repair'::text
            WHEN (i.next_due IS NULL) THEN 'unknown'::text
            WHEN (i.next_due < ((now() AT TIME ZONE 'Asia/Kuwait'::text))::date) THEN 'overdue'::text
            WHEN ((i.next_due - ((now() AT TIME ZONE 'Asia/Kuwait'::text))::date) <= i.remind_days_before) THEN 'due'::text
            ELSE 'ok'::text
        END AS status,
    ( SELECT sum(l.cost) AS sum FROM maintenance_logs l
          WHERE ((l.item_id = i.id) AND (l.done_date >= (date_trunc('year'::text, now()))::date))) AS cost_this_year
   FROM (maintenance_items i JOIN branches b ON ((b.id = i.branch_id)));

-- ROLLBACK: first give every one-off row an interval (update maintenance_items set interval_months = 12 where interval_months is null),
--   then: alter table public.maintenance_items alter column interval_months set not null; and recreate the view from the backup.
