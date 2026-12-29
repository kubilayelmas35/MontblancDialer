// ─────────────────────────────────────────────
// API — Supabase REST iletişim katmanı
// ─────────────────────────────────────────────
function mbClampDialSpeed(value) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(10, n);
}

function mbAuthHeaders(extra) {
  return {
    apikey: SB_KEY,
    Authorization: `Bearer ${SB_KEY}`,
    'Content-Type': 'application/json',
    ..._mbRequestScopeHeaders(),
    ...(extra || {})
  };
}

function _mbSessionToken() {
  const base = (typeof _baseUser !== 'undefined' && _baseUser) ? _baseUser : null;
  const cur = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;
  const impersonating = !!(base && cur && base.id && cur.id && String(base.id) !== String(cur.id));
  if (impersonating && base.session_token) return String(base.session_token);
  const token = cur?.session_token || base?.session_token || '';
  return token ? String(token) : '';
}

function mbHumanDbError(status, detail) {
  let code = '';
  let message = '';
  const raw = String(detail || '');
  try {
    const parsed = JSON.parse(raw);
    code = String(parsed.code || '');
    message = String(parsed.message || '');
  } catch (_) {
    message = raw;
  }
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const say = (key, tr, deText) => {
    if (typeof t === 'function') {
      const translated = t(key);
      if (translated && translated !== key) return translated;
    }
    return de ? deText : tr;
  };
  if (code === '42501' || /row-level security/i.test(message)) {
    return say('api.err.rls', 'Bu işlem için yetkin yok. Çıkış yapıp tekrar gir.', 'Keine Berechtigung für diesen Vorgang. Bitte abmelden und erneut anmelden.');
  }
  if (Number(status) === 401 || Number(status) === 403 || /JWT|not_authenticated/i.test(message)) {
    return say('api.err.auth', 'Oturum geçersiz. Tekrar giriş yapın.', 'Sitzung ungültig. Bitte erneut anmelden.');
  }
  return say('api.err.generic', 'İşlem tamamlanamadı. Tekrar deneyin.', 'Vorgang fehlgeschlagen. Bitte erneut versuchen.');
}

function _mbRequestScopeHeaders(userOverride = null) {
  const u = userOverride || ((typeof currentUser !== 'undefined' && currentUser) ? currentUser : null);
  const h = {};
  const token = _mbSessionToken();
  if (token) h['x-mb-session'] = token;
  if (!u) return h;
  if (u.id) h['x-mb-user-id'] = String(u.id);
  if (u.firm_id) h['x-mb-firm-id'] = String(u.firm_id);
  if (u.role) h['x-mb-role'] = String(u.role);
  return h;
}

function _mbPathRoot(path) {
  return String(path || '').split('?')[0].trim();
}

function _mbScopedUserForRequest(path, method = 'GET') {
  const cur = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;
  const imp = (typeof _impersonation !== 'undefined' && _impersonation) ? _impersonation : null;
  const base = (typeof _baseUser !== 'undefined' && _baseUser) ? _baseUser : null;
  if (!cur || !imp || !base) return cur;
  const baseRole = String(base.role || '').toLowerCase();
  const isAdminBase = mbIsFirmAdmin(baseRole);
  if (!isAdminBase) return cur;
  const root = _mbPathRoot(path);
  const m = String(method || 'GET').toUpperCase();
  const adminScopedRoots = new Set(['campaigns', 'queues', 'agent_campaigns']);
  if (adminScopedRoots.has(root)) return base;
  // Temsil modunda agent RLS nedeniyle kontak listesi boş gelebilir;
  // dialer/test akışları için kontak okumayı base admin scope ile yap.
  if (root === 'contacts' && m === 'GET') return base;
  // Temsil modunda queue upload vb. yazma işlemlerinde admin bağlamını kullan.
  if (m !== 'GET' && (root === 'contacts' || root === 'queues' || root === 'campaigns')) return base;
  return cur;
}

const _mbAllCache = new Map();
const _mbAllFlight = new Map();
const _mbFetchEpoch = new Map();
const MB_ALL_TTL = 20000;
const _mbShare = new Map();
const _mbShareFlight = new Map();
const MB_SHARE_TTL = 45000;

