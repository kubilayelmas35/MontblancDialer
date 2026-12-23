// ─────────────────────────────────────────────
// DASHBOARD — topbar stats, ana sayfa, istatistikler
// ─────────────────────────────────────────────

function _fmtPillMoney(n) {
  const v = Number(n) || 0;
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1000000) return sign + (abs / 1000000).toFixed(1).replace('.0', '') + 'M';
  if (abs >= 10000) return sign + (abs / 1000).toFixed(1).replace('.0', '') + 'k';
  if (abs >= 1000) return sign + Math.round(abs).toLocaleString('tr-TR');
  return sign + abs.toFixed(2);
}

function mbLiveSeenMs() {
  return typeof OPS_SEEN_MS === 'number' ? OPS_SEEN_MS : 90000;
}

/** Canlı zemin sorgusu: varsayılan çevrimdışı çekmez. Filtre açılınca eklenir. */
function mbLiveSessionScope() {
  const wantOff = typeof liveFloorFilter === 'function' && liveFloorFilter().offline === true;
  if (wantOff) return '';
  // last_seen şartı yok: nabız gecikince on_call kişiler listeden düşmesin.
  return '&status=in.(on_call,calling,ready,wrapping,break,online)';
}

function mbLiveEffectiveStatus(sess) {
  if (!sess) return 'offline';
  const at = new Date(sess.last_seen || sess.updated_at || 0).getTime();
  const st = String(sess.status || '');
  const age = Number.isFinite(at) ? mbNow() - at : Infinity;
  const soft = typeof mbLiveSeenMs === 'function' ? mbLiveSeenMs() : 90000;
  // Yükte nabız gecikebilir; görüşmeyi hemen düşürme. Ama günlerce kalan zombie'yi gösterme.
  const hard = Math.max(soft * 10, 15 * 60 * 1000);
  if (st === 'on_call' || st === 'calling' || st === 'wrapping') {
    if (age > hard) return 'offline';
    return st;
  }
  if (age > soft) return 'offline';
  if (st === 'ready' || st === 'break' || st === 'online' || st === 'offline') return st;
  return 'offline';
}

function mbLiveRefreshSec() {
  let n = 10;
  try { n = parseInt(localStorage.getItem('mb-live-refresh'), 10); } catch (_) {}
  if (!Number.isFinite(n) || n < 1) n = 10;
  return Math.min(30, n);
}

function setLiveRefreshSec(value) {
  const n = Math.min(30, Math.max(1, parseInt(value, 10) || 10));
  try { localStorage.setItem('mb-live-refresh', String(n)); } catch (_) {}
  window._mbLivePullAt = 0;
  const sel = document.getElementById('dash-live-refresh-n');
  if (sel) sel.value = String(n);
}

function mbSyncLiveRefreshControl() {
  const box = document.getElementById('dash-live-refresh');
  const sel = document.getElementById('dash-live-refresh-n');
  if (!box || !sel) return;
  const admin = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  box.hidden = !admin;
  if (!sel.options.length) {
    sel.innerHTML = Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  }
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  sel.setAttribute('aria-label', de ? 'Aktualisierung in Sekunden' : 'Yenileme saniyesi');
  if (document.activeElement !== sel) sel.value = String(mbLiveRefreshSec());
}

function mbLivePullEverySec() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return 60;
  const chosen = mbLiveRefreshSec();
  if (typeof mbSbCongested === 'function' && mbSbCongested()) return Math.max(chosen, 45);
  return chosen;
}

function mbStartLiveWatch() {
  if (window._mbLiveWatch) return;
  const pull = async () => {
    const dash = !!document.getElementById('page-dashboard')?.classList.contains('active');
    const sup = !!document.getElementById('page-supervisor')?.classList.contains('active');
    if (!dash && !sup) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof _dashLiveTick === 'function') _dashLiveTick();
    const every = mbLivePullEverySec();
    const now = Date.now();
    if (now - (window._mbLivePullAt || 0) < every * 1000) return;
    if (window._mbLiveWatchBusy) return;
    window._mbLiveWatchBusy = true;
    window._mbLivePullAt = now;
    try {
      if (dash) await renderDashLiveAgents();
      if (sup && typeof _supFetchSessions === 'function') await _supFetchSessions();
      if (dash && typeof mbDashRefreshLines === 'function') await mbDashRefreshLines();
    } catch (_) {}
    finally { window._mbLiveWatchBusy = false; }
  };
  window._mbLiveWatch = setInterval(pull, 1000);
}

function mbPresenceLeave() {
  if (!currentUser?.id || typeof sb !== 'function' || typeof SB_URL !== 'string' || window.MB_PASSIVE_VIEW) return;
  const st = typeof dialerStatus === 'string' ? dialerStatus : '';
  if (st === 'on_call' || st === 'calling' || st === 'wrapping') return;
  const now = new Date(typeof mbNow === 'function' ? mbNow() : Date.now()).toISOString();
  fetch(`${SB_URL}/rest/v1/agent_sessions?agent_id=eq.${currentUser.id}`, {
    method: 'PATCH',
    keepalive: true,
    headers: typeof mbAuthHeaders === 'function' ? mbAuthHeaders({ Prefer: 'return=minimal' }) : { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'offline', last_seen: now, updated_at: now }),
  }).catch(() => {});
}

function mbApplyRemoteFloor(status) {
  const next = status === 'ready' || status === 'break' || status === 'offline' ? status : '';
  if (!next || typeof setDialerStatus !== 'function') return false;
  const local = typeof dialerStatus === 'string' ? dialerStatus : '';
  if (next === 'ready' && (local === 'calling' || local === 'on_call' || local === 'wrapping')) return false;
  const busy = local === 'calling' || local === 'on_call' || local === 'wrapping';
  if (busy && next !== 'ready') return false;
  window._mbSelfStatus = next;
  window._mbSelfStatusAt = Date.now();
  window._mbPoolStopped = next !== 'ready';
  window._mbFloorHold = next === 'ready' ? '' : next;
  window._mbFloorHoldUntil = Date.now() + 12000;
  if (next === 'break') {
    window._mbBreakHeld = true;
    window._mbManualHome = 'break';
  } else {
    window._mbBreakHeld = false;
    window._mbManualHome = '';
  }
  setDialerStatus(next);
  if (typeof updateSessionInDB === 'function') updateSessionInDB(next);
  if (next === 'ready') setTimeout(() => { if (typeof dialNext === 'function' && dialerStatus === 'ready') dialNext(); }, 500);
  const pin = () => {
    if (window._mbFloorHold !== next) return;
    if (Date.now() > (window._mbFloorHoldUntil || 0)) return;
    if (typeof dialerStatus === 'string' && dialerStatus !== next && dialerStatus !== 'on_call' && dialerStatus !== 'calling' && dialerStatus !== 'wrapping') {
      setDialerStatus(next);
    }
  };
  if (next !== 'ready') {
    setTimeout(pin, 700);
    setTimeout(pin, 1800);
  }
  return true;
}

function mbNoteRemoteFloor(remote) {
  const status = String(remote || '');
  if (status !== 'ready' && status !== 'break' && status !== 'offline') return false;
  const local = typeof dialerStatus === 'string' ? dialerStatus : '';
  if ((status === 'offline' || status === 'break') && window._mbFloorHold === status) return false;
  if (status === 'ready' && (status === local || local === 'calling' || local === 'on_call' || local === 'wrapping')) return false;
  if (status === window._mbSelfStatus && Date.now() - (window._mbSelfStatusAt || 0) < 4000) return false;
  if (status === local && status === 'ready') return false;
  return mbApplyRemoteFloor(status);
}

function mbStartPresenceBeat() {
  if (window._mbPresenceBeat) return;
  let presenceBusy = false;
  const beat = async () => {
    if (presenceBusy || !currentUser?.id || typeof sb !== 'function') return;
    presenceBusy = true;
    try {
      const st = typeof dialerStatus === 'string' ? dialerStatus : '';
      const rows = await sb(`agent_sessions?agent_id=eq.${currentUser.id}&select=status,last_seen&limit=1`, { timeoutMs: 4000 }).catch(() => null);
      const prev = Array.isArray(rows) ? (rows[0] || {}) : null;
      const now = new Date().toISOString();
      if (prev && typeof mbNoteRemoteFloor === 'function' && mbNoteRemoteFloor(String(prev.status || ''))) return;
      const body = { last_seen: now };
      if (prev) {
        const seenMs = new Date(prev.last_seen || 0).getTime();
        const stale = !Number.isFinite(seenMs) || mbNow() - seenMs > mbLiveSeenMs();
        const held = window._mbFloorHold === 'offline' || window._mbFloorHold === 'break';
        const dialerLive = ['ready', 'calling', 'on_call', 'wrapping', 'break'].includes(st);
        const want = held ? window._mbFloorHold : (dialerLive ? st : 'online');
        if (stale || String(prev.status || '') !== want) {
          body.status = want;
          body.updated_at = now;
          window._mbSelfStatus = want;
          window._mbSelfStatusAt = Date.now();
        }
      }
      await sb(`agent_sessions?agent_id=eq.${currentUser.id}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        timeoutMs: 4000,
        body: JSON.stringify(body),
      });
    } catch (_) {} finally {
      presenceBusy = false;
    }
  };
  beat();
  window._mbPresenceBeat = setInterval(beat, 20000);
  if (!window._mbPresenceLeave) {
    window._mbPresenceLeave = true;
    window.addEventListener('pagehide', mbPresenceLeave);
  }
}

function mbWithLiveStatus(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const status = mbLiveEffectiveStatus(row);
    return status === row?.status ? row : { ...row, status };
  });
}

async function mbAnnouncePresence() {
  if (!currentUser?.id || typeof sb !== 'function') return;
  // Test çerçevesi: okuma yükü kalsın, durum yazımı ve "hazır"a geçiş test hattında.
  if (window.MB_PASSIVE_VIEW) {
    const read = () => sb(`agent_sessions?agent_id=eq.${currentUser.id}&select=status,last_seen&limit=1`, { timeoutMs: 4000 }).catch(() => []);
    await read();
    if (!window._mbPresenceBeat) window._mbPresenceBeat = setInterval(read, 20000);
    return;
  }
  const rows = await sb(`agent_sessions?agent_id=eq.${currentUser.id}&select=status,break_start&limit=1`).catch(() => []);
  const st = String(rows?.[0]?.status || '');
  const onDialer = ['ready', 'calling', 'on_call', 'wrapping', 'break'].includes(st);
  if (onDialer && typeof setDialerStatus === 'function') {
    setDialerStatus(st);
    const breakMs = new Date(rows?.[0]?.break_start || '').getTime();
    const serverNow = mbNow();
    if (st === 'break' && dialerStatus === 'break' && Number.isFinite(breakMs) && breakMs <= serverNow && serverNow - breakMs < 86400000) {
      _breakStartedAt = breakMs - (Number(window._mbClockOffset) || 0);
      if (typeof refreshBreakCustEmpty === 'function') refreshBreakCustEmpty();
    }
    sb(`agent_sessions?agent_id=eq.${currentUser.id}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ last_seen: new Date().toISOString() }),
    }).catch(() => {});
  } else if (typeof _syncOwnAgentPresence === 'function') {
    await _syncOwnAgentPresence('online');
  }
  mbStartPresenceBeat();
}

function mbTouchOwnPresence() {
  const st = typeof dialerStatus === 'string' ? dialerStatus : '';
  if (!currentUser?.id || typeof sb !== 'function') return Promise.resolve();
  if (!st || st === 'offline') return Promise.resolve();
  return sb(`agent_sessions?agent_id=eq.${currentUser.id}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ last_seen: new Date().toISOString() }),
  }).catch(() => {});
}

async function updateTopbarStats() {
const ffLive = (typeof getFirmFilter === 'function' ? getFirmFilter('&') : '') || '';
const ownAgent = currentUser?.role === 'agent';
if (ownAgent) {
  try { await mbPaintTodayResults(); } catch (e) {}
  if (window._tbChip) mbFillChipPop();
  return;
}
const setPill = (id, n) => {
  const el = document.getElementById(id);
  if (!el) return;
  const num = el.querySelector('.tb-live-num');
  if (num) num.textContent = String(n);
  else el.textContent = String(n);
};
const paintLivePills = (sessions) => {
  const countSt = (st) => sessions.filter((s) => s.status === st).length;
  const off = Number(window._tbOfflineN) || 0;
  setPill('pill-call', countSt('on_call'));
  setPill('pill-ready', countSt('ready') + countSt('calling'));
  setPill('pill-wrap', countSt('wrapping'));
  setPill('pill-break', countSt('break'));
  setPill('pill-off', off);
  setPill('pill-total', sessions.filter((s) => s.status !== 'offline').length + off);
};
try {
await mbTouchOwnPresence();
// Sıkışıksa yeni istek atma — eldeki canlıyı boya.
if (typeof mbSbCongested === 'function' && mbSbCongested() && Array.isArray(window._tbLiveRows) && window._tbLiveRows.length) {
  paintLivePills(window._tbLiveRows);
  if (window._tbChip) mbFillChipPop();
  return;
}
const sessions = mbWithLiveStatus(await mbLoadLiveRows(ffLive, false));
window._tbLiveRows = sessions;
// Çevrimdışı sayısı seyrek (ağır listeyi her 30 sn çekme).
if (!window._tbOfflineAt || Date.now() - window._tbOfflineAt > 120000) {
  try {
    const offRows = await sb(`agent_sessions?select=agent_id&status=eq.offline${ffLive}&limit=500`, { timeoutMs: 6000, optional: true }).catch(() => null);
    if (Array.isArray(offRows) && !(typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(offRows))) {
      window._tbOfflineN = offRows.length;
      window._tbOfflineAt = Date.now();
    }
  } catch (_) {}
}
paintLivePills(sessions);
} catch(e){}
try {
if (!(typeof mbSbCongested === 'function' && mbSbCongested())) {
  const cs = await sb(`campaigns?select=id,name,status&status=eq.active${ffLive}`, { timeoutMs: 8000, optional: true });
  if (Array.isArray(cs) && !(typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(cs))) {
    window._tbCampNames = {};
    cs.forEach((camp) => {
      window._tbCampNames[camp.id] = camp.name || '';
      if (typeof _opsCampNames !== 'undefined' && camp.id) _opsCampNames[camp.id] = camp.name || '';
    });
    if (typeof opsPaintCampPill === 'function') opsPaintCampPill();
    const badge = document.getElementById('sb-badge-camp');
    if (badge) badge.textContent = String(cs.length);
  }
}
} catch(e){}
try { await mbPaintTodayResults(); } catch (e) {}
if (window._tbChip) mbFillChipPop();
try {
if (typeof mbSbCongested === 'function' && mbSbCongested()) return;
if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) {
  await mbLoadProviderBal();
  const pop = document.getElementById('tb-bal-pop');
  if (pop && !pop.hidden) mbFillBalPop(pop);
} else {
const fid = getActiveFirmId() || currentUser?.firm_id;
if (fid) {
  const [wallet, cur] = await Promise.all([
    (typeof getFirmWallet === 'function' ? getFirmWallet(fid) : Promise.resolve({ balance: 0 })),
    (typeof getFirmCurrency === 'function' ? getFirmCurrency(fid) : Promise.resolve('EUR')),
  ]);
  window._tbBalWallet = wallet || { balance: 0, reserved_balance: 0, available: 0, overdraft: 0 };
  window._tbBalCur = cur || 'EUR';
  window._tbBalFid = fid;
  mbPaintBalChip(Number(wallet?.balance || 0), cur || 'EUR');
  if (typeof mbKickBilling === 'function') mbKickBilling(fid);
  const pop = document.getElementById('tb-bal-pop');
  if (pop && !pop.hidden) mbFillBalPop(pop);
}
}
} catch(e){}
}

function mbBalHex(hex) {
  const h = String(hex || '').replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mbBalMix(a, b, t) {
  const pa = mbBalHex(a);
  const pb = mbBalHex(b);
  const u = Math.max(0, Math.min(1, Number(t) || 0));
  const c = pa.map((n, i) => Math.round(n + (pb[i] - n) * u));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function mbChipMoney(n, cur) {
  const v = Number(n);
  const safe = Number.isFinite(v) ? v : 0;
  const code = cur || 'EUR';
  const sym = typeof getCurrencySymbol === 'function' ? getCurrencySymbol(code) : '€';
  const full = typeof formatMoney === 'function' ? formatMoney(safe, code) : `${sym}${safe.toFixed(2)}`;
  if (Math.abs(safe) < 100000) {
    const text = full.startsWith(sym) ? full.slice(sym.length) : full;
    return { text, title: full, sym };
  }
  const compact = _fmtPillMoney(Math.abs(safe));
  const text = `${safe < 0 ? '-' : ''}${compact}`;
  return { text, title: full, sym };
}

function mbPaintBalChip(bal, cur) {
  if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) return;
  const btn = document.getElementById('pill-bal-btn');
  const balEl = document.getElementById('pill-bal');
  const mark = document.getElementById('pill-bal-mark');
  const n = Number(bal);
  const safe = Number.isFinite(n) ? n : 0;
  const shown = mbChipMoney(safe, cur);
  if (mark) {
    mark.hidden = false;
    mark.textContent = shown.sym;
  }
  if (balEl) {
    balEl.textContent = shown.text;
    balEl.title = shown.title;
  }
  if (!btn) return;
  btn.classList.remove('is-ok', 'is-warn', 'is-low', 'is-neg', 'is-pair');
  btn.style.background = '';
  btn.style.borderColor = '';
  btn.style.color = '';
  btn.style.removeProperty('--bal-rest');
  btn.style.removeProperty('--bal-ink');
  btn.title = shown.title;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (safe >= 100) {
    btn.classList.add('is-ok');
  } else if (safe >= 50) {
    btn.classList.add('is-warn');
  } else if (safe < 0) {
    btn.classList.add('is-neg');
    const depth = Math.max(0, Math.min(1, Math.abs(safe) / 200));
    if (dark) {
      btn.style.setProperty('--bal-rest', mbBalMix('#450a0a', '#1c0505', depth));
      btn.style.setProperty('--bal-ink', depth > 0.55 ? '#fff' : '#fecaca');
    } else {
      btn.style.setProperty('--bal-rest', mbBalMix('#fee2e2', '#7f1d1d', depth));
      btn.style.setProperty('--bal-ink', depth > 0.55 ? '#fff' : '#991b1b');
    }
    btn.style.borderColor = '#dc2626';
  } else {
    btn.classList.add('is-low');
    const mix = 1 - (safe / 50);
    if (dark) {
      btn.style.background = mbBalMix('#3f2a14', '#450a0a', mix);
      btn.style.borderColor = mbBalMix('#fb923c', '#ef4444', mix);
      btn.style.color = mbBalMix('#fdba74', '#fecaca', mix);
    } else {
      btn.style.background = mbBalMix('#fff7ed', '#fee2e2', mix);
      btn.style.borderColor = mbBalMix('#fb923c', '#dc2626', mix);
      btn.style.color = mbBalMix('#c2410c', '#991b1b', mix);
    }
  }
}

function mbBalRow(label, value) {
  const esc = typeof statsEsc === 'function' ? statsEsc : (v) => String(v ?? '');
  return `<div class="tb-bal-row"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
}

async function mbTodaySpend(fid) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const pack = await mbFetchDashCallPack(today, today, `&firm_id=eq.${fid}`, '', 'none', false, { detail: false });
  return { cost: Number(pack.cost) || 0, sec: Number(pack.talk) || 0, n: Number(pack.n) || 0 };
}

async function mbTodayAiSpend(fid) {
  if (window._callinAiCostToday && String(window._callinAiCostToday.firmId || fid) === String(fid) && window._callinAiCostToday.fresh) {
    const c = window._callinAiCostToday;
    return { cost: c.billed || 0, sec: c.secs || 0, n: c.n || 0, estimate: c.estimate || 0, rate: c.rate || 0 };
  }
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const [pack, firms] = await Promise.all([
    mbFetchDashCallPack(today, today, `&firm_id=eq.${fid}`, '', 'none', false, { detail: false, ai: true }),
    sb(`firms?id=eq.${fid}&select=settings:settings_public`).catch(() => []),
  ]);
  const cost = Number(pack.ai_cost) || 0;
  const rate = Number(firms?.[0]?.settings?.ai?.rate) || 0;
  return { cost, sec: Number(pack.talk) || 0, n: Number(pack.n) || 0, estimate: cost, rate };
}

// Starter paket: 75 dahil dakika, dakika 0,08 $. Dönem her ayın son günü 03:01 UTC'de biter.
const MB_EL_PLAN_MIN = 75;
const MB_EL_MIN_USD = 0.08;
const MB_MAGNUS_SEED = { credit: 2.6414, at: '2026-12-08T11:45:00.000Z' };

function mbElPeriodStart(now) {
  const at = now instanceof Date ? now : new Date();
  const end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0, 3, 1, 43));
  if (at >= end) return end.toISOString();
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 0, 3, 1, 43)).toISOString();
}

function mbProvMoney(n, cur) {
  return typeof formatMoney === 'function' ? formatMoney(n, cur) : Number(n || 0).toFixed(2);
}

function mbProvMin(mins) {
  const n = Math.max(0, Number(mins) || 0);
  const rounded = n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
  return String(rounded).replace('.', ',');
}

async function mbLoadProviderBal() {
  const cached = window._tbProv;
  if (cached && Date.now() - cached.at < 60000) {
    mbPaintProviderChip(cached);
    return cached;
  }
  let magnus = null;
  try {
    const live = await sb('rpc/mb_provider_cash', { method: 'POST', body: '{}' });
    const saved = Number(live?.magnus);
    if (live && live.magnus != null && Number.isFinite(saved)) magnus = saved;
  } catch (e) { magnus = null; }
  if (magnus == null) {
    const rows = await mbFetchAll(`magnus_cdr?select=id,bill&started_at=gt.${encodeURIComponent(MB_MAGNUS_SEED.at)}`).catch(() => []);
    const spent = (rows || []).reduce((sum, row) => sum + (Number(row.bill) || 0), 0);
    magnus = Math.round((MB_MAGNUS_SEED.credit - spent) * 10000) / 10000;
  }
  let usedSec = 0;
  try {
    const start = mbElPeriodStart(new Date());
    const pack = await mbFetchDashCallPack(start, new Date().toISOString(), '', '', 'none', false, { detail: false, ai: true });
    usedSec = Number(pack.talk) || 0;
  } catch (e) {
    usedSec = 0;
  }
  const usedMin = usedSec / 60;
  const leftMin = MB_EL_PLAN_MIN - usedMin;
  const el = Math.max(0, Math.round(leftMin * MB_EL_MIN_USD * 100) / 100);
  const prov = { at: Date.now(), magnus, el, leftMin, usedMin };
  window._tbProv = prov;
  mbPaintProviderChip(prov);
  return prov;
}

function mbPaintProviderChip(prov) {
  const btn = document.getElementById('pill-bal-btn');
  const balEl = document.getElementById('pill-bal');
  const mark = document.getElementById('pill-bal-mark');
  const text = `${mbProvMoney(prov.magnus, 'EUR')} · ${mbProvMoney(prov.el, 'USD')}`;
  if (mark) mark.hidden = true;
  if (balEl) {
    balEl.textContent = text;
    balEl.title = text;
  }
  if (!btn) return;
  btn.classList.remove('is-ok', 'is-warn', 'is-low', 'is-neg');
  btn.classList.add('is-pair');
  btn.style.background = '';
  btn.style.borderColor = '';
  btn.style.color = '';
  btn.style.removeProperty('--bal-rest');
  btn.style.removeProperty('--bal-ink');
  btn.title = text;
  const low = prov.magnus < 1 || prov.leftMin < 5;
  const warn = prov.magnus < 5 || prov.leftMin < 20;
  btn.classList.add(low ? 'is-low' : warn ? 'is-warn' : 'is-ok');
}

function mbFillProviderPop(pop) {
  const esc = typeof statsEsc === 'function' ? statsEsc : (v) => String(v ?? '');
  const prov = window._tbProv || { magnus: null, el: null, leftMin: MB_EL_PLAN_MIN, usedMin: 0 };
  const elSub = prov.leftMin < 0
    ? tReplace('tb.prov.el_over', { min: mbProvMin(-prov.leftMin) })
    : tReplace('tb.prov.el_sub', { min: mbProvMin(prov.leftMin) });
  pop.innerHTML = `
<div class="tb-bal-split">
  <div class="tb-bal-line">
    <div class="tb-bal-line-kicker">${esc(t('tb.prov.magnus'))}</div>
    <div class="tb-bal-today">${esc(prov.magnus == null ? '—' : mbProvMoney(prov.magnus, 'EUR'))}</div>
    <div class="tb-bal-sub">${esc(t('tb.prov.magnus_sub'))}</div>
  </div>
  <div class="tb-bal-ai">
    <div class="tb-bal-ai-kicker">${esc(t('tb.prov.el'))}</div>
    <div class="tb-bal-ai-val">${esc(prov.el == null ? '—' : mbProvMoney(prov.el, 'USD'))}</div>
    <div class="tb-bal-ai-sub">${esc(elSub)} · ${esc(t('tb.prov.el_rate'))}</div>
  </div>
</div>
<p class="tb-bal-note">${esc(t('tb.prov.note'))}</p>`;
}

function mbFillBalPop(pop) {
  if (!pop) return;
  if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) {
    if (!window._tbProv) {
      pop.innerHTML = `<div class="tb-bal-empty">${typeof t === 'function' ? t('tb.bal_loading') : '…'}</div>`;
      mbLoadProviderBal().then(() => { if (!pop.hidden) mbFillProviderPop(pop); }).catch(() => {});
      return;
    }
    mbFillProviderPop(pop);
    return;
  }
  const esc = typeof statsEsc === 'function' ? statsEsc : (v) => String(v ?? '');
  const fid = window._tbBalFid || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '') || currentUser?.firm_id;
  const cur = window._tbBalCur || 'EUR';
  const w = window._tbBalWallet || { balance: 0, reserved_balance: 0, available: 0, overdraft: 0 };
  if (!fid) {
    pop.innerHTML = `<div class="tb-bal-empty">${esc(t('tb.bal_none'))}</div>`;
    return;
  }
  const money = (n) => (typeof formatMoney === 'function' ? formatMoney(n, cur) : Number(n || 0).toFixed(2));
  const plan = typeof mbBillPlan === 'function' ? mbBillPlan(window._tbBalPlan) : null;
  const due = plan && typeof mbNextBill === 'function' ? mbNextBill(plan) : null;
  const rows = [mbBalRow(t('tb.bal'), money(w.balance))];
  if (Number(w.reserved_balance) > 0) {
    rows.push(mbBalRow(t('tb.bal_reserved'), money(w.reserved_balance)));
    rows.push(mbBalRow(t('tb.bal_available'), money(w.available)));
  }
  if (Number(w.overdraft) > 0) rows.push(mbBalRow(t('tb.bal_overdraft'), money(w.overdraft)));
  if (due) {
    const when = due.days === 0
      ? t('firm.desk.today')
      : tReplace('firm.desk.days', { n: due.days });
    rows.push(mbBalRow(t('firm.desk.fee'), `${money(plan.monthly_fee)} · ${when}`));
  }
  const hold = Number(w.reserved_balance) > 0 ? `<p class="tb-bal-note">${esc(t('firm.desk.hold_hint'))}</p>` : '';
  pop.innerHTML = `
<div class="tb-bal-kicker">${esc(t('tb.bal_today'))}</div>
<div class="tb-bal-split">
  <div class="tb-bal-line">
    <div class="tb-bal-line-kicker">${esc(t('tb.bal_line'))}</div>
    <div class="tb-bal-today" id="tb-bal-today">${esc(t('tb.bal_loading'))}</div>
    <div class="tb-bal-sub" id="tb-bal-sub"></div>
  </div>
  <div class="tb-bal-ai" id="tb-bal-ai">
    <div class="tb-bal-ai-kicker">${esc(t('tb.bal_ai'))}</div>
    <div class="tb-bal-ai-val" id="tb-bal-ai-val">${esc(t('tb.bal_loading'))}</div>
    <div class="tb-bal-ai-sub" id="tb-bal-ai-sub"></div>
  </div>
</div>
<div class="tb-bal-rows">${rows.join('')}</div>
${hold}
<p class="tb-bal-note">${esc(t('tb.bal_note'))}</p>`;
  const seq = (window._tbBalSeq = (window._tbBalSeq || 0) + 1);
  Promise.all([
    mbTodaySpend(fid),
    mbTodayAiSpend(fid),
  ]).then(([spend, aiSpend]) => {
    if (seq !== window._tbBalSeq || pop.hidden) return;
    const todayEl = document.getElementById('tb-bal-today');
    const subEl = document.getElementById('tb-bal-sub');
    const aiVal = document.getElementById('tb-bal-ai-val');
    const aiSub = document.getElementById('tb-bal-ai-sub');
    if (todayEl) todayEl.textContent = money(spend.cost);
    if (subEl) subEl.textContent = `${tReplace('tb.bal_calls', { n: spend.n })} · ${tReplace('tb.bal_talk', { t: statsHms(spend.sec) })}`;
    if (aiVal) aiVal.textContent = money(aiSpend?.cost || 0);
    if (aiSub) aiSub.textContent = tReplace('tb.bal_ai_sub', { n: aiSpend?.n || 0, t: statsHms(aiSpend?.sec || 0) });
  }).catch(() => {
    if (seq !== window._tbBalSeq) return;
    const todayEl = document.getElementById('tb-bal-today');
    const aiVal = document.getElementById('tb-bal-ai-val');
    if (todayEl) todayEl.textContent = money(0);
    if (aiVal) aiVal.textContent = money(0);
  });
  if (!window._tbBalPlan && fid) {
    sb(`firms?id=eq.${fid}&select=settings:settings_public`).then((rows) => {
      window._tbBalPlan = rows?.[0]?.settings?.billing || {};
      if (seq === window._tbBalSeq && !pop.hidden) mbFillBalPop(pop);
    }).catch(() => {});
  }
}

function mbPlaceBalPop(pop) {
  const btn = document.getElementById('pill-bal-btn');
  if (!btn || !pop) return;
  const rect = btn.getBoundingClientRect();
  const width = 280;
  let left = rect.left;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  if (left < 8) left = 8;
  pop.style.top = `${Math.round(rect.bottom + 8)}px`;
  pop.style.left = `${Math.round(left)}px`;
}

function mbCloseTopbarPops(except) {
  if (except !== 'bal') {
    const bal = document.getElementById('tb-bal-pop');
    if (bal) bal.hidden = true;
    document.getElementById('pill-bal-btn')?.setAttribute('aria-expanded', 'false');
  }
  if (except !== 'ping') {
    const ping = document.getElementById('tb-ping-pop');
    if (ping) ping.hidden = true;
    document.getElementById('pill-ping-btn')?.setAttribute('aria-expanded', 'false');
  }
  if (except !== 'mesai' && typeof opsCloseMesaiInfo === 'function') opsCloseMesaiInfo();
  if (except !== 'aria' && typeof ariaClosePop === 'function') ariaClosePop();
  if (except !== 'camp' && typeof opsCloseCampSummary === 'function') opsCloseCampSummary();
  if (except !== 'chip' && typeof mbCloseChipPop === 'function') mbCloseChipPop();
}

function mbPingSay(key, fallback) {
  return typeof t === 'function' ? t(key) : fallback;
}

function mbPingGrade(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return 'fail';
  if (n < 80) return 'great';
  if (n < 160) return 'ok';
  if (n < 300) return 'mid';
  return 'slow';
}

function mbPingShown(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return String(ms ?? '--');
  return String(Math.max(0, Math.round(n)));
}

