#!/usr/bin/env bash
# End-to-end test on a throwaway machine only (root, nginx, PostgreSQL 16, deno, node). Never on the portal server.
#   DENO=/path/to/deno bash tools/tap-relay/test/run.sh
# Real: install.sh, nginx, relay.py, tap-refunds, tap-history-sync. Stand-ins: Tap, Supabase Auth, the service manager.
set -uo pipefail
[ ! -d /var/www/html/locarbkw.com ] || { echo "this is the portal server, stop"; exit 1; }
REPO=$(cd "$(dirname "$0")/../../.." && pwd); T=$REPO/tools/tap-relay/test; W=$(mktemp -d); chmod 755 "$W"
DENO=${DENO:-deno}; PASS=0; FAIL=0; PIDS=()
ok() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "PASS $1"; else FAIL=$((FAIL+1)); echo "FAIL $1: got [$2] want [$3]"; fi; }
stop() { kill "${PIDS[@]}" 2>/dev/null; [ -f "$W/relay.pid" ] && kill "$(cat "$W/relay.pid")" 2>/dev/null; nginx -s stop 2>/dev/null; su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D $W/pg -m immediate stop" >/dev/null 2>&1; }
trap stop EXIT
export no_proxy=localhost,127.0.0.1,locarbkw.com NO_PROXY=localhost,127.0.0.1,locarbkw.com

# certificates: one for the site, one for "Tap"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout $W/ca.key -out $W/ca.pem -subj /CN=test-ca -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout $W/k.pem -out $W/c.csr -subj /CN=localhost 2>/dev/null
openssl x509 -req -in $W/c.csr -CA $W/ca.pem -CAkey $W/ca.key -CAcreateserial -days 2 -out $W/c.pem -extfile <(printf "subjectAltName=DNS:localhost,DNS:locarbkw.com\nauthorityKeyIdentifier=keyid\nsubjectKeyIdentifier=hash\n") 2>/dev/null
node $T/mock.mjs $W/c.pem $W/k.pem $W & PIDS+=($!)
# a site like the live one, for the installer to find the certificate in
cat > /etc/nginx/conf.d/site-test.conf <<EOF
server { listen 9080; server_name locarbkw.com; return 301 https://\$host\$request_uri; }
server { listen 9443 ssl; server_name locarbkw.com; ssl_certificate $W/c.pem; ssl_certificate_key $W/k.pem; location / { return 200 "site"; } }
EOF
for i in $(seq 4000); do echo "# a long config, like the live one: line $i of padding padding padding"; done >> /etc/nginx/conf.d/site-test.conf
nginx -s stop 2>/dev/null; sleep 0.5; nginx
# stand-in for systemctl
mkdir $W/bin; cat > $W/bin/systemctl <<EOF
#!/bin/bash
case "\$*" in
  *"restart tap-relay"*) [ -f $W/relay.pid ] && kill \$(cat $W/relay.pid) 2>/dev/null; sleep 0.3
     PORT=18082 TAP_HOST=localhost TAP_PORT=19443 TAP_CA_FILE=$W/ca.pem PER_MINUTE=\${PER_MINUTE:-120} PYTHONUNBUFFERED=1 setsid nohup python3 -I /opt/tap-relay/relay.py > $W/relay.log 2>&1 < /dev/null & echo \$! > $W/relay.pid ;;
  *"disable --now tap-relay"*) [ -f $W/relay.pid ] && kill \$(cat $W/relay.pid) 2>/dev/null; rm -f $W/relay.pid ;;
  *"reload nginx"*) nginx -s reload ;;
esac
exit 0
EOF
chmod +x $W/bin/systemctl; export PATH=$W/bin:$PATH
TOKEN=$(openssl rand -hex 32)
mkdir $W/kit; cp $REPO/tools/tap-relay/{relay.py,install.sh,find_cert.py} $W/kit/

