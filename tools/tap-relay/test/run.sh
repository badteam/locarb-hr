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
RF() { printf '{"charge_id":"%s","amount":%s,"currency":"KWD","reason":"r","reference":{"merchant":"lc-refund-%s","idempotent":"lc-refund-%s"}}' "$1" "$2" "$3" "$3"; }
ok "refund: no secret" "$(code $R/v2/refunds -H "$A" -d "$(RF chg_N90 1 aaaaaaaa)")" 401
ok "refund: a list body is refused" "$(code $R/v2/refunds -H "$A" -H "$X" -d "$B")" 400
ok "refund: amount 0, over 1000 or as text refused" "$(for a in 0 -1 1001 '"5"' true NaN; do code $R/v2/refunds -H "$A" -H "$X" -d "$(RF chg_N90 $a aaaaaaaa)"; done)" 400400400400400400
ok "refund: other reference refused" "$(code $R/v2/refunds -H "$A" -H "$X" -d "$(RF chg_N90 1 zzz)")" 400
ok "refund: goes through" "$(code $R/v2/refunds -H "$A" -H "$X" -d "$(RF chg_N90 1 aaaaaaaa)")" 200
ok "refund: same reference never goes twice" "$($C $R/v2/refunds -H "$A" -H "$X" -d "$(RF chg_N90 1 aaaaaaaa)")" '{"relay_error": "repeat", "sent": true}'
ok "refund: Tap got it once" "$(curl -s http://127.0.0.1:19080/seen | python3 -c "import sys,json;print(sum(x['url']=='/v2/refunds' for x in json.load(sys.stdin)))")" 1
ok "refund: GET closed" "$(code $R/v2/refunds -H "$A" -H "$X")" 403
ok "one charge, read" "$(code $R/v2/charges/chg_N90 -H "$A" -H "$X")" 200
ok "one refund, read" "$(code $R/v2/refunds/re_T1 -H "$A" -H "$X")" 200
ok "read: no secret" "$(code $R/v2/charges/chg_N90 -H "$A")" 401
ok "read: other paths closed" "$(for p in charges/cus_1 customers/chg_1 refunds/chg_1 charges/chg_1/void charges/chg_1%2e; do code $R/v2/$p -H "$A" -H "$X"; done)" 404404404404404
ok "read: POST closed" "$(code $R/v2/charges/chg_N90 -H "$A" -H "$X" -d "$B")" 403
ok "create-charge path closed" "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18082/v2/charges -H "$A" -H "$X" -d "$B")" 404
ok "full address in the path closed" "$(curl -s -o /dev/null -w '%{http_code}' --request-target http://example.com/ http://127.0.0.1:18082/ -H "$A" -H "$X" -d "$B")" 404
ok "climbing out of the path closed" "$(curl -s -o /dev/null -w '%{http_code}' --path-as-is http://127.0.0.1:18082/v2/charges/list/../../charges -H "$A" -H "$X" -d "$B")" 404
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