function mbPaintPing(ms) {
  const el = document.getElementById('pill-ping');
  const btn = document.getElementById('pill-ping-btn');
  const n = Number(ms);
  if (el) {
    if (Number.isFinite(n)) el.dataset.ms = String(Math.round(n));
    else delete el.dataset.ms;
    el.textContent = mbPingShown(ms);
  }
  if (btn) {
    btn.classList.remove('is-mid', 'is-slow');
    const grade = mbPingGrade(n);
    if (grade === 'mid') btn.classList.add('is-mid');
    if (grade === 'slow' || grade === 'fail') btn.classList.add('is-slow');
  }
  const pop = document.getElementById('tb-ping-pop');
  if (pop && !pop.hidden && !window._tbPingBusy) mbFillPingPop(pop);
}

function mbPingIsSuper() {
  return typeof isSuperAdmin === 'function' && isSuperAdmin();
}

function mbPlacePingPop(pop) {
  const btn = document.getElementById('pill-ping-btn');
  if (!btn || !pop) return;
  if (pop.parentElement !== document.body) document.body.appendChild(pop);
  const rect = btn.getBoundingClientRect();
  const width = mbPingIsSuper() ? 340 : 300;
  pop.style.width = `${width}px`;
  let left = rect.left;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  if (left < 8) left = 8;
  pop.style.top = `${Math.round(rect.bottom + 8)}px`;
  pop.style.left = `${Math.round(left)}px`;
}

function mbPingFace(ms) {
  if (ms == null || ms === '') return '—';
  const n = Number(ms);
  if (!Number.isFinite(n)) return '—';
  return `${mbPingShown(n)} ms`;
}

function mbPingGradeLabel(grade) {
  return mbPingSay(`tb.ping.${grade}`, grade === 'fail' ? 'Ölçülemedi' : 'İyi');
}

function mbPingRowHtml(r, busy, step) {
  const running = busy && step === r.key;
  const grade = running ? '' : mbPingGrade(r.ms);
  const tone = grade === 'slow' || grade === 'fail' ? 'is-slow' : grade === 'mid' ? 'is-mid' : grade === 'great' || grade === 'ok' ? 'is-good' : '';
  const on = running ? ' is-run' : (tone ? ` ${tone}` : '');
  const val = running
    ? mbPingSay('tb.ping.testing', 'Ölçülüyor…')
    : (Number.isFinite(Number(r.ms))
      ? `<b>${mbPingFace(r.ms)}</b><em>${mbPingGradeLabel(grade)}</em>`
      : `<b>—</b><em>${mbPingGradeLabel('fail')}</em>`);
  return `<div class="tb-ping-row${on}"><span>${r.label}</span><div class="tb-ping-row-val">${val}</div></div>`;
}

function mbFillPingPop(pop, state) {
  if (!pop) return;
  const raw = document.getElementById('pill-ping')?.dataset.ms || '--';
  const now = Number(raw);
  const grade = mbPingGrade(now);
  const label = mbPingGradeLabel(grade);
  const report = window._tbPingReport || null;
  const busy = !!(state && state.busy);
  const step = String(state?.step || report?.step || '');
  const meter = Number.isFinite(now) ? Math.max(8, Math.min(100, Math.round(100 - now / 4))) : 8;
  const tone = grade === 'slow' || grade === 'fail' ? 'is-slow' : grade === 'mid' ? 'is-mid' : '';
  const shown = Number.isFinite(now) ? mbPingShown(now) : '—';
  const sa = mbPingIsSuper();
  const rows = [
    { key: 'line', label: mbPingSay('tb.ping.line', 'Hat hızı'), ms: report?.line },
    { key: 'page', label: mbPingSay('tb.ping.page', 'Sayfa hızı'), ms: report?.page },
  ];
  if (sa) rows.splice(1, 0, { key: 'server', label: mbPingSay('tb.ping.server', 'Sunucu hızı'), ms: report?.server });
  const rowHtml = rows.map((r) => mbPingRowHtml(r, busy, step)).join('');
  let extra = '';
  if (sa && report) {
    const bits = [
      report.lineErr ? `${mbPingSay('tb.ping.line_err', 'Hat notu')}: ${report.lineErr}` : '',
      report.lineRaw != null ? `${mbPingSay('tb.ping.line_raw', 'Hat ham')}: ${mbPingFace(report.lineRaw)}` : '',
      report.sipHost ? `${mbPingSay('tb.ping.host_line', 'Hat adresi')}: ${report.sipHost}` : '',
      report.serverHost ? `${mbPingSay('tb.ping.host_server', 'Sunucu')}: ${report.serverHost}` : '',
      report.pageHost ? `${mbPingSay('tb.ping.host_page', 'Sayfa')}: ${report.pageHost}` : '',
      report.browser ? `${mbPingSay('tb.ping.browser', 'Tarayıcı')}: ${report.browser}` : '',
      report.online != null ? `${mbPingSay('tb.ping.online', 'Çevrimiçi')}: ${report.online ? mbPingSay('ui.yes', 'evet') : mbPingSay('ui.no', 'hayır')}` : '',
    ].filter(Boolean);
    if (bits.length) {
      extra = `<div class="tb-ping-extra">${bits.map((b) => `<div>${b}</div>`).join('')}</div>`;
    }
  }
  const hint = sa
    ? mbPingSay('tb.ping.hint_sa', 'Üstteki ms hat hızıdır. Test sırayla hat, sunucu ve sayfa hızını ölçer.')
    : mbPingSay('tb.ping.hint', 'Üstteki ms hat hızıdır. Test sırayla hat ve sayfa hızını ölçer.');
  pop.innerHTML = `
<div class="tb-ping-hd"><b>${mbPingSay('tb.ping.title', 'Bağlantı')}</b><span class="${tone}">${label}</span></div>
<div class="tb-ping-now">${shown}${Number.isFinite(now) ? '<small>ms</small>' : ''}</div>
<div class="tb-ping-meter"><i class="${tone}" style="width:${meter}%"></i></div>
<div class="tb-ping-hint">${hint}</div>
<div class="tb-ping-rows">${rowHtml}</div>
${extra}
<button type="button" class="tb-ping-go" id="tb-ping-go" onclick="mbRunPingTest(event)" ${busy ? 'disabled' : ''}>${busy ? mbPingSay('tb.ping.testing', 'Ölçülüyor…') : (report ? mbPingSay('tb.ping.again', 'Yeniden ölç') : mbPingSay('tb.ping.test', 'Hız testi'))}</button>`;
}

function mbOpenPingPop() {
  const pop = document.getElementById('tb-ping-pop');
  const btn = document.getElementById('pill-ping-btn');
  if (!pop) return;
  if (!pop.hidden) {
    mbPlacePingPop(pop);
    return;
  }
  mbCloseTopbarPops('ping');
  pop.hidden = false;
  mbFillPingPop(pop, window._tbPingBusy ? { busy: true } : null);
  mbPlacePingPop(pop);
  if (btn) btn.setAttribute('aria-expanded', 'true');
}

function mbTogglePingPop(ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const pop = document.getElementById('tb-ping-pop');
  if (!pop) return;
  if (!pop.hidden) {
    pop.hidden = true;
    document.getElementById('pill-ping-btn')?.setAttribute('aria-expanded', 'false');
    return;
  }
  mbOpenPingPop();
}

function mbShowPingPop() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  clearTimeout(window._tbPingHide);
  mbOpenPingPop();
}

function mbScheduleHidePing() {
  clearTimeout(window._tbPingHide);
  window._tbPingHide = setTimeout(() => {
    const pop = document.getElementById('tb-ping-pop');
    const btn = document.getElementById('pill-ping-btn');
    if (!pop || pop.hidden) return;
    if (btn?.matches(':hover') || pop.matches(':hover')) return;
    pop.hidden = true;
    btn?.setAttribute('aria-expanded', 'false');
  }, 180);
}

function mbPingNormalizeWs(url) {
  let u = String(url || '').trim();
  if (!u) return '';
  if (/^https:\/\//i.test(u)) u = u.replace(/^https:/i, 'wss:');
  else if (/^http:\/\//i.test(u)) u = u.replace(/^http:/i, 'ws:');
  else if (!/^wss?:\/\//i.test(u)) u = `wss://${u.replace(/^\/+/, '')}`;
  // Asterisk WSS yolu /ws; kök (/) açılmaz → "Ölçülemedi".
  try {
    const parsed = new URL(u);
    if (!parsed.pathname || parsed.pathname === '/') return `${parsed.origin}/ws`;
    return `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}${parsed.search || ''}`;
  } catch (e) {
    if (!/\/ws\/?$/i.test(u)) u = `${u.replace(/\/?$/, '')}/ws`;
    return u;
  }
}

function mbLinePingWsUrl() {
  const raw = String(window.__mbSipWss || '').trim();
  if (raw) return mbPingNormalizeWs(raw);
  const http = typeof MB_LINE_PING_URL === 'string' ? MB_LINE_PING_URL.trim() : '';
  return http ? mbPingNormalizeWs(http) : '';
}

function mbLinePingHttpUrl() {
  const fixed = typeof MB_LINE_PING_URL === 'string' ? MB_LINE_PING_URL.trim() : '';
  if (fixed) return fixed.replace(/\/?$/, '/');
  const wss = mbLinePingWsUrl();
  if (!wss) return '';
  try {
    const u = new URL(wss.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:'));
    return `${u.origin}/`;
  } catch (e) {
    return wss.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:').replace(/\/ws\/?$/i, '/');
  }
}

// Hat: WSS açılışı TLS içerir (~3 RTT); gösterilen değer RTT ölçeğidir.
function mbPingWsHandshake(url) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const t0 = performance.now();
    let ws;
    const done = (ok, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { if (ws) ws.close(); } catch (e) {}
      if (ok) resolve(val);
      else reject(val || new Error('ping'));
    };
    const timer = setTimeout(() => done(false, new Error('ping')), 4000);
    try {
      ws = new WebSocket(url);
    } catch (e) {
      done(false, e);
      return;
    }
    ws.onopen = () => done(true, Math.max(1, Math.round(performance.now() - t0)));
    ws.onerror = () => done(false, new Error('ping'));
  });
}

async function mbPingHttpSample(url, opts) {
  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    await fetch(url, {
      method: opts?.method || 'GET',
      mode: opts?.mode || 'cors',
      cache: 'no-store',
      signal: ctrl.signal,
      headers: opts?.headers || undefined,
      credentials: opts?.credentials || 'omit',
    });
    return Math.max(1, Math.round(performance.now() - t0));
  } finally {
    clearTimeout(timer);
  }
}

function mbPingToRtt(handshakeMs) {
  const n = Number(handshakeMs);
  if (!Number.isFinite(n) || n <= 0) return NaN;
  return Math.max(1, Math.round(n / 3));
}

function mbPingHostOf(url) {
  try { return new URL(url).host; } catch (e) { return String(url || '').slice(0, 48); }
}

async function mbPingProbeLine() {
  const wss = mbLinePingWsUrl();
  const http = mbLinePingHttpUrl();
  let lastErr = '';
  if (wss) {
    try {
      const raw = await mbPingWsHandshake(wss);
      // WSS açılışı TLS+el sıkışması ≈ 3 RTT
      return { ms: mbPingToRtt(raw), raw, host: mbPingHostOf(wss), via: 'ws' };
    } catch (e) {
      lastErr = String(e?.message || e || 'ws');
    }
  }
  if (http) {
    try {
      // HTTP süresi zaten gidiş-dönüş; /3 uygulanmaz (yoksa 60→20 gibi şişer).
      const probe = `${http.replace(/\/?$/, '/') }httpstatus`;
      const raw = await mbPingHttpSample(probe, { mode: 'no-cors' });
      const note = lastErr
        ? (typeof t === 'function' ? t('tb.ping.line_http_fallback') : 'WSS yok, HTTP ile ölçüldü')
        : '';
      return { ms: Math.max(1, Math.round(raw)), raw, host: mbPingHostOf(http), via: 'http', note };
    } catch (e) {
      lastErr = [lastErr, String(e?.message || e || 'http')].filter(Boolean).join(' → ');
    }
  }
  const err = new Error(lastErr || 'ping');
  err.host = mbPingHostOf(wss || http || '');
  throw err;
}

async function mbPingProbeServer() {
  const base = typeof SB_URL === 'string' ? SB_URL : '';
  const key = typeof SB_KEY === 'string' ? SB_KEY : '';
  if (!base || !key) throw new Error('ping');
  const url = `${base}/auth/v1/health`;
  const ms = await mbPingHttpSample(url, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  return { ms, host: mbPingHostOf(base) };
}

async function mbPingProbePage() {
  const origin = String(location.origin || '');
  if (!origin) throw new Error('ping');
  const url = `${origin}/?mbping=${Date.now()}`;
  const ms = await mbPingHttpSample(url, { credentials: 'same-origin' });
  return { ms, host: mbPingHostOf(origin) };
}

async function mbPingSample() {
  const line = await mbPingProbeLine();
  return line.ms;
}

function mbPingBrowserTag() {
  const ua = navigator.userAgent || '';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) return 'Chrome';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) return 'Safari';
  return '—';
}

function mbStartLinePing() {
  if (window._mbLinePingTimer) return;
  let lastAt = 0;
  const tick = () => {
    // Görüşmede her ölçüm santrale yeni bir TLS bağlantısı açar; 60 sn'de bir yeter.
    const onCall = typeof dialerStatus !== 'undefined' && dialerStatus === 'on_call';
    if (onCall && Date.now() - lastAt < 60000) return;
    lastAt = Date.now();
    mbPingSample().then((ms) => mbPaintPing(ms)).catch(() => mbPaintPing('!'));
  };
  tick();
  window._mbLinePingTimer = setInterval(tick, 10000);
}

async function mbRunPingTest(ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const run = (window._tbPingRun = (window._tbPingRun || 0) + 1);
  window._tbPingBusy = true;
  const pop = document.getElementById('tb-ping-pop');
  const report = {
    line: null,
    server: null,
    page: null,
    lineRaw: null,
    lineErr: '',
    sipHost: '',
    serverHost: '',
    pageHost: '',
    browser: mbPingBrowserTag(),
    online: navigator.onLine !== false,
    step: 'line',
  };
  window._tbPingReport = report;
  const paint = (step) => {
    report.step = step || '';
    if (pop && !pop.hidden) mbFillPingPop(pop, { busy: true, step: report.step });
  };
  paint('line');
  try {
    const line = await mbPingProbeLine();
    if (run !== window._tbPingRun) return;
    report.line = line.ms;
    report.lineRaw = line.raw;
    report.sipHost = line.host || '';
    if (line.note) report.lineErr = line.note;
    mbPaintPing(line.ms);
  } catch (e) {
    report.line = null;
    report.sipHost = e?.host || mbPingHostOf(mbLinePingWsUrl() || mbLinePingHttpUrl() || '');
    report.lineErr = String(e?.message || e || mbPingSay('dash.ping.line_fail', 'Hat ölçülemedi'));
    mbPaintPing('!');
  }
  if (mbPingIsSuper()) {
    paint('server');
    try {
      const server = await mbPingProbeServer();
      if (run !== window._tbPingRun) return;
      report.server = server.ms;
      report.serverHost = server.host || '';
    } catch (e) {
      report.server = null;
    }
  }
  paint('page');
  try {
    const page = await mbPingProbePage();
    if (run !== window._tbPingRun) return;
    report.page = page.ms;
    report.pageHost = page.host || '';
  } catch (e) {
    report.page = null;
  }
  report.step = '';
  window._tbPingBusy = false;
  if (Number.isFinite(report.line)) mbPaintPing(report.line);
  if (pop && !pop.hidden) mbFillPingPop(pop);
}

function mbShowBalPop() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  clearTimeout(window._tbBalHide);
  const pop = document.getElementById('tb-bal-pop');
  if (!pop || !pop.hidden) return;
  mbCloseTopbarPops('bal');
  pop.hidden = false;
  document.getElementById('pill-bal-btn')?.setAttribute('aria-expanded', 'true');
  mbPlaceBalPop(pop);
  mbFillBalPop(pop);
}

function mbScheduleHideBal() {
  clearTimeout(window._tbBalHide);
  window._tbBalHide = setTimeout(() => {
    const pop = document.getElementById('tb-bal-pop');
    const btn = document.getElementById('pill-bal-btn');
    if (!pop || pop.hidden) return;
    if (btn?.matches(':hover') || pop.matches(':hover')) return;
    pop.hidden = true;
    btn?.setAttribute('aria-expanded', 'false');
  }, 180);
}

function mbToggleBalPop(ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const pop = document.getElementById('tb-bal-pop');
  const btn = document.getElementById('pill-bal-btn');
  if (!pop) return;
  if (!pop.hidden) {
    pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
    return;
  }
  mbCloseTopbarPops('bal');
  pop.hidden = false;
  if (btn) btn.setAttribute('aria-expanded', 'true');
  mbPlaceBalPop(pop);
  mbFillBalPop(pop);
}

document.addEventListener('click', (ev) => {
  const pop = document.getElementById('tb-ping-pop');
  if (!pop || pop.hidden) return;
  if (ev.target.closest && ev.target.closest('#pill-ping-btn, #tb-ping-pop')) return;
  pop.hidden = true;
  document.getElementById('pill-ping-btn')?.setAttribute('aria-expanded', 'false');
});

document.addEventListener('click', (ev) => {
  const pop = document.getElementById('tb-bal-pop');
  if (!pop || pop.hidden) return;
  if (ev.target.closest && ev.target.closest('#pill-bal-btn, #tb-bal-pop')) return;
  pop.hidden = true;
  const btn = document.getElementById('pill-bal-btn');
  if (btn) btn.setAttribute('aria-expanded', 'false');
});

document.addEventListener('scroll', () => {
  const pop = document.getElementById('tb-bal-pop');
  if (!pop || pop.hidden) return;
  mbPlaceBalPop(pop);
  const chip = document.getElementById('tb-chip-pop');
  if (chip && !chip.hidden && window._tbChip?.anchor) mbPlaceChipPop(window._tbChip.anchor);
  const resPanel = document.getElementById('tb-res-panel');
  if (resPanel && !resPanel.hidden) mbPlaceResPanel();
}, true);

function mbChipSay(key, fallback) {
  return typeof t === 'function' ? t(key) : fallback;
}

function mbChipEsc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function mbChipInk(hex) {
  const raw = String(hex || '');
  const ink = typeof mbInkOn === 'function' ? mbInkOn(raw.startsWith('#') ? raw : `#${raw}`) : '';
  if (ink === '#111827') return '#1f2937';
  if (ink === '#ffffff') return '#fff';
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return '#fff';
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 165 ? '#1f2937' : '#fff';
}

function mbChipClock(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function mbChipWhen(iso) {
  const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2})/);
  return match ? `${match[3]}.${match[2]} ${match[4]}` : '';
}

async function mbLoadLiveRows(ff, wantOffline) {
  // Özet canlı paket taze ise tekrar REST çekme.
  const pack = window._mbLiveFloorPack;
  if (!wantOffline && pack?.sessions && window._mbLiveFloorAt && Date.now() - window._mbLiveFloorAt < 25000) {
    return Array.isArray(pack.sessions) ? pack.sessions : [];
  }
  if (!wantOffline && Array.isArray(window._dashLiveCache) && window._dashLiveCache.length
    && window._mbLiveFloorAt && Date.now() - window._mbLiveFloorAt < 25000) {
    return window._dashLiveCache;
  }
  const rich = 'agent_id,agent_name,status,break_code,break_start,login_at,campaign_id,current_contact_name,call_started_at,call_start,updated_at,last_seen';
  const mid = 'agent_id,agent_name,status,break_code,break_start,campaign_id,current_contact_name,call_started_at,updated_at,last_seen';
  const plain = 'agent_id,agent_name,status,campaign_id,current_contact_name,call_started_at,updated_at,last_seen';
  // Varsayılan: çevrimdışı çekme (21 ölü satır her 30 sn dialer’ı boğuyordu).
  const scope = wantOffline ? '' : '&status=in.(on_call,calling,ready,wrapping,break,online)';
  try {
    const rows = await sb(`agent_sessions?select=${rich}${scope}${ff}`, { timeoutMs: 8000, optional: true });
    if (Array.isArray(rows) && !(typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(rows))) return rows;
  } catch (e) {}
  try {
    const rows = await sb(`agent_sessions?select=${mid}${scope}${ff}`, { timeoutMs: 8000, optional: true });
    if (Array.isArray(rows) && !(typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(rows))) return rows;
  } catch (err) {}
  try {
    const rows = await sb(`agent_sessions?select=${plain}${scope}${ff}`, { timeoutMs: 8000, optional: true });
    return Array.isArray(rows) && !(typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(rows)) ? rows : [];
  } catch (_) {
    return window._tbLiveRows || [];
  }
}

function mbCloseChipPop() {
  const pop = document.getElementById('tb-chip-pop');
  if (pop) pop.hidden = true;
  document.querySelectorAll('#tb-live-btn.is-open, button.tb-res.is-open').forEach((el) => {
    el.classList.remove('is-open');
    el.setAttribute('aria-expanded', 'false');
  });
  window._tbChip = null;
}

function mbPlaceChipPop(anchor) {
  const pop = document.getElementById('tb-chip-pop');
  if (!pop || !anchor) return;
  if (pop.parentElement !== document.body) document.body.appendChild(pop);
  const rect = anchor.getBoundingClientRect();
  const width = pop.offsetWidth || 320;
  let left = rect.left;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  if (left < 8) left = 8;
  pop.style.top = `${Math.round(rect.bottom + 8)}px`;
  pop.style.left = `${Math.round(left)}px`;
}

function mbOpenChip(ev, spec) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const btn = spec.anchor || ev?.currentTarget;
  const pop = document.getElementById('tb-chip-pop');
  if (!pop || !btn) return;
  const same = window._tbChip && window._tbChip.kind === spec.kind && window._tbChip.key === spec.key && !pop.hidden;
  mbCloseChipPop();
  mbCloseTopbarPops('chip');
  if (same) return;
  window._tbChip = { ...spec, anchor: btn };
  btn.classList.add('is-open');
  btn.setAttribute('aria-expanded', 'true');
  mbFillChipPop();
  pop.hidden = false;
  mbPlaceChipPop(btn);
}

function mbToggleLivePop(ev, status) {
  const btn = document.getElementById('tb-live-btn');
  const inside = !!(ev?.currentTarget && ev.currentTarget.closest && ev.currentTarget.closest('#tb-chip-pop'));
  if (inside) {
    if (ev.stopPropagation) ev.stopPropagation();
    if (!window._tbChip || window._tbChip.kind !== 'live') return;
    window._tbChip = { kind: 'live', key: status || 'all', anchor: btn };
    mbFillChipPop();
    return;
  }
  const pop = document.getElementById('tb-chip-pop');
  if (pop && !pop.hidden && window._tbChip?.kind === 'live') {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    mbCloseChipPop();
    return;
  }
  mbOpenChip(ev, { kind: 'live', key: 'all', anchor: btn });
}

function mbToggleResPop(ev, key) {
  const fromPanel = !!(ev?.currentTarget && ev.currentTarget.closest && ev.currentTarget.closest('#tb-res-panel'));
  const safe = /^[a-z0-9_]*$/i.test(String(key || '')) ? String(key || '') : '';
  const chip = safe ? document.querySelector(`#tb-results .tb-res[data-res="${safe}"]`) : null;
  const panel = document.getElementById('tb-res-panel');
  if (panel) panel.hidden = true;
  mbOpenChip(ev, { kind: 'res', key: safe, anchor: fromPanel ? chip : null, fromTeam: fromPanel });
}

function mbPlaceResPanel() {
  const host = document.getElementById('tb-results');
  const panel = document.getElementById('tb-res-panel');
  if (!host || !panel || panel.hidden) return;
  if (panel.parentElement !== document.body) document.body.appendChild(panel);
  const rect = host.getBoundingClientRect();
  const width = panel.offsetWidth || 220;
  let left = rect.right - width;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  if (left < 8) left = 8;
  panel.style.top = `${Math.round(rect.bottom + 6)}px`;
  panel.style.left = `${Math.round(left)}px`;
}

function mbShowResPanel() {
  clearTimeout(window._tbResHide);
  const host = document.getElementById('tb-results');
  const panel = document.getElementById('tb-res-panel');
  if (!host || host.hidden || !panel || !panel.childElementCount) return;
  const wasHidden = panel.hidden;
  panel.hidden = false;
  if (wasHidden) mbPlaceResPanel();
}

function mbScheduleHideResPanel() {
  clearTimeout(window._tbResHide);
  window._tbResHide = setTimeout(() => {
    const host = document.getElementById('tb-results');
    const panel = document.getElementById('tb-res-panel');
    if (!panel || panel.hidden) return;
    if (host?.matches(':hover') || panel.matches(':hover')) return;
    panel.hidden = true;
  }, 180);
}

function mbShowLiveBoard() {
  clearTimeout(window._tbLiveHide);
  const btn = document.getElementById('tb-live-btn');
  if (!btn || getComputedStyle(btn).display === 'none') return;
  const pop = document.getElementById('tb-chip-pop');
  if (pop && !pop.hidden && window._tbChip?.kind === 'live') return;
  mbOpenChip({ stopPropagation() {}, currentTarget: btn }, { kind: 'live', key: 'all', anchor: btn });
}

function mbSpinCounts() {
  const step = (window._tbSpin = (window._tbSpin || 0) + 1);
  const today = document.getElementById('tb-today-cycle');
  const bits = [...document.querySelectorAll('#tb-results .tb-res:not(.tb-res-sum)')].filter((el) => !el.hidden);
  if (today && bits.length) {
    const bit = bits[step % bits.length];
    today.textContent = bit.textContent || '0';
    today.style.setProperty('--c', bit.style.getPropertyValue('--c') || '#64748b');
    today.style.setProperty('--ink', bit.style.getPropertyValue('--ink') || '#334155');
  }
}

function mbScheduleHideLive() {
  clearTimeout(window._tbLiveHide);
  window._tbLiveHide = setTimeout(() => {
    const pop = document.getElementById('tb-chip-pop');
    const btn = document.getElementById('tb-live-btn');
    if (!pop || pop.hidden || window._tbChip?.kind !== 'live') return;
    if (btn?.matches(':hover') || pop.matches(':hover')) return;
    mbCloseChipPop();
  }, 200);
}

function mbLiveMeta(status) {
  return {
    on_call: ['tb.live.call', 'Aramada', '#2E7D32'],
    ready: ['tb.live.ready', 'Hazır', '#E65100'],
    wrapping: ['tb.live.wrap', 'Sonuç', '#00838F'],
    break: ['tb.live.break', 'Mola', '#5E35B1'],
    online: ['tb.live.onl', 'Çevrimiçi', '#1565C0'],
    offline: ['tb.live.off', 'Çevrimdışı', '#616161'],
    all: ['tb.live.all', 'Toplam', '#334155'],
  }[status] || ['tb.live.now', 'Şu an', '#64748b'];
}

function mbLiveDot(status) {
  return {
    on_call: '#4CAF50',
    calling: '#F59E0B',
    ready: '#FFB74D',
    wrapping: '#00BCD4',
    break: '#7E57C2',
    online: '#42A5F5',
    offline: '#9E9E9E',
  }[status] || '#94a3b8';
}

function mbFillLivePop(pop, status) {
  const all = (window._tbLiveRows || []).filter((row) => row.status !== 'offline');
  const key = status || 'all';
  // Çevrimdışı listeyi popup’ta gösterme — sayı pill’de durur, satır çizmek yük.
  if (key === 'offline') {
    const de = (typeof currentLang !== 'undefined' && currentLang === 'de');
    const n = Number(window._tbOfflineN) || 0;
    pop.innerHTML = `<div class="tb-chip-head"><strong>${mbChipEsc(mbChipSay('tb.live.off', 'Çevrimdışı'))}</strong><span>${n}</span></div><div class="tb-chip-empty">${mbChipEsc(de ? 'Offline-Liste ist ausgeblendet (Leistung).' : 'Çevrimdışı listesi performans için gizli.')}</div>`;
    return;
  }
  const rows = all.filter((row) => key === 'all' || row.status === key);
  rows.sort((a, b) => {
    const ra = _DASH_LIVE_ORDER[a.status] ?? 9;
    const rb = _DASH_LIVE_ORDER[b.status] ?? 9;
    if (ra !== rb) return ra - rb;
    return String(a.agent_name || '').localeCompare(String(b.agent_name || ''), 'tr');
  });
  const names = window._tbCampNames || {};
  const order = ['on_call', 'ready', 'wrapping', 'break', 'online', 'offline', 'all'];
  const offN = Number(window._tbOfflineN) || 0;
  const count = (st) => (st === 'all' ? all.length + offN : st === 'offline' ? offN : all.filter((row) => row.status === st).length);
  const tiles = order.map((st) => {
    const meta = mbLiveMeta(st);
    const on = st === key ? ' is-on' : '';
    return `<button type="button" class="tb-live-tile${on}" style="--tone:${meta[2]}" onclick="mbToggleLivePop(event,'${st}')"><em>${mbChipEsc(mbChipSay(meta[0], meta[1]))}</em><b>${count(st)}</b></button>`;
  }).join('');
  const head = `<div class="tb-chip-head"><strong>${mbChipEsc(mbChipSay('tb.live.now', 'Şu an'))}</strong><span>${all.length}</span></div>`;
  const de = (typeof currentLang !== 'undefined' && currentLang === 'de');
  const body = rows.length ? rows.map((row) => {
    const st = _DASH_LIVE_STATUS[row.status] ? row.status : 'offline';
    const info = _DASH_LIVE_STATUS[st];
    const label = de ? info.de : info.tr;
    const since = typeof liveStateSinceIso === 'function' ? liveStateSinceIso(row) : '';
    const age = typeof liveAgeUnit === 'function' ? liveAgeUnit(row) : 0;
    const dur = typeof liveClock === 'function' ? liveClock(since, de) : '';
    const name = row.agent_name || '—';
    const initial = String(name).trim().charAt(0).toUpperCase() || '?';
    const camp = names[row.campaign_id] || '—';
    return `<div class="live-line live-line--${st} tb-live-line" style="--live-age:${Number(age).toFixed(3)}"><div class="live-line-who"><span class="live-av">${mbChipEsc(initial)}</span><span class="live-name">${mbChipEsc(name)}</span></div><div class="live-status">${mbChipEsc(label)}</div><div class="live-dur">${mbChipEsc(dur)}</div><div class="live-line-clip">${mbChipEsc(camp)}</div></div>`;
  }).join('') : `<div class="tb-chip-empty">${mbChipEsc(mbChipSay('tb.live.empty', 'Bu durumda kimse yok'))}</div>`;
  pop.innerHTML = `${head}<div class="tb-live-tiles">${tiles}</div><div class="tb-live-people">${body}</div>`;
}

function mbFillResPop(pop, key) {
  const source = window._tbChip?.fromTeam ? window._tbTeamRows : window._tbApptRows;
  const rows = (source || []).filter((row) => !key || (typeof _normResultKey === 'function' ? _normResultKey(row.durum) : row.durum) === key);
  const def = (window._tbResDefs || []).find((item) => item.key === key);
  const title = key ? (def?.label || key) : mbChipSay('tb.res.total', 'Toplam');
  const scope = window._tbResOwn ? mbChipSay('tb.res.mine', 'Senin randevuların') : mbChipSay('tb.res.all', 'Firma toplamı');
  const head = `<div class="tb-chip-head"><strong>${mbChipEsc(title)}</strong><span>${mbChipEsc(scope)} · ${rows.length}</span></div>`;
  if (!rows.length) {
    pop.innerHTML = `${head}<div class="tb-chip-empty">${mbChipEsc(mbChipSay('tb.res.empty', 'Bu sonuçta randevu yok'))}</div>`;
    return;
  }
  const open = mbChipSay('tb.res.open', 'Dialerda aç');
  const body = rows.slice(0, 40).map((row) => {
    const id = /^[0-9a-f-]{36}$/i.test(String(row.contact_id || '')) ? String(row.contact_id) : '';
    const when = mbChipWhen(row.termin_tarih) || mbChipWhen(row.kayit_tarihi);
    const who = (window._tbLiveRows || []).find((agent) => agent.agent_id === row.agent_id);
    const detail = [when, !window._tbResOwn ? who?.agent_name : '', id ? open : ''].filter(Boolean).join(' · ');
    if (!id) return `<div class="tb-chip-row"><b>${mbChipEsc(row.nachname || '—')}</b>${detail ? `<small>${mbChipEsc(detail)}</small>` : ''}</div>`;
    return `<button type="button" class="tb-chip-row" onclick="mbOpenChipAppt('${id}')"><b>${mbChipEsc(row.nachname || '—')}</b><small>${mbChipEsc(detail)}</small></button>`;
  }).join('');
  pop.innerHTML = head + body;
}

