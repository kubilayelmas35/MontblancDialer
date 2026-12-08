#!/usr/bin/env python3
"""Read new calls from the Magnus customer panel and send them to server-side reconciliation."""
import http.cookiejar
import json
import os
import urllib.parse
import urllib.request

CRED_PATH = "/root/.mb-magnus"
TOKEN_PATH = "/root/.mb-ext-sync"
ANON_PATH = "/root/.mb-anon"
ERR_PATH = "/var/lib/mb-cdr/magnus-error"
URL = "https://gsvvhzyhdhkbozjnlyrn.supabase.co/functions/v1/sip-amd"
PAGE = 100
MAX_PAGES = 20


def edge(payload):
    token = open(TOKEN_PATH, encoding="utf-8").read().strip()
    anon = open(ANON_PATH, encoding="utf-8").read().strip()
    req = urllib.request.Request(
        URL,
        data=json.dumps({"action": "magnus", **payload}).encode(),
        headers={
            "Content-Type": "application/json",
            "apikey": anon,
            "Authorization": "Bearer " + anon,
            "x-mb-sync": token,
        },
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        out = json.loads(res.read().decode())
    if not out.get("ok"):
        raise RuntimeError(str(out)[:200])
    return out


def magnus_login():
    # Dosya: 1. satır panel adresi (…/mbilling), 2. kullanıcı, 3. şifre
    base, user, password = [line.strip() for line in open(CRED_PATH, encoding="utf-8").read().splitlines()[:3]]
    base = base.rstrip("/") + "/index.php"
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    form = urllib.parse.urlencode({"user": user, "password": password}).encode()
    with opener.open(base + "/authentication/login", data=form, timeout=20) as res:
        if not json.loads(res.read().decode() or "{}").get("success"):
            raise RuntimeError("login")
    # Yetkiler bu istekle oturuma yüklenir; atlanırsa call/read "Access denied" döner.
    with opener.open(base + "/authentication/check", timeout=20) as res:
        info = json.loads(res.read().decode() or "{}")
    try:
        credit = round(float(info.get("credit")), 4)
    except (TypeError, ValueError):
        credit = None
    return base, opener, credit


def magnus_payload(rows, credit):
    payload = {"rows": rows}
    if credit is not None:
        payload["credit"] = credit
    return payload


def magnus_rows(base, opener, mark):
    rows = []
    for page in range(MAX_PAGES):
        query = urllib.parse.urlencode({"page": page + 1, "start": page * PAGE, "limit": PAGE, "sort": "id", "dir": "DESC"})
        with opener.open(base + "/call/read?" + query, timeout=30) as res:
            body = json.loads(res.read().decode())
        batch = body.get("rows")
        if not isinstance(batch, list):
            raise RuntimeError("read")
        for row in batch:
            if int(row.get("id") or 0) > mark:
                rows.append({k: row.get(k) for k in ("id", "starttime", "sessiontime", "calledstation", "sessionbill", "uniqueid")})
        if len(batch) < PAGE or any(int(row.get("id") or 0) <= mark for row in batch):
            break
    return rows


def note_error(text):
    try:
        last = open(ERR_PATH, encoding="utf-8").read()
    except OSError:
        last = None
    if text == last:
        return
    if text:
        edge({"error": "magnus: " + text})
        print("magnus error:", text)
    os.makedirs(os.path.dirname(ERR_PATH), exist_ok=True)
    with open(ERR_PATH, "w", encoding="utf-8") as fh:
        fh.write(text)


def main():
    # Panel kapalıysa ya da şifre değiştiyse anlık ücret sürer, düzeltme panel açılınca kaldığı yerden devam eder.
    try:
        base, opener, credit = magnus_login()
    except Exception as exc:
        note_error(str(exc)[:150])
        return
    mark = int(edge(magnus_payload([], credit)).get("mark") or 0)
    try:
        rows = magnus_rows(base, opener, mark)
    except Exception as exc:
        note_error(str(exc)[:150])
        return
    note_error("")
    if rows:
        out = edge(magnus_payload(rows, credit))
        print("magnus", json.dumps({k: v for k, v in out.items() if k != "ok"}))


if __name__ == "__main__":
    main()
