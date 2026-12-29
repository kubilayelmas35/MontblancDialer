// ─────────────────────────────────────────────
// Harici SIP / WebRTC (JsSIP) — Telnyx yan seçenek
// Tarayıcı UDP/TCP 5060 konuşamaz; WSS gerekir.
// ─────────────────────────────────────────────

let _sipUa = null;
let _sipSocket = null;
let _sipConnecting = false;

function mbVoiceProvider() {
  const raw = String(window.__mbVoiceProvider || 'telnyx').trim().toLowerCase();
  return raw === 'sip' ? 'sip' : 'telnyx';
}

function mbIsSipVoice() {
  return mbVoiceProvider() === 'sip';
}

function mbSipCfg() {
  return {
    host: String(window.__mbSipHost || '').trim(),
    port: String(window.__mbSipPort || '5060').trim() || '5060',
    transport: String(window.__mbSipTransport || 'udp').trim().toLowerCase() || 'udp',
    wss: String(window.__mbSipWss || '').trim(),
    user: String(window.__mbSipExtUser || '').trim(),
    pass: String(window.__mbSipExtPass || '').trim(),
    register: window.__mbSipRegister === true || window.__mbSipRegister === '1' || window.__mbSipRegister === 1,
  };
}

function mbSipWssUrl(cfg) {
  const raw = String(cfg?.wss || '').trim();
  if (!raw) return '';
  if (/^wss?:\/\//i.test(raw)) return raw;
  if (/^https:\/\//i.test(raw)) return raw.replace(/^https/i, 'wss');
  if (/^http:\/\//i.test(raw)) return raw.replace(/^http/i, 'ws');
  return `wss://${raw.replace(/^\/+/, '')}`;
}

function mbSipUriUser(user, host) {
  const u = String(user || '').trim();
  const h = String(host || '').trim();
  if (!u) return '';
  if (/^sip:/i.test(u)) return u;
  if (u.includes('@')) return `sip:${u}`;
  return h ? `sip:${u}@${h}` : `sip:${u}`;
}

function mbSipTarget(dest, host) {
  const digits = String(dest || '').replace(/[^\d+]/g, '');
  const clean = digits.startsWith('+') ? digits : digits.replace(/\D/g, '');
  if (!clean) return '';
  const h = String(host || '').trim();
  return h ? `sip:${clean}@${h}` : `sip:${clean}`;
}

function mbSipLib() {
  if (typeof JsSIP !== 'undefined') return JsSIP;
  return null;
}

function mbSipDisconnect() {
  _sipConnecting = false;
  try { _sipUa?.stop?.(); } catch (e) {}
  _sipUa = null;
  _sipSocket = null;
  if (mbIsSipVoice()) {
    telnyxReady = false;
    if (typeof updateConnectionStatus === 'function') updateConnectionStatus('disconnected');
  }
}

function mbWrapSipSession(session, direction, dest) {
  const call = {
    id: String(session?.id || ('sip-' + Date.now() + '-' + Math.random().toString(16).slice(2))),
    sipCallId: String(session?.request?.call_id || session?._request?.call_id || session?.id || ''),
    direction: direction === 'inbound' ? 'inbound' : 'outbound',
    state: 'new',
    remoteStream: null,
    options: { destinationNumber: String(dest || '').replace(/\D/g, '') },
    destinationNumber: String(dest || '').replace(/\D/g, ''),
    __mbSip: session,
    __mbProvider: 'sip',
    hangup() {
      try { session.terminate(); } catch (e) {}
      this.state = 'hangup';
    },
    hold() {
      try { session.hold(); } catch (e) {}
      this.state = 'held';
      this.held = true;
    },
    unhold() {
      try { session.unhold(); } catch (e) {}
      this.state = 'active';
      this.held = false;
    },
    muteAudio() {
      try { session.mute({ audio: true, video: false }); } catch (e) {}
    },
    unmuteAudio() {
      try { session.unmute({ audio: true, video: false }); } catch (e) {}
    },
    answer() {
      try {
        session.answer({
          mediaConstraints: { audio: true, video: false },
          pcConfig: mbSipPcConfig(),
        });
      } catch (e) {}
    },
  };

  const bump = (state, extra) => {
    call.state = state;
    if (extra && typeof extra === 'object') Object.assign(call, extra);
    if (typeof mbOnHopperCall === 'function') mbOnHopperCall(call);
  };

  session.on('peerconnection', (data) => {
    const pc = data?.peerconnection || session.connection;
    if (!pc || pc.__mbStreamHook) return;
    pc.__mbStreamHook = true;
    pc.addEventListener('track', (ev) => {
      const stream = ev.streams?.[0];
      if (stream) {
        call.remoteStream = stream;
        // Yalnız bridge sonrası (_liveCallId) veya manuel önizleme; elemede meşgul anonsu yok.
        const bridged = typeof _liveCallId !== 'undefined' && _liveCallId && call.id === _liveCallId;
        const manualEarly = !!call.__mbManual;
        if ((bridged || manualEarly || call.__mbSupervisor) && typeof _attachLiveAudio === 'function') {
          _attachLiveAudio(call);
        }
      }
    });
  });

  session.on('progress', (e) => {
    const resp = e?.response;
    if (resp) mbSipStampFail(call, { message: resp, cause: '' });
    const off = typeof mbPhoneOff === 'function' && mbPhoneOff(call);
    const busy = typeof mbBusyLine === 'function' && mbBusyLine(call);
    if (off || busy) {
      call.__mbLineCue = off ? 'phone_off' : 'busy';
      const tracks = call.remoteStream?.getAudioTracks?.() || [];
      const hasAudio = tracks.some((t) => t.readyState === 'live');
      if (call.__mbManual && hasAudio) {
        if (typeof _attachLiveAudio === 'function') _attachLiveAudio(call);
        setTimeout(() => { try { session.terminate(); } catch (err) {} }, 3200);
        return;
      }
      if (typeof mbSilenceLiveAudio === 'function') mbSilenceLiveAudio(call);
      if (call.__mbManual && typeof mbPlayLineCue === 'function') mbPlayLineCue(call.__mbLineCue);
      try { session.terminate(); } catch (err) {}
      return;
    }
    const code = Number(call.sipCode || 0);
    if (code === 100 || code === 180 || code === 183) {
      call.sipCode = 0;
      call.sip_code = 0;
    }
    bump('ringing');
  });
  session.on('accepted', () => {
    if (!call.sipAnsweredAt) call.sipAnsweredAt = Date.now();
    bump('active');
  });
  session.on('confirmed', () => {
    if (!call.sipAnsweredAt) call.sipAnsweredAt = Date.now();
    bump('active');
    try {
      const pc = session.connection;
      const receivers = pc?.getReceivers?.() || [];
      const tracks = receivers.map((r) => r.track).filter((t) => t && t.kind === 'audio');
      if (tracks.length) {
        call.remoteStream = new MediaStream(tracks);
        const bridged = typeof _liveCallId !== 'undefined' && _liveCallId && call.id === _liveCallId;
        const manualEarly = !!call.__mbManual;
        if ((bridged || manualEarly || call.__mbSupervisor) && typeof _attachLiveAudio === 'function') {
          _attachLiveAudio(call);
        }
      }
    } catch (e) {}
    if (typeof _telnyxCall !== 'undefined' && _telnyxCall === call) {
      if (typeof mbArmLocalRecording === 'function') mbArmLocalRecording(call);
      else if (typeof mbStartCallRecording === 'function') mbStartCallRecording(call);
    }
  });
  session.on('hold', () => bump('held', { held: true }));
  session.on('unhold', () => bump('active', { held: false }));
  session.on('muted', () => {});
  session.on('ended', (e) => {
    if (!call.sipEndedAt) call.sipEndedAt = Date.now();
    mbSipStampFail(call, e);
    bump('hangup');
  });
  session.on('failed', (e) => {
    if (!call.sipEndedAt) call.sipEndedAt = Date.now();
    mbSipStampFail(call, e);
    bump('hangup');
  });

  return call;
}

function mbSipStampFail(call, e) {
  if (!call) return;
  const msg = e?.message;
  const sip = Number(msg?.status_code || 0) || 0;
  let reason = '';
  try {
    reason = String(msg?.getHeader?.('Reason') || '');
    if (!reason && typeof msg?.parseHeader === 'function') {
      const parsed = msg.parseHeader('Reason');
      reason = Array.isArray(parsed) ? parsed.join(' ') : String(parsed || '');
    }
  } catch (err) {}
  const q850 = Number((String(reason).match(/cause\s*=\s*(\d+)/i) || [])[1] || 0) || 0;
  if (sip) {
    call.sipCode = sip;
    call.sip_code = sip;
  }
  if (q850) {
    call.causeCode = q850;
    call.cause_code = q850;
  }
  const cause = String(e?.cause || '');
  const phrase = String(msg?.reason_phrase || '');
  call.cause = [cause, phrase, reason].filter(Boolean).join(' ');
  call.sip_reason = cause || phrase || reason;
  call.sipReason = call.sip_reason;
}

function mbSipPcConfig() {
  return {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  };
}

function mbSipConnect(attempt) {
  // Test çerçevesi hat açmaz; aynı dahili test hattında kayıtlı.
  if (window.MB_PASSIVE_VIEW) return;
  const n = attempt || 0;
  const lib = mbSipLib();
  if (!lib) {
    if (n < 20) {
      setTimeout(() => mbSipConnect(n + 1), 400);
      return;
    }
    telnyxReady = false;
    if (typeof updateConnectionStatus === 'function') updateConnectionStatus('disconnected');
    if (typeof toast === 'function') {
      toast(typeof t === 'function' ? t('line.sip.lib_missing') : 'SIP kütüphanesi yüklenmedi', 'err');
    }
    return;
  }

  const cfg = mbSipCfg();
  const wss = mbSipWssUrl(cfg);
  const uri = mbSipUriUser(cfg.user, cfg.host);
  if (!cfg.host || !cfg.user || !cfg.pass || !wss || !uri) {
    telnyxReady = false;
    if (typeof updateConnectionStatus === 'function') updateConnectionStatus('disconnected');
    if (typeof toast === 'function') {
      toast(typeof t === 'function' ? t('line.sip.need_wss') : 'Harici SIP için sunucu, kullanıcı, şifre ve WSS gerekir', 'err');
    }
    return;
  }

  try {
    mbSipDisconnect();
    _sipConnecting = true;
    if (typeof updateConnectionStatus === 'function') updateConnectionStatus('connecting');

    lib.debug?.enable?.('JsSIP:*');
    try { lib.debug?.disable?.('JsSIP:*'); } catch (e) {}

    const socket = new lib.WebSocketInterface(wss);
    _sipSocket = socket;
    const ua = new lib.UA({
      sockets: [socket],
      uri,
      password: cfg.pass,
      display_name: cfg.user,
      register: !!cfg.register,
      session_timers: false,
      connection_recovery_max_interval: 30,
      connection_recovery_min_interval: 2,
    });
    _sipUa = ua;

    const mine = () => _sipUa === ua;
    let downWait = null;
    const lineBack = () => {
      if (downWait) { clearTimeout(downWait); downWait = null; }
      _sipConnecting = false;
      telnyxReady = true;
      if (typeof updateConnectionStatus === 'function') updateConnectionStatus('connected');
      if (typeof toast === 'function') {
        toast(typeof t === 'function' ? t('dial.health.push.line') : 'Hat bağlantısı hazır', 'ok');
      }
      if (typeof mbNotePoolLine === 'function') mbNotePoolLine(true);
    };
    const lineDownSoon = (toastMsg) => {
      if (!mine() || downWait || !telnyxReady) return;
      const settle = () => {
        downWait = null;
        if (!mine()) return;
        // Sekme yeni uyandıysa soket kopması beklenen toparlanmadır; hat dönmezse sonra yaz.
        if (typeof mbOpsInResume === 'function' && mbOpsInResume()) {
          downWait = setTimeout(settle, 4000);
          return;
        }
        telnyxReady = false;
        if (typeof updateConnectionStatus === 'function') updateConnectionStatus('disconnected');
        if (typeof mbPoolNote === 'function') mbPoolNote('line_down', '', 'wss');
        if (typeof mbNotePoolLine === 'function') mbNotePoolLine(false);
        if (toastMsg && typeof toast === 'function') toast(toastMsg, 'err');
      };
      downWait = setTimeout(settle, 6000);
    };

    ua.on('connected', () => {
      if (!mine()) return;
      if (!cfg.register) lineBack();
    });

    ua.on('disconnected', () => {
      if (!mine()) return;
      _sipConnecting = false;
      lineDownSoon('');
    });

    ua.on('registered', () => {
      if (!mine()) return;
      lineBack();
    });

    ua.on('unregistered', () => {
      if (!mine() || !cfg.register) return;
      lineDownSoon('');
    });

    ua.on('registrationFailed', (e) => {
      if (!mine()) return;
      _sipConnecting = false;
      const cause = String(e?.cause || e?.response?.reason_phrase || 'failed').slice(0, 80);
      const wakeNoise = typeof mbOpsInResume === 'function' && mbOpsInResume();
      if (!wakeNoise && typeof mbPoolNote === 'function') mbPoolNote('line_down', '', cause);
      const msg = '❌ SIP kayıt hatası: ' + cause;
      if (telnyxReady) lineDownSoon(msg);
      else if (typeof toast === 'function') toast(msg, 'err');
    });

    ua.on('newRTCSession', (data) => {
      if (!mine()) return;
      const session = data?.session;
      if (!session) return;
      if (data.originator === 'remote') {
        const req = data.request || session._request || session.request;
        const spyHeader = String(req?.getHeader?.('X-MB-Spy') || req?.getHeader?.('x-mb-spy') || '').trim();
        const expect = window._mbCoachExpect && Date.now() < window._mbCoachExpect.until ? window._mbCoachExpect : null;
        const spy = spyHeader || (expect ? (expect.role || 'monitor') : '');
        if (spy && expect && typeof mbTakeSpyCall === 'function') {
          mbTakeSpyCall(session, spy);
          return;
        }
        const leg = String(req?.getHeader?.('X-MB-Leg') || '').trim();
        if (leg && leg !== 'spy') {
          mbTakeServerAmdCall(session, leg);
          return;
        }
        const from = String(session.remote_identity?.uri?.user || session.remote_identity?.display_name || '');
        const call = mbWrapSipSession(session, 'inbound', from);
        call.state = 'ringing';
        if (typeof mbOfferInboundCall === 'function') {
          void mbOfferInboundCall(call);
          return;
        }
        if (typeof mbOnHopperCall === 'function') mbOnHopperCall(call);
      }
    });

    ua.start();
  } catch (e) {
    _sipConnecting = false;
    telnyxReady = false;
    if (typeof updateConnectionStatus === 'function') updateConnectionStatus('disconnected');
    if (typeof toast === 'function') toast('❌ SIP hatası: ' + (e?.message || e), 'err');
  }
}

let _mbAmdPoll = null;
let _mbAmdPollBusy = false;

async function mbAmdEdge(action, payload, timeoutMs) {
  const headers = typeof mbAuthHeaders === 'function' ? mbAuthHeaders() : { 'Content-Type': 'application/json' };
  // Takılan bir istek havuz nabzını durdurur; sunucu personeli kopmuş sayıp bekleyen müşteriyi kapatır.
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const waitMs = Number(timeoutMs) > 0 ? Number(timeoutMs) : 10000;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), waitMs) : null;
  let res;
  try {
    res = await fetch(`${SB_URL}/functions/v1/sip-amd`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, ...(payload || {}) }),
      signal: ctrl ? ctrl.signal : undefined,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || (body && body.error && action !== 'ping')) {
    const detail = String(body?.detail || body?.message || '').trim();
    const code = String(body?.error || 'amd');
    throw new Error(detail && detail !== code ? `${code}: ${detail}` : code);
  }
  return body;
}

