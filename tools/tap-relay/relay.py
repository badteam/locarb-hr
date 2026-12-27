#!/usr/bin/env python3
"""tap-relay: lets LoCarb's own edge functions reach Tap from this server's fixed address.

Since 12 Dec 2026 Tap answers its reporting APIs only for server addresses it has approved (error 2108), and since
26 Dec 2026 it refuses refunds from any other address too. Supabase has no fixed address, so those calls come through here.

This is not a general proxy:
  - it listens on 127.0.0.1 only; nginx gives it HTTPS
  - every call needs the secret x-relay-token; only its SHA-256 is kept on this server
  - one fixed host (api.tap.company) and four calls: list charges, read one charge, read one refund, make a refund
  - a refund is sent to Tap once: never retried here, and the same reference is refused the second time
  - the Tap key passes through in memory; no key, body or customer detail is written to a log or to disk
"""
import hashlib, hmac, http.client, json, os, re, socket, ssl, sys, threading, time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = os.environ.get("TAP_HOST", "api.tap.company")
TAP_PORT = int(os.environ.get("TAP_PORT", "443"))
CA_FILE = os.environ.get("TAP_CA_FILE") or None          # tests only
PORT = int(os.environ.get("PORT", "18082"))
TOKEN_HASH = open(os.environ.get("TOKEN_HASH_FILE", "/opt/tap-relay/token.sha256")).read().split()[0].lower()
PER_MINUTE = int(os.environ.get("PER_MINUTE", "120"))    # Tap closed these APIs because of heavy repeated calls
PER_HOUR = int(os.environ.get("PER_HOUR", "1200"))
MAX_BODY, MAX_REPLY, TIMEOUT = 4096, 8 * 1024 * 1024, 25

REFUNDS_PER_HOUR = int(os.environ.get("REFUNDS_PER_HOUR", "40"))

# POST path -> the fields a request may carry
ALLOW = {"/v2/charges/list": {"period", "limit", "starting_after"},
         "/v2/refunds": {"charge_id", "amount", "currency", "reason", "reference", "metadata"}}
READ = re.compile(r"/v2/(charges/chg|refunds/re)_[A-Za-z0-9]{1,80}")

if not re.fullmatch(r"[0-9a-f]{64}", TOKEN_HASH):
    sys.exit("token hash file does not hold a SHA-256")

TLS = ssl.create_default_context(cafile=CA_FILE)
SLOTS = threading.BoundedSemaphore(8)
calls, calls_lock = deque(), threading.Lock()
refunds, sent_refs = deque(), {}                         # when, and which references, went to Tap


def over_limit():
    now = time.monotonic()
    with calls_lock:
        while calls and now - calls[0] > 3600:
            calls.popleft()
        if len(calls) >= PER_HOUR or sum(1 for t in calls if now - t <= 60) >= PER_MINUTE:
            return True
        calls.append(now)
        return False


def refund_blocked(ref):
    """Claims a refund reference, once. None when it may go, else a short reason."""
    now = time.monotonic()
    with calls_lock:
        while refunds and now - refunds[0] > 3600:
            refunds.popleft()
        if ref in sent_refs:
            return "repeat"
        if len(refunds) >= REFUNDS_PER_HOUR:
            return "refund limit"
        refunds.append(now)
        sent_refs[ref] = now
        if len(sent_refs) > 5000:
            del sent_refs[next(iter(sent_refs))]
        return None


class IPv4Connection(http.client.HTTPSConnection):
    """Tap approves the IPv4 address. This server also has an IPv6 one, so never leave from that."""
    def connect(self):
        info = socket.getaddrinfo(self.host, self.port, socket.AF_INET, socket.SOCK_STREAM)[0]
        raw = socket.create_connection(info[4], self.timeout)
        self.sock = TLS.wrap_socket(raw, server_hostname=self.host)


def problem(path, body):
    """None when the body is a plain list or refund request, else a short reason."""
    try:
        data = json.loads(body)
    except ValueError:
        return "not json"
    if not isinstance(data, dict) or set(data) - ALLOW[path]:
        return "fields"
    if path == "/v2/refunds":
        return refund_problem(data)
    limit = data.get("limit", 50)
    if type(limit) is not int or not 1 <= limit <= 50:
        return "limit"
    if not re.fullmatch(r"[A-Za-z0-9_]{0,80}", str(data.get("starting_after", ""))):
        return "starting_after"
    return None