echo "== installer"
bash $W/kit/install.sh >/dev/null 2>&1; ok "no fingerprint: refuses" "$?" 1
ok "and adds nothing" "$(ls /etc/nginx/conf.d/tap-relay.conf /opt/tap-relay 2>/dev/null | wc -l)" 0
printf '%s' "$TOKEN" | sha256sum | cut -d' ' -f1 > $W/kit/token.sha256
BEFORE=$(sha256sum /etc/nginx/nginx.conf /etc/nginx/conf.d/site-test.conf | sha256sum)
printf 'import sys\nsys.exit(1)\n' > $W/broken.py; mv $W/kit/relay.py $W/good.py; cp $W/broken.py $W/kit/relay.py
bash $W/kit/install.sh >/dev/null 2>&1; ok "relay that cannot start: install fails" "$([ $? -ne 0 ] && echo yes)" yes
ok "and is cleaned up" "$(ls /etc/nginx/conf.d/tap-relay.conf /etc/systemd/system/tap-relay.service /opt/tap-relay 2>/dev/null | wc -l)" 0
cp $W/good.py $W/kit/relay.py; sleep 1
bash $W/kit/install.sh > $W/inst.log 2>&1; ok "installs" "$?" 0; tail -1 $W/inst.log
ok "site's own files untouched" "$(sha256sum /etc/nginx/nginx.conf /etc/nginx/conf.d/site-test.conf | sha256sum)" "$BEFORE"
ok "secret itself is not on the server" "$(grep -rl "$TOKEN" /opt/tap-relay /etc/nginx /etc/systemd/system 2>/dev/null | wc -l)" 0
command -v systemd-analyze >/dev/null && ok "service file is valid" "$(systemd-analyze verify /etc/systemd/system/tap-relay.service 2>&1 | grep -c tap-relay.service)" 0

echo "== who can use it"
R=https://locarbkw.com:8443; C="curl -s --max-time 10 --cacert $W/ca.pem --resolve locarbkw.com:8443:127.0.0.1 --resolve locarbkw.com:9443:127.0.0.1"
code() { $C -o /dev/null -w '%{http_code}' "$@"; }
A="Authorization: Bearer sk_test_fake_key_897543"; X="x-relay-token: $TOKEN"; B='{"period":{"date":{"from":1,"to":2}},"limit":50}'
ok "health" "$(code $R/health)" 200
ok "good call goes through" "$(code $R/v2/charges/list -H "$A" -H "$X" -d "$B")" 200
ok "no secret" "$(code $R/v2/charges/list -H "$A" -d "$B")" 401
ok "wrong secret" "$(code $R/v2/charges/list -H "$A" -H "x-relay-token: x" -d "$B")" 401
ok "refund path closed" "$(code $R/v2/refunds -H "$A" -H "$X" -d "$B")" 404
ok "refund path closed inside nginx too" "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18082/v2/refunds -H "$A" -H "$X" -d "$B")" 404
ok "create-charge path closed" "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18082/v2/charges -H "$A" -H "$X" -d "$B")" 404
ok "full address in the path closed" "$(curl -s -o /dev/null -w '%{http_code}' --request-target http://example.com/ http://127.0.0.1:18082/ -H "$A" -H "$X" -d "$B")" 404
ok "climbing out of the path closed" "$(curl -s -o /dev/null -w '%{http_code}' --path-as-is http://127.0.0.1:18082/v2/charges/list/../../refunds -H "$A" -H "$X" -d "$B")" 404
ok "reading with GET closed" "$(code $R/v2/charges/list -H "$X")" 403
ok "extra field refused" "$(code $R/v2/charges/list -H "$A" -H "$X" -d '{"amount":5}')" 400
ok "limit over 50 refused" "$(code $R/v2/charges/list -H "$A" -H "$X" -d '{"limit":500}')" 400
ok "big body refused" "$(head -c 9000 /dev/zero | tr '\0' a | $C -o /dev/null -w '%{http_code}' $R/v2/charges/list -H "$A" -H "$X" --data-binary @-)" 413
ok "no Tap key refused" "$(code $R/v2/charges/list -H "$X" -d "$B")" 400
ok "site still answers" "$($C https://locarbkw.com:9443/)" site
ok "relay listens on this machine only" "$(ss -ltnH '( sport = :18082 )' | awk '{print $4}')" 127.0.0.1:18082

