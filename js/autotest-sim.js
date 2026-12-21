// ─────────────────────────────────────────────
// Otomatik test — gerçekçi simülasyon
// Ekran yükü: gerçek temsilci ekranının periyodik okumaları (trafik profili) veya
// uygulamanın kendisi gizli çerçevede (gerçek ekran). Sekme davranışı: arka plan,
// yenileme, uyku, Wi-Fi kopması. Aralıklar js/ ekran döngülerinden alınmıştır.
// ─────────────────────────────────────────────
const MB_AT_TAB_LEVELS = {
  // Ortalama kaç saniyede bir olay (koltuk başına); 0 = kapalı.
  off: { hide: 0, reload: 0, wifi: 0, sleep: 0 },
  light: { hide: 600, reload: 0, wifi: 0, sleep: 0 },
  mid: { hide: 480, reload: 1800, wifi: 2400, sleep: 5400 },
  hard: { hide: 240, reload: 480, wifi: 600, sleep: 1200 },
};

function mbAtSimRand(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

function mbAtSimDay(offsetDays) {
  const d = new Date(Date.now() + (offsetDays || 0) * 86400000);
  return d.toISOString().slice(0, 10);
}

function mbAtSimLoad() {
  if (!MB_AT.sim) {
    MB_AT.sim = { n: 0, fail: 0, ms: [], max: 0, slow: 0, tab: { hide: 0, reload: 0, wifi: 0, sleep: 0 }, missed: 0, frames: 0 };
  }
  return MB_AT.sim;
}

function mbAtSimRecord(ms, ok) {
  const st = mbAtSimLoad();
  st.n += 1;
  if (!ok) st.fail += 1;
  if (st.ms.length < 20000) st.ms.push(ms);
  st.max = Math.max(st.max, ms);
  if (ms >= 3000) st.slow += 1;
}

async function mbAtSimReq(seat, path, opts) {
  if (seat.netDown || seat.state === 'stopped') return;
  const t0 = performance.now();
  let ok = true;
  try {
    await mbAtRest(seat, path, opts);
  } catch (_) {
    ok = false;
  } finally {
    mbAtSimRecord(Math.round(performance.now() - t0), ok);
  }
}

// Gerçek ekran çerçevesi (js/sim-embed.js) her sunucu isteğini buraya bildirir.
MB_AT.simCount = (ms, ok) => {
  if (!MB_AT.running) return;
  mbAtSimRecord(Math.max(0, Math.round(Number(ms) || 0)), !!ok);
};

function mbAtSimRpc(seat, fn, body) {
  return mbAtSimReq(seat, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(body || {}) });
}

function mbAtSimCamps() {
  return (MB_AT.campIds || []).join(',');
}

// Ekranın açılışta attığı toplu sorgular (bootApp + initDialer + mbFinishBoot).
function mbAtSimBoot(seat) {
  const uid = seat.id;
  const fid = seat.firmId;
  const settings = `firms?id=eq.${fid}&select=settings:settings_public`;
  const today = mbAtSimDay(0);
  const nowIso = new Date().toISOString();
  const reqs = [
    () => mbAtSimRpc(seat, 'mb_login_theme'),
    () => mbAtSimRpc(seat, 'mb_whoami'),
    () => mbAtSimRpc(seat, 'mb_uzak_inbox'),
    () => mbAtSimReq(seat, `campaigns?select=id,name,status,firm_id,settings,field_config,dial_speed,queues(id,name,status,campaign_id)&status=eq.active&firm_id=eq.${fid}&order=created_at.desc`),
    () => mbAtSimReq(seat, `campaigns?select=id,settings,firm_id&status=eq.active&firm_id=eq.${fid}`),
    () => mbAtSimReq(seat, `call_logs?select=contact_id,duration_sec,outcome,started_at,contacts!inner(id,first_name,last_name,phone,last_called_at,attempt_count,campaign_id,status,locked_by)&agent_id=eq.${uid}&contacts.status=eq.calling&order=started_at.desc&limit=40`),
    () => mbAtSimReq(seat, `call_logs?select=outcome&agent_id=eq.${uid}&started_at=gte.${today}T00:00:00&started_at=lte.${encodeURIComponent(nowIso)}`),
    () => mbAtSimReq(seat, `appointments?select=durum&agent_id=eq.${uid}&kayit_tarihi=gte.${today}T00:00:00&kayit_tarihi=lte.${today}T23:59:59`),
    () => mbAtSimReq(seat, `wiedervorlage?select=id,termin_zaman,durum,hatirlatildi,nachname,telefon,telefon2,plz,ort,strasse,notiz,campaign_id,agent_name&agent_id=eq.${uid}&durum=eq.bekliyor`),
    () => mbAtSimReq(seat, `takvim_slots?durum=eq.kilitli&appointment_id=is.null&kilitli_at=lt.${encodeURIComponent(new Date(Date.now() - 600000).toISOString())}&select=id,kilitli_at&limit=40`),
    () => mbAtSimReq(seat, `users?id=eq.${uid}&select=ui_prefs&limit=1`),
    () => mbAtSimReq(seat, `agent_sessions?agent_id=eq.${uid}&select=status,break_start&limit=1`),
  ];
  for (let i = 0; i < 9; i++) reqs.push(() => mbAtSimReq(seat, settings));
  mbAtSimNotif(seat).forEach((fn) => reqs.push(fn));
  mbAtSimFloor(seat).forEach((fn) => reqs.push(fn));
  return Promise.all(reqs.map((fn) => fn()));
}

