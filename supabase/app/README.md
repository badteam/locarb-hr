# APP project files (ismnxzvywbhboxgiiuqh)

These belong to the customers/subscriptions Supabase project, not HR. They live here because they are part of the LoCarb Claude connector (`supabase/functions/locarb-mcp`). Merging this repo does **not** deploy them; they are applied by hand after owner approval.

- `migrations/20261212_claude_subs_stats.sql` — subscription totals (counts only; revenue only for finance), service role only.
- `functions/claude-app` — checks the employee's HR token, then returns `bot_voc_summary` or `claude_subs_stats`. Deploy with verify_jwt = false.
- `functions/inbox-extras` — 📌 pinned chats + 👥 team chat for the inbox page (served as a script to `/my/inbox/`). Deploy with verify_jwt = false. Copied from the live function on 14/12/2026, with the fix for the page freeze when 2+ chats are pinned.