echo "== refunds"
act() { curl -s -X POST http://127.0.0.1:19001 -H "authorization: Bearer $1" -d "$2"; }
rq() { act staff "{\"action\":\"request\",\"charge_id\":\"$1\",\"amount\":$2,\"reason\":\"test\"}"; }
out() { python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('outcome'),d.get('tap_status'),'error' if d.get('error') else '')"; }
sentn() { curl -s http://127.0.0.1:19080/seen | python3 -c "import sys,json;d=[x for x in json.load(sys.stdin) if x['url']=='/v2/refunds'];print(len(d),'direct' if any(x['direct'] for x in d) else 'relay')"; }
row() { $P -c "select status||' '||coalesce(tap_status,'-')||' '||coalesce(tap_refund_id,'-') from private.tap_refunds where charge_id='$1' order by requested_at desc limit 1"; }
rid() { $P -c "select id from private.tap_refunds where charge_id='$1' order by requested_at desc limit 1"; }
chk() { act "${2:-owner}" "{\"action\":\"check_refund\",\"id\":\"$(rid $1)\"}"; }
mode() { curl -s http://127.0.0.1:19080/mode/$1 >/dev/null; }
$P -c "insert into private.app_secrets(key,value) values ('refund_direct','on')"
sentn >/dev/null
ok "switch off, as today: Tap refuses the direct way" "$(rq chg_N1 5 | out)" "failed REFUSED "
ok "asked once, directly" "$(sentn)" "1 direct"
ok "row says failed, not waiting" "$(row chg_N1)" "failed REFUSED -"
$P -c "insert into private.app_secrets(key,value) values ('tap_relay_refunds','on')"; restart_fn; sentn >/dev/null
ok "switch on: refund done" "$(rq chg_N1 5 | out)" "done REFUNDED "
ok "asked once, through the relay" "$(sentn)" "1 relay"
ok "more than what is left: not sent" "$(rq chg_N1 16 | out)" "None None error"
ok "the rest can go" "$(rq chg_N1 15 | out)" "done REFUNDED "
sentn >/dev/null; mode denied
ok "Tap refuses our server too: failed at once" "$(rq chg_N2 5 | out)" "failed REFUSED "
mode decline; ok "Tap declines: failed" "$(rq chg_N3 5 | out)" "failed DECLINED "
mode cut; ok "answer lost: waits, not failed" "$(rq chg_N4 5 | out)" "processing UNKNOWN "
ok "a second request on it is refused" "$(rq chg_N4 5 | out)" "None None error"
mode ok; ok "each asked once" "$(sentn)" "3 relay"
ok "staff can't settle it" "$(chk chg_N4 staff | out)" "None None error"
ok "check finds it at Tap" "$(chk chg_N4 | out)" "done REFUNDED "
ok "with its number, and no new refund" "$(row chg_N4 | cut -c1-19) $(sentn)" "done REFUNDED re_T5 0 relay"
stuck() { $P -c "insert into private.tap_refunds(slot,charge_id,amount,reason,status,tap_status,error,decided_at) values ('897543','$1',5,'x','processing','UNKNOWN','$2',now()-interval '$3')"; }
stuck chg_N6 '{"http":403,"tap":{"errors":[{"code":"2108"}]}}' '1 hour'; ok "old stuck row Tap had refused: failed after a look" "$(chk chg_N6 | out)" "failed REFUSED "
stuck chg_N7 '{"http":0}' '1 hour'; ok "unknown and fresh: keeps waiting" "$(chk chg_N7 | out)" "processing UNKNOWN error"
stuck chg_N8 '{"http":0}' '2 days'; ok "unknown, a day later, nothing at Tap: failed" "$(chk chg_N8 | out)" "failed NOT_FOUND "
code $R/v2/refunds -H "$A" -H "$X" -d "$(RF chg_N9 7 bbbbbbbb)" >/dev/null; stuck chg_N9 '{"http":403}' '1 hour'
ok "another refund on the charge: left for a person" "$(chk chg_N9 | out)" "processing UNKNOWN error"
$P -c "insert into private.tap_refunds(slot,charge_id,charge_amount,amount,reason,requested_by_name) values ('897543','chg_N10',20,20,'x','S')"
code $R/v2/refunds -H "$A" -H "$X" -d "$(RF chg_N10 20 cccccccc)" >/dev/null; sentn >/dev/null
ok "refunded in Tap before the owner approves: not sent again" "$(act owner "{\"action\":\"approve\",\"id\":\"$(rid chg_N10)\"}" | out) $(sentn)" "failed ALREADY_REFUNDED  0 relay"
kill "$(cat $W/relay.pid)"; sleep 0.5
ok "relay down: refund waits, never goes direct" "$(rq chg_N11 5 | out) $(sentn)" "processing UNKNOWN  0 relay"
ok "relay down: page still answers, says unfinished" "$(look 55550001 | ids)" "chg_JUSTNOW,chg_N100,chg_OLD,chg_OLD2,chg_SECOND | البحث المباشر في Tap"
$P -c "update private.app_secrets set value='' where key='tap_relay_url'"; restart_fn; curl -s http://127.0.0.1:19080/seen >/dev/null
look 55550001 >/dev/null; ok "switch off: back to asking Tap directly" "$(listed)" "3 direct"

echo "== limits, logs, removal"
PER_MINUTE=5 bash $W/kit/install.sh >/dev/null 2>&1; ok "installs again over itself" "$?" 0
cp $W/broken.py $W/kit/relay.py; PER_MINUTE=5 bash $W/kit/install.sh >/dev/null 2>&1; ok "an update that can't start fails" "$([ $? -ne 0 ] && echo yes)" yes; sleep 1
ok "and the version before is back" "$(code $R/health)" 200; cp $W/good.py $W/kit/relay.py; PER_MINUTE=5 bash $W/kit/install.sh >/dev/null 2>&1
L=""; for _ in 1 2 3 4 5 6 7; do L="$L $(code $R/v2/charges/list -H "$A" -H "$X" -d "$B")"; done; ok "stops after the limit" "$L" " 200 200 200 200 200 429 429"
ok "logs hold no key, secret or phone" "$(cat $W/*.log | grep -Ec "chg_N[0-9]|lc-refund|sk_test|$TOKEN|5555000|6000[0-9]{4}")" 0
bash $W/kit/install.sh remove >/dev/null 2>&1; ok "removes" "$?" 0
ok "nothing left behind" "$(ls /etc/nginx/conf.d/tap-relay.conf /etc/systemd/system/tap-relay.service /opt/tap-relay 2>/dev/null | wc -l)" 0
sleep 0.5; ok "site answers after removal" "$($C https://locarbkw.com:9443/)" site
rm -f /etc/nginx/conf.d/site-test.conf; sed -i '/# tap-relay-test$/d' /etc/hosts 2>/dev/null || true
echo "$PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]