function mbEnsureAmdPoll() {
  if (_mbAmdPoll) return;
  _mbAmdPoll = setInterval(() => { void mbPollServerAmd(); }, 1200);
}

function mbFinishServerAmd(row, status) {
  if (!row || row.serverDone || row.phase === 'live') return;
  row.serverDone = true;
  if (typeof _hopper !== 'undefined') _hopper = _hopper.filter((r) => r !== row);
  if (row.serverId) void mbAmdEdge('ack', { id: row.serverId }).catch(() => {});
  const map = { voicemail: 'voicemail', phone_off: 'phone_off', busy: 'busy', unused: 'unused', stuck: 'stuck' };
  if (typeof mbCloseMiss === 'function') mbCloseMiss(row, map[status] || 'no_answer');
  if (typeof mbRefreshHopperUi === 'function') mbRefreshHopperUi();
}

async function mbPollServerAmd() {
  if (_mbAmdPollBusy) return;
  const rows = (typeof _hopper !== 'undefined' ? _hopper : []).filter((r) => r.server);
  if (!rows.length) return;
  _mbAmdPollBusy = true;
  try {
  let body;
  try { body = await mbAmdEdge('poll', {}); } catch { return; }
  const legs = new Map((body.legs || []).map((leg) => [String(leg.id), leg]));
  rows.forEach((row) => {
    if (row.pool || row.serverDone || row.phase === 'live') return;
    const age = Date.now() - (row.serverAt || 0);
    const leg = row.serverId ? legs.get(String(row.serverId)) : null;
    if (!leg) {
      if (row.serverId && age > 90000) mbFinishServerAmd(row, 'no_answer');
      return;
    }
    const status = String(leg.status || '');
    if (status === 'human') {
      row.phase = 'hold';
      row.answeredAt = row.answeredAt || Date.now();
      row.serverReady = true;
      if (age > 100000) mbFinishServerAmd(row, 'stuck');
      return;
    }
    if (status === 'bridged') {
      if (!row.serverBridgedAt) row.serverBridgedAt = Date.now();
      if (row.phase !== 'live' && Date.now() - row.serverBridgedAt > 25000) mbFinishServerAmd(row, 'no_answer');
      return;
    }
    if (['voicemail', 'phone_off', 'busy', 'no_answer', 'unused', 'gone', 'stuck'].includes(status)) {
      mbFinishServerAmd(row, status === 'gone' ? 'no_answer' : status);
    }
  });
  const waiting = (typeof _hopper !== 'undefined' ? _hopper : [])
    .filter((r) => r.server && r.serverReady && r.phase === 'hold' && !r.serverDone)
    .sort((a, b) => (Number(a.answeredAt) || 0) - (Number(b.answeredAt) || 0));
  const busy = typeof _agentBusy === 'function' && _agentBusy();
  const live = typeof _liveCallId !== 'undefined' && _liveCallId;
  const next = waiting[0];
  if (!busy && !live && next && !next.serverBridgeSent) {
    next.serverBridgeSent = true;
    mbAmdEdge('bridge', { id: next.serverId }).catch((e) => {
      const msg = String(e?.message || '');
      if (/channel|no such|not found/i.test(msg)) mbFinishServerAmd(next, 'stuck');
      else next.serverBridgeSent = false;
    });
  }
  } finally {
    _mbAmdPollBusy = false;
  }
}

