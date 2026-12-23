# tap-relay

Tap answers its reporting APIs only for server addresses it has approved (error 2108 since 12 Dec 2026).
Supabase has no fixed address, so the list of charges goes out through the portal server, `91.108.104.173`.

`tap-refunds` / `tap-history-sync` → `https://locarbkw.com:8443/v2/charges/list` (nginx) → `relay.py` on 127.0.0.1:18082 → `api.tap.company`

- Only `POST /v2/charges/list`. Refunds, single charges and payments still go straight to Tap.
- Needs the secret `x-relay-token`. It lives in `private.app_secrets`; the server and git hold only its SHA-256.
- Leaves over IPv4 only: the server also has an IPv6 address that Tap does not know.
- At most 120 calls a minute and 1,200 an hour. No key, body or customer detail in any log.
- Another Tap list later (e.g. `/v2/payouts/list` for locarb-app): add it to `ALLOW` in `relay.py` and to the nginx block in `install.sh`.

## Status: NOT LIVE. Going live waits for Badr's yes
1. SQL: create `tap_relay_token` in `private.app_secrets` (32 random bytes, hex) and read back only its SHA-256.
2. Put that SHA-256 in `tools/tap-relay/token.sha256` and merge to main. `tap-relay.yml` installs it and checks it from outside.
3. Check that live `tap-refunds` (v12) and `tap-history-sync` (v1) still equal git before this branch, then deploy both.
4. SQL: `tap_relay_url` = `https://locarbkw.com:8443`. This is the switch.
5. One phone search on the refunds page. `journalctl -u tap-relay` shows `list 403` until Tap approves the address, `list 200` after.
6. After Tap approves: run `tap-history-sync` once for the months since the copy stopped (9 Dec 2026).

## Undo
- At once: empty `tap_relay_url`. The functions ask Tap directly again within a minute.
- On the server: Actions → Tap relay → Run workflow → `remove`. It deletes the three files it added and reloads nginx.
- Functions: deploy the previous version from git.

## Test
`DENO=deno bash tools/tap-relay/test/run.sh` on a throwaway machine as root (nginx, PostgreSQL 16, node, deno). About 30 seconds.
Real: installer, nginx, relay, both functions. Stand-ins: Tap, Supabase Auth, the service manager.
Not covered: Tap's real answer to our address, and the real server's nginx and firewall.