function mbAtSimNotif(seat) {
  const uid = seat.id;
  const fid = seat.firmId;
  const today = mbAtSimDay(0);
  const since = encodeURIComponent(new Date(Date.now() - 30 * 60000).toISOString());
  return [
    () => mbAtSimReq(seat, `appointments?firm_id=eq.${fid}&agent_id=eq.${uid}&durum=eq.qc_bekleniyor&select=id,nachname,son_guncelleme,agent_id&order=son_guncelleme.desc&limit=8`),
    () => mbAtSimReq(seat, `meet_invites?user_id=eq.${uid}&select=room_id,created_at,meet_rooms(title,firm_id)&order=created_at.desc&limit=8`),
    () => mbAtSimReq(seat, `appointments?firm_id=eq.${fid}&agent_id=eq.${uid}&termin_tarih=gte.${today}&select=id,nachname,telefonnummer,termin_tarih&order=termin_tarih.asc&limit=5`),
    () => mbAtSimReq(seat, `takvim_slots?firm_id=eq.${fid}&durum=eq.kilitli&kilitli_at=gte.${since}&select=id,campaign_id,tarih,baslangic_saat,kilitli_agent_id,kilitli_at&order=kilitli_at.desc&limit=12`),
  ];
}

function mbAtSimFloor(seat) {
  const fid = seat.firmId;
  const from = mbAtSimDay(0);
  const to = mbAtSimDay(14);
  return [
    () => mbAtSimReq(seat, `takvim_slots?firm_id=eq.${fid}&gun_kapali=eq.false&tarih=gte.${from}&tarih=lte.${to}&select=id,durum,kilitli_agent_id,appointment_id,campaign_id,tarih,baslangic_saat&order=tarih.asc,id.asc&limit=1000`),
    () => mbAtSimReq(seat, `appointments?firm_id=eq.${fid}&termin_tarih=gte.${from}T00:00:00&termin_tarih=lte.${to}T23:59:59&select=id,nachname,durum,agent_id,campaign_id,termin_tarih,slot_id,contact_id&order=termin_tarih.asc,id.asc&limit=1000`),
  ];
}

