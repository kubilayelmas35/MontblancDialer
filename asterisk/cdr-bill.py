#!/usr/bin/env python3
"""Send new answered trunk legs from Asterisk CDR to the server-side billing."""
import csv
import io
import json
import os
import re
import time
import urllib.request

CDR_PATH = "/var/log/asterisk/cdr-csv/Master.csv"
STATE_PATH = "/var/lib/mb-cdr/offset"
TOKEN_PATH = "/root/.mb-ext-sync"
ANON_PATH = "/root/.mb-anon"
URL = "https://gsvvhzyhdhkbozjnlyrn.supabase.co/functions/v1/sip-amd"
BATCH = 200

TOKEN_RE = re.compile(r"mb-amd\^([a-f0-9]{24,64})")
DEST_RE = re.compile(r"PJSIP/\+?(\d{6,20})@")
EXT_RE = re.compile(r"^PJSIP/([A-Za-z0-9_.]+)-")


def read_state():
    try:
        inode, offset = open(STATE_PATH, encoding="utf-8").read().split()
        return int(inode), int(offset)
    except (OSError, ValueError):
        return None, None


def write_state(inode, offset):
    os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(f"{inode} {offset}")
    os.replace(tmp, STATE_PATH)


def local_iso(text):
    try:
        stamp = time.mktime(time.strptime(text, "%Y-%m-%d %H:%M:%S"))
    except ValueError:
        return ""
    return time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(stamp))


def to_row(cols):
    # accountcode,src,dst,dcontext,clid,channel,dstchannel,lastapp,lastdata,start,answer,end,duration,billsec,disposition,amaflags,uniqueid,userfield
    if len(cols) < 17 or cols[7] != "Dial" or cols[14] != "ANSWERED":
        return None
    try:
        billsec = int(cols[13])
    except ValueError:
        return None
    # 0 saniye de gider: Magnus aynı aramadan birkaç saniye alabilir, düzeltme eşleşecek kayıt arar.
    if billsec < 0 or not cols[6].startswith("PJSIP/"):
        return None
    token = TOKEN_RE.search(cols[8])
    dest = DEST_RE.search(cols[8])
    ext = EXT_RE.match(cols[5])
    return {
        "uniqueid": cols[16],
        "dstchannel": cols[6],
        "dest": dest.group(1) if dest else re.sub(r"\D", "", cols[2]),
        "billsec": billsec,
        "started": local_iso(cols[10] or cols[9]),
        "token": token.group(1) if token else "",
        "ext": ext.group(1) if ext else "",
    }


def post(rows):
    token = open(TOKEN_PATH, encoding="utf-8").read().strip()
    anon = open(ANON_PATH, encoding="utf-8").read().strip()
    req = urllib.request.Request(
        URL,
        data=json.dumps({"action": "cdr", "rows": rows}).encode(),
        headers={
            "Content-Type": "application/json",
            "apikey": anon,
            "Authorization": "Bearer " + anon,
            "x-mb-sync": token,
        },
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        payload = json.loads(res.read().decode())
    if not payload.get("ok"):
        raise RuntimeError(str(payload)[:200])
    return payload


def main():
    try:
        st = os.stat(CDR_PATH)
    except OSError:
        return
    inode, offset = read_state()
    # İlk kurulumda geçmiş atlanır; o aramalar tarayıcıdan zaten ücretlendi.
    if inode is None:
        write_state(st.st_ino, st.st_size)
        return
    if inode != st.st_ino or offset > st.st_size:
        offset = 0
    if offset == st.st_size:
        write_state(st.st_ino, offset)
        return
    with open(CDR_PATH, "rb") as fh:
        fh.seek(offset)
        chunk = fh.read()
    end = chunk.rfind(b"\n")
    if end < 0:
        return
    chunk = chunk[: end + 1]
    rows = []
    for cols in csv.reader(io.StringIO(chunk.decode("utf-8", "replace"))):
        row = to_row(cols)
        if row:
            rows.append(row)
    charged = 0
    for i in range(0, len(rows), BATCH):
        charged += int(post(rows[i : i + BATCH]).get("charged") or 0)
    write_state(st.st_ino, offset + len(chunk))
    if charged:
        print(f"charged={charged}")


if __name__ == "__main__":
    main()
