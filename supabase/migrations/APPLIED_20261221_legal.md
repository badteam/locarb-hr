# Applied live 21 Dec 2026 ~22:55Z (Badr «نزّله» in the legal section thread)

- `20261221_legal_affairs.sql` → applied as migration `20261221_legal_affairs` (tables legal_*, view legal_case_cards, private bucket `legal`, helpers, cron `legal-reminders` 04:00 UTC).
- `20261221_legal_forms.sql` → applied as migration `20261221_legal_forms` (legal_settings, legal_forms, resignations + submit/withdraw/decide RPCs).
- Edge function `legal-ai` v1 deployed, verify_jwt = true (same source as git).
- Both were tested first inside rolled-back transactions on the live DB (owners see, staff and anon don't; one pending resignation; staff cannot decide).
- Rollback: `20261221_legal_forms_ROLLBACK.sql` then `20261221_legal_affairs_ROLLBACK.sql` (deletes data: Badr's yes first); delete function `legal-ai`.
