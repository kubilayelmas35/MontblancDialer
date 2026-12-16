#!/bin/sh
# Callin Uzak kapısı. Mevcut Asterisk kutusunda, Docker olmadan.
# Ses servislerine dokunmaz. Bittiğinde açık anahtarı yazdırır.
set -eu
HOST="${1:-2.31.196.149}"
VER=1.1.16
ROOT=/opt/callin-uzak
URL="https://github.com/rustdesk/rustdesk-server/releases/download/${VER}/rustdesk-server-linux-amd64.zip"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

if ! id callinuzak >/dev/null 2>&1; then
  useradd --system --home "$ROOT" --shell /usr/sbin/nologin callinuzak
fi
mkdir -p "$ROOT"
curl -fsSL "$URL" -o "$TMP/uzak.zip"
unzip -o "$TMP/uzak.zip" -d "$TMP/out"
install -m 755 "$TMP/out/amd64/hbbs" "$ROOT/hbbs"
install -m 755 "$TMP/out/amd64/hbbr" "$ROOT/hbbr"
chown -R callinuzak:callinuzak "$ROOT"

cat > /etc/systemd/system/callin-uzak-hbbr.service <<EOF
[Unit]
Description=Callin Uzak relay
After=network.target

[Service]
User=callinuzak
WorkingDirectory=$ROOT
ExecStart=$ROOT/hbbr
Restart=always
MemoryMax=256M

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/callin-uzak-hbbs.service <<EOF
[Unit]
Description=Callin Uzak id
After=network.target callin-uzak-hbbr.service

[Service]
User=callinuzak
WorkingDirectory=$ROOT
ExecStart=$ROOT/hbbs -r ${HOST}:21117
Restart=always
MemoryMax=256M

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now callin-uzak-hbbr.service callin-uzak-hbbs.service
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q 'Status: active'; then
  ufw allow 21115:21117/tcp
  ufw allow 21116/udp
fi
i=0
while [ ! -s "$ROOT/id_ed25519.pub" ] && [ "$i" -lt 20 ]; do
  i=$((i + 1))
  sleep 0.5
done
echo "CALLIN_UZAK_HOST=$HOST"
echo "CALLIN_UZAK_KEY=$(tr -d '\n' < "$ROOT/id_ed25519.pub")"
