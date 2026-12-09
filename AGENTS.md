# AGENTS.md — locarb-hr

This repo is part of LoCarb. The full shared rules for every AI assistant (Claude, ChatGPT/Codex) are in the private repo
`badteam/locarb-map` → `AGENTS.md`. Read it, plus `MAP.md`, `NOW.md`, `TASKS.md`, before any work.

Short version:
- Work on a branch (`claude/<topic>`, `chatgpt/<topic>`) and open a pull request. Merging to `main` deploys to GitHub Pages.
- Every database change = new file in `supabase/migrations/YYYYMMDD_name.sql` with a `-- ROLLBACK:` block.
- Any DELETE/DROP or anything irreversible needs the owner's explicit yes.
- Never commit keys, passwords or customer/employee data. This repo is public.
- Reply to the owner in Arabic, short and plain. No Egyptian dialect in any LoCarb page.
- At the end of a session update `locarb-map`: CHANGELOG.md, TASKS.md, NOW.md.
