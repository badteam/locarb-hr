# Applied 1 Jan 2027 ~21:10Z (Badr «جهزها» in تدوير-الفروع, test copy)

- `20270102_supervisor_rounds_test.sql` + `20270102_supervisor_rounds_test_seed.sql` → applied together as migration `20270102_supervisor_rounds_test`.
- 10 test visits: Sat 2 Jan Manar, Sun 3 Jan Ahmed Hamed (the schedule sent to them on 1 Jan).
- Checked inside a rolled-back transaction as Badr: outside the branch refused and logged, rough GPS refused, missing photo refused,
  arrival inside accepted, close refused until every check is answered, problem needs a note and a photo, late check notifies
  only the caller. As Manar: refused. Mode 'live': refused.
- TEST ONLY: owners only, no cron, no trigger, nothing sent to staff, shift_task_* untouched.
- Rollback: `20270102_supervisor_rounds_test_ROLLBACK.sql`; remove bucket `sv-rounds` by hand.
