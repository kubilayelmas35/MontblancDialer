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
  opts: { talkSec: 6, wrapSec: 2, outcome: 'no_answer', listen: false, load: 'profile', screens: 2, mult: 1, tab: 'mid' },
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
  const nowIso = new Date().toISOString();
  const [users, sips, camps, live, firm, dueWv] = await Promise.all([
    sb(`users?firm_id=eq.${fid}&is_active=eq.true&select=id,name,role,firm_id&order=name.asc`).catch(() => []),
    sb(`user_sip?firm_id=eq.${fid}&select=user_id,extension,secret`).catch(() => []),
    sb(`campaigns?firm_id=eq.${fid}&status=eq.active&select=id,name&order=name.asc`).catch(() => []),
    sb(`agent_sessions?firm_id=eq.${fid}&last_seen=gte.${encodeURIComponent(since)}&select=agent_id,status`).catch(() => []),
    sb(`firms?id=eq.${fid}&select=settings:settings_public`).catch(() => []),
    sb(`wiedervorlage?firm_id=eq.${fid}&durum=eq.bekliyor&termin_zaman=lte.${encodeURIComponent(nowIso)}&select=agent_id`).catch(() => []),
  ]);
  const sipBy = {};
  (sips || []).forEach((row) => { if (row?.user_id && row.extension && row.secret) sipBy[row.user_id] = row; });
  const liveBy = {};
  (live || []).forEach((row) => { if (row?.agent_id && row.status !== 'offline') liveBy[row.agent_id] = row.status; });
  const dueBy = {};
  (dueWv || []).forEach((row) => { if (row?.agent_id) dueBy[row.agent_id] = (dueBy[row.agent_id] || 0) + 1; });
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
      dueCb: dueBy[u.id] || 0,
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
    seat.beatAt = Date.now();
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

// Sinyaller sırayla gider; eski "ready" yeni "wrapping"in üstüne yazılırsa havuz meşgul koltuğa çağrı verir.
function mbAtTouch(seat, status) {
  seat.touchWant = status;
  if (seat.touchBusy) return seat.touchBusy;
  seat.touchBusy = (async () => {
    while (seat.touchWant) {
      const st = seat.touchWant;
      seat.touchWant = '';
      try {
        await mbAtEdge(seat, 'touch', { status: st, campaigns: st === 'offline' ? [] : MB_AT.campIds }, 8000);
        seat.beatFail = 0;
      } catch (e) {
        seat.beatFail = (seat.beatFail || 0) + 1;
        if (seat.beatFail === 2) mbAtNote(seat, `${mbAtT('autotest.beat_fail', 'Havuz sinyali gitmedi')}: ${e.message}`, true);
      }
    }
    seat.touchBusy = null;
  })();
  return seat.touchBusy;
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
      if (seat.state !== 'connecting' && seat.state !== 'error') return;
      // Simülasyon yenilemesi: temsilci açılıştan birkaç saniye sonra Hazır'a basar.
      const wait = Math.max(0, (seat.readyAfter || 0) - Date.now());
      seat.readyAfter = 0;
      setTimeout(() => {
        if (seat.state !== 'connecting' && seat.state !== 'error') return;
        mbAtNote(seat, mbAtT('autotest.registered', 'Hat bağlandı, hazır'));
        mbAtSetSeat(seat, 'ready');
      }, wait);
    });
    ua.on('registrationFailed', (e) => {
      seat.state = 'error';
      seat.last = String(e?.cause || mbAtT('aix.at.reg_err', 'kayıt hatası'));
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
          mbAtRecord(seat, { token: leg, inviteAt: Date.now() }, { result: 'busy', reason: seat.state });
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
  const call = { token, id: '', contact: null, campaignId: '', dest: '', humanAt: '', inviteAt: t0, answeredAt: 0, peak: 0, stats: null };
  mbAtSetSeat(seat, 'ringing');
  let hangTimer = null;
  let sampler = null;
  let ended = false;

  const finish = async (why) => {
    if (ended) return;
    ended = true;
    clearTimeout(hangTimer);
    clearInterval(sampler);
    clearInterval(call.meterTimer);
    if (call.meterSrc) { try { call.meterSrc.disconnect(); } catch (_) {} }
    seat.session = null;
    if (call.audioEl) { try { call.audioEl.srcObject = null; } catch (_) {} }
    if (!call.answeredAt) {
      mbAtRecord(seat, call, { result: 'not_connected', reason: why });
      mbAtNote(seat, `${mbAtT('autotest.not_connected', 'Bağlanamadı')}: ${why}`, true);
      if (seat.state !== 'stopped') mbAtSetSeat(seat, 'ready');
      return;
    }
    const st = call.stats || {};
    const twoWay = st.inPk > 20 && st.outPk > 20;
    const talkMs = Date.now() - call.answeredAt;
    // Müşteri bağlanır bağlanmaz kapattıysa paket birikmez; bu ses hatası değildir.
    const custLeft = !twoWay && talkMs < 1500 && /^remote/.test(String(why || ''));
    if (twoWay) seat.audioOk += 1; else if (!custLeft) seat.audioBad += 1;
    const lossPct = st.inPk ? Math.round((st.lost / (st.inPk + st.lost)) * 1000) / 10 : 0;
    mbAtRecord(seat, call, {
      result: twoWay ? 'ok' : (custLeft ? 'cust_left' : 'audio_bad'),
      talk_sec: Math.round(talkMs / 100) / 10,
      in_pk: st.inPk || 0,
      out_pk: st.outPk || 0,
      loss_pct: lossPct,
      jitter_ms: st.jitter ? Math.round(st.jitter * 1000) : 0,
      level_pct: Math.round(call.peak * 100),
      rtt_ms: st.rtt == null ? null : Math.round(st.rtt * 1000),
      reason: why,
    });
    seat.last = `${twoWay ? '✓' : '✗'} ${mbAtT('autotest.in', 'gelen')} ${st.inPk || 0} / ${mbAtT('autotest.out', 'giden')} ${st.outPk || 0} pk · ${mbAtT('autotest.loss', 'kayıp')} %${lossPct} · ${mbAtT('autotest.level', 'ses')} ${Math.round(call.peak * 100)}%`;
    mbAtNote(seat, `${call.contact?.first_name || ''} ${call.contact?.last_name || call.dest || ''} · ${seat.last}`.trim(), !twoWay);
    if (call.id) void mbAtEdge(seat, 'ack', { id: call.id }, 8000).catch(() => {});
    const stopped = seat.state === 'stopped';
    if (!stopped) mbAtSetSeat(seat, 'wrapping');
    await mbAtDispose(seat, call).catch((e) => mbAtNote(seat, `${mbAtT('autotest.save_fail', 'Sonuç kaydedilemedi')}: ${e.message}`, true));
    if (typeof mbAtSimOnCall === 'function') mbAtSimOnCall(seat, call, 'end');
    if (!stopped) setTimeout(() => { if (seat.state === 'wrapping') mbAtSetSeat(seat, 'ready'); }, MB_AT.opts.wrapSec * 1000);
  };

  session.on('confirmed', () => {
    call.answeredAt = Date.now();
    seat.talked += 1;
    mbAtSetSeat(seat, 'on_call', { name: [call.contact?.first_name, call.contact?.last_name].filter(Boolean).join(' '), phone: call.dest });
    const pc = session.connection;
    const remote = new MediaStream();
    pc?.getReceivers?.().forEach((r) => { if (r.track) remote.addTrack(r.track); });
    const el = new Audio();
    el.srcObject = remote;
    el.muted = !MB_AT.opts.listen;
    el.play().catch(() => {});
    call.audioEl = el;
    // Asterisk PJSIP RTP ses seviyesi başlığı göndermediği için gerçek genliği WebAudio ile ölç.
    try {
      const ctx = MB_AT.audio?.ctx;
      if (ctx && remote.getAudioTracks().length) {
        const src = ctx.createMediaStreamSource(remote);
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        src.connect(an);
        const buf = new Float32Array(an.fftSize);
        call.meterSrc = src;
        call.meterTimer = setInterval(() => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.min(1, Math.sqrt(sum / buf.length) * 3);
          call.peak = Math.max(call.peak, rms);
        }, 250);
      }
    } catch (_) {}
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
    call.humanAt = body.human_at || '';
    call.bridgedAt = body.bridged_at || '';
    if (typeof mbAtSimOnCall === 'function') mbAtSimOnCall(seat, call, 'start');
    if (session.isEnded?.() && call.id && call.answeredAt) void mbAtEdge(seat, 'ack', { id: call.id }, 8000).catch(() => {});
  }).catch((e) => {
    mbAtNote(seat, `${mbAtT('autotest.claim_fail', 'Müşteri kartı alınamadı')}: ${e.message}`, true);
    try { session.terminate(); } catch (_) {}
  });
}