function mbFillChipPop() {
  const pop = document.getElementById('tb-chip-pop');
  const spec = window._tbChip;
  if (!pop || !spec) return;
  pop.classList.toggle('is-board', spec.kind === 'live');
  if (spec.kind === 'live') mbFillLivePop(pop, spec.key);
  else mbFillResPop(pop, spec.key);
  if (spec.anchor) mbPlaceChipPop(spec.anchor);
}

function mbOpenChipAppt(contactId) {
  mbCloseChipPop();
  if (typeof openDialerForContact === 'function') openDialerForContact(contactId);
}

function mbResDayLabel(day, mode) {
  const m = String(day || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  const lang = (typeof currentLang !== 'undefined' && currentLang === 'de') ? 'de-DE' : 'tr-TR';
  const opt = mode === 'month'
    ? { month: 'long', year: 'numeric', timeZone: 'UTC' }
    : { day: 'numeric', month: 'short', timeZone: 'UTC' };
  return new Intl.DateTimeFormat(lang, opt).format(dt);
}

function mbResCountRows(rows) {
  const norm = (value) => (typeof _normResultKey === 'function' ? _normResultKey(value) : String(value || ''));
  const hide = new Set(['ai_sales', 'callback']);
  return (rows || []).filter((row) => !hide.has(norm(row.durum)));
}

function mbResView() {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  if (!window._tbResView) window._tbResView = { basis: 'kayit', span: 'day', anchor: today };
  if (!window._tbResView.anchor) window._tbResView.anchor = today;
  return window._tbResView;
}

function mbResBounds(view) {
  const anchor = view.anchor;
  if (view.span === 'week') {
    const m = String(anchor).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    const back = dt.getUTCDay() === 0 ? 6 : dt.getUTCDay() - 1;
    const start = typeof mbShiftDate === 'function' ? mbShiftDate(anchor, -back) : anchor;
    const end = typeof mbShiftDate === 'function' ? mbShiftDate(start, 6) : anchor;
    return { start, end };
  }
  if (view.span === 'month') {
    const m = String(anchor).match(/^(\d{4})-(\d{2})-/);
    if (!m) return { start: anchor, end: anchor };
    const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
    return { start: `${m[1]}-${m[2]}-01`, end: `${m[1]}-${m[2]}-${String(last).padStart(2, '0')}` };
  }
  return { start: anchor, end: anchor };
}

function mbResRangeLabel(view, bounds) {
  if (view.span === 'month') return mbResDayLabel(bounds.start, 'month');
  if (view.span === 'week') return `${mbResDayLabel(bounds.start)} – ${mbResDayLabel(bounds.end)}`;
  return mbResDayLabel(bounds.start);
}

function mbResShift(delta, ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const view = mbResView();
  const dir = Number(delta) < 0 ? -1 : 1;
  if (view.span === 'month') {
    const m = String(view.anchor).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return;
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + dir, 1));
    const y = dt.getUTCFullYear();
    const mo = dt.getUTCMonth();
    const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    const day = Math.min(Number(m[3]), last);
    view.anchor = `${y}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  } else if (typeof mbShiftDate === 'function') {
    view.anchor = mbShiftDate(view.anchor, dir * (view.span === 'week' ? 7 : 1));
  }
  void mbPaintResTeam();
}

function mbResSetSpan(span, ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const view = mbResView();
  if (!['day', 'week', 'month'].includes(span) || view.span === span) return;
  view.span = span;
  void mbPaintResTeam();
}

function mbResSetBasis(basis, ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const view = mbResView();
  if (!['kayit', 'termin'].includes(basis) || view.basis === basis) return;
  view.basis = basis;
  void mbPaintResTeam();
}

function mbResAgentName(row) {
  const id = String(row?.agent_id || '');
  if (currentUser && id && id === String(currentUser.id) && currentUser.name) return String(currentUser.name);
  const embedded = row?.users?.name;
  if (embedded) return String(embedded);
  const live = (window._tbLiveRows || []).find((agent) => String(agent.agent_id || '') === id);
  return live?.agent_name || '—';
}

function mbResAgentBoard(rows, pieces) {
  const norm = (value) => (typeof _normResultKey === 'function' ? _normResultKey(value) : String(value || ''));
  const by = new Map();
  (rows || []).forEach((row) => {
    const id = String(row.agent_id || '');
    if (!by.has(id)) by.set(id, { name: mbResAgentName(row), counts: {}, total: 0 });
    const slot = by.get(id);
    const key = norm(row.durum);
    slot.counts[key] = (slot.counts[key] || 0) + 1;
    slot.total += 1;
  });
  return [...by.values()].sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name), 'tr'));
}

function mbTodayTeamPanel(pieces, rows, view, bounds) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : '';
  const agents = mbResAgentBoard(rows, pieces);
  const shown = pieces.map((item) => ({ ...item }));
  const total = shown.reduce((sum, item) => sum + (item.n || 0), 0);
  const title = view.span === 'day' && view.anchor === today
    ? mbChipSay('tb.res.today', 'Bugün')
    : (view.span === 'week' ? mbChipSay('tb.res.span.week', 'Hafta') : (view.span === 'month' ? mbChipSay('tb.res.span.month', 'Ay') : mbChipSay('tb.res.span.day', 'Gün')));
  const totalLabel = mbChipSay('tb.res.total', 'Toplam');
  const agentsLabel = mbChipSay('tb.res.agents', 'Temsilciler');
  const emptyLabel = mbChipSay('tb.res.emptyRange', 'Bu aralıkta kayıt yok');
  const seg = (key, on, fn, arg) => `<button type="button" class="${on ? 'is-on' : ''}" onclick="${fn}('${arg}', event)">${mbChipEsc(mbChipSay(key, arg))}</button>`;
  const tools = `<div class="tb-res-tools"><div class="tb-res-seg">${seg('tb.res.basis.kayit', view.basis === 'kayit', 'mbResSetBasis', 'kayit')}${seg('tb.res.basis.termin', view.basis === 'termin', 'mbResSetBasis', 'termin')}</div><div class="tb-res-nav"><button type="button" class="tb-res-step" aria-label="${mbChipEsc(mbChipSay('tb.res.prev', 'Geri'))}" onclick="mbResShift(-1, event)">‹</button><div class="tb-res-seg">${seg('tb.res.span.day', view.span === 'day', 'mbResSetSpan', 'day')}${seg('tb.res.span.week', view.span === 'week', 'mbResSetSpan', 'week')}${seg('tb.res.span.month', view.span === 'month', 'mbResSetSpan', 'month')}</div><button type="button" class="tb-res-step" aria-label="${mbChipEsc(mbChipSay('tb.res.next', 'İleri'))}" onclick="mbResShift(1, event)">›</button></div></div>`;
  const metrics = shown.map((item) => {
    const inner = `<b class="tb-res-num">${item.n}</b><span>${mbChipEsc(item.label)}</span>`;
    return `<button type="button" class="tb-res-row" style="--c:${item.color};--ink:${item.ink}" onclick="mbToggleResPop(event,'${item.key}')">${inner}</button>`;
  }).join('');
  const headDots = shown.map((item) => `<th title="${mbChipEsc(item.label)}"><i class="tb-res-dot" style="--c:${item.color}"></i></th>`).join('');
  const body = agents.length ? agents.map((agent) => {
    const cells = shown.map((item) => {
      const n = agent.counts[item.key] || 0;
      return `<td class="${n ? '' : 'is-zero'}" style="${n ? `color:${item.ink}` : ''}">${n}</td>`;
    }).join('');
    const rowTotal = shown.reduce((sum, item) => sum + (agent.counts[item.key] || 0), 0);
    return `<tr><td title="${mbChipEsc(agent.name)}">${mbChipEsc(agent.name)}</td>${cells}<td>${rowTotal}</td></tr>`;
  }).join('') : `<tr><td class="tb-res-empty" colspan="${shown.length + 2}">${mbChipEsc(emptyLabel)}</td></tr>`;
  const foot = shown.map((item) => `<td style="color:${item.ink}">${item.n}</td>`).join('');
  const footRow = agents.length ? `<tfoot><tr><td>${mbChipEsc(totalLabel)}</td>${foot}<td>${total}</td></tr></tfoot>` : '';
  return `${tools}<div class="tb-res-head"><div><span>${mbChipEsc(title)}</span><small class="tb-res-day">${mbChipEsc(mbResRangeLabel(view, bounds))}</small></div><b>${total}</b></div><div class="tb-res-metrics">${metrics}</div><div class="tb-res-table-wrap"><table class="tb-res-table"><thead><tr><th>${mbChipEsc(agentsLabel)}</th>${headDots}<th>${mbChipEsc(totalLabel)}</th></tr></thead><tbody>${body}</tbody>${footRow}</table></div>`;
}

async function mbPaintResTeam() {
  const panel = document.getElementById('tb-res-panel');
  const host = document.getElementById('tb-results');
  if (!panel || !host || !currentUser) return;
  const own = currentUser.role === 'agent';
  if (currentUser.role === 'field_agent') return;
  if (!own && !(typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin())) return;
  const seq = (window._tbResSeq = (window._tbResSeq || 0) + 1);
  const view = mbResView();
  const bounds = mbResBounds(view);
  const selected = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  const fid = selected || currentUser.firm_id;
  const ff = (typeof getFirmFilter === 'function' ? getFirmFilter('&') : '') || '';
  const defs = fid && typeof loadFirmAppointmentResults === 'function'
    ? await loadFirmAppointmentResults(fid, false).catch(() => [])
    : (typeof defaultAppointmentResults === 'function' ? defaultAppointmentResults() : []);
  if (seq !== window._tbResSeq) return;
  const col = view.basis === 'termin' ? 'termin_tarih' : 'kayit_tarihi';
  const gte = typeof mbInstantGte === 'function' ? mbInstantGte(bounds.start) : `${bounds.start}T00:00:00`;
  const lte = typeof mbInstantLte === 'function' ? mbInstantLte(bounds.end) : `${bounds.end}T23:59:59`;
  const select = 'id,nachname,durum,agent_id,contact_id,termin_tarih,kayit_tarihi,users(name)';
  const mine = own && currentUser.id ? `&agent_id=eq.${currentUser.id}` : '';
  const q = `appointments?select=${select}&${col}=gte.${gte}&${col}=lte.${lte}${ff}${mine}&order=${col}.desc,id.asc`;
  let rows = null;
  try { rows = await mbFetchAll(q); } catch (e) { rows = null; }
  if (rows == null) rows = await mbFetchAll(q.replace(',users(name)', '')).catch(() => []) || [];
  if (seq !== window._tbResSeq) return;
  if (own) rows = rows.filter((row) => String(row.agent_id || '') === String(currentUser.id));
  const norm = (value) => (typeof _normResultKey === 'function' ? _normResultKey(value) : String(value || ''));
  rows = mbResCountRows(rows);
  const list = (defs || []).map((def) => ({
    key: norm(def.key),
    label: typeof mbResultLabel === 'function' ? mbResultLabel(def.key, def.label, def.label_de) : String(def.label || def.key || '').trim(),
    color: typeof _normalizeResultColor === 'function' ? _normalizeResultColor(def.color) : String(def.color || '#64748b'),
  })).filter((def) => def.key);
  const safeColor = (color) => (/^#[0-9a-fA-F]{6}$/.test(String(color || '')) ? color : '#64748b');
  const pieces = list.map((def) => {
    const key = /^[a-z0-9_]*$/i.test(String(def.key || '')) ? String(def.key) : '';
    if (!key) return null;
    const color = safeColor(def.color);
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    const ink = dark && typeof mbTextInk === 'function' ? mbTextInk(color) : (mbChipInk(color) === '#fff' ? color : color.replace(/[0-9a-f]{2}/gi, (pair) => {
      const n = Math.max(0, Math.round(parseInt(pair, 16) * 0.62));
      return n.toString(16).padStart(2, '0');
    }));
    return { key, color, ink, n: rows.filter((row) => norm(row.durum) === key).length, label: def.label };
  }).filter((item) => item && item.key !== 'ai_sales' && item.key !== 'callback');
  const extra = {};
  rows.forEach((row) => {
    const key = norm(row.durum);
    if (!key || norm(key) === 'ai_sales' || norm(key) === 'callback' || pieces.some((item) => item.key === key)) return;
    extra[key] = (extra[key] || 0) + 1;
  });
  Object.keys(extra).sort().forEach((key) => {
    const color = '#64748b';
    const pretty = key === 'onaylandi' ? t('rep.sale_ok') : key.replace(/_/g, ' ').replace(/^./, (ch) => ch.toUpperCase());
    const label = typeof mbResultLabel === 'function' ? mbResultLabel(key, pretty) : pretty;
    const ink = document.documentElement.getAttribute('data-theme') === 'dark' && typeof mbTextInk === 'function' ? mbTextInk(color) : color.replace(/[0-9a-f]{2}/gi, (pair) => {
      const n = Math.max(0, Math.round(parseInt(pair, 16) * 0.62));
      return n.toString(16).padStart(2, '0');
    });
    pieces.push({ key, color, ink, n: extra[key], label });
  });
  window._tbTeamRows = rows;
  window._tbResOwn = own;
  window._tbTeamSample = false;
  const keepOpen = !panel.hidden || host.matches(':hover') || panel.matches(':hover');
  panel.classList.add('is-team');
  panel.innerHTML = pieces.length ? mbTodayTeamPanel(pieces, rows, view, bounds) : '';
  panel.hidden = !keepOpen || !panel.innerHTML;
  if (!panel.hidden) mbPlaceResPanel();
}

async function mbPaintTodayResults() {
  const host = document.getElementById('tb-results');
  const panel = document.getElementById('tb-res-panel');
  if (!host || !currentUser) return;
  if (currentUser.role === 'field_agent') {
    host.hidden = true;
    host.innerHTML = '';
    if (panel) {
      panel.hidden = true;
      panel.innerHTML = '';
    }
    return;
  }
  const own = currentUser.role === 'agent';
  const admin = !own && typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  const selected = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  const fid = selected || currentUser.firm_id;
  const ff = (typeof getFirmFilter === 'function' ? getFirmFilter('&') : '') || '';
  const mine = own && currentUser.id ? `&agent_id=eq.${currentUser.id}` : '';
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const gte = typeof mbInstantGte === 'function' ? mbInstantGte(today) : `${today}T00:00:00`;
  const lte = typeof mbInstantLte === 'function' ? mbInstantLte(today) : `${today}T23:59:59`;
  const defs = fid && typeof loadFirmAppointmentResults === 'function'
    ? await loadFirmAppointmentResults(fid, false).catch(() => window._apptResultsByFirm?.[fid] || [])
    : (typeof defaultAppointmentResults === 'function' ? defaultAppointmentResults() : []);
  const todaySelect = 'id,nachname,durum,agent_id,contact_id,termin_tarih,kayit_tarihi';
  const todayQ = `appointments?select=${todaySelect}&kayit_tarihi=gte.${gte}&kayit_tarihi=lte.${lte}${ff}${mine}&order=kayit_tarihi.desc&limit=400`;
  let rawRows = null;
  try { rawRows = await sb(todayQ); } catch (_) { return; }
  if (!Array.isArray(rawRows)) return;
  const rows = mbResCountRows(rawRows);
  const norm = (value) => (typeof _normResultKey === 'function' ? _normResultKey(value) : String(value || ''));
  const list = (defs || []).map((def) => ({
    key: norm(def.key),
    label: typeof mbResultLabel === 'function' ? mbResultLabel(def.key, def.label, def.label_de) : String(def.label || def.key || '').trim(),
    color: typeof _normalizeResultColor === 'function' ? _normalizeResultColor(def.color) : String(def.color || '#64748b'),
  })).filter((def) => def.key);
  window._tbApptRows = rows;
  window._tbResDefs = list;
  window._tbResOwn = own;
  const countOf = (key) => rows.filter((row) => norm(row.durum) === key).length;
  const safeColor = (color) => (/^#[0-9a-fA-F]{6}$/.test(String(color || '')) ? color : '#64748b');
  const todayLabel = mbChipSay('tb.res.today', 'Bugün');
  const totalLabel = mbChipSay('tb.res.total', 'Toplam');
  const piece = (def) => {
    const key = /^[a-z0-9_]*$/i.test(String(def.key || '')) ? String(def.key) : '';
    if (!key) return '';
    const color = safeColor(def.color);
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    const ink = dark && typeof mbTextInk === 'function' ? mbTextInk(color) : (mbChipInk(color) === '#fff' ? color : color.replace(/[0-9a-f]{2}/gi, (pair) => {
      const n = Math.max(0, Math.round(parseInt(pair, 16) * 0.62));
      return n.toString(16).padStart(2, '0');
    }));
    return { key, color, ink, n: countOf(key), label: def.label };
  };
  const pieces = list.map(piece).filter((item) => item.key && item.key !== 'ai_sales' && item.key !== 'callback');
  const teamPanel = admin || own;
  const rowsHtml = pieces.length && !teamPanel
    ? `<div class="tb-res-head"><span>${mbChipEsc(todayLabel)}</span><b>${rows.length}</b></div><div class="tb-res-list">${pieces.map((item) => `<button type="button" class="tb-res-row" style="--c:${item.color};--ink:${item.ink}" onclick="mbToggleResPop(event,'${item.key}')"><b class="tb-res-num">${item.n}</b><span>${mbChipEsc(item.label)}</span></button>`).join('')}</div>`
    : '';
  const keepOpen = !!(panel && (!panel.hidden || host.matches(':hover') || panel.matches(':hover')));
  if (!pieces.length && !rows.length) {
    host.hidden = true;
    host.innerHTML = '';
    if (panel && !admin) {
      panel.hidden = true;
      panel.innerHTML = '';
    }
    if (typeof mbFitStatus === 'function') mbFitStatus();
    return;
  }
  host.hidden = false;
  host.setAttribute('aria-label', todayLabel);
  const nums = pieces.map((item) => `<button type="button" class="tb-res${item.n ? '' : ' is-zero'}" data-res="${item.key}" aria-label="${mbChipEsc(item.label)}" title="${mbChipEsc(`${todayLabel} · ${item.label}: ${item.n}`)}" style="--c:${item.color};--ink:${item.ink}" onclick="mbToggleResPop(event,'${item.key}')">${item.n}</button>`).join('');
  host.innerHTML = `<span class="tb-today-cycle" id="tb-today-cycle">0</span><button type="button" class="tb-res tb-res-sum" data-res="" aria-label="${mbChipEsc(totalLabel)}" title="${mbChipEsc(`${todayLabel} · ${totalLabel}: ${rows.length}`)}" onclick="mbToggleResPop(event,'')">${rows.length}</button>${nums}`;
  mbSpinCounts();
  if (typeof mbFitStatus === 'function') mbFitStatus();
  if (panel && !teamPanel) {
    panel.classList.remove('is-team');
    panel.innerHTML = rowsHtml;
    panel.hidden = !keepOpen || !rowsHtml;
    if (!panel.hidden) mbPlaceResPanel();
  }
  if (teamPanel) void mbPaintResTeam();
  if (window._tbChip?.kind === 'res') {
    const next = host.querySelector(`[data-res="${window._tbChip.key || ''}"]`);
    if (next) {
      next.classList.add('is-open');
      next.setAttribute('aria-expanded', 'true');
      window._tbChip.anchor = next;
    }
  }
}

document.addEventListener('click', (ev) => {
  const pop = document.getElementById('tb-chip-pop');
  if (!pop || pop.hidden) return;
  if (ev.target.closest && ev.target.closest('#tb-chip-pop, #tb-results, #tb-res-panel, #tb-live-btn')) return;
  mbCloseChipPop();
});

document.addEventListener('mouseover', (ev) => {
  const target = ev.target;
  if (!target || !target.closest) return;
  if (target.closest('#tb-results, #tb-res-panel')) mbShowResPanel();
  else mbScheduleHideResPanel();
  if (target.closest('#tb-live-btn') || (target.closest('#tb-chip-pop') && window._tbChip?.kind === 'live')) mbShowLiveBoard();
  else mbScheduleHideLive();
  if (target.closest('#tb-mesai-btn, #tb-mesai-pop') && typeof opsShowMesaiPop === 'function') opsShowMesaiPop();
  else if (typeof opsScheduleHideMesai === 'function') opsScheduleHideMesai();
  if (target.closest('#aria-live, #aria-pop') && typeof ariaShowPop === 'function') ariaShowPop();
  else if (typeof ariaScheduleHide === 'function') ariaScheduleHide();
  if (target.closest('#pill-camp-btn, #tb-camp-pop') && typeof opsShowCampSummary === 'function') opsShowCampSummary();
  else if (typeof opsScheduleHideCampSummary === 'function') opsScheduleHideCampSummary();
});

function mbBindBarDrag(swipe) {
  if (!swipe || swipe._dragBound) return;
  swipe._dragBound = true;
  let pointer = 0;
  let startX = 0;
  let startLeft = 0;
  let drag = false;
  const can = () => swipe.scrollWidth > swipe.clientWidth + 2;
  swipe.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType !== 'mouse' || ev.button !== 0 || !can()) return;
    pointer = ev.pointerId;
    startX = ev.clientX;
    startLeft = swipe.scrollLeft;
    drag = false;
  });
  swipe.addEventListener('pointermove', (ev) => {
    if (!pointer || ev.pointerId !== pointer) return;
    const dx = ev.clientX - startX;
    if (!drag) {
      if (Math.abs(dx) < 6) return;
      drag = true;
      swipe.classList.add('is-dragging');
      try { swipe.setPointerCapture(pointer); } catch (e) {}
    }
    swipe.scrollLeft = startLeft - dx;
  });
  const end = (ev) => {
    if (!pointer || ev.pointerId !== pointer) return;
    if (drag) {
      swipe.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      }, { capture: true, once: true });
    }
    swipe.classList.remove('is-dragging');
    pointer = 0;
    drag = false;
  };
  swipe.addEventListener('pointerup', end);
  swipe.addEventListener('pointercancel', end);
  swipe.addEventListener('wheel', (ev) => {
    if (!can() || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
    swipe.scrollLeft += ev.deltaY;
    ev.preventDefault();
  }, { passive: false });
}

function mbFitResultZeros() {
  const host = document.getElementById('tb-results');
  const swipe = document.getElementById('tb-swipe');
  if (!host || host.hidden) return;
  const zeros = [...host.querySelectorAll('.tb-res.is-zero')];
  zeros.forEach((el) => { el.hidden = false; });
  if (!zeros.length || !swipe || mbNarrowBar()) return;
  const prev = swipe.style.justifyContent;
  swipe.style.justifyContent = 'flex-start';
  if (swipe.scrollWidth > swipe.clientWidth + 2) zeros.forEach((el) => { el.hidden = true; });
  swipe.style.justifyContent = prev;
}

function mbPackBar() {
  const swipe = document.getElementById('tb-swipe');
  if (!swipe) return;
  if (mbNarrowBar()) {
    swipe.style.justifyContent = '';
    swipe.classList.remove('is-overflow', 'is-fade-left', 'is-fade-right');
    return;
  }
  swipe.style.justifyContent = 'flex-start';
  const room = swipe.scrollWidth - swipe.clientWidth;
  const overflow = room > 2;
  swipe.style.justifyContent = overflow ? 'flex-start' : 'flex-end';
  swipe.classList.toggle('is-overflow', overflow);
  swipe.classList.toggle('is-fade-left', overflow && swipe.scrollLeft > 2);
  swipe.classList.toggle('is-fade-right', overflow && swipe.scrollLeft < room - 2);
}

function mbNarrowBar() {
  return window.matchMedia('(max-width: 480px)').matches;
}

function mbSwipeSync() {
  const root = document.getElementById('tb-swipe');
  const dots = document.getElementById('tb-swipe-dots');
  if (!root || !dots) return;
  if (!mbNarrowBar()) {
    if (dots.childElementCount) dots.replaceChildren();
    dots.style.width = '';
    return;
  }
  const slides = [...root.querySelectorAll('.tb-slide')]
    .filter((el) => el.offsetWidth > 8 && el.offsetHeight > 8)
    .sort((a, b) => a.offsetLeft - b.offsetLeft);
  if (slides.length < 2) {
    if (dots.childElementCount) dots.replaceChildren();
    dots.style.width = '';
    return;
  }
  dots.style.width = root.clientWidth + 'px';
  if (!root._swiped && root.scrollLeft > 1) {
    root._swipeHold = (root._swipeHold || 0) + 1;
    root.scrollLeft = 0;
    setTimeout(() => { root._swipeHold = Math.max(0, (root._swipeHold || 1) - 1); }, 80);
  }
  if (dots.childElementCount !== slides.length) {
    dots.replaceChildren(...slides.map(() => document.createElement('i')));
  }
  if (!slides.length) return;
  const mid = root.scrollLeft + root.clientWidth / 2;
  let best = 0;
  let bestDist = Infinity;
  slides.forEach((el, i) => {
    const dist = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
    if (dist < bestDist) { bestDist = dist; best = i; }
  });
  [...dots.children].forEach((dot, i) => {
    const on = i === best;
    if (dot.classList.contains('is-on') !== on) dot.classList.toggle('is-on', on);
  });
}

function mbBarCrowded(bar) {
  const br = bar.getBoundingClientRect();
  const mid = (br.top + br.bottom) / 2;
    const boxes = [...bar.querySelectorAll('.tb-hamburger, .tb-logo, #tb-pills-wrap button, #tb-right button, #tb-pin button')]
    .filter((el) => {
      if (el.hidden || getComputedStyle(el).display === 'none') return false;
      const r = el.getBoundingClientRect();
      return r.width > 8 && r.height > 8 && r.top <= mid && r.bottom >= mid;
    })
    .map((el) => el.getBoundingClientRect())
    .sort((a, b) => a.left - b.left);
  if (boxes.some((r) => r.left < br.left - 1 || r.right > br.right + 1)) return true;
  for (let i = 1; i < boxes.length; i++) {
    if (boxes[i].left < boxes[i - 1].right - 2) return true;
  }
  return false;
}

function mbPlaceMascotChip() {
  const slide = document.getElementById('aria-live')?.closest('.tb-slide');
  const wrap = document.getElementById('tb-pills-wrap');
  if (!slide || !wrap) return;
  if (slide.parentElement !== wrap || wrap.firstElementChild !== slide) {
    wrap.insertBefore(slide, wrap.firstChild);
  }
}

function mbFitStatus() {
  const wrap = document.getElementById('tb-pills-wrap');
  const bar = document.getElementById('topbar');
  if (!wrap || !bar || wrap._fitLock) return;
  wrap._fitLock = true;
  wrap.classList.remove('is-today-open', 'is-mesai-open', 'is-live-letter');
  bar.classList.remove('is-tb-tight');
  mbPlaceMascotChip();
  mbFitResultZeros();
  if (mbNarrowBar()) {
    wrap.classList.add('is-today-open');
    wrap._fitLock = false;
    const swipe = document.getElementById('tb-swipe');
    if (swipe && !swipe._swipeReady) {
      swipe._swipeReady = true;
      swipe.scrollLeft = 0;
    }
    mbSwipeSync();
    if (typeof opsFitMesaiMarquee === 'function') opsFitMesaiMarquee();
    return;
  }
  wrap.classList.add('is-today-open');
  wrap._fitLock = false;
  mbPackBar();
  mbSwipeSync();
  if (typeof opsFitMesaiMarquee === 'function') opsFitMesaiMarquee();
}

setInterval(mbSpinCounts, 1400);
{
  const bar = document.getElementById('topbar');
  const swipe = document.getElementById('tb-swipe');
  if (bar && window.ResizeObserver) new ResizeObserver(() => mbFitStatus()).observe(bar);
  if (swipe && !swipe._swipeBound) {
    swipe._swipeBound = true;
    mbBindBarDrag(swipe);
    swipe.addEventListener('scroll', () => {
      if (swipe._swipeHold) {
        mbSwipeSync();
        return;
      }
      if (swipe.scrollLeft > 1) swipe._swiped = true;
      mbSwipeSync();
      mbPackBar();
    }, { passive: true });
    if (window.MutationObserver) {
      new MutationObserver(() => {
        if (swipe._swipeRa) return;
        swipe._swipeRa = requestAnimationFrame(() => {
          swipe._swipeRa = 0;
          mbSwipeSync();
        });
      }).observe(swipe, { attributes: true, subtree: true, attributeFilter: ['style', 'hidden', 'class'] });
    }
  }
  mbFitStatus();
}

function _dashCanUseAgentFilter() {
  return mbIsFirmAdmin();
}

function _dashLogFilter() {
  const ff = getFirmFilter('&') || '';
  const role = currentUser?.role || '';
  const onlySelf = role === 'agent';
  let agentQ = '';
  if (onlySelf) {
    agentQ = `&agent_id=eq.${currentUser.id}`;
  } else if (_dashCanUseAgentFilter()) {
    const sel = document.getElementById('dash-agent-f');
    const aid = sel && !sel.disabled ? String(sel.value || '').trim() : '';
    if (aid) agentQ = `&agent_id=eq.${aid}`;
  }
  return { ff, agentQ, onlySelf, isAdmin: mbIsFirmAdmin(role) };
}

window._dashRange = window._dashRange || 'today';

function setDashRange(r) {
  mbCommitReportRange({ mode: r });
  loadDashboard();
}

let _mbRangeApplying = false;

function mbReadReportRange() {
  try {
    const raw = JSON.parse(localStorage.getItem('mb_report_range') || 'null');
    if (!raw || typeof raw !== 'object') return null;
    const mode = String(raw.mode || '');
    if (!['today', 'week', 'month', 'year', 'all', 'custom'].includes(mode)) return null;
    return { mode, from: String(raw.from || ''), to: String(raw.to || '') };
  } catch (e) {
    return null;
  }
}

function mbEntryReportRange() {
  const rec = mbReadReportRange();
  if (!rec || rec.mode === 'year') return { mode: 'month' };
  return rec;
}

function mbReportToday() {
  return typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().split('T')[0];
}

function mbReportBounds(mode, from, to) {
  const today = mbReportToday();
  if (mode === 'today') return { from: today, to: today };
  if (mode === 'week') {
    const start = typeof statsMonday === 'function' ? statsMonday(today) : today;
    const end = typeof mbShiftDate === 'function' ? mbShiftDate(start, 6) : today;
    return { from: start, to: end };
  }
  if (mode === 'month') return { from: `${String(today).slice(0, 8)}01`, to: today };
  if (mode === 'year') return { from: `${String(today).slice(0, 4)}-01-01`, to: today };
  if (mode === 'all') return { from: '2000-01-01', to: today };
  const a = String(from || '');
  const b = String(to || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

function mbPaintReportRange(rec) {
  if (!rec || _mbRangeApplying) return;
  _mbRangeApplying = true;
  try {
    const mode = rec.mode;
    const bounds = mbReportBounds(mode, rec.from, rec.to);
    if (['today', 'week', 'month', 'all'].includes(mode)) {
      window._dashRange = mode;
      document.querySelectorAll('.dash-range-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.dashRange === mode);
      });
    }
    const stats = document.getElementById('stats-date-f');
    if (stats && [...stats.options].some((o) => o.value === mode)) stats.value = mode;
    if (typeof toggleCustomDateRange === 'function') toggleCustomDateRange();
    if (mode === 'custom' && bounds) {
      const sf = document.getElementById('stats-date-from');
      const st = document.getElementById('stats-date-to');
      if (sf) sf.value = bounds.from;
      if (st) st.value = bounds.to;
    }
    if (bounds && mode !== 'all') {
      const ef = document.getElementById('et-date-from');
      const et = document.getElementById('et-date-to');
      if (ef) ef.value = bounds.from;
      if (et) et.value = bounds.to;
    }
  } finally {
    _mbRangeApplying = false;
  }
}

function mbCommitReportRange(rec) {
  if (_mbRangeApplying) return;
  const mode = String(rec?.mode || 'today');
  const bounds = mbReportBounds(mode, rec?.from, rec?.to) || { from: '', to: '' };
  const next = { mode, from: bounds.from, to: bounds.to };
  try { localStorage.setItem('mb_report_range', JSON.stringify(next)); } catch (e) {}
  mbPaintReportRange(next);
}

function mbStatsRangeChanged() {
  if (_mbRangeApplying) return;
  const mode = document.getElementById('stats-date-f')?.value || 'today';
  if (mode === 'custom') {
    mbCommitReportRange({
      mode,
      from: document.getElementById('stats-date-from')?.value,
      to: document.getElementById('stats-date-to')?.value,
    });
  } else mbCommitReportRange({ mode });
  if (typeof toggleCustomDateRange === 'function') toggleCustomDateRange();
  if (typeof loadStats === 'function') loadStats();
}

function mbCallHistRangeChanged(ev) {
  if (_mbRangeApplying) return;
  const sel = document.getElementById('ch-date-f');
  const fromEl = document.getElementById('ch-date-from');
  const toEl = document.getElementById('ch-date-to');
  if (ev && (ev.target === fromEl || ev.target === toEl) && sel) sel.value = 'custom';
  if (typeof toggleCallHistoryRange === 'function') toggleCallHistoryRange();
  if (typeof loadCallHistory === 'function') loadCallHistory();
}

function mbExportRangeChanged() {
  if (_mbRangeApplying) return;
  mbCommitReportRange({
    mode: 'custom',
    from: document.getElementById('et-date-from')?.value,
    to: document.getElementById('et-date-to')?.value,
  });
  if (typeof etReload === 'function') etReload();
}

function _dashGetRange() {
  return window._dashRange || 'today';
}

function _dashDateBounds() {
  const range = _dashGetRange();
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().split('T')[0];
  if (range === 'today') return { from: today, to: today, range };
  if (range === 'week') {
    const from = typeof mbShiftDate === 'function' ? mbShiftDate(today, -6) : today;
    return { from, to: today, range };
  }
  if (range === 'month') {
    const from = `${String(today).slice(0, 8)}01`;
    return { from, to: today, range };
  }
  return { from: '2000-01-01', to: today, range };
}

function _eachDayInRange(fromStr, toStr) {
  const out = [];
  let cur = String(fromStr || '');
  let guard = 0;
  while (cur && cur <= String(toStr || '') && guard < 4000) {
    out.push(cur);
    cur = typeof mbShiftDate === 'function' ? mbShiftDate(cur, 1) : cur;
    if (typeof mbShiftDate !== 'function') break;
    guard++;
  }
  return out;
}

function _monthKeysLastN(n) {
  const out = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString(mbLocale(), { month: 'short', year: '2-digit' });
    out.push({ key, label });
  }
  return out;
}

function _logDayKey(log) {
  if (typeof mbBerlinDay === 'function') return mbBerlinDay(log.started_at);
  return String(log.started_at || '').slice(0, 10);
}

function _logMonthKey(log) {
  const day = _logDayKey(log);
  return day.length >= 7 ? day.slice(0, 7) : '';
}

function mbRepaintDashLang() {
  const de = currentLang === 'de';
  const range = document.querySelector('.dash-range-btn.active')?.getAttribute('data-dash-range') || 'today';
  if (typeof _dashUpdateStatLabels === 'function') _dashUpdateStatLabels(range);
  if (typeof _dashUpdateCardTitles === 'function') _dashUpdateCardTitles(range);
  const date = document.getElementById('dash-date');
  if (date && typeof mbLocale === 'function') {
    date.textContent = new Date().toLocaleDateString(mbLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
  const appt = document.getElementById('d-appt-m');
  if (appt) {
    const raw = String(appt.textContent || '');
    const hit = raw.match(/([\d.]+)\s*%|%\s*([\d.]+)/);
    const n = hit ? (hit[1] || hit[2]) : '0';
    appt.textContent = de ? `${n}% Quote` : `%${n} dönüşüm`;
  }
  const talk = document.getElementById('d-talk');
  if (talk) {
    const n = (String(talk.textContent || '').match(/(\d+)/) || [])[1] || '0';
    talk.textContent = de ? `${n} Min` : `${n}dk`;
  }
  const avg = document.getElementById('d-avg');
  if (avg) {
    const n = (String(avg.textContent || '').match(/(\d+)/) || [])[1] || '0';
    avg.textContent = de ? `Ø ${n}s/Anruf` : `ort. ${n}sn/çağrı`;
  }
  if (typeof _paintDashLive === 'function') _paintDashLive();
}

function _dashUpdateStatLabels(rangeKey) {
  const isTr = currentLang === 'tr';
  const calls = document.getElementById('stat-lbl-calls');
  const costM = document.getElementById('d-cost-m');
  if (calls) {
    if (isTr) {
      calls.textContent =
        rangeKey === 'today'
          ? 'Bugünkü aramalar'
          : rangeKey === 'week'
            ? 'Bu haftanın aramaları'
            : rangeKey === 'month'
              ? 'Bu ayın aramaları'
              : 'Tüm zamanların aramaları';
    } else {
      calls.textContent =
        rangeKey === 'today'
          ? 'Heutige Anrufe'
          : rangeKey === 'week'
            ? 'Anrufe (Woche)'
            : rangeKey === 'month'
              ? 'Anrufe (Monat)'
              : 'Anrufe (gesamt)';
    }
  }
  if (costM) {
    costM.textContent = isTr ? (rangeKey === 'today' ? 'bugün' : 'seçili aralık') : rangeKey === 'today' ? 'heute' : 'Zeitraum';
  }
}

function _dashUpdateCardTitles(rangeKey) {
  const isTr = currentLang === 'tr';
  const hourlyTitle = document.getElementById('dash-hourly-title');
  const hourlySub = document.getElementById('dash-hourly-sub');
  const outTitle = document.getElementById('dash-outcome-title');
  const outSub = document.getElementById('dash-outcome-sub');
  const trendTitle = document.getElementById('dash-trend-title');
  const trendSub = document.getElementById('dash-chart-sub');
  if (hourlyTitle && hourlySub) {
    if (rangeKey === 'today') {
      hourlyTitle.textContent = isTr ? 'Bugün — saatlik analiz' : 'Heute — Stundenanalyse';
      hourlySub.textContent = isTr ? 'Çağrı hacmi ve randevu (saat başı)' : 'Anrufvolumen und Termine pro Stunde';
    } else if (rangeKey === 'week') {
      hourlyTitle.textContent = isTr ? 'Bu hafta — günlük analiz' : 'Diese Woche — Tagesanalyse';
      hourlySub.textContent = isTr ? 'Günlük çağrı ve randevu' : 'Anrufe und Termine pro Tag';
    } else if (rangeKey === 'month') {
      hourlyTitle.textContent = isTr ? 'Bu ay — günlük analiz' : 'Dieser Monat — Tagesanalyse';
      hourlySub.textContent = isTr ? 'Günlük çağrı ve randevu' : 'Anrufe und Termine pro Tag';
    } else {
      hourlyTitle.textContent = isTr ? 'Son 24 ay — aylık analiz' : 'Letzte 24 Monate';
      hourlySub.textContent = isTr ? 'Aylık çağrı ve randevu' : 'Monatliche Anrufe und Termine';
    }
  }
  if (outTitle && outSub) {
    outTitle.textContent = isTr ? 'Randevu sonuçları' : 'Termin-Ergebnisse';
    outSub.textContent = isTr ? 'Randevu durumları (randevu tarihine göre)' : 'Terminstatus nach Terminzeit';
  }
  if (trendTitle && trendSub) {
    if (rangeKey === 'today') {
      trendTitle.textContent = isTr ? 'Bugün — kümülatif çağrı' : 'Heute — kumulativ';
      trendSub.textContent = isTr ? 'Gün içi birikimli çağrı sayısı' : 'Kumulative Anrufe';
    } else if (rangeKey === 'all') {
      trendTitle.textContent = isTr ? 'Son 24 ay — çağrı trendi' : 'Trend (24 Monate)';
      trendSub.textContent = isTr ? 'Aylık toplam çağrı' : 'Monatliche Anrufe';
    } else {
      trendTitle.textContent = isTr ? 'Çağrı trendi' : 'Anruf-Trend';
      trendSub.textContent = isTr ? 'Günlük toplam çağrı' : 'Anrufe pro Tag';
    }
  }
}

function mbEmptyCallPack() {
  return { n: 0, termin: 0, callback: 0, machine: 0, negative: 0, no_answer: 0, cost: 0, ai_cost: 0, talk: 0, buckets: [], agents: [], camps: [], wins: [] };
}

function mbUnpackCallPack(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) return mbUnpackCallPack(raw[0]);
  if (raw.mb_dash_call_pack) return raw.mb_dash_call_pack;
  if (raw.n != null || raw.buckets || raw.talk != null) return raw;
  return null;
}

async function mbFetchDashCallPack(from, to, ff, agentQ, rangeKey, terminOnly, opts) {
  const bound = (value, end) => {
    const s = String(value || '');
    if (s.includes('T')) return s;
    if (end) return typeof mbInstantLte === 'function' ? mbInstantLte(s) : `${s}T23:59:59`;
    return typeof mbInstantGte === 'function' ? mbInstantGte(s) : `${s}T00:00:00`;
  };
  const gte = bound(from, false);
  const lte = bound(to, true);
  let firm = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  if (!firm) {
    const hit = String(ff || '').match(/firm_id=eq\.([0-9a-f-]{36})/i);
    if (hit) firm = hit[1];
  }
  const agentHit = String(agentQ || '').match(/agent_id=eq\.([0-9a-f-]{36})/i);
  const grain = rangeKey === 'today' ? 'hour' : rangeKey === 'all' ? 'month' : (rangeKey === 'none' ? 'none' : 'day');
  const detail = !(opts && opts.detail === false);
  const ai = !!(opts && opts.ai);
  try {
    const raw = await sb('rpc/mb_dash_call_pack', {
      method: 'POST',
      body: JSON.stringify({
        p_from: gte,
        p_to: lte,
        p_firm: firm || null,
        p_agent: agentHit ? agentHit[1] : null,
        p_grain: grain,
        p_termin_only: !!terminOnly,
        p_ai: ai,
        p_detail: detail,
      }),
    });
    return mbUnpackCallPack(raw) || mbEmptyCallPack();
  } catch (e) {
    console.warn('dash pack', e);
    return mbEmptyCallPack();
  }
}

function mbDashChartRows(pack) {
  const map = {};
  (pack?.buckets || []).forEach((row) => {
    const key = String(row?.k ?? '');
    if (!key) return;
    map[key] = { bucket: key, n: Number(row.n) || 0, termin: Number(row.termin) || 0, wins: 0 };
  });
  (pack?.wins || []).forEach((row) => {
    const key = String(row?.k ?? '');
    if (!key) return;
    if (!map[key]) map[key] = { bucket: key, n: 0, termin: 0, wins: 0 };
    map[key].wins = Number(row.n) || 0;
  });
  return Object.values(map);
}

async function mbFetchAgentBoardCounts(from, to, ff) {
  const gte = typeof mbInstantGte === 'function' ? mbInstantGte(from) : `${from}T00:00:00`;
  const lte = typeof mbInstantLte === 'function' ? mbInstantLte(to) : `${to}T23:59:59`;
  let firm = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  if (!firm) {
    const hit = String(ff || '').match(/firm_id=eq\.([0-9a-f-]{36})/i);
    if (hit) firm = hit[1];
  }
  try {
    const rows = await sb('rpc/mb_dash_agent_board', {
      method: 'POST',
      body: JSON.stringify({ p_from: gte, p_to: lte, p_firm: firm || null }),
    });
    if (Array.isArray(rows)) return rows;
  } catch (e) {
    console.warn('board', e);
  }
  return [];
}

async function fetchDashAppointmentsInRange(from, to, ff, agentQ) {
  const gte = typeof mbInstantGte === 'function' ? mbInstantGte(from) : `${from}T00:00:00`;
  const lte = typeof mbInstantLte === 'function' ? mbInstantLte(to) : `${to}T23:59:59`;
  let q = `appointments?select=id,durum,termin_tarih,agent_id&termin_tarih=gte.${encodeURIComponent(gte)}&termin_tarih=lte.${encodeURIComponent(lte)}&durum=not.in.(ai_sales,callback)&order=termin_tarih.asc,id.asc`;
  if (ff) q += ff;
  if (agentQ) q += agentQ;
  try {
    return (await mbFetchAll(q)) || [];
  } catch (e) {
    console.error(e);
    return [];
  }
}

function mbWatchAgentId() {
  const id = String(window._mbWatchAgent || '').trim();
  return /^[0-9a-f-]{36}$/i.test(id) ? id : '';
}

function mbPickWatchAgent(id) {
  const aid = /^[0-9a-f-]{36}$/i.test(String(id || '')) ? String(id) : '';
  window._mbWatchAgent = aid;
  ['dash-agent-f', 'perf-agent-f'].forEach((elId) => {
    const sel = document.getElementById(elId);
    if (!sel) return;
    sel.value = [...sel.options].some((opt) => opt.value === aid) ? aid : '';
  });
  const perf = document.getElementById('page-performansim');
  if (perf && perf.classList.contains('active') && typeof loadPerformansimPage === 'function') {
    loadPerformansimPage();
    return;
  }
  if (typeof loadDashboard === 'function') loadDashboard();
}

function mbAgentBoardHtml(rows, selectedId) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const esc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cols = [
    { key: 'basarili', tr: 'Başarılı', de: 'Erfolgreich', color: '#16a34a' },
    { key: 'qc_bekleniyor', tr: 'QC', de: 'QC', color: '#2563eb' },
    { key: 'beklemede', tr: 'Beklemede', de: 'Wartend', color: '#d97706' },
    { key: 'ulasilamadi', tr: 'Ulaşılamadı', de: 'Nicht erreicht', color: '#64748b' },
    { key: 'basarisiz', tr: 'Başarısız', de: 'Nicht erfolgreich', color: '#dc2626' },
  ];
  const extra = [
    { key: 'iptal', tr: 'İptal', de: 'Storniert', color: '#b91c1c' },
    { key: 'other', tr: 'Diğer', de: 'Sonstige', color: '#94a3b8' },
  ];
  const names = window._dashAgentNames || {};
  const bag = {};
  (rows || []).forEach((row) => {
    const id = String(row?.agent_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return;
    const add = row && row.n != null ? Math.max(0, Number(row.n) || 0) : 1;
    if (!add) return;
    if (!bag[id]) bag[id] = { basarili: 0, qc_bekleniyor: 0, beklemede: 0, ulasilamadi: 0, basarisiz: 0, iptal: 0, other: 0 };
    const key = typeof _dashDurBucket === 'function' ? _dashDurBucket(row.durum) : '';
    if (Object.prototype.hasOwnProperty.call(bag[id], key)) bag[id][key] += add;
    else bag[id].other += add;
  });
  const shownExtra = extra.filter((col) => Object.values(bag).some((item) => item[col.key] > 0));
  const spec = cols.concat(shownExtra);
  const blank = () => ({ basarili: 0, qc_bekleniyor: 0, beklemede: 0, ulasilamadi: 0, basarisiz: 0, iptal: 0, other: 0 });
  const sel = /^[0-9a-f-]{36}$/i.test(String(selectedId || '')) ? String(selectedId) : '';
  const list = Object.keys(bag).map((id) => {
    const item = bag[id];
    const total = spec.reduce((sum, col) => sum + (item[col.key] || 0), 0);
    return { id, name: names[id] || id.slice(0, 8), total, item };
  }).filter((row) => row.total > 0 || row.id === sel);
  if (sel && !list.some((row) => row.id === sel)) {
    list.push({ id: sel, name: names[sel] || sel.slice(0, 8), total: 0, item: blank() });
  }
  list.sort((a, b) => b.total - a.total || (b.item.basarili || 0) - (a.item.basarili || 0) || a.name.localeCompare(b.name, de ? 'de' : 'tr'));
  const sums = {};
  spec.forEach((col) => { sums[col.key] = list.reduce((sum, row) => sum + (row.item[col.key] || 0), 0); });
  const sumAll = list.reduce((sum, row) => sum + row.total, 0);
  const legend = spec.map((col) => `<span><i style="background:${col.color}"></i>${esc(de ? col.de : col.tr)}</span>`).join('');
  const head = spec.map((col) => `<th title="${esc(de ? col.de : col.tr)}"><i style="background:${col.color}"></i><span class="abl">${esc(de ? col.de : col.tr)}</span></th>`).join('');
  const body = list.length ? list.map((row) => {
    const cells = spec.map((col) => {
      const n = row.item[col.key] || 0;
      return `<td class="${n ? '' : 'is-zero'}" style="${n ? `color:${typeof mbTextInk === 'function' ? mbTextInk(col.color) : col.color}` : ''}">${n}</td>`;
    }).join('');
    const initial = esc(String(row.name || '?').trim().charAt(0).toUpperCase() || '?');
    return `<tr class="${row.id === sel ? 'is-on' : ''}" onclick="mbPickWatchAgent('${row.id}')"><td><span class="agent-board-who"><b class="agent-board-av">${initial}</b><span>${esc(row.name)}</span></span></td>${cells}<td class="is-sum">${row.total}</td></tr>`;
  }).join('') : `<tr><td class="agent-board-empty" colspan="${spec.length + 2}">${de ? 'Keine Termine in diesem Zeitraum' : 'Bu aralıkta randevu yok'}</td></tr>`;
  const foot = list.length ? `<tfoot><tr><td>${de ? 'Gesamt' : 'Toplam'}</td>${spec.map((col) => `<td style="color:${typeof mbTextInk === 'function' ? mbTextInk(col.color) : col.color}">${sums[col.key] || 0}</td>`).join('')}<td class="is-sum">${sumAll}</td></tr></tfoot>` : '';
  return `<section class="agent-board">
<div class="agent-board-head">
<div><div class="agent-board-title">${de ? 'Mitarbeiter' : 'Temsilciler'}</div><div class="agent-board-sub">${de ? 'Termine nach Status' : 'Randevu durumuna göre'}</div></div>
<button type="button" class="agent-board-all${sel ? '' : ' is-on'}" onclick="mbPickWatchAgent('')">${de ? 'Alle' : 'Tümü'}</button>
</div>
<div class="agent-board-legend">${legend}</div>
<div class="agent-board-scroll"><table>
<thead><tr><th>${de ? 'Mitarbeiter' : 'Temsilci'}</th>${head}<th>${de ? 'Gesamt' : 'Toplam'}</th></tr></thead>
<tbody>${body}</tbody>${foot}
</table></div></section>`;
}

function renderDashAgentBoard(rows) {
  const host = document.getElementById('dash-agent-board');
  if (!host) return;
  const noFirm = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin() && !(typeof getActiveFirmId === 'function' && getActiveFirmId());
  const show = _dashCanUseAgentFilter() && !noFirm && (typeof mbDashRole !== 'function' || mbDashRole() !== 'field');
  if (!show) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  host.hidden = false;
  host.innerHTML = mbAgentBoardHtml(rows, mbWatchAgentId());
}

function _dashPaintAgentOptions(sel, users, prev) {
  if (!sel) return;
  const all = typeof t === 'function' ? t('ui.all_agents') : 'Tüm temsilciler';
  const esc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  sel.innerHTML = `<option value="">${all}</option>` + (users || []).map((user) => {
    const name = esc(user.name || String(user.id || '').slice(0, 8));
    return `<option value="${user.id}">${name}</option>`;
  }).join('');
  if (prev && [...sel.options].some((opt) => opt.value === prev)) sel.value = prev;
  else if (prev && window._dashAgentNames?.[prev]) {
    const opt = document.createElement('option');
    opt.value = prev;
    opt.textContent = window._dashAgentNames[prev];
    sel.appendChild(opt);
    sel.value = prev;
  } else sel.value = '';
}

async function populateDashAgentSelect() {
  const wrap = document.getElementById('dash-agent-wrap');
  const perfWrap = document.getElementById('perf-agent-wrap');
  const sel = document.getElementById('dash-agent-f');
  const perfSel = document.getElementById('perf-agent-f');
  if (!_dashCanUseAgentFilter()) {
    if (wrap) wrap.style.display = 'none';
    if (perfWrap) perfWrap.style.display = 'none';
    window._mbWatchAgent = '';
    return;
  }
  if (wrap) wrap.style.display = 'flex';
  if (perfWrap) perfWrap.style.display = 'flex';
  if (mbIsSuperAdmin() && !getActiveFirmId()) {
    _dashPaintAgentOptions(sel, [], '');
    _dashPaintAgentOptions(perfSel, [], '');
    window._mbWatchAgent = '';
    return;
  }
  const fid = getActiveFirmId() || currentUser.firm_id;
  if (!fid) {
    _dashPaintAgentOptions(sel, [], '');
    _dashPaintAgentOptions(perfSel, [], '');
    window._mbWatchAgent = '';
    return;
  }
  try {
    const users = await sb(`users?firm_id=eq.${fid}&select=id,name,role,is_active&order=name.asc`) || [];
    window._dashAgentNames = {};
    users.forEach((user) => { if (user?.id) window._dashAgentNames[user.id] = user.name || ''; });
    const agents = users
      .filter((user) => String(user.role || '') === 'agent')
      .sort((a, b) => Number(a.is_active === false) - Number(b.is_active === false) || String(a.name || '').localeCompare(String(b.name || ''), 'tr'));
    const sig = agents.map((user) => `${user.id}:${user.is_active === false ? 0 : 1}:${user.name || ''}`).join('\n');
    const prev = mbWatchAgentId();
    if (sel?.dataset.agentSig !== sig || perfSel?.dataset.agentSig !== sig) {
      _dashPaintAgentOptions(sel, agents, prev);
      _dashPaintAgentOptions(perfSel, agents, prev);
      if (sel) sel.dataset.agentSig = sig;
      if (perfSel) perfSel.dataset.agentSig = sig;
    }
    window._mbWatchAgent = sel?.value || perfSel?.value || '';
  } catch (e) {
    console.error(e);
  }
}

function _isTerminOutcome(o) {
  return o === 'appointment' || o === 'appointment_done';
}

function _dashCssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function _dashChartFresh(chart, sig) {
  return !!(chart && chart.$mbSig === sig && chart.canvas && chart.canvas.isConnected);
}

function _dashMarkChart(chart, sig) {
  if (chart) chart.$mbSig = sig;
}

function renderDashChart7d(logsByDay, labels, opts) {
  const canvas = document.getElementById('dash-chart-7d');
  if (!canvas || typeof Chart === 'undefined') return;
  const sig = `7|${opts?.datasetLabel || ''}|${(labels || []).join('\u001f')}|${(logsByDay || []).join(',')}`;
  if (_dashChartFresh(window._dashChart7d, sig)) return;
  const accent = _dashCssVar('--accent', '#2563eb');
  const border = _dashCssVar('--border', '#e2e8f0');
  if (window._dashChart7d) { window._dashChart7d.destroy(); window._dashChart7d = null; }
  window._dashChart7d = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: opts?.datasetLabel || t('dash.chart_calls'),
        data: logsByDay,
        borderColor: accent,
        backgroundColor: accent.length === 7 ? accent + '22' : 'rgba(37,99,235,0.12)',
        fill: opts?.fill !== false,
        tension: 0.35,
        pointRadius: labels.length <= 2 ? 5 : 3
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: !!opts?.showLegend } },
      scales: {
        x: {
          grid: { color: border },
          ticks: { font: { size: 11 }, maxRotation: 45, autoSkip: true, maxTicksLimit: opts?.maxTicksLimit || 14 }
        },
        y: { beginAtZero: true, grid: { color: border }, ticks: { font: { size: 11 } } }
      }
    }
  });
  _dashMarkChart(window._dashChart7d, sig);
}

/** Bugün — saatlik: çubuk = toplam çağrı, çizgi = termin */
function renderDashHourlyMixed(logs) {
  const canvas = document.getElementById('dash-chart-hourly');
  if (!canvas || typeof Chart === 'undefined') return;
  const hourly = Array(24).fill(0);
  const hourlyTermin = Array(24).fill(0);
  (logs || []).forEach(l => {
    if (l && l.bucket != null && l.n != null) {
      const h = Number(l.bucket);
      if (h < 0 || h > 23) return;
      hourly[h] += Number(l.n) || 0;
      hourlyTermin[h] += Number(l.termin) || 0;
      return;
    }
    if (!l.started_at) return;
    const h = typeof mbBerlinHour === 'function' ? mbBerlinHour(l.started_at) : new Date(l.started_at).getHours();
    if (h < 0 || h > 23) return;
    hourly[h]++;
    if (_isTerminOutcome(l.outcome)) hourlyTermin[h]++;
  });
  const labels = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0') + ':00');
  const sig = `h|${hourly.join(',')}|${hourlyTermin.join(',')}`;
  if (_dashChartFresh(window._dashChartHourly, sig)) return;
  const accent = _dashCssVar('--accent', '#2563eb');
  const green = _dashCssVar('--green', '#16a34a');
  const border = _dashCssVar('--border', '#e2e8f0');
  if (window._dashChartHourly) { window._dashChartHourly.destroy(); window._dashChartHourly = null; }
  window._dashChartHourly = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: t('dash.chart_calls'),
          data: hourly,
          backgroundColor: accent.length === 7 ? accent + '33' : 'rgba(37,99,235,0.2)',
          borderColor: accent,
          borderWidth: 1,
          order: 2,
          borderRadius: 4
        },
        {
          type: 'line',
          label: t('dash.chart_termin'),
          data: hourlyTermin,
          borderColor: green,
          backgroundColor: 'transparent',
          borderWidth: 2,
          tension: 0.25,
          pointRadius: 2,
          pointHoverRadius: 4,
          order: 1,
          yAxisID: 'y'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            afterLabel(ctx) {
              if (ctx.datasetIndex !== 0) return '';
              const tot = hourly[ctx.dataIndex] || 0;
              const te = hourlyTermin[ctx.dataIndex] || 0;
              if (!tot) return '';
              return tReplace('dash.chart_tooltip', { p: ((te / tot) * 100).toFixed(0) });
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 12, font: { size: 10 } }
        },
        y: {
          beginAtZero: true,
          grid: { color: border },
          ticks: { stepSize: 1, font: { size: 11 } }
        }
      }
    }
  });
  _dashMarkChart(window._dashChartHourly, sig);
}

/** Hafta/ay/24 ay — günlük veya aylık çubuk + termin çizgisi */
function renderDashPeriodMixed(logs, rangeKey, from, to) {
  const canvas = document.getElementById('dash-chart-hourly');
  if (!canvas || typeof Chart === 'undefined') return;
  const accent = _dashCssVar('--accent', '#2563eb');
  const green = _dashCssVar('--green', '#16a34a');
  const border = _dashCssVar('--border', '#e2e8f0');
  let labels = [];
  let bar = [];
  let line = [];
  if (rangeKey === 'all') {
    const months = _monthKeysLastN(24);
    const keys = months.map(m => m.key);
    labels = months.map(m => m.label);
    bar = Array(keys.length).fill(0);
    line = Array(keys.length).fill(0);
    (logs || []).forEach(l => {
      const mk = l && l.bucket != null ? String(l.bucket) : _logMonthKey(l);
      const ix = keys.indexOf(mk);
      if (ix < 0) return;
      const add = l && l.n != null ? Number(l.n) || 0 : 1;
      bar[ix] += add;
      line[ix] += l && l.termin != null ? Number(l.termin) || 0 : (_isTerminOutcome(l.outcome) ? add : 0);
    });
  } else {
    const days = _eachDayInRange(from, to);
    labels = days.map(d => {
      const dt = new Date(d + 'T12:00:00');
      return dt.toLocaleDateString(mbLocale(), { weekday: 'short', day: 'numeric' });
    });
    const ix = new Map(days.map((d, i) => [d, i]));
    bar = Array(days.length).fill(0);
    line = Array(days.length).fill(0);
    (logs || []).forEach((l) => {
      const key = l && l.bucket != null ? String(l.bucket) : _logDayKey(l);
      const i = ix.get(key);
      if (i == null) return;
      const add = l && l.n != null ? Number(l.n) || 0 : 1;
      bar[i] += add;
      line[i] += l && l.termin != null ? Number(l.termin) || 0 : (_isTerminOutcome(l.outcome) ? add : 0);
    });
  }
  const periodSig = `p|${rangeKey}|${labels.join('\u001f')}|${bar.join(',')}|${line.join(',')}`;
  if (_dashChartFresh(window._dashChartHourly, periodSig)) return;
  if (window._dashChartHourly) { window._dashChartHourly.destroy(); window._dashChartHourly = null; }
  window._dashChartHourly = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: t('dash.chart_calls'),
          data: bar,
          backgroundColor: accent.length === 7 ? accent + '33' : 'rgba(37,99,235,0.2)',
          borderColor: accent,
          borderWidth: 1,
          order: 2,
          borderRadius: 4
        },
        {
          type: 'line',
          label: t('dash.chart_termin_per_call'),
          data: line,
          borderColor: green,
          backgroundColor: 'transparent',
          borderWidth: 2,
          tension: 0.25,
          pointRadius: 2,
          pointHoverRadius: 4,
          order: 1,
          yAxisID: 'y'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            afterLabel(ctx) {
              if (ctx.datasetIndex !== 0) return '';
              const tot = bar[ctx.dataIndex] || 0;
              const te = line[ctx.dataIndex] || 0;
              if (!tot) return '';
              return tReplace('dash.chart_tooltip', { p: ((te / tot) * 100).toFixed(0) });
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { maxRotation: rangeKey === 'month' ? 45 : 0, autoSkip: true, maxTicksLimit: rangeKey === 'month' ? 16 : 14, font: { size: 10 } }
        },
        y: {
          beginAtZero: true,
          grid: { color: border },
          ticks: { stepSize: 1, font: { size: 11 } }
        }
      }
    }
  });
  _dashMarkChart(window._dashChartHourly, periodSig);
}

/** Termin randevuları — durum dağılımı (doughnut) */
function renderDashTerminDonut(appts) {
  const canvas = document.getElementById('dash-chart-outcomes');
  if (!canvas || typeof Chart === 'undefined') return;
  const isTr = currentLang === 'tr';
  const deName = {
    basarili: 'Erfolgreich',
    basarisiz: 'Nicht erfolgreich',
    beklemede: 'Wartend',
    qc_bekleniyor: 'QC ausstehend',
    ulasilamadi: 'Nicht erreicht',
    iptal: 'Storniert'
  };
  const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : currentUser?.firm_id;
  const defs = (fid && window._apptResultsByFirm?.[fid]) || (typeof defaultAppointmentResults === 'function' ? defaultAppointmentResults() : []);
  const known = new Map();
  (defs || []).forEach((d) => {
    const k = typeof _normResultKey === 'function' ? _normResultKey(d.key) : String(d.key || '');
    if (!k || known.has(k)) return;
    known.set(k, { n: 0, label: d.label || k, color: d.color || '#64748b' });
  });
  const extras = new Map();
  (appts || []).forEach((a) => {
    const add = a && a.n != null ? Number(a.n) || 0 : 1;
    const k = typeof _perfDurKey === 'function'
      ? _perfDurKey(a?.durum)
      : String(a?.durum || '').toLowerCase();
    if (known.has(k)) known.get(k).n += add;
    else extras.set(k || 'other', (extras.get(k || 'other') || 0) + add);
  });
  const labels = [];
  const data = [];
  const colors = [];
  known.forEach((row, k) => {
    if (!row.n) return;
    const name = !isTr && deName[k] ? deName[k] : row.label;
    labels.push(name);
    data.push(row.n);
    colors.push(row.color);
  });
  extras.forEach((n, k) => {
    if (!n) return;
    const named = k !== 'other';
    labels.push(named ? k : (isTr ? 'Diğer' : 'Sonstige'));
    data.push(n);
    colors.push(named ? '#64748b' : _dashCssVar('--text-3', '#9ca3af'));
  });
  if (!data.length) {
    labels.push(t('dash.donut_no_data'));
    data.push(1);
    colors.push('#e5e7eb');
  }
  const donutSig = `d|${labels.join('\u001f')}|${data.join(',')}`;
  if (_dashChartFresh(window._dashChartOutcomes, donutSig)) return;
  if (window._dashChartOutcomes) { window._dashChartOutcomes.destroy(); window._dashChartOutcomes = null; }
  const sliceBorder = _dashCssVar('--bg-2', '#ffffff');
  window._dashChartOutcomes = new Chart(canvas, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderColor: sliceBorder, borderWidth: 2, hoverOffset: 6 }] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { bottom: 4 } },
      cutout: '58%',
      plugins: {
        legend: {
          position: 'bottom',
          align: 'center',
          labels: {
            boxWidth: 10,
            font: { size: 10 },
            padding: 8,
            usePointStyle: true
          }
        },
        tooltip: {
          callbacks: {
            label(ctx) {
              const v = ctx.raw;
              const lbl = ctx.label || '';
              return tReplace('dash.donut_tooltip_line', { lbl, v, s: t('dash.donut_appt_suffix') });
            }
          }
        }
      }
    }
  });
  _dashMarkChart(window._dashChartOutcomes, donutSig);
}

/** Üçüncü grafik: aralığa göre trend */
function renderDashTrendForRange(rangeKey, logs, from, to) {
  if (rangeKey === 'today') {
    const hourly = Array(24).fill(0);
    (logs || []).forEach(l => {
      if (l && l.bucket != null && l.n != null) {
        const h = Number(l.bucket);
        if (h >= 0 && h <= 23) hourly[h] += Number(l.n) || 0;
        return;
      }
      if (!l.started_at) return;
      const h = typeof mbBerlinHour === 'function' ? mbBerlinHour(l.started_at) : new Date(l.started_at).getHours();
      if (h >= 0 && h <= 23) hourly[h]++;
    });
    const cum = [];
    let s = 0;
    for (let i = 0; i < 24; i++) {
      s += hourly[i];
      cum.push(s);
    }
    const labels = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0') + ':00');
    renderDashChart7d(cum, labels, {
      datasetLabel: t('dash.cumulative_calls'),
      fill: true,
      maxTicksLimit: 12
    });
    return;
  }
  if (rangeKey === 'all') {
    const months = _monthKeysLastN(24);
    const keys = months.map(m => m.key);
    const counts = Array(keys.length).fill(0);
    (logs || []).forEach(l => {
      const mk = l && l.bucket != null ? String(l.bucket) : _logMonthKey(l);
      const ix = keys.indexOf(mk);
      if (ix >= 0) counts[ix] += l && l.n != null ? Number(l.n) || 0 : 1;
    });
    renderDashChart7d(counts, months.map(m => m.label), { maxTicksLimit: 12 });
    return;
  }
  const days = _eachDayInRange(from, to);
  const ix = new Map(days.map((d, i) => [d, i]));
  const counts = Array(days.length).fill(0);
  (logs || []).forEach((l) => {
    const key = l && l.bucket != null ? String(l.bucket) : _logDayKey(l);
    const i = ix.get(key);
    if (i != null) counts[i] += l && l.n != null ? Number(l.n) || 0 : 1;
  });
  const labels = days.map(d => {
    const dt = new Date(d + 'T12:00:00');
    return dt.toLocaleDateString(mbLocale(), { weekday: 'short', day: 'numeric' });
  });
  renderDashChart7d(counts, labels, { maxTicksLimit: rangeKey === 'month' ? 18 : 10 });
}

function _dashApptDayKey(row) {
  const raw = row?.termin_tarih;
  if (!raw) return '';
  if (typeof mbBerlinDay === 'function') return mbBerlinDay(raw) || '';
  return String(raw).slice(0, 10);
}

function _dashDurBucket(raw) {
  if (typeof _perfDurKey === 'function') return _perfDurKey(raw);
  return String(raw || '').toLowerCase();
}

function renderDashAgentResults(appts) {
  const host = document.getElementById('dash-agent-results');
  if (!host) return;
  const isTr = currentLang === 'tr';
  const spec = [
    ['basarili', isTr ? 'Başarılı' : 'Erfolgreich', 'is-ok'],
    ['basarisiz', isTr ? 'Başarısız' : 'Nicht erfolgreich', 'is-fail'],
    ['beklemede', isTr ? 'Beklemede' : 'Wartend', 'is-pend'],
    ['qc_bekleniyor', isTr ? 'QC bekleniyor' : 'QC ausstehend', 'is-qc'],
    ['ulasilamadi', isTr ? 'Ulaşılamadı' : 'Nicht erreicht', 'is-miss'],
    ['iptal', isTr ? 'İptal' : 'Storniert', 'is-cancel'],
  ];
  const bag = {};
  spec.forEach(([k]) => { bag[k] = 0; });
  (appts || []).forEach((row) => {
    const k = _dashDurBucket(row?.durum);
    const add = row && row.n != null ? Number(row.n) || 0 : 1;
    if (bag[k] != null) bag[k] += add;
  });
  host.hidden = false;
  host.innerHTML = spec.filter(([k]) => bag[k] > 0).map(([k, label, cls]) => (
    `<div class="dash-agent-pill ${cls}"><span>${label}</span><b>${bag[k]}</b></div>`
  )).join('') || `<div class="dash-agent-pill"><span>${isTr ? 'Randevu' : 'Termin'}</span><b>0</b></div>`;
}

function renderDashAgentCombo(logs, appts, rangeKey, from, to) {
  const canvas = document.getElementById('dash-chart-7d');
  if (!canvas || typeof Chart === 'undefined') return;
  const isTr = currentLang === 'tr';
  const title = document.getElementById('dash-trend-title');
  const sub = document.getElementById('dash-chart-sub');
  if (title) title.textContent = isTr ? 'Aramalar ve başarılı randevu' : 'Anrufe und erfolgreiche Termine';
  if (sub) sub.textContent = isTr ? 'Çizgi arama, çubuk başarılı randevu' : 'Linie Anrufe, Balken erfolgreiche Termine';
  let labels = [];
  let calls = [];
  let wins = [];
  if (rangeKey === 'today') {
    calls = Array(24).fill(0);
    wins = Array(24).fill(0);
    (logs || []).forEach((row) => {
      if (row && row.bucket != null && row.n != null) {
        const h = Number(row.bucket);
        if (h >= 0 && h <= 23) {
          calls[h] += Number(row.n) || 0;
          wins[h] += Number(row.wins) || 0;
        }
        return;
      }
      if (!row.started_at) return;
      const h = typeof mbBerlinHour === 'function' ? mbBerlinHour(row.started_at) : new Date(row.started_at).getHours();
      if (h >= 0 && h <= 23) calls[h] += 1;
    });
    (appts || []).forEach((row) => {
      if (row && row.bucket != null) return;
      if (_dashDurBucket(row?.durum) !== 'basarili' || !row.termin_tarih) return;
      const h = typeof mbBerlinHour === 'function' ? mbBerlinHour(row.termin_tarih) : new Date(row.termin_tarih).getHours();
      if (h >= 0 && h <= 23) wins[h] += 1;
    });
    labels = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0') + ':00');
  } else if (rangeKey === 'all') {
    const months = _monthKeysLastN(24);
    labels = months.map((m) => m.label);
    const keys = months.map((m) => m.key);
    calls = Array(keys.length).fill(0);
    wins = Array(keys.length).fill(0);
    (logs || []).forEach((row) => {
      const key = row && row.bucket != null ? String(row.bucket) : _logMonthKey(row);
      const ix = keys.indexOf(key);
      if (ix < 0) return;
      calls[ix] += row && row.n != null ? Number(row.n) || 0 : 1;
      if (row && row.wins != null) wins[ix] += Number(row.wins) || 0;
    });
    (appts || []).forEach((row) => {
      if (row && row.bucket != null) return;
      if (_dashDurBucket(row?.durum) !== 'basarili') return;
      const day = _dashApptDayKey(row);
      const ix = keys.indexOf(day.slice(0, 7));
      if (ix >= 0) wins[ix] += 1;
    });
  } else {
    const days = _eachDayInRange(from, to);
    labels = days.map((d) => {
      const dt = new Date(d + 'T12:00:00');
      return dt.toLocaleDateString(mbLocale(), { weekday: 'short', day: 'numeric' });
    });
    const ix = new Map(days.map((d, i) => [d, i]));
    calls = Array(days.length).fill(0);
    wins = Array(days.length).fill(0);
    (logs || []).forEach((row) => {
      const key = row && row.bucket != null ? String(row.bucket) : _logDayKey(row);
      const i = ix.get(key);
      if (i == null) return;
      calls[i] += row && row.n != null ? Number(row.n) || 0 : 1;
      if (row && row.wins != null) wins[i] += Number(row.wins) || 0;
    });
    (appts || []).forEach((row) => {
      if (row && row.bucket != null) return;
      if (_dashDurBucket(row?.durum) !== 'basarili') return;
      const i = ix.get(_dashApptDayKey(row));
      if (i != null) wins[i] += 1;
    });
  }
  const comboSig = `c|${rangeKey}|${labels.join('\u001f')}|${calls.join(',')}|${wins.join(',')}`;
  if (_dashChartFresh(window._dashChart7d, comboSig)) return;
  const accent = _dashCssVar('--accent', '#2563eb');
  const green = _dashCssVar('--green', '#16a34a');
  const border = _dashCssVar('--border', '#e2e8f0');
  if (window._dashChart7d) { window._dashChart7d.destroy(); window._dashChart7d = null; }
  window._dashChart7d = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: isTr ? 'Başarılı randevu' : 'Erfolgreiche Termine',
          data: wins,
          backgroundColor: green,
          borderRadius: 4,
          order: 2,
        },
        {
          type: 'line',
          label: isTr ? 'Arama' : 'Anruf',
          data: calls,
          borderColor: accent,
          backgroundColor: 'transparent',
          borderWidth: 2,
          tension: 0.3,
          pointRadius: 2,
          order: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: rangeKey === 'month' ? 16 : 12, font: { size: 10 } } },
        y: { beginAtZero: true, grid: { color: border }, ticks: { precision: 0, font: { size: 11 } } },
      },
    },
  });
  _dashMarkChart(window._dashChart7d, comboSig);
}

const MB_DASH_ROWS = ['range', 'stats', 'board', 'brief', 'eom', 'jobs', 'analytics', 'trend', 'live'];
const MB_DASH_FRONT = ['range', 'stats', 'board'];
let _dashDragKey = '';

function mbDashRowKey() {
  const id = (typeof currentUser !== 'undefined' && currentUser?.id) ? currentUser.id : 'local';
  return `mb_dash_rows_${id}`;
}

function mbApplyDashRowOrder() {
  const page = document.getElementById('page-dashboard');
  const anchor = document.getElementById('dash-agent-day') || page.querySelector('.page-hdr');
  if (!page || !anchor) return;
  let order = MB_DASH_ROWS.slice();
  try {
    const saved = JSON.parse(localStorage.getItem(mbDashRowKey()) || '[]');
    if (Array.isArray(saved) && saved.length) {
      const known = saved.filter((key) => MB_DASH_ROWS.includes(key));
      const missing = MB_DASH_ROWS.filter((key) => !known.includes(key));
      const front = MB_DASH_FRONT.filter((key) => missing.includes(key));
      const tail = missing.filter((key) => !front.includes(key));
      order = front.concat(known, tail);
    }
  } catch (e) {}
  order = order.filter((key) => key !== 'range');
  order.splice(Math.max(0, order.indexOf('stats')), 0, 'range');
  let after = anchor;
  order.forEach((key) => {
    const row = page.querySelector(`.dash-row[data-dash-row="${key}"]`);
    if (!row) return;
    after.after(row);
    after = row;
  });
}

function mbSaveDashRowOrder() {
  const keys = [...document.querySelectorAll('#page-dashboard .dash-row')]
    .map((row) => row.dataset.dashRow)
    .filter(Boolean);
  try { localStorage.setItem(mbDashRowKey(), JSON.stringify(keys)); } catch (e) {}
  if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
}

function mbResetDashRows() {
  try { localStorage.removeItem(mbDashRowKey()); } catch (e) {}
  if (typeof mbBriefCardKey === 'function') {
    try { localStorage.removeItem(mbBriefCardKey()); } catch (e) {}
  }
  mbApplyDashRowOrder();
  mbSyncDashRows();
  if (typeof mbPackBrief === 'function') mbPackBrief(document.getElementById('dash-brief'));
  if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
}

function mbSyncDashRows() {
  document.querySelectorAll('#page-dashboard .dash-row').forEach((row) => {
    const body = [...row.children].find((el) => !el.classList.contains('dash-row-handle'));
    const hidden = !!body && (body.style.display === 'none' || body.hidden);
    row.classList.toggle('is-off', hidden);
  });
}

function mbToggleDashArrange() {
  const page = document.getElementById('page-dashboard');
  const label = document.getElementById('dash-arrange-lbl');
  if (!page || !label) return;
  const on = page.classList.toggle('is-arranging');
  const tr = on ? 'Bitti' : 'Düzenle';
  const de = on ? 'Fertig' : 'Bearbeiten';
  label.dataset.tr = tr;
  label.dataset.de = de;
  label.textContent = (typeof currentLang !== 'undefined' && currentLang === 'de') ? de : tr;
}

function mbInitDashRows() {
  const page = document.getElementById('page-dashboard');
  if (!page || page.dataset.dashRowsReady === '1') return;
  page.dataset.dashRowsReady = '1';
  page.addEventListener('dragstart', (e) => {
    if (!page.classList.contains('is-arranging')) return;
    const handle = e.target.closest?.('.dash-row-handle');
    if (!handle || !page.contains(handle)) return;
    const row = handle.closest('.dash-row');
    if (!row) return;
    _dashDragKey = row.dataset.dashRow || '';
    row.classList.add('is-dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', _dashDragKey);
    }
  });
  page.addEventListener('dragend', () => {
    _dashDragKey = '';
    page.querySelectorAll('.dash-row').forEach((row) => row.classList.remove('is-dragging', 'is-drop'));
  });
  page.addEventListener('dragover', (e) => {
    if (!_dashDragKey || !page.classList.contains('is-arranging')) return;
    e.preventDefault();
    const edge = 80;
    if (e.clientY < edge) page.scrollTop -= 22;
    else if (e.clientY > window.innerHeight - edge) page.scrollTop += 22;
    const row = e.target.closest?.('.dash-row');
    if (!row || row.classList.contains('is-off') || row.dataset.dashRow === _dashDragKey) return;
    page.querySelectorAll('.dash-row.is-drop').forEach((item) => {
      if (item !== row) item.classList.remove('is-drop');
    });
    row.classList.add('is-drop');
  });
  page.addEventListener('drop', (e) => {
    const row = e.target.closest?.('.dash-row');
    if (!row || !_dashDragKey || row.dataset.dashRow === _dashDragKey) return;
    e.preventDefault();
    const from = page.querySelector(`.dash-row[data-dash-row="${_dashDragKey}"]`);
    if (!from) return;
    const rect = row.getBoundingClientRect();
    if (e.clientY > rect.top + rect.height / 2) row.after(from);
    else row.before(from);
    row.classList.remove('is-drop');
    const statsRow = page.querySelector('.dash-row[data-dash-row="stats"]');
    const rangeRow = page.querySelector('.dash-row[data-dash-row="range"]');
    if (statsRow && rangeRow) statsRow.before(rangeRow);
    mbSaveDashRowOrder();
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  });
  page.addEventListener('wheel', (ev) => {
    if (!page.classList.contains('active')) return;
    const trap = ev.target.closest?.('#live-agents, .agent-board-scroll, .live-filters');
    if (!trap || !page.contains(trap)) return;
    const y = getComputedStyle(trap).overflowY;
    const canY = y !== 'hidden' && y !== 'visible' && trap.scrollHeight > trap.clientHeight + 2;
    if (canY) return;
    page.scrollTop += ev.deltaY;
    ev.preventDefault();
  }, { passive: false });
  const watch = ['dash-eom-card', 'dash-job-market-kpi', 'dash-live-wrap'];
  const obs = new MutationObserver(() => mbSyncDashRows());
  watch.forEach((id) => {
    const el = document.getElementById(id);
    if (el) obs.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
  });
}

function mbDashPaintFourthStat(onlySelf, isTr, counts) {
  const val = document.getElementById('d-vm');
  const card = val?.closest('.stat-card');
  const lbl = card?.querySelector('.stat-lbl');
  const meta = card?.querySelector('.stat-meta');
  if (!val || !card || !lbl || !meta) return;
  if (onlySelf) {
    lbl.textContent = isTr ? 'Başarılı' : 'Erfolgreich';
    meta.textContent = isTr ? 'randevu sonucu' : 'Terminergebnis';
    val.textContent = String(counts?.okAppts || 0);
    card.classList.remove('stat-red');
    card.classList.add('dash-stat-win');
    return;
  }
  lbl.textContent = isTr ? 'Telesekreter' : 'Mailbox';
  meta.textContent = isTr ? 'AMD yakaladı' : 'AMD erkannt';
  val.textContent = String(counts?.vms || 0);
  card.classList.add('stat-red');
  card.classList.remove('dash-stat-win');
}

async function loadDashboard() {
const eomP = typeof loadDashCompetitionCard === 'function' ? loadDashCompetitionCard().catch((e) => console.warn('comp', e)) : null;
const storedRange = typeof mbEntryReportRange === 'function' ? mbEntryReportRange() : null;
if (storedRange && ['today', 'week', 'month', 'all'].includes(storedRange.mode)) mbPaintReportRange(storedRange);
mbSyncLiveRefreshControl();
mbInitDashRows();
mbApplyDashRowOrder();
const dashRole = typeof mbDashRole === 'function' ? mbDashRole() : 'agent';
const pageDash = document.getElementById('page-dashboard');
if (pageDash) {
  pageDash.dataset.dashRole = dashRole;
  pageDash.classList.toggle('is-agent-home', dashRole === 'agent');
}
renderFirmSelector('dash-firm-selector', loadDashboard);
const agentsP = populateDashAgentSelect();
const { ff, agentQ, onlySelf } = _dashLogFilter();
const agentLens = !onlySelf && !!mbWatchAgentId();
window._mbDashLens = false;
let dashLogs = [];
const costEl = document.getElementById('dash-stat-cost');
const liveWrap = document.getElementById('dash-live-wrap');
const subEl = document.getElementById('dash-chart-sub');
if (costEl) costEl.style.display = onlySelf ? 'none' : '';
const showLive = ['admin', 'super_admin', 'firm_admin'].includes(currentUser?.role || '');
if (liveWrap) liveWrap.style.display = showLive ? '' : 'none';
const liveAgentsP = showLive ? renderDashLiveAgents().catch((e) => console.warn('live', e)) : null;
if (showLive && typeof mbStartLiveWatch === 'function') mbStartLiveWatch();
document.querySelectorAll('.dash-range-btn').forEach(b => {
  b.classList.toggle('active', b.dataset.dashRange === _dashGetRange());
});
const { from, to, range: rangeKey } = _dashDateBounds();
_dashUpdateStatLabels(rangeKey);
_dashUpdateCardTitles(rangeKey);
if (onlySelf && subEl) {
  subEl.textContent = t('dash.sub_agent_calls');
}
const now = new Date();
const today = now.toISOString().split('T')[0];
document.getElementById('dash-date').textContent =
now.toLocaleDateString(mbLocale(), {weekday:'long',day:'numeric',month:'long',year:'numeric'});
const isTr = currentLang === 'tr';
const rangeSuffix =
  rangeKey === 'today'
    ? (isTr ? 'bugün' : 'heute')
    : rangeKey === 'week'
      ? (isTr ? 'bu hafta' : 'diese Woche')
      : rangeKey === 'month'
        ? (isTr ? 'bu ay' : 'diesen Monat')
        : (isTr ? 'tüm zamanlar' : 'gesamt');
if (dashRole === 'field') {
  renderDashAgentBoard([]);
  document.querySelectorAll('[data-dash-row="analytics"],[data-dash-row="trend"],[data-dash-row="live"],[data-dash-row="jobs"]').forEach((el) => { el.style.display = 'none'; });
  if (costEl) costEl.style.display = 'none';
  const talkCard = document.getElementById('d-talk')?.closest('.stat-card');
  if (talkCard) talkCard.style.display = 'none';
  try { await mbPaintFieldDash(from, to); } catch (e) { console.warn('field dash', e); }
  if (eomP) await eomP;
  if (typeof loadDashBrief === 'function') {
    try { await loadDashBrief({ logs: [], ff, agentQ, rangeKey, from, to }); } catch (e) {}
  }
  if (typeof mbSyncDashRows === 'function') mbSyncDashRows();
  return;
}
window._dashLogsReady = false;
window._dashPendingLogs = null;
const dashSeed = {
  opsP: (dashRole === 'super' || dashRole === 'firm') && typeof mbDashOps === 'function' ? mbDashOps(ff) : Promise.resolve(null),
  goalsP: (dashRole === 'super' || dashRole === 'firm' || dashRole === 'agent') && typeof mbDashGoalsData === 'function' ? mbDashGoalsData(ff, agentQ, dashRole) : Promise.resolve(null),
  usersP: (dashRole === 'super' || dashRole === 'firm') ? sb(`users?select=id,name&is_active=eq.true${ff}&limit=300`).catch(() => []) : Promise.resolve([]),
};
const dashCurP = typeof getFirmCurrency === 'function' ? getFirmCurrency() : Promise.resolve('EUR');
try {
const noBoardFirm = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin() && !(typeof getActiveFirmId === 'function' && getActiveFirmId());
const wantBoard = _dashCanUseAgentFilter() && dashRole !== 'field' && !noBoardFirm;
const [packRaw, boardRows] = await Promise.all([
  mbFetchDashCallPack(from, to, ff, agentQ, rangeKey, dashRole === 'qc'),
  wantBoard ? mbFetchAgentBoardCounts(from, to, ff) : Promise.resolve(null),
  agentsP,
]);
const pack = packRaw || mbEmptyCallPack();
window._dashCallPack = pack;
const focusHit = String(agentQ || '').match(/agent_id=eq\.([0-9a-f-]{36})/i);
const boardMine = (boardRows || []).filter((row) => !focusHit || String(row.agent_id || '') === focusHit[1]);
const chartRows = mbDashChartRows(pack);
dashLogs = chartRows;
window._dashPendingLogs = chartRows;
window._dashLogsReady = true;
const agentHome = dashRole === 'agent';
renderDashAgentBoard(wantBoard ? (boardRows || []) : []);
const resultHost = document.getElementById('dash-agent-results');
if (agentHome) renderDashAgentResults(boardMine);
else if (resultHost) { resultHost.hidden = true; resultHost.innerHTML = ''; }
const rowN = (row) => row && row.n != null ? Number(row.n) || 0 : 1;
const total = Number(pack.n) || 0;
const appts = boardMine.reduce((sum, row) => sum + rowN(row), 0);
const cbs   = Number(pack.callback) || 0;
const vms   = Number(pack.machine) || 0;
const okAppts = boardMine.reduce((sum, row) => sum + (_dashDurBucket(row?.durum) === 'basarili' ? rowN(row) : 0), 0);
const cost  = Number(pack.cost) || 0;
const talk  = Number(pack.talk) || 0;
document.getElementById('d-calls').textContent  = total;
document.getElementById('d-appt').textContent   = appts;
document.getElementById('d-cb').textContent     = cbs;
const cbNote = document.getElementById('dash-agent-note');
if (cbNote) {
  if (onlySelf || agentLens) {
    cbNote.hidden = false;
    cbNote.textContent = isTr ? `Geri arama bekleyen: ${cbs}` : `Rückrufe offen: ${cbs}`;
  } else {
    cbNote.hidden = true;
    cbNote.textContent = '';
  }
}
mbDashPaintFourthStat(onlySelf || agentLens, isTr, { vms, okAppts });
const dashCur = await dashCurP;
document.getElementById('d-cost').textContent = typeof formatMoney === 'function' ? formatMoney(cost, dashCur) : `${Number(cost || 0).toFixed(2)} €`;
const talkMin = Math.floor(talk/60);
document.getElementById('d-talk').textContent   = isTr ? `${talkMin}dk` : `${talkMin} Min`;
const noAns = Number(pack.no_answer) || 0;
const noAnsPct = total > 0 ? ((noAns / total) * 100).toFixed(0) : '0';
document.getElementById('d-calls-m').textContent = total > 0
  ? (isTr ? `%${noAnsPct} ulaşılamadı · ${rangeSuffix}` : `${noAnsPct}% nicht erreicht · ${rangeSuffix}`)
  : rangeSuffix;
document.getElementById('d-appt-m').textContent = total > 0
  ? (isTr ? `%${((appts / total) * 100).toFixed(1)} dönüşüm` : `${((appts / total) * 100).toFixed(1)}% Quote`)
  : (isTr ? '%0 dönüşüm' : '0% Quote');
document.getElementById('d-avg').textContent    = isTr
  ? `ort. ${total > 0 ? Math.round(talk / total) : 0}sn/çağrı`
  : `Ø ${total > 0 ? Math.round(talk / total) : 0}s/Anruf`;
const drawCharts = () => {
  if (!document.getElementById('page-dashboard')?.classList.contains('active')) return;
  if (agentHome) renderDashAgentCombo(chartRows, [], rangeKey, from, to);
  else if (rangeKey === 'today') renderDashHourlyMixed(chartRows);
  else renderDashPeriodMixed(chartRows, rangeKey, from, to);
  if (!agentHome) {
    renderDashTerminDonut(boardMine);
    renderDashTrendForRange(rangeKey, chartRows, from, to);
  }
};
if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(drawCharts));
else drawCharts();
} catch(e){
  console.error(e);
  renderDashAgentBoard([]);
  if (dashRole === 'agent' || agentLens) {
    renderDashAgentResults([]);
    renderDashAgentCombo([], [], rangeKey, from, to);
  } else {
  renderDashHourlyMixed([]);
  renderDashTerminDonut([]);
  renderDashChart7d([0], ['—']);
  }
  const errSub = document.getElementById('dash-chart-sub');
  if (errSub) errSub.textContent = (typeof t === 'function' ? t('ui.error_prefix') : 'Hata: ') + (e?.message || '');
}
const dashTail = [];
if (liveAgentsP) dashTail.push(liveAgentsP);
if (eomP) dashTail.push(eomP);
if (typeof loadJobMarketKpi === 'function') dashTail.push(loadJobMarketKpi().catch(() => {}));
if (typeof loadJobFinanceSummary === 'function') dashTail.push(loadJobFinanceSummary().catch(() => {}));
if (typeof loadDashBrief === 'function') dashTail.push(loadDashBrief({ logs: dashLogs, ff, agentQ, rangeKey, from, to, seed: dashSeed }).catch((e) => console.warn('brief', e)));
await Promise.all(dashTail);
if (typeof mbSyncDashRows === 'function') mbSyncDashRows();
}

const STATS_COL = 11;
const STATS_STD = ['appointment', 'negative', 'callback', 'no_answer', 'voicemail', 'dnc'];
const STATS_CAP = 4000;

function statsEsc(v) {
  return typeof escapeHtml === 'function' ? escapeHtml(v ?? '') : String(v ?? '');
}

function statsClock(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}

function statsMonday(iso) {
  const p = String(iso || '').split('-').map(Number);
  if (p.length < 3 || !p[0]) return iso;
  const dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  const back = dow === 0 ? 6 : dow - 1;
  return typeof mbShiftDate === 'function' ? mbShiftDate(iso, -back) : iso;
}

function statsFirmSuffix(firmId) {
  if (getActiveFirmId() || !firmId) return '';
  const firm = (typeof _allFirms !== 'undefined' ? _allFirms : []).find((f) => f.id === firmId);
  return firm?.name ? ` · ${firm.name}` : '';
}

async function statsFillSelect(id, sig, rows, trLabel, deLabel) {
  const sel = document.getElementById(id);
  if (!sel) return;
  if (sel.dataset.sig === sig && sel.options.length > 1) return;
  const prev = sel.value;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const opts = (rows || []).map((row) => `<option value="${statsEsc(row.id)}">${statsEsc(row.name)}</option>`).join('');
  sel.innerHTML = `<option value="" data-tr="${statsEsc(trLabel)}" data-de="${statsEsc(deLabel)}">${statsEsc(de ? deLabel : trLabel)}</option>${opts}`;
  sel.dataset.sig = sig;
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
  else sel.value = '';
}

async function statsFillFilters(fid) {
  const sig = fid || 'all';
  try {
    let cq = 'campaigns?select=id,name,firm_id&order=name.asc&limit=500';
    if (fid) cq += `&firm_id=eq.${fid}`;
    const camps = (await sb(cq).catch(() => [])) || [];
    await statsFillSelect('stats-camp-f', `c:${sig}:${camps.length}`, camps.map((c) => ({
      id: c.id,
      name: `${c.name || '—'}${statsFirmSuffix(c.firm_id)}`,
    })), 'Tüm Kampanyalar', 'Alle Kampagnen');
  } catch (e) { console.warn('stats camps', e); }
  try {
    let uq = 'users?select=id,name,firm_id&order=name.asc&limit=400';
    if (fid) uq += `&firm_id=eq.${fid}`;
    const users = (await sb(uq).catch(() => [])) || [];
    await statsFillSelect('stats-agent-f', `u:${sig}:${users.length}`, users.map((u) => ({
      id: u.id,
      name: `${u.name || '—'}${statsFirmSuffix(u.firm_id)}`,
    })), 'Tüm temsilciler', 'Alle Mitarbeiter');
  } catch (e) { console.warn('stats agents', e); }
}

async function statsPullLogs(ff, gte, lte, camp, agent) {
  const tail = `${ff}&started_at=gte.${gte}&started_at=lte.${lte}${camp ? `&campaign_id=eq.${camp}` : ''}${agent ? `&agent_id=eq.${agent}` : ''}&order=started_at.desc`;
  const plain = `call_logs?select=id,outcome,agent_id,operator_name,ai_staff_id,work_type,campaign_id,firm_id,duration_sec,cost_usd,started_at,phone${tail}`;
  const page = 1000;
  const rows = [];
  for (let offset = 0; offset < STATS_CAP; offset += page) {
    const part = await sb(`${plain}&limit=${page}&offset=${offset}`, { timeoutMs: 6000 });
    if (!Array.isArray(part) || !part.length) break;
    rows.push(...part);
    if (part.length < page) break;
  }
  return { rows, capped: rows.length >= STATS_CAP };
}

function statsFoldLogs(logs) {
  const rows = {};
  const hours = {};
  const paid = {};
  const open = {};
  (logs || []).forEach((l) => {
    const o = statsOutcomeKey(l.outcome);
    const sec = Number(l.duration_sec) || 0;
    const key = `${l.agent_id}|${l.campaign_id}|${l.firm_id}|${o}`;
    if (!rows[key]) rows[key] = { a: l.agent_id, c: l.campaign_id, f: l.firm_id, o, n: 0, sec: 0, nm: '', ai: false, role: null };
    const row = rows[key];
    row.n += 1;
    row.sec += sec;
    if (!row.nm && l.operator_name) row.nm = l.operator_name;
    if (!row.ai && typeof mbIsAiOperator === 'function' && mbIsAiOperator(l)) row.ai = true;
    if (l.started_at) {
      const h = statsBerlinHour(l.started_at);
      if (!hours[h]) hours[h] = { h, n: 0, appt: 0 };
      hours[h].n += 1;
      if (o === 'appointment') hours[h].appt += 1;
    }
    const pre = String(l.phone || '').replace(/\D/g, '').slice(0, 8);
    if (!pre) return;
    const cost = Number(l.cost_usd) || 0;
    if (cost > 0) {
      if (!paid[pre]) paid[pre] = { p: pre, sec: 0, eur: 0 };
      paid[pre].sec += sec;
      paid[pre].eur += cost;
    } else if (sec > 0) {
      const k = `${pre}|${sec}`;
      if (!open[k]) open[k] = { p: pre, sec, n: 0 };
      open[k].n += 1;
    }
  });
  return { n: (logs || []).length, rows: Object.values(rows), hours: Object.values(hours), paid: Object.values(paid), open: Object.values(open) };
}

async function statsPullPack(ff, gte, lte, camp, agent) {
  let firm = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  if (!firm) {
    const hit = String(ff || '').match(/firm_id=eq\.([0-9a-f-]{36})/i);
    if (hit) firm = hit[1];
  }
  try {
    const raw = await sb('rpc/mb_stats_pack', {
      method: 'POST',
      timeoutMs: 15000,
      body: JSON.stringify({ p_from: gte, p_to: lte, p_firm: firm || null, p_camp: camp || null, p_agent: agent || null }),
    });
    const pack = Array.isArray(raw) ? raw[0] : raw;
    if (pack && Array.isArray(pack.rows)) {
      pack.rows.forEach((row) => { row.o = statsOutcomeKey(row.o); row.n = Number(row.n) || 0; row.sec = Number(row.sec) || 0; });
      return { pack, capped: false };
    }
  } catch (e) {
    console.warn('stats pack', e);
  }
  const pulled = await statsPullLogs(ff, gte, lte, camp, agent);
  return { pack: statsFoldLogs(pulled.rows || []), capped: pulled.capped };
}

async function statsPullAppts(ff, gte, lte, camp, agent) {
  const extra = `${ff}&termin_tarih=not.is.null&durum=not.in.(ai_sales,callback)${camp ? `&campaign_id=eq.${camp}` : ''}${agent ? `&agent_id=eq.${agent}` : ''}`;
  const pull = async (col) => {
    const order = `&order=${col}.asc`;
    const rich = `appointments?select=id,agent_id,campaign_id,firm_id,users(name),campaigns(name)&${col}=gte.${gte}&${col}=lte.${lte}${extra}${order}`;
    const plain = `appointments?select=id,agent_id,campaign_id,firm_id&${col}=gte.${gte}&${col}=lte.${lte}${extra}${order}`;
    try {
      return (await mbFetchAll(rich)) || [];
    } catch (e) {
      return (await mbFetchAll(plain).catch(() => [])) || [];
    }
  };
  const [booked, visits] = await Promise.all([pull('kayit_tarihi'), pull('termin_tarih')]);
  const seen = new Set();
  const rows = [];
  [...booked, ...visits].forEach((row) => {
    if (!row?.id || seen.has(row.id)) return;
    seen.add(row.id);
    rows.push(row);
  });
  return rows;
}

function statsOutcomeKey(outcome) {
  const key = String(outcome || '').trim();
  if (key === 'appointment_done') return 'appointment';
  return key;
}

async function statsOutcomeLabels(campIds) {
  const map = {};
  const ids = [...new Set((campIds || []).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const rows = (await sb(`campaigns?select=id,settings&id=in.(${chunk.join(',')})`).catch(() => [])) || [];
    rows.forEach((camp) => {
      let settings = camp.settings;
      if (typeof settings === 'string') {
        try { settings = JSON.parse(settings); } catch (e) { settings = {}; }
      }
      (settings?.outcomes || []).forEach((row) => {
        const key = statsOutcomeKey(row?.key);
        const label = String(row?.label || '').trim();
        if (!key || !label) return;
        if (!map[key]) map[key] = [];
        if (!map[key].includes(label)) map[key].push(label);
      });
    });
  }
  return map;
}

function statsBuiltinLabel(key) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  if (key === 'other') return de ? 'Sonstige' : 'Diğer';
  if (typeof t !== 'function') return '';
  const k = `camp.st.${key}`;
  const v = t(k);
  return v && v !== k ? v : '';
}

function statsExtraLabel(key, labelMap) {
  const labels = labelMap?.[key] || [];
  if (labels.length) return labels.join(' / ');
  if (!key) return (typeof currentLang !== 'undefined' && currentLang === 'de') ? 'Ohne Ergebnis' : 'Sonuç yok';
  return statsBuiltinLabel(key) || key;
}

let _statsRows = [];
let _statsExtras = [];
let _statsSort = { key: 'calls', dir: 'desc' };
let _statsFilters = {};

function statsColumns(extras) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const pair = (key, tr, deLabel, type) => ({ key, tr, de: deLabel, label: de ? deLabel : tr, type });
  return [
    pair('agent', 'Temsilci', 'Mitarbeiter', 'text'),
    pair('camp', 'Kampanya', 'Kampagne', 'text'),
    pair('calls', 'Aramalar', 'Anrufe', 'num'),
    pair('appointment', 'Randevu', 'Termin', 'num'),
    pair('negative', 'Olumsuz', 'Negativ', 'num'),
    pair('callback', 'Geri Ara', 'Rückruf', 'num'),
    pair('no_answer', 'Cevap Yok', 'Keine Antwort', 'num'),
    pair('voicemail', 'Telesekreter', 'Mailbox', 'num'),
    pair('dnc', 'Kara liste', 'Sperrliste', 'num'),
  ].concat((extras || []).map((col) => ({
    key: `x:${col.key}`,
    extra: col.key,
    tr: col.label,
    de: col.label,
    label: col.label,
    type: 'num',
  }))).concat([
    pair('avg', 'Ort. Süre', 'Ø Dauer', 'num'),
    pair('conv', 'Dönüşüm', 'Konversion', 'num'),
  ]);
}

function statsCellText(row, col) {
  if (col.key === 'avg') return statsClock(row.avg);
  if (col.key === 'conv') return `${row.conv}%`;
  if (col.extra) return String(row.extra[col.extra] || 0);
  const v = row[col.key];
  return v == null ? '' : String(v);
}

function statsCellNum(row, col) {
  if (col.extra) return Number(row.extra[col.extra] || 0);
  return Number(row[col.key] || 0);
}

function statsRenderHead(extras) {
  const head = document.querySelector('#page-stats thead');
  if (!head) return;
  const cols = statsColumns(extras);
  head.innerHTML = `<tr>${cols.map((col) => {
    const on = _statsSort.key === col.key;
    const mark = on ? (_statsSort.dir === 'desc' ? '▼' : '▲') : '';
    const val = statsEsc(_statsFilters[col.key] || '');
    return `<th data-label="${statsEsc(col.label)}" data-tr="${statsEsc(col.tr)}" data-de="${statsEsc(col.de)}">
<button type="button" class="stats-sort${on ? ' is-on' : ''}" data-sort="${statsEsc(col.key)}">${statsEsc(col.label)} <span class="stats-sort-mark">${mark}</span></button>
<input class="camp-col-filter" data-filter="${statsEsc(col.key)}" value="${val}" aria-label="${statsEsc(col.label)}">
</th>`;
  }).join('')}</tr>`;
  head.querySelectorAll('[data-sort]').forEach((btn) => {
    btn.onclick = () => statsSortBy(btn.dataset.sort);
  });
  head.querySelectorAll('[data-filter]').forEach((inp) => {
    inp.oninput = () => {
      _statsFilters[inp.dataset.filter] = inp.value;
      statsPaintBody();
    };
  });
}

function statsSortBy(key) {
  if (_statsSort.key === key && _statsSort.dir === 'desc') _statsSort = { key, dir: 'asc' };
  else _statsSort = { key, dir: 'desc' };
  document.querySelectorAll('#page-stats [data-sort]').forEach((btn) => {
    const on = btn.dataset.sort === _statsSort.key;
    btn.classList.toggle('is-on', on);
    const mark = btn.querySelector('.stats-sort-mark');
    if (mark) mark.textContent = on ? (_statsSort.dir === 'desc' ? '▼' : '▲') : '';
  });
  statsPaintBody();
}

function statsPaintBody() {
  const tbody = document.getElementById('stats-tbody');
  if (!tbody) return;
  const cols = statsColumns(_statsExtras);
  const colCount = cols.length;
  const filtered = _statsRows.filter((row) => cols.every((col) => {
    const q = String(_statsFilters[col.key] || '').trim().toLocaleLowerCase('tr');
    if (!q) return true;
    return statsCellText(row, col).toLocaleLowerCase('tr').includes(q);
  }));
  const dir = _statsSort.dir === 'asc' ? 1 : -1;
  const sortCol = cols.find((col) => col.key === _statsSort.key) || cols.find((col) => col.key === 'calls');
  filtered.sort((a, b) => {
    if (!sortCol) return 0;
    if (sortCol.type === 'num') return (statsCellNum(a, sortCol) - statsCellNum(b, sortCol)) * dir;
    return statsCellText(a, sortCol).localeCompare(statsCellText(b, sortCol), 'tr') * dir;
  });
  const setSum = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  if (!filtered.length) {
    tbody.innerHTML = typeof mbEmptyRow === 'function' ? mbEmptyRow(colCount, 'ui.no_data_range') : `<tr><td colspan="${colCount}" class="mb-empty-hint">${t('ui.no_data_range')}</td></tr>`;
    setSum('stats-sum-calls', '0');
    setSum('stats-sum-appt', '0');
    setSum('stats-sum-neg', '0');
    setSum('stats-sum-conv', '0%');
    setSum('stats-sum-avg', '0:00');
    return;
  }
  const tot = { calls: 0, appointment: 0, negative: 0, callback: 0, no_answer: 0, voicemail: 0, dnc: 0, sec: 0, extra: {} };
  _statsExtras.forEach((col) => { tot.extra[col.key] = 0; });
  const body = filtered.map((row) => {
    tot.calls += row.calls;
    tot.appointment += row.appointment;
    tot.negative += row.negative;
    tot.callback += row.callback;
    tot.no_answer += row.no_answer;
    tot.voicemail += row.voicemail;
    tot.dnc += row.dnc;
    tot.sec += row.sec;
    _statsExtras.forEach((col) => { tot.extra[col.key] += Number(row.extra[col.key] || 0); });
    const num = (n, badge) => badge ? `<td><span class="badge ${badge}">${n}</span></td>` : `<td class="td-mono">${n}</td>`;
    return `<tr>
<td style="font-weight:700;">${statsEsc(row.agent)}</td>
<td style="font-size:11px;">${statsEsc(row.camp)}</td>
${num(row.calls)}
${num(row.appointment, 'badge-green')}
${num(row.negative, 'badge-red')}
${num(row.callback, 'badge-yellow')}
${num(row.no_answer, 'badge-gray')}
${num(row.voicemail, 'badge-gray')}
${num(row.dnc, 'badge-red')}
${_statsExtras.map((col) => num(row.extra[col.key] || 0)).join('')}
<td class="td-mono">${statsClock(row.avg)}</td>
<td><span style="font-weight:800;color:${row.conv >= 20 ? 'var(--green)' : row.conv >= 10 ? 'var(--yellow)' : 'var(--red)'};">${row.conv}%</span></td>
</tr>`;
  }).join('');
  const avgAll = tot.calls ? tot.sec / tot.calls : 0;
  const convAll = tot.calls ? Math.round(tot.appointment / tot.calls * 100) : 0;
  tbody.innerHTML = body + `<tr style="background:var(--bg-3);font-weight:800;border-top:2px solid var(--border);">
<td colspan="2" style="font-size:12px;font-weight:800;">${typeof t === 'function' ? t('stats.total') : 'TOPLAM'}</td>
<td class="td-mono">${tot.calls}</td>
<td><span class="badge badge-green">${tot.appointment}</span></td>
<td><span class="badge badge-red">${tot.negative}</span></td>
<td><span class="badge badge-yellow">${tot.callback}</span></td>
<td><span class="badge badge-gray">${tot.no_answer}</span></td>
<td><span class="badge badge-gray">${tot.voicemail}</span></td>
<td><span class="badge badge-red">${tot.dnc}</span></td>
${_statsExtras.map((col) => `<td class="td-mono">${tot.extra[col.key] || 0}</td>`).join('')}
<td class="td-mono">${statsClock(avgAll)}</td>
<td><span style="font-weight:800;color:var(--accent-text);">${convAll}%</span></td>
</tr>`;
  setSum('stats-sum-calls', String(tot.calls));
  setSum('stats-sum-appt', String(tot.appointment));
  setSum('stats-sum-neg', String(tot.negative));
  setSum('stats-sum-conv', `${convAll}%`);
  setSum('stats-sum-avg', statsClock(avgAll));
}

function statsCurrentRange() {
  const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : null;
  const ff = typeof getFirmFilter === 'function' ? getFirmFilter('&') : '';
  const dateFilter = document.getElementById('stats-date-f')?.value || 'today';
  const camp = document.getElementById('stats-camp-f')?.value || '';
  const agent = document.getElementById('stats-agent-f')?.value || '';
  const todayBiz = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().split('T')[0];
  let dateFrom = todayBiz;
  let dateTo = todayBiz;
  if (dateFilter === 'week') dateFrom = statsMonday(todayBiz);
  else if (dateFilter === 'month') dateFrom = `${String(todayBiz).slice(0, 8)}01`;
  else if (dateFilter === 'year') dateFrom = `${String(todayBiz).slice(0, 4)}-01-01`;
  else if (dateFilter === 'all') dateFrom = '2020-01-01';
  else if (dateFilter === 'custom') {
    dateFrom = document.getElementById('stats-date-from')?.value || dateFrom;
    dateTo = document.getElementById('stats-date-to')?.value || dateTo;
  }
  if (dateTo < dateFrom) { const swap = dateFrom; dateFrom = dateTo; dateTo = swap; }
  const gte = typeof mbInstantGte === 'function' ? mbInstantGte(dateFrom) : `${dateFrom}T00:00:00`;
  const lte = typeof mbInstantLte === 'function' ? mbInstantLte(dateTo) : `${dateTo}T23:59:59`;
  return { fid, ff, camp, agent, dateFrom, dateTo, gte, lte };
}

async function loadStats() {
if (typeof mbSyncStatsChrome === 'function') mbSyncStatsChrome();
if (window._statsReport && window._statsReport !== 'overview') return loadStatsReport();
if (typeof repStopLive === 'function') repStopLive();
renderFirmSelector('stats-firm-selector', loadStats);
const tbody = document.getElementById('stats-tbody');
if (tbody) tbody.innerHTML = typeof mbLoadingRow === 'function' ? mbLoadingRow(STATS_COL) : `<tr><td colspan="${STATS_COL}" class="mb-empty-hint">${t('ui.loading')}</td></tr>`;
try {
const range = statsCurrentRange();
const fid = range.fid;
await statsFillFilters(fid);
const ff = range.ff;
const campFilter = range.camp;
const agentFilter = range.agent;
const statsGte = range.gte;
const statsLte = range.lte;
const pulled = await statsPullPack(ff, statsGte, statsLte, campFilter, agentFilter);
const pack = pulled.pack;
const packRows = pack.rows || [];
const capEl = document.getElementById('stats-cap');
if (capEl) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  capEl.style.display = pulled.capped ? '' : 'none';
  capEl.textContent = pulled.capped
    ? (de ? `Nur die letzten ${STATS_CAP} Anrufe. Zeitraum eingrenzen.` : `Son ${STATS_CAP} arama gösteriliyor. Aralığı daralt.`)
    : '';
}
const groups = {};
if (typeof mbWarmCampShown === 'function') await mbWarmCampShown(packRows.map((r) => r.c));
packRows.forEach((r) => {
const agentId = r.a || 'unknown';
const campId  = r.c || 'unknown';
const key = `${agentId}__${campId}`;
if (!groups[key]) groups[key] = {
agent_id: agentId,
agent_name: r.nm || '',
is_ai: !!r.ai || r.role === 'ai',
campaign_id: campId,
campaign_name: (typeof mbCampShown === 'function' ? mbCampShown(undefined, r.c) : ''),
firm_id: r.f || null,
calls: 0,
sec: 0,
out: {},
booked: 0
};
const g = groups[key];
if (!g.agent_name && r.nm) g.agent_name = r.nm;
if (r.ai || r.role === 'ai') g.is_ai = true;
g.calls += r.n;
g.sec += r.sec;
g.out[r.o] = (g.out[r.o] || 0) + r.n;
});
const bookedRows = Array.isArray(pack.appts)
  ? pack.appts.map((x) => ({ agent_id: x.a, campaign_id: x.c, firm_id: x.f, n: Number(x.n) || 0, users: x.nm ? { name: x.nm } : null }))
  : await statsPullAppts(ff, statsGte, statsLte, campFilter, agentFilter);
if (typeof mbWarmCampShown === 'function') await mbWarmCampShown(bookedRows.map((a) => a.campaign_id));
bookedRows.forEach((a) => {
  const agentId = a.agent_id || 'unknown';
  const campId = a.campaign_id || 'unknown';
  const key = `${agentId}__${campId}`;
  if (!groups[key]) groups[key] = {
    agent_id: agentId,
    agent_name: a.users?.name || '',
    is_ai: false,
    campaign_id: campId,
    campaign_name: (typeof mbCampShown === 'function' ? mbCampShown(a.campaigns, a.campaign_id) : (a.campaigns?.name || '')),
    firm_id: a.firm_id || null,
    calls: 0,
    sec: 0,
    out: {},
    booked: 0,
  };
  if (!groups[key].agent_name && a.users?.name) groups[key].agent_name = a.users.name;
  if (!groups[key].campaign_name && a.campaigns?.name) {
    groups[key].campaign_name = typeof mbCampShown === 'function' ? mbCampShown(a.campaigns, a.campaign_id) : a.campaigns.name;
  }
  groups[key].booked += a.n == null ? 1 : a.n;
});
const rows = Object.values(groups).sort((a, b) => (b.booked - a.booked) || (b.calls - a.calls) || String(a.agent_name).localeCompare(String(b.agent_name), 'tr'));
const labelMap = await statsOutcomeLabels(packRows.map((r) => r.c));
const extraCounts = {};
packRows.forEach((r) => {
  if (STATS_STD.includes(r.o)) return;
  extraCounts[r.o] = (extraCounts[r.o] || 0) + r.n;
});
if (campFilter) {
  Object.keys(labelMap).forEach((key) => {
    if (!STATS_STD.includes(key) && extraCounts[key] == null) extraCounts[key] = 0;
  });
}
const extras = Object.keys(extraCounts)
  .sort((a, b) => (extraCounts[b] - extraCounts[a]) || statsExtraLabel(a, labelMap).localeCompare(statsExtraLabel(b, labelMap), 'tr'))
  .map((key) => ({ key, label: statsExtraLabel(key, labelMap) }));
_statsExtras = extras;
_statsRows = rows.map((r) => {
  const countOf = (key) => Number(r.out[key] || 0);
  const calls = r.calls;
  const booked = r.booked;
  const sec = r.sec;
  const extra = {};
  extras.forEach((col) => { extra[col.key] = countOf(col.key); });
  return {
    agent: `${r.is_ai ? '🤖 ' : ''}${r.agent_name || (r.agent_id === 'unknown' ? ((typeof currentLang !== 'undefined' && currentLang === 'de') ? 'Ohne Mitarbeiter (automatisch)' : 'Temsilcisiz (otomatik)') : String(r.agent_id).slice(0, 8))}${statsFirmSuffix(r.firm_id)}`,
    is_ai: !!r.is_ai,
    camp: r.campaign_name || (r.campaign_id === 'unknown' ? '—' : String(r.campaign_id).slice(0, 8)),
    calls,
    appointment: booked,
    negative: countOf('negative'),
    callback: countOf('callback'),
    no_answer: countOf('no_answer'),
    voicemail: countOf('voicemail'),
    dnc: countOf('dnc'),
    sec,
    avg: calls ? Math.round(sec / calls) : 0,
    conv: calls ? Math.round(booked / calls * 100) : 0,
    extra,
  };
});
statsRenderHead(extras);
statsPaintBody();
window._statsLabelMap = labelMap;
void statsPaintDetail(pack, fid);
} catch(e){ console.error(e); if(tbody) tbody.innerHTML = typeof mbErrorRow === 'function' ? mbErrorRow(STATS_COL, t('ui.error_prefix') + (e?.message || t('ui.unknown_error'))) : `<tr><td colspan="${STATS_COL}" class="mb-empty-hint" style="color:var(--red);">${typeof escapeHtml === 'function' ? escapeHtml(t('ui.error_prefix') + (e?.message || t('ui.unknown_error'))) : ''}</td></tr>`; }
}

function statsHms(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = n % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function statsBerlinHour(iso) {
  if (typeof mbBerlinHour === 'function') return mbBerlinHour(iso);
  try {
    const h = new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' });
    return Number(String(h).slice(0, 2));
  } catch (_) {
    return new Date(iso).getHours();
  }
}

function statsMatchRate(phone, rates) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const list = (rates || []).slice().sort((a, b) => String(b.prefix || '').length - String(a.prefix || '').length);
  return list.find((r) => digits.startsWith(String(r.prefix || '').replace(/\D/g, ''))) || null;
}

async function statsPaintDetail(pack, fid) {
  const host = document.getElementById('stats-detail');
  if (!host) return;
  const rows = pack?.rows || [];
  const byOut = {};
  const hours = Array.from({ length: 24 }, () => ({ n: 0, appt: 0 }));
  const byRole = {};
  rows.forEach((r) => {
    const key = r.o || 'other';
    if (!byOut[key]) byOut[key] = { n: 0, sec: 0 };
    byOut[key].n += r.n;
    byOut[key].sec += r.sec;
    const role = r.role || (r.ai ? 'ai' : 'agent');
    if (!byRole[role]) byRole[role] = { n: 0, appt: 0, sec: 0 };
    byRole[role].n += r.n;
    byRole[role].sec += r.sec;
    if (key === 'appointment') byRole[role].appt += r.n;
  });
  (pack?.hours || []).forEach((row) => {
    const h = Number(row.h);
    if (h >= 0 && h <= 23) {
      hours[h].n += Number(row.n) || 0;
      hours[h].appt += Number(row.appt) || 0;
    }
  });
  const total = Number(pack?.n) || 1;
  const outRows = Object.keys(byOut).sort((a, b) => byOut[b].n - byOut[a].n).map((key) => {
    let label = (typeof chOutcomeText === 'function' ? chOutcomeText(key, window._statsLabelMap) : '') || key;
    if (label === key) label = statsBuiltinLabel(key) || key;
    const share = Math.round(byOut[key].n / total * 100);
    return `<tr><td>${statsEsc(label)}</td><td>${byOut[key].n}</td><td>${statsEsc(statsHms(byOut[key].sec))}</td><td>${share}%</td></tr>`;
  }).join('');
  const maxHour = Math.max(1, ...hours.map((h) => h.n));
  const hourRows = hours.map((h, i) => ({ i, ...h })).filter((h) => h.n > 0).map((h) => {
    const w = Math.round(h.n / maxHour * 100);
    return `<div class="stats-hour"><span>${String(h.i).padStart(2, '0')}:00</span><span class="stats-hour-track"><span class="stats-hour-bar" style="width:${w}%"></span></span><span>${h.n}</span><span>${h.appt} ${statsEsc(t('stats.appt_short'))}</span></div>`;
  }).join('');
  const roleRows = Object.keys(byRole).sort().map((role) => {
    const label = typeof firmRoleLabel === 'function' ? firmRoleLabel(role) : role;
    return `<tr><td>${statsEsc(label)}</td><td>${byRole[role].n}</td><td>${byRole[role].appt}</td><td>${statsEsc(statsHms(byRole[role].sec))}</td></tr>`;
  }).join('');
  let costRows = `<tr><td colspan="4">${statsEsc(t('stats.cost_empty'))}</td></tr>`;
  if (fid) {
    const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public,currency`).catch(() => []);
    const firm = firms?.[0] || {};
    const rates = firm.settings?.billing?.rates;
    const cur = typeof normalizeCurrency === 'function' ? normalizeCurrency(firm.currency) : (firm.currency || 'EUR');
    if (Array.isArray(rates) && rates.length) {
      const bag = {};
      const slot = (pre) => {
        const rate = statsMatchRate(pre, rates);
        if (!rate) return null;
        const id = `${rate.prefix}|${rate.name || ''}`;
        if (!bag[id]) bag[id] = { name: rate.name || rate.prefix, prefix: rate.prefix, price: Number(rate.price) || 0, sec: 0, eur: 0 };
        return bag[id];
      };
      (pack?.paid || []).forEach((row) => {
        const line = slot(row.p);
        if (!line) return;
        line.sec += Number(row.sec) || 0;
        line.eur += Number(row.eur) || 0;
      });
      (pack?.open || []).forEach((row) => {
        const line = slot(row.p);
        if (!line) return;
        const n = Number(row.n) || 0;
        const sec = Number(row.sec) || 0;
        line.sec += sec * n;
        line.eur += n * (typeof mbCallEuros === 'function' ? (Number(mbCallEuros(row.p, sec, rates)) || 0) : 0);
      });
      const lines = Object.values(bag);
      if (lines.length) {
        costRows = lines.map((line) => {
          const money = line.eur;
          const shown = typeof formatMoney === 'function' ? formatMoney(money, cur) : money.toFixed(2);
          return `<tr><td>${statsEsc(line.prefix)}</td><td>${statsEsc(line.name)}</td><td>${statsEsc(statsHms(line.sec))}</td><td>${statsEsc(shown)}</td></tr>`;
        }).join('');
      }
    }
  }
  host.innerHTML = `
<div class="card"><div class="card-title">${statsEsc(t('stats.out_title'))}</div>
<div class="tbl-wrap"><table><thead><tr><th>${statsEsc(t('stats.col.result'))}</th><th>${statsEsc(t('stats.col.count'))}</th><th>${statsEsc(t('stats.col.time'))}</th><th>%</th></tr></thead><tbody>${outRows || `<tr><td colspan="4">${statsEsc(t('stats.none'))}</td></tr>`}</tbody></table></div></div>
<div class="card"><div class="card-title">${statsEsc(t('stats.hour_title'))}</div>
<div class="stats-hours">${hourRows || `<div class="firm-none">${statsEsc(t('stats.none'))}</div>`}</div></div>
<div class="card"><div class="card-title">${statsEsc(t('stats.role_title'))}</div>
<div class="tbl-wrap"><table><thead><tr><th>${statsEsc(t('stats.col.role'))}</th><th>${statsEsc(t('stats.col.count'))}</th><th>${statsEsc(t('stats.appt_short'))}</th><th>${statsEsc(t('stats.col.time'))}</th></tr></thead><tbody>${roleRows || `<tr><td colspan="4">${statsEsc(t('stats.none'))}</td></tr>`}</tbody></table></div></div>
<div class="card"><div class="card-title">${statsEsc(t('stats.cost_title'))}</div>
<div style="font-size:11px;color:var(--text-3);margin-bottom:8px;">${statsEsc(t('stats.cost_hint'))}</div>
<div class="tbl-wrap"><table><thead><tr><th>${statsEsc(t('stats.col.prefix'))}</th><th>${statsEsc(t('stats.col.dest'))}</th><th>${statsEsc(t('stats.col.time'))}</th><th>${statsEsc(t('stats.col.cost'))}</th></tr></thead><tbody>${costRows}</tbody></table></div></div>`;
}

