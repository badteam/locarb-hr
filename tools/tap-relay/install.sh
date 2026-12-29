#!/usr/bin/env bash
# Puts tap-relay on the portal server, or takes it off. Run as root, from the folder that holds relay.py and token.sha256.
#   bash install.sh           install or update
#   bash install.sh check     read only: say whether this server is what the installer expects
#   bash install.sh remove    take everything off again
# It only adds new files. The site's own nginx files are read, never changed. If anything fails, it removes what it added.
set -euo pipefail
DOMAIN=locarbkw.com
PUBLIC_PORT=8443
LOCAL_PORT=18082
DIR=/opt/tap-relay
UNIT=/etc/systemd/system/tap-relay.service
SITE=/etc/nginx/conf.d/tap-relay.conf
HERE=$(cd "$(dirname "$0")" && pwd)

remove_all() {
  systemctl disable --now tap-relay >/dev/null 2>&1 || true
  rm -f "$UNIT" "$SITE"
  rm -f /opt/tap-relay/relay.py /opt/tap-relay/token.sha256
  rmdir "$DIR" 2>/dev/null || true
  systemctl daemon-reload
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx; fi
  if command -v ufw >/dev/null && [[ "$(ufw status)" == *"Status: active"* ]]; then ufw delete allow $PUBLIC_PORT/tcp >/dev/null 2>&1 || true; fi
}

