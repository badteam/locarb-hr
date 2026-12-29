# tap-relay

Tap answers its reporting APIs only for server addresses it has approved (error 2108 since 12 Dec 2026).
Since 26 Dec 2026 it refuses refunds (making and reading them) from other addresses too. Payments and single charges on the main account still work from anywhere.
Supabase has no fixed address, so these calls go out through the portal server, `91.108.104.173`.

`tap-refunds` / `tap-history-sync` → `https://locarbkw.com:8443/v2/…` (nginx) → `relay.py` on 127.0.0.1:18082 → `api.tap.company`

- Four calls only: `POST /v2/charges/list`, `POST /v2/refunds`, `GET /v2/charges/chg_…`, `GET /v2/refunds/re_…`. Payments (making a charge) never go this way.
- A refund goes to Tap once: no retry, the same reference is refused the second time, KWD only, 1,000 at most, 40 an hour.
- Refunds and single reads use it only while `private.app_secrets` has `tap_relay_refunds` = `on`. Without it they go straight to Tap, as before.
- Needs the secret `x-relay-token`. It lives in `private.app_secrets`; the server and git hold only its SHA-256.
- Leaves over IPv4 only: the server also has an IPv6 address that Tap does not know.
- At most 120 calls a minute and 1,200 an hour. No key, body or customer detail in any log.
- Another Tap list later (e.g. `/v2/payouts/list` for locarb-app): add it to `ALLOW` in `relay.py` and to the nginx block in `install.sh`.

## Going live (Badr said yes on 23 Dec 2026)
1. SQL: create `tap_relay_token` in `private.app_secrets` (32 random bytes, hex) and read back only its SHA-256.
2. Put that SHA-256 in `tools/tap-relay/token.sha256` and merge to main. `tap-relay.yml` installs it and checks it from outside.
3. Check that live `tap-refunds` (v12) and `tap-history-sync` (v1) still equal git before this branch, then deploy both.
4. SQL: `tap_relay_url` = `https://locarbkw.com:8443`. This is the switch.
5. One phone search on the refunds page. `journalctl -u tap-relay` shows `list 403` until Tap approves the address, `list 200` after.
6. After Tap approves: run `tap-history-sync` once for the months since the copy stopped (9 Dec 2026).

## Refunds through the server: LIVE since 29 Dec 2026, 10:05 Kuwait (Badr «نزل»)
Tap answered our address: old refunds read 200, and a refund asked on a charge number that does not exist got 400/1144 (not 403/2108). No money moved. The steps, as done:
1. Check that live `tap-refunds` (v14) still equals git before this branch. Merge to main: `tap-relay.yml` updates the server, `vps-deploy.yml` the refunds page.
2. Read an old refund (`GET /v2/refunds/re_…`) through the relay. Refused directly since 26 Dec, so a 200 here shows that Tap accepts our address. If it is still 403, stop: only Tap can open it.
3. Deploy `tap-refunds` (v15), then SQL: `tap_relay_refunds` = `on`. This is the switch.
4. On the refunds page an owner presses «تحقّق من Tap فقط» on a row stuck on «بانتظار تأكيد Tap». It only reads.
5. The first real refund only with Badr's yes to that refund.

Undo at once: empty `tap_relay_refunds`.

## Undo
- At once: empty `tap_relay_url`. The functions ask Tap directly again within a minute.
- On the server: Actions → Tap relay → Run workflow → `remove`. It deletes the three files it added and reloads nginx.
- Functions: deploy the previous version from git.

## Test
`DENO=deno bash tools/tap-relay/test/run.sh` on a throwaway machine as root (nginx, PostgreSQL 16, node, deno). About 30 seconds.
Real: installer, nginx, relay, both functions. Stand-ins: Tap, Supabase Auth, the service manager.
Not covered: Tap's real answer to our address, and the real server's nginx and firewall.