// Ekran döngüleri: [ad, aralık sn, gizliyken (skip|slow|keep), koşul, istekler]
function mbAtSimTasks(seat) {
  const uid = seat.id;
  const fid = seat.firmId;
  const settings = `firms?id=eq.${fid}&select=settings:settings_public`;
  const ready = () => seat.state === 'ready';
  const idle = () => !['on_call', 'ringing'].includes(seat.state);
  return [
    ['uzak', 5, 'slow', null, () => mbAtSimRpc(seat, 'mb_uzak_inbox')],
    ['meet', 8, 'keep', null, () => mbAtSimReq(seat, `meet_invites?user_id=eq.${uid}&select=room_id,created_at,meet_rooms(title,firm_id)&order=created_at.desc&limit=8`)],
    ['xfer', 4, 'skip', ready, () => mbAtSimReq(seat, `pending_transfers?to_agent_id=eq.${uid}&status=eq.pending&created_at=gte.${encodeURIComponent(new Date(Date.now() - 120000).toISOString())}&select=id,contact_phone,contact_name,from_agent_name,created_at&order=created_at.asc&limit=5`)],
    ['presence', 20, 'keep', null, () => mbAtSimReq(seat, `agent_sessions?agent_id=eq.${uid}&select=status,last_seen&limit=1`)],
    ['floor', 30, 'skip', null, () => Promise.all(mbAtSimFloor(seat).map((fn) => fn()))],
    ['mesai', 60, 'skip', null, () => mbAtSimReq(seat, settings)],
    ['directive', 30, 'keep', null, () => mbAtSimReq(seat, settings)],
    ['ticker', 30, 'keep', () => !!mbAtSimCamps(), () => mbAtSimReq(seat, `campaigns?id=in.(${mbAtSimCamps()})&select=id,name,settings`)],
    ['topbar', 45, 'keep', null, () => mbAtSimReq(seat, `appointments?select=id,nachname,durum,agent_id,contact_id,termin_tarih,kayit_tarihi&kayit_tarihi=gte.${mbAtSimDay(0)}T00:00:00&kayit_tarihi=lte.${mbAtSimDay(0)}T23:59:59&firm_id=eq.${fid}&agent_id=eq.${uid}&order=kayit_tarihi.desc&limit=400`)],
    ['notif', 45, 'skip', null, () => Promise.all(mbAtSimNotif(seat).map((fn) => fn()))],
    // Havuz Worker'ı: arka planda da kısılmaz.
    ['due_cb', 3, 'keep', ready, () => mbAtSimReq(seat, `wiedervorlage?select=id,contact_id,telefon&agent_id=eq.${uid}&durum=eq.bekliyor&termin_zaman=lte.${encodeURIComponent(new Date().toISOString())}&order=termin_zaman.asc&limit=5`)],
    ['own_calling', 8, 'keep', idle, () => mbAtSimReq(seat, `contacts?status=eq.calling&locked_by=eq.${uid}&select=id,attempt_count,campaign_id,last_called_at&limit=80`)],
    ['stale_calling', 20, 'keep', () => !!mbAtSimCamps(), () => mbAtSimReq(seat, `contacts?status=eq.calling&or=(last_called_at.is.null,last_called_at.lt.${encodeURIComponent(new Date(Date.now() - 90000).toISOString())})&campaign_id=in.(${mbAtSimCamps()})&select=id,locked_by&limit=80`)],
  ];
}

// Çağrı başında müşteri kartı, sonunda mini istatistik ve açık çağrı kontrolü.
function mbAtSimOnCall(seat, call, phase) {
  if (!seat.sim?.profile) return;
  const uid = seat.id;
  const cid = call?.contact?.id;
  const mult = Math.max(1, Number(MB_AT.opts.mult) || 1);
  for (let k = 0; k < mult; k++) {
    if (phase === 'start' && cid) {
      void mbAtSimReq(seat, `call_logs?contact_id=eq.${cid}&select=id,outcome,started_at,duration_sec,notes,agent_id&order=started_at.desc&limit=20`);
      void mbAtSimReq(seat, `wiedervorlage?contact_id=eq.${cid}&select=id,termin_zaman,durum&limit=5`);
      void mbAtSimReq(seat, `appointments?contact_id=eq.${cid}&select=id,durum,termin_tarih&limit=5`);
    }
    if (phase === 'end') {
      const today = mbAtSimDay(0);
      void mbAtSimReq(seat, `call_logs?select=outcome&agent_id=eq.${uid}&started_at=gte.${today}T00:00:00`);
      void mbAtSimReq(seat, `appointments?select=durum&agent_id=eq.${uid}&kayit_tarihi=gte.${today}T00:00:00&kayit_tarihi=lte.${today}T23:59:59`);
      void mbAtSimReq(seat, `call_logs?select=contact_id,duration_sec,outcome,started_at,contacts!inner(id,status)&agent_id=eq.${uid}&contacts.status=eq.calling&order=started_at.desc&limit=12`);
    }
  }
}

function mbAtSimFrameUrl(seat) {
  const ver = typeof window.MB_APP_VERSION === 'string' ? window.MB_APP_VERSION : '';
  return `${location.pathname}?mb_sim=${encodeURIComponent(seat.id)}&v=${encodeURIComponent(ver)}`;
}

function mbAtSimOpenFrame(seat) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-20000px;top:0;width:1366px;height:768px;border:0;pointer-events:none;';
  frame.src = mbAtSimFrameUrl(seat);
  document.body.appendChild(frame);
  seat.sim.frame = frame;
  mbAtSimLoad().frames += 1;
}