function mbServerAmdPlace(destination, callerNumber, contact, work) {
  const digits = String(destination || '').replace(/\D/g, '');
  const call = {
    id: 'amd-' + Date.now() + '-' + Math.random().toString(16).slice(2),
    state: 'ringing',
    server: true,
    options: { destinationNumber: digits },
    hangup() {
      this.state = 'hangup';
      this.sipEndedAt = Date.now();
      if (this.serverId) void mbAmdEdge('drop', { id: this.serverId }).catch(() => {});
    },
  };
  const row = typeof _rememberHopper === 'function' ? _rememberHopper(call, contact, digits, work !== 'auto') : null;
  if (row) {
    row.server = true;
    row.phase = 'dialing';
    row.serverAt = Date.now();
    row.call = call;
  }
  mbEnsureAmdPoll();
  void mbAmdEdge('start', {
    dest: digits,
    caller: callerNumber || '',
    contact_id: contact?.id || '',
  }).then((body) => {
    call.serverId = body.id;
    call.serverToken = body.token;
    if (call.state === 'hangup') {
      void mbAmdEdge('drop', { id: body.id }).catch(() => {});
      return;
    }
    if (row) {
      row.serverId = body.id;
      row.serverToken = body.token;
      row.phase = 'ringing';
    }
    if (typeof mbRefreshHopperUi === 'function') mbRefreshHopperUi();
  }).catch((e) => {
    if (row && typeof _hopper !== 'undefined') _hopper = _hopper.filter((r) => r !== row);
    if (contact && typeof mbReleaseUnanswered === 'function') mbReleaseUnanswered(contact, 'no_answer');
    if (typeof toast === 'function') toast((typeof t === 'function' ? t('dial.x.server_dial_fail') : 'Sunucu araması çıkmadı: ') + (e?.message || ''), 'err', 3200);
  });
}