function mbShareKey(path) {
  const text = String(path || '');
  const root = _mbPathRoot(text);
  if (root !== 'users' && root !== 'campaigns' && root !== 'firms') return '';
  if (/settings/i.test(text)) return '';
  if (!/select=id,name/.test(text)) return '';
  return text;
}

function mbShareDrop(root) {
  const name = String(root || '').split('?')[0];
  if (name !== 'users' && name !== 'campaigns' && name !== 'firms') return;
  for (const key of [..._mbShare.keys()]) {
    if (_mbPathRoot(key) === name) _mbShare.delete(key);
  }
  for (const key of [..._mbShareFlight.keys()]) {
    if (_mbPathRoot(key) === name) _mbShareFlight.delete(key);
  }
}

function mbFetchAllBase(path) {
  let base = String(path || '');
  base = base.replace(/([?&])limit=\d+/g, '').replace(/([?&])offset=\d+/g, '');
  base = base.replace(/\?&/g, '?').replace(/&&+/g, '&').replace(/[?&]$/, '');
  if (!/(?:^|[?&])order=/.test(base)) base += `${base.includes('?') ? '&' : '?'}order=id.asc`;
  return base;
}

function mbForgetFetch(root) {
  const name = String(root || '').split('?')[0];
  if (!name) return;
  _mbFetchEpoch.set(name, (_mbFetchEpoch.get(name) || 0) + 1);
  for (const key of [..._mbAllCache.keys()]) {
    if (key === name || key.startsWith(`${name}?`)) _mbAllCache.delete(key);
  }
}

function mbCollectPages(bag, size, max) {
  const all = [];
  const seen = new Set();
  const pages = new Set();
  const offsets = [...bag.keys()].sort((a, b) => a - b);
  for (const offset of offsets) {
    const rows = Array.isArray(bag.get(offset)) ? bag.get(offset) : [];
    const sig = rows.map((row) => (row && row.id != null ? String(row.id) : JSON.stringify(row))).join('|');
    if (rows.length && pages.has(sig)) break;
    if (rows.length) pages.add(sig);
    let added = 0;
    rows.forEach((row) => {
      const id = row && row.id != null ? String(row.id) : '';
      if (id) {
        if (seen.has(id)) return;
        seen.add(id);
      }
      all.push(row);
      added += 1;
    });
    if (rows.length < size || added === 0) break;
    if (offset + size >= max) {
      all.capped = true;
      break;
    }
  }
  return all;
}

async function mbGetPage(base, offset, size) {
  const sep = base.includes('?') ? '&' : '?';
  const url = `${base}${sep}limit=${size}&offset=${offset}`;
  let err = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const rows = await sb(url);
      return Array.isArray(rows) ? rows : [];
    } catch (e) {
      err = e;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw err;
}

async function mbFetchAllNow(base, maxRows) {
  const size = 1000;
  const max = Math.max(size, Number(maxRows) > 0 ? Number(maxRows) : 8000);
  // İki sayfa birden inince dialer ile aynı anda veritabanını dolduruyordu. Liste tek tek iner.
  const wave = 1;
  const bag = new Map();
  const first = await mbGetPage(base, 0, size);
  bag.set(0, first);
  if (first.length < size) return mbCollectPages(bag, size, max);
  let next = size;
  while (next < max) {
    if (typeof mbSbCongested === 'function' && mbSbCongested()) break;
    const offsets = [];
    for (let i = 0; i < wave && next < max; i += 1) {
      offsets.push(next);
      next += size;
    }
    const parts = await Promise.all(offsets.map(async (offset) => ({ offset, rows: await mbGetPage(base, offset, size) })));
    let stop = false;
    parts.sort((a, b) => a.offset - b.offset).forEach((part) => {
      if (stop) return;
      bag.set(part.offset, part.rows);
      if (part.rows.length < size) stop = true;
    });
    if (stop) break;
  }
  return mbCollectPages(bag, size, max);
}

