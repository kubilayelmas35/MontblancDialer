// ─────────────────────────────────────────────
// Otomatik test — süper admin tek sekmeden N temsilci hattını sürer
// Her koltuk: kendi SIP kaydı, havuz nabzı, otomatik cevap, ses ölçümü,
// otomatik kapatma + sonuç, tekrar hazır. Normal çevirici durumuna dokunmaz.
// ─────────────────────────────────────────────
const MB_AT = {
  running: false,
  open: false,
  seats: [],
  agents: [],
  campaigns: [],
  firmId: '',
  loadedFor: '',
  opts: { talkSec: 6, wrapSec: 2, outcome: 'no_answer', listen: false },
  audio: null,
  beatTimer: null,
  presenceTimer: null,
  log: [],
};

function mbAtT(key, fallback) {
  const out = typeof t === 'function' ? t(key) : '';
  return out && out !== key ? out : fallback;
}

function mbAtEsc(v) {
  return typeof statsEsc === 'function' ? statsEsc(v) : String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function mbAtSuperToken() {
  const base = typeof _baseUser !== 'undefined' && _baseUser ? _baseUser : null;
  const cur = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
  return String(base?.session_token || cur?.session_token || '');
}

function mbAtHeaders(seat) {
  return {
    apikey: SB_KEY,
    Authorization: `Bearer ${SB_KEY}`,
    'Content-Type': 'application/json',
    'x-mb-session': mbAtSuperToken(),
    'x-mb-user-id': seat.id,
    'x-mb-firm-id': seat.firmId,
    'x-mb-role': seat.role || 'agent',
    'x-mb-seat': seat.id,
  };
}

async function mbAtRest(seat, path, opts) {
  const o = opts || {};
  const headers = mbAtHeaders(seat);
  if (o.prefer) headers.Prefer = o.prefer;
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method: o.method || 'GET',
    headers,
    body: o.body,
    keepalive: !!o.keepalive,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`${res.status} ${txt.slice(0, 160)}`);
  }
  if (res.status === 204) return null;
  return res.json().catch(() => null);
}