function mbShowPoolOffer(offer) {
  if (!offer?.token || !offer?.contact || typeof _rememberHopper !== 'function') return;
  const token = String(offer.token);
  const existing = (typeof _hopper !== 'undefined' ? _hopper : []).find((r) => r.pool && r.serverToken === token);
  if (existing) return;
  const contact = offer.contact;
  const call = {
    id: 'pool-' + String(offer.id || token),
    state: 'ringing',
    server: true,
    __mbPool: true,
    __mbServerHuman: true,
    __mbContact: contact,
    hangup() { this.state = 'hangup'; },
  };
  const row = _rememberHopper(call, contact, offer.dest || contact.phone || '', false);
  if (!row) return;
  row.server = true;
  row.pool = true;
  row.serverToken = token;
  row.serverId = offer.id || '';
  row.humanAt = offer.humanAt || offer.human_at || '';
  row.phase = 'hold';
  row.serverBridgeSent = true;
  row.answeredAt = Date.now();
  row.call = call;
}

function mbClearStalePoolOffer(token) {
  if (typeof _hopper === 'undefined') return;
  const keep = String(token || '');
  _hopper = _hopper.filter((r) => {
    if (!r?.pool) return true;
    if (r.phase === 'live' || (typeof _liveCallId !== 'undefined' && r.id === _liveCallId)) return true;
    if (keep && r.serverToken === keep) return true;
    return false;
  });
}

