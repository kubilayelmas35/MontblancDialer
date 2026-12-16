// Callin Uzak. Kurulum betiği ve bağlan düğmesi. Kapı programı ses yolundan ayrıdır.

function uzakLit(value) {
  return String(value || '').replace(/[^A-Za-z0-9+/=.:_-]/g, '');
}

function uzakSaveFile(name, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

function uzakScript(pack) {
  const host = uzakLit(pack.host);
  const key = uzakLit(pack.key);
  const token = uzakLit(pack.token);
  const secret = uzakLit(pack.secret);
  const api = uzakLit(typeof SB_URL === 'string' ? SB_URL : '');
  const anon = uzakLit(typeof SB_KEY === 'string' ? SB_KEY : '');
  return `\uFEFF# Callin Uzak
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($me)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File \`"$PSCommandPath\`""
  exit
}
$deskHost = '${host}'
$deskKey = '${key}'
$deskToken = '${token}'
$deskSecret = '${secret}'
$api = '${api}'
$anon = '${anon}'
$setup = Join-Path $env:TEMP 'callin-uzak-setup.exe'
Invoke-WebRequest -Uri 'https://github.com/rustdesk/rustdesk/releases/download/1.4.4/rustdesk-1.4.4-x86_64.exe' -OutFile $setup
Start-Process -FilePath $setup -ArgumentList '--silent-install' -Wait
$rd = Join-Path $env:ProgramFiles 'RustDesk\\rustdesk.exe'
$n = 0
while (-not (Test-Path $rd) -and $n -lt 20) {
  Start-Sleep -Seconds 1
  $n++
}
if (-not (Test-Path $rd)) { Write-Host 'RustDesk kurulamadi'; exit 1 }
$toml = @"
rendezvous_server = '${host}:21116'
nat_type = 1
serial = 0

[options]
custom-rendezvous-server = '${host}'
relay-server = '${host}'
key = '${key}'
"@
$dirs = @(
  (Join-Path $env:APPDATA 'RustDesk\\config'),
  'C:\\Windows\\ServiceProfiles\\LocalService\\AppData\\Roaming\\RustDesk\\config'
)
foreach ($dir in $dirs) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Set-Content -Path (Join-Path $dir 'RustDesk2.toml') -Value $toml -Encoding UTF8
}
Restart-Service -Name RustDesk -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
& $rd --password $deskSecret | Out-Null
foreach ($dir in $dirs) {
  Set-Content -Path (Join-Path $dir 'RustDesk2.toml') -Value $toml -Encoding UTF8
}
Restart-Service -Name RustDesk -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
$raw = (& $rd --get-id | Out-String)
$id = ''
if ($raw -match '[0-9A-Za-z_]{6,32}') { $id = $Matches[0] }
if (-not $id) { Write-Host 'Masa numarasi okunamadi'; exit 1 }
$body = @{ p_token = $deskToken; p_desk_id = $id; p_hostname = $env:COMPUTERNAME } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri ($api + '/rest/v1/rpc/mb_uzak_pair') -Headers @{ apikey = $anon; Authorization = "Bearer $anon" } -ContentType 'application/json' -Body $body | Out-Null
Write-Host "Callin Uzak kuruldu. Masa no: $id"
Read-Host 'Kapatmak icin Enter'
`;
}

function uzakConnectFile(row) {
  const desk = String(row.desk_id || '').replace(/[^0-9A-Za-z_]/g, '');
  const secret = String(row.secret || '').replace(/[^0-9A-Fa-f]/g, '');
  return [
    '@echo off',
    'set "RD=%ProgramFiles%\\RustDesk\\rustdesk.exe"',
    'if not exist "%RD%" (',
    '  echo Callin Uzak kurulu degil.',
    '  pause',
    '  exit /b 1',
    ')',
    `start "" "%RD%" --connect ${desk} --password ${secret}`,
    '',
  ].join('\r\n');
}

function uzakWhen(iso) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const loc = typeof mbLocale === 'function' ? mbLocale() : 'tr-TR';
  return date.toLocaleString(loc, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function uzakPaint(data) {
  const host = document.getElementById('uzak-body');
  if (!host) return;
  const ready = !!data.ready;
  const rows = Array.isArray(data.rows) ? data.rows : [];
  const btn = document.getElementById('uzak-install-btn');
  if (btn) btn.disabled = !ready;
  const parts = [];
  if (!ready) {
    parts.push(`<div class="card" style="padding:14px 16px;margin-bottom:12px">${escapeHtml(t('uzak.need_key'))}</div>`);
  }
  if (data.super) {
    const hint = ready ? t('uzak.key_have') : t('uzak.key_hint');
    parts.push(`<div class="card" style="padding:14px 16px;margin-bottom:12px">
      <div class="card-title">${escapeHtml(t('uzak.key_title'))}</div>
      <div class="card-sub" style="margin:6px 0 10px">${escapeHtml(hint)}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
        <input id="uzak-host" class="form-input" style="width:220px" value="${escapeHtml(data.host || '2.31.196.149')}" spellcheck="false">
        <input id="uzak-key" class="form-input" style="flex:1;min-width:220px" placeholder="CALLIN_UZAK_KEY" spellcheck="false">
        <button type="button" class="btn btn-primary btn-sm" onclick="uzakSaveKey()">${escapeHtml(t('uzak.key_save'))}</button>
      </div>
    </div>`);
  }
  parts.push(`<div class="card-sub" style="margin:0 0 10px">${escapeHtml(t('uzak.down_hint'))}</div>`);
  if (!rows.length) {
    parts.push(`<div class="card" style="padding:16px">${escapeHtml(t('uzak.empty'))}</div>`);
  } else {
    const showFirm = !!data.super;
    const head = [
      `<th>${escapeHtml(t('uzak.who'))}</th>`,
      showFirm ? `<th>${escapeHtml(t('uzak.firm'))}</th>` : '',
      `<th>${escapeHtml(t('uzak.machine'))}</th>`,
      `<th>${escapeHtml(t('uzak.seen'))}</th>`,
      '<th></th>',
    ].join('');
    const body = rows.map((row) => {
      const id = escapeHtml(row.user_id || '');
      const connect = row.secret
        ? `<button type="button" class="btn btn-primary btn-sm" onclick="uzakConnect('${id}')">${escapeHtml(t('uzak.connect'))}</button>`
        : `<span class="card-sub">${escapeHtml(t('uzak.mine'))}</span>`;
      return `<tr>
        <td>${escapeHtml(row.name || '')}</td>
        ${showFirm ? `<td>${escapeHtml(row.firm || '')}</td>` : ''}
        <td>${escapeHtml(row.hostname || row.desk_id || '')}</td>
        <td>${escapeHtml(uzakWhen(row.updated_at))}</td>
        <td>${connect}</td>
      </tr>`;
    }).join('');
    parts.push(`<div class="card"><div class="tbl-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`);
  }
  host.innerHTML = parts.join('');
}

async function uzakLoad() {
  const host = document.getElementById('uzak-body');
  if (!host) return;
  try {
    const data = await sb('rpc/mb_uzak_list', { method: 'POST', body: '{}' });
    window._uzakView = data && !data.error ? data : { rows: [], ready: false, super: false };
    if (data?.error) {
      host.innerHTML = `<div class="card" style="padding:16px">${escapeHtml(t('uzak.fail'))}</div>`;
      return;
    }
    uzakPaint(window._uzakView);
  } catch (e) {
    host.innerHTML = `<div class="card" style="padding:16px">${escapeHtml(e?.message || t('uzak.fail'))}</div>`;
  }
}

async function uzakDownload() {
  const btn = document.getElementById('uzak-install-btn');
  if (btn) btn.disabled = true;
  try {
    const pack = await sb('rpc/mb_uzak_begin', { method: 'POST', body: '{}' });
    if (!pack || pack.error || !pack.token) {
      toast(pack?.error === 'key' ? t('uzak.need_key') : t('uzak.fail'), 'err');
      return;
    }
    uzakSaveFile('CallinUzak.ps1', uzakScript(pack));
    toast(t('uzak.down_hint'), 'ok', 6000);
  } catch (_) {
    toast(t('uzak.fail'), 'err');
  } finally {
    if (btn) btn.disabled = !window._uzakView?.ready;
  }
}

async function uzakSaveKey() {
  const host = document.getElementById('uzak-host')?.value || '';
  const key = document.getElementById('uzak-key')?.value || '';
  try {
    const out = await sb('rpc/mb_uzak_save_key', {
      method: 'POST',
      body: JSON.stringify({ p_host: host.trim(), p_key: key.trim() }),
    });
    if (!out || out.error) {
      toast(t('uzak.key_bad'), 'err');
      return;
    }
    toast(t('uzak.key_saved'));
    uzakLoad();
  } catch (_) {
    toast(t('uzak.key_bad'), 'err');
  }
}

function uzakConnect(userId) {
  const row = (window._uzakView?.rows || []).find((item) => item.user_id === userId);
  if (!row?.secret || !row.desk_id) {
    toast(t('uzak.no_secret'), 'warn');
    return;
  }
  uzakSaveFile('Baglan.cmd', uzakConnectFile(row));
}

window.uzakLoad = uzakLoad;
window.uzakDownload = uzakDownload;
window.uzakSaveKey = uzakSaveKey;
window.uzakConnect = uzakConnect;