// Bekleme iki sunucu zamanından: tarayıcı saati kayık olabilir.
function mbAtRecord(seat, call, extra) {
  const humanMs = call.humanAt ? Date.parse(call.humanAt) : NaN;
  const bridgedMs = call.bridgedAt ? Date.parse(call.bridgedAt) : NaN;
  const waitMs = call.answeredAt && Number.isFinite(humanMs) && Number.isFinite(bridgedMs) ? Math.max(0, bridgedMs - humanMs) : null;
  if (waitMs != null) { seat.waitSum += waitMs; seat.waitN += 1; }
  const contact = call.contact || {};
  MB_AT.calls.push({
    at: new Date(call.inviteAt || Date.now()).toISOString(),
    leg: call.token || '',
    agent: seat.name,
    ext: seat.ext,
    phone: call.dest || contact.phone || '',
    customer: [contact.first_name, contact.last_name].filter(Boolean).join(' '),
    answer_ms: call.answeredAt && call.inviteAt ? call.answeredAt - call.inviteAt : null,
    wait_ms: waitMs,
    talk_sec: null,
    in_pk: null,
    out_pk: null,
    loss_pct: null,
    jitter_ms: null,
    level_pct: null,
    rtt_ms: null,
    ...extra,
  });
}

function mbAtTalked(c) {
  return c.result === 'ok' || c.result === 'audio_bad' || c.result === 'cust_left';
}

function mbAtSummary() {
  const calls = MB_AT.calls;
  const talked = calls.filter(mbAtTalked);
  const nums = (rows, key) => rows.filter((r) => r[key] != null && r[key] !== '').map((r) => Number(r[key])).filter((n) => Number.isFinite(n));
  const avg = (rows, key) => {
    const vals = nums(rows, key);
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  };
  const maxOf = (rows, key) => {
    const vals = nums(rows, key);
    return vals.length ? Math.max(...vals) : null;
  };
  const end = MB_AT.endedAt || Date.now();
  return {
    minutes: Math.round((end - MB_AT.startedAt) / 6000) / 10,
    agents: MB_AT.seats.length,
    invites: calls.length,
    talked: talked.length,
    audio_ok: calls.filter((c) => c.result === 'ok').length,
    audio_bad: calls.filter((c) => c.result === 'audio_bad').length,
    cust_left: calls.filter((c) => c.result === 'cust_left').length,
    not_connected: calls.filter((c) => c.result === 'not_connected').length,
    busy: calls.filter((c) => c.result === 'busy').length,
    avg_answer_ms: avg(talked, 'answer_ms'),
    avg_wait_ms: avg(talked, 'wait_ms'),
    max_wait_ms: maxOf(talked, 'wait_ms'),
    avg_loss_pct: talked.length ? Math.round(talked.reduce((a, c) => a + (Number(c.loss_pct) || 0), 0) / talked.length * 10) / 10 : null,
    avg_jitter_ms: avg(talked, 'jitter_ms'),
    avg_rtt_ms: avg(talked, 'rtt_ms'),
    per_hour: talked.length && end > MB_AT.startedAt ? Math.round(talked.length / ((end - MB_AT.startedAt) / 3600000)) : 0,
    sim: typeof mbAtSimSummary === 'function' ? mbAtSimSummary() : null,
  };
}

function mbAtRunPayload(extra) {
  return {
    id: MB_AT.runId || null,
    firm_id: MB_AT.firmId,
    started_at: new Date(MB_AT.startedAt).toISOString(),
    ended_at: MB_AT.endedAt ? new Date(MB_AT.endedAt).toISOString() : null,
    opts: { ...MB_AT.opts, campaigns: MB_AT.campaigns.filter((c) => MB_AT.campIds?.includes(c.id)).map((c) => c.name) },
    summary: mbAtSummary(),
    seats: MB_AT.seats.map((s) => ({ name: s.name, ext: s.ext, calls: s.calls, talked: s.talked, audio_ok: s.audioOk, audio_bad: s.audioBad, busy: s.busy, due_cb: s.dueCb || 0, avg_wait_ms: s.waitN ? Math.round(s.waitSum / s.waitN) : null, state: s.state })),
    calls: MB_AT.calls.slice(-2000),
    log: MB_AT.log.slice(0, 200).map((r) => ({ at: new Date(r.at).toISOString(), who: r.who, text: r.text, bad: r.bad })),
    ...(extra || {}),
  };
}

