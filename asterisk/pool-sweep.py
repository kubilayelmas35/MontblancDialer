#!/usr/bin/env python3
"""Close pool legs when every dialer tab for a firm has gone quiet."""
import json
import urllib.request

TOKEN_PATH = "/root/.mb-ext-sync"
ANON_PATH = "/root/.mb-anon"
URL = "https://gsvvhzyhdhkbozjnlyrn.supabase.co/functions/v1/sip-amd"


def main():
    token = open(TOKEN_PATH, encoding="utf-8").read().strip()
    anon = open(ANON_PATH, encoding="utf-8").read().strip()
    req = urllib.request.Request(
        URL,
        data=json.dumps({"action": "abandon"}).encode(),
        headers={
            "Content-Type": "application/json",
            "apikey": anon,
            "Authorization": "Bearer " + anon,
            "x-mb-sync": token,
        },
    )
    with urllib.request.urlopen(req, timeout=20) as res:
        payload = json.loads(res.read().decode())
    stuck = int(payload.get("stuck") or 0)
    miss = int(payload.get("miss") or 0)
    if stuck or miss:
        print(f"stuck={stuck} miss={miss}")
    seat = urllib.request.Request(
        URL,
        data=json.dumps({"action": "ai"}).encode(),
        headers={
            "Content-Type": "application/json",
            "apikey": anon,
            "Authorization": "Bearer " + anon,
            "x-mb-sync": token,
        },
    )
    with urllib.request.urlopen(seat, timeout=25) as res:
        seated = json.loads(res.read().decode())
    n = int(seated.get("seated") or 0)
    if n:
        print(f"seated={n}")


if __name__ == "__main__":
    main()