def refund_problem(d):
    if not re.fullmatch(r"chg_[A-Za-z0-9]{1,80}", str(d.get("charge_id"))):
        return "charge_id"
    if type(d.get("amount")) not in (int, float) or not 0 < d["amount"] <= 1000 or d.get("currency") != "KWD":
        return "amount"
    if not isinstance(d.get("reason"), str) or not 0 < len(d["reason"]) <= 255:
        return "reason"
    ref, meta = d.get("reference"), d.get("metadata", {})
    if not isinstance(ref, dict) or set(ref) != {"merchant", "idempotent"} or not all(
            re.fullmatch(r"lc-refund-[0-9a-f-]{8,36}", str(v)) for v in ref.values()):
        return "reference"
    if not isinstance(meta, dict) or set(meta) - {"requested_by", "approved_by"}:
        return "metadata"
    return None


class Relay(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version, sys_version = "relay", ""
    timeout = 30

    def do_GET(self):
        if self.path == "/health":
            return self.reply(200, b'{"ok":true}')
        if not self.known():
            return self.refuse(401, "token")
        if not READ.fullmatch(self.path):
            return self.refuse(404, "path")
        self.forward("GET", None)

    def do_POST(self):
        if not self.known():
            return self.refuse(401, "token")
        if self.path not in ALLOW:
            return self.refuse(404, "path")
        length = self.headers.get("Content-Length") or ""
        if not length.isdigit() or not 0 < int(length) <= MAX_BODY:
            return self.refuse(413, "size")
        body = self.rfile.read(int(length))
        why = problem(self.path, body)
        if why:
            return self.refuse(400, why)
        self.forward("POST", body)

    def known(self):
        given = hashlib.sha256((self.headers.get("x-relay-token") or "").encode()).hexdigest()
        return hmac.compare_digest(given, TOKEN_HASH)

    def forward(self, method, body):
        key = self.headers.get("Authorization") or ""
        if not re.fullmatch(r"Bearer [\x21-\x7e]{10,200}", key):
            return self.refuse(400, "authorization")
        if over_limit():
            return self.refuse(429, "limit")
        kind = "read" if method == "GET" else "refund" if self.path == "/v2/refunds" else "list"
        started = time.monotonic()
        with SLOTS:
            conn = IPv4Connection(HOST, TAP_PORT, timeout=TIMEOUT)
            asked = False                                # from here on Tap may have the request
            try:
                conn.connect()
                if kind == "refund":
                    blocked = refund_blocked(json.loads(body)["reference"]["idempotent"])
                    if blocked:                          # a repeat may be at Tap already, so it is never "not sent"
                        return self.refuse(409 if blocked == "repeat" else 429, blocked, sent=blocked == "repeat")
                asked = True
                headers = {"Authorization": key, "Accept": "application/json"}
                if body:
                    headers["Content-Type"] = "application/json"
                conn.request(method, self.path, body, headers)
                res = conn.getresponse()
                data = res.read(MAX_REPLY + 1)
            except Exception as e:                       # the type only: a message could repeat request details
                return self.refuse(502, "tap " + type(e).__name__, sent=asked)
            finally:
                conn.close()
        if len(data) > MAX_REPLY:
            return self.refuse(502, "reply size", sent=True)
        print("%s %s %dms" % (kind, res.status, (time.monotonic() - started) * 1000), flush=True)
        self.reply(res.status, data)

    def refuse(self, code, why, sent=False):
        """Our own refusal, marked so the function never takes it for Tap's answer. sent: Tap may have got the request."""
        print("refused %s %s" % (code, why), flush=True)
        self.close_connection = True
        self.reply(code, json.dumps({"relay_error": why, "sent": sent}).encode(), own=True)

    def reply(self, code, data, own=False):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if own:
            self.send_header("x-relay-error", "1")
            self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), Relay).serve_forever()