[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
if [ "${1:-}" = remove ]; then remove_all; echo "tap-relay removed"; exit 0; fi

if [ "${1:-}" = check ]; then
  # facts only, never the config itself: it could hold something private
  echo "os: $(. /etc/os-release; echo "$PRETTY_NAME") | python: $(python3 -V 2>&1) | $(nginx -v 2>&1) | systemd: $(systemctl is-system-running 2>/dev/null)"
  nginx -t >/dev/null 2>&1 && echo "nginx config: ok" || echo "nginx config: PROBLEM"
  echo "nginx service: $(systemctl is-active nginx) | conf.d read: $(nginx -T 2>/dev/null | grep -cE 'include +/etc/nginx/conf\.d/\*\.conf')"
  echo "certificate: $(nginx -T 2>/dev/null | python3 "$HERE/find_cert.py" "$DOMAIN" | cut -d' ' -f1)"
  C=$(nginx -T 2>/dev/null | python3 "$HERE/find_cert.py" "$DOMAIN" | cut -d' ' -f1)
  [ -f "$C" ] && openssl x509 -in "$C" -noout -issuer -enddate -ext subjectAltName
  # this repo and its run logs are public: say only what the installer needs, not what else runs here
  for p in $PUBLIC_PORT $LOCAL_PORT; do echo "port $p: $([ -n "$(ss -ltnH "( sport = :$p )")" ] && echo used || echo free)"; done
  echo "firewall: $(command -v ufw >/dev/null && ufw status | head -1 || echo none)"
  echo "already there: $(ls -d "$DIR" "$UNIT" "$SITE" 2>/dev/null | wc -l) files | disk free: $(df -h / | awk 'NR==2{print $4}') | memory free: $(free -m | awk '/Mem/{print $7}') MB"
  echo "relay: $(systemctl is-active tap-relay 2>/dev/null) | restarts: $(systemctl show tap-relay -p NRestarts --value 2>/dev/null)"
  journalctl -u tap-relay -n 8 --no-pager -o short-iso 2>/dev/null | grep -E "(list|read|refund) [0-9]|refused" | sed 's/^/relay log: /' || true
  echo "Tap over IPv4: $(getent ahostsv4 api.tap.company | awk 'NR==1{print "resolves"}') | leaves from: $(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
  exit 0
fi

grep -Eq '^[0-9a-f]{64}$' "$HERE/token.sha256" 2>/dev/null || { echo "token.sha256 is missing or is not a SHA-256"; exit 1; }
nginx -t >/dev/null 2>&1 || { echo "nginx has a problem already, nothing done"; exit 1; }
# read once: "nginx -T | grep -q" fails on a long config, because grep leaves before nginx has finished writing
CONF=$(nginx -T 2>/dev/null)
grep -Eq 'include +/etc/nginx/conf\.d/\*\.conf' <<<"$CONF" || { echo "nginx does not read conf.d, nothing done"; exit 1; }
for p in $PUBLIC_PORT $LOCAL_PORT; do
  if [ -n "$(ss -ltnH "( sport = :$p )")" ] && [ ! -f "$UNIT" ]; then echo "port $p is in use, nothing done"; exit 1; fi
done

# the certificate the site already uses
read -r CERT KEY < <(python3 "$HERE/find_cert.py" "$DOMAIN" <<<"$CONF") || true
[ -f "${CERT:-}" ] && [ -f "${KEY:-}" ] || { echo "certificate of $DOMAIN not found, nothing done"; exit 1; }

FRESH=1; [ -f "$UNIT" ] && FRESH=0
trap 'echo "install failed at line $LINENO"; systemctl show tap-relay -p ActiveState,Result; journalctl -u tap-relay -n 15 --no-pager -o cat 2>/dev/null || true; if [ "$FRESH" = 1 ]; then remove_all; echo "everything added was removed"; else put_back; echo "the version before was put back"; fi' ERR
# an update that fails leaves the version that worked
OLD=$(mktemp -d)
if [ "$FRESH" = 0 ]; then cp -p "$DIR/relay.py" "$DIR/token.sha256" "$UNIT" "$SITE" "$OLD/"; fi
put_back() { cp -p "$OLD/relay.py" "$OLD/token.sha256" "$DIR/"; cp -p "$OLD/tap-relay.service" "$UNIT"; cp -p "$OLD/tap-relay.conf" "$SITE"; systemctl daemon-reload; systemctl restart tap-relay || true; nginx -t && systemctl reload nginx || true; }

install -d -m 700 /root/locarb-deploy-backups
tar czf "/root/locarb-deploy-backups/nginx-before-tap-relay-$(date -u +%Y%m%dT%H%M%SZ).tgz" -C /etc nginx
install -d -m 755 "$DIR"
install -m 644 "$HERE/relay.py" "$DIR/relay.py"
install -m 644 "$HERE/token.sha256" "$DIR/token.sha256"

cat > "$UNIT" <<EOF
[Unit]
Description=LoCarb: Tap list, reads and refunds through this server's fixed address
After=network-online.target
Wants=network-online.target

[Service]
Environment=PORT=$LOCAL_PORT PYTHONUNBUFFERED=1
ExecStart=/usr/bin/python3 -I $DIR/relay.py
Restart=always
RestartSec=3
DynamicUser=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
CapabilityBoundingSet=
MemoryMax=128M

[Install]
WantedBy=multi-user.target
EOF

cat > "$SITE" <<EOF
# Added by locarb-hr tools/tap-relay/install.sh. Delete this file and reload nginx to undo.
server {
    listen $PUBLIC_PORT ssl;
    server_name $DOMAIN;
    ssl_certificate $CERT;
    ssl_certificate_key $KEY;
    ssl_protocols TLSv1.2 TLSv1.3;
    access_log off;
    client_max_body_size 4k;
    location = /health { proxy_pass http://127.0.0.1:$LOCAL_PORT; }
    location = /v2/charges/list {
        limit_except POST { deny all; }
        proxy_pass http://127.0.0.1:$LOCAL_PORT;
        proxy_read_timeout 35s;
    }
    location = /v2/refunds {
        limit_except POST { deny all; }
        proxy_pass http://127.0.0.1:$LOCAL_PORT;
        proxy_read_timeout 35s;
        proxy_next_upstream off;
    }
    location ~ "^/v2/(charges/chg|refunds/re)_[A-Za-z0-9]+\$" {
        limit_except GET { deny all; }
        proxy_pass http://127.0.0.1:$LOCAL_PORT;
        proxy_read_timeout 35s;
    }
    location / { return 404; }
}
EOF

systemctl daemon-reload
systemctl enable tap-relay >/dev/null 2>&1
systemctl restart tap-relay
nginx -t
systemctl reload nginx
if command -v ufw >/dev/null && [[ "$(ufw status)" == *"Status: active"* ]]; then ufw allow $PUBLIC_PORT/tcp >/dev/null; fi
# both take a moment: the service to start, and nginx to open the new port after a reload
answers() { for _ in $(seq 15); do curl -kfsS --max-time 3 "$@" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }
answers "http://127.0.0.1:$LOCAL_PORT/health"
# -k: only checks that nginx reaches the relay; the workflow checks the certificate from outside
answers --resolve "$DOMAIN:$PUBLIC_PORT:127.0.0.1" "https://$DOMAIN:$PUBLIC_PORT/health"
trap - ERR
rm -rf "$OLD"
echo "tap-relay is on"