async function mbFetchAll(path, opts) {
  const base = mbFetchAllBase(path);
  const root = _mbPathRoot(base);
  const fresh = !!(opts && opts.fresh);
  const maxRows = Number(opts && opts.max) > 0 ? Number(opts.max) : 8000;
  if (!fresh) {
    const hit = _mbAllCache.get(base);
    if (hit && Date.now() - hit.at < MB_ALL_TTL && hit.max === maxRows) return hit.rows;
    const flight = _mbAllFlight.get(base);
    if (flight) return flight;
  }
  const epoch = _mbFetchEpoch.get(root) || 0;
  const job = mbFetchAllNow(base, maxRows).then((rows) => {
    if ((_mbFetchEpoch.get(root) || 0) === epoch) {
      _mbAllCache.set(base, { at: Date.now(), rows, max: maxRows });
      if (_mbAllCache.size > 40) {
        const oldest = _mbAllCache.keys().next().value;
        if (oldest) _mbAllCache.delete(oldest);
      }
    }
    return rows;
  });
  _mbAllFlight.set(base, job);
  job.finally(() => {
    if (_mbAllFlight.get(base) === job) _mbAllFlight.delete(base);
  });
  return job;
}

// Dialer / kart için yeterli kolon — select=* yerine
const MB_CONTACT_CARD_SELECT = 'id,firm_id,campaign_id,queue_id,phone,phone2,first_name,last_name,plz,city,address,notes,status,attempt_count,last_called_at,locked_by,extra';
const MB_CONTACT_CARD_SELECT_Q = `${MB_CONTACT_CARD_SELECT},queues(name,status)`;

const _sbLane = { n: 0, q: [], urgent: [] };
// 6 paralel DB’yi şişiriyordu; dialer + admin aynı anda 4 yeter.
const SB_LANE_MAX = 4;
let _sbBusyStrike = 0;
let _sbBusyUntil = 0;

// Sadece gerçek tıkanmada true. Şerit dolu ≠ çöküş.
function mbSbCongested() {
  return Date.now() < _sbBusyUntil;
}

function sbMarkBusy() {
  _sbBusyStrike += 1;
  // Daha erken “sıkışık” say: admin ağır işleri dursun, dialer devam etsin.
  if (_sbBusyStrike >= 3) _sbBusyUntil = Date.now() + 8000;
}

function sbMarkOk() {
  _sbBusyStrike = 0;
  if (Date.now() > _sbBusyUntil) _sbBusyUntil = 0;
}

function mbBusyEmpty() {
  const rows = [];
  Object.defineProperty(rows, '_mbBusy', { value: true });
  return rows;
}

function mbIsBusyEmpty(rows) {
  return Array.isArray(rows) && rows._mbBusy === true;
}

function sbIsUrgent(path, method, opts) {
  if (opts && opts.urgent) return true;
  const root = _mbPathRoot(path);
  const m = String(method || 'GET').toUpperCase();
  // Toplu session GET (admin canlı/ops) dialer nabzını boğmasın.
  // Acil: yazma + kendi agent satırı.
  if (root === 'agent_sessions') {
    if (m !== 'GET' && m !== 'HEAD') return true;
    const uid = (typeof currentUser !== 'undefined' && currentUser?.id) ? String(currentUser.id) : '';
    if (uid && String(path || '').includes(`agent_id=eq.${uid}`)) return true;
    return false;
  }
  if (root === 'pending_transfers') return true;
  if (root === 'contacts' && m !== 'GET' && m !== 'HEAD') return true;
  if (root === 'call_logs' && (m === 'POST' || m === 'PATCH')) return true;
  // mb_camp_counts / live_floor acil değil — dialer pool/claim öncelikli.
  if (root === 'rpc' && /mb_pool|mb_claim|mb_amd|sip/i.test(String(path || ''))) return true;
  if (root === 'contacts' && typeof dialerStatus === 'string'
    && ['ready', 'calling', 'on_call', 'wrapping'].includes(dialerStatus)) return true;
  return false;
}

function sbRelease() {
  _sbLane.n = Math.max(0, _sbLane.n - 1);
  const item = _sbLane.urgent.shift() || _sbLane.q.shift();
  if (item) item.go();
}