function mbPoolNote(ev, token, info, ms) {
  try { console.info('[MB-POOL]', ev, String(token || '').slice(0, 6), info || ''); } catch (e) {}
  if (typeof mbDialTrace === 'function') mbDialTrace('pool.' + ev, { token: String(token || '').slice(0, 6), info: info || '' });
  const body = { ev, token: String(token || ''), info: String(info || '').slice(0, 200) };
  if (Number.isFinite(ms)) body.ms = Math.round(ms);
  void mbAmdEdge('note', body).catch(() => {});
}

// JsSIP tüm ICE adaylarını bekler; bazı ağlarda bu 5-10 sn sürer ve müşteri kapatır.
function mbFastIce(session, token) {
  let done = false;
  let timer = null;
  session.on('icecandidate', (e) => {
    if (done) return;
    const line = String(e?.candidate?.candidate || '');
    if (/ typ (srflx|relay) /.test(line)) {
      done = true;
      if (timer) clearTimeout(timer);
      try { e.ready(); } catch (err) {}
      return;
    }
    if (!timer) {
      timer = setTimeout(() => {
        if (done) return;
        done = true;
        mbPoolNote('ice_timeout', token, 'hetzner', 1200);
        try { e.ready(); } catch (err) {}
      }, 1200);
    }
  });
}