async function mbAtEdge(seat, action, payload, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 8000);
  try {
    const res = await fetch(`${SB_URL}/functions/v1/sip-amd`, {
      method: 'POST',
      headers: mbAtHeaders(seat),
      body: JSON.stringify({ action, ...(payload || {}) }),
      signal: ctrl.signal,
      keepalive: action === 'touch' && payload?.status === 'offline',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.error) throw new Error(String(body?.detail || body?.error || res.status));
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function mbAtNote(seat, text, bad) {
  MB_AT.log.unshift({ at: Date.now(), who: seat ? seat.name : '', text, bad: !!bad });
  MB_AT.log.length = Math.min(MB_AT.log.length, 80);
  if (bad && typeof mbOpsNote === 'function') mbOpsNote('line_fail', null, `test ${seat ? seat.ext : ''}: ${text}`);
  mbAtPaintSoon();
}

// Sessiz ama RTP gönderen yerel ses; N mikrofon izni istemeden her koltuğa ayrı iz.
function mbAtSilentStream() {
  if (!MB_AT.audio) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    const dest = ctx.createMediaStreamDestination();
    osc.connect(gain).connect(dest);
    osc.start();
    MB_AT.audio = { ctx, dest };
  }
  if (MB_AT.audio.ctx.state === 'suspended') void MB_AT.audio.ctx.resume();
  const track = MB_AT.audio.dest.stream.getAudioTracks()[0].clone();
  return new MediaStream([track]);
}

async function mbAtLoad(force) {
  const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  if (!fid) return;
  if (!force && MB_AT.loadedFor === fid) return;
  MB_AT.firmId = fid;
  const since = new Date(Date.now() - 90 * 1000).toISOString();
  const [users, sips, camps, live, firm] = await Promise.all([
    sb(`users?firm_id=eq.${fid}&is_active=eq.true&select=id,name,role,firm_id&order=name.asc`).catch(() => []),
    sb(`user_sip?firm_id=eq.${fid}&select=user_id,extension,secret`).catch(() => []),
    sb(`campaigns?firm_id=eq.${fid}&status=eq.active&select=id,name&order=name.asc`).catch(() => []),
    sb(`agent_sessions?firm_id=eq.${fid}&last_seen=gte.${encodeURIComponent(since)}&select=agent_id,status`).catch(() => []),
    sb(`firms?id=eq.${fid}&select=settings:settings_public`).catch(() => []),
  ]);
  const sipBy = {};
  (sips || []).forEach((row) => { if (row?.user_id && row.extension && row.secret) sipBy[row.user_id] = row; });
  const liveBy = {};
  (live || []).forEach((row) => { if (row?.agent_id && row.status !== 'offline') liveBy[row.agent_id] = row.status; });
  const running = new Set(MB_AT.seats.map((s) => s.id));
  MB_AT.agents = (users || [])
    .filter((u) => sipBy[u.id] && /^[0-9]{3,6}$/.test(String(sipBy[u.id].extension)))
    .map((u) => ({
      id: u.id,
      name: u.name || u.id.slice(0, 8),
      role: u.role || 'agent',
      firmId: u.firm_id,
      ext: String(sipBy[u.id].extension),
      secret: String(sipBy[u.id].secret),
      online: running.has(u.id) ? '' : (liveBy[u.id] || ''),
      picked: false,
    }));
  MB_AT.campaigns = (camps || []).map((c) => ({ id: c.id, name: c.name, picked: true }));
  const integ = firm?.[0]?.settings?.integrations || {};
  MB_AT.line = {
    host: String(integ.sip_host || '').trim(),
    wss: typeof mbSipWssUrl === 'function' ? mbSipWssUrl({ wss: integ.sip_wss }) : String(integ.sip_wss || ''),
  };
  MB_AT.loadedFor = fid;
}

function mbAtSetSeat(seat, state, extra) {
  seat.state = state;
  seat.stateAt = Date.now();
  mbAtPaintSoon();
  const poolSt = state === 'ready' ? 'ready' : (state === 'wrapping' ? 'wrapping' : (state === 'stopped' ? 'offline' : 'on_call'));
  if (['ready', 'on_call', 'wrapping', 'stopped'].includes(state)) {
    void mbAtTouch(seat, poolSt);
    const body = { status: state === 'stopped' ? 'offline' : state, last_seen: new Date().toISOString(), updated_at: new Date().toISOString() };
    if (state === 'on_call') {
      body.current_contact_name = extra?.name || null;
      body.current_contact_phone = extra?.phone || null;
      body.call_started_at = new Date().toISOString();
    } else {
      body.current_contact_name = null;
      body.current_contact_phone = null;
      body.current_contact_id = null;
      body.call_started_at = null;
    }
    void mbAtRest(seat, `agent_sessions?agent_id=eq.${seat.id}`, {
      method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify(body), keepalive: state === 'stopped',
    }).catch(() => {});
  }
}

async function mbAtTouch(seat, status) {
  try {
    await mbAtEdge(seat, 'touch', { status, campaigns: status === 'offline' ? [] : MB_AT.campIds }, 8000);
    seat.beatFail = 0;
  } catch (e) {
    seat.beatFail = (seat.beatFail || 0) + 1;
    if (seat.beatFail === 2) mbAtNote(seat, `${mbAtT('autotest.beat_fail', 'Havuz sinyali gitmedi')}: ${e.message}`, true);
  }
}

function mbAtStartSeat(agent) {
  const lib = typeof mbSipLib === 'function' ? mbSipLib() : window.JsSIP;
  const seat = {
    ...agent,
    state: 'connecting',
    stateAt: Date.now(),
    calls: 0,
    talked: 0,
    audioOk: 0,
    audioBad: 0,
    busy: 0,
    waitSum: 0,
    waitN: 0,
    last: '',
    ua: null,
    session: null,
  };
  MB_AT.seats.push(seat);
  if (!lib || !MB_AT.line.wss || !MB_AT.line.host) {
    seat.state = 'error';
    seat.last = mbAtT('autotest.no_line', 'Firma SIP/WSS ayarı eksik');
    return seat;
  }
  try {
    const ua = new lib.UA({
      sockets: [new lib.WebSocketInterface(MB_AT.line.wss)],
      uri: `sip:${seat.ext}@${MB_AT.line.host}`,
      password: seat.secret,
      display_name: seat.ext,
      register: true,
      session_timers: false,
      connection_recovery_max_interval: 30,
      connection_recovery_min_interval: 2,
    });
    seat.ua = ua;
    ua.on('registered', () => {
      if (seat.state === 'connecting' || seat.state === 'error') {
        mbAtNote(seat, mbAtT('autotest.registered', 'Hat bağlandı, hazır'));
        mbAtSetSeat(seat, 'ready');
      }
    });
    ua.on('registrationFailed', (e) => {
      seat.state = 'error';
      seat.last = String(e?.cause || 'kayıt hatası');
      mbAtNote(seat, `${mbAtT('autotest.reg_fail', 'SIP kayıt hatası')}: ${seat.last}`, true);
    });
    ua.on('disconnected', () => {
      if (MB_AT.running && seat.state !== 'stopped') mbAtNote(seat, mbAtT('autotest.ws_down', 'Hat bağlantısı koptu'), true);
    });
    ua.on('newRTCSession', (data) => {
      const session = data?.session;
      if (!session || data.originator !== 'remote') return;
      const req = data.request || session._request || session.request;
      const leg = String(req?.getHeader?.('X-MB-Leg') || '').trim();
      if (!leg || leg === 'spy' || seat.state !== 'ready') {
        if (leg) {
          seat.busy += 1;
          mbAtNote(seat, mbAtT('autotest.busy', 'Meşgulken çağrı geldi, reddedildi'), true);
        }
        try { session.terminate({ status_code: 486 }); } catch (_) {}
        return;
      }
      mbAtTakeCall(seat, session, leg);
    });
    ua.start();
  } catch (e) {
    seat.state = 'error';
    seat.last = String(e?.message || e);
  }
  return seat;
}

async function mbAtReadStats(pc) {
  const out = { inPk: 0, inBytes: 0, lost: 0, jitter: 0, level: 0, outPk: 0, rtt: null };
  if (!pc?.getStats) return out;
  const report = await pc.getStats().catch(() => null);
  report?.forEach((s) => {
    if (s.type === 'inbound-rtp' && (s.kind === 'audio' || s.mediaType === 'audio')) {
      out.inPk += Number(s.packetsReceived || 0);
      out.inBytes += Number(s.bytesReceived || 0);
      out.lost += Number(s.packetsLost || 0);
      out.jitter = Math.max(out.jitter, Number(s.jitter || 0));
      out.level = Math.max(out.level, Number(s.audioLevel || 0));
    }
    if (s.type === 'outbound-rtp' && (s.kind === 'audio' || s.mediaType === 'audio')) out.outPk += Number(s.packetsSent || 0);
    if (s.type === 'candidate-pair' && s.state === 'succeeded' && s.currentRoundTripTime != null) out.rtt = Number(s.currentRoundTripTime);
  });
  return out;
}

function mbAtTakeCall(seat, session, token) {
  const t0 = Date.now();
  seat.calls += 1;
  seat.session = session;
  const call = { token, id: '', contact: null, campaignId: '', dest: '', humanAt: '', answeredAt: 0, peak: 0, stats: null };
  mbAtSetSeat(seat, 'ringing');
  let hangTimer = null;
  let sampler = null;
  let ended = false;

  const finish = async (why) => {
    if (ended) return;
    ended = true;
    clearTimeout(hangTimer);
    clearInterval(sampler);
    seat.session = null;
    if (call.audioEl) { try { call.audioEl.srcObject = null; } catch (_) {} }
    if (!call.answeredAt) {
      mbAtNote(seat, `${mbAtT('autotest.not_connected', 'Bağlanamadı')}: ${why}`, true);
      if (seat.state !== 'stopped') mbAtSetSeat(seat, 'ready');
      return;
    }
    const st = call.stats || {};
    const twoWay = st.inPk > 20 && st.outPk > 20;
    if (twoWay) seat.audioOk += 1; else seat.audioBad += 1;
    const lossPct = st.inPk ? Math.round((st.lost / (st.inPk + st.lost)) * 1000) / 10 : 0;
    seat.last = `${twoWay ? '✓' : '✗'} ${mbAtT('autotest.in', 'gelen')} ${st.inPk || 0} / ${mbAtT('autotest.out', 'giden')} ${st.outPk || 0} pk · ${mbAtT('autotest.loss', 'kayıp')} %${lossPct} · ${mbAtT('autotest.level', 'ses')} ${Math.round(call.peak * 100)}%`;
    mbAtNote(seat, `${call.contact?.first_name || ''} ${call.contact?.last_name || call.dest || ''} · ${seat.last}`.trim(), !twoWay);
    if (call.id) void mbAtEdge(seat, 'ack', { id: call.id }, 8000).catch(() => {});
    const stopped = seat.state === 'stopped';
    if (!stopped) mbAtSetSeat(seat, 'wrapping');
    await mbAtDispose(seat, call).catch((e) => mbAtNote(seat, `${mbAtT('autotest.save_fail', 'Sonuç kaydedilemedi')}: ${e.message}`, true));
    if (!stopped) setTimeout(() => { if (seat.state === 'wrapping') mbAtSetSeat(seat, 'ready'); }, MB_AT.opts.wrapSec * 1000);
  };

  session.on('confirmed', () => {
    call.answeredAt = Date.now();
    seat.talked += 1;
    const waitMs = call.humanAt ? Date.now() - Date.parse(call.humanAt) : Date.now() - t0;
    if (Number.isFinite(waitMs) && waitMs >= 0) { seat.waitSum += waitMs; seat.waitN += 1; }
    mbAtSetSeat(seat, 'on_call', { name: [call.contact?.first_name, call.contact?.last_name].filter(Boolean).join(' '), phone: call.dest });
    const pc = session.connection;
    const remote = new MediaStream();
    pc?.getReceivers?.().forEach((r) => { if (r.track) remote.addTrack(r.track); });
    const el = new Audio();
    el.srcObject = remote;
    el.muted = !MB_AT.opts.listen;
    el.play().catch(() => {});
    call.audioEl = el;
    sampler = setInterval(async () => {
      call.stats = await mbAtReadStats(pc);
      call.peak = Math.max(call.peak, call.stats.level || 0);
      if (call.audioEl) call.audioEl.muted = !MB_AT.opts.listen;
    }, 1000);
    hangTimer = setTimeout(async () => {
      call.stats = await mbAtReadStats(pc);
      try { session.terminate(); } catch (_) {}
    }, MB_AT.opts.talkSec * 1000);
  });
  session.on('ended', (e) => { void finish(`${e?.originator || ''} ${e?.cause || ''}`); });
  session.on('failed', (e) => {
    const cause = `${e?.originator || ''} ${e?.cause || ''} ${Date.now() - t0}ms`;
    void finish(cause);
  });

  try {
    session.answer({
      mediaStream: mbAtSilentStream(),
      pcConfig: typeof mbSipPcConfig === 'function' ? mbSipPcConfig() : undefined,
    });
  } catch (e) {
    void finish(String(e?.message || e));
    return;
  }
  void mbAtEdge(seat, 'claim', { token }, 8000).then((body) => {
    if (!body?.ok) {
      mbAtNote(seat, mbAtT('autotest.claim_fail', 'Müşteri kartı alınamadı'), true);
      try { session.terminate(); } catch (_) {}
      return;
    }
    call.id = String(body.id || '');
    call.contact = body.contact || null;
    call.campaignId = String(body.campaign_id || '');
    call.dest = String(body.dest || '');
    call.humanAt = body.human_at || body.bridged_at || '';
    if (session.isEnded?.() && call.id && call.answeredAt) void mbAtEdge(seat, 'ack', { id: call.id }, 8000).catch(() => {});
  }).catch((e) => {
    mbAtNote(seat, `${mbAtT('autotest.claim_fail', 'Müşteri kartı alınamadı')}: ${e.message}`, true);
    try { session.terminate(); } catch (_) {}
  });
}

async function mbAtDispose(seat, call) {
  const contact = call.contact;
  if (!contact && !call.dest) return;
  const now = new Date();
  const talkSec = Math.max(0, Math.round((Date.now() - call.answeredAt) / 1000));
  const outcome = MB_AT.opts.outcome;
  const status = typeof mbOutcomeStatus === 'function' ? mbOutcomeStatus(outcome) : outcome;
  const callbackAt = outcome === 'callback' ? new Date(Date.now() + 24 * 3600 * 1000).toISOString() : null;
  const contactId = contact?.id && typeof isValidUUID === 'function' && isValidUUID(contact.id) ? contact.id : null;
  if (contactId) {
    const patch = {
      status,
      attempt_count: (Number(contact.attempt_count) || 0) + 1,
      last_called_at: now.toISOString(),
      locked_by: null,
      locked_at: null,
    };
    if (callbackAt) patch.callback_at = callbackAt;
    await mbAtRest(seat, `contacts?id=eq.${contactId}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify(patch) });
  }
  const log = {
    campaign_id: call.campaignId || contact?.campaign_id || null,
    firm_id: seat.firmId,
    agent_id: seat.id,
    phone: call.dest || contact?.phone || '',
    outcome,
    notes: '__test_sim__\nOtomatik test',
    duration_sec: talkSec,
    started_at: new Date(call.answeredAt).toISOString(),
    ended_at: now.toISOString(),
  };
  if (contactId) log.contact_id = contactId;
  if (callbackAt) log.callback_at = callbackAt;
  if (!log.campaign_id) delete log.campaign_id;
  await mbAtRest(seat, 'call_logs', { method: 'POST', prefer: 'return=minimal', body: JSON.stringify(log) });
  const prev = String(contact?.status || '');
  if (contactId && contact?.queue_id && ['pending', 'calling', 'removed'].includes(prev)) {
    void mbAtRest(seat, 'rpc/mb_queue_dialed_bump', { method: 'POST', body: JSON.stringify({ p_queue: contact.queue_id }) }).catch(() => {});
  }
}

async function mbAutoTestStart() {
  if (MB_AT.running) return;
  if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) return;
  mbAtReadForm();
  const picked = MB_AT.agents.filter((a) => a.picked);
  MB_AT.campIds = MB_AT.campaigns.filter((c) => c.picked).map((c) => c.id);
  if (!picked.length) { toast(mbAtT('autotest.pick_agents', 'En az bir temsilci seçin'), 'warn'); return; }
  if (!MB_AT.campIds.length) { toast(mbAtT('autotest.pick_camps', 'En az bir aktif kampanya seçin'), 'warn'); return; }
  const clash = picked.filter((a) => a.online);
  if (clash.length && !window.confirm(`${mbAtT('autotest.clash', 'Bu temsilciler şu an çevrimiçi, hatları çakışır')}: ${clash.map((a) => a.name).join(', ')}\n\n${mbAtT('autotest.clash_go', 'Yine de başlatılsın mı?')}`)) return;
  mbAtSilentStream();
  MB_AT.running = true;
  MB_AT.seats = [];
  MB_AT.log = [];
  MB_AT.startedAt = Date.now();
  picked.forEach((a) => {
    const seat = mbAtStartSeat(a);
    void mbAtRest(seat, 'agent_sessions?on_conflict=agent_id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: JSON.stringify({ agent_id: seat.id, agent_name: seat.name, firm_id: seat.firmId, status: 'online', last_seen: new Date().toISOString() }),
    }).catch(() => {});
  });
  MB_AT.beatTimer = setInterval(() => {
    MB_AT.seats.forEach((seat) => {
      if (seat.state === 'ready') void mbAtTouch(seat, 'ready');
      else if (['ringing', 'on_call'].includes(seat.state)) void mbAtTouch(seat, 'on_call');
      else if (seat.state === 'wrapping') void mbAtTouch(seat, 'wrapping');
    });
  }, 5000);
  MB_AT.presenceTimer = setInterval(() => {
    MB_AT.seats.forEach((seat) => {
      if (seat.state === 'stopped' || seat.state === 'error' || seat.state === 'connecting') return;
      void mbAtRest(seat, `agent_sessions?agent_id=eq.${seat.id}`, {
        method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ last_seen: new Date().toISOString() }),
      }).catch(() => {});
    });
  }, 20000);
  mbAtNote(null, `${mbAtT('autotest.started', 'Test başladı')}: ${picked.length}`);
  mbAtPaint();
}

function mbAutoTestStop() {
  if (!MB_AT.running) return;
  MB_AT.running = false;
  clearInterval(MB_AT.beatTimer);
  clearInterval(MB_AT.presenceTimer);
  MB_AT.seats.forEach((seat) => {
    const live = seat.session;
    mbAtSetSeat(seat, 'stopped');
    if (live) { try { live.terminate(); } catch (_) {} }
    try { seat.ua?.stop(); } catch (_) {}
  });
  mbAtNote(null, mbAtT('autotest.stopped', 'Test durduruldu'));
  MB_AT.loadedFor = '';
  void mbAtLoad(true).then(mbAtPaint);
}

function mbAtReadForm() {
  const num = (id, def, lo, hi) => {
    const n = parseInt(document.getElementById(id)?.value || '', 10);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def;
  };
  if (!document.getElementById('at-talk')) return;
  MB_AT.opts.talkSec = num('at-talk', 6, 2, 120);
  MB_AT.opts.wrapSec = num('at-wrap', 2, 0, 60);
  MB_AT.opts.outcome = document.getElementById('at-outcome')?.value || 'no_answer';
  MB_AT.opts.listen = !!document.getElementById('at-listen')?.checked;
  MB_AT.agents.forEach((a) => { a.picked = !!document.getElementById(`at-a-${a.id}`)?.checked; });
  MB_AT.campaigns.forEach((c) => { c.picked = !!document.getElementById(`at-c-${c.id}`)?.checked; });
}

function mbAutoTestPickFirst() {
  mbAtReadForm();
  const n = parseInt(document.getElementById('at-count')?.value || '0', 10) || 0;
  let left = n;
  MB_AT.agents.forEach((a) => {
    a.picked = left > 0 && !a.online;
    if (a.picked) left -= 1;
  });
  mbAtPaint();
}

let _mbAtPaintTimer = null;
function mbAtPaintSoon() {
  if (_mbAtPaintTimer) return;
  _mbAtPaintTimer = setTimeout(() => { _mbAtPaintTimer = null; mbAtPaint(); }, 250);
}

const MB_AT_STATE_COLOR = { connecting: '#64748b', ready: '#2563eb', ringing: '#d97706', on_call: '#16a34a', wrapping: '#7c3aed', stopped: '#94a3b8', error: '#dc2626' };

function mbAtPaint() {
  const host = document.getElementById('mb-autotest-host');
  if (!host) return;
  const open = MB_AT.open || MB_AT.running;
  const head = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
    <div class="card-title" style="margin:0;">${mbAtEsc(mbAtT('autotest.title', 'Otomatik test'))}</div>
    <div style="display:flex;gap:8px;align-items:center;">
      ${MB_AT.running
        ? `<span style="font-size:12px;color:#16a34a;font-weight:600;">● ${mbAtEsc(mbAtT('autotest.running', 'Çalışıyor'))} · ${Math.round((Date.now() - MB_AT.startedAt) / 60000)} dk</span>
           <button type="button" class="btn btn-sm btn-danger" onclick="mbAutoTestStop()">${mbAtEsc(mbAtT('autotest.stop', 'Durdur'))}</button>`
        : `<button type="button" class="btn btn-sm" onclick="mbAutoTestToggle()">${mbAtEsc(open ? mbAtT('autotest.hide', 'Gizle') : mbAtT('autotest.open', 'Test kur'))}</button>`}
    </div></div>`;
  if (!open) { host.innerHTML = `<div class="card" style="margin-bottom:12px;">${head}</div>`; return; }
  if (!MB_AT.firmId) {
    host.innerHTML = `<div class="card" style="margin-bottom:12px;">${head}<div class="firm-none" style="margin-top:10px;">${mbAtEsc(mbAtT('autotest.pick_firm', 'Üstten bir firma seçin'))}</div></div>`;
    return;
  }
  let body = '';
  if (!MB_AT.running) {
    const outcomes = [
      ['no_answer', mbAtT('autotest.o_no_answer', 'Ulaşılamadı')],
      ['callback', mbAtT('autotest.o_callback', 'Geri ara (yarın)')],
      ['negative', mbAtT('autotest.o_negative', 'Olumsuz')],
    ];
    const agents = MB_AT.agents.length
      ? MB_AT.agents.map((a) => `<label style="display:flex;gap:6px;align-items:center;font-size:13px;padding:3px 0;">
          <input type="checkbox" id="at-a-${a.id}"${a.picked ? ' checked' : ''}>
          <span>${mbAtEsc(a.name)}</span><span style="color:var(--text-3);">· ${mbAtEsc(a.ext)}</span>
          ${a.online ? `<span style="color:#d97706;font-size:11px;">● ${mbAtEsc(mbAtT('autotest.online', 'çevrimiçi'))}</span>` : ''}
        </label>`).join('')
      : `<div style="color:var(--text-3);font-size:13px;">${mbAtEsc(mbAtT('autotest.no_agents', 'SIP dahilisi olan temsilci yok'))}</div>`;
    const camps = MB_AT.campaigns.length
      ? MB_AT.campaigns.map((c) => `<label style="display:flex;gap:6px;align-items:center;font-size:13px;padding:3px 0;"><input type="checkbox" id="at-c-${c.id}"${c.picked ? ' checked' : ''}>${mbAtEsc(c.name)}</label>`).join('')
      : `<div style="color:var(--text-3);font-size:13px;">${mbAtEsc(mbAtT('autotest.no_camps', 'Aktif kampanya yok'))}</div>`;
    body = `<div style="font-size:12px;color:var(--text-3);margin:6px 0 12px;">${mbAtEsc(mbAtT('autotest.hint', 'Seçilen temsilcilerin hatları bu sekmede açılır, gerçek kampanyayı arar. Bağlanan çağrı birkaç saniye sonra kapatılır, sonuç yazılır, tekrar hazıra geçilir. Sekmeyi kapatmayın.'))}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;">
        <div>
          <div style="font-weight:600;font-size:13px;margin-bottom:6px;display:flex;gap:6px;align-items:center;">${mbAtEsc(mbAtT('autotest.agents', 'Temsilciler'))}
            <input type="number" id="at-count" class="form-input" min="1" max="${MB_AT.agents.length}" value="${Math.min(5, MB_AT.agents.length) || 1}" style="width:64px;padding:4px 6px;">
            <button type="button" class="btn btn-sm" onclick="mbAutoTestPickFirst()">${mbAtEsc(mbAtT('autotest.pick_n', 'Bu kadar seç'))}</button>
          </div>
          <div style="max-height:220px;overflow:auto;">${agents}</div>
        </div>
        <div>
          <div style="font-weight:600;font-size:13px;margin-bottom:6px;">${mbAtEsc(mbAtT('autotest.camps', 'Kampanyalar'))}</div>
          <div style="max-height:220px;overflow:auto;">${camps}</div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
          <label>${mbAtEsc(mbAtT('autotest.talk', 'Görüşme süresi (sn)'))} <input type="number" id="at-talk" class="form-input" min="2" max="120" value="${MB_AT.opts.talkSec}" style="width:80px;"></label>
          <label>${mbAtEsc(mbAtT('autotest.wrap', 'Sonuç sonrası bekleme (sn)'))} <input type="number" id="at-wrap" class="form-input" min="0" max="60" value="${MB_AT.opts.wrapSec}" style="width:80px;"></label>
          <label>${mbAtEsc(mbAtT('autotest.outcome', 'Yazılacak sonuç'))}
            <select id="at-outcome" class="form-input" style="width:auto;">${outcomes.map(([k, l]) => `<option value="${k}"${MB_AT.opts.outcome === k ? ' selected' : ''}>${mbAtEsc(l)}</option>`).join('')}</select></label>
          <label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" id="at-listen"${MB_AT.opts.listen ? ' checked' : ''}>${mbAtEsc(mbAtT('autotest.listen', 'Gelen sesi hoparlörden dinle'))}</label>
          <button type="button" class="btn btn-primary" onclick="mbAutoTestStart()">${mbAtEsc(mbAtT('autotest.start', 'Testi başlat'))}</button>
        </div>
      </div>`;
  } else {
    const rows = MB_AT.seats.map((s) => {
      const wait = s.waitN ? `${(s.waitSum / s.waitN / 1000).toFixed(1)} sn` : '—';
      const color = MB_AT_STATE_COLOR[s.state] || '#64748b';
      return `<tr><td>${mbAtEsc(s.name)} <span style="color:var(--text-3);">· ${mbAtEsc(s.ext)}</span></td>
        <td><span style="color:${color};font-weight:600;">● ${mbAtEsc(mbAtT(`autotest.st_${s.state}`, s.state))}</span></td>
        <td>${s.calls}</td><td>${s.talked}</td>
        <td><span style="color:#16a34a;">${s.audioOk}</span> / <span style="color:#dc2626;">${s.audioBad}</span></td>
        <td>${s.busy}</td><td>${mbAtEsc(wait)}</td>
        <td style="font-size:12px;color:var(--text-2);">${mbAtEsc(s.last)}</td></tr>`;
    }).join('');
    const log = MB_AT.log.slice(0, 30).map((row) => {
      const time = new Date(row.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return `<div style="font-size:12px;${row.bad ? 'color:#dc2626;' : 'color:var(--text-2);'}">${mbAtEsc(time)} ${row.who ? `<b>${mbAtEsc(row.who)}</b> ` : ''}${mbAtEsc(row.text)}</div>`;
    }).join('');
    const listen = `<label style="display:flex;gap:6px;align-items:center;font-size:12px;margin:8px 0;"><input type="checkbox" id="at-listen"${MB_AT.opts.listen ? ' checked' : ''} onchange="MB_AT.opts.listen=this.checked">${mbAtEsc(mbAtT('autotest.listen', 'Gelen sesi hoparlörden dinle'))}</label>`;
    body = `${listen}<div class="tbl-wrap"><table><thead><tr>
        <th>${mbAtEsc(mbAtT('autotest.c_agent', 'Temsilci'))}</th><th>${mbAtEsc(mbAtT('autotest.c_state', 'Durum'))}</th>
        <th>${mbAtEsc(mbAtT('autotest.c_calls', 'Gelen çağrı'))}</th><th>${mbAtEsc(mbAtT('autotest.c_talked', 'Bağlandı'))}</th>
        <th>${mbAtEsc(mbAtT('autotest.c_audio', 'Ses iyi / kötü'))}</th><th>${mbAtEsc(mbAtT('autotest.c_busy', 'Meşgulde gelen'))}</th>
        <th>${mbAtEsc(mbAtT('autotest.c_wait', 'Müşteri bekleme'))}</th><th>${mbAtEsc(mbAtT('autotest.c_last', 'Son ölçüm'))}</th>
      </tr></thead><tbody>${rows}</tbody></table></div>
      <div style="margin-top:10px;max-height:200px;overflow:auto;">${log}</div>`;
  }
  host.innerHTML = `<div class="card" style="margin-bottom:12px;">${head}${body}</div>`;
}

async function mbAutoTestToggle() {
  const host = document.getElementById('mb-autotest-host');
  if (!host) return;
  MB_AT.open = !MB_AT.open;
  if (MB_AT.open) await mbAtLoad(false);
  mbAtPaint();
}

async function mbAutoTestMount() {
  const host = document.getElementById('mb-autotest-host');
  if (!host) return;
  if (MB_AT.running) MB_AT.open = true;
  const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  if (!MB_AT.running && fid !== MB_AT.loadedFor && MB_AT.open) await mbAtLoad(true);
  mbAtPaint();
}

setInterval(() => { if (MB_AT.running) mbAtPaintSoon(); }, 15000);

window.addEventListener('pagehide', () => {
  if (!MB_AT.running) return;
  MB_AT.seats.forEach((seat) => {
    try {
      fetch(`${SB_URL}/functions/v1/sip-amd`, {
        method: 'POST', headers: mbAtHeaders(seat), keepalive: true,
        body: JSON.stringify({ action: 'touch', status: 'offline', campaigns: [] }),
      });
      fetch(`${SB_URL}/rest/v1/agent_sessions?agent_id=eq.${seat.id}`, {
        method: 'PATCH', headers: { ...mbAtHeaders(seat), Prefer: 'return=minimal' }, keepalive: true,
        body: JSON.stringify({ status: 'offline', updated_at: new Date().toISOString() }),
      });
    } catch (_) {}
  });
});

try {
  window.MB_AT = MB_AT;
  window.mbAutoTestStart = mbAutoTestStart;
  window.mbAutoTestStop = mbAutoTestStop;
  window.mbAutoTestToggle = mbAutoTestToggle;
  window.mbAutoTestPickFirst = mbAutoTestPickFirst;
  window.mbAutoTestMount = mbAutoTestMount;
} catch (_) {}