function sbAcquire(waitMs, urgent) {
  if (_sbLane.n < SB_LANE_MAX) {
    _sbLane.n += 1;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const item = {
      go() {
        clearTimeout(item.timer);
        _sbLane.n += 1;
        resolve();
      },
    };
    item.timer = setTimeout(() => {
      _sbLane.q = _sbLane.q.filter((row) => row !== item);
      _sbLane.urgent = _sbLane.urgent.filter((row) => row !== item);
      reject(new Error('busy'));
    }, waitMs);
    if (urgent) _sbLane.urgent.push(item);
    else _sbLane.q.push(item);
  });
}

async function sb(path, opts={}) {
const method = String(opts?.method || 'GET').toUpperCase();
const read = method === 'GET' || method === 'HEAD';
const urgent = sbIsUrgent(path, method, opts);
const shareKey = read ? mbShareKey(path) : '';
if (!read) mbShareDrop(_mbPathRoot(path));
if (method === 'POST' && _mbPathRoot(path) === 'appointments') window._mbApptAddAt = Date.now();
if (shareKey) {
  const hit = _mbShare.get(shareKey);
  if (hit && Date.now() - hit.at < MB_SHARE_TTL) {
    return Array.isArray(hit.rows) ? hit.rows.slice() : hit.rows;
  }
  const flight = _mbShareFlight.get(shareKey);
  if (flight) return flight;
}
const timeoutMs = Number(opts.timeoutMs || (read ? (urgent ? 6000 : 8000) : 20000));
if (shareKey) {
  const job = sbRead(path, opts, method, read, timeoutMs, urgent);
  _mbShareFlight.set(shareKey, job);
  job.finally(() => {
    if (_mbShareFlight.get(shareKey) === job) _mbShareFlight.delete(shareKey);
  });
  return job;
}
return sbRead(path, opts, method, read, timeoutMs, urgent);
}

const _mbClockSamples = [];
window._mbClockOffset = 0;

function mbNoteServerClock(res, sentAt) {
  const serverMs = Date.parse(res?.headers?.get?.('date') || '');
  const gotAt = Date.now();
  if (!Number.isFinite(serverMs) || gotAt - sentAt > 3000) return;
  _mbClockSamples.push(serverMs + 500 - (sentAt + gotAt) / 2);
  if (_mbClockSamples.length > 7) _mbClockSamples.shift();
  const sorted = _mbClockSamples.slice().sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)];
  window._mbClockOffset = Math.abs(mid) >= 2000 ? Math.round(mid) : 0;
}

function mbNow() {
  return Date.now() + (Number(window._mbClockOffset) || 0);
}

const MB_SESSION_TIME_KEYS = ['last_seen', 'updated_at', 'break_start', 'call_started_at', 'call_start', 'login_at'];