function mbSipAnswerNow(session, token) {
  if (session.__mbAnswered) return;
  session.__mbAnswered = true;
  try {
    session.answer({
      mediaConstraints: { audio: true, video: false },
      pcConfig: mbSipPcConfig(),
    });
    mbPoolNote('answer', token, '');
  } catch (e) {
    mbPoolNote('answer_err', token, String(e?.message || e));
  }
}

// Müşteri zaten hatta. Başka numara çalıyor diye çağrı kesilmez; canlı görüşme ve mola keser.
function mbPoolSeatCanTake(st, flags) {
  const status = typeof st === 'string' ? st : '';
  const f = flags || {};
  if (status === 'break' || f.breakHeld || f.manualBreak) return false;
  if (f.stopped) return false;
  if (f.live || status === 'on_call' || status === 'wrapping') return false;
  return status === 'ready' || status === 'calling' || status === 'offline' || status === '';
}
// end mbPoolSeatCanTake

function mbPoolInviteAllowed() {
  const st = typeof dialerStatus === 'string' ? dialerStatus : '';
  return mbPoolSeatCanTake(st, {
    stopped: !!window._mbPoolStopped,
    breakHeld: !!window._mbBreakHeld,
    manualBreak: window._mbManualHome === 'break',
    live: typeof _liveCallId !== 'undefined' && !!_liveCallId,
  });
}

// Havuzdaki müşteri bağlanırken diğer çalan numaralar cevap yok olarak düşer.
function mbYieldRingingForPool(keepToken) {
  if (typeof _hopper === 'undefined' || !Array.isArray(_hopper)) return;
  const keep = String(keepToken || '');
  const drop = _hopper.filter((r) => {
    if (!r || r.pool || r.phase === 'live' || r.phase === 'hold' || r.answeredAt) return false;
    if (keep && r.serverToken === keep) return false;
    return r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'screen';
  });
  drop.forEach((r) => {
    if (r.call) r.call.__mbCancelled = true;
    if (r.contact && typeof mbCloseMiss === 'function') mbCloseMiss(r, 'no_answer');
    try { r.call?.hangup?.(); } catch (e) {}
  });
  if (!drop.length) return;
  _hopper = _hopper.filter((r) => !drop.includes(r));
  if (typeof _outboundDialPending !== 'undefined') {
    _outboundDialPending = _hopper.some((r) => r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'screen');
  }
  if (typeof mbRefreshHopperUi === 'function') mbRefreshHopperUi();
}

function mbPoolWakeForInvite() {
  if (typeof dialerStatus === 'string' && dialerStatus !== 'offline' && dialerStatus !== '') return;
  window._mbPoolStopped = false;
  window._mbFloorHold = '';
  if (typeof setDialerStatus === 'function') setDialerStatus('ready');
  if (typeof updateSessionInDB === 'function') updateSessionInDB('ready');
}

