// Temsilci hat / tarayıcı sorun tespiti (DetectRTC tarzı).

function mbDiagSay(key, fallback) {
  return typeof t === 'function' ? t(key) : fallback;
}

function mbDiagOk(v) {
  return v === true || v === 'yes' || v === 'ok';
}

function mbDiagTone(ok) {
  return ok ? 'diag-ok' : 'diag-bad';
}

function mbDiagDetectPrivate() {
  return new Promise((resolve) => {
    try {
      if (navigator.storage?.estimate) {
        navigator.storage.estimate().then((est) => {
          const q = Number(est?.quota || 0);
          // Incognito / private çoğu tarayıcıda çok düşük kota verir.
          resolve(q > 0 && q < 120 * 1024 * 1024);
        }).catch(() => resolve(null));
        return;
      }
    } catch (e) {}
    resolve(null);
  });
}

async function mbDiagDevices() {
  const empty = { mics: 0, speakers: 0, cams: 0, labels: false };
  if (!navigator.mediaDevices?.enumerateDevices) return empty;
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    const mics = list.filter((d) => d.kind === 'audioinput').length;
    const speakers = list.filter((d) => d.kind === 'audiooutput').length;
    const cams = list.filter((d) => d.kind === 'videoinput').length;
    const labels = list.some((d) => !!d.label);
    return { mics, speakers, cams, labels };
  } catch (e) {
    return empty;
  }
}

async function mbDiagMicPermission() {
  try {
    if (navigator.permissions?.query) {
      const st = await navigator.permissions.query({ name: 'microphone' });
      if (st?.state === 'granted') return 'granted';
      if (st?.state === 'denied') return 'denied';
      if (st?.state === 'prompt') return 'prompt';
    }
  } catch (e) {}
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    stream.getTracks().forEach((t) => t.stop());
    return 'granted';
  } catch (e) {
    return 'denied';
  }
}

function mbDiagWebFlags() {
  const hasRTC = !!(window.RTCPeerConnection || window.webkitRTCPeerConnection);
  const hasWS = typeof WebSocket !== 'undefined';
  const hasAudio = !!(window.AudioContext || window.webkitAudioContext);
  const hasMedia = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  return { hasRTC, hasWS, hasAudio, hasMedia };
}

function mbDiagUa() {
  const ua = navigator.userAgent || '';
  let browser = '—';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = 'Safari';
  let os = '—';
  if (/Windows/.test(ua)) os = 'Windows';
  else if (/Mac OS X/.test(ua)) os = 'macOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  return { browser, os, ua };
}

async function mbDiagPoolWait() {
  try {
    if (typeof mbAmdEdge !== 'function') return null;
    // offline: yeni arama açmaz, yalnızca bekleyen/çan sayısını getirir
    const body = await mbAmdEdge('pool', { status: 'offline', campaigns: [] }, 12000);
    if (!body || body.ok === false) return null;
    return {
      waiting: Number(body.waiting || 0),
      ringing: Number(body.ringing || 0),
    };
  } catch (e) {
    return null;
  }
}

function mbDiagRow(label, value, ok) {
  const tone = ok == null ? '' : mbDiagTone(!!ok);
  return `<div class="diag-row"><span>${label}</span><b class="${tone}">${value}</b></div>`;
}

