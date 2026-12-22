# APP project files (ismnxzvywbhboxgiiuqh)

These belong to the customers/subscriptions Supabase project, not HR. They live here because they are part of the LoCarb Claude connector (`supabase/functions/locarb-mcp`). Merging this repo does **not** deploy them; they are applied by hand after owner approval.

- `migrations/20261212_claude_subs_stats.sql` — subscription totals (counts only; revenue only for finance), service role only.
- `functions/claude-app` — checks the employee's HR token, then returns `bot_voc_summary` or `claude_subs_stats`. Deploy with verify_jwt = false.
- `migrations/20261223_wa_meta_listener.sql` + `functions/wa-meta-hook` — stage 2 of moving WhatsApp from Rabt to Meta (plan: locarb-map `docs/WHATSAPP-META-PLAN.md`). A listener that only stores Meta's webhooks in `wa_meta_events` (30 days); it never sends. Deploy the function with verify_jwt = false (it checks Meta's signature itself). The owner keys panel in `vps/appv2` gets the two Meta keys and the webhook URL.