function mbAtSimFrameWin(seat) {
  try { return seat.sim?.frame?.contentWindow || null; } catch (_) { return null; }
}

// Ana sekme süper adminin oturumuyla çerçeveye temsilci kimliği verir (js/sim-embed.js okur).
MB_AT.simBoot = (agentId) => {
  const seat = MB_AT.seats.find((s) => s.id === agentId);
  const base = typeof _baseUser !== 'undefined' && _baseUser ? { ..._baseUser } : null;
  if (!seat || !base?.session_token) return null;
  return {
    user: {
      id: seat.id,
      name: seat.name,
      email: `sim-${seat.id.slice(0, 8)}@callin.local`,
      role: seat.role || 'agent',
      firm_id: seat.firmId,
    },
    base,
  };
};

function mbAtSimStartSeat(seat, index) {
  const mode = MB_AT.opts.load || 'off';
  const screens = Math.max(0, Number(MB_AT.opts.screens) || 0);
  const useFrame = mode === 'screen' || (mode === 'both' && index < screens);
  const useProfile = mode === 'profile' || (mode === 'both' && index >= screens);
  seat.sim = { frame: null, profile: useProfile, timers: [], due: {}, hidden: false };
  if (useFrame) mbAtSimOpenFrame(seat);
  if (useProfile) {
    void mbAtSimBoot(seat);
    const mult = Math.max(1, Number(MB_AT.opts.mult) || 1);
    const tasks = mbAtSimTasks(seat);
    const t0 = Date.now();
    // Koltuklar aynı saniyede vurmasın diye her görev rastgele kaydırılır.
    tasks.forEach(([name, sec]) => { seat.sim.due[name] = t0 + Math.random() * sec * 1000; });
    seat.sim.timers.push(setInterval(() => {
      if (!MB_AT.running || seat.state === 'stopped' || seat.netDown || seat.sim.asleep) return;
      const now = Date.now();
      tasks.forEach(([name, sec, hiddenMode, cond, run]) => {
        if (now < seat.sim.due[name]) return;
        let every = (sec * 1000) / mult;
        if (seat.sim.hidden && hiddenMode === 'slow') every *= 4;
        seat.sim.due[name] = now + every;
        if (seat.sim.hidden && hiddenMode === 'skip') return;
        if (cond && !cond()) return;
        void run();
      });
    }, 500));
  }
  const tab = MB_AT_TAB_LEVELS[MB_AT.opts.tab] || MB_AT_TAB_LEVELS.off;
  if (Object.values(tab).some(Boolean)) {
    seat.sim.timers.push(setInterval(() => mbAtSimTabTick(seat, tab), 5000));
  }
}

function mbAtSimChance(meanSec) {
  return meanSec > 0 && Math.random() < 5 / meanSec;
}

function mbAtSimTabTick(seat, tab) {
  if (!MB_AT.running || seat.state === 'stopped' || seat.sim.busy) return;
  if (!seat.sim.hidden && mbAtSimChance(tab.hide)) {
    void mbAtSimHide(seat, mbAtSimRand(60, 360) * 1000);
    return;
  }
  // Yenileme, uyku ve kopma yalnız boştayken: görüşme ortasında olursa çağrı zaten düşer.
  if (seat.state !== 'ready') return;
  if (mbAtSimChance(tab.reload)) void mbAtSimReload(seat);
  else if (mbAtSimChance(tab.wifi)) void mbAtSimOffline(seat, 'wifi', mbAtSimRand(5, 25) * 1000);
  else if (mbAtSimChance(tab.sleep)) void mbAtSimOffline(seat, 'sleep', mbAtSimRand(60, 180) * 1000);
}

async function mbAtSimHide(seat, ms) {
  mbAtSimLoad().tab.hide += 1;
  seat.sim.hidden = true;
  try { mbAtSimFrameWin(seat)?.__mbSimSetHidden?.(true); } catch (_) {}
  mbAtNote(seat, `${mbAtT('autotest.sim_hide', 'Sekme arka plana düştü')} · ${Math.round(ms / 1000)} sn`);
  await new Promise((done) => setTimeout(done, ms));
  seat.sim.hidden = false;
  try { mbAtSimFrameWin(seat)?.__mbSimSetHidden?.(false); } catch (_) {}
}