function mbTakeServerAmdCall(session, leg) {
  const token = String(leg || '').trim();
  const t0 = Date.now();
  const st = typeof dialerStatus !== 'undefined' ? dialerStatus : '';
  mbPoolNote('invite', token, `st=${st}`);
  if (!mbPoolInviteAllowed()) {
    mbPoolNote('invite_busy', token, `st=${st}`);
    try { session.terminate(); } catch (e) {}
    return;
  }
  mbYieldRingingForPool(token);
  if (st === 'offline' || st === '') {
    mbPoolNote('invite_wake', token, `st=${st}`);
    mbPoolWakeForInvite();
  }
  mbFastIce(session, token);
  const known = (typeof _hopper !== 'undefined' ? _hopper : []).find((r) => r.server && r.serverToken === token);
  let legId = known?.serverId || '';
  let closed = false;
  let talked = false;
  let humanAt = known?.humanAt || '';
  // Açılmadan düşen çağrıyı sunucu "takıldı" yazar; "done" yazılırsa kişi "aranıyor"da kalır.
  const close = () => {
    if (closed || !legId || !talked) return;
    closed = true;
    void mbAmdEdge('ack', { id: legId }).catch(() => {});
  };
  const markAnswered = () => {
    talked = true;
    const waitMs = humanAt ? Date.now() - new Date(humanAt).getTime() : (Date.now() - t0);
    const waitSec = Number.isFinite(waitMs) && waitMs >= 0 ? Math.round(waitMs / 1000) : null;
    window._mbAgentAnswerSec = waitSec;
    mbPoolNote('accepted', token, `${Date.now() - t0}ms wait=${waitSec == null ? '-' : waitSec}s`);
    if (typeof refreshStatusElapsed === 'function') refreshStatusElapsed();
  };
  session.on('accepted', markAnswered);
  session.on('failed', (e) => {
    const cause = String(e?.cause || '');
    const code = Number(e?.message?.status_code || e?.response?.status_code || 0);
    const ms = Date.now() - t0;
    mbPoolNote('failed', token, `${e?.originator || ''} ${cause} ${ms}ms`);
    const transport = /connection error|request timeout|internal error|websocket/i.test(cause);
    const server = cause === 'SIP Failure' && [408, 500, 502, 503, 504].includes(code);
    if (transport || server) mbPoolNote('line_fail', token, `${cause}${code ? ' ' + code : ''} ${ms}ms`, ms);
  });
  session.on('ended', (e) => {
    mbPoolNote('ended', token, `${e?.originator || ''} ${e?.cause || ''}`);
    close();
  });
  if (known) {
    mbAnswerPoolLeg(session, known, token);
    return;
  }
  // Müşteri zaten hatta bekliyor; kart bilgisi gelene kadar açmayı geciktirme.
  mbSipAnswerNow(session, token);
  void mbAmdEdge('claim', { token }).then((body) => {
    if (!body?.ok || !body.contact) {
      mbPoolNote('claim_fail', token, JSON.stringify(body || {}).slice(0, 120));
      try { session.terminate(); } catch (e) {}
      return;
    }
    if (!mbPoolInviteAllowed()) {
      mbPoolNote('claim_busy', token, `st=${typeof dialerStatus !== 'undefined' ? dialerStatus : ''}`);
      try { session.terminate(); } catch (e) {}
      return;
    }
    const handoff = String(body.handoff || '').trim();
    if (handoff && typeof toast === 'function') toast(handoff, 'info', 7000);
    legId = String(body.id || '');
    humanAt = body.human_at || body.bridged_at || humanAt || '';
    if (session.isEnded?.()) close();
    mbShowPoolOffer({ token, id: body.id, dest: body.dest, contact: body.contact, humanAt });
    const row = (typeof _hopper !== 'undefined' ? _hopper : []).find((r) => r.serverToken === token);
    if (!row) {
      mbPoolNote('no_row', token, '');
      try { session.terminate(); } catch (e) {}
      return;
    }
    row.humanAt = humanAt;
    mbAnswerPoolLeg(session, row, token);
  }).catch((e) => {
    mbPoolNote('claim_err', token, String(e?.message || e));
    try { session.terminate(); } catch (err) {}
  });
}

function mbAnswerPoolLeg(session, row, token) {
  if (session.isEnded?.()) {
    mbPoolNote('gone_before_wrap', token, '');
    return;
  }
  const call = mbWrapSipSession(session, 'outbound', row.dest || '');
  call.__mbServerHuman = true;
  call.__mbPool = !!row.pool;
  call.__mbManual = !!row.manual;
  call.id = row.id;
  if (row.contact) call.__mbContact = row.contact;
  row.call = call;
  row.serverBridgeSent = true;
  if (!session.__mbAnswered) {
    mbSipAnswerNow(session, token);
    return;
  }
  // Açılış kayıt öncesi bitti; accepted olayı kaçtıysa bağlantıyı elle başlat.
  if (session.isEstablished?.()) {
    call.sipAnsweredAt = call.sipAnsweredAt || Date.now();
    call.state = 'active';
    if (typeof mbOnHopperCall === 'function') mbOnHopperCall(call);
  }
}

async function mbAmdPing() {
  try {
    const body = await mbAmdEdge('ping', {});
    const say = (key, fb) => (typeof t === 'function' ? t(key) : fb);
    if (typeof toast === 'function') toast(body.ok ? say('dial.x.ami_ready', 'AMI hazır') : (say('dial.x.ami_missing', 'AMI yok: ') + (body.error || '')), body.ok ? 'ok' : 'err', 2800);
  } catch (e) {
    if (typeof toast === 'function') toast((typeof t === 'function' ? t('dial.x.ami_missing') : 'AMI yok: ') + (e?.message || ''), 'err', 3200);
  }
}

