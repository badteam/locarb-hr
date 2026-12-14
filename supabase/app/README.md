# APP project files (ismnxzvywbhboxgiiuqh)

These belong to the customers/subscriptions Supabase project, not HR. They live here because they are part of the LoCarb Claude connector (`supabase/functions/locarb-mcp`). Merging this repo does **not** deploy them; they are applied by hand after owner approval.

- `migrations/20261212_claude_subs_stats.sql` — subscription totals (counts only; revenue only for finance), service role only.
- `functions/claude-app` — checks the employee's HR token, then returns `bot_voc_summary` or `claude_subs_stats`. Deploy with verify_jwt = false.
- `migrations/20261214_messaging_health.sql` — سند check: `messaging_health('ig'|'wa')` answers 200 "ok" or 503 when Rabt replies are failing (e.g. Instagram connection expired). No customer data. Pair with HR migration `20261214_sanad_messaging_targets.sql`.
