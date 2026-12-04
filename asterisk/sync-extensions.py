#!/usr/bin/env python3
"""Pull agent extensions from sip-amd and write pjsip_agents.conf."""
import json
import os
import subprocess
import tempfile
import urllib.request

TOKEN_PATH = "/root/.mb-ext-sync"
ANON_PATH = "/root/.mb-anon"
URL = "https://gsvvhzyhdhkbozjnlyrn.supabase.co/functions/v1/sip-amd"
OUT = "/etc/asterisk/pjsip_agents.conf"


def block(ext, secret):
    return (
        f"[{ext}-auth]\n"
        "type=auth\n"
        "auth_type=userpass\n"
        f"username={ext}\n"
        f"password={secret}\n"
        "\n"
        f"[{ext}]\n"
        "type=aor\n"
        "max_contacts=1\n"
        "remove_existing=yes\n"
        "\n"
        f"[{ext}]\n"
        "type=endpoint\n"
        "transport=transport-wss\n"
        "context=from-webrtc\n"
        "disallow=all\n"
        "allow=ulaw,alaw,opus\n"
        f"auth={ext}-auth\n"
        f"aors={ext}\n"
        "webrtc=yes\n"
        "identify_by=username\n"
        "dtls_auto_generate_cert=yes\n"
        "direct_media=no\n"
        "rtp_symmetric=yes\n"
        "force_rport=yes\n"
        "rewrite_contact=yes\n"
    )


def main():
    token = open(TOKEN_PATH, encoding="utf-8").read().strip()
    anon = open(ANON_PATH, encoding="utf-8").read().strip()
    req = urllib.request.Request(
        URL,
        data=json.dumps({"action": "extensions"}).encode(),
        headers={
            "Content-Type": "application/json",
            "apikey": anon,
            "Authorization": "Bearer " + anon,
            "x-mb-sync": token,
        },
    )
    with urllib.request.urlopen(req, timeout=25) as res:
        payload = json.loads(res.read().decode())
    parts = ["; Managed by sync-extensions.py\n"]
    items = list(payload.get("items") or [])
    items.sort(key=lambda item: int("".join(ch for ch in str(item.get("extension") or "") if ch.isdigit()) or "0"))
    for item in items:
        ext = "".join(ch for ch in str(item.get("extension") or "") if ch.isdigit())
        secret = str(item.get("secret") or "").replace("\r", "").replace("\n", "")
        if len(ext) < 3 or not secret:
            continue
        parts.append(block(ext, secret))
    text = "\n".join(parts) + "\n"
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else ""
    if old == text:
        return
    fd, tmp = tempfile.mkstemp(dir="/etc/asterisk", prefix=".pjsip_agents.")
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(text)
    os.chmod(tmp, 0o640)
    os.replace(tmp, OUT)
    try:
        os.chown(OUT, 0, 0)
    except OSError:
        pass
    subprocess.run(["chown", "asterisk:asterisk", OUT], check=False)
    subprocess.run(["asterisk", "-rx", "pjsip reload"], check=False)


if __name__ == "__main__":
    main()