function mbSipMakeCall(destination, callerNumber, contact, work) {
  // Numara ile ara sunucu elemesinden geçmez: çalma ve telesekreter sesi temsilciye olduğu gibi gelir.
  if (window.__mbServerAmd && work === 'auto') {
    if (!_sipUa || !telnyxReady) {
      _outboundDialPending = false;
      if (typeof toast === 'function') toast(typeof t === 'function' ? t('dial.no_line') : 'Hat bağlantısı yok', 'err');
      return;
    }
    mbServerAmdPlace(destination, callerNumber, contact, work);
    return;
  }
  if (!_sipUa || !telnyxReady) {
    _outboundDialPending = false;
    if (typeof toast === 'function') toast(typeof t === 'function' ? t('dial.no_line') : 'Hat bağlantısı yok', 'err');
    return;
  }
  if (typeof mbLineCallBlockedSync === 'function' && mbLineCallBlockedSync(callerNumber, destination)) {
    _outboundDialPending = false;
    if (typeof mbNoteIntlBlocked === 'function') mbNoteIntlBlocked(contact);
    if (typeof dialerStatus !== 'undefined' && dialerStatus === 'calling' && typeof setDialerStatus === 'function') {
      setDialerStatus('ready');
    }
    return;
  }
  if (typeof mbDialPhoneBad === 'function' && mbDialPhoneBad(destination)) {
    if (typeof mbDropUnusedNumber === 'function') mbDropUnusedNumber(contact, work !== 'auto');
    return;
  }

  const cfg = mbSipCfg();
  const target = mbSipTarget(destination, cfg.host);
  if (!target) {
    _outboundDialPending = false;
    if (typeof toast === 'function') toast('Arama numarası geçersiz', 'err');
    return;
  }

  try {
    window._mbOutboundManual = work !== 'auto';
    window._mbManualAttempt = work !== 'auto';
    if (work !== 'auto' && contact && !contact.queue_id && typeof mbPlaceInManualQueue === 'function') {
      void mbPlaceInManualQueue(contact);
    }

    const session = _sipUa.call(target, {
      mediaConstraints: { audio: true, video: false },
      pcConfig: mbSipPcConfig(),
      rtcOfferConstraints: { offerToReceiveAudio: true, offerToReceiveVideo: false },
    });
    const call = mbWrapSipSession(session, 'outbound', destination);
    call.state = 'ringing';
    call.__mbManual = work !== 'auto';
    // Kişi çağrı nesnesine yapışık kalsın — hopper satırı silinse bile geri bulunur
    const who = contact || (typeof currentContact !== 'undefined' ? currentContact : null);
    if (who) call.__mbContact = who;
    if (typeof _rememberHopper === 'function') {
      _rememberHopper(call, who, destination, call.__mbManual);
    }
    window._mbOutboundManual = false;
    if (typeof _telnyxCall !== 'undefined' && !_telnyxCall) _telnyxCall = call;
    if (typeof callStart !== 'undefined' && !callStart) callStart = Date.now();
    _outboundDialPending = true;
    if (typeof mbOnHopperCall === 'function') mbOnHopperCall(call);
  } catch (e) {
    window._mbOutboundManual = false;
    _outboundDialPending = false;
    if (typeof toast === 'function') toast('Arama hatası: ' + (e?.message || e), 'err');
  }
}

function mbSipSend(type, data) {
  data = data || {};
  switch (type) {
    case 'MB_CONNECT':
      mbSipConnect();
      break;
    case 'MB_CALL':
      if (typeof mbNoteCallStart === 'function') mbNoteCallStart(data.callerNumber, data.work || 'manual');
      mbSipMakeCall(data.destination, data.callerNumber, data.contact, data.work || 'manual');
      break;
    case 'MB_HANGUP':
      if (typeof mbHangupLiveOrWave === 'function') mbHangupLiveOrWave();
      break;
    case 'MB_MUTE': {
      const live = typeof _liveCallId !== 'undefined' && _liveCallId
        ? (typeof _hopper !== 'undefined' ? _hopper.find((r) => r.id === _liveCallId) : null)
        : null;
      const call = live?.call || (typeof _telnyxCall !== 'undefined' ? _telnyxCall : null);
      if (!call) break;
      try {
        if (data.muted) call.muteAudio?.();
        else call.unmuteAudio?.();
      } catch (e) {}
      break;
    }
    case 'MB_HOLD': {
      const live = typeof _liveCallId !== 'undefined' && _liveCallId
        ? (typeof _hopper !== 'undefined' ? _hopper.find((r) => r.id === _liveCallId) : null)
        : null;
      const call = live?.call || (typeof _telnyxCall !== 'undefined' ? _telnyxCall : null);
      const want = !!data.hold;
      if (want && typeof mbStartHoldMusic === 'function') {
        void mbStartHoldMusic(call, live?.contact || (typeof currentContact !== 'undefined' ? currentContact : null));
      } else if (typeof mbStopHoldMusic === 'function') {
        mbStopHoldMusic(call);
      }
      if (call) {
        try { want ? call.hold?.() : call.unhold?.(); } catch (e) {}
      }
      if (live && !want) live.agentHold = false;
      if (typeof mbMarkLiveHold === 'function') mbMarkLiveHold(want);
      break;
    }
    case 'MB_DISCONNECT':
      mbSipDisconnect();
      break;
    default:
      break;
  }
}