function mbServerTimeBody(path, body) {
  const off = Number(window._mbClockOffset) || 0;
  if (!off || typeof body !== 'string' || _mbPathRoot(path) !== 'agent_sessions') return body;
  let data;
  try { data = JSON.parse(body); } catch (_) { return body; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return body;
  const local = Date.now();
  MB_SESSION_TIME_KEYS.forEach((key) => {
    const ms = typeof data[key] === 'string' ? Date.parse(data[key]) : NaN;
    if (Number.isFinite(ms) && Math.abs(ms - local) < 600000) data[key] = new Date(ms + off).toISOString();
  });
  return JSON.stringify(data);
}

async function sbRead(path, opts, method, read, timeoutMs, urgent) {
const shareKey = read ? mbShareKey(path) : '';
let held = false;
// Dialer urgent kısa bekler; diğerleri orta — 15 sn “her sekme dondu” hissi olmasın.
const waitMs = urgent ? (read ? 8000 : 15000) : (read ? 5000 : 10000);
const acquireAt = Date.now();
try {
  await sbAcquire(waitMs, !!urgent);
  held = true;
} catch (_) {
  // Sekme uyuyunca sıra zamanlayıcısı geç uyanır; bu gerçek tıkanma değildir.
  const lateLane = Date.now() - acquireAt > waitMs + 2500;
  if (lateLane && read && !opts._mbLaneRetry) {
    return sbRead(path, { ...opts, _mbLaneRetry: true }, method, read, timeoutMs, urgent);
  }
  if (!lateLane) {
    sbMarkBusy();
    mbOpsNote('db_busy', waitMs, `sıra dolu ${_mbPathRoot(path)}`);
  }
  // optional: pill/istatistik. Diğerleri tagged busy — caller eski veriyi korusun.
  if (!urgent && read && opts.strict !== true) {
    if (opts.optional === true) return mbBusyEmpty();
    return mbBusyEmpty();
  }
  throw new Error(`İstek sırası dolu: ${path}`);
}
const ctrl = new AbortController();
const t = setTimeout(() => ctrl.abort(), timeoutMs);
let r;
const scopedUser = _mbScopedUserForRequest(path, method);
const sentAt = Date.now();
try {
  r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...opts,
    ...(read ? {} : { body: mbServerTimeBody(path, opts.body) }),
    signal: opts.signal || ctrl.signal,
    headers: {
      'apikey': SB_KEY,
      'Authorization': `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': opts.prefer || 'return=representation',
      ..._mbRequestScopeHeaders(scopedUser),
      ...(opts.headers||{})
    }
  });
} catch (e) {
  const waited = Date.now() - sentAt;
  if (e?.name === 'AbortError') {
    // Limit dolmadan sayfa durduysa iptal, sunucu gecikmesi değildir. Okumayı bir kez yinele.
    const lateAbort = waited > timeoutMs + 2500;
    if (lateAbort && read && !opts.signal && !opts._mbPauseRetry) {
      clearTimeout(t);
      if (held) { sbRelease(); held = false; }
      return sbRead(path, { ...opts, _mbPauseRetry: true }, method, read, timeoutMs, urgent);
    }
    if (!lateAbort) {
      sbMarkBusy();
      if (!opts.signal) mbOpsNote('api_fail', waited, `zaman aşımı ${_mbPathRoot(path)}`);
    }
    throw new Error(`İstek zaman aşımı (${timeoutMs}ms): ${path}`);
  }
  if (!mbOpsPauseNoise(waited)) mbOpsNote('api_fail', waited, `bağlantı ${_mbPathRoot(path)}`);
  throw e;
} finally {
  clearTimeout(t);
  if (held) sbRelease();
}
sbMarkOk();
mbNoteServerClock(r, sentAt);
const tookMs = Date.now() - sentAt;
if (tookMs >= MB_OPS_SLOW_MS && !mbOpsPauseNoise(tookMs)) mbOpsNote('api_slow', tookMs, `${method} ${_mbPathRoot(path)}`);
if (Number(r.status) >= 500 || Number(r.status) === 429) mbOpsNote('api_fail', tookMs, `${r.status} ${_mbPathRoot(path)}`);
if (!r.ok) {
  let detail = '';
  try { detail = await r.text(); } catch (_) {}
  // Temsil modunda bazı RLS-korumalı endpointler 401/403 dönebilir.
  // Hızlı çözüm: UI'ı kırmamak için bu çağrılarda boş sonuç döndür.
  try {
    const inImpersonation = (typeof _impersonation !== 'undefined' && !!_impersonation);
    const status = Number(r.status || 0);
    if (inImpersonation && (status === 401 || status === 403)) {
      const p = String(path || '');
      const softFailPrefixes = ['chat_group_members', 'payroll_fx_rates'];
      if (softFailPrefixes.some((x) => p.startsWith(x))) {
        const method = String(opts?.method || 'GET').toUpperCase();
        if (method === 'GET') return [];
        return null;
      }
    }
  } catch (_) {}
  console.error(`Supabase error (${r.status}) @ ${path}: ${detail || r.statusText || 'HTTP_ERROR'}`);
  const authFail = /42501|row-level security/i.test(detail || '') || Number(r.status) === 401 || Number(r.status) === 403;
  if (authFail && !String(path || '').includes('mb_whoami') && typeof mbEnsureSession === 'function') {
    mbEnsureSession({ force: true }).catch(() => {});
  }
  throw new Error(mbHumanDbError(r.status, detail));
}
if (method !== 'GET' && method !== 'HEAD') mbForgetFetch(_mbPathRoot(path));
if (r.status === 204) return null;
const txt = await r.text();
if (!txt || !txt.trim()) return null;
try {
  const parsed = JSON.parse(txt);
  if (shareKey && parsed != null) _mbShare.set(shareKey, { at: Date.now(), rows: parsed });
  return parsed;
} catch(e) { return null; }
}

async function sbUpsert(table, data, onConflict) {
try {
const scopeHeaders = _mbRequestScopeHeaders(_mbScopedUserForRequest(table, 'POST'));
const res = await fetch(`${SB_URL}/rest/v1/${table}`, {
method: 'POST',
headers: {
'apikey': SB_KEY, 'Authorization': `Bearer ${SB_KEY}`,
'Content-Type': 'application/json',
'Prefer': `resolution=merge-duplicates,return=minimal`,
...scopeHeaders,
'on-conflict': onConflict || 'id'
},
body: JSON.stringify(data)
});
if (res.ok || res.status === 409) {
  mbForgetFetch(_mbPathRoot(table));
  mbShareDrop(_mbPathRoot(table));
}
// 409 conflict durumunda PATCH ile dene
if (res.status === 409 && data[onConflict]) {
await fetch(`${SB_URL}/rest/v1/${table}?${onConflict}=eq.${data[onConflict]}`, {
method: 'PATCH',
headers: {'apikey':SB_KEY,'Authorization':`Bearer ${SB_KEY}`,'Content-Type':'application/json','Prefer':'return=minimal', ...scopeHeaders},
body: JSON.stringify(data)
});
}
} catch(e) { console.warn('upsert err:', e); }
}

function mbStampLogin(data, prev) {
  if (!data?.status || data.status === 'offline') return;
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : '';
  const day = prev?.login_at && typeof mbBerlinDay === 'function' ? mbBerlinDay(prev.login_at) : String(prev?.login_at || '').slice(0, 10);
  const wasOffline = !prev || !prev.status || prev.status === 'offline';
  if (wasOffline || (today && day !== today)) data.login_at = new Date().toISOString();
}

async function mbLogStatusChange(data, prev) {
  if (!data?.agent_id || !data.status) return;
  const firmId = data.firm_id || prev?.firm_id || (typeof currentUser !== 'undefined' ? currentUser?.firm_id : null);
  if (!firmId) return;
  const breakChanged = Object.prototype.hasOwnProperty.call(data, 'break_code') && String(data.break_code || '') !== String(prev?.break_code || '');
  const campChanged = Object.prototype.hasOwnProperty.call(data, 'campaign_id') && String(data.campaign_id || '') !== String(prev?.campaign_id || '');
  const statusChanged = !prev || data.status !== prev.status;
  if (!statusChanged && !breakChanged && !campChanged) return;
  const now = new Date().toISOString();
  const open = await sb(`agent_status_log?agent_id=eq.${data.agent_id}&ended_at=is.null&select=id,started_at&order=started_at.desc&limit=1`).catch(() => []);
  const row = open?.[0];
  if (row?.id && row.started_at) {
    const dur = Math.max(0, Math.round((Date.now() - new Date(row.started_at).getTime()) / 1000));
    await sb(`agent_status_log?id=eq.${row.id}`, {
      method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ ended_at: now, duration_sec: dur }),
    }).catch(() => {});
  }
  const camp = Object.prototype.hasOwnProperty.call(data, 'campaign_id')
    ? data.campaign_id
    : (typeof selectedCampId !== 'undefined' ? selectedCampId : (prev?.campaign_id || null));
  await sb('agent_status_log', {
    method: 'POST', prefer: 'return=minimal',
    body: JSON.stringify({
      firm_id: firmId,
      agent_id: data.agent_id,
      status: data.status,
      break_code: data.status === 'break' ? (data.break_code || prev?.break_code || null) : null,
      campaign_id: camp || null,
      started_at: now,
    }),
  }).catch(() => {});
}

// agent_sessions upsert (conflict safe)
async function upsertAgentSession(data) {
if (window.MB_PASSIVE_VIEW) return;
try {
let existing = await sb(`agent_sessions?agent_id=eq.${data.agent_id}&select=id,status,break_code,campaign_id,firm_id,login_at,call_started_at,break_start,telnyx_call_control_id`).catch(() => null);
const canLogin = Array.isArray(existing);
if (!canLogin) existing = await sb(`agent_sessions?agent_id=eq.${data.agent_id}&select=id,status,break_code,campaign_id,firm_id`).catch(() => null);
const prev = existing?.[0] || null;
if (canLogin) mbStampLogin(data, prev);
if (prev) {
const sameStatus = String(prev.status || '') === String(data.status || '');
if (sameStatus) delete data.updated_at;
else data.updated_at = new Date().toISOString();
if (canLogin) {
  if (data.status === 'break' && !sameStatus) data.break_start = data.break_start || new Date().toISOString();
  else if (data.status !== 'break' && prev.status === 'break') data.break_start = null;
  const newLeg = data.telnyx_call_control_id && prev.telnyx_call_control_id
    && String(data.telnyx_call_control_id) !== String(prev.telnyx_call_control_id);
  if (data.status === 'on_call' && !sameStatus && !data.call_started_at) data.call_started_at = new Date().toISOString();
  if (sameStatus && data.status === 'on_call' && prev.call_started_at && data.call_started_at && !newLeg) {
    data.call_started_at = prev.call_started_at;
  }
}
const idle = data.status === 'ready' || data.status === 'offline' || data.status === 'break' || data.status === 'wrapping';
if (idle) {
  data.current_contact_name = null;
  data.current_contact_phone = null;
  data.current_contact_id = null;
  data.telnyx_call_control_id = null;
  data.call_started_at = null;
  data.call_start = null;
}
await sb(`agent_sessions?agent_id=eq.${data.agent_id}`, {
method:'PATCH', prefer:'return=minimal', body:JSON.stringify(data)
});
} else {
if (!data.firm_id && data.agent_id && typeof currentUser !== 'undefined' && currentUser?.id === data.agent_id && currentUser.firm_id) {
  data.firm_id = currentUser.firm_id;
}
await sb('agent_sessions?on_conflict=agent_id', {
method:'POST', prefer:'resolution=merge-duplicates,return=minimal', body:JSON.stringify(data)
});
}
mbLogStatusChange(data, prev).catch(() => {});
} catch(e) { console.warn('session upsert:', e.message); }
}

// ── Sistem günlüğü: tarayıcıdaki takılma, zaman aşımı ve donmalar ──
// Veritabanı tıkalıyken yazılamaz; olaylar localStorage'da bekler, DB açılınca gönderilir.
const MB_OPS_KEY = 'mb_ops_buf';
const MB_OPS_SLOW_MS = 3000;
// 20 sn üzeri sayaç boşluğu donma değil: sekme veya makine durmuştur.
const MB_OPS_PAUSE_MS = 20000;
const MB_OPS_RESUME_MS = 20000;
let _mbOpsFlushAt = 0;
let _mbOpsFlushing = false;
let _mbOpsResumeUntil = 0;
let _mbOpsLeaving = false;
let _mbOpsPaused = false;

function mbOpsBeginResume() {
  _mbOpsResumeUntil = Date.now() + MB_OPS_RESUME_MS;
  _mbOpsPaused = false;
  _mbOpsLeaving = false;
}

function mbOpsInResume() {
  return Date.now() < _mbOpsResumeUntil;
}

function mbOpsPauseNoise(waitedMs) {
  if (_mbOpsLeaving || _mbOpsPaused || mbOpsInResume()) return true;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return true;
  // Yazma zaman aşımı 20 sn; ondan uzun süren istek sekme durmasıdır.
  return Number(waitedMs) >= 30000;
}

function mbOpsLoad() {
  try {
    const rows = JSON.parse(localStorage.getItem(MB_OPS_KEY) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch (_) {
    return [];
  }
}

function mbOpsSave(rows) {
  try { localStorage.setItem(MB_OPS_KEY, JSON.stringify(rows.slice(-60))); } catch (_) {}
}

function mbOpsNote(kind, ms, detail) {
  if (typeof currentUser === 'undefined' || !currentUser?.id) return;
  if (kind === 'page_gap' && Number(ms) >= MB_OPS_PAUSE_MS) return;
  if ((kind === 'api_slow' || kind === 'api_fail' || kind === 'db_busy') && mbOpsPauseNoise(ms)) return;
  const now = Date.now();
  const text = String(detail || '').slice(0, 160);
  const rows = mbOpsLoad();
  const last = rows[rows.length - 1];
  if (last && last.kind === kind && last.detail === text && now - Date.parse(last.at) < 15000) {
    last.n = (Number(last.n) || 1) + 1;
    if (Number(ms) > Number(last.ms || 0)) last.ms = Math.round(ms);
  } else {
    rows.push({ kind, ms: Number.isFinite(Number(ms)) ? Math.round(ms) : null, detail: text, at: new Date(now).toISOString(), n: 1 });
  }
  mbOpsSave(rows);
}

async function mbOpsFlush(force) {
  if (_mbOpsFlushing || typeof currentUser === 'undefined' || !currentUser?.id) return;
  const now = Date.now();
  if (!force && now - _mbOpsFlushAt < 30000) return;
  if (mbSbCongested()) return;
  const rows = mbOpsLoad();
  if (!rows.length) return;
  _mbOpsFlushAt = now;
  _mbOpsFlushing = true;
  const batch = rows.slice(0, 20);
  try {
    const events = batch.map((row) => ({
      kind: row.kind,
      ms: row.ms,
      at: row.at,
      detail: Number(row.n) > 1 ? `${row.detail} ×${row.n}` : row.detail,
    }));
    const res = await fetch(`${SB_URL}/rest/v1/rpc/mb_ops_report`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_events: events }),
    });
    if (res.ok) {
      const sent = new Set(batch.map((row) => `${row.kind}|${row.at}`));
      mbOpsSave(mbOpsLoad().filter((row) => !sent.has(`${row.kind}|${row.at}`)));
    }
  } catch (_) {} finally {
    _mbOpsFlushing = false;
  }
}

function mbOpsStart() {
  if (window._mbOpsStarted) return;
  window._mbOpsStarted = true;
  // Önceki oturum temiz kapanmadıysa (sekme çöktü / donup kapatıldı) bir kez yaz.
  try {
    const prev = Number(sessionStorage.getItem('mb_ops_alive') || 0);
    const clean = sessionStorage.getItem('mb_ops_clean') === '1';
    if (prev && !clean && Date.now() - prev < 10 * 60 * 1000) {
      mbOpsNote('page_crash', Date.now() - prev, 'yeniden açıldı');
    }
    sessionStorage.removeItem('mb_ops_clean');
  } catch (_) {}
  let tickAt = Date.now();
  let wasVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const syncTick = () => { tickAt = Date.now(); };
  document.addEventListener('visibilitychange', () => {
    const visible = document.visibilityState !== 'hidden';
    if (!visible) _mbOpsPaused = true;
    else mbOpsBeginResume();
    syncTick();
    wasVisible = visible;
  });
  document.addEventListener('freeze', () => {
    _mbOpsPaused = true;
    syncTick();
  });
  document.addEventListener('resume', () => {
    mbOpsBeginResume();
    syncTick();
  });
  window.addEventListener('pageshow', (ev) => {
    if (ev && ev.persisted) mbOpsBeginResume();
    syncTick();
  });
  setInterval(() => {
    const now = Date.now();
    const gap = now - tickAt - 1000;
    tickAt = now;
    const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
    // Uzun boşluk uyku/sekme durmasıdır; uyanıştaki kopuk istekler de günlüğe yazılmaz.
    if (gap >= MB_OPS_PAUSE_MS) {
      mbOpsBeginResume();
    } else if (visible && wasVisible && !_mbOpsPaused && gap >= 4000) {
      // Arka plandaki sekmeyi tarayıcı yavaşlatır; yalnız görünürken donanı say.
      mbOpsNote('page_gap', gap, 'sayfa donması');
    }
    wasVisible = visible;
    if (visible) _mbOpsPaused = false;
    try { sessionStorage.setItem('mb_ops_alive', String(now)); } catch (_) {}
    if (now - _mbOpsFlushAt >= 30000) void mbOpsFlush(false);
  }, 1000);
  window.addEventListener('pagehide', () => {
    _mbOpsLeaving = true;
    try { sessionStorage.setItem('mb_ops_clean', '1'); } catch (_) {}
  });
  window.addEventListener('online', () => { void mbOpsFlush(true); });
}

if (typeof window !== 'undefined') mbOpsStart();