function mbAtSimUaDown(seat) {
  try { seat.ua?.stop(); } catch (_) {}
}

function mbAtSimUaUp(seat, readyDelayMs) {
  seat.readyAfter = Date.now() + (readyDelayMs || 0);
  seat.state = 'connecting';
  mbAtPaintSoon();
  try { seat.ua?.start(); } catch (_) {}
}

// Sayfa yenileme: pagehide "offline" yazar, havuz koltuğu 60 sn bayat kalır,
// açılış sorguları tekrar gider, temsilci birkaç saniye sonra Hazır'a basar.
async function mbAtSimReload(seat) {
  seat.sim.busy = true;
  mbAtSimLoad().tab.reload += 1;
  mbAtNote(seat, mbAtT('autotest.sim_reload', 'Sayfa yenilendi'));
  seat.state = 'away';
  void mbAtRest(seat, `agent_sessions?agent_id=eq.${seat.id}`, {
    method: 'PATCH', prefer: 'return=minimal', keepalive: true,
    body: JSON.stringify({ status: 'offline', last_seen: new Date().toISOString(), updated_at: new Date().toISOString() }),
  }).catch(() => {});
  mbAtSimUaDown(seat);
  const win = mbAtSimFrameWin(seat);
  if (win) { try { win.location.reload(); } catch (_) {} }
  await new Promise((done) => setTimeout(done, mbAtSimRand(2000, 4500)));
  if (seat.state === 'stopped') { seat.sim.busy = false; return; }
  if (seat.sim.profile) void mbAtSimBoot(seat);
  mbAtSimUaUp(seat, mbAtSimRand(3000, 12000));
  seat.sim.busy = false;
}

// Uyku / Wi-Fi: ağ tamamen gider; nabız ve sorgu yok. Uyanınca durum "hazır" kalmıştır.
async function mbAtSimOffline(seat, kind, ms) {
  seat.sim.busy = true;
  mbAtSimLoad().tab[kind] += 1;
  mbAtNote(seat, `${kind === 'sleep' ? mbAtT('autotest.sim_sleep', 'Bilgisayar uyudu') : mbAtT('autotest.sim_wifi', 'Wi-Fi koptu')} · ${Math.round(ms / 1000)} sn`);
  seat.state = 'away';
  seat.netDown = true;
  if (kind === 'sleep') seat.sim.asleep = true;
  mbAtSimUaDown(seat);
  const frame = seat.sim.frame;
  if (frame && kind === 'sleep') frame.src = 'about:blank';
  await new Promise((done) => setTimeout(done, ms));
  seat.netDown = false;
  seat.sim.asleep = false;
  if (seat.state === 'stopped') { seat.sim.busy = false; return; }
  if (frame && kind === 'sleep') frame.src = mbAtSimFrameUrl(seat);
  mbAtSimUaUp(seat, 0);
  seat.sim.busy = false;
}

function mbAtSimStopSeat(seat) {
  if (!seat.sim) return;
  seat.sim.timers.forEach((t) => clearInterval(t));
  seat.sim.timers = [];
  if (seat.sim.frame) {
    try { seat.sim.frame.remove(); } catch (_) {}
    seat.sim.frame = null;
  }
}

function mbAtSimReset() {
  MB_AT.sim = null;
}

function mbAtSimSummary() {
  const st = MB_AT.sim;
  if (!st) return null;
  const sorted = st.ms.slice().sort((a, b) => a - b);
  const pick = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null);
  const mins = Math.max(0.1, ((MB_AT.endedAt || Date.now()) - MB_AT.startedAt) / 60000);
  return {
    mode: MB_AT.opts.load || 'off',
    mult: Number(MB_AT.opts.mult) || 1,
    tab_level: MB_AT.opts.tab || 'off',
    frames: st.frames,
    requests: st.n,
    fails: st.fail,
    per_min: Math.round(st.n / mins),
    avg_ms: sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : null,
    p95_ms: pick(0.95),
    max_ms: st.max || null,
    slow: st.slow,
    tab: { ...st.tab },
  };
}

try {
  window.mbAtSimStartSeat = mbAtSimStartSeat;
  window.mbAtSimStopSeat = mbAtSimStopSeat;
  window.mbAtSimOnCall = mbAtSimOnCall;
  window.mbAtSimSummary = mbAtSimSummary;
  window.mbAtSimReset = mbAtSimReset;
} catch (_) {}