async function mbAtSave(extra) {
  try {
    const id = await sb('rpc/mb_autotest_save', { method: 'POST', body: JSON.stringify({ p_run: mbAtRunPayload(extra) }) });
    if (id && !MB_AT.runId) MB_AT.runId = String(id).replace(/"/g, '');
  } catch (e) {
    console.warn('autotest save:', e?.message);
  }
}

function mbAtEngineCall(firmId, startedIso, endedIso) {
  const start = Date.parse(startedIso);
  const end = Date.parse(endedIso || '') || Date.now();
  return sb('rpc/mb_autotest_engine', {
    method: 'POST',
    body: JSON.stringify({
      p_firm: firmId,
      p_from: new Date(start - 60000).toISOString(),
      p_to: new Date(end + 60000).toISOString(),
      p_end: new Date(end).toISOString(),
    }),
  });
}

// Konuşma bekleme süreleri sunucudaki human_at → bridged_at farkıyla yazılır.
function mbAtApplyWaits(rep) {
  const waits = rep.engine?.waits || {};
  // 18.31 öncesi raporlarda bacak kimliği yok; tarayıcı saatiyle ölçülen bekleme güvenilmez.
  const hasLegs = (rep.calls || []).some((c) => c.leg);
  (rep.calls || []).forEach((c) => {
    if (!hasLegs) c.wait_ms = null;
    else if (c.leg && waits[c.leg] != null && mbAtTalked(c)) c.wait_ms = Number(waits[c.leg]);
  });
  (rep.seats || []).forEach((s) => {
    const vals = (rep.calls || []).filter((c) => c.agent === s.name && c.ext === s.ext && Number.isFinite(Number(c.wait_ms)) && c.wait_ms != null && mbAtTalked(c)).map((c) => Number(c.wait_ms));
    s.avg_wait_ms = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  });
  if (rep.summary) {
    const talked = (rep.calls || []).filter((c) => mbAtTalked(c) && c.wait_ms != null);
    const vals = talked.map((c) => Number(c.wait_ms)).filter((n) => Number.isFinite(n));
    rep.summary.avg_wait_ms = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    rep.summary.max_wait_ms = vals.length ? Math.max(...vals) : null;
  }
}

const MB_AT_DB_CORES = 2;

function mbAtDbLoad(d0, d1, series) {
  if (!d0 || !d1) return null;
  const ms = Date.parse(d1.at) - Date.parse(d0.at);
  const exec = Number(d1.exec_ms) - Number(d0.exec_ms);
  const queries = Number(d1.calls) - Number(d0.calls);
  if (!(ms > 0) || !(exec >= 0) || !(queries >= 0)) return null;
  const rows = Array.isArray(series) ? series : [];
  const peak = (key) => rows.reduce((m, r) => Math.max(m, Number(r?.[key]) || 0), 0);
  return {
    exec_ms: Math.round(exec),
    queries,
    per_min: Math.round(queries / (ms / 60000)),
    busy_pct: Math.round((exec / (ms * MB_AT_DB_CORES)) * 1000) / 10,
    avg_query_ms: queries ? Math.round((exec / queries) * 100) / 100 : null,
    conns: Number(d1.conns) || 0,
    max_conns: Number(d1.max_conns) || null,
    peak_active: Math.max(peak('db_active'), Number(d1.active) || 0),
    peak_longest_ms: peak('longest_ms') || null,
  };
}

function mbAtDbStat() {
  return sb('rpc/mb_autotest_dbstat', { method: 'POST', body: '{}' }).catch(() => null);
}

// Seçili kampanyaların aktif kuyruklarında aranabilir kişi kalmadıysa arama motoru durur; bu hata değildir.
async function mbAtCheckLeft() {
  if (MB_AT.ranOutAt || !MB_AT.campIds?.length) return;
  const raw = await sb('rpc/mb_camp_counts', { method: 'POST', timeoutMs: 8000, body: JSON.stringify({ p_firm: MB_AT.firmId }) }).catch(() => null);
  const pack = raw && raw.camps ? raw : (Array.isArray(raw) ? raw[0] : null);
  if (!Array.isArray(pack?.camps)) return;
  const left = pack.camps
    .filter((c) => MB_AT.campIds.includes(c.id))
    .reduce((sum, c) => sum + (Number(c.left) || 0), 0);
  if (left > 0) return;
  MB_AT.ranOutAt = Date.now();
  MB_AT.log.unshift({ at: Date.now(), who: '', text: mbAtT('autotest.ran_out', 'Aktif kuyruklarda aranacak kişi kalmadı; yeni arama açılmayacak'), bad: true });
  mbAtPaintSoon();
}

function mbAtPendingLegs(engine) {
  const b = engine?.breakdown || {};
  return (Number(b.ringing) || 0) + (Number(b.waiting) || 0);
}

async function mbAtFinishReport() {
  const from = new Date(MB_AT.startedAt - 60000).toISOString();
  const to = new Date((MB_AT.endedAt || Date.now()) + 60000).toISOString();
  const [engine, timeline, db1] = await Promise.all([
    mbAtEngineCall(MB_AT.firmId, new Date(MB_AT.startedAt).toISOString(), new Date(MB_AT.endedAt || Date.now()).toISOString()).catch(() => ({})),
    sb('rpc/mb_ops_timeline', { method: 'POST', timeoutMs: 20000, body: JSON.stringify({ p_from: from, p_to: to, p_firm: MB_AT.firmId }) }).catch(() => null),
    mbAtDbStat(),
    mbAtCheckLeft(),
  ]);
  const events = Array.isArray(timeline?.events) ? timeline.events : [];
  const byKind = {};
  events.forEach((ev) => { byKind[ev.kind] = (byKind[ev.kind] || 0) + 1; });
  const db = mbAtDbLoad(MB_AT.db0, db1, timeline?.series);
  const ranOut = MB_AT.ranOutAt ? new Date(MB_AT.ranOutAt).toISOString() : null;
  const run = mbAtRunPayload({ engine: { ...(engine || {}), events: byKind, event_rows: events.slice(0, 300), db, ran_out_at: ranOut } });
  mbAtApplyWaits(run);
  MB_AT.report = { ...run, firm: '' };
  await mbAtSave({ engine: run.engine, calls: run.calls, seats: run.seats, summary: run.summary });
  MB_AT.report.id = MB_AT.runId;
  mbAtPaint();
  if (mbAtPendingLegs(run.engine)) void mbAtRefreshPending(MB_AT.runId, 0);
}

// Durdurulduğunda hâlâ çalan aramalar 40 sn içinde sonuçlanır; rapor dağılımı sonra tamamlanır.
async function mbAtRefreshPending(runId, tries) {
  await new Promise((done) => setTimeout(done, 25000));
  const rep = MB_AT.report;
  if (!rep || rep.id !== runId || MB_AT.running) return;
  const engine = await mbAtEngineCall(MB_AT.firmId, rep.started_at, rep.ended_at).catch(() => null);
  if (!engine) return;
  rep.engine = { ...rep.engine, ...engine };
  mbAtApplyWaits(rep);
  await mbAtSave({ engine: rep.engine, calls: rep.calls, seats: rep.seats, summary: rep.summary });
  mbAtPaint();
  if (mbAtPendingLegs(engine) && tries < 3) void mbAtRefreshPending(runId, tries + 1);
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
  if (clash.length && !(await mbConfirm(`${mbAtT('autotest.clash', 'Bu temsilciler şu an çevrimiçi, hatları çakışır')}: ${clash.map((a) => a.name).join(', ')}\n\n${mbAtT('autotest.clash_go', 'Yine de başlatılsın mı?')}`))) return;
  const blocked = picked.filter((a) => a.dueCb > 0);
  if (blocked.length && !(await mbConfirm(`${mbAtT('autotest.due_cb_warn', 'Bu temsilcilerin vakti geçmiş geri araması var; geri arama kapanana kadar havuz çağrısı düşmez')}: ${blocked.map((a) => `${a.name} (${a.dueCb})`).join(', ')}\n\n${mbAtT('autotest.clash_go', 'Yine de başlatılsın mı?')}`))) return;
  mbAtSilentStream();
  MB_AT.running = true;
  MB_AT.seats = [];
  MB_AT.log = [];
  MB_AT.calls = [];
  MB_AT.runId = null;
  MB_AT.report = null;
  MB_AT.endedAt = 0;
  MB_AT.startedAt = Date.now();
  MB_AT.db0 = null;
  MB_AT.ranOutAt = 0;
  void mbAtDbStat().then((v) => { MB_AT.db0 = v; });
  MB_AT.saveTimer = setInterval(() => { void mbAtSave(); }, 60000);
  MB_AT.leftTimer = setInterval(() => { void mbAtCheckLeft(); }, 30000);
  if (typeof mbAtSimReset === 'function') mbAtSimReset();
  picked.forEach((a, index) => {
    const seat = mbAtStartSeat(a);
    if (typeof mbAtSimStartSeat === 'function') mbAtSimStartSeat(seat, index);
    void mbAtRest(seat, 'agent_sessions?on_conflict=agent_id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: JSON.stringify({ agent_id: seat.id, agent_name: seat.name, firm_id: seat.firmId, status: 'online', last_seen: new Date().toISOString() }),
    }).catch(() => {});
  });
  // Gerçek ekranla aynı: 3 sn'lik tik; hazır/sarmalamada her tikte, görüşmede ~6 sn'de bir (js/dialer-session.js beatGap).
  // Durum değişimi mbAtSetSeat içinde hemen gider.
  MB_AT.beatTimer = setInterval(() => {
    const now = Date.now();
    MB_AT.seats.forEach((seat) => {
      const onCall = ['ringing', 'on_call'].includes(seat.state);
      if (!onCall && seat.state !== 'ready' && seat.state !== 'wrapping') return;
      if (onCall && now - (seat.beatAt || 0) < 5500) return;
      seat.beatAt = now;
      void mbAtTouch(seat, seat.state === 'ready' ? 'ready' : (onCall ? 'on_call' : 'wrapping'));
    });
  }, 3000);
  MB_AT.presenceTimer = setInterval(() => {
    MB_AT.seats.forEach((seat) => {
      if (['stopped', 'error', 'connecting', 'away'].includes(seat.state)) return;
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
  MB_AT.endedAt = Date.now();
  clearInterval(MB_AT.beatTimer);
  clearInterval(MB_AT.presenceTimer);
  clearInterval(MB_AT.saveTimer);
  clearInterval(MB_AT.leftTimer);
  MB_AT.seats.forEach((seat) => {
    const live = seat.session;
    if (typeof mbAtSimStopSeat === 'function') mbAtSimStopSeat(seat);
    seat.netDown = false;
    mbAtSetSeat(seat, 'stopped');
    if (live) { try { live.terminate(); } catch (_) {} }
    setTimeout(() => { try { seat.ua?.stop(); } catch (_) {} }, 1500);
  });
  mbAtNote(null, mbAtT('autotest.stopped', 'Test durduruldu'));
  MB_AT.report = { pending: true };
  mbAtPaint();
  MB_AT.loadedFor = '';
  // Kapatılan son çağrıların sonucu yazılsın, sonra rapor.
  setTimeout(() => {
    void mbAtFinishReport();
    void mbAtLoad(true);
  }, 2500);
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
  MB_AT.opts.load = document.getElementById('at-load')?.value || 'off';
  MB_AT.opts.screens = num('at-screens', 2, 0, 50);
  MB_AT.opts.mult = num('at-mult', 1, 1, 10);
  MB_AT.opts.tab = document.getElementById('at-tab')?.value || 'off';
  MB_AT.agents.forEach((a) => { a.picked = !!document.getElementById(`at-a-${a.id}`)?.checked; });
  MB_AT.campaigns.forEach((c) => { c.picked = !!document.getElementById(`at-c-${c.id}`)?.checked; });
}

function mbAutoTestPickFirst() {
  mbAtReadForm();
  const n = parseInt(document.getElementById('at-count')?.value || '0', 10) || 0;
  let left = n;
  MB_AT.agents.forEach((a) => {
    a.picked = left > 0 && !a.online && !a.dueCb;
    if (a.picked) left -= 1;
  });
  mbAtPaint();
}

function mbAtSec(ms) {
  return ms == null || !Number.isFinite(Number(ms)) ? '—' : `${(Number(ms) / 1000).toFixed(1)} sn`;
}

function mbAtWhen(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch (_) {
    return String(iso);
  }
}

const MB_AT_CALL_COLS = ['at', 'agent', 'ext', 'customer', 'phone', 'result', 'answer_ms', 'wait_ms', 'talk_sec', 'in_pk', 'out_pk', 'loss_pct', 'jitter_ms', 'rtt_ms', 'level_pct', 'reason'];

function mbAtDownload(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function mbAtFileStem(rep) {
  const d = new Date(rep.started_at || Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  return `otomatik-test-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function mbAutoTestCsv() {
  const rep = MB_AT.report;
  if (!rep?.calls) return;
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = MB_AT_CALL_COLS.map((k) => mbAtT(`autotest.col.${k}`, k));
  const lines = [head.join(';')].concat(rep.calls.map((row) => MB_AT_CALL_COLS.map((k) => {
    if (k === 'at') return cell(mbAtWhen(row.at));
    if (k === 'result') return cell(mbAtT(`autotest.r_${row.result}`, row.result));
    return cell(row[k]);
  }).join(';')));
  const e = rep.engine || {};
  const b = mbAtBreakdown(e, e.by_status);
  lines.push('', `${cell(mbAtT('autotest.b_title', 'Açılan aramaların dağılımı'))};${e.legs ?? ''}`);
  MB_AT_BUCKETS.forEach(([k]) => { if (Number(b[k]) > 0) lines.push(`${cell(mbAtT(`autotest.b_${k}`, MB_AT_BUCKET_FALLBACK[k]))};${b[k]}`); });
  if (e.db) {
    lines.push('', cell(mbAtT('autotest.db_title', 'Veritabanı yükü (tüm sistem, test süresince)')));
    lines.push(`${cell(mbAtT('autotest.t_db_busy', 'Meşguliyet (2 çekirdek)'))};${e.db.busy_pct}`);
    lines.push(`${cell(mbAtT('autotest.t_db_qpm', 'Sorgu / dk'))};${e.db.per_min}`);
    lines.push(`${cell(mbAtT('autotest.t_db_avg', 'Ortalama sorgu'))};${e.db.avg_query_ms ?? ''}`);
    lines.push(`${cell(mbAtT('autotest.t_db_longest', 'En uzun sorgu'))};${e.db.peak_longest_ms ?? ''}`);
    lines.push(`${cell(mbAtT('autotest.t_db_active', 'Eşzamanlı sorgu (en fazla)'))};${e.db.peak_active ?? ''}`);
  }
  mbAtDownload(`${mbAtFileStem(rep)}.csv`, `\uFEFF${lines.join('\r\n')}`, 'text/csv;charset=utf-8');
}

function mbAutoTestJson() {
  const rep = MB_AT.report;
  if (!rep) return;
  mbAtDownload(`${mbAtFileStem(rep)}.json`, JSON.stringify(rep, null, 2), 'application/json');
}

function mbAutoTestCloseReport() {
  MB_AT.report = null;
  mbAtPaint();
}

async function mbAutoTestHistory() {
  MB_AT.history = await sb('rpc/mb_autotest_list', { method: 'POST', body: JSON.stringify({ p_firm: MB_AT.firmId || null }) }).catch(() => []);
  mbAtPaint();
}

async function mbAutoTestOpen(id) {
  const row = await sb('rpc/mb_autotest_get', { method: 'POST', body: JSON.stringify({ p_id: id }) }).catch(() => null);
  if (!row) { toast(mbAtT('autotest.open_fail', 'Rapor açılamadı'), 'err'); return; }
  MB_AT.report = row;
  mbAtPaint();
  // Eski raporlarda dağılım yok ya da çalan aramalar o an bitmemişti; motor verisi yeniden okunur.
  if (row.started_at && row.ended_at && (!row.engine?.breakdown || mbAtPendingLegs(row.engine))) {
    const engine = await mbAtEngineCall(row.firm_id, row.started_at, row.ended_at).catch(() => null);
    if (engine && MB_AT.report === row) {
      row.engine = { ...(row.engine || {}), ...engine };
      mbAtApplyWaits(row);
      mbAtPaint();
    }
  }
}

function mbAtVerdicts(rep) {
  const s = rep.summary || {};
  const e = rep.engine || {};
  const out = [];
  if (s.talked) {
    const measured = (Number(s.audio_ok) || 0) + (Number(s.audio_bad) || 0);
    const pct = measured ? Math.round((s.audio_ok / measured) * 100) : 0;
    out.push([pct >= 95 ? 'ok' : 'bad', `${mbAtT('autotest.v_audio', 'Ses iki yönde çalıştı')}: ${s.audio_ok}/${measured} (%${pct})`]);
    if (Number(s.cust_left) > 0) out.push(['info', `${s.cust_left} ${mbAtT('autotest.v_cust_left', 'müşteri bağlanır bağlanmaz kapattı (ses ölçülemedi, sistem hatası değil)')}`]);
  } else {
    out.push(['bad', mbAtT('autotest.v_no_talk', 'Hiç görüşme bağlanmadı')]);
  }
  if (Number(e.human_not_bridged) > 0) {
    out.push(['bad', `${e.human_not_bridged} ${mbAtT('autotest.v_lost', 'müşteri açtı ama temsilciye bağlanmadan kapattı')}`]);
  }
  if (Number(e.avg_human_to_bridge_ms) > 3000) {
    out.push(['bad', `${mbAtT('autotest.v_wait', 'Müşteri açtıktan sonra temsilciye bağlanma ortalama')} ${mbAtSec(e.avg_human_to_bridge_ms)} (${mbAtT('autotest.v_max', 'en fazla')} ${mbAtSec(e.max_human_to_bridge_ms)}). ${mbAtT('autotest.v_wait_tip', 'Temsilci sayısına göre arama hızı yüksek olabilir.')}`]);
  } else if (e.avg_human_to_bridge_ms != null) {
    out.push(['ok', `${mbAtT('autotest.v_wait', 'Müşteri açtıktan sonra temsilciye bağlanma ortalama')} ${mbAtSec(e.avg_human_to_bridge_ms)}`]);
  }
  if (e.ran_out_at) {
    const at = new Date(e.ran_out_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    out.push(['bad', `${at}: ${mbAtT('autotest.v_ran_out', 'aktif kuyruklarda aranacak kişi kalmadı, sonrasında arama açılmadı (sistem hatası değil). Durdurulmuş kuyruğu açın veya kişi ekleyin.')}`]);
  }
  const afterEnd = Number(e.breakdown?.after_end) || 0;
  if (afterEnd) out.push(['info', `${afterEnd} ${mbAtT('autotest.v_after_end', 'arama test durdurulduktan sonra açıldı; bağlanacak temsilci kalmamıştı (test kaynaklı)')}`]);
  const db = e.db;
  if (db) {
    const line = `%${db.busy_pct} · ${db.per_min} ${mbAtT('autotest.t_db_qpm', 'Sorgu / dk').toLowerCase()} · ${mbAtT('autotest.t_db_longest', 'En uzun sorgu').toLowerCase()} ${db.peak_longest_ms ? mbAtSec(db.peak_longest_ms) : '—'}`;
    const heavy = db.busy_pct >= 50 || Number(db.peak_longest_ms) > 3000;
    out.push([heavy ? 'bad' : 'ok', `${heavy ? mbAtT('autotest.v_db_bad', 'Veritabanı zorlandı') : mbAtT('autotest.v_db_ok', 'Veritabanı rahat')}: ${line}`]);
  }
  const sim = s.sim;
  if (sim?.requests) {
    const failPct = Math.round((sim.fails / sim.requests) * 1000) / 10;
    const heavy = failPct >= 1 || Number(sim.p95_ms) > 1500;
    out.push([heavy ? 'bad' : 'ok', `${heavy ? mbAtT('autotest.v_sim_bad', 'Ekran istekleri zorlandı') : mbAtT('autotest.v_sim_ok', 'Ekran istekleri sorunsuz')}: ${sim.per_min}/${mbAtT('autotest.min', 'dk')} · p95 ${sim.p95_ms ?? '—'} ms · %${failPct} ${mbAtT('autotest.v_sim_fail', 'hata')}`]);
  }
  if (Number(s.busy) > 0) out.push(['bad', `${s.busy} ${mbAtT('autotest.v_busy', 'çağrı temsilci meşgulken geldi')}`]);
  if (Number(s.not_connected) > 0) out.push(['bad', `${s.not_connected} ${mbAtT('autotest.v_nc', 'çağrı temsilciye ulaştı ama bağlanamadı')}`]);
  const cbBlocked = (rep.seats || []).filter((x) => Number(x.due_cb) > 0 && !x.calls);
  if (cbBlocked.length) {
    out.push(['bad', `${cbBlocked.map((x) => x.name).join(', ')}: ${mbAtT('autotest.v_due_cb', 'vakti geçmiş geri araması olduğu için havuz çağrısı verilmedi')}`]);
  }
  const ev = e.events || {};
  const evTotal = Object.values(ev).reduce((a, b) => a + Number(b || 0), 0);
  if (evTotal) {
    const parts = Object.entries(ev).map(([k, n]) => `${typeof repStallKind === 'function' ? repStallKind(k) : k} ${n}`).join(', ');
    out.push(['bad', `${mbAtT('autotest.v_events', 'Sistem günlüğüne düşen sorunlar')}: ${parts}`]);
  } else {
    out.push(['ok', mbAtT('autotest.v_no_events', 'Test süresince donma, yavaşlama veya veritabanı sorunu kaydedilmedi')]);
  }
  return out;
}

const MB_AT_BUCKETS = [
  ['talked', '#16a34a'], ['voicemail', '#7c3aed'], ['no_answer', '#64748b'], ['unused', '#94a3b8'],
  ['busy', '#d97706'], ['phone_off', '#475569'], ['hung_up', '#dc2626'], ['after_end', '#f97316'],
  ['waiting', '#0ea5e9'], ['ringing', '#2563eb'], ['other', '#a1a1aa'],
];

const MB_AT_BUCKET_FALLBACK = {
  talked: 'Temsilciyle konuştu', voicemail: 'Telesekreter', no_answer: 'Cevap vermedi', unused: 'Numara kullanılmıyor',
  busy: 'Meşgul', phone_off: 'Telefon kapalı', hung_up: 'Açtı, bağlanmadan kapattı', after_end: 'Test bitince açtı (temsilci kalmamıştı)',
  waiting: 'Rapor anında beklemedeydi', ringing: 'Rapor anında hâlâ çalıyordu', other: 'Diğer',
};

function mbAtBreakdown(e, st) {
  if (e.breakdown && typeof e.breakdown === 'object') return e.breakdown;
  const out = {};
  Object.entries(st || {}).forEach(([k, n]) => {
    const key = ['done', 'bridged'].includes(k) ? 'talked' : (k === 'stuck' || k === 'gone' ? 'hung_up' : (['queued', 'ringing'].includes(k) ? 'ringing' : (k === 'human' ? 'waiting' : (MB_AT_BUCKET_FALLBACK[k] ? k : 'other'))));
    out[key] = (out[key] || 0) + Number(n || 0);
  });
  return out;
}

function mbAtBreakdownHtml(e, st) {
  const b = mbAtBreakdown(e, st);
  const total = Number(e.legs) || Object.values(b).reduce((a, n) => a + Number(n || 0), 0);
  if (!total) return '';
  const parts = MB_AT_BUCKETS.filter(([k]) => Number(b[k]) > 0);
  const bar = parts.map(([k, color]) => `<div title="${mbAtEsc(mbAtT(`autotest.b_${k}`, MB_AT_BUCKET_FALLBACK[k]))}: ${b[k]}" style="width:${(Number(b[k]) / total) * 100}%;background:${color};"></div>`).join('');
  const rows = parts.map(([k, color]) => `<div style="display:flex;align-items:center;gap:6px;font-size:13px;padding:2px 0;">
      <span style="width:10px;height:10px;border-radius:2px;background:${color};display:inline-block;"></span>
      <span style="min-width:34px;font-weight:700;text-align:right;">${b[k]}</span>
      <span>${mbAtEsc(mbAtT(`autotest.b_${k}`, MB_AT_BUCKET_FALLBACK[k]))}</span>
      <span style="color:var(--text-3);font-size:12px;">%${Math.round((Number(b[k]) / total) * 100)}</span></div>`).join('');
  const pending = mbAtPendingLegs({ breakdown: b });
  return `<div style="margin-bottom:14px;">
      <div style="font-weight:600;font-size:13px;margin-bottom:6px;">${mbAtEsc(mbAtT('autotest.b_title', 'Açılan aramaların dağılımı'))} · ${total}</div>
      <div style="display:flex;height:12px;border-radius:6px;overflow:hidden;margin-bottom:8px;">${bar}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:0 16px;">${rows}</div>
      ${pending ? `<div style="font-size:12px;color:var(--text-3);margin-top:4px;">${mbAtEsc(mbAtT('autotest.b_pending', 'Çalan aramalar bitince rapor kendini günceller'))}</div>` : ''}
    </div>`;
}

function mbAtDbHtml(db, tile) {
  if (!db) return '';
  const color = db.busy_pct >= 50 ? '#dc2626' : (db.busy_pct >= 25 ? '#d97706' : '#16a34a');
  return `<div style="margin-bottom:14px;">
      <div style="font-weight:600;font-size:13px;margin-bottom:6px;">${mbAtEsc(mbAtT('autotest.db_title', 'Veritabanı yükü (tüm sistem, test süresince)'))}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        ${tile(mbAtT('autotest.t_db_busy', 'Meşguliyet (2 çekirdek)'), `%${db.busy_pct}`, color)}
        ${tile(mbAtT('autotest.t_db_qpm', 'Sorgu / dk'), db.per_min)}
        ${tile(mbAtT('autotest.t_db_avg', 'Ortalama sorgu'), db.avg_query_ms == null ? '—' : `${db.avg_query_ms} ms`)}
        ${tile(mbAtT('autotest.t_db_longest', 'En uzun sorgu'), db.peak_longest_ms ? mbAtSec(db.peak_longest_ms) : '—', Number(db.peak_longest_ms) > 3000 ? '#dc2626' : '')}
        ${tile(mbAtT('autotest.t_db_active', 'Eşzamanlı sorgu (en fazla)'), db.peak_active ?? '—')}
        ${tile(mbAtT('autotest.t_db_conns', 'Bağlantı'), db.max_conns ? `${db.conns}/${db.max_conns}` : db.conns)}
      </div></div>`;
}

function mbAtReportHtml(rep) {
  if (rep.pending) return `<div style="padding:16px 0;color:var(--text-3);">${mbAtEsc(mbAtT('autotest.preparing', 'Rapor hazırlanıyor…'))}</div>`;
  const s = rep.summary || {};
  const e = rep.engine || {};
  const st = e.by_status || {};
  const tile = (label, value, color) => `<div style="background:var(--bg-2,rgba(0,0,0,.03));border-radius:10px;padding:10px 12px;min-width:120px;">
      <div style="font-size:11px;color:var(--text-3);">${mbAtEsc(label)}</div>
      <div style="font-size:20px;font-weight:700;${color ? `color:${color};` : ''}">${mbAtEsc(value)}</div></div>`;
  const vColor = { ok: '#16a34a', bad: '#dc2626', info: '#64748b' };
  const vIcon = { ok: '✓', bad: '⚠', info: 'ℹ' };
  const verdicts = mbAtVerdicts(rep).map(([kind, text]) => `<div style="font-size:13px;padding:3px 0;color:${vColor[kind]};">${vIcon[kind]} ${mbAtEsc(text)}</div>`).join('');
  const seatRows = (rep.seats || []).map((x) => `<tr><td>${mbAtEsc(x.name)} <span style="color:var(--text-3);">· ${mbAtEsc(x.ext)}</span></td>
      <td>${x.calls}</td><td>${x.talked}</td><td><span style="color:#16a34a;">${x.audio_ok}</span> / <span style="color:#dc2626;">${x.audio_bad}</span></td>
      <td>${x.busy}</td><td>${mbAtEsc(mbAtSec(x.avg_wait_ms))}</td></tr>`).join('');
  const resColor = { ok: '#16a34a', audio_bad: '#dc2626', not_connected: '#dc2626', busy: '#d97706', cust_left: '#64748b' };
  const calls = (rep.calls || []).slice().reverse().slice(0, 300).map((c) => `<tr>
      <td>${mbAtEsc(mbAtWhen(c.at))}</td><td>${mbAtEsc(c.agent)}</td><td>${mbAtEsc(c.customer || c.phone || '')}</td>
      <td style="color:${resColor[c.result] || 'inherit'};font-weight:600;">${mbAtEsc(mbAtT(`autotest.r_${c.result}`, c.result))}</td>
      <td>${mbAtEsc(mbAtSec(c.wait_ms))}</td><td>${c.talk_sec ?? '—'}</td>
      <td>${c.in_pk ?? '—'} / ${c.out_pk ?? '—'}</td><td>${c.loss_pct == null ? '—' : `%${c.loss_pct}`}</td>
      <td>${c.jitter_ms ?? '—'}</td><td style="font-size:11px;color:var(--text-3);">${mbAtEsc(c.reason || '')}</td></tr>`).join('');
  return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0 12px;">
      <div style="font-size:13px;color:var(--text-2);">${mbAtEsc(mbAtWhen(rep.started_at))} → ${mbAtEsc(mbAtWhen(rep.ended_at))}${rep.firm ? ` · ${mbAtEsc(rep.firm)}` : ''}${rep.opts?.campaigns?.length ? ` · ${mbAtEsc(rep.opts.campaigns.join(', '))}` : ''}</div>
      <div style="display:flex;gap:8px;">
        <button type="button" class="btn btn-sm" onclick="mbAutoTestCsv()">⬇ ${mbAtEsc(mbAtT('autotest.dl_csv', 'Görüşmeler (Excel/CSV)'))}</button>
        <button type="button" class="btn btn-sm" onclick="mbAutoTestJson()">⬇ ${mbAtEsc(mbAtT('autotest.dl_json', 'Tüm log (JSON)'))}</button>
        <button type="button" class="btn btn-sm btn-primary" onclick="mbAutoTestCloseReport()">${mbAtEsc(mbAtT('autotest.new', 'Yeni test'))}</button>
      </div></div>
    <div style="margin-bottom:12px;">${verdicts}</div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
      ${tile(mbAtT('autotest.t_minutes', 'Süre'), `${s.minutes ?? 0} dk`)}
      ${tile(mbAtT('autotest.t_agents', 'Temsilci'), s.agents ?? 0)}
      ${tile(mbAtT('autotest.t_dials', 'Açılan arama'), e.legs ?? '—')}
      ${tile(mbAtT('autotest.t_human', 'Müşteri açtı'), e.human ?? '—')}
      ${tile(mbAtT('autotest.t_talked', 'Temsilciye bağlandı'), s.talked ?? 0, '#16a34a')}
      ${tile(mbAtT('autotest.t_lost', 'Bağlanmadan kapattı'), e.human_not_bridged ?? '—', Number(e.human_not_bridged) ? '#dc2626' : '')}
      ${tile(mbAtT('autotest.t_wait', 'Müşteri bekleme ort.'), mbAtSec(e.avg_human_to_bridge_ms))}
      ${tile(mbAtT('autotest.t_audio', 'Ses iyi'), `${s.audio_ok ?? 0}/${(Number(s.audio_ok) || 0) + (Number(s.audio_bad) || 0)}`, s.audio_bad ? '#dc2626' : '#16a34a')}
      ${tile(mbAtT('autotest.t_loss', 'Paket kaybı ort.'), s.avg_loss_pct == null ? '—' : `%${s.avg_loss_pct}`)}
      ${tile(mbAtT('autotest.t_rate', 'Saatlik görüşme'), s.per_hour ?? 0)}
    </div>
    ${mbAtBreakdownHtml(e, st)}
    ${mbAtDbHtml(e.db, tile)}
    ${mbAtSimReportHtml(s.sim, tile)}
    <div class="tbl-wrap" style="margin-bottom:14px;"><table><thead><tr>
      <th>${mbAtEsc(mbAtT('autotest.c_agent', 'Temsilci'))}</th><th>${mbAtEsc(mbAtT('autotest.c_calls', 'Gelen çağrı'))}</th>
      <th>${mbAtEsc(mbAtT('autotest.c_talked', 'Bağlandı'))}</th><th>${mbAtEsc(mbAtT('autotest.c_audio', 'Ses iyi / kötü'))}</th>
      <th>${mbAtEsc(mbAtT('autotest.c_busy', 'Meşgulde gelen'))}</th><th>${mbAtEsc(mbAtT('autotest.c_wait', 'Müşteri bekleme'))}</th>
    </tr></thead><tbody>${seatRows}</tbody></table></div>
    <div class="tbl-wrap" style="max-height:360px;overflow:auto;"><table><thead><tr>
      <th>${mbAtEsc(mbAtT('autotest.col.at', 'Saat'))}</th><th>${mbAtEsc(mbAtT('autotest.col.agent', 'Temsilci'))}</th>
      <th>${mbAtEsc(mbAtT('autotest.col.customer', 'Müşteri'))}</th><th>${mbAtEsc(mbAtT('autotest.col.result', 'Sonuç'))}</th>
      <th>${mbAtEsc(mbAtT('autotest.col.wait_ms', 'Bekleme'))}</th><th>${mbAtEsc(mbAtT('autotest.col.talk_sec', 'Görüşme sn'))}</th>
      <th>${mbAtEsc(mbAtT('autotest.col.packets', 'Paket gelen/giden'))}</th><th>${mbAtEsc(mbAtT('autotest.col.loss_pct', 'Kayıp'))}</th>
      <th>${mbAtEsc(mbAtT('autotest.col.jitter_ms', 'Jitter ms'))}</th><th>${mbAtEsc(mbAtT('autotest.col.reason', 'Not'))}</th>
    </tr></thead><tbody>${calls || `<tr><td colspan="10">—</td></tr>`}</tbody></table></div>`;
}

function mbAtSimFormHtml() {
  const o = MB_AT.opts;
  const sel = (id, cur, rows) => `<select id="${id}" class="form-input" style="width:auto;">${rows.map(([k, l]) => `<option value="${k}"${String(cur) === String(k) ? ' selected' : ''}>${mbAtEsc(l)}</option>`).join('')}</select>`;
  return `<div style="border-top:1px solid var(--border,rgba(0,0,0,.08));padding-top:8px;display:flex;flex-direction:column;gap:8px;">
      <label>${mbAtEsc(mbAtT('autotest.load', 'Ekran yükü'))}
        ${sel('at-load', o.load, [
    ['off', mbAtT('autotest.load_off', 'Kapalı (sadece arama)')],
    ['profile', mbAtT('autotest.load_profile', 'Trafik profili (hafif)')],
    ['screen', mbAtT('autotest.load_screen', 'Gerçek ekran (ağır)')],
    ['both', mbAtT('autotest.load_both', 'İkisi birden')],
  ])}</label>
      <label>${mbAtEsc(mbAtT('autotest.screens', 'Gerçek ekranlı temsilci (İkisi birden)'))} <input type="number" id="at-screens" class="form-input" min="0" max="50" value="${o.screens}" style="width:70px;"></label>
      <label>${mbAtEsc(mbAtT('autotest.mult', 'Yük çarpanı'))}
        ${sel('at-mult', o.mult, [[1, '1x'], [2, '2x'], [5, '5x'], [10, '10x']])}</label>
      <label>${mbAtEsc(mbAtT('autotest.tab', 'Sekme davranışı'))}
        ${sel('at-tab', o.tab, [
    ['off', mbAtT('autotest.tab_off', 'Kapalı')],
    ['light', mbAtT('autotest.tab_light', 'Hafif: arada arka plan')],
    ['mid', mbAtT('autotest.tab_mid', 'Orta: arka plan, yenileme, kopma')],
    ['hard', mbAtT('autotest.tab_hard', 'Sert: sık yenileme, uyku, kopma')],
  ])}</label>
      <div style="font-size:11px;color:var(--text-3);">${mbAtEsc(mbAtT('autotest.screen_warn', 'Gerçek ekran her temsilci için uygulamayı gizli olarak açar (~300 MB bellek). 8-10 üstünde bilgisayar yavaşlayabilir.'))}</div>
    </div>`;
}

function mbAtSimReportHtml(sim, tile) {
  if (!sim || sim.mode === 'off' && !Object.values(sim.tab || {}).some(Boolean)) return '';
  const modeLabel = {
    off: mbAtT('autotest.load_off', 'Kapalı (sadece arama)'),
    profile: mbAtT('autotest.load_profile', 'Trafik profili (hafif)'),
    screen: mbAtT('autotest.load_screen', 'Gerçek ekran (ağır)'),
    both: mbAtT('autotest.load_both', 'İkisi birden'),
  }[sim.mode] || sim.mode;
  const tab = sim.tab || {};
  const failPct = sim.requests ? Math.round((sim.fails / sim.requests) * 1000) / 10 : 0;
  return `<div style="margin-bottom:14px;">
      <div style="font-weight:600;font-size:13px;margin-bottom:6px;">${mbAtEsc(mbAtT('autotest.sim_title', 'Ekran yükü ve sekme simülasyonu'))} · ${mbAtEsc(modeLabel)} · ${sim.mult}x${sim.frames ? ` · ${sim.frames} ${mbAtEsc(mbAtT('autotest.sim_frames', 'gerçek ekran'))}` : ''}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        ${sim.requests ? tile(mbAtT('autotest.sim_rpm', 'Ekran isteği / dk'), sim.per_min) : ''}
        ${sim.requests ? tile(mbAtT('autotest.sim_fail', 'Başarısız istek'), `${sim.fails} (%${failPct})`, failPct >= 1 ? '#dc2626' : '') : ''}
        ${sim.requests ? tile(mbAtT('autotest.sim_avg', 'Ortalama yanıt'), sim.avg_ms == null ? '—' : `${sim.avg_ms} ms`) : ''}
        ${sim.requests ? tile(mbAtT('autotest.sim_p95', 'Yavaş %5 (p95)'), sim.p95_ms == null ? '—' : `${sim.p95_ms} ms`, Number(sim.p95_ms) > 1500 ? '#dc2626' : '') : ''}
        ${sim.requests ? tile(mbAtT('autotest.sim_max', 'En yavaş'), sim.max_ms == null ? '—' : mbAtSec(sim.max_ms), Number(sim.max_ms) > 3000 ? '#dc2626' : '') : ''}
        ${tile(mbAtT('autotest.sim_hide', 'Sekme arka plana düştü'), tab.hide || 0)}
        ${tile(mbAtT('autotest.sim_reload', 'Sayfa yenilendi'), tab.reload || 0)}
        ${tile(mbAtT('autotest.sim_wifi', 'Wi-Fi koptu'), tab.wifi || 0)}
        ${tile(mbAtT('autotest.sim_sleep', 'Bilgisayar uyudu'), tab.sleep || 0)}
      </div></div>`;
}

function mbAtHistoryHtml() {
  const rows = Array.isArray(MB_AT.history) ? MB_AT.history : null;
  const btn = `<button type="button" class="btn btn-sm" onclick="mbAutoTestHistory()">${mbAtEsc(mbAtT('autotest.history', 'Geçmiş testler'))}</button>`;
  if (!rows) return `<div style="margin-top:14px;">${btn}</div>`;
  const list = rows.length
    ? rows.map((r) => {
      const s = r.summary || {};
      return `<tr><td>${mbAtEsc(mbAtWhen(r.started_at))}</td><td>${mbAtEsc(r.firm || '')}</td><td>${s.minutes ?? '—'} dk</td>
        <td>${s.agents ?? '—'}</td><td>${s.talked ?? 0}</td><td>${s.audio_ok ?? 0}/${s.talked ?? 0}</td>
        <td><button type="button" class="btn btn-sm" onclick="mbAutoTestOpen('${mbAtEsc(r.id)}')">${mbAtEsc(mbAtT('autotest.open_report', 'Raporu aç'))}</button></td></tr>`;
    }).join('')
    : `<tr><td colspan="7">—</td></tr>`;
  return `<div style="margin-top:16px;"><div style="font-weight:600;font-size:13px;margin-bottom:6px;">${mbAtEsc(mbAtT('autotest.history', 'Geçmiş testler'))}</div>
    <div class="tbl-wrap"><table><thead><tr><th>${mbAtEsc(mbAtT('autotest.col.at', 'Saat'))}</th><th>${mbAtEsc(mbAtT('autotest.h_firm', 'Firma'))}</th>
    <th>${mbAtEsc(mbAtT('autotest.t_minutes', 'Süre'))}</th><th>${mbAtEsc(mbAtT('autotest.t_agents', 'Temsilci'))}</th>
    <th>${mbAtEsc(mbAtT('autotest.t_talked', 'Temsilciye bağlandı'))}</th><th>${mbAtEsc(mbAtT('autotest.t_audio', 'Ses iyi'))}</th><th></th></tr></thead>
    <tbody>${list}</tbody></table></div></div>`;
}

let _mbAtPaintTimer = null;
function mbAtPaintSoon() {
  if (_mbAtPaintTimer) return;
  _mbAtPaintTimer = setTimeout(() => { _mbAtPaintTimer = null; mbAtPaint(); }, 250);
}

const MB_AT_STATE_COLOR = { away: '#f97316', connecting: '#64748b', ready: '#2563eb', ringing: '#d97706', on_call: '#16a34a', wrapping: '#7c3aed', stopped: '#94a3b8', error: '#dc2626' };

function mbAtPaint() {
  const host = document.getElementById('mb-autotest-host');
  if (!host) return;
  const open = MB_AT.open || MB_AT.running || !!MB_AT.report;
  const head = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
    <div class="card-title" style="margin:0;">${mbAtEsc(mbAtT('autotest.title', 'Otomatik test'))}</div>
    <div style="display:flex;gap:8px;align-items:center;">
      ${MB_AT.running
        ? `<span style="font-size:12px;color:#16a34a;font-weight:600;">● ${mbAtEsc(mbAtT('autotest.running', 'Çalışıyor'))} · ${Math.round((Date.now() - MB_AT.startedAt) / 60000)} dk</span>
           <button type="button" class="btn btn-sm btn-danger" onclick="mbAutoTestStop()">${mbAtEsc(mbAtT('autotest.stop', 'Durdur'))}</button>`
        : `<button type="button" class="btn btn-sm" onclick="mbAutoTestToggle()">${mbAtEsc(open ? mbAtT('autotest.hide', 'Gizle') : mbAtT('autotest.open', 'Test kur'))}</button>`}
    </div></div>`;
  if (!open) { host.innerHTML = `<div class="card" style="margin-bottom:12px;">${head}</div>`; return; }
  if (!MB_AT.running && MB_AT.report) {
    host.innerHTML = `<div class="card" style="margin-bottom:12px;">${head}${mbAtReportHtml(MB_AT.report)}</div>`;
    return;
  }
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
          ${a.dueCb ? `<span style="color:#7c3aed;font-size:11px;">● ${mbAtEsc(mbAtT('autotest.due_cb', 'geri arama var'))} (${a.dueCb})</span>` : ''}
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
          ${mbAtSimFormHtml()}
          <button type="button" class="btn btn-primary" onclick="mbAutoTestStart()">${mbAtEsc(mbAtT('autotest.start', 'Testi başlat'))}</button>
        </div>
      </div>${mbAtHistoryHtml()}`;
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
  window.mbAutoTestCsv = mbAutoTestCsv;
  window.mbAutoTestJson = mbAutoTestJson;
  window.mbAutoTestCloseReport = mbAutoTestCloseReport;
  window.mbAutoTestHistory = mbAutoTestHistory;
  window.mbAutoTestOpen = mbAutoTestOpen;
} catch (_) {}