echo "== the functions"
su postgres -c "/usr/lib/postgresql/16/bin/initdb -D $W/pg -A trust" >/dev/null 2>&1 || { install -d -o postgres $W/pg; su postgres -c "/usr/lib/postgresql/16/bin/initdb -D $W/pg -A trust" >/dev/null; }
su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D $W/pg -o '-p 15432 -k /tmp' -w start" >/dev/null
P="psql -qAt -h 127.0.0.1 -p 15432 -U postgres"; $P -v ON_ERROR_STOP=1 -f $T/schema.sql
fn() { SUPABASE_DB_URL=postgres://postgres@127.0.0.1:15432/postgres SUPABASE_URL=http://127.0.0.1:19080 SUPABASE_SERVICE_ROLE_KEY=x FN_PORT=$2 DENO_TLS_CA_STORE=system DENO_CERT=$W/ca.pem DENO_NO_UPDATE_CHECK=1 \
  $DENO run -A --no-check --node-modules-dir=none --preload $T/direct.ts $REPO/supabase/functions/$1/index.ts > $W/$1.log 2>&1 & PIDS+=($!); }
grep -q "locarbkw.com" /etc/hosts || { echo "127.0.0.1 locarbkw.com # tap-relay-test" >> /etc/hosts; }
start_fns() { fn tap-refunds 19001; fn tap-history-sync 19002; for _ in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:19001 && curl -s -o /dev/null http://127.0.0.1:19002 && return; sleep 1; done; echo "functions did not start"; tail -5 $W/*.log; }
restart_fn() { kill "${PIDS[-1]}" "${PIDS[-2]}" 2>/dev/null; sleep 0.5; start_fns; }
start_fns
look() { curl -s -X POST http://127.0.0.1:19001 -H 'authorization: Bearer staff' -d "{\"action\":\"lookup\",\"q\":\"$1\"}"; }
ids() { python3 -c "import sys,json;d=json.load(sys.stdin);print(','.join(sorted(r['charge_id'] for r in d.get('results',[]))),'|',(d.get('warn') or '')[:20])"; }
listed() { curl -s http://127.0.0.1:19080/seen | python3 -c "import sys,json;d=[x for x in json.load(sys.stdin) if x['url'].endswith('/list')];print(len(d),'direct' if any(x['direct'] for x in d) else 'relay',*(['token-leaked'] if any('x-relay-token' in x['headers'] for x in d) else []))"; }
curl -s http://127.0.0.1:19080/seen >/dev/null

ok "today: refused by Tap, only the old copy" "$(look 55550001 | ids)" "chg_OLD | Tap رافض البحث في ال"
ok "today: three calls, straight to Tap" "$(listed)" "3 direct"
$P -c "insert into private.app_secrets(key,value) values ('tap_relay_url','https://locarbkw.com:8443'),('tap_relay_token','$TOKEN'),('monitor_run_token','mon')"; restart_fn
curl -s http://127.0.0.1:19080/mode/busy >/dev/null
ok "Tap busy: says unfinished, not 'refused'" "$(look 55550001 | ids)" "chg_OLD | البحث المباشر في Tap"
ok "and the copy is not marked fresh" "$($P -c "select count(*) from private.tap_charges where synced_at>now()-interval '1 day'")" 0
curl -s http://127.0.0.1:19080/mode/denied >/dev/null
ok "before Tap approves: same as today" "$(look 55550001 | ids)" "chg_OLD | Tap رافض البحث في ال"
curl -s http://127.0.0.1:19080/mode/ok >/dev/null; curl -s http://127.0.0.1:19080/seen >/dev/null
ok "after: new payments found, even minutes old" "$(look 55550001 | ids)" "chg_JUSTNOW,chg_N100,chg_OLD | "
ok "all through the relay" "$(listed)" "5 relay"
ok "result kept in the copy" "$($P -c "select count(*) from private.tap_charges")" 132
ok "next search finds the same" "$(look 55550001 | ids)" "chg_JUSTNOW,chg_N100,chg_OLD | "
ok "with one page per account" "$(listed)" "3 relay"
ok "no session: refused" "$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:19001 -d '{"action":"lookup","q":"55550001"}')" 401
ok "search by payment number still straight to Tap" "$(curl -s http://127.0.0.1:19080/seen >/dev/null; look chg_N5 | ids; curl -s http://127.0.0.1:19080/seen | python3 -c "import sys,json;print(all(x['direct'] for x in json.load(sys.stdin)))")" "chg_N5 | 
True"
M=$(date -u -d '+3 hours' +%Y-%m)
ok "history pull works through the relay" "$(curl -s -X POST http://127.0.0.1:19002 -H 'x-monitor-token: mon' -d "{\"months\":[\"$M\"],\"slots\":[\"897543\"]}" | python3 -c "import sys,json;o=json.load(sys.stdin)['out'][0];print(o['done'],o['err'],o['rows']>0)")" "True None True"
ok "and never direct" "$(listed | cut -d' ' -f2)" relay
# one account approved and fresh, the other still refused with an older copy (live since 27 Dec 2026)
$P -c "insert into private.tap_charges(charge_id,slot,status,amount,currency,charged_at,customer_phone,synced_at) values ('chg_OLD2','68020530','CAPTURED',5,'KWD',now()-interval '20 days','96555550001',now()-interval '18 days'),('chg_IDLE','68020531','FAILED',5,'KWD',now()-interval '60 days','1',now()-interval '18 days'); update private.tap_charges set synced_at=now()-interval '2 days' where slot='897543'"
until_day() { look 55550001 | python3 -c "import sys,json,re;m=re.search(r'\d{4}-\d\d-\d\d',json.load(sys.stdin).get('warn') or '');print(m and m[0])"; }
curl -s http://127.0.0.1:19080/mode/partial >/dev/null
ok "one account refused: date shown is that account's" "$(until_day)" "$(date -u -d '-18 days' +%F)"
ok "the approved account is kept fresh" "$($P -c "select max(synced_at)>now()-interval '1 hour' from private.tap_charges where slot='897543'")" t
ok "the refused one is not" "$($P -c "select max(synced_at)<now()-interval '17 days' from private.tap_charges where slot='68020530'")" t
curl -s http://127.0.0.1:19080/mode/both >/dev/null
ok "approved later: its missing days are searched" "$(look 55550001 | ids)" "chg_JUSTNOW,chg_N100,chg_OLD,chg_OLD2,chg_SECOND | "
ok "an account with nothing new moves on too" "$($P -c "select max(synced_at)>now()-interval '1 hour' from private.tap_charges where slot='68020531'")" t
curl -s http://127.0.0.1:19080/mode/ok >/dev/null
kill "$(cat $W/relay.pid)"; sleep 0.5
ok "relay down: page still answers, says unfinished" "$(look 55550001 | ids)" "chg_JUSTNOW,chg_N100,chg_OLD,chg_OLD2,chg_SECOND | البحث المباشر في Tap"
$P -c "update private.app_secrets set value='' where key='tap_relay_url'"; restart_fn; curl -s http://127.0.0.1:19080/seen >/dev/null
look 55550001 >/dev/null; ok "switch off: back to asking Tap directly" "$(listed)" "3 direct"

echo "== limits, logs, removal"
PER_MINUTE=5 bash $W/kit/install.sh >/dev/null 2>&1; ok "installs again over itself" "$?" 0
L=""; for _ in 1 2 3 4 5 6 7; do L="$L $(code $R/v2/charges/list -H "$A" -H "$X" -d "$B")"; done; ok "stops after the limit" "$L" " 200 200 200 200 200 429 429"
ok "logs hold no key, secret or phone" "$(cat $W/*.log | grep -Ec "sk_test|$TOKEN|5555000|6000[0-9]{4}")" 0
bash $W/kit/install.sh remove >/dev/null 2>&1; ok "removes" "$?" 0
ok "nothing left behind" "$(ls /etc/nginx/conf.d/tap-relay.conf /etc/systemd/system/tap-relay.service /opt/tap-relay 2>/dev/null | wc -l)" 0
sleep 0.5; ok "site answers after removal" "$($C https://locarbkw.com:9443/)" site
rm -f /etc/nginx/conf.d/site-test.conf; sed -i '/# tap-relay-test$/d' /etc/hosts 2>/dev/null || true
echo "$PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]