async function loadDiagnosePage() {
  const box = document.getElementById('diag-body');
  if (!box) return;
  box.innerHTML = `<div class="diag-loading">${mbDiagSay('diag.loading', 'Ölçülüyor…')}</div>`;

  const flags = mbDiagWebFlags();
  const ua = mbDiagUa();
  const [devices, mic, priv, pingMs, pool] = await Promise.all([
    mbDiagDevices(),
    mbDiagMicPermission(),
    mbDiagDetectPrivate(),
    (typeof mbPingSample === 'function'
      ? mbPingSample().then((ms) => {
        if (typeof mbPaintPing === 'function') mbPaintPing(ms);
        return ms;
      }).catch(() => null)
      : Promise.resolve(null)),
    mbDiagPoolWait(),
  ]);

  const micOk = mic === 'granted';
  const micLabel = mic === 'granted'
    ? mbDiagSay('diag.mic_ok', 'Açık')
    : mic === 'prompt'
      ? mbDiagSay('diag.mic_prompt', 'İzin bekliyor')
      : mbDiagSay('diag.mic_denied', 'Kapalı');

  const pingTxt = pingMs == null ? '—' : `${pingMs} ms`;
  const pingOk = pingMs != null && pingMs < 300;
  const privTxt = priv == null
    ? '—'
    : (priv ? mbDiagSay('diag.private_yes', 'Evet') : mbDiagSay('diag.private_no', 'Hayır'));
  const waitTxt = pool
    ? `${pool.waiting} ${mbDiagSay('diag.wait_unit', 'bekleyen')} · ${pool.ringing} ${mbDiagSay('diag.ring_unit', 'çan')}`
    : '—';

  box.innerHTML = `
<div class="diag-grid">
  <div class="card diag-card">
    <div class="card-title">${mbDiagSay('diag.media', 'Ses ve cihaz')}</div>
    ${mbDiagRow(mbDiagSay('diag.mic', 'Mikrofon izni'), micLabel, micOk)}
    ${mbDiagRow(mbDiagSay('diag.mics', 'Mikrofon sayısı'), String(devices.mics), devices.mics > 0)}
    ${mbDiagRow(mbDiagSay('diag.speakers', 'Hoparlör sayısı'), String(devices.speakers), devices.speakers > 0)}
    ${mbDiagRow(mbDiagSay('diag.cams', 'Kamera sayısı'), String(devices.cams), null)}
  </div>
  <div class="card diag-card">
    <div class="card-title">${mbDiagSay('diag.net', 'Bağlantı')}</div>
    ${mbDiagRow(mbDiagSay('diag.ping', 'Sunucu gecikmesi'), pingTxt, pingOk)}
    ${mbDiagRow(mbDiagSay('diag.pool', 'Havuz bekleyen'), waitTxt, pool ? pool.waiting === 0 : null)}
    ${mbDiagRow('WebRTC', flags.hasRTC ? 'OK' : mbDiagSay('aix.diag.none', 'YOK'), flags.hasRTC)}
    ${mbDiagRow('WebSocket', flags.hasWS ? 'OK' : mbDiagSay('aix.diag.none', 'YOK'), flags.hasWS)}
    ${mbDiagRow('WebAudio', flags.hasAudio ? 'OK' : mbDiagSay('aix.diag.none', 'YOK'), flags.hasAudio)}
    ${mbDiagRow('getUserMedia', flags.hasMedia ? 'OK' : mbDiagSay('aix.diag.none', 'YOK'), flags.hasMedia)}
  </div>
  <div class="card diag-card">
    <div class="card-title">${mbDiagSay('diag.tools', 'Hızlı test')}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
      ${micOk ? '' : `<button type="button" class="btn btn-primary btn-sm" onclick="mbDiagGrantMic()">${mbDiagSay('diag.mic_grant', 'Mikrofon izni ver')}</button>`}
      <button type="button" class="btn btn-ghost btn-sm" id="diag-mic-btn" onclick="mbDiagMicMeter()">${mbDiagSay('diag.mic_test', 'Mikrofonu dene')}</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick="mbDiagSpeakerTone()">${mbDiagSay('diag.spk_test', 'Hoparlör sesi çal')}</button>
    </div>
    <div style="height:10px;border-radius:999px;background:var(--bg-3);overflow:hidden;"><div id="diag-meter" style="height:100%;width:0%;background:var(--green);border-radius:999px;transition:width .08s linear;"></div></div>
    <div id="diag-tool-note" style="font-size:11px;color:var(--text-3);margin-top:6px;">${mbDiagSay('diag.mic_hint', 'Mikrofonu dene deyip konuşun; çubuk hareket etmeli.')}</div>
  </div>  <div class="card diag-card">
    <div class="card-title">${mbDiagSay('diag.browser', 'Tarayıcı')}</div>
    ${mbDiagRow(mbDiagSay('diag.browser_name', 'Tarayıcı'), ua.browser, null)}
    ${mbDiagRow(mbDiagSay('diag.os', 'İşletim sistemi'), ua.os, null)}
    ${mbDiagRow(mbDiagSay('diag.private', 'Gizli pencere'), privTxt, priv === false)}
    ${mbDiagRow(mbDiagSay('diag.version', 'Uygulama'), typeof MB_APP_VERSION !== 'undefined' ? `v${MB_APP_VERSION}` : '—', null)}
  </div>
</div>
<p class="diag-hint">${mbDiagSay('diag.hint', 'Mikrofon kapalıysa tarayıcı adres çubuğundan izin verin. Gecikme sürekli 300 ms üstündeyse ağınızı kontrol edin.')}</p>`;
}

async function mbDiagGrantMic() {
  const note = document.getElementById('diag-tool-note');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    stream.getTracks().forEach((track) => track.stop());
    if (note) note.textContent = mbDiagSay('diag.mic_granted', 'İzin verildi.');
    loadDiagnosePage();
  } catch (e) {
    if (note) note.textContent = mbDiagSay('diag.mic_blocked', 'İzin verilmedi. Adres çubuğundaki kilit simgesinden mikrofona izin verin.');
  }
}

let _diagMeterStop = null;
async function mbDiagMicMeter() {
  const bar = document.getElementById('diag-meter');
  const note = document.getElementById('diag-tool-note');
  const btn = document.getElementById('diag-mic-btn');
  if (_diagMeterStop) { _diagMeterStop(); return; }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  } catch (e) {
    if (note) note.textContent = mbDiagSay('diag.mic_blocked', 'İzin verilmedi. Adres çubuğundaki kilit simgesinden mikrofona izin verin.');
    return;
  }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  let peak = 0;
  let raf = 0;
  const label = btn ? btn.textContent : '';
  if (btn) btn.textContent = mbDiagSay('diag.mic_stop', 'Durdur');
  const stop = () => {
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((track) => track.stop());
    try { ctx.close(); } catch (e) {}
    _diagMeterStop = null;
    if (bar) bar.style.width = '0%';
    if (btn) btn.textContent = label;
    if (note) note.textContent = peak > 0.04
      ? mbDiagSay('diag.mic_heard', 'Ses algılandı, mikrofon çalışıyor.')
      : mbDiagSay('diag.mic_silent', 'Ses algılanmadı. Doğru mikrofon seçili mi, sessize alınmış mı kontrol edin.');
  };
  _diagMeterStop = stop;
  const tick = () => {
    an.getByteTimeDomainData(buf);
    let max = 0;
    for (let i = 0; i < buf.length; i += 1) max = Math.max(max, Math.abs(buf[i] - 128) / 128);
    peak = Math.max(peak, max);
    if (bar) bar.style.width = `${Math.min(100, Math.round(max * 220))}%`;
    raf = requestAnimationFrame(tick);
  };
  tick();
  setTimeout(() => { if (_diagMeterStop === stop) stop(); }, 8000);
}

function mbDiagSpeakerTone() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = 523;
  gain.gain.value = 0.08;
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  setTimeout(() => { try { osc.stop(); ctx.close(); } catch (e) {} }, 700);
}