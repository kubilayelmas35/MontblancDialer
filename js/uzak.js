// Callink. Açık kişiye istek gider, onaylarsa ekran açılır.

function uzakLit(value) {
  return String(value || '').replace(/[^A-Za-z0-9+/=.:_-]/g, '');
}

// Callink kurulumu bu tarayıcının bulunduğu bilgisayara bağlanır.
function uzakDevice() {
  const key = 'mb_device_id';
  let id = '';
  try { id = localStorage.getItem(key) || ''; } catch (e) {}
  if (!/^[0-9A-Za-z_-]{8,64}$/.test(id)) {
    id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`).replace(/[^0-9A-Za-z_-]/g, '');
    try { localStorage.setItem(key, id); } catch (e) {}
  }
  return id;
}

function uzakDeviceBody() {
  return JSON.stringify({ p_device: uzakDevice() });
}

function uzakB64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function uzakInstaller(pack) {
  const b64 = uzakB64(uzakScript(pack).replace(/^\uFEFF/, ''));
  const chunks = b64.match(/.{1,1500}/g) || [];
  // cmd tek satırda 8191 karakter taşır. Tüm betiği bir değişkende birleştirmek son parçayı keser.
  const parts = chunks.map((chunk, index) => (
    `${index === 0 ? '>' : '>>'} "%TEMP%\\callink.b64" echo(${chunk}`
  ));
  return [
    '@echo off',
    'title Callink',
    'setlocal EnableExtensions',
    'for %%I in ("%~f0") do set "SELF=%%~fI"',
    'for %%I in ("%TEMP%\\Callink-run.cmd") do set "RUN=%%~fI"',
    'if /I not "%SELF%"=="%RUN%" (',
    '  echo Callink yonetici izni isteyecek. Evet de.',
    '  copy /Y "%SELF%" "%RUN%" >nul',
    '  powershell -NoProfile -ExecutionPolicy Bypass -Command "$r=Join-Path $env:TEMP \'Callink-run.cmd\'; Unblock-File -LiteralPath $r; Start-Process -FilePath $r -Verb RunAs"',
    '  echo Asil pencere ayrica acilir. Bu pencere kapanabilir.',
    '  timeout /t 4 /nobreak >nul',
    '  exit /b',
    ')',
    'echo Callink kuruluyor. Bu pencereyi kapatma.',
    ...parts,
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $f=Join-Path $env:TEMP \'callink.b64\'; $b=((Get-Content -LiteralPath $f -Raw) -replace \'\\s\',\'\'); $p=Join-Path $env:TEMP \'callink-setup.ps1\'; [IO.File]::WriteAllText($p, [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b))); Remove-Item -LiteralPath $f -ErrorAction SilentlyContinue; & $p; if ($LASTEXITCODE) { exit $LASTEXITCODE } } catch { Write-Host $_.Exception.Message; exit 1 }"',
    'echo.',
    'if errorlevel 1 (echo Kurulum olmadi. Bu pencerenin fotografini gonderin.) else (echo Kurulum bitti.)',
    'pause',
    '',
  ].join('\r\n');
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
  return `\uFEFF# Callink
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Write-Host 'Callink kuruluyor...'
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($me)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Yonetici izni gerekli.'
  exit 1
}
$deskHost = '${host}'
$deskKey = '${key}'
$deskToken = '${token}'
$deskSecret = '${secret}'
$api = '${api}'
$anon = '${anon}'
function Find-CallinkRd {
  foreach ($p in @(
    (Join-Path $env:ProgramFiles 'RustDesk\\rustdesk.exe'),
    (Join-Path \${env:ProgramFiles(x86)} 'RustDesk\\rustdesk.exe')
  )) {
    if ((Test-Path $p) -and ((Get-Item $p).Length -gt 1024)) { return $p }
  }
  return $null
}
$rd = Find-CallinkRd
if ($rd) {
  Write-Host 'Program zaten var. Ayarlaniyor...'
} else {
  Get-Process -Name 'callink-setup','rustdesk' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $setup = Join-Path $env:TEMP 'callink-setup.msi'
  $log = Join-Path $env:TEMP 'callink-msi.log'
  Write-Host 'Program indiriliyor. Bir dakika surebilir...'
  Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/rustdesk/rustdesk/releases/download/1.4.4/rustdesk-1.4.4-x86_64.msi' -OutFile $setup
  Unblock-File -LiteralPath $setup
  $size = (Get-Item $setup).Length
  if ($size -lt 20000000) { Write-Host "Indirme bozuk: $size bayt"; exit 1 }
  Write-Host 'Kuruluyor...'
  $proc = Start-Process -FilePath "$env:SystemRoot\\System32\\msiexec.exe" -ArgumentList @('/i', $setup, '/qn', '/norestart', 'CREATEDESKTOPSHORTCUTS=N', 'INSTALLPRINTER=N', '/l*v', $log) -PassThru
  $n = 0
  while (-not $proc.HasExited -and $n -lt 180) {
    Start-Sleep -Seconds 5
    $n += 5
    Write-Host "Kurulum suruyor... $n sn"
  }
  if (-not $proc.HasExited) { Write-Host 'Kurulum cok uzun surdu'; exit 1 }
  Write-Host "Kurulum kodu: $($proc.ExitCode)"
  if ($proc.ExitCode -ne 0 -and $proc.ExitCode -ne 3010) {
    if (Test-Path $log) { Get-Content $log -Tail 12 | ForEach-Object { Write-Host $_ } }
    exit 1
  }
  $rd = Find-CallinkRd
}
if (-not $rd) {
  Write-Host 'RustDesk kurulamadi'
  foreach ($dir in @(
    (Join-Path $env:ProgramFiles 'RustDesk'),
    (Join-Path \${env:ProgramFiles(x86)} 'RustDesk')
  )) {
    if (Test-Path $dir) { Get-ChildItem $dir | ForEach-Object { Write-Host $_.Name } }
    else { Write-Host "Klasor yok: $dir" }
  }
  exit 1
}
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
$svc = Get-Service -Name RustDesk -ErrorAction SilentlyContinue
if (-not $svc) {
  Write-Host 'Servis kuruluyor...'
  Start-Process -FilePath $rd -ArgumentList '--install-service' | Out-Null
  $n = 0
  while (-not (Get-Service -Name RustDesk -ErrorAction SilentlyContinue) -and $n -lt 40) {
    Start-Sleep -Seconds 2
    $n += 2
    Write-Host "Servis bekleniyor... $n sn"
  }
}
Restart-Service -Name RustDesk -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
try {
  $pw = Start-Process -FilePath $rd -ArgumentList @('--password', $deskSecret) -PassThru -WindowStyle Hidden
  if (-not $pw.WaitForExit(20000)) { Stop-Process -Id $pw.Id -Force -ErrorAction SilentlyContinue }
} catch {
  Write-Host $_.Exception.Message
}
foreach ($dir in $dirs) {
  Set-Content -Path (Join-Path $dir 'RustDesk2.toml') -Value $toml -Encoding UTF8
}
Restart-Service -Name RustDesk -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
$id = ''
$raw = ''
$try = 0
while (-not $id -and $try -lt 5) {
  try {
    $out = Join-Path $env:TEMP 'callink-id.txt'
    Remove-Item $out -ErrorAction SilentlyContinue
    $p = Start-Process -FilePath $rd -ArgumentList '--get-id' -PassThru -WindowStyle Hidden -RedirectStandardOutput $out
    if (-not $p.WaitForExit(15000)) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
    $raw = Get-Content $out -Raw -ErrorAction SilentlyContinue
    if ($raw -match '\\d{6,32}') { $id = $Matches[0] }
  } catch {
    Write-Host $_.Exception.Message
  }
  if (-not $id) { Start-Sleep -Seconds 2 }
  $try++
}
if (-not $id) { Write-Host 'Masa numarasi okunamadi'; Write-Host $raw; exit 1 }
Write-Host "Masa no: $id"
$body = @{ p_token = $deskToken; p_desk_id = $id; p_hostname = $env:COMPUTERNAME } | ConvertTo-Json -Compress
$pair = Invoke-RestMethod -Method Post -Uri ($api + '/rest/v1/rpc/mb_uzak_pair') -Headers @{ apikey = $anon; Authorization = "Bearer $anon" } -ContentType 'application/json' -Body $body
if ($pair.error) { Write-Host "Kayit olmadi: $($pair.error)"; exit 1 }
$desk = Join-Path $env:Public 'Desktop'
if (-not (Test-Path $desk)) { $desk = [Environment]::GetFolderPath('Desktop') }
$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut((Join-Path $desk 'Callink.lnk'))
$sc.TargetPath = $rd
$sc.WorkingDirectory = Split-Path $rd
$sc.Description = 'Callink'
$icoDir = Join-Path $env:ProgramData 'Callink'
New-Item -ItemType Directory -Force -Path $icoDir | Out-Null
$icoPath = Join-Path $icoDir 'callink.ico'
try {
  Invoke-WebRequest -UseBasicParsing -Uri 'https://callin.one/brand/callink.ico' -OutFile $icoPath
  $sc.IconLocation = "$icoPath,0"
} catch {}
$sc.Save()
if (Test-Path $icoPath) {
  Write-Host 'Simge degistiriliyor. Acik baglanti kapanir...'
  Stop-Service -Name RustDesk -Force -ErrorAction SilentlyContinue
  Get-Process -Name rustdesk -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
  $rc = Join-Path $env:TEMP 'callink-rcedit.exe'
  try {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe' -OutFile $rc
    Unblock-File -LiteralPath $rc
    & $rc $rd --set-icon $icoPath --set-version-string ProductName Callink --set-version-string FileDescription Callink
    if ($LASTEXITCODE -eq 0) { Write-Host 'Simge degisti.' } else { Write-Host "Simge degismedi: $LASTEXITCODE" }
  } catch {
    Write-Host $_.Exception.Message
  }
  $trayDir = Join-Path (Split-Path $rd) 'data\\flutter_assets\\assets'
  New-Item -ItemType Directory -Force -Path $trayDir | Out-Null
  try {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://callin.one/brand/callink-tray.png' -OutFile (Join-Path $trayDir 'icon.png')
  } catch {}
  Start-Service -Name RustDesk -ErrorAction SilentlyContinue
}
Write-Host "Callink kuruldu. Masa no: $id"
`;
}

function uzakLaunch(row) {
  const desk = String(row.desk_id || '').replace(/[^0-9A-Za-z_]/g, '');
  const secret = String(row.secret || '').replace(/[^0-9A-Fa-f]/g, '');
  const host = String(row.host || '').replace(/[^A-Za-z0-9.-]/g, '');
  const key = String(row.key || '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (!desk || !secret) return;
  // Dogrudan delik acilamazsa sure dolar. Ilk deneme role ve kayitli sunucu uzerinden gider.
  let href = `rustdesk://${desk}/r`;
  const params = [`password=${encodeURIComponent(secret)}`];
  if (host && key) {
    href += `@${host}`;
    params.unshift(`key=${encodeURIComponent(key)}`);
  }
  href += `?${params.join('&')}`;
  window.location.href = href;
}

function uzakWhen(iso) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const loc = typeof mbLocale === 'function' ? mbLocale() : 'tr-TR';
  return date.toLocaleString(loc, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function uzakStatusLabel(status) {
  if (status === 'online') return t('uzak.open');
  const key = `agent.status.${status === 'calling' ? 'on_call' : status}`;
  const label = t(key);
  return label === key ? status : label;
}

function uzakAction(row, isSuper) {
  const id = escapeHtml(row.user_id || '');
  const request = escapeHtml(row.request_id || '');
  if (!row.has_desk) return `<span class="link-meta">${escapeHtml(t('uzak.no_desk'))}</span>`;
  if (row.live === false) return `<span class="link-meta">${escapeHtml(t('uzak.offline_row'))}</span>`;
  if (isSuper) {
    const ask = row.ask === 'pending'
      ? `<span class="link-meta">${escapeHtml(t('uzak.waiting'))}</span>`
      : row.ask === 'approved'
        ? ''
        : `<button type="button" class="btn btn-ghost btn-sm" onclick="uzakAsk('${id}')">${escapeHtml(t('uzak.ask_connect'))}</button>`;
    return `<span class="uzak-actions"><button type="button" class="btn btn-primary btn-sm" onclick="uzakOpenUser('${id}')">${escapeHtml(t('uzak.connect'))}</button>${ask}</span>`;
  }
  if (row.ask === 'pending') return `<span class="link-meta">${escapeHtml(t('uzak.waiting'))}</span>`;
  if (row.ask === 'approved' && row.request_id) {
    return `<button type="button" class="btn btn-primary btn-sm" onclick="uzakOpen('${request}')">${escapeHtml(t('uzak.connect'))}</button>`;
  }
  return `<button type="button" class="btn btn-primary btn-sm" onclick="uzakAsk('${id}')">${escapeHtml(t('uzak.ask'))}</button>`;
}

function uzakPaint(data) {
  const host = document.getElementById('uzak-body');
  if (!host) return;
  const ready = !!data.ready;
  const rows = Array.isArray(data.rows) ? data.rows : [];
  uzakPaintInstall(data);
  const parts = [];
  if (data.super && !ready) {
    const hint = t('uzak.key_hint');
    parts.push(`<div class="card" style="padding:14px 16px;margin-bottom:12px">
      <div class="card-title">${escapeHtml(t('uzak.key_title'))}</div>
      <div class="card-sub" style="margin:6px 0 10px">${escapeHtml(hint)}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
        <input id="uzak-host" class="form-input" style="width:220px" value="${escapeHtml(data.host || '2.31.196.149')}" spellcheck="false">
        <input id="uzak-key" class="form-input" style="flex:1;min-width:220px" placeholder="CALLINK_KEY" spellcheck="false">
        <button type="button" class="btn btn-primary btn-sm" onclick="uzakSaveKey()">${escapeHtml(t('uzak.key_save'))}</button>
      </div>
    </div>`);
  }
  const sub = document.querySelector('#page-uzak .page-sub');
  if (sub) {
    const subKey = !data.can_ask ? 'uzak.sub_agent' : (data.super ? 'uzak.sub_super' : 'uzak.sub');
    sub.textContent = t(subKey);
  }
  if (!data.can_ask) {
    parts.push(`<div class="card" style="padding:16px">${escapeHtml(t('uzak.about_agent'))}</div>`);
  } else {
    parts.push(`<div class="card" style="padding:14px 16px;margin-bottom:12px">${escapeHtml(t(data.super ? 'uzak.about_super' : 'uzak.about_admin'))}</div>`);
  }
  if (data.can_ask && !rows.length) {
    parts.push(`<div class="card" style="padding:16px">${escapeHtml(t('uzak.empty'))}</div>`);
  } else if (data.can_ask) {
    const showFirm = !!data.super;
    const body = rows.slice().sort((x, y) => (y.live !== false) - (x.live !== false)).map((row) => `<div class="link-row">
      <div class="link-name">${escapeHtml(row.name || '')}</div>
      <div class="link-meta">${escapeHtml(showFirm && row.firm ? `${row.firm} · ` : '')}${escapeHtml(uzakStatusLabel(row.status))}${row.live === false && row.last_seen ? escapeHtml(` · ${t('uzak.last_seen')} ${uzakWhen(row.last_seen)}`) : ''}</div>
      <div style="margin-left:auto">${uzakAction(row, showFirm)}</div>
    </div>`).join('');
    parts.push(`<div class="card">${body}</div>`);
  }
  host.innerHTML = parts.join('');
}

async function uzakLoad() {
  const host = document.getElementById('uzak-body');
  if (!host) return;
  try {
    const data = await sb('rpc/mb_uzak_list', { method: 'POST', body: uzakDeviceBody() });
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
    const pack = await sb('rpc/mb_uzak_begin', { method: 'POST', body: uzakDeviceBody() });
    if (!pack || pack.error || !pack.token) {
      toast(pack?.error === 'key' ? t('uzak.need_key') : t('uzak.fail'), 'err');
      return;
    }
    uzakSaveFile('Callink.cmd', uzakInstaller(pack));
    window._uzakInstallWait = Date.now();
    toast(t('uzak.down_hint'), 'ok', 6000);
  } catch (_) {
    toast(t('uzak.fail'), 'err');
  } finally {
    uzakPaintInstall(window._uzakView || {});
  }
}

function uzakPaintInstall(data) {
  if (data.installed) window._uzakInstallWait = 0;
  const btn = document.getElementById('uzak-install-btn');
  if (!btn) return;
  if (data.installed) {
    btn.disabled = true;
    btn.onclick = null;
    btn.setAttribute('data-tr', 'Bu bilgisayarda kurulu');
    btn.setAttribute('data-de', 'Auf diesem Rechner installiert');
    btn.textContent = t('uzak.installed');
    return;
  }
  btn.disabled = !data.ready;
  btn.onclick = uzakDownload;
  btn.setAttribute('data-tr', 'Callink kur');
  btn.setAttribute('data-de', 'Callink installieren');
  btn.textContent = t('uzak.install');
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

async function uzakAsk(userId) {
  try {
    const out = await sb('rpc/mb_uzak_ask', { method: 'POST', body: JSON.stringify({ p_user: userId }) });
    if (out?.error === 'desk') { toast(t('uzak.need_desk'), 'warn'); return; }
    if (out?.error === 'offline') { toast(t('uzak.offline'), 'warn'); return; }
    if (!out || out.error) { toast(t('uzak.fail'), 'err'); return; }
    toast(t('uzak.sent'));
    uzakLoad();
  } catch (_) {
    toast(t('uzak.fail'), 'err');
  }
}

async function uzakOpenUser(userId) {
  try {
    const out = await sb('rpc/mb_uzak_direct', { method: 'POST', body: JSON.stringify({ p_user: userId }) });
    if (out?.error === 'desk') { toast(t('uzak.need_desk'), 'warn'); return; }
    if (out?.error === 'offline') { toast(t('uzak.offline'), 'warn'); return; }
    if (!out?.desk_id || !out?.secret) { toast(t('uzak.fail'), 'err'); return; }
    uzakLaunch(out);
    toast(t('uzak.opening'), 'ok', 5000);
  } catch (_) {
    toast(t('uzak.fail'), 'err');
  }
}

async function uzakOpen(requestId) {
  try {
    const out = await sb('rpc/mb_uzak_open', { method: 'POST', body: JSON.stringify({ p_id: requestId }) });
    if (!out?.desk_id || !out?.secret) {
      toast(t('uzak.expired'), 'warn');
      uzakLoad();
      return;
    }
    uzakLaunch(out);
    toast(t('uzak.opening'), 'ok', 5000);
  } catch (_) {
    toast(t('uzak.fail'), 'err');
  }
}

async function uzakAnswer(requestId, yes) {
  try {
    const out = await sb('rpc/mb_uzak_answer', {
      method: 'POST',
      body: JSON.stringify({ p_id: requestId, p_yes: !!yes }),
    });
    if (!out || out.error) toast(t('uzak.expired'), 'warn');
    else if (!yes) toast(t('uzak.denied'));
  } catch (_) {
    toast(t('uzak.fail'), 'err');
  }
  uzakPaintAsk(null);
  uzakWatchOnce();
}

function uzakPaintAsk(box) {
  let el = document.getElementById('uzak-ask');
  const incoming = Array.isArray(box?.incoming) ? box.incoming : [];
  const first = incoming[0];
  if (!first) {
    if (el) el.classList.remove('is-on');
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'uzak-ask';
    document.body.appendChild(el);
  }
  const id = escapeHtml(first.id || '');
  el.innerHTML = `<div class="card-title">Callink</div>
    <div style="margin:8px 0 12px">${escapeHtml(tReplace('uzak.ask_body', { name: first.name || '' }))}</div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn btn-ghost btn-sm" onclick="uzakAnswer('${id}', false)">${escapeHtml(t('uzak.no'))}</button>
      <button type="button" class="btn btn-primary btn-sm" onclick="uzakAnswer('${id}', true)">${escapeHtml(t('uzak.yes'))}</button>
    </div>`;
  el.classList.add('is-on');
}

function uzakOutgoingKey(box) {
  return (box?.outgoing || []).map((row) => `${row.id}:${row.status}`).join('|');
}

async function uzakWatchOnce() {
  if (!currentUser?.id || window._uzakWatchBusy) return;
  window._uzakWatchBusy = true;
  try {
    const box = await sb('rpc/mb_uzak_inbox', { method: 'POST', body: uzakDeviceBody(), timeoutMs: 8000 });
    if (!box || box.error) return;
    uzakPaintAsk(box);
    const key = uzakOutgoingKey(box);
    const pageOn = document.getElementById('page-uzak')?.classList.contains('active');
    const waitAt = window._uzakInstallWait || 0;
    const installCheck = pageOn && waitAt && Date.now() - waitAt < 30 * 60 * 1000
      && Date.now() - (window._uzakInstallPoll || 0) > 15000;
    if (installCheck) window._uzakInstallPoll = Date.now();
    if (pageOn && (key !== window._uzakOutKey || installCheck)) {
      window._uzakOutKey = key;
      uzakLoad();
    } else {
      window._uzakOutKey = key;
    }
    (box.outgoing || []).forEach((row) => {
      if (row.status !== 'approved' || window._uzakTold?.[row.id]) return;
      window._uzakTold = window._uzakTold || {};
      window._uzakTold[row.id] = true;
      if (row.id) void uzakOpen(row.id);
    });
  } catch (_) {
  } finally {
    window._uzakWatchBusy = false;
  }
}

function uzakWatchStart() {
  if (window._uzakWatchTimer) return;
  const tick = () => {
    const wait = document.visibilityState === 'hidden' ? 20000 : 5000;
    window._uzakWatchTimer = setTimeout(async () => {
      window._uzakWatchTimer = null;
      if (typeof mbSbCongested === 'function' && mbSbCongested()) {
        uzakWatchStart();
        return;
      }
      await uzakWatchOnce();
      uzakWatchStart();
    }, wait);
  };
  tick();
  uzakWatchOnce();
}

window.uzakLoad = uzakLoad;
window.uzakDownload = uzakDownload;
window.uzakSaveKey = uzakSaveKey;
window.uzakAsk = uzakAsk;
window.uzakOpen = uzakOpen;
window.uzakOpenUser = uzakOpenUser;
window.uzakAnswer = uzakAnswer;
window.uzakWatchStart = uzakWatchStart;
if (typeof currentUser !== 'undefined' && currentUser?.id) uzakWatchStart();