const CH_CAP = 200;
const CH_PAGE = 25;
let _chPage = 0;
let _chTotal = 0;
let _chSearchTimer = 0;
let _chRows = [];
let _chSort = { key: 'when', dir: 'desc' };
let _chFilters = {};
let _chLabelMap = {};
let _chLoadGen = 0;

function chWhen(iso) {
  if (!iso) return '—';
  if (typeof mbFormatWall === 'function') {
    return mbFormatWall(iso, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  return new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function chStdOutcome(key) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const tr = { appointment: 'Randevu', negative: 'Olumsuz', callback: 'Geri Ara', voicemail: 'Telesekreter', no_answer: 'Cevap Yok', dnc: 'Kara Liste' };
  const deMap = { appointment: 'Termin', negative: 'Negativ', callback: 'Rückruf', voicemail: 'Mailbox', no_answer: 'Keine Antwort', dnc: 'Sperrliste' };
  return (de ? deMap : tr)[statsOutcomeKey(key)] || '';
}

function chOutcomeText(key, labelMap) {
  const std = chStdOutcome(key);
  if (std) return std;
  const extra = statsExtraLabel(statsOutcomeKey(key), labelMap || _chLabelMap);
  if (extra && !String(extra).startsWith('custom_') && extra !== key) return extra;
  if (typeof mbOutcomeShown === 'function') {
    const named = mbOutcomeShown(key);
    if (named) return named;
  }
  return extra && !String(extra).startsWith('custom_') ? extra : (extra === key ? extra : (extra || '—'));
}

function chNoteText(raw) {
  return String(raw || '').replace(/__test_sim__/g, ' ').replace(/\s+/g, ' ').trim();
}

function chSpanSec(start, end) {
  const a = start ? new Date(start).getTime() : 0;
  const b = end ? new Date(end).getTime() : 0;
  if (!a || !b || b <= a) return 0;
  return Math.max(0, Math.floor((b - a) / 1000));
}

function chDurSec(l) {
  const stored = Math.max(0, Number(l?.duration_sec ?? l?.duration_seconds ?? 0) || 0);
  if (stored > 0) return stored;
  return chSpanSec(l?.answered_at, l?.ended_at);
}

function chIsFakeRec(l) {
  if (typeof _isFakeRecordingRow === 'function') return _isFakeRecordingRow(l);
  if (String(l?.recording_url || '').trim()) return false;
  const notesRaw = String(l?.notes || '');
  if (l?.is_test === true || l?.is_inbound_test === true || notesRaw.includes('__test_sim__')) return true;
  if (typeof _testMode !== 'undefined' && _testMode) {
    const dur = chDurSec(l);
    if (dur >= 1 && dur <= 900 && !String(l?.telnyx_call_id || '').trim()) return true;
  }
  return false;
}

function chRecHtml(l) {
  if (l.recording_url && typeof mbRecPlayerHtml === 'function') return mbRecPlayerHtml(l.id, l.recording_url, chDurSec(l), typeof mbRecMeta === 'function' ? mbRecMeta(l) : null);
  if (chIsFakeRec(l) && typeof _fakeRecordingMarkup === 'function') return _fakeRecordingMarkup(l, 'chhist');
  return '<span style="color:var(--text-3);font-size:11px;">—</span>';
}

function chCopyPhone(el) {
  const phone = el?.getAttribute('data-phone') || '';
  if (phone && phone !== '—' && typeof copyToClipboard === 'function') copyToClipboard(phone, t('dash.ch.phone_copied'));
}

function chBadge(key) {
  const k = statsOutcomeKey(key);
  const label = statsEsc(chOutcomeText(key));
  const cls = k === 'appointment' ? 'badge-green' : (k === 'negative' || k === 'dnc') ? 'badge-red' : k === 'callback' ? 'badge-yellow' : 'badge-gray';
  return `<span class="badge ${cls}">${label}</span>`;
}

function chToday() {
  if (typeof mbZonedParts === 'function') {
    const p = mbZonedParts(new Date(), 'Europe/Istanbul');
    if (p.year && p.month && p.day) return `${p.year}-${p.month}-${p.day}`;
  }
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function chDayBound(day, end) {
  const wall = typeof mbWallToIso === 'function' ? mbWallToIso(`${day}T${end ? '23:59' : '00:00'}`, 'Europe/Istanbul') : '';
  if (!wall) return end ? `${day}T23:59:59` : `${day}T00:00:00`;
  if (!end) return wall;
  return new Date(new Date(wall).getTime() + 59999).toISOString();
}

function toggleCallHistoryRange() {
  const wrap = document.getElementById('ch-custom-range');
  if (wrap) wrap.style.display = 'flex';
}

function chQuickRange(key) {
  const sel = document.getElementById('ch-date-f');
  if (!sel) return;
  if (key === 'yesterday') {
    const base = new Date(`${chToday()}T12:00:00`);
    base.setDate(base.getDate() - 1);
    const day = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
    const df = document.getElementById('ch-date-from');
    const dt = document.getElementById('ch-date-to');
    if (df) df.value = day;
    if (dt) dt.value = day;
    sel.value = 'custom';
  } else {
    sel.value = key;
  }
  loadCallHistory();
}

function chSyncRange() {
  const today = chToday();
  const mode = document.getElementById('ch-date-f')?.value || 'today';
  let from = today;
  let to = today;
  if (mode === 'week') from = statsMonday(today);
  else if (mode === 'month') from = `${String(today).slice(0, 8)}01`;
  else if (mode === 'custom') {
    from = document.getElementById('ch-date-from')?.value || today;
    to = document.getElementById('ch-date-to')?.value || today;
  }
  if (to < from) { const swap = from; from = to; to = swap; }
  const df = document.getElementById('ch-date-from');
  const dt = document.getElementById('ch-date-to');
  if (df) df.value = from;
  if (dt) dt.value = to;
  return { from, to };
}

function chColumns() {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const pair = (key, tr, deLabel, type) => ({ key, tr, de: deLabel, label: de ? deLabel : tr, type });
  return [
    pair('id', 'ID', 'ID', 'text'),
    pair('dur', 'Süre', 'Dauer', 'num'),
    pair('rec', 'Ses kaydı', 'Aufnahme', 'text'),
    pair('name', 'Adı', 'Name', 'text'),
    pair('phone', 'Numara', 'Nummer', 'text'),
    pair('agent', 'Operatör', 'Operator', 'text'),
    pair('when', 'Arama zamanı', 'Anrufzeit', 'time'),
    pair('answer', 'Cevaplama', 'Annahme', 'time'),
    pair('end', 'Kapatma', 'Ende', 'time'),
    pair('work', 'Çalışma tipi', 'Arbeitsart', 'text'),
    pair('caller', 'Arayan numara', 'Anrufernummer', 'text'),
    pair('camp', 'Kuyruk', 'Warteschlange', 'text'),
    pair('cost', 'Ücret', 'Kosten', 'num'),
    pair('aicost', 'YZ ücreti', 'KI-Kosten', 'num'),
    pair('rate', 'Tarife', 'Tarif', 'text'),
    pair('outcome', 'Sonuç', 'Ergebnis', 'text'),
    pair('who', 'Sonlandıran', 'Aufgelegt von', 'text'),
    pair('note', 'Açıklama', 'Beschreibung', 'text'),
    pair('callid', 'Çağrı no', 'Anruf-Nr.', 'text'),
  ];
}

function chEuro(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '—';
  const text = num.toLocaleString('de-DE', { minimumFractionDigits: 6, maximumFractionDigits: 6 });
  return `${text} €`;
}

function chWorkText(value) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const map = {
    auto: de ? 'Automatischer Anruf' : 'Otomatik arama',
    manual: de ? 'Manueller Anruf' : 'Manuel arama',
    inbound: de ? 'Eingehender Anruf' : 'Gelen arama',
    ai_qc: de ? 'KI Qualität' : 'YZ kalite',
    ai_sales: de ? 'KI Termin' : 'YZ randevu',
  };
  return map[String(value || '')] || '—';
}

function chWhoText(value) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const map = {
    agent: de ? 'Operator' : 'Operatör',
    customer: de ? 'Kunde' : 'Müşteri',
    system: de ? 'System' : 'Sistem',
  };
  return map[String(value || '')] || '—';
}

function chAnswerIso(l) {
  if (l?.answered_at) return l.answered_at;
  if (chDurSec(l) > 0 && l?.started_at) return l.started_at;
  return '';
}

function chEndIso(l) {
  if (l?.ended_at) return l.ended_at;
  const start = l?.started_at ? new Date(l.started_at).getTime() : 0;
  const sec = chDurSec(l);
  if (start && sec) return new Date(start + sec * 1000).toISOString();
  return '';
}

function chMoney(l, ratesByFirm) {
  const stored = l?.cost_usd;
  const settled = l?.cost_settled === true;
  const hasStored = settled || (stored != null && stored !== '' && Number(stored) > 0);
  if (hasStored) {
    const n = Number(stored) || 0;
    return { n, text: chEuro(n), unit: '—' };
  }
  const sec = chDurSec(l);
  const rates = ratesByFirm && l?.firm_id ? (ratesByFirm[l.firm_id] || []) : [];
  if (sec > 0 && typeof mbCallEuros === 'function') {
    const n = Number(mbCallEuros(l.phone, sec, rates));
    if (Number.isFinite(n) && n > 0) return { n, text: chEuro(n), unit: '—' };
  }
  return { n: 0, text: '—', unit: '—' };
}

async function chFillFilters(fid) {
  const sig = fid || 'all';
  try {
    let cq = 'campaigns?select=id,name,firm_id&order=name.asc&limit=500';
    if (fid) cq += `&firm_id=eq.${fid}`;
    const camps = (await sb(cq).catch(() => [])) || [];
    await statsFillSelect('ch-camp-f', `c:${sig}:${camps.length}`, camps.map((c) => ({
      id: c.id,
      name: `${c.name || '—'}${statsFirmSuffix(c.firm_id)}`,
    })), 'Tüm Kampanyalar', 'Alle Kampagnen');
  } catch (e) { console.warn('ch camps', e); }
  try {
    let uq = 'users?select=id,name,firm_id,role&order=name.asc&limit=400';
    if (fid) uq += `&firm_id=eq.${fid}`;
    const users = (await sb(uq).catch(() => [])) || [];
    await statsFillSelect('ch-agent-f', `u:${sig}:${users.length}`, users.map((u) => ({
      id: u.id,
      name: `${u.role === 'ai' ? '🤖 ' : ''}${u.name || '—'}${statsFirmSuffix(u.firm_id)}`,
    })), 'Tüm temsilciler', 'Alle Mitarbeiter');
  } catch (e) { console.warn('ch agents', e); }
}

function chFillOutcomeSelect(labelMap, logs, campId) {
  const sel = document.getElementById('ch-outcome');
  if (!sel) return;
  const prev = sel.value;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const std = [
    ['appointment', 'Randevu', 'Termin'],
    ['negative', 'Olumsuz', 'Negativ'],
    ['callback', 'Geri Ara', 'Rückruf'],
    ['no_answer', 'Cevap Yok', 'Keine Antwort'],
    ['voicemail', 'Telesekreter', 'Mailbox'],
    ['dnc', 'Kara Liste', 'Sperrliste'],
  ];
  const extraKeys = new Set();
  (logs || []).forEach((l) => {
    const k = statsOutcomeKey(l.outcome);
    if (k && !STATS_STD.includes(k)) extraKeys.add(k);
  });
  if (campId) {
    Object.keys(labelMap || {}).forEach((k) => {
      if (k && !STATS_STD.includes(k)) extraKeys.add(k);
    });
  }
  if (prev && prev !== 'appointment' && !STATS_STD.includes(prev)) extraKeys.add(prev);
  const extras = [...extraKeys].sort((a, b) => statsExtraLabel(a, labelMap).localeCompare(statsExtraLabel(b, labelMap), 'tr'));
  const opt = (value, tr, deLabel) => `<option value="${statsEsc(value)}" data-tr="${statsEsc(tr)}" data-de="${statsEsc(deLabel)}">${statsEsc(de ? deLabel : tr)}</option>`;
  sel.innerHTML = opt('', 'Tüm Sonuçlar', 'Alle Ergebnisse')
    + std.map(([k, tr, d]) => opt(k, tr, d)).join('')
    + extras.map((k) => { const label = statsExtraLabel(k, labelMap); return opt(k, label, label); }).join('');
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

function chSearchClause(search) {
  const raw = String(search || '').trim().replace(/[%*,()]/g, '').slice(0, 32);
  if (!raw) return '';
  const star = encodeURIComponent(`*${raw}*`);
  return `&or=(phone.ilike.${star},operator_name.ilike.${star})`;
}

function chLogTail(ff, gte, lte, camp, agent, outcome, search) {
  const outcomeQ = !outcome ? ''
    : outcome === 'appointment' ? '&outcome=in.(appointment,appointment_done)'
    : `&outcome=eq.${encodeURIComponent(outcome)}`;
  const gteQ = encodeURIComponent(gte);
  const lteQ = encodeURIComponent(lte);
  return `${ff}&started_at=gte.${gteQ}&started_at=lte.${lteQ}${camp ? `&campaign_id=eq.${camp}` : ''}${agent ? `&agent_id=eq.${agent}` : ''}${outcomeQ}${chSearchClause(search)}`;
}

async function chCountLogs(tail) {
  if (typeof mbHeadCountExact !== 'function') return null;
  const n = await mbHeadCountExact(`call_logs?select=id${tail}`);
  return Number.isFinite(n) ? n : null;
}

async function chPullLogs(ff, gte, lte, camp, agent, outcome, search) {
  const tail = chLogTail(ff, gte, lte, camp, agent, outcome, search);
  const total = await chCountLogs(tail);
  const pages = Math.max(1, Math.ceil((Number(total) || 0) / CH_PAGE));
  if (_chPage > pages - 1) _chPage = pages - 1;
  if (_chPage < 0) _chPage = 0;
  const offset = _chPage * CH_PAGE;
  /* Embed varken order=...,id.desc PostgREST'te "id ambiguous" → 400. Yalnız started_at. */
  const fields = 'id,started_at,ended_at,dial_at,answered_at,outcome,agent_id,operator_name,ai_staff_id,campaign_id,firm_id,phone,caller_number,work_type,hangup_by,duration_sec,cost_usd,cost_settled,ai_cost,ai_cost_settled,contact_id,recording_url,notes,callback_at,telnyx_call_id';
  const legacy = 'id,started_at,ended_at,outcome,agent_id,campaign_id,firm_id,phone,duration_sec,cost_usd,contact_id,recording_url,notes,callback_at,telnyx_call_id';
  const rich = `call_logs?select=${fields},campaigns(name,telnyx_did)${tail}&order=started_at.desc&limit=${CH_PAGE}&offset=${offset}`;
  const plain = `call_logs?select=${legacy}${tail}&order=started_at.desc&limit=${CH_PAGE}&offset=${offset}`;
  let rows = null;
  try {
    rows = await sb(rich, { timeoutMs: 6000 });
  } catch (e) {
    rows = await sb(plain, { timeoutMs: 6000 });
  }
  const list = Array.isArray(rows) ? rows : [];
  return { rows: list, total: Number.isFinite(total) ? total : null };
}

function chPaintPager(shown) {
  const host = document.getElementById('ch-pager');
  if (!host) return;
  const total = Number.isFinite(_chTotal) ? _chTotal : null;
  const from = shown ? (_chPage * CH_PAGE) + 1 : 0;
  const to = shown ? from + shown - 1 : 0;
  const pages = Math.max(1, Math.ceil((total || shown || 1) / CH_PAGE));
  const label = document.getElementById('ch-page-label');
  if (label) {
    label.textContent = total == null
      ? `${from}–${to}`
      : `${from}–${to} / ${total}`;
  }
  const prev = document.getElementById('ch-prev');
  const next = document.getElementById('ch-next');
  if (prev) prev.disabled = _chPage <= 0;
  if (next) next.disabled = total == null ? shown < CH_PAGE : _chPage >= pages - 1;
  host.style.display = shown || total ? 'flex' : 'none';
}

function chGoPage(delta) {
  const step = Number(delta) || 0;
  if (!step) return;
  if (step > 0 && _chTotal == null) {
    _chPage += 1;
    void loadCallHistory(true);
    return;
  }
  const pages = Math.max(1, Math.ceil((Number(_chTotal) || 0) / CH_PAGE));
  const next = Math.min(pages - 1, Math.max(0, _chPage + step));
  if (next === _chPage) return;
  _chPage = next;
  void loadCallHistory(true);
}

function chSearchTyped() {
  clearTimeout(_chSearchTimer);
  _chSearchTimer = setTimeout(() => {
    _chPage = 0;
    void loadCallHistory(true);
  }, 400);
}

async function statsOutcomeAgg(ff, gte, lte, camp, agent) {
  const tail = `${ff}&started_at=gte.${encodeURIComponent(gte)}&started_at=lte.${encodeURIComponent(lte)}${camp ? `&campaign_id=eq.${camp}` : ''}${agent ? `&agent_id=eq.${agent}` : ''}`;
  const rows = await sb(`call_logs?select=outcome,duration_sec.sum(),id.count()${tail}`, { timeoutMs: 8000 });
  if (!Array.isArray(rows)) return null;
  const bag = {};
  let shaped = false;
  rows.forEach((row) => {
    const n = Number(row.count ?? row.id_count);
    const sec = Number(row.sum ?? row.duration_sec_sum);
    if (!Number.isFinite(n)) return;
    shaped = true;
    const key = statsOutcomeKey(row.outcome) || 'other';
    if (!bag[key]) bag[key] = { key, n: 0, sec: 0 };
    bag[key].n += n;
    bag[key].sec += Number.isFinite(sec) ? sec : 0;
  });
  if (!shaped && rows.length) return null;
  return Object.values(bag).sort((a, b) => b.n - a.n);
}

function chRenderHead() {
  const head = document.querySelector('#page-callhistory thead');
  if (!head) return;
  const cells = chColumns().map((col) => {
    const on = _chSort.key === col.key;
    const mark = on ? (_chSort.dir === 'desc' ? '▼' : '▲') : '';
    const val = statsEsc(_chFilters[col.key] || '');
    return `<th data-label="${statsEsc(col.label)}">
<button type="button" class="stats-sort${on ? ' is-on' : ''}" data-sort="${statsEsc(col.key)}"><span data-tr="${statsEsc(col.tr)}" data-de="${statsEsc(col.de)}">${statsEsc(col.label)}</span> <span class="stats-sort-mark">${mark}</span></button>
<input class="camp-col-filter" data-filter="${statsEsc(col.key)}" value="${val}" aria-label="${statsEsc(col.label)}">
</th>`;
  }).join('');
  head.innerHTML = `<tr>${cells}<th></th></tr>`;
  head.querySelectorAll('[data-sort]').forEach((btn) => { btn.onclick = () => chSortBy(btn.dataset.sort); });
  head.querySelectorAll('[data-filter]').forEach((inp) => {
    inp.oninput = () => { _chFilters[inp.dataset.filter] = inp.value; chPaint(); };
  });
}

function chSortBy(key) {
  if (_chSort.key === key && _chSort.dir === 'desc') _chSort = { key, dir: 'asc' };
  else _chSort = { key, dir: 'desc' };
  document.querySelectorAll('#page-callhistory [data-sort]').forEach((btn) => {
    const on = btn.dataset.sort === _chSort.key;
    btn.classList.toggle('is-on', on);
    const mark = btn.querySelector('.stats-sort-mark');
    if (mark) mark.textContent = on ? (_chSort.dir === 'desc' ? '▼' : '▲') : '';
  });
  chPaint();
}

function chPaint() {
  const tbody = document.getElementById('ch-tbody');
  if (!tbody) return;
  const cols = chColumns();
  const way = document.getElementById('ch-dir')?.value || '';
  const filtered = _chRows.filter((row) => {
    if (way === 'in' && row.workKey !== 'inbound') return false;
    if (way === 'out' && row.workKey === 'inbound') return false;
    return cols.every((col) => {
      const q = String(_chFilters[col.key] || '').trim().toLocaleLowerCase('tr');
      if (!q) return true;
      return chCellText(row, col.key).toLocaleLowerCase('tr').includes(q);
    });
  });
  const dir = _chSort.dir === 'asc' ? 1 : -1;
  const key = _chSort.key;
  filtered.sort((a, b) => {
    if (key === 'when' || key === 'answer' || key === 'end' || key === 'dur' || key === 'cost' || key === 'aicost') return ((a[key] || 0) - (b[key] || 0)) * dir;
    return chCellText(a, key).localeCompare(chCellText(b, key), 'tr', { numeric: true, sensitivity: 'base' }) * dir;
  });
  const span = cols.length + 1;
  if (!filtered.length) {
    const deq = typeof currentLang !== 'undefined' && currentLang === 'de';
    const mode = document.getElementById('ch-date-f')?.value || 'today';
    const chip = (key, tr, de) => `<button type="button" class="btn btn-ghost btn-sm" onclick="chQuickRange('${key}')">${deq ? de : tr}</button>`;
    const quick = `<div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;margin-top:10px;">${[
      chip('yesterday', 'Dün', 'Gestern'),
      mode === 'week' ? '' : chip('week', 'Bu hafta', 'Diese Woche'),
      mode === 'month' ? '' : chip('month', 'Bu ay', 'Dieser Monat'),
    ].join('')}</div>`;
    tbody.innerHTML = `<tr><td colspan="${span}" class="mb-empty-hint">${statsEsc(t('ui.no_records'))}${quick}</td></tr>`;
    return;
  }
  tbody.innerHTML = filtered.map((row) => {
    const l = row.raw;
    const openTitle = statsEsc(typeof t === 'function' ? t('dial.history_open') : 'Dialerde aç');
    const detail = l.contact_id ? `<button type="button" class="icon-btn" onclick="openContactDrawer('${statsEsc(l.contact_id)}')" title="${statsEsc(t('dash.contact_detail'))}"><i class="ph ph-magnifying-glass"></i></button><button type="button" class="icon-btn" onclick="openDialerForContact('${statsEsc(l.contact_id)}')" title="${openTitle}"><i class="ph ph-arrow-square-out"></i></button>` : '';
    return `<tr>${cols.map((col) => chCellHtml(row, col.key)).join('')}<td class="mc-actions">${detail}</td></tr>`;
  }).join('');
}

function chCellText(row, key) {
  if (key === 'dur') return row.durText || '';
  if (key === 'when') return row.whenText || '';
  if (key === 'answer') return row.answerText || '';
  if (key === 'end') return row.endText || '';
  if (key === 'rec') return row.recText || '';
  if (key === 'outcome') return row.outcomeText || '';
  if (key === 'cost') return row.costText || '';
  if (key === 'aicost') return row.aicostText || '';
  if (key === 'id') return row.idText || '';
  return String(row[key] || '');
}

function chCellHtml(row, key) {
  const l = row.raw;
  if (key === 'rec') return `<td>${chRecHtml(l)}</td>`;
  if (key === 'agent') {
    if (row.agentHtml) return `<td>${row.agentHtml}</td>`;
    return `<td>${typeof mbOperatorHtml === 'function' ? mbOperatorHtml(l, { fallback: row.agent }) : statsEsc(row.agent || '—')}</td>`;
  }
  if (key === 'outcome') {
    const cb = l.callback_at ? `<div class="ch-cb"><i class="ph ph-calendar"></i> ${statsEsc(chWhen(l.callback_at))}</div>` : '';
    return `<td>${chBadge(l.outcome)}${cb}</td>`;
  }
  if (key === 'phone' || key === 'caller') {
    const value = key === 'caller' ? row.caller : row.phone;
    return `<td class="td-mono" style="font-size:11px;cursor:pointer;" data-phone="${statsEsc(value)}" onclick="chCopyPhone(this)" title="${statsEsc(t('ai.staff.copy'))}">${statsEsc(value || '—')}</td>`;
  }
  if (key === 'note') {
    const note = row.note ? `<div class="ch-note" title="${statsEsc(row.note)}">${statsEsc(row.note)}</div>` : '<span style="color:var(--text-3);">—</span>';
    return `<td>${note}</td>`;
  }
  if (key === 'name') {
    const aiLine = typeof mbAiCallLogHtml === 'function' ? mbAiCallLogHtml(l) : '';
    return `<td class="mc-title" style="font-weight:600;">${statsEsc(row.name || '—')}${aiLine}</td>`;
  }
  if (key === 'id' || key === 'callid') return `<td class="td-mono" style="font-size:11px;" title="${statsEsc(key === 'id' ? l.id : (l.telnyx_call_id || ''))}">${statsEsc(chCellText(row, key) || '—')}</td>`;
  return `<td class="td-mono${key === 'when' ? ' mc-sub' : ''}" style="font-size:11px;">${statsEsc(chCellText(row, key) || '—')}</td>`;
}

async function loadCallHistory(keepPage) {
  if (keepPage !== true) _chPage = 0;
  const gen = ++_chLoadGen;
  const tbody = document.getElementById('ch-tbody');
  const colSpan = chColumns().length + 1;
  if (tbody) tbody.innerHTML = typeof mbLoadingRow === 'function' ? mbLoadingRow(colSpan) : `<tr><td colspan="${colSpan}" class="mb-empty-hint">${t('ui.loading')}</td></tr>`;
  try {
    if (typeof renderFirmSelector === 'function') renderFirmSelector('ch-firm-selector', loadCallHistory);
    const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : null;
    await chFillFilters(fid);
    if (gen !== _chLoadGen) return;
    toggleCallHistoryRange();
    const range = chSyncRange();
    const ff = getFirmFilter('&');
    const outcome = document.getElementById('ch-outcome')?.value || '';
    const agentFilter = document.getElementById('ch-agent-f')?.value || '';
    const campFilter = document.getElementById('ch-camp-f')?.value || '';
    const search = document.getElementById('ch-search')?.value || '';
    const gte = chDayBound(range.from, false);
    const lte = chDayBound(range.to, true);
    const pulled = await chPullLogs(ff, gte, lte, campFilter, agentFilter, outcome, search);
    if (gen !== _chLoadGen) return;
    const logs = pulled.rows || [];
    _chTotal = pulled.total;
    const capEl = document.getElementById('ch-cap');
    if (capEl) {
      capEl.style.display = 'none';
      capEl.textContent = '';
    }
    chPaintPager(logs.length);
    _chLabelMap = await statsOutcomeLabels(campFilter ? [campFilter] : logs.map((l) => l.campaign_id));
    const rateFirms = fid
      ? ((await sb(`firms?id=eq.${fid}&select=id,settings:settings_public`).catch(() => [])) || [])
      : ((await sb('firms?select=id,settings:settings_public&limit=200').catch(() => [])) || []);
    const ratesByFirm = {};
    rateFirms.forEach((firm) => { ratesByFirm[firm.id] = firm?.settings?.billing?.rates || []; });
    if (gen !== _chLoadGen) return;
    chFillOutcomeSelect(_chLabelMap, logs, campFilter);
    const contactNameById = {};
    try {
      const missingIds = [...new Set(logs
        .filter((l) => l?.contact_id && !(`${l.contacts?.first_name || ''} ${l.contacts?.last_name || ''}`.trim()))
        .map((l) => l.contact_id))];
      for (let i = 0; i < missingIds.length; i += 100) {
        const chunk = missingIds.slice(i, i + 100);
        if (!chunk.length) continue;
        const rows = await sb(`contacts?select=id,first_name,last_name&id=in.(${chunk.join(',')})`).catch(() => []);
        (rows || []).forEach((r) => {
          const nm = `${r.first_name || ''} ${r.last_name || ''}`.trim();
          if (nm) contactNameById[r.id] = nm;
        });
      }
    } catch (_) {}
    if (gen !== _chLoadGen) return;
    if (typeof mbWarmCampShown === 'function') await mbWarmCampShown(logs.map((l) => l.campaign_id));
    if (gen !== _chLoadGen) return;
    _chRows = logs.map((l) => {
      const sec = chDurSec(l);
      const phone = l.phone || l.contacts?.phone || '—';
      const name = `${l.contacts?.first_name || ''} ${l.contacts?.last_name || ''}`.trim() || contactNameById[l.contact_id] || phone;
      const answerIso = chAnswerIso(l);
      const endIso = chEndIso(l);
      const dialIso = l.dial_at || l.started_at;
      const money = chMoney(l, ratesByFirm);
      const aiN = l.ai_cost != null && l.ai_cost !== '' ? Number(l.ai_cost) || 0 : 0;
      const aiShown = l.ai_cost_settled === true || aiN > 0;
      const callNo = String(l.telnyx_call_id || '');
      return {
        raw: l,
        idText: String(l.id || '').replace(/-/g, '').slice(0, 8),
        when: new Date(dialIso).getTime() || 0,
        whenText: chWhen(dialIso),
        answer: answerIso ? new Date(answerIso).getTime() : 0,
        answerText: answerIso ? chWhen(answerIso) : '—',
        end: endIso ? new Date(endIso).getTime() : 0,
        endText: endIso ? chWhen(endIso) : '—',
        name,
        phone,
        caller: l.caller_number || l.campaigns?.telnyx_did || '—',
        agent: `${(typeof mbOperatorName === 'function' ? mbOperatorName(l) : (l.operator_name || l.users?.name || '—'))}${statsFirmSuffix(l.firm_id)}`,
        agentHtml: typeof mbOperatorHtml === 'function'
          ? `${mbOperatorHtml(l)}${statsFirmSuffix(l.firm_id) ? `<span class="ch-firm">${statsEsc(statsFirmSuffix(l.firm_id))}</span>` : ''}`
          : '',
        isAi: typeof mbIsAiOperator === 'function' ? mbIsAiOperator(l) : false,
        camp: typeof mbCampShown === 'function' ? mbCampShown(l.campaigns, l.campaign_id) : (l.campaigns?.name || '—'),
        work: chWorkText(l.work_type),
        workKey: l.work_type || '',
        who: chWhoText(l.hangup_by),
        dur: sec,
        durText: sec ? statsClock(sec) : '00:00',
        cost: money.n,
        costText: money.text,
        aicost: aiShown ? aiN : 0,
        aicostText: aiShown ? chEuro(aiN) : '—',
        rate: money.unit,
        recText: l.recording_url ? 'Kayıt' : '—',
        outcomeText: (!l.outcome && sec >= 3) ? ((typeof currentLang !== 'undefined' && currentLang === 'de') ? 'Gesprochen' : 'Konuşuldu') : chOutcomeText(l.outcome, _chLabelMap),
        note: chNoteText(l.notes),
        callid: callNo ? callNo.slice(0, 10) : '—',
      };
    });
    chRenderHead();
    chPaint();
  } catch (e) {
    console.error(e);
    if (gen !== _chLoadGen) return;
    if (tbody) {
      const msg = t('ui.error_prefix') + (e?.message || t('ui.unknown_error'));
      tbody.innerHTML = typeof mbErrorRow === 'function'
        ? mbErrorRow(colSpan, msg)
        : `<tr><td colspan="${colSpan}" class="mb-empty-hint" style="color:var(--red);">${statsEsc(msg)}</td></tr>`;
    }
  }
}

function mhQuick(key) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().split('T')[0];
  const shift = (day, n) => {
    const d = new Date(`${day}T12:00:00`);
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  let from = today;
  let to = today;
  if (key === 'yesterday') { from = shift(today, -1); to = from; }
  else if (key === 'week') from = typeof statsMonday === 'function' ? statsMonday(today) : shift(today, -6);
  const df = document.getElementById('mh-date-from');
  const dt = document.getElementById('mh-date-to');
  if (df) df.value = from;
  if (dt) dt.value = to;
  loadMyHistory();
}

function mhPaintSummary(rows, durOf) {
  const host = document.getElementById('mh-summary');
  if (!host) return;
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) { host.hidden = true; host.innerHTML = ''; return; }
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const talkSec = list.reduce((sum, l) => sum + durOf(l), 0);
  const appts = list.filter((l) => l.outcome === 'appointment' || l.outcome === 'appointment_done').length;
  const talked = list.filter((l) => durOf(l) >= 3).length;
  const mm = Math.floor(talkSec / 60);
  const cell = (label, value) => `<div class="mh-sum-card"><span>${label}</span><b>${value}</b></div>`;
  host.innerHTML = [
    cell(de ? 'Anrufe' : 'Çağrı', list.length),
    cell(de ? 'Erreicht' : 'Konuşulan', talked),
    cell(de ? 'Termine' : 'Randevu', appts),
    cell(de ? 'Gesprächszeit' : 'Konuşma süresi', de ? `${mm} Min` : `${mm} dk`),
  ].join('');
  host.hidden = false;
}

async function loadMyHistory() {
if (!currentUser) return;
const tbody = document.getElementById('my-tbody');
if (tbody) tbody.innerHTML = typeof mbLoadingRow === 'function' ? mbLoadingRow(8) : `<tr><td colspan="8" class="mb-empty-hint">${typeof t === 'function' ? t('ui.loading') : 'Yükleniyor...'}</td></tr>`;
try {
const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().split('T')[0];
const dateFrom = document.getElementById('mh-date-from')?.value || today;
const dateTo   = document.getElementById('mh-date-to')?.value   || today;
const mhGte = typeof mbInstantGte === 'function' ? mbInstantGte(dateFrom) : `${dateFrom}T00:00:00`;
const mhLte = typeof mbInstantLte === 'function' ? mbInstantLte(dateTo) : `${dateTo}T23:59:59`;
const search   = (document.getElementById('mh-search')?.value||'').toLowerCase();
const outcome  = document.getElementById('mh-outcome')?.value||'';
const gteQ = encodeURIComponent(mhGte);
const lteQ = encodeURIComponent(mhLte);
// +01:00 encode edilmezse PostgREST 400 → “İşlem tamamlanamadı”
let query = `call_logs?select=id,phone,started_at,ended_at,duration_sec,outcome,agent_id,campaign_id,contact_id,recording_url,notes,contacts(first_name,last_name,phone),campaigns(name)&agent_id=eq.${currentUser.id}`;
query += `&started_at=gte.${gteQ}&started_at=lte.${lteQ}`;
if (outcome) query += outcome === 'appointment' ? `&outcome=in.(appointment,appointment_done)` : `&outcome=eq.${encodeURIComponent(outcome)}`;
query += '&order=started_at.desc&limit=200';
const plain = `call_logs?select=id,phone,started_at,ended_at,duration_sec,outcome,agent_id,campaign_id,contact_id,recording_url,notes&agent_id=eq.${currentUser.id}&started_at=gte.${gteQ}&started_at=lte.${lteQ}${outcome ? (outcome === 'appointment' ? `&outcome=in.(appointment,appointment_done)` : `&outcome=eq.${encodeURIComponent(outcome)}`) : ''}&order=started_at.desc&limit=200`;
let logs = await sb(query, { timeoutMs: 12000 }).catch(() => null);
if (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(logs)) logs = null;
if (!Array.isArray(logs)) {
  logs = await sb(plain, { timeoutMs: 12000 }).catch(() => null);
  if (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(logs)) logs = null;
}
if (!Array.isArray(logs)) throw new Error(typeof t === 'function' ? t('api.err.generic') : 'İşlem tamamlanamadı. Tekrar deneyin.');
if (typeof mbWarmCampShown === 'function') await mbWarmCampShown((logs || []).map((l) => l.campaign_id));
const contactNameById = {};
try {
  const missingIds = [...new Set((logs || [])
    .filter((l) => l?.contact_id && !(`${l.contacts?.first_name || ''} ${l.contacts?.last_name || ''}`.trim()))
    .map((l) => l.contact_id)
  )];
  for (let i = 0; i < missingIds.length; i += 100) {
    const chunk = missingIds.slice(i, i + 100);
    if (!chunk.length) continue;
    const rows = await sb(`contacts?select=id,first_name,last_name&id=in.(${chunk.join(',')})`).catch(() => []);
    (rows || []).forEach((r) => {
      const nm = `${r.first_name || ''} ${r.last_name || ''}`.trim();
      if (nm) contactNameById[r.id] = nm;
    });
  }
} catch (_) {}
const logDurSec = (l) => Math.max(0, Number(l?.duration_sec ?? l?.duration_seconds ?? 0) || 0);
const isFakeRec = (l) => {
  if (typeof _isFakeRecordingRow === 'function') return _isFakeRecordingRow(l);
  const noRec = !String(l?.recording_url || '').trim();
  if (!noRec) return false;
  const notesRaw = String(l?.notes || '');
  const explicitTest =
    l?.is_test === true ||
    l?.is_inbound_test === true ||
    notesRaw.includes('__test_sim__');
  if (explicitTest) return true;
  if (typeof _testMode !== 'undefined' && _testMode) {
    const dur = logDurSec(l);
    const hasTelnyx = String(l?.telnyx_call_id || '').trim();
    if (dur >= 1 && dur <= 900 && !hasTelnyx) return true;
  }
  return false;
};
const recHtmlFor = (l) => {
  if (l.recording_url && typeof mbRecPlayerHtml === 'function') return mbRecPlayerHtml(l.id, l.recording_url, logDurSec(l), typeof mbRecMeta === 'function' ? mbRecMeta(l) : null);
  if (isFakeRec(l) && typeof _fakeRecordingMarkup === 'function') return _fakeRecordingMarkup(l, 'myhist');
  return '<span style="color:var(--text-3);font-size:11px;">—</span>';
};
const OM={
  appointment:`<span class="badge badge-green">${t('stats.appt_short')}</span>`,
  appointment_done:`<span class="badge badge-green">${t('stats.appt_short')}</span>`,
  negative:`<span class="badge badge-red">${t('camp.st.negative')}</span>`,
  callback:`<span class="badge badge-yellow">${t('camp.st.callback')}</span>`,
  voicemail:`<span class="badge badge-gray">${t('camp.st.voicemail')}</span>`,
  no_answer:`<span class="badge badge-gray">${t('camp.st.no_answer')}</span>`,
  busy:`<span class="badge badge-gray">${t('camp.st.busy')}</span>`,
  phone_off:`<span class="badge badge-gray">${t('camp.st.phone_off')}</span>`,
  stuck:`<span class="badge badge-gray">${t('camp.st.stuck')}</span>`,
  unused:`<span class="badge badge-gray">${t('camp.st.unused')}</span>`,
  dnc:'<span class="badge badge-red">DNC</span>'
};
let filtered = logs;
if (search) {
  filtered = logs.filter(l => {
    const name = `${l.contacts?.first_name||''} ${l.contacts?.last_name||''}`.toLowerCase();
    const phone = (l.phone||l.contacts?.phone||'').toLowerCase();
    return name.includes(search) || phone.includes(search);
  });
}
const tbody = document.getElementById('my-tbody');
mhPaintSummary(filtered, logDurSec);
if (!filtered.length) {
  tbody.innerHTML = typeof mbEmptyRow === 'function' ? mbEmptyRow(8, 'ui.no_records') : `<tr><td colspan="8" class="mb-empty-hint">${t('ui.no_records')}</td></tr>`;
  return;
}
tbody.innerHTML = filtered.map(l=>{
const dt = new Date(l.started_at).toLocaleString('tr-TR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const name =
  `${l.contacts?.first_name||''} ${l.contacts?.last_name||''}`.trim() ||
  contactNameById[l.contact_id] ||
  (l.phone || l.contacts?.phone || '—');
const phone = l.phone || l.contacts?.phone || '—';
const camp = typeof mbCampShown === 'function' ? mbCampShown(l.campaigns, l.campaign_id) : (l.campaigns?.name || '—');
const sec = logDurSec(l);
const dur = sec ? `${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}` : '—';
const cbInfo = l.callback_at ? `<div style="font-size:10px;color:var(--yellow);margin-top:2px;"><i class="ph ph-calendar" style="vertical-align:-2px;"></i> ${new Date(l.callback_at).toLocaleString('tr-TR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</div>` : '';
const customOutcome = typeof mbOutcomeShown === 'function' ? mbOutcomeShown(l.outcome, l.campaigns, l.campaign_id) : '';
const talkedOpen = !l.outcome && sec >= 3;
const outcomeHtml = talkedOpen
  ? `<span class="badge badge-gray">${t('ai.run.result.talked')}</span>`
  : (OM[l.outcome] || `<span class="badge badge-gray">${typeof escapeHtml === 'function' ? escapeHtml(customOutcome || l.outcome || '—') : (customOutcome || l.outcome || '—')}</span>`);
const recHtml = recHtmlFor(l);
const openTitle = typeof statsEsc === 'function' ? statsEsc(typeof t === 'function' ? t('dial.history_open') : 'Dialerde aç') : 'Dialerde aç';
const detailBtn = l.contact_id ? `<button class="icon-btn" onclick="openContactDrawer('${l.contact_id}')" title="${statsEsc(t('dash.contact_detail'))}"><i class="ph ph-magnifying-glass"></i></button><button class="icon-btn" onclick="openDialerForContact('${l.contact_id}')" title="${openTitle}"><i class="ph ph-arrow-square-out"></i></button>` : '';
const aiLine = typeof mbAiCallLogHtml === 'function' ? mbAiCallLogHtml(l) : '';
return `<tr>
<td class="td-mono mc-sub" style="font-size:11px;">${dt}</td>
<td class="mc-title" style="font-weight:600;">${name}${aiLine}</td>
<td class="td-mono" style="font-size:12px;cursor:pointer;" onclick="copyToClipboard('${phone}')" title="${statsEsc(t('ai.staff.copy'))}">${phone}</td>
<td style="font-size:11px;">${camp}</td>
<td class="td-mono" style="font-size:11px;">${dur}</td>
<td>${recHtml}</td>
<td>${outcomeHtml}${cbInfo}</td>
<td class="mc-actions">${detailBtn}</td>
</tr>`;
}).join('');
} catch(e){
  console.error(e);
  const tbody = document.getElementById('my-tbody');
  if (tbody) tbody.innerHTML = typeof mbErrorRow === 'function' ? mbErrorRow(8, (e?.message || t('camp.err'))) : `<tr><td colspan="8" class="mb-empty-hint">${e?.message || t('camp.err')}</td></tr>`;
}
}

function initStatsFilters() {
const storedRange = typeof mbEntryReportRange === 'function' ? mbEntryReportRange() : null;
if (storedRange) mbPaintReportRange(storedRange);
const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().split('T')[0];
const from = document.getElementById('stats-date-from');
const to   = document.getElementById('stats-date-to');
if (from && !from.value) from.value = today;
if (to && !to.value) to.value = today;
toggleCustomDateRange();
}


function initCallHistoryFilters() {
  const sel = document.getElementById('ch-date-f');
  if (sel) sel.value = 'today';
  const today = chToday();
  const from = document.getElementById('ch-date-from');
  const to = document.getElementById('ch-date-to');
  if (from) from.value = today;
  if (to) to.value = today;
  toggleCallHistoryRange();
  chSyncRange();
  if (typeof updateCallHistoryExportVisibility === 'function') updateCallHistoryExportVisibility();
}

function initMyHistoryFilters() {
const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().split('T')[0];
const from = document.getElementById('mh-date-from');
const to   = document.getElementById('mh-date-to');
if (from && !from.value) from.value = today;
if (to   && !to.value)   to.value   = today;
}

function toggleCustomDateRange() {
var val = document.getElementById("stats-date-f") ? document.getElementById("stats-date-f").value : "";
var wrap = document.getElementById("stats-custom-range");
if (wrap) wrap.style.display = val==="custom" ? "flex" : "none";
}

const _DASH_LIVE_STATUS = {
  on_call:  { tr: 'Aramada', de: 'Im Gespräch' },
  calling:  { tr: 'Aranıyor', de: 'Wählt' },
  ready:    { tr: 'Hazır', de: 'Bereit' },
  wrapping: { tr: 'Sonuç', de: 'Nacharbeit' },
  break:    { tr: 'Mola', de: 'Pause' },
  online:   { tr: 'Çevrimiçi', de: 'Online' },
  offline:  { tr: 'Çevrimdışı', de: 'Offline' },
};
const _DASH_LIVE_ORDER = { on_call: 0, calling: 1, wrapping: 2, ready: 3, break: 4, online: 5, offline: 6 };

function _dashLiveEsc(v) {
  return typeof escapeHtml === 'function' ? escapeHtml(v ?? '') : String(v ?? '');
}

const LIVE_AGE_HOLD_SEC = 30;
const LIVE_AGE_TAU_SEC = 220;

function liveAgeFromSec(sec) {
  const held = Math.max(0, (Number(sec) || 0) - LIVE_AGE_HOLD_SEC);
  return Math.max(0, Math.min(1, 1 - Math.exp(-held / LIVE_AGE_TAU_SEC)));
}

function liveHoldOfflineSince(id, iso) {
  if (!id) return iso || '';
  const key = String(id);
  window._mbOfflineSince = window._mbOfflineSince || {};
  const prev = window._mbOfflineSince[key] || '';
  const prevMs = new Date(prev).getTime();
  const nextMs = new Date(iso || '').getTime();
  if (Number.isFinite(prevMs) && (!Number.isFinite(nextMs) || nextMs >= prevMs)) return prev;
  window._mbOfflineSince[key] = iso || '';
  return iso || '';
}

function liveStateSinceIso(s) {
  if (!s) return '';
  if (typeof s === 'string') return s;
  const st = s.status;
  if (st !== 'offline' && s.agent_id && window._mbOfflineSince) delete window._mbOfflineSince[String(s.agent_id)];
  let iso = '';
  if (st === 'on_call') iso = s.call_started_at || s.call_start || '';
  else if (st === 'break') iso = s.break_start || '';
  else iso = s.updated_at || '';
  const seen = s.last_seen || '';
  const seenMs = new Date(seen).getTime();
  const fresh = Number.isFinite(seenMs) && mbNow() - seenMs <= (typeof mbLiveSeenMs === 'function' ? mbLiveSeenMs() : 90000);
  const isoMs = new Date(iso).getTime();
  if (fresh && (!Number.isFinite(isoMs) || mbNow() - isoMs > 86400000)) {
    const loginMs = new Date(s.login_at || '').getTime();
    if (Number.isFinite(loginMs) && mbNow() - loginMs <= 86400000) iso = s.login_at;
    else iso = seen;
  } else iso = iso || seen;
  if (st === 'offline') return liveHoldOfflineSince(s.agent_id, iso);
  return iso;
}

function liveStateAgeSec(s) {
  const iso = liveStateSinceIso(s);
  if (!iso) return 0;
  const sec = Math.floor((mbNow() - new Date(iso).getTime()) / 1000);
  return Number.isFinite(sec) && sec > 0 ? sec : 0;
}

function liveAgeUnit(s) {
  return liveAgeFromSec(liveStateAgeSec(s));
}

function liveClock(iso, de) {
  if (!iso) return '—';
  const sec = Math.floor((mbNow() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(sec) || sec < 0) return '—';
  /* Eski/stale oturumlar "201g 16sa" gibi görünmesin — canlı ekranda 24s üstü eski kabul */
  if (sec > 86400) return de ? '>24 Std' : '>24sa';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function compareLiveAgents(a, b) {
  const ra = _DASH_LIVE_ORDER[a.status] ?? 9;
  const rb = _DASH_LIVE_ORDER[b.status] ?? 9;
  if (ra !== rb) return ra - rb;
  const ageA = liveStateAgeSec(a);
  const ageB = liveStateAgeSec(b);
  const byAge = a.status === 'offline' ? ageA - ageB : ageB - ageA;
  if (byAge) return byAge;
  return String(a.agent_name || '').localeCompare(String(b.agent_name || ''), 'tr');
}

function livePaintAge(el) {
  if (!el) return;
  const iso = el.dataset.since || '';
  const age = iso ? liveAgeFromSec(liveStateAgeSec(iso)) : 0;
  el.style.setProperty('--live-age', age.toFixed(3));
  el.classList.toggle('live-tone--deep', age >= 0.55);
  const clock = el.querySelector('[data-clock]');
  if (clock) clock.textContent = liveClock(iso, (typeof currentLang !== 'undefined' && currentLang === 'de'));
}

function _dashLiveTick() {
  document.querySelectorAll('#live-agents [data-since]').forEach(livePaintAge);
}

const _LIVE_DOT = {
  on_call: '#4CAF50',
  calling: '#F59E0B',
  ready: '#FFB74D',
  wrapping: '#00BCD4',
  break: '#7E57C2',
  online: '#42A5F5',
  offline: '#9E9E9E',
};

function liveFloorStatuses() {
  return ['on_call', 'calling', 'ready', 'wrapping', 'break', 'online', 'offline'];
}

function liveFloorFilter() {
  if (!window._liveFloorOn) {
    // Çevrimdışı varsayılan kapalı: 20+ kart boyamak özette gürültü + gereksiz iş.
    window._liveFloorOn = { on_call: true, calling: true, ready: true, wrapping: true, break: true, online: true, offline: false };
  }
  if (window._liveFloorOn.calling == null) window._liveFloorOn.calling = true;
  if (window._liveFloorOn.online == null) window._liveFloorOn.online = true;
  if (window._liveFloorOn.offline == null) window._liveFloorOn.offline = false;
  return window._liveFloorOn;
}

function liveFloorAiOnly() {
  return !!window._liveFloorAiOnly;
}

function toggleLiveFloorAiOnly(force) {
  window._liveFloorAiOnly = typeof force === 'boolean' ? force : !window._liveFloorAiOnly;
  if (mbLivePageOn('page-dashboard')) mbRunLivePaint(_paintDashLive);
  if (mbLivePageOn('page-supervisor')) {
    mbRunLivePaint(() => {
      if (typeof _supRenderCards === 'function') _supRenderCards();
      if (typeof _supUpdateSummary === 'function') _supUpdateSummary();
    });
  }
  document.querySelectorAll('[data-live-ai-only]').forEach((btn) => {
    btn.classList.toggle('is-on', !!window._liveFloorAiOnly);
  });
}

function liveFloorLayout() {
  if (typeof mbIsPhone === 'function' && mbIsPhone()) return 'grid';
  try {
    const v = localStorage.getItem('mb-live-layout');
    return (v === 'rows' || v === 'strip') ? 'rows' : 'grid';
  } catch (_) {
    return 'grid';
  }
}

function _syncLiveLayoutButtons() {
  if (typeof mbSyncLiveRefreshControl === 'function') mbSyncLiveRefreshControl();
  const rows = liveFloorLayout() === 'rows';
  document.querySelectorAll('[data-live-layout]').forEach((btn) => {
    const mode = (btn.dataset.liveLayout === 'rows' || btn.dataset.liveLayout === 'strip') ? 'rows' : 'grid';
    btn.classList.toggle('is-on', rows ? mode === 'rows' : mode === 'grid');
  });
}

function _liveFlip(root, render) {
  if (!root || window._mbLiveInstant) {
    render();
    if (root) _syncLiveLayoutButtons();
    return;
  }
  const prev = new Map();
  root.querySelectorAll('[data-live-id]').forEach((el) => {
    prev.set(el.dataset.liveId, el.getBoundingClientRect());
  });
  render();
  root.querySelectorAll('[data-live-id]').forEach((el) => {
    const before = prev.get(el.dataset.liveId);
    if (!before) {
      el.classList.add('live-card--enter');
      return;
    }
    const after = el.getBoundingClientRect();
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    el.style.transition = 'none';
    requestAnimationFrame(() => {
      el.style.transition = 'transform .45s cubic-bezier(.33,1,.68,1)';
      el.style.transform = '';
      el.addEventListener('transitionend', () => {
        el.style.transition = '';
        el.style.transform = '';
      }, { once: true });
    });
  });
  _syncLiveLayoutButtons();
}

function setLiveFloorLayout(mode) {
  const next = (mode === 'rows' || mode === 'strip') ? 'rows' : 'grid';
  try { localStorage.setItem('mb-live-layout', next); } catch (_) {}
  if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
  _syncLiveLayoutButtons();
  if (mbLivePageOn('page-dashboard') && typeof _paintDashLive === 'function') mbRunLivePaint(_paintDashLive);
  if (mbLivePageOn('page-supervisor') && typeof _supRenderCards === 'function') mbRunLivePaint(_supRenderCards);
}

function mbLivePageOn(id) {
  return !!document.getElementById(id)?.classList.contains('active');
}

function mbRunLivePaint(fn) {
  window._mbLiveInstant = true;
  try { fn(); }
  catch (e) { console.warn('live paint', e); }
  finally { window._mbLiveInstant = false; }
}

function toggleLiveFloorStatus(st) {
  const on = liveFloorFilter();
  if (st === '*') liveFloorStatuses().forEach((k) => { on[k] = true; });
  else if (Object.prototype.hasOwnProperty.call(on, st)) on[st] = !on[st];
  // Çevrimdışı açılınca (veya hepsi) sunucudan tekrar çek — varsayılan sorguda offline yok.
  if (st === 'offline' || st === '*') {
    if (mbLivePageOn('page-dashboard') && typeof renderDashLiveAgents === 'function') void renderDashLiveAgents();
    if (mbLivePageOn('page-supervisor') && typeof _supFetchSessions === 'function') void _supFetchSessions();
  }
  if (mbLivePageOn('page-dashboard')) mbRunLivePaint(_paintDashLive);
  if (mbLivePageOn('page-supervisor')) {
    mbRunLivePaint(() => {
      if (typeof _supRenderCards === 'function') _supRenderCards();
      if (typeof _supUpdateSummary === 'function') _supUpdateSummary();
    });
  }
}

let _dashLiveCache = [];
let _dashLiveCamps = {};

async function mbFetchLiveFloor(firmId, includeOffline) {
  const fid = firmId
    || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '')
    || currentUser?.firm_id
    || '';
  if (!fid || typeof sb !== 'function') return null;
  // Canlı zemin dialer claim ile yarışmasın.
  if (typeof mbSbCongested === 'function' && mbSbCongested()) return window._mbLiveFloorPack || null;
  try {
    const raw = await sb('rpc/mb_live_floor', {
      method: 'POST',
      body: JSON.stringify({ p_firm: fid, p_offline: !!includeOffline }),
      timeoutMs: 10000,
      optional: true,
    });
    if (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(raw)) return window._mbLiveFloorPack || null;
    const pack = raw && raw.sessions ? raw : (Array.isArray(raw) ? raw[0] : null);
    return pack && typeof pack === 'object' ? pack : null;
  } catch (_) {
    return window._mbLiveFloorPack || null;
  }
}

function mbApplyLiveFloorPack(pack) {
  if (!pack || typeof pack !== 'object') return null;
  window._mbLiveFloorPack = pack;
  window._mbLiveFloorAt = Date.now();
  const camps = Array.isArray(pack.camps) ? pack.camps : [];
  const queues = Array.isArray(pack.queues) ? pack.queues : [];
  if (camps.length) {
    _dashLiveCamps = {};
    camps.forEach((c) => { if (c?.id) _dashLiveCamps[c.id] = c.name || ''; });
    window._dashCampsAt = Date.now();
  }
  if (queues.length) {
    window._mbQueueNames = window._mbQueueNames || {};
    window._mbQueueByCamp = {};
    queues.forEach((q) => {
      if (!q?.id) return;
      window._mbQueueNames[q.id] = q.name || '';
      if (!q.campaign_id) return;
      if (!window._mbQueueByCamp[q.campaign_id]) window._mbQueueByCamp[q.campaign_id] = [];
      if (q.name) window._mbQueueByCamp[q.campaign_id].push(q.name);
    });
    window._dashQueuesAt = Date.now();
  }
  const sessions = Array.isArray(pack.sessions) ? pack.sessions : [];
  return sessions;
}

async function renderDashLiveAgents() {
  const live = document.getElementById('live-agents');
  if (!live) return;
  const wantOff = typeof liveFloorFilter === 'function' && liveFloorFilter().offline === true;
  const firmId = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '') || currentUser?.firm_id || '';
  let sessions = null;
  const pack = await mbFetchLiveFloor(firmId, wantOff);
  if (pack) sessions = mbApplyLiveFloorPack(pack);
  // Tıkanmada RPC fail → REST yedek ateşleme (çift yük). Cache varsa onu boya.
  if (!Array.isArray(sessions) && !_dashLiveCache.length && !(typeof mbSbCongested === 'function' && mbSbCongested())) {
    const ff = (typeof getFirmFilter === 'function' ? getFirmFilter('&') : '') || '';
    const quick = { timeoutMs: 6000 };
    const cols = 'agent_id,agent_name,status,break_code,break_start,login_at,campaign_id,queue_id,firm_id,current_contact_id,current_contact_name,current_contact_phone,call_started_at,call_start,updated_at,last_seen';
    const scope = typeof mbLiveSessionScope === 'function' ? mbLiveSessionScope() : '';
    sessions = await sb(`agent_sessions?select=${cols}${scope}&order=agent_name.asc${ff}`, quick).catch(() => null);
  }
  if (!Array.isArray(sessions)) {
    if (_dashLiveCache.length) {
      _paintDashLive();
      return;
    }
    live.innerHTML = `<div class="mb-empty-hint" style="font-size:13px;">${typeof t === 'function' ? t('ui.no_active_agents') : 'Aktif temsilci yok'}</div>`;
    return;
  }
  _dashLiveCache = mbWithLiveStatus(sessions).slice().sort(compareLiveAgents);
  window._dashLiveCache = _dashLiveCache;
  // Hedef hat / pill’ler canlı liste ile aynı nabızda (pack/REST beklemeden).
  if (window._dashBriefSnap?.ops && typeof mbDashPaintPills === 'function') {
    const ops = window._dashBriefSnap.ops;
    if (pack && pack.ringing != null) ops.ringing = Number(pack.ringing) || 0;
    if (pack && Array.isArray(pack.pool) && pack.pool.length && typeof mbDashPoolText === 'function') {
      const text = mbDashPoolText(pack.pool, ops);
      if (text != null) ops.pool = text;
    }
    ops.liveSeats = _dashLiveCache;
    ops.ready = _dashLiveCache.filter((row) => row.status === 'ready').length;
    ops.onCall = _dashLiveCache.filter((row) => row.status === 'on_call').length;
    mbDashPaintPills(ops);
  }
  _paintDashLive();
}

function _paintDashLive() {
  const live = document.getElementById('live-agents');
  if (!live) return;
  try {
  const de = currentLang === 'de';
  const rows = _dashLiveCache;
  const count = (st) => rows.filter((s) => s.status === st).length;
  const sub = document.getElementById('dash-live-sub');
  if (sub) {
    const n = count('on_call');
    sub.textContent = de
      ? (n === 1 ? '1 aktives Gespräch' : `${n} aktive Gespräche`)
      : (n === 1 ? '1 kişi görüşmede' : `${n} kişi görüşmede`);
  }
  if (!rows.length) {
    live.innerHTML = `<div class="mb-empty-hint" style="font-size:13px;">${t('ui.no_active_agents')}</div>`;
    return;
  }
  const filter = liveFloorFilter();
  const aiOnly = liveFloorAiOnly();
  const allOn = liveFloorStatuses().every((st) => filter[st] !== false) && !aiOnly;
  const allLabel = de ? 'Alle' : 'Tümü';
  const aiLabel = de ? 'Nur KI' : 'Yalnız YZ';
  const chips = `<button type="button" class="live-filter live-filter--all${allOn ? ' is-all' : ''}" onclick="toggleLiveFloorStatus('*'); if(liveFloorAiOnly()) toggleLiveFloorAiOnly(false)">${allLabel}</button>`
    + `<button type="button" class="live-filter${aiOnly ? ' is-all' : ''}" data-live-ai-only="1" onclick="toggleLiveFloorAiOnly()"><span class="label">${aiLabel}</span></button>`
    + liveFloorStatuses().map((st) => {
      const info = _DASH_LIVE_STATUS[st];
      const label = de ? info.de : info.tr;
      const off = filter[st] === false ? ' inactive' : '';
      const dot = typeof mbLiveDot === 'function' ? mbLiveDot(st) : _LIVE_DOT[st];
      return `<button type="button" class="live-filter${off}" data-live-status="${st}" style="--dot:${dot}" onclick="toggleLiveFloorStatus('${st}')"><span class="dot"></span><span class="label">${count(st)} ${label}</span></button>`;
    }).join('');
  const visible = rows.filter((s) => {
    if (filter[s.status] === false) return false;
    if (aiOnly && !(typeof _supIsAiAgent === 'function' && _supIsAiAgent(s.agent_id))) return false;
    return true;
  });
  const isAdmin = mbIsFirmAdmin();
  const asRows = liveFloorLayout() === 'rows';
  const people = visible.map((s) => {
    const st = _DASH_LIVE_STATUS[s.status] ? s.status : 'offline';
    const info = _DASH_LIVE_STATUS[st];
    const label = de ? info.de : info.tr;
    const agentRaw = s.agent_name || '—';
    const agentAi = typeof _supIsAiAgent === 'function' && _supIsAiAgent(s.agent_id);
    const agentName = _dashLiveEsc(agentRaw);
    const avatar = agentAi
      ? (typeof mbAiMarkHtml === 'function' ? mbAiMarkHtml(st === 'offline' ? 'is-on-dark' : 'is-blink is-on-dark', s.agent_id) : _dashLiveEsc(String(agentRaw).trim().charAt(0).toUpperCase() || '?'))
      : _dashLiveEsc(String(agentRaw).trim().charAt(0).toUpperCase() || '?');
    const camp = _dashLiveEsc(_dashLiveCamps[s.campaign_id] || '—');
    const queueName = (window._mbQueueNames || {})[s.queue_id]
      || ((window._mbQueueByCamp || {})[s.campaign_id] || []).slice(0, 2).join(', ');
    const queue = _dashLiveEsc(queueName || '—');
    const withCustomer = st === 'on_call' || st === 'calling' || st === 'wrapping';
    const who = _dashLiveEsc(withCustomer ? (s.current_contact_name || '—') : '—');
    const phone = _dashLiveEsc(withCustomer ? (s.current_contact_phone || '—') : '—');
    const since = liveStateSinceIso(s);
    const age = liveAgeUnit(s);
    const deep = age >= 0.55 ? ' live-tone--deep' : '';
    const dur = liveClock(since, de);
    const aid = _dashLiveEsc(s.agent_id || '');
    const sinceAttr = _dashLiveEsc(since);
    const fullAttr = _dashLiveEsc(agentRaw);
    const actions = (isAdmin && typeof mbLiveActionsHtml === 'function') ? mbLiveActionsHtml(s) : '';
    if (asRows) {
      return `<div class="live-line live-line--${st}${deep}" data-live-id="${aid}" data-since="${sinceAttr}" style="--live-age:${age.toFixed(3)}">
        <div class="live-line-who"><span class="live-av${agentAi ? ' is-ai' : ''}">${avatar}</span><span class="live-name" data-full="${fullAttr}">${agentName}${agentAi && typeof mbLiveAiWatchBadge === 'function' ? mbLiveAiWatchBadge(s.agent_id) : ''}</span></div>
        <div class="live-status">${label}</div>
        <div class="live-dur" data-clock>${_dashLiveEsc(dur)}</div>
        <div class="live-line-clip">${who}</div>
        <div class="live-line-clip">${phone}</div>
        <div class="live-line-clip">${camp}</div>
        <div class="live-line-clip">${queue}</div>
        ${actions}
      </div>`;
    }
    const facts = `<div><dt>${de ? 'Kontakt' : 'Müşteri'}</dt><dd>${who}</dd></div>
         <div><dt>${de ? 'Nummer' : 'Numara'}</dt><dd>${phone}</dd></div>
         <div><dt>${de ? 'Kampagne' : 'Kampanya'}</dt><dd>${camp}</dd></div>
         <div><dt>${de ? 'Warteschlange' : 'Kuyruk'}</dt><dd>${queue}</dd></div>`;
    return `<article class="live-card live-card--${st}${deep}" data-live-id="${aid}" data-since="${sinceAttr}" style="--live-age:${age.toFixed(3)}">
      <div class="live-card-top">
        <div class="live-av${agentAi ? ' is-ai' : ''}"${agentAi ? ` title="${_dashLiveEsc(t('line.ai'))}"` : ''}>${avatar}</div>
        <div style="min-width:0;flex:1;"><div class="live-name" data-full="${fullAttr}">${agentName}${agentAi && typeof mbLiveAiWatchBadge === 'function' ? mbLiveAiWatchBadge(s.agent_id) : ''}</div><div class="live-status">${label}</div></div>
        <div class="live-dur" data-clock>${_dashLiveEsc(dur)}</div>
        ${actions}
      </div>
      <dl class="live-facts">${facts}</dl>
    </article>`;
  }).join('');
  const head = asRows ? `<div class="live-rows-head${isAdmin ? ' live-rows-head--act' : ''}">
      <span>${de ? 'Mitarbeiter' : 'Temsilci'}</span>
      <span>${de ? 'Status' : 'Durum'}</span>
      <span>${de ? 'Dauer' : 'Süre'}</span>
      <span>${de ? 'Kontakt' : 'Müşteri'}</span>
      <span>${de ? 'Nummer' : 'Numara'}</span>
      <span>${de ? 'Kampagne' : 'Kampanya'}</span>
      <span>${de ? 'Warteschlange' : 'Kuyruk'}</span>
      ${isAdmin ? `<span>${de ? 'Aktion' : 'İşlem'}</span>` : ''}
    </div>` : '';
  const board = visible.length
    ? (asRows
      ? `<div class="live-rows${isAdmin ? ' live-rows--act' : ''}">${head}${people}</div>`
      : `<div class="live-grid">${people}</div>`)
    : `<div class="mb-empty-hint" style="font-size:13px;">${de ? 'Keine Mitarbeiter in dieser Auswahl.' : 'Bu seçimde temsilci yok.'}</div>`;
  _liveFlip(live, () => {
    live.innerHTML = `<div class="live-filters">${chips}</div>${board}`;
    if (typeof mbAfterLivePaint === 'function') mbAfterLivePaint(live);
    else if (typeof mbFitLiveNames === 'function') requestAnimationFrame(() => mbFitLiveNames(live));
  });
  if (window._dashLiveTimer) clearInterval(window._dashLiveTimer);
  window._dashLiveTimer = setInterval(() => {
    if (!document.getElementById('page-dashboard')?.classList.contains('active')) return;
    _dashLiveTick();
  }, 1000);
  } catch (e) {
    console.warn('live', e);
    live.innerHTML = `<div class="mb-empty-hint" style="font-size:13px;">${currentLang === 'de' ? 'Live-Liste konnte nicht gezeichnet werden.' : 'Canlı liste çizilemedi.'}</div>`;
  }
}

async function remoteChangeAgentStatus(agentId, newStatus) {
try {
if (newStatus === 'offline') {
  await sb('rpc/mb_kick_user', { method: 'POST', body: JSON.stringify({ p_user: agentId }) });
  toast(currentLang === 'de' ? 'Sitzung beendet' : 'Oturum kapatıldı', 'ok');
} else {
await sb(`agent_sessions?agent_id=eq.${agentId}`,{
method:'PATCH', prefer:'return=minimal',
body: JSON.stringify({status:newStatus, updated_at:new Date().toISOString(), last_seen:new Date().toISOString()})
});
const _st = _DASH_LIVE_STATUS[newStatus];
const _lbl = _st ? (currentLang === 'de' ? _st.de : _st.tr) : newStatus;
toast(currentLang === 'de' ? `Status: ${_lbl}` : `Durum: ${_lbl}`, 'ok');
}
if (document.getElementById('page-dashboard')?.classList.contains('active')) await renderDashLiveAgents();
if (document.getElementById('page-supervisor')?.classList.contains('active') && typeof _supFetchSessions === 'function') await _supFetchSessions();
} catch(e) { toast(t('ui.error_prefix')+e.message,'err'); }
}

try {
  window.setLiveFloorLayout = setLiveFloorLayout;
  window.setLiveRefreshSec = setLiveRefreshSec;
  window.toggleLiveFloorStatus = toggleLiveFloorStatus;
  window.toggleLiveFloorAiOnly = toggleLiveFloorAiOnly;
  window.liveFloorAiOnly = liveFloorAiOnly;
  window._liveFlip = _liveFlip;
  window.liveFloorLayout = liveFloorLayout;
  window.liveFloorFilter = liveFloorFilter;
  window.compareLiveAgents = compareLiveAgents;
  window.liveStateSinceIso = liveStateSinceIso;
  window.liveStateAgeSec = liveStateAgeSec;
  window.liveAgeUnit = liveAgeUnit;
  window.liveClock = liveClock;
  window.livePaintAge = livePaintAge;
} catch (_) {}
