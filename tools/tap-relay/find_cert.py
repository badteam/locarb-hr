"""Reads `nginx -T` on stdin and prints the certificate and key of the HTTPS server block that serves argv[1]."""
import re, sys

text = re.sub(r"(?m)#.*$", "", sys.stdin.read())
want = sys.argv[1]
for start in re.finditer(r"\bserver\s*\{", text):
    depth, i = 1, start.end()
    while depth and i < len(text):
        depth += {"{": 1, "}": -1}.get(text[i], 0)
        i += 1
    block = text[start.end():i]
    names = " ".join(re.findall(r"\bserver_name\s+([^;]+);", block)).split()
    cert = re.search(r"\bssl_certificate\s+([^;\s]+)\s*;", block)
    key = re.search(r"\bssl_certificate_key\s+([^;\s]+)\s*;", block)
    if want in names and cert and key:
        print(cert.group(1), key.group(1))
        break
