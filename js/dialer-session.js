// Çağrı, aktarma ve hat — dialer.js ile aynı global kapsam
// Sunucu saati açık. Her sekme yalnız koltuğa dokunur; planı saat kurar.
window.MB_POOL_CLOCK = true;
// ── Çağrı Aktarma (Transfer) ──────────────────

let _xferRealtimeSub = null;
let _xferPoll = null;
const _xferSeen = new Set();

function mbStartTransferWatch() {
  _startTransferSubscription().catch(() => {});
  if (_xferPoll) return;
  void mbPollIncomingTransfers();
  _xferPoll = setInterval(() => { void mbPollIncomingTransfers(); }, 4000);
}

async function mbPollIncomingTransfers() {
  if (typeof dialerStatus === 'undefined' || dialerStatus !== 'ready') return;
  if (!currentUser?.id || typeof sb !== 'function') return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (typeof mbSbCongested === 'function' && mbSbCongested()) return;
  const since = new Date(Date.now() - 180000).toISOString();
  const rows = await sb(
    `pending_transfers?to_agent_id=eq.${currentUser.id}&status=eq.pending&created_at=gte.${encodeURIComponent(since)}&select=id,contact_phone,contact_name,from_agent_name,created_at&order=created_at.asc&limit=5`,
    { timeoutMs: 4000, optional: true }
  ).catch(() => []);
  if (!Array.isArray(rows) || (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(rows))) return;
  rows.forEach((row) => { if (row) _consumeIncomingTransfer(row); });
}

async function _startTransferSubscription() {
  if (_xferRealtimeSub || !currentUser?.id) return;
  const client = typeof getSupabaseClient === 'function' ? await getSupabaseClient() : null;
  if (!client) return;
  _xferRealtimeSub = client
    .channel(`transfer-inbox-${currentUser.id}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'pending_transfers', filter: `to_agent_id=eq.${currentUser.id}` },
      (payload) => { if (payload.new) _consumeIncomingTransfer(payload.new); }
    )
    .subscribe();
}

async function _stopTransferSubscription() {
  if (!_xferRealtimeSub) return;
  try {
    const client = typeof getSupabaseClient === 'function' ? await getSupabaseClient() : null;
    if (client) await client.removeChannel(_xferRealtimeSub);
  } catch (_) {}
  _xferRealtimeSub = null;
}

function _consumeIncomingTransfer(row) {
  if (dialerStatus !== 'ready' || _fakeCallActive || _inboundTestRingOpen) return;
  if (Date.now() - new Date(row.created_at).getTime() > 180000) return;
  const seenId = String(row?.id || '');
  if (seenId) {
    if (_xferSeen.has(seenId)) return;
    _xferSeen.add(seenId);
    if (_xferSeen.size > 40) {
      const first = _xferSeen.values().next().value;
      if (first) _xferSeen.delete(first);
    }
  }

  const phone = row.contact_phone || '';
  const contactName = row.contact_name || phone;
  const fromAgent = row.from_agent_name || '—';
  const parts = contactName.split(/\s+/);

  const contact = {
    id: `xfer-${row.id}`,
    phone,
    first_name: parts[0] || (typeof t === 'function' ? t('dial.contact_transfer') : 'Transfer'),
    last_name: parts.slice(1).join(' ') || '',
    firm_id: currentUser.firm_id,
    campaign_id: selectedCampId || campaigns?.[0]?.id || null,
    status: 'pending',
    attempt_count: 0,
    is_inbound_test: true,
    _testScenario: 'forwarded',
    _testFromAgentName: fromAgent,
  };

  void beginInboundTestCall({
    phone,
    displayName: contactName,
    contact,
    routeDetail: typeof tReplace === 'function' ? tReplace('dial.route_from', { name: fromAgent }) : `Aktaran: ${fromAgent}`,
    isExternalInbound: false,
    onAccept: () => {
      sb(`pending_transfers?id=eq.${row.id}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ status: 'accepted' }),
      }).catch(() => {});
    },
  });
}

async function openTransferModal() {
  if (dialerStatus !== 'on_call') return;
  const fid = currentUser?.firm_id;
  if (!fid) return;

  const list = document.getElementById('transfer-agent-list');
  if (list) list.innerHTML = `<div style="font-size:12px;color:var(--text-3);">${escapeHtml(typeof t === 'function' ? t('dial.transfer_loading') : '…')}</div>`;
  openModal('m-transfer');

  const rows = await sb(
    `agent_sessions?firm_id=eq.${fid}&status=eq.ready&select=agent_id,agent_name&order=agent_name.asc`
  ).catch(() => []);
  const agents = (rows || []).filter(a => a.agent_id !== currentUser.id);

  if (!list) return;
  if (!agents.length) {
    list.innerHTML = `<div style="font-size:12px;color:var(--text-3);">${escapeHtml(typeof t === 'function' ? t('dial.transfer_no_agents') : '')}</div>`;
    return;
  }
  list.innerHTML = agents.map(a => `
<button class="transfer-agent-btn" onclick="executeTransfer('${escapeHtml(a.agent_id)}','${escapeHtml(a.agent_name || a.agent_id)}')">
  <div class="transfer-agent-avatar">${escapeHtml((a.agent_name || '?').charAt(0).toUpperCase())}</div>
  <div class="transfer-agent-name">${escapeHtml(a.agent_name || a.agent_id)}</div>
  <span class="transfer-agent-badge">${escapeHtml(typeof t === 'function' ? t('dial.transfer_ready_badge') : 'Hazır')}</span>
</button>`).join('');
}

async function executeTransfer(toAgentId, toAgentName) {
  closeModal('m-transfer');
  const fid   = currentUser?.firm_id;
  const phone = currentContact?.phone || '';
  const name  = `${currentContact?.first_name || ''} ${currentContact?.last_name || ''}`.trim();
  try {
    await sb('pending_transfers', {
      method: 'POST',
      prefer: 'return=minimal',
      body: JSON.stringify({
        firm_id: fid,
        from_agent_id: currentUser.id,
        from_agent_name: currentUser.name,
        to_agent_id: toAgentId,
        contact_phone: phone,
        contact_name: name,
        status: 'pending',
      }),
    });
    toast(typeof tReplace === 'function' ? tReplace('dial.transfer_toast', { name: toAgentName }) : '', 'ok', 2800);
    toast(typeof t === 'function' ? t('dial.transfer_hold') : 'Hat sizde kalır', 'ok', 4600);
  } catch (e) {
    toast((typeof t === 'function' ? t('dial.transfer_err') : 'Aktarma hatası: ') + e.message, 'err');
  }
}

function _hideInboundExternalFluidCue() {
  if (_inboundExternalCueTimer) {
    clearTimeout(_inboundExternalCueTimer);
    _inboundExternalCueTimer = null;
  }
  const custEmpty = document.getElementById('cust-empty');
  const cue = document.getElementById('cust-empty-inbound-cue');
  custEmpty?.classList.remove('cust-empty--inbound-external');
  if (cue) cue.style.display = 'none';
}

function _hasLiveCallInProgress() {
  return dialerStatus === 'on_call' && (!!_telnyxCall || !!_fakeCallActive || !!_outboundDialPending);
}

function toggleUnfinalizedCallsPanel() {
  if (_hasLiveCallInProgress()) {
    toast(typeof t === 'function' ? t('dial.close_active_first') : 'Önce aktif çağrıyı kapatın', 'err', 2200);
    return;
  }
  _unfinalizedCallsOpen = !_unfinalizedCallsOpen;
  const list = document.getElementById('unfinalized-calls-list');
  const btn = document.getElementById('unfinalized-calls-toggle');
  if (list) list.style.display = _unfinalizedCallsOpen ? 'flex' : 'none';
  if (btn) {
    btn.textContent = _unfinalizedCallsOpen
      ? (typeof t === 'function' ? t('dial.unfinal.close') : 'Kapat')
      : (typeof t === 'function' ? t('dial.unfinal.open') : 'Aç');
  }
  if (_unfinalizedCallsOpen) void loadUnfinalizedCalls();
}

async function loadUnfinalizedCalls() {
  _openBadgeAt = Date.now();
  const el = document.getElementById('unfinalized-calls-list');
  const btn = document.getElementById('unfinalized-calls-toggle');
  if (!el || !currentUser) return;
  const say = (key, fb) => (typeof t === 'function' ? t(key) : fb);
  try {
    const firmId = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser.firm_id;
    let campIds = [];
    if (firmId) {
      const rows = await sb(`campaigns?select=id,settings,firm_id&status=eq.active&firm_id=eq.${firmId}`).catch(() => []);
      campIds = (rows || []).filter((c) => typeof mbUserSeesCampaign !== 'function' || mbUserSeesCampaign(c, currentUser.id)).map((c) => c.id);
    }
    const setBtnText = (count) => {
      mbPaintUnfinalizedCount(count);
      if (!btn) return;
      btn.textContent = _unfinalizedCallsOpen ? say('dial.unfinal.close', 'Kapat') : say('dial.unfinal.open', 'Aç');
    };
    const uid = String(currentUser.id || '');
    if (!campIds.length) {
      setBtnText(0);
      el.innerHTML = `<div style="color:var(--text-3);text-align:center;padding:8px;">${say('dial.unfinal.no_camp', 'Kampanya yok')}</div>`;
      return;
    }
    if (!/^[0-9a-f-]{36}$/i.test(uid)) {
      setBtnText(0);
      el.innerHTML = `<div style="color:var(--text-3);text-align:center;padding:8px;">${say('dial.unfinal.empty', 'Sonuçsuz çağrı yok')}</div>`;
      return;
    }
    // Gerçek sonuçsuz = konuşulmuş / sonuç bekleyen. Çalan (hopper) kişiler listeye girmesin.
    const activeIds = new Set(
      (typeof _hopper !== 'undefined' ? _hopper : [])
        .filter((r) => r?.contact?.id && (r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'screen' || r.phase === 'live' || r.phase === 'hold'))
        .map((r) => String(r.contact.id))
    );
    if (currentContact?.id && (dialerStatus === 'on_call' || dialerStatus === 'wrapping')) {
      activeIds.add(String(currentContact.id));
    }
    const logRows = await sb(
      `call_logs?select=contact_id,duration_sec,outcome,started_at,contacts!inner(id,first_name,last_name,phone,last_called_at,attempt_count,campaign_id,status,locked_by)&agent_id=eq.${uid}&contacts.status=eq.calling&order=started_at.desc&limit=40`
    ).catch(() => []);
    const seen = new Set();
    const rows = [];
    (Array.isArray(logRows) ? logRows : []).forEach((log) => {
      const c = log?.contacts;
      const id = String(c?.id || log?.contact_id || '');
      if (!id || seen.has(id) || activeIds.has(id)) return;
      if (String(c?.locked_by || '') && String(c.locked_by) !== uid) return;
      if (log?.outcome) return;
      if (Number(log?.duration_sec) < 3 && !log?.started_at) return;
      // En az kısa konuşma veya cevap izi
      if (Number(log?.duration_sec) < 3) return;
      if (!campIds.includes(c.campaign_id)) return;
      seen.add(id);
      rows.push(c);
    });
    if (typeof mbDialTrace === 'function') {
      mbDialTrace('unfinal.list', { n: rows.length, active: activeIds.size });
    }
    if (!rows.length) {
      setBtnText(0);
      el.innerHTML = `<div style="color:var(--text-3);text-align:center;padding:8px;">${say('dial.unfinal.empty', 'Sonuçsuz çağrı yok')}</div>`;
      return;
    }
    setBtnText(rows.length);
    const loc = typeof mbLocale === 'function' ? mbLocale() : 'tr-TR';
    el.innerHTML = rows.map((r) => {
      const name = `${r.first_name || ''} ${r.last_name || ''}`.trim() || r.phone || '—';
      const dt = r.last_called_at ? new Date(r.last_called_at).toLocaleString(loc, { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '—';
      const camp = campaigns.find((c) => c.id === r.campaign_id)?.name || '—';
      const attempt = typeof tReplace === 'function'
        ? tReplace('dial.unfinal.attempt', { n: r.attempt_count || 0 })
        : `${r.attempt_count || 0}. deneme`;
      return `<button type="button" onclick="openUnfinalizedCall('${r.id}')" style="text-align:left;padding:6px 8px;border:1px solid var(--border);background:var(--bg-3);border-radius:6px;cursor:pointer;">
<div style="font-weight:700;font-size:11px;color:var(--text);">${name}</div>
<div style="font-size:10px;color:var(--text-3);">${r.phone || '—'} · ${camp}</div>
<div style="font-size:10px;color:var(--yellow);margin-top:2px;">${dt} · ${attempt}</div>
</button>`;
    }).join('');
  } catch (e) {
    el.innerHTML = `<div style="color:var(--text-3);text-align:center;padding:8px;">${say('dial.unfinal.load_fail', 'Yüklenemedi')}</div>`;
  }
}

async function openUnfinalizedCall(contactId) {
  if (_hasLiveCallInProgress()) {
    toast(typeof t === 'function' ? t('dial.close_active_first') : 'Önce aktif çağrıyı kapatın', 'err', 2200);
    return;
  }
  if (!contactId) return;
  try {
    const cols = typeof MB_CONTACT_CARD_SELECT_Q === 'string' ? MB_CONTACT_CARD_SELECT_Q : '*,queues(name,status)';
    const rows = await sb(`contacts?id=eq.${contactId}&select=${cols}&limit=1`);
    const c = rows?.[0];
    if (!c) return;
    const owner = String(c.locked_by || '');
    const me = String(currentUser?.id || '');
    if (owner && me && owner !== me) {
      toast(typeof t === 'function' ? t('dial.unfinal.not_yours') : 'Bu sonuçsuz çağrı başka temsilciye ait', 'warn', 2400);
      void loadUnfinalizedCalls();
      return;
    }
    currentContact = c;
    if (c.campaign_id) {
      const camp = campaigns.find((x) => x.id === c.campaign_id);
      selectCamp(c.campaign_id, camp?.name || '', { skipActivate: true });
    }
    if (typeof showCustomerCard === 'function') showCustomerCard(c);
    if (typeof switchContactTab === 'function') switchContactTab('outcome');
    setDialerStatus('wrapping');
    toast(typeof t === 'function' ? t('dial.wrap_loaded') : 'Sonuçsuz çağrı yüklendi', 'warn', 2200);
  } catch (e) {}
}

function mbPaintUnfinalizedCount(count) {
  const n = Math.max(0, Number(count) || 0);
  const badge = document.getElementById('unfinalized-calls-count');
  const head = document.getElementById('unfinalized-calls-head');
  if (badge) badge.textContent = String(n);
  if (head) head.classList.toggle('is-hot', n > 0);
  const nav = document.getElementById('sb-badge-open');
  if (!nav) return;
  const shown = n > 99 ? '99+' : String(n);
  nav.textContent = shown;
  nav.hidden = n < 1;
  const label = typeof tReplace === 'function'
    ? tReplace('dial.open_badge', { n: shown })
    : `${shown} sonuçsuz çağrı`;
  nav.title = label;
  nav.setAttribute('aria-label', label);
}

let _openBadgeAt = 0;
function mbRefreshOpenBadge(force) {
  const now = Date.now();
  if (!force && now - _openBadgeAt < 20000) return;
  if (typeof loadUnfinalizedCalls === 'function') void loadUnfinalizedCalls();
}

function mbWvCard(row, contact) {
  if (contact) return contact;
  const name = String(row?.nachname || '').trim();
  return {
    id: null,
    first_name: '',
    last_name: name || row?.telefon || '',
    phone: row?.telefon || '',
    phone2: row?.telefon2 || '',
    plz: row?.plz || '',
    city: row?.ort || '',
    address: row?.strasse || '',
    notes: row?.notiz || '',
    campaign_id: selectedCampId || null,
    attempt_count: 0,
  };
}

async function openUpcomingCallback(wvId) {
  const busy = (typeof _callLineIsLive === 'function' && _callLineIsLive())
    || dialerStatus === 'on_call'
    || dialerStatus === 'calling'
    || dialerStatus === 'wrapping'
    || _hopper.some((r) => r.phase === 'dialing' || r.phase === 'ringing');
  if (busy) {
    toast(typeof t === 'function' ? t('dial.preview_busy') : 'Süren arama var. Önce onu bitir.', 'err', 2400);
    return;
  }
  if (!wvId) return;
  try {
    const rows = await sb(`wiedervorlage?id=eq.${wvId}&select=id,contact_id,nachname,telefon,telefon2,plz,ort,strasse,notiz&limit=1`);
    const row = rows?.[0];
    if (!row) return;
    let contact = null;
    if (row.contact_id) {
      const cols = typeof MB_CONTACT_CARD_SELECT_Q === 'string' ? MB_CONTACT_CARD_SELECT_Q : '*,queues(name,status)';
      const found = await sb(`contacts?id=eq.${row.contact_id}&select=${cols}&limit=1`).catch(() => []);
      contact = found?.[0] || null;
    }
    if (!contact && row.telefon && currentUser?.firm_id) {
      const phone = encodeURIComponent(String(row.telefon).trim());
      const cols = typeof MB_CONTACT_CARD_SELECT_Q === 'string' ? MB_CONTACT_CARD_SELECT_Q : '*,queues(name,status)';
      const found = await sb(`contacts?firm_id=eq.${currentUser.firm_id}&phone=eq.${phone}&select=${cols}&limit=1`).catch(() => []);
      contact = found?.[0] || null;
    }
    const card = mbWvCard(row, contact);
    card._mbSource = 'aranacaklar';
    if (!card.phone) {
      toast(typeof t === 'function' ? t('dial.no_contact') : 'Önce müşteri / numara yok', 'err');
      return;
    }
    window._mbDialerPreview = true;
    currentContact = card;
    if (typeof showCustomerCard === 'function') showCustomerCard(card);
    if (typeof switchContactTab === 'function') switchContactTab('info');
    forceDialerPreCallBar();
    const person = [card.first_name, card.last_name].map((p) => String(p || '').trim()).filter(Boolean).join(' ') || String(card.phone || '').trim();
    const dueMsg = typeof tReplace === 'function'
      ? tReplace('dial.from_callbacks_open', { name: person || '—' })
      : `${person} için aranma zamanı geldi. Kart açıldı. Aramak için Ara’ya bas.`;
    toast(dueMsg, 'warn', 6500);
  } catch (e) {}
}

function mbFormatSavedDur(sec) {
  const n = Math.max(0, Number(sec) || 0);
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function mbShowSavedLine(sec) {
  const el = document.getElementById('cust-empty-saved');
  if (!el) return;
  const time = mbFormatSavedDur(sec);
  el.textContent = typeof tReplace === 'function'
    ? tReplace('dial.saved_line', { time })
    : `Kaydedildi · ${time}`;
  el.hidden = false;
}

function mbClearSavedLine() {
  const el = document.getElementById('cust-empty-saved');
  if (!el) return;
  el.hidden = true;
  el.textContent = '';
}

async function toggleReady() {
  refreshDialerHealthPanel();
  if (dialerStatus==='offline' || dialerStatus==='break') {
    if (!selectedCampId) { toast(typeof t === 'function' ? t('dial.pick_camp_first') : 'Önce kampanya seçin', 'err'); return; }
    if (!telnyxReady && !_testMode) { toast(typeof t === 'function' ? t('dial.line_preparing') : '...', 'err'); return; }
    if (document.getElementById('pill-ping-btn')?.classList.contains('is-slow')) {
      toast(typeof t === 'function' ? t('dial.ping_slow') : 'Bağlantı yavaş. Arama yine de başlıyor.', 'warn', 4000);
    }
    mbClearSavedLine();
    window._mbBreakHeld = false;
    window._mbManualHome = '';
    window._mbFloorHold = '';
    window._mbPoolStopped = false;
    setDialerStatus('ready');
    try {
      await upsertAgentSession({agent_id:currentUser.id,agent_name:currentUser.name,firm_id:currentUser.firm_id,status:'ready',last_seen:new Date().toISOString()});
    } catch(e){}
    setTimeout(()=>dialNext(), 500);
  } else if (dialerStatus === 'ready' || dialerStatus === 'calling') {
    const wasCalling = dialerStatus === 'calling';
    // Önce durdur — geç SIP accepted bağlanmasın. Bayrak, nabız gecikse de daveti keser.
    window._mbPoolStopped = true;
    setDialerStatus('offline');
    if (wasCalling) {
      // refill:false — aksi halde Kapat yolu yeni arama başlatır, Durdur ile çakışır
      if (typeof mbCancelHopper === 'function') mbCancelHopper({ refill: false });
      if (typeof hideOutboundWait === 'function') hideOutboundWait();
      _outboundDialPending = false;
      if (typeof clearCustomerCard === 'function') clearCustomerCard();
    }
    if (_poolTimer) {
      _poolTimer.stop();
      _poolTimer = null;
    }
    if (window.__mbServerAmd && !_testMode && !window.__mbPoolSimulate && typeof mbServerPoolBeat === 'function') {
      void mbServerPoolBeat('offline', []);
    }
    try {
      await upsertAgentSession({agent_id:currentUser.id,firm_id:currentUser.firm_id,status:'online',last_seen:new Date().toISOString()});
    } catch(e){}
    if (typeof mbSweepOwnCalling === 'function') void mbSweepOwnCalling('no_answer');
  }
}

function refreshBreakCustEmpty() {
  if (dialerStatus !== 'break') return;
  const root = document.getElementById('cust-empty');
  if (!root) return;
  const title = root.querySelector('.cust-empty-text');
  const sub = root.querySelector('.cust-empty-sub');
  if (!title || !sub) return;
  const code = auxDisplay(String(_breakCode || '').trim());
  title.textContent = code
    ? (typeof tReplace === 'function' ? tReplace('dial.break_title_with', { code }) : `Mola — ${code}`)
    : (typeof t === 'function' ? t('dial.break_title_none') : 'Mola — tür seçilmedi');
  if (!_breakStartedAt) {
    sub.textContent = typeof t === 'function' ? t('ui.dash') : '—';
    return;
  }
  const sec = Math.max(0, Math.floor((Date.now() - _breakStartedAt) / 1000));
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  sub.textContent = `${mm}:${ss}`;
  refreshStatusElapsed();
}

function _formatElapsed(sec) {
  const n = Math.max(0, Math.floor(Number(sec) || 0));
  const mm = String(Math.floor(n / 60)).padStart(2, '0');
  const ss = String(n % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function refreshStatusElapsed() {
  const el = document.getElementById('status-elapsed');
  if (!el) return;
  if (dialerStatus === 'on_call') {
    el.style.display = '';
    const wait = Number(window._mbAgentAnswerSec);
    const waitBit = Number.isFinite(wait) && wait >= 0
      ? ` · ${typeof tReplace === 'function' ? tReplace('dial.answer_wait', { n: wait }) : `açılış ${wait}s`}`
      : '';
    el.textContent = `${_formatElapsed(callSeconds)}${waitBit}`;
    return;
  }
  if (dialerStatus !== 'on_call') window._mbAgentAnswerSec = null;
  if (dialerStatus === 'break' && _breakStartedAt) {
    const sec = Math.max(0, Math.floor((Date.now() - _breakStartedAt) / 1000));
    el.style.display = '';
    el.textContent = _formatElapsed(sec);
    return;
  }
  el.style.display = 'none';
}

function _clearHangupUiTick() {
  if (_hangupUiTick) {
    clearInterval(_hangupUiTick);
    _hangupUiTick = null;
  }
}

function refreshHangupFinalizeButton() {
  const ringing = dialerStatus === 'calling' && (_outboundDialPending || _telnyxCall || _fakeCallActive || _hopper.some((r) => r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'screen'));
  if (!ringing && document.getElementById('call-actions')?.classList.contains('call-actions--pre-call')) return;
  if (dialerStatus !== 'on_call' && !ringing) return;
  const lbl = document.getElementById('btn-hangup-label');
  const btn = document.getElementById('btn-hangup');
  if (!lbl || !btn) return;
  const lineUp = !!_telnyxCall || !!_fakeCallActive || !!_outboundDialPending;
  btn.disabled = false;
  btn.style.opacity = '';
  btn.style.cursor = 'pointer';
  btn.onclick = hangup;
  if (lineUp || ringing) {
    lbl.textContent = typeof t === 'function' ? t('dial.hangup_close') : 'Kapat';
    btn.style.color = 'var(--red)';
    btn.title = '';
    btn.onclick = hangup;
    document.getElementById('call-actions')?.classList.remove('call-actions--pre-call');
    const dock = document.getElementById('outcome-dock');
    if (dock) dock.hidden = true;
  } else {
    lbl.textContent = typeof t === 'function' ? t('dial.hangup_finish') : 'Bitir';
    btn.style.color = 'var(--accent-text)';
    btn.title = typeof t === 'function' ? t('dial.hangup_finish_title') : '';
  }
}

function _startHangupUiTick() {
  _clearHangupUiTick();
  refreshHangupFinalizeButton();
  _hangupUiTick = setInterval(refreshHangupFinalizeButton, 400);
}

/** Müşteri kartı açıkken (offline/ready) alt çubukta Hazır/sağlık yerine Ara/Mikrofon/Beklet/Sonuçlandır */
function _isCustDataVisible() {
  // Gerçek müşteri kartı açık mı? (wait ekranı cust-empty'yi gizler → eski kontrol Ara/Sıraya al açıyordu)
  const card = document.getElementById('customer-card');
  if (card?.classList.contains('customer-card--wait')) return false;
  const data = document.getElementById('cust-data');
  if (!data || data.style.display === 'none') return false;
  return true;
}

function refreshPreCallToolbarUi() {
  const lbl = document.getElementById('btn-hangup-label');
  const btn = document.getElementById('btn-hangup');
  const preview = !!window._mbDialerPreview;
  if (lbl) lbl.textContent = preview
    ? (typeof t === 'function' ? t('dial.hangup_close') : 'Kapat')
    : (typeof t === 'function' ? t('dial.pre_outcome') : 'Sonuçlandır');
  if (btn) {
    btn.style.color = preview ? 'var(--red)' : 'var(--accent)';
    btn.onclick = () => {
      if (preview && typeof mbCloseDialerPreview === 'function') {
        mbCloseDialerPreview();
        return;
      }
      if (typeof switchContactTab === 'function') switchContactTab('outcome');
    };
  }
  const hold = document.getElementById('btn-hold');
  if (hold) hold.disabled = true;
}

/** Müşteri kartı açıkken (ön arama) alt çubuğu Ara modunda tut — initDialer gecikmeli boyamalarda da kullanılır */
function forceDialerPreCallBar() {
  if (_callLineIsLive()) return;
  if (!(dialerStatus === 'offline' || dialerStatus === 'ready')) return;
  if (!_isCustDataVisible() || !currentContact) return;
  const readySec = document.getElementById('ready-section');
  const callAct = document.getElementById('call-actions');
  if (readySec) readySec.style.display = 'none';
  if (callAct) {
    callAct.style.display = '';
    callAct.classList.add('call-actions--pre-call');
    callAct.classList.remove('call-actions--wrapping');
  }
  refreshPreCallToolbarUi();
  paintCallActionButtons();
}

function mbPreviewHasLiveLine() {
  if (typeof _callLineIsLive === 'function' && _callLineIsLive()) return true;
  if (_fakeCallActive || _outboundDialPending || _telnyxCall) return true;
  if (typeof mbHopperStillUp === 'function' && mbHopperStillUp()) return true;
  return dialerStatus === 'on_call' || dialerStatus === 'wrapping';
}

/** Takvimden açılan karta bakmak aramayı başlatmaz. Kapat yalnız kartı indirir. */
function mbCloseDialerPreview() {
  if (mbPreviewHasLiveLine()) {
    toast(typeof t === 'function' ? t('dial.close_active_first') : 'Önce aktif çağrıyı kapatın', 'err', 2200);
    return;
  }
  window._mbDialerPreview = false;
  currentContact = null;
  window._mbLastContact = null;
  window._manualDialLastResults = null;
  if (typeof closeManualDialDrawer === 'function') closeManualDialDrawer();
  if (typeof clearCustomerCard === 'function') clearCustomerCard();
  if (dialerStatus === 'ready' || dialerStatus === 'calling') {
    if (_poolTimer) {
      _poolTimer.stop();
      _poolTimer = null;
    }
    window._mbPoolStopped = true;
    setDialerStatus('offline');
    if (window.__mbServerAmd && !_testMode && !window.__mbPoolSimulate && typeof mbServerPoolBeat === 'function') {
      void mbServerPoolBeat('offline', []);
    }
    if (currentUser?.id && typeof upsertAgentSession === 'function') {
      upsertAgentSession({
        agent_id: currentUser.id,
        firm_id: currentUser.firm_id,
        status: 'online',
        last_seen: new Date().toISOString(),
      }).catch(() => {});
    }
  }
  if (typeof refreshDialerHealthPanel === 'function') refreshDialerHealthPanel();
  if (typeof syncDialerBottomChrome === 'function') syncDialerBottomChrome();
  toast(typeof t === 'function' ? t('dial.preview_closed') : 'Kart kapatıldı. Arama başlamadı.', 'ok', 2400);
}

/** Numara ile ara / WV vb. ön aramadan çık: boş hazır kartına dön (sayfa yenilemeden) */
function returnToDialerHub() {
  if (mbPreviewHasLiveLine()) {
    toast(typeof t === 'function' ? t('dial.close_active_first') : 'Önce aktif çağrıyı kapatın', 'err', 2200);
    return;
  }
  if (window._mbDialerPreview) {
    mbCloseDialerPreview();
    return;
  }
  window._mbDialerPreview = false;
  currentContact = null;
  window._mbLastContact = null;
  window._manualDialLastResults = null;
  closeManualDialDrawer();
  clearCustomerCard();
  if (typeof refreshDialerHealthPanel === 'function') refreshDialerHealthPanel();
  toast(typeof t === 'function' ? t('dial.hub_return') : 'Dialer hazır ekranına dönüldü', 'ok', 2400);
}

function _callLineIsLive() {
  return dialerStatus === 'on_call' || (dialerStatus === 'calling' && (_outboundDialPending || _telnyxCall || _fakeCallActive));
}

function paintCallActionButtons() {
  const redial = document.getElementById('btn-redial');
  if (redial) {
    const live = _callLineIsLive();
    redial.disabled = live;
    redial.classList.toggle('is-passive', live);
    redial.classList.toggle('is-go', !live);
    redial.setAttribute('aria-disabled', live ? 'true' : 'false');
  }
  if (typeof mbRefreshDialerCallin === 'function') void mbRefreshDialerCallin();
  const mute = document.getElementById('btn-mute');
  if (!mute) return;
  const off = !!isMuted;
  mute.classList.toggle('is-muted', off);
  mute.classList.toggle('active', off);
  mute.setAttribute('aria-pressed', off ? 'true' : 'false');
  const icon = mute.querySelector('i.ph');
  if (icon) icon.className = off ? 'ph ph-microphone-slash' : 'ph ph-microphone';
  const span = mute.querySelector('span');
  const label = off
    ? (typeof t === 'function' ? t('dial.mic_btn_off') : 'Kapalı')
    : (typeof t === 'function' ? t('dial.mic_chip') : 'Mikrofon');
  if (span) {
    span.textContent = label;
    if (off) {
      span.setAttribute('data-tr', 'Kapalı');
      span.setAttribute('data-de', 'Stumm');
    } else {
      span.setAttribute('data-tr', 'Mikrofon');
      span.setAttribute('data-de', 'Mikrofon');
    }
  }
  mute.title = off
    ? (typeof t === 'function' ? t('dial.mic_off') : 'Mikrofon kapatıldı')
    : (typeof t === 'function' ? t('dial.mic_chip') : 'Mikrofon');
}

function syncDialerBottomChrome() {
  const readySec = document.getElementById('ready-section');
  const callAct = document.getElementById('call-actions');
  const hold = document.getElementById('btn-hold');
  const hangLbl = document.getElementById('btn-hangup-label');
  const hangBtn = document.getElementById('btn-hangup');
  const card = document.getElementById('customer-card');

  const showLiveBar = () => {
    if (readySec) readySec.style.display = 'none';
    if (callAct) {
      callAct.style.display = '';
      callAct.classList.remove('call-actions--pre-call', 'call-actions--wrapping');
    }
    if (hold) hold.disabled = false;
    if (hangLbl) hangLbl.textContent = typeof t === 'function' ? t('dial.hangup_close') : 'Kapat';
    if (hangBtn) {
      hangBtn.style.color = 'var(--red)';
      hangBtn.onclick = hangup;
      hangBtn.style.display = '';
    }
    if (card) card.classList.add('customer-card--has-bar');
  };

  // Canlı görüşme: mikrofon / beklet / kapat her zaman altta
  if (dialerStatus === 'on_call') {
    // Beyaz ekran: yalnız gerçek canlı bacak + currentContact ile kart aç (eski Kamile kartını basma)
    if (!_isCustDataVisible()) {
      const liveRow = (typeof _liveCallId !== 'undefined' && _liveCallId && typeof _hopper !== 'undefined')
        ? _hopper.find((r) => r.id === _liveCallId)
        : null;
      const c = currentContact || liveRow?.contact || null;
      if (c && typeof showCustomerCard === 'function') {
        currentContact = c;
        try { showCustomerCard(c); } catch (e) {}
        if (typeof mbDialTrace === 'function') mbDialTrace('ui.card_rescue', { name: `${c.first_name || ''} ${c.last_name || ''}`.trim() });
      }
      if (!_isCustDataVisible() && !(typeof _liveCallId !== 'undefined' && _liveCallId) && !(typeof mbHopperStillUp === 'function' && mbHopperStillUp())) {
        if (typeof mbDialTrace === 'function') mbDialTrace('ui.zombie_on_call', {});
        if (typeof mbRecoverDialerSurface === 'function') {
          mbRecoverDialerSurface(typeof _autoDial !== 'undefined' && _autoDial ? 'calling' : 'ready');
          return;
        }
      }
    }
    showLiveBar();
    if (typeof mbApplyCampWarning === 'function') mbApplyCampWarning();
    paintCallActionButtons();
    return;
  }

  // Çalıyor / bekleniyor: Ara/mikrofon/beklet yok — yalnız bekleme + Durdur
  if (dialerStatus === 'calling') {
    if (readySec) readySec.style.display = 'none';
    if (callAct) {
      callAct.style.display = 'none';
      callAct.classList.remove('call-actions--pre-call', 'call-actions--wrapping');
    }
    if (card) card.classList.remove('customer-card--has-bar');
    const dock = document.getElementById('outcome-dock');
    if (dock) dock.hidden = true;
    if (typeof mbApplyCampWarning === 'function') mbApplyCampWarning();
    paintCallActionButtons();
    return;
  }

  if (dialerStatus === 'wrapping') {
    if (readySec) readySec.style.display = 'none';
    // Sonuç formundayken Ara/Sıraya al olmasın
    if (callAct) {
      callAct.style.display = 'none';
      callAct.classList.remove('call-actions--pre-call', 'call-actions--wrapping');
    }
    if (card) card.classList.remove('customer-card--has-bar');
    if (typeof mbApplyCampWarning === 'function') mbApplyCampWarning();
    paintCallActionButtons();
    return;
  }

  // Önizleme: kart açık + ready/offline → Ara / sıraya al
  const preCall =
    (dialerStatus === 'offline' || dialerStatus === 'ready')
    && !!currentContact
    && _isCustDataVisible();

  if (preCall) {
    if (readySec) readySec.style.display = 'none';
    if (callAct) {
      callAct.style.display = '';
      callAct.classList.add('call-actions--pre-call');
      callAct.classList.remove('call-actions--wrapping');
    }
    if (card) card.classList.add('customer-card--has-bar');
    refreshPreCallToolbarUi();
    _clearHangupUiTick();
    if (typeof mbApplyCampWarning === 'function') mbApplyCampWarning();
    paintCallActionButtons();
    return;
  }

  // Boş hub: yalnız Hazır / Durdur
  if (callAct) {
    callAct.classList.remove('call-actions--pre-call', 'call-actions--wrapping');
    callAct.style.display = 'none';
  }
  if (hold) hold.disabled = false;
  if (card) card.classList.remove('customer-card--has-bar');
  if (readySec && (dialerStatus === 'offline' || dialerStatus === 'ready' || dialerStatus === 'break')) {
    readySec.style.display = '';
  }
  if (typeof mbApplyCampWarning === 'function') mbApplyCampWarning();
  paintCallActionButtons();
}

function syncCampsFoldForCall() {
  const el = document.getElementById('agent-camps-panel');
  if (!el) return;
  const narrow = window.matchMedia('(max-width: 768px)').matches;
  const busy = dialerStatus === 'calling' || dialerStatus === 'on_call' || dialerStatus === 'wrapping';
  const btn = el.querySelector('.dialer-fold-toggle');
  if (narrow && busy) {
    if (!el.classList.contains('is-collapsed')) {
      el.classList.add('is-collapsed');
      el.dataset.campFoldCall = '1';
    }
    if (btn) btn.setAttribute('aria-expanded', el.classList.contains('is-collapsed') ? 'false' : 'true');
    return;
  }
  if (el.dataset.campFoldCall === '1' && narrow) {
    el.classList.remove('is-collapsed');
    if (btn) btn.setAttribute('aria-expanded', 'true');
  }
  if (!busy) el.dataset.campFoldCall = '';
}

window.addEventListener('resize', syncCampsFoldForCall);

function mbPaintDialerStatusLabel() {
  const label = document.getElementById('status-label');
  if (!label || typeof dialerStatus === 'undefined') return;
  const keys = {
    offline: 'dial.status.offline',
    ready: 'dial.status.ready_wait',
    calling: 'dial.status.calling',
    on_call: 'dial.status.on_call',
    wrapping: 'dial.status.wrapping',
    break: 'dial.status.break',
  };
  const key = keys[dialerStatus];
  if (!key) {
    label.textContent = dialerStatus || '';
    return;
  }
  const pair = typeof tPair === 'function' ? tPair(key) : { tr: dialerStatus, de: dialerStatus };
  label.setAttribute('data-tr', pair.tr);
  label.setAttribute('data-de', pair.de);
  label.textContent = (typeof currentLang !== 'undefined' && currentLang === 'de') ? pair.de : pair.tr;
}

function setDialerStatus(s) {
  const prev = dialerStatus;
  dialerStatus = s;
  if (typeof mbMobileSyncAudio === 'function') mbMobileSyncAudio();
  if (typeof mbMobileCallState === 'function') mbMobileCallState(s, prev);
  if ((s === 'calling' || s === 'on_call' || s === 'wrapping') && typeof mbMascotQuietForCall === 'function') {
    mbMascotQuietForCall();
  }
  if (s === 'ready' && prev !== 'ready') {
    _readyEnteredAt = Date.now();
    window._mbWaitSince = _readyEnteredAt;
    _custEmptyIdleSince = null;
    mbStartTransferWatch();
    mbStartCampSpeedWatch().catch(() => {});
  } else if (s !== 'ready') {
    _readyEnteredAt = null;
    if (s === 'on_call' || s === 'break' || s === 'offline' || s === 'wrapping') window._mbWaitSince = 0;
  }
  if (s === 'calling' || s === 'on_call' || s === 'wrapping' || s === 'ready') {
    mbStartCampSpeedWatch().catch(() => {});
    if (typeof mbEnsureCampLeftPulse === 'function') mbEnsureCampLeftPulse();
  }
  if (s === 'offline' || s === 'break') {
    mbStopCampSpeedWatch().catch(() => {});
  }
  if (s === 'offline' && prev !== 'offline') {
    _custEmptyIdleSince = Date.now();
  }
  updateDialerNavCallIndicator();
  if (s === 'calling') {
    mbStartOutboundWaitClock();
    if (typeof mbStartRingback === 'function') mbStartRingback();
  } else {
    mbStopOutboundWaitClock();
    if (typeof mbStopRingback === 'function') mbStopRingback();
    if ((s === 'offline' || s === 'break') && typeof hideOutboundWait === 'function') hideOutboundWait();
    if (s === 'on_call' && typeof hideOutboundWait === 'function') hideOutboundWait({ openingCard: true });
  }
  if (s === 'on_call' && prev !== 'on_call' && typeof mbPlayCue === 'function') mbPlayCue('connect');
  if (s === 'wrapping' && (prev === 'on_call' || prev === 'calling') && typeof mbPlayCue === 'function' && !(window._mbBusyAt && Date.now() - window._mbBusyAt < 2500)) mbPlayCue('hangup');
  const dot    = document.getElementById('status-dot');
  const rdyBtn = document.getElementById('btn-ready');
  const rdyTxt = document.getElementById('ready-text');
  const rdyIc  = document.getElementById('ready-icon');
  if (dot) { dot.className = `status-dot ${s}`; }
  mbPaintDialerStatusLabel();
  refreshStatusElapsed();
  const callAct = document.getElementById('call-actions');
  if (callAct) callAct.classList.remove('call-actions--wrapping');

  const xferBtnHide = document.getElementById('btn-transfer');
  if (xferBtnHide && s !== 'on_call') xferBtnHide.style.display = 'none';

  if (s==='offline'||s==='break') {
    if (rdyBtn) rdyBtn.className='btn-ready-big ready';
    if (rdyIc) rdyIc.textContent='▶';
    if (rdyTxt) {
      const rs = typeof tPair === 'function' ? tPair('dial.ready_start') : { tr: 'Hazır — Aramayı Başlat', de: 'Bereit — Start' };
      rdyTxt.setAttribute('data-tr', rs.tr);
      rdyTxt.setAttribute('data-de', rs.de);
      rdyTxt.textContent =
        typeof currentLang !== 'undefined' && currentLang === 'de'
          ? (typeof t === 'function' ? t('dial.ready_start_de_btn') : 'Bereit schalten')
          : (typeof t === 'function' ? t('dial.ready_start') : 'Hazır — Aramayı Başlat');
    }
    document.getElementById('ready-section').style.display='';
    if (callAct) callAct.style.display='none';
    document.getElementById('customer-card').style.display='';
    _clearHangupUiTick();
  } else if (s==='ready') {
    if (rdyBtn) rdyBtn.className='btn-ready-big stop';
    if (rdyIc) rdyIc.textContent='⏹';
    if (rdyTxt) {
      const stp = typeof tPair === 'function' ? tPair('dial.stop') : { tr: 'Durdur', de: 'Stoppen' };
      rdyTxt.setAttribute('data-tr', stp.tr);
      rdyTxt.setAttribute('data-de', stp.de);
      rdyTxt.textContent = typeof currentLang !== 'undefined' && currentLang === 'de' ? stp.de : stp.tr;
    }
    document.getElementById('ready-section').style.display='';
    if (callAct) callAct.style.display='none';
    document.getElementById('customer-card').style.display='';
    _clearHangupUiTick();
  } else if (s==='calling') {
    mbClearSavedLine();
    if (rdyBtn) rdyBtn.className = 'btn-ready-big stop';
    if (rdyIc) rdyIc.textContent = '⏹';
    if (rdyTxt) {
      const stp = typeof tPair === 'function' ? tPair('dial.stop') : { tr: 'Durdur', de: 'Stoppen' };
      rdyTxt.setAttribute('data-tr', stp.tr);
      rdyTxt.setAttribute('data-de', stp.de);
      rdyTxt.textContent = typeof currentLang !== 'undefined' && currentLang === 'de' ? stp.de : stp.tr;
    }
    document.getElementById('customer-card').style.display = '';
    _startHangupUiTick();
  } else if (s==='on_call') {
    mbClearSavedLine();
    const xferBtn = document.getElementById('btn-transfer');
    if (xferBtn) xferBtn.style.display = '';
    const tblk = document.getElementById('dialer-timer-block');
    if (tblk) tblk.style.display = 'flex';
    document.getElementById('customer-card').style.display = '';
    startCallTimer();
    _startHangupUiTick();
    _applyMicSensitivityToLiveCall();
  } else if (s==='wrapping') {
    // Kişi yoksa beyaz ekranda kalma — hold varsa bağla, yoksa bekleme/hazıra dön
    if (!currentContact && !(window._mbLastContact)) {
      if (typeof mbDialTrace === 'function') mbDialTrace('wrap.no_contact', {});
      if (typeof mbTakeHeldCall === 'function' && mbTakeHeldCall()) {
        return;
      }
      if (typeof mbManualShouldStayBreak === 'function' && mbManualShouldStayBreak() && typeof mbRestoreAfterManual === 'function') {
        mbRestoreAfterManual();
        return;
      }
      if (typeof mbRecoverDialerSurface === 'function') {
        mbRecoverDialerSurface(typeof _autoDial !== 'undefined' && _autoDial ? 'calling' : 'ready');
        return;
      }
    }
    const keepWrap = prev === 'on_call';
    const keptOutcome = keepWrap ? selectedOutcome : null;
    const noteEl = document.getElementById('outcome-note');
    const keptNote = keepWrap && noteEl ? noteEl.value : '';
    const dncEl = document.getElementById('outcome-dnc');
    const keptDnc = !!(keepWrap && dncEl?.checked);
    const cbDt = document.getElementById('callback-dt');
    const keptCb = keepWrap && cbDt ? cbDt.value : '';
    if (typeof startAcwTimer === 'function') startAcwTimer();
    document.getElementById('ready-section').style.display='none';
    if (callAct) {
      callAct.style.display='';
      callAct.classList.add('call-actions--wrapping');
    }
    stopCallTimer();
    _clearHangupUiTick();
    if (!keepWrap) {
      selectedOutcome = null;
      document.querySelectorAll('.outcome-btn').forEach(b => b.classList.remove('active'));
      const cbRow2 = document.getElementById('callback-time-row');
      if (cbRow2) cbRow2.style.display = 'none';
      if (cbDt) cbDt.value = '';
      if (noteEl) noteEl.value = '';
      if (dncEl) dncEl.checked = false;
    }
    const hasSlot = _bookingSlot || window._selectedBookingSlot;
    if (!currentContact && window._mbLastContact) currentContact = window._mbLastContact;
    document.getElementById('customer-card').style.display='';
    if (currentContact && typeof showCustomerCard === 'function') {
      showCustomerCard(currentContact);
      if (typeof switchContactTab === 'function') switchContactTab(hasSlot ? 'info' : 'outcome');
    } else {
      // Hâlâ kişi yok → beyaz ekran yerine kurtar
      if (typeof mbDialTrace === 'function') mbDialTrace('wrap.empty_card', {});
      if (typeof mbRecoverDialerSurface === 'function') {
        mbRecoverDialerSurface(typeof _autoDial !== 'undefined' && _autoDial ? 'calling' : 'ready');
        return;
      }
      const dock = document.getElementById('outcome-dock');
      if (dock) dock.hidden = true;
    }
    if (keepWrap) {
      if (keptOutcome && typeof setOutcome === 'function') setOutcome(keptOutcome);
      const noteAgain = document.getElementById('outcome-note');
      if (noteAgain) noteAgain.value = keptNote;
      const dncAgain = document.getElementById('outcome-dnc');
      if (dncAgain) dncAgain.checked = keptDnc;
      const cbAgain = document.getElementById('callback-dt');
      if (cbAgain && keptCb) cbAgain.value = keptCb;
    }
    _stopMicThresholdGate();
  }

  if (prev === 'break' && s !== 'break') {
    _breakStartedAt = null;
    _breakCode = null;
    if (_breakCardTick) {
      clearInterval(_breakCardTick);
      _breakCardTick = null;
    }
    if (typeof applyLang === 'function') applyLang();
  } else if (s === 'break' && prev !== 'break') {
    _breakStartedAt = Date.now();
    _breakCode = null;
    if (_breakCardTick) clearInterval(_breakCardTick);
    _breakCardTick = setInterval(refreshBreakCustEmpty, 1000);
  }
  if (s === 'break') refreshBreakCustEmpty();
  if (s !== 'on_call' && s !== 'wrapping') _stopMicThresholdGate();
  syncDialerBottomChrome();
  if ((s === 'ready' || s === 'offline') && currentContact && _isCustDataVisible()) {
    forceDialerPreCallBar();
  }
  if (s === 'ready' || s === 'break' || s === 'offline') {
    startCustEmptyMascotLoops();
  } else {
    _stopCustEmptyMascotTimers();
    _custEmptyIdleSince = null;
    document.getElementById('cust-empty')?.classList.remove(
      'cust-empty--mascot-bored',
      'cust-empty--mascot-angry',
      'cust-empty--break',
      'cust-empty--mascot-eat',
      'cust-empty--mascot-drink',
      'cust-empty--mascot-yawn',
      'cust-empty--mascot-stretch',
      'cust-empty--mascot-celebrate'
    );
  }
  syncGlobalMascotMoodFromCustEmpty();
  if (s === 'on_call') _lastMascotCheerSec = -1;
  if (s !== 'on_call') document.getElementById('global-mascot')?.style.setProperty('--mascot-call-heat', '0');
  syncCustomerCardEmptyVisual();
  syncGlobalMascotDock();
  syncCampsFoldForCall();
}

function updateDialerNavCallIndicator() {
  const onCall = dialerStatus === 'on_call' || !!_fakeCallActive;
  document.getElementById('nav-dialer-btn')?.classList.toggle('dialer-calling', onCall);
  if (typeof mbSyncInboundStrip === 'function') mbSyncInboundStrip();
}

let _outboundWaitTick = null;
let _outboundWaitFrom = 0;

function mbStartOutboundWaitClock() {
  if (_outboundWaitTick) return;
  _outboundWaitFrom = Date.now();
  const paint = () => {
    const el = document.getElementById('cust-outbound-wait-time');
    if (!el) return;
    const sec = Math.max(0, Math.floor((Date.now() - _outboundWaitFrom) / 1000));
    el.textContent = typeof mbFormatSavedDur === 'function'
      ? mbFormatSavedDur(sec)
      : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    el.hidden = false;
    if (typeof mbSweepDeadHopper === 'function') mbSweepDeadHopper();
  };
  paint();
  _outboundWaitTick = setInterval(paint, 250);
}

function mbStopOutboundWaitClock() {
  if (_outboundWaitTick) {
    clearInterval(_outboundWaitTick);
    _outboundWaitTick = null;
  }
  _outboundWaitFrom = 0;
  const el = document.getElementById('cust-outbound-wait-time');
  if (!el) return;
  el.hidden = true;
  el.textContent = '';
}

function mbPaintOutboundWaitConnecting() {
  // Canlı görüşmeyi asla "Bağlanıyor" ile ezme
  if (dialerStatus === 'on_call' || dialerStatus === 'wrapping' || (typeof _liveCallId !== 'undefined' && _liveCallId)) return;
  const panel = document.getElementById('cust-empty-outbound-wait');
  if (!panel || panel.style.display === 'none') {
    showOutboundWait();
  }
  const title = panel?.querySelector('.cust-outbound-wait__title');
  const sub = panel?.querySelector('.cust-outbound-wait__sub');
  if (title) title.textContent = typeof t === 'function' ? t('dial.wait_connecting') : 'Bağlanıyor…';
  if (sub) sub.textContent = typeof t === 'function' ? t('dial.wait_connecting_sub') : 'Müşteri kartı az sonra açılır';
}

function mbRecoverDialerSurface(nextStatus) {
  if (typeof mbManualRingingNow === 'function' && mbManualRingingNow()) {
    if (typeof showOutboundWait === 'function') showOutboundWait();
    return;
  }
  // Konuşma sürerken kurtarma çalışmasın
  if (dialerStatus === 'on_call' && (typeof _liveCallId !== 'undefined' && _liveCallId)) return;
  if (typeof mbHopperStillUp === 'function' && mbHopperStillUp() && dialerStatus === 'on_call') return;
  const manualUp = typeof _hopper !== 'undefined' && _hopper.some((r) => r.manual && (r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'live' || r.phase === 'hold'));
  if (!manualUp && typeof mbManualShouldStayBreak === 'function' && mbManualShouldStayBreak() && typeof mbRestoreAfterManual === 'function') {
    mbRestoreAfterManual();
    return;
  }
  let next = nextStatus || (typeof _autoDial !== 'undefined' && _autoDial ? 'calling' : 'ready');
  if (next === 'calling' && window.__mbServerAmd && !_testMode && !window.__mbPoolSimulate && !window._mbDialerPreview) {
    const manualWait = (typeof _outboundDialPending !== 'undefined' && _outboundDialPending)
      || (typeof _hopper !== 'undefined' && _hopper.some((r) => r.manual && (r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'live')));
    if (!manualWait && !(typeof _liveCallId !== 'undefined' && _liveCallId)) next = 'ready';
  }
  window._mbAllowClearWrap = true;
  currentContact = null;
  window._mbLastContact = null;
  window._mbDialerPreview = false;
  if (typeof hideOutboundWait === 'function') hideOutboundWait();
  if (typeof clearCustomerCard === 'function') clearCustomerCard();
  if (typeof setDialerStatus === 'function') setDialerStatus(next);
  if (next === 'calling' && typeof showOutboundWait === 'function') showOutboundWait();
  if (typeof syncDialerBottomChrome === 'function') syncDialerBottomChrome();
  if (typeof loadUnfinalizedCalls === 'function') void loadUnfinalizedCalls();
}

function showOutboundWait() {
  // Canlı kartı kapatıp bekleme ekranına atma
  if (dialerStatus === 'on_call' || dialerStatus === 'wrapping' || (typeof _liveCallId !== 'undefined' && _liveCallId)) return;
  const card = document.getElementById('customer-card');
  const root = document.getElementById('cust-empty');
  const def = document.getElementById('cust-empty-default');
  const data = document.getElementById('cust-data');
  const panel = document.getElementById('cust-empty-outbound-wait');
  const inc = document.getElementById('cust-empty-incoming-panel');
  if (card) {
    card.style.display = '';
    card.classList.add('customer-card--empty', 'customer-card--wait');
    card.classList.remove('customer-card--has-bar');
  }
  if (data) data.style.display = 'none';
  if (root) {
    root.style.display = 'none';
    root.classList.add('cust-empty--outbound-wait');
    root.classList.remove('cust-empty--ringing');
  }
  if (def) def.style.display = 'none';
  if (inc) {
    inc.style.display = 'none';
    inc.setAttribute('aria-hidden', 'true');
  }
  if (panel) {
    panel.style.display = 'flex';
    panel.setAttribute('aria-hidden', 'false');
    const title = panel.querySelector('.cust-outbound-wait__title');
    const sub = panel.querySelector('.cust-outbound-wait__sub');
    if (title) title.textContent = typeof t === 'function' ? t('dial.wait_answer') : 'Telefonun açılması bekleniyor';
    if (sub) sub.textContent = typeof t === 'function' ? t('dial.wait_answer_sub') : 'Karşı taraf açınca müşteri kartı burada açılır';
  }
  const dock = document.getElementById('outcome-dock');
  if (dock) dock.hidden = true;
  // Beklerken Ara/mikrofon bandı olmasın
  const callAct = document.getElementById('call-actions');
  if (callAct) {
    callAct.style.display = 'none';
    callAct.classList.remove('call-actions--pre-call', 'call-actions--wrapping');
  }
  mbStartOutboundWaitClock();
  if (typeof stopCustEmptyCoach === 'function') stopCustEmptyCoach();
  if (typeof syncDialerBottomChrome === 'function' && dialerStatus === 'calling') syncDialerBottomChrome();
}

function hideOutboundWait(opts) {
  const openingCard = !!(opts && opts.openingCard);
  if (!openingCard && dialerStatus === 'calling' && typeof mbManualRingingNow === 'function' && mbManualRingingNow()) {
    showOutboundWait();
    return;
  }
  const root = document.getElementById('cust-empty');
  const def = document.getElementById('cust-empty-default');
  const panel = document.getElementById('cust-empty-outbound-wait');
  const card = document.getElementById('customer-card');
  card?.classList.remove('customer-card--wait');
  if (root) root.classList.remove('cust-empty--outbound-wait');
  if (panel) {
    panel.style.display = 'none';
    panel.setAttribute('aria-hidden', 'true');
  }
  mbStopOutboundWaitClock();
  const ringing = root?.classList.contains('cust-empty--ringing');
  const data = document.getElementById('cust-data');
  const cardOpen = data && data.style.display !== 'none';
  // Kart açılırken boş hub'a geri dönme — sonuç sonrası sıradaki aramada ekran kilitleniyordu
  if (openingCard || dialerStatus === 'on_call' || cardOpen) {
    if (root) root.style.display = 'none';
    return;
  }
  if (!ringing && !cardOpen) {
    if (root) root.style.display = '';
    if (def) def.style.display = '';
    if (typeof syncCustomerCardEmptyVisual === 'function') syncCustomerCardEmptyVisual();
    if (typeof startCustEmptyCoach === 'function') startCustEmptyCoach();
  } else if (def && !ringing) {
    def.style.display = '';
  }
}

function mbCampaignDialSpeed(campId) {
  const camp = (campaigns || []).find((c) => String(c.id) === String(campId));
  const local = window._jmLocalSpeed && window._jmLocalSpeed[String(campId || '')];
  if (local && camp?._jobListing) return mbClampDialSpeed(local);
  return mbClampDialSpeed(camp?.dial_speed);
}

function mbDialSpeed() {
  return mbCampaignDialSpeed(selectedCampId);
}

function mbSharedDialSpeed(speed, openCount) {
  // Bölme yalnız O temsilcinin açık kampanya sayısına göre:
  // tek kampanya hız 10 → 10; iki kampanya hız 10+10 → 5 ve 5.
  const s = mbClampDialSpeed(speed);
  const n = Math.max(1, Number(openCount) || 1);
  return Math.max(1, Math.floor(s / n));
}

function mbPaintDialSpeedUi(campId, speed) {
  const id = String(campId || '');
  const n = mbClampDialSpeed(speed);
  if (!id) return;
  if (typeof currentCampId !== 'undefined' && String(currentCampId) === id) {
    const el = document.getElementById('cd-speed');
    const val = document.getElementById('cd-speed-v');
    if (el && document.activeElement !== el) el.value = String(n);
    if (val) val.textContent = String(n);
  }
  const pop = document.getElementById('agent-camp-admin-pop');
  if (pop && !pop.hidden && String(pop.dataset.campId || '') === id) {
    const slider = pop.querySelector('.aca-speed input[type="range"]');
    const label = pop.querySelector('[data-aca-speed-n]');
    if (slider && document.activeElement !== slider) slider.value = String(n);
    if (label) label.textContent = String(n);
  }
  document.querySelectorAll(`select[data-dash-speed="${id}"]`).forEach((sel) => {
    if (document.activeElement !== sel) sel.value = String(n);
  });
}

function mbApplyDialSpeed(campId, speed, opts) {
  const id = String(campId || '');
  const local = window._jmLocalSpeed && window._jmLocalSpeed[id];
  const listed = (typeof campaigns !== 'undefined' ? campaigns : []).find((row) => String(row?.id) === id);
  const use = local && listed?._jobListing ? local : speed;
  const n = mbClampDialSpeed(use);
  if (!id) return n;
  let changed = false;
  const touch = (row) => {
    if (!row || String(row.id) !== id) return;
    if (Number(row.dial_speed) !== n) changed = true;
    row.dial_speed = n;
  };
  if (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) campaigns.forEach(touch);
  if (Array.isArray(window._dialerAdminCamps)) window._dialerAdminCamps.forEach(touch);
  const dashCamps = window._dashBriefSnap?.ops?.camps;
  if (Array.isArray(dashCamps)) dashCamps.forEach(touch);
  const paceCamps = window._dashBriefSnap?.ops?.paceCamps;
  if (Array.isArray(paceCamps)) paceCamps.forEach(touch);
  mbPaintDialSpeedUi(id, n);
  if (opts?.silent) return n;
  if (changed && typeof mbSyncPool === 'function' && (dialerStatus === 'ready' || dialerStatus === 'calling' || dialerStatus === 'on_call' || dialerStatus === 'wrapping')) {
    void mbSyncPool();
  }
  return n;
}

let _campSpeedRt = null;
let _campSpeedPullAt = 0;

async function mbPullDialSpeeds(ids) {
  const list = (ids || []).map((id) => String(id || '')).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!list.length || typeof sb !== 'function') return false;
  const now = Date.now();
  if (now - _campSpeedPullAt < 1500) return false;
  _campSpeedPullAt = now;
  const rows = await sb(`campaigns?select=id,dial_speed&id=in.(${list.join(',')})`).catch(() => null);
  if (!Array.isArray(rows) || !rows.length) return false;
  let changed = false;
  rows.forEach((row) => {
    const next = mbClampDialSpeed(row?.dial_speed);
    const camp = (campaigns || []).find((c) => String(c.id) === String(row.id));
    if (camp && Number(camp.dial_speed) !== next) changed = true;
    mbApplyDialSpeed(row.id, next, { silent: true });
  });
  return changed;
}

async function mbStartCampSpeedWatch() {
  if (_campSpeedRt) return;
  const client = typeof getSupabaseClient === 'function' ? await getSupabaseClient() : null;
  if (!client) return;
  const firmId = (typeof getActiveFirmId === 'function' && getActiveFirmId()) || currentUser?.firm_id || '';
  const filter = /^[0-9a-f-]{36}$/i.test(String(firmId)) ? `firm_id=eq.${firmId}` : undefined;
  const cfg = { event: 'UPDATE', schema: 'public', table: 'campaigns' };
  if (filter) cfg.filter = filter;
  _campSpeedRt = client
    .channel(`camp-speed-${firmId || currentUser?.id || 'x'}`)
    .on('postgres_changes', cfg, (payload) => {
      const row = payload?.new;
      if (!row?.id || row.dial_speed == null) return;
      mbApplyDialSpeed(row.id, row.dial_speed);
    })
    .subscribe();
}

async function mbStopCampSpeedWatch() {
  if (!_campSpeedRt) return;
  try {
    const client = typeof getSupabaseClient === 'function' ? await getSupabaseClient() : null;
    if (client) await client.removeChannel(_campSpeedRt);
  } catch (_) {}
  _campSpeedRt = null;
}

function mbPoolSeats(idle) {
  const r = Math.max(0, Number(idle) || 0);
  const owns = !mbSelfWaiting() && (
    dialerStatus === 'on_call'
    || dialerStatus === 'wrapping'
    || !!_liveCallId
    || _hopper.some((row) => row.phase === 'live' || row.phase === 'hold')
  );
  return r + (owns ? 1 : 0);
}

function mbPoolPlan(ready, speed, ringing, seats) {
  const r = Math.max(0, Number(ready) || 0);
  const s = mbClampDialSpeed(speed);
  const ring = Math.max(0, Number(ringing) || 0);
  const seat = Math.max(r, Number(seats ?? r) || 0);
  const dialTarget = r * s;
  const keep = seat * s;
  return {
    ready: r,
    speed: s,
    ringing: ring,
    target: dialTarget,
    keep,
    dial: Math.max(0, dialTarget - ring),
    drop: Math.max(0, ring - keep),
  };
}

function mbRefreshHopperUi() {
  const title = document.querySelector('#cust-empty-outbound-wait .cust-outbound-wait__title');
  const sub = document.querySelector('#cust-empty-outbound-wait .cust-outbound-wait__sub');
  if (title && dialerStatus === 'calling') {
    title.textContent = typeof t === 'function' ? t('dial.wait_answer') : 'Telefonun açılması bekleniyor';
  }
  if (sub && dialerStatus === 'calling') {
    sub.textContent = typeof t === 'function' ? t('dial.wait_answer_sub') : 'Karşı taraf açınca müşteri kartı burada açılır';
  }
  const note = document.getElementById('hopper-hold-note');
  if (note) note.style.display = 'none';
}

function mbRefillHopper() {
  mbSyncPool();
}

function mbSelfWaiting() {
  return (dialerStatus === 'ready' || dialerStatus === 'calling') && !_liveCallId;
}

async function mbCountReadyAgents() {
  if (typeof window.__mbPoolReady === 'number') return Math.max(0, window.__mbPoolReady);
  const selfWaiting = mbSelfWaiting();
  const ids = new Set();
  const fid = currentUser?.firm_id;
  if (fid && typeof sb === 'function') {
    const since = new Date(Date.now() - 90000).toISOString();
    const rows = await sb(
      `agent_sessions?firm_id=eq.${fid}&status=eq.ready&last_seen=gte.${encodeURIComponent(since)}&select=agent_id&limit=200`
    ).catch(() => []);
    (rows || []).forEach((r) => { if (r?.agent_id) ids.add(r.agent_id); });
  }
  if (currentUser?.id) {
    if (selfWaiting) ids.add(currentUser.id);
    else ids.delete(currentUser.id);
  } else if (selfWaiting && !ids.size) {
    ids.add('self');
  }
  if (selfWaiting && currentUser?.id && typeof sb === 'function') {
    sb(`agent_sessions?agent_id=eq.${currentUser.id}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ last_seen: new Date().toISOString() }),
    }).catch(() => {});
  }
  return ids.size;
}

async function mbRemoteRingingByCampaign(campIds) {
  const counts = {};
  (campIds || []).forEach((id) => { counts[String(id)] = 0; });
  if (typeof window.__mbPoolRemoteRinging === 'number') {
    const first = (campIds || [])[0];
    if (first) counts[String(first)] = Math.max(0, window.__mbPoolRemoteRinging);
    return counts;
  }
  if (!campIds?.length || typeof sb !== 'function') return counts;
  const since = new Date(Date.now() - 90000).toISOString();
  const filter = campIds.map((id) => encodeURIComponent(id)).join(',');
  const rows = await sb(
    `contacts?status=eq.calling&campaign_id=in.(${filter})&last_called_at=gte.${encodeURIComponent(since)}&select=id,campaign_id&limit=500`
  ).catch(() => []);
  const mine = new Set(_hopper.map((r) => r.contact?.id).filter(Boolean));
  (rows || []).forEach((r) => {
    if (!r?.id || mine.has(r.id)) return;
    const key = String(r.campaign_id || '');
    if (!key || counts[key] == null) return;
    counts[key] += 1;
  });
  return counts;
}

async function mbTakeQueuedContact() {
  const id = String(window._mbQueuedContactId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const cols = typeof MB_CONTACT_CARD_SELECT === 'string' ? MB_CONTACT_CARD_SELECT : '*';
  const rows = await sb(`contacts?id=eq.${id}&select=${cols}&limit=1`).catch(() => []);
  const contact = Array.isArray(rows) ? rows[0] : null;
  window._mbQueuedContactId = '';
  window._mbQueuedMeta = null;
  document.getElementById('btn-queue-next')?.classList.remove('is-on');
  if (typeof mbPaintQueuedChip === 'function') mbPaintQueuedChip();
  if (!contact || String(contact.status || '') === 'dnc') return null;
  const updated = await sb(`contacts?id=eq.${id}&status=neq.dnc`, {
    method: 'PATCH',
    prefer: 'return=representation',
    body: JSON.stringify({
      status: 'calling',
      locked_by: currentUser?.id || null,
      last_called_at: new Date().toISOString(),
    }),
  }).catch(() => null);
  if (Array.isArray(updated) && updated.length) return { ...contact, ...updated[0] };
  return { ...contact, status: 'calling' };
}

function mbQueueCurrentContact() {
  const id = String(currentContact?.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    toast(typeof t === 'function' ? t('dial.queue_need') : 'Önce bir kişi kartı aç.', 'warn', 2200);
    return;
  }
  const live = (typeof _callLineIsLive === 'function' && _callLineIsLive())
    || dialerStatus === 'on_call'
    || dialerStatus === 'calling'
    || !!_outboundDialPending
    || !!_telnyxCall
    || !!_fakeCallActive;
  if (live) {
    toast(typeof t === 'function' ? t('dial.preview_busy') : 'Süren arama var. Önce onu bitir.', 'err', 2200);
    return;
  }
  window._mbQueuedContactId = id;
  window._mbQueuedMeta = mbQueuedMeta(currentContact);
  document.getElementById('btn-queue-next')?.classList.add('is-on');
  mbPaintQueuedChip();
  toast(typeof t === 'function' ? t('dial.queue_set') : 'Sıradaki arama bu kişi. Ara’ya bas.', 'ok', 2400);
}

function mbQueuedMeta(contact) {
  const name = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim()
    || String(document.getElementById('cust-name')?.textContent || '').trim()
    || (typeof t === 'function' ? t('dial.queue_person') : 'Kişi');
  const campObj = (typeof campaigns !== 'undefined' ? campaigns : []).find((c) => c.id === contact?.campaign_id);
  const camp = campObj && typeof mbCampShown === 'function'
    ? mbCampShown(campObj)
    : String(document.getElementById('cust-camp-badge')?.textContent || '').trim();
  return { name, camp: camp && camp !== '—' ? camp : '' };
}

function mbPaintQueuedChip() {
  const box = document.getElementById('dialer-queue-chip');
  if (!box) return;
  const id = String(window._mbQueuedContactId || '');
  const meta = window._mbQueuedMeta;
  const on = /^[0-9a-f-]{36}$/i.test(id) && meta;
  box.hidden = !on;
  if (!on) return;
  const nameEl = document.getElementById('dialer-queue-chip-name');
  const campEl = document.getElementById('dialer-queue-chip-camp');
  if (nameEl) nameEl.textContent = meta.name || '';
  if (campEl) campEl.textContent = meta.camp || '';
}

function mbClearQueuedContact() {
  window._mbQueuedContactId = '';
  window._mbQueuedMeta = null;
  document.getElementById('btn-queue-next')?.classList.remove('is-on');
  mbPaintQueuedChip();
  toast(typeof t === 'function' ? t('dial.queue_clear') : 'Sıradan çıkarıldı.', 'ok', 1800);
}

function mbPaintCardSource(contact) {
  const badge = document.getElementById('cust-source-badge');
  if (!badge) return;
  const on = contact?._mbSource === 'aranacaklar';
  badge.hidden = !on;
  if (!on) return;
  const person = [contact.first_name, contact.last_name].map((p) => String(p || '').trim()).filter(Boolean).join(' ') || String(contact.phone || '').trim();
  badge.textContent = person && typeof tReplace === 'function'
    ? tReplace('dial.from_callbacks_due', { name: person })
    : (typeof t === 'function' ? t('dial.from_callbacks') : 'Aranacaklar');
}

let _mbDueCbBusy = false;
const _mbDueSkip = new Map();

async function mbOpenDueCallback() {
  if (currentUser?.role !== 'agent') return false;
  if (_mbDueCbBusy || _mbOpenGateBusy) return false;
  if (!document.getElementById('page-dialer')?.classList.contains('active')) return false;
  if (dialerStatus === 'on_call' || dialerStatus === 'calling' || dialerStatus === 'wrapping') return false;
  if (_outboundDialPending || _telnyxCall || _fakeCallActive) return false;
  if (window._mbDialerPreview && currentContact) return false;
  const uid = String(currentUser?.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(uid)) return false;
  _mbDueCbBusy = true;
  try {
    const nowIso = encodeURIComponent(new Date().toISOString());
    const rows = await sb(`wiedervorlage?select=id,contact_id,telefon&agent_id=eq.${uid}&durum=eq.bekliyor&termin_zaman=lte.${nowIso}&order=termin_zaman.asc&limit=5`).catch(() => []);
    const now = Date.now();
    const row = (Array.isArray(rows) ? rows : []).find((r) => {
      if (!r?.id) return false;
      if ((_mbDueSkip.get(r.id) || 0) > now) return false;
      return !!(r.contact_id || String(r.telefon || '').trim());
    });
    if (!row?.id || typeof openUpcomingCallback !== 'function') return false;
    await openUpcomingCallback(row.id);
    const opened = !!(currentContact && currentContact._mbSource === 'aranacaklar' && currentContact.phone);
    if (!opened) _mbDueSkip.set(row.id, Date.now() + 120000);
    return opened;
  } finally {
    _mbDueCbBusy = false;
  }
}

let _mbOpenGateBusy = false;

async function mbAgentOpenGate(opts) {
  const force = !!(opts && opts.force);
  if (currentUser?.role !== 'agent') return false;
  if (_mbOpenGateBusy) return false;
  if (!document.getElementById('page-dialer')?.classList.contains('active')) return false;
  if (dialerStatus === 'on_call' || dialerStatus === 'calling') return false;
  if (_outboundDialPending || _telnyxCall || _fakeCallActive) return false;
  if (dialerStatus === 'wrapping') {
    if (!force) return false;
    toast(typeof t === 'function' ? t('dial.open_gate') : 'Sonuçsuz çağrı var. Önce sonucu yaz.', 'warn', 2600);
    return true;
  }
  if (!force && window._mbDialerPreview && currentContact) return false;
  const uid = String(currentUser?.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(uid)) return false;
  _mbOpenGateBusy = true;
  try {
    const rows = await sb(`call_logs?select=contact_id,duration_sec,outcome,started_at,contacts!inner(id,status)&agent_id=eq.${uid}&contacts.status=eq.calling&order=started_at.desc&limit=12`).catch(() => []);
    const hit = (Array.isArray(rows) ? rows : []).find((log) => !log?.outcome && Number(log?.duration_sec) >= 3 && (log?.contacts?.id || log?.contact_id));
    const id = String(hit?.contacts?.id || hit?.contact_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
    if (typeof openUnfinalizedCall === 'function') await openUnfinalizedCall(id);
    if (dialerStatus !== 'wrapping') return false;
    toast(typeof t === 'function' ? t('dial.open_gate') : 'Sonuçsuz çağrı var. Önce sonucu yaz.', 'warn', 2600);
    return true;
  } finally {
    _mbOpenGateBusy = false;
  }
}

function mbHopperHasContactOrPhone(contact) {
  if (!contact) return true;
  const id = String(contact.id || '');
  const phone = String(contact.phone || contact._dialTarget || '').replace(/\D/g, '');
  const tail = phone.length >= 8 ? phone.slice(-10) : '';
  if (id && (_hopperSkip.get(id) || 0) > Date.now()) return true;
  if (tail && (_hopperSkip.get('tel:' + tail) || 0) > Date.now()) return true;
  return _hopper.some((r) => {
    if (id && String(r.contact?.id || '') === id) return true;
    if (!tail) return false;
    const other = String(r.dest || r.contact?.phone || r.contact?._dialTarget || '').replace(/\D/g, '');
    return other.length >= 8 && other.slice(-10) === tail;
  });
}

async function mbNextPoolContact(campIds) {
  const queued = await mbTakeQueuedContact();
  if (queued) return queued;
  if (Array.isArray(window.__mbPoolQueue)) {
    return window.__mbPoolQueue.shift() || null;
  }
  for (let i = 0; i < 8; i++) {
    const contact = await getNextContact(campIds);
    if (!contact) return null;
    if (mbHopperHasContactOrPhone(contact)) continue;
    if (typeof isValidUUID === 'function' && isValidUUID(contact.id) && typeof sb === 'function') {
      const updated = await sb(
        `contacts?id=eq.${contact.id}&status=in.(pending,no_answer,callback,busy,phone_off,voicemail,stuck,unused)`,
        {
          method: 'PATCH',
          prefer: 'return=representation',
          body: JSON.stringify({
            status: 'calling',
            locked_by: currentUser?.id || null,
            last_called_at: new Date().toISOString(),
          }),
        }
      ).catch(() => null);
      if (!updated || !updated.length) continue;
      if (typeof mbBumpCampLeft === 'function') mbBumpCampLeft(updated[0].campaign_id || contact.campaign_id, -1);
      if (typeof mbRefreshCampLeftSoon === 'function') mbRefreshCampLeftSoon();
      return { ...contact, ...updated[0] };
    }
    return contact;
  }
  return null;
}

async function mbPlacePoolCall(contact) {
  const own = (campaigns || []).find((c) => String(c.id) === String(contact?.campaign_id));
  const selected = (campaigns || []).find((c) => String(c.id) === String(selectedCampId));
  const campaign = own || selected;
  const dialTo = typeof mbDialPhone === 'function' ? mbDialPhone(contact) : contact?.phone;
  if (contact) contact._dialTarget = dialTo;
  const abortClaim = (status) => {
    if (contact && typeof mbReleaseUnanswered === 'function') mbReleaseUnanswered(contact, status || 'no_answer');
  };
  if (!_testMode && !window.__mbPoolSimulate && typeof mbIsFirmDnc === 'function' && await mbIsFirmDnc(dialTo, campaign?.firm_id || currentUser?.firm_id)) {
    if (typeof toast === 'function') toast(typeof t === 'function' ? t('bl.dial.blocked') : 'Bu numara kara listede', 'warn', 2200);
    abortClaim('dnc');
    return;
  }
  if (!_testMode && !window.__mbPoolSimulate && campaign && typeof mbEnsureHealthyDid === 'function') {
    await mbEnsureHealthyDid(campaign);
  }
  const caller = campaign?.telnyx_did || '';
  if (!_testMode && !window.__mbPoolSimulate && typeof mbLineCallBlocked === 'function' && await mbLineCallBlocked(campaign?.firm_id || currentUser?.firm_id, caller, dialTo)) {
    if (typeof mbNoteIntlBlocked === 'function') mbNoteIntlBlocked(contact);
    abortClaim('unused');
    return;
  }
  if (!String(dialTo || '').trim()) {
    abortClaim('unused');
    return;
  }
  if (!_liveCallId) {
    _outboundAnswered = false;
    _voicemailAutoLogged = false;
    window._mbManualAttempt = false;
    if (dialerStatus === 'ready') {
      setDialerStatus('calling');
      showOutboundWait();
    }
  }
  if (_testMode || window.__mbPoolSimulate) {
    if (typeof mbSimOutbound === 'function') mbSimOutbound(contact, 900);
    return;
  }
  try {
    sendToRTC('MB_CALL', { destination: dialTo, callerNumber: caller, contact, work: 'auto' });
  } catch (e) {
    abortClaim('no_answer');
  }
}

// Arka plandaki sekmede Chrome setInterval'i dakikada bire indirir; nabız kesilince sunucu
// personeli kopmuş sayıp bekleyen müşteriyi kapatır. Worker zamanlayıcısı bu kısıtlamaya girmez.
function mbStartTick(fn, ms) {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${Number(ms) || 2000});`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = () => fn();
    return { stop() { worker.terminate(); } };
  } catch (e) {
    const id = setInterval(fn, ms);
    return { stop() { clearInterval(id); } };
  }
}

function mbEnsurePoolTimer() {
  if (_poolTimer) return;
  _poolTimer = mbStartTick(() => {
    if (dialerStatus === 'offline' || dialerStatus === 'break') {
      if (_poolTimer) _poolTimer.stop();
      _poolTimer = null;
      return;
    }
    mbSyncPool();
  }, 3000);
}

function mbHopperBlocksNewDial() {
  // Seçim 1: canlı / sonuç / müzikte bekleyen varken yeni numara çevrilmez
  if (typeof dialerStatus !== 'undefined' && (dialerStatus === 'on_call' || dialerStatus === 'wrapping')) return true;
  if (_liveCallId) return true;
  return _hopper.some((r) => r.phase === 'live' || r.phase === 'hold');
}

let _mbOwnSweepAt = 0;
let _mbPoolBeatAt = 0;
let _mbPoolBeatKey = '';
let _mbPoolBeatFlight = null;
let _mbPoolBeatN = 0;
let _mbPoolErrAt = 0;
let _mbPoolFailStreak = 0;
let _mbPoolRetry = null;
let _mbPoolRetryStatus = '';
let _mbPoolLineToastAt = 0;
let _mbStallGapAt = 0;
let _mbPoolJitterDone = false;
let _mbPoolHoldUntil = 0;

function mbPoolFaultText(msg) {
  const raw = String(msg || '');
  const slow = /abort|timeout|zaman/i.test(raw);
  const key = raw === 'auth'
    ? 'login.err.session'
    : (slow ? 'dial.pool_slow' : (raw === 'ami' ? 'dial.pool_ami' : (raw === 'db' ? 'dial.pool_db' : 'dial.pool_down')));
  const fallback = raw === 'auth'
    ? 'Oturum sona erdi. Tekrar giriş yapın.'
    : (slow
      ? 'Havuz yanıtı gecikti, yeniden deniyor'
      : (raw === 'ami' ? 'Santral bağlanamadı' : (raw === 'db' ? 'Havuz listesi alınamadı' : 'Havuz şu an çıkmıyor')));
  const text = typeof t === 'function' ? t(key) : fallback;
  if (!raw || raw === 'amd' || raw === 'db' || raw === 'ami' || raw === 'auth' || slow) return text;
  return `${text}: ${raw.slice(0, 80)}`;
}

function mbShowPoolFault(msg) {
  const sub = document.querySelector('#cust-empty .cust-empty-sub');
  if (!sub) return;
  sub.dataset.poolFault = '1';
  sub.textContent = mbPoolFaultText(msg);
}

function mbPaintServerPool() {
  const sub = document.querySelector('#cust-empty .cust-empty-sub');
  if (!sub || sub.dataset.poolFault) return;
  if (!window._mbWaitTick) {
    window._mbWaitTick = setInterval(() => { if (typeof mbPaintServerPool === 'function') mbPaintServerPool(); }, 1000);
  }
  const quiet = typeof _liveCallId !== 'undefined' && _liveCallId;
  const show = !quiet && (dialerStatus === 'ready' || dialerStatus === 'calling');
  if (!show) {
    if (sub.dataset.waitOn) {
      sub.textContent = typeof t === 'function' ? t('dial.wait_answer_sub') : (sub.dataset.poolBase || '');
      delete sub.dataset.waitOn;
    }
    return;
  }
  if (!window._mbWaitSince) window._mbWaitSince = (typeof _readyEnteredAt === 'number' && _readyEnteredAt) || Date.now();
  const sec = Math.max(0, Math.floor((Date.now() - window._mbWaitSince) / 1000));
  const clock = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  sub.textContent = de ? `Wartet ${clock}` : `${clock} bekliyor`;
  sub.dataset.waitOn = '1';
}

function mbPoolCampaignIds() {
  const st = typeof dialerStatus !== 'undefined' ? dialerStatus : 'offline';
  if (st === 'offline' || st === 'break') return [];
  if (window._mbBreakHeld || window._mbManualHome === 'break') return [];
  if (typeof getAutoDialCampaignIds !== 'function') return [];
  return getAutoDialCampaignIds().map((id) => String(id || '')).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
}

function mbPoolSeatStatus(status) {
  const raw = String(status || (typeof dialerStatus !== 'undefined' ? dialerStatus : 'offline') || 'offline');
  if (raw !== 'calling') return raw;
  if (typeof _liveCallId !== 'undefined' && _liveCallId) return raw;
  if (typeof _outboundDialPending !== 'undefined' && _outboundDialPending) return raw;
  if (typeof _hopper !== 'undefined' && _hopper.some((r) => r.manual && (r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'live'))) return raw;
  return 'ready';
}

function mbNotePoolLine(up) {
  if (!window.__mbServerAmd || (typeof _testMode !== 'undefined' && _testMode) || window.__mbPoolSimulate) return;
  const st = typeof dialerStatus !== 'undefined' ? dialerStatus : 'offline';
  if (st !== 'ready' && st !== 'calling') return;
  if (!up) {
    const now = Date.now();
    if (now - _mbPoolLineToastAt > 8000 && typeof toast === 'function') {
      _mbPoolLineToastAt = now;
      toast(typeof t === 'function' ? t('dial.pool_line_down') : 'Hat düştü', 'warn', 2800);
    }
  }
  return mbServerPoolBeat(st, mbPoolCampaignIds());
}

function mbPoolBeatGate(st, gate) {
  const status = String(st || '');
  const g = gate || {};
  const n = Number(g.n) || 0;
  const age = Number(g.age) || 0;
  const gap = Number(g.gap) || 2500;
  if (status === 'offline' || status === 'break') return n >= 2 ? 'queue' : 'send';
  if (g.held) return 'drop';
  if (n >= 2) return 'drop';
  if (n && age < 4000) return 'drop';
  if (g.same && age < gap) return 'drop';
  return 'send';
}
// end mbPoolBeatGate

async function mbServerPoolBeat(status, campaigns) {
  if (window.MB_PASSIVE_VIEW) return;
  if (!window.__mbServerAmd || (typeof _testMode !== 'undefined' && _testMode) || window.__mbPoolSimulate) return;
  if (window._mbDialerPreview) return;
  if (typeof mbAmdEdge !== 'function') return;
  if (typeof _mbSessionToken === 'function' && !_mbSessionToken()) return;
  const raw = mbPoolSeatStatus(status);
  const lineDown = typeof telnyxReady !== 'undefined' && !telnyxReady && !_testMode && !window.__mbPoolSimulate;
  // Kısa kesinti koltuğu çevrimdışı yapmasın. Hazır koltuk yeni arama açar; hat yokken calling kalır, kampanyalar durur.
  const st = lineDown && raw === 'ready' ? 'calling' : raw;
  const ids = (Array.isArray(campaigns) ? campaigns : (typeof getAutoDialCampaignIds === 'function' ? getAutoDialCampaignIds() : []))
    .map((id) => String(id || ''))
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const key = st + '|' + ids.join(',');
  const now = Date.now();
  const stopping = st === 'offline' || st === 'break';
  // Sekmeler aynı milisaniyede havuza binmesin. Pay yalnız ilk vuruşta. Durdur gecikmesin.
  if (!_mbPoolJitterDone && !stopping) {
    _mbPoolJitterDone = true;
    const wait = Math.floor(Math.random() * 1500);
    if (wait > 40) {
      _mbPoolHoldUntil = now + wait;
      setTimeout(() => {
        _mbPoolHoldUntil = 0;
        const live = typeof dialerStatus !== 'undefined' ? dialerStatus : status;
        const camps = typeof mbPoolCampaignIds === 'function' ? mbPoolCampaignIds() : campaigns;
        void mbServerPoolBeat(live, camps);
      }, wait);
      return;
    }
  }
  // Hazır nabzı 4 sn içinde yenisiyle ezilmesin. Durdur / mola bu aralıkta düşmesin.
  // Görüşmede nabız ~6 sn: mb_pool_abandon firmada 12 sn nabız görmezse bekleyen hatları kapatır.
  const beatGap = _mbPoolFailStreak > 0 ? 1200 : (st === 'on_call' ? 5500 : 2500);
  const gate = mbPoolBeatGate(st, {
    n: _mbPoolBeatN,
    age: now - _mbPoolBeatAt,
    gap: beatGap,
    held: now < _mbPoolHoldUntil,
    same: key === _mbPoolBeatKey,
  });
  if (gate === 'drop') return;
  if (gate === 'queue') {
    _mbPoolRetry = [];
    _mbPoolRetryStatus = st;
    if (_mbPoolBeatFlight) return _mbPoolBeatFlight;
    _mbPoolRetry = null;
    _mbPoolRetryStatus = '';
  }
  if (stopping) _mbPoolHoldUntil = 0;
  if (!stopping && _mbPoolBeatAt > 0) {
    const gap = now - _mbPoolBeatAt;
    const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const resumed = typeof mbOpsInResume === 'function' && mbOpsInResume();
    if (visible && !resumed && gap >= 8000 && gap < 20000 && st !== 'on_call' && _mbPoolBeatKey.split('|')[0] !== 'on_call' && now - (_mbStallGapAt || 0) > 60000 && typeof mbPoolNote === 'function') {
      _mbStallGapAt = now;
      mbPoolNote('page_gap', '', `${gap}ms st=${st}`, gap);
    }
  }
  _mbPoolBeatKey = key;
  _mbPoolBeatAt = now;
  _mbPoolBeatN += 1;
  const flight = (async () => {
    const beatT0 = Date.now();
    try {
      const clockOn = window.MB_POOL_CLOCK === true;
      const body = await mbAmdEdge(clockOn ? 'touch' : 'pool', { status: st, campaigns: ids }, clockOn ? 8000 : 25000);
      const took = Date.now() - beatT0;
      if (took >= 1000 && typeof mbPoolNote === 'function') mbPoolNote('pool_slow', '', `${took}ms st=${st}`, took);
      _mbPoolFailStreak = 0;
      const faultSub = document.querySelector('#cust-empty .cust-empty-sub');
      if (faultSub) delete faultSub.dataset.poolFault;
      mbPaintServerPool(body);
      if (body?.offer && typeof mbShowPoolOffer === 'function') mbShowPoolOffer(body.offer);
      else if (typeof mbClearStalePoolOffer === 'function') mbClearStalePoolOffer('');
    } catch (e) {
      const msg = String(e?.message || '');
      const took = Date.now() - beatT0;
      if (msg !== 'auth' && typeof mbPoolNote === 'function') mbPoolNote('pool_fail', '', `${took}ms ${msg.slice(0, 80)}`, took);
      if (msg === 'auth') {
        if (typeof mbDropDeadSession === 'function') mbDropDeadSession();
        return;
      }
      const picked = (typeof selectedCampId !== 'undefined' && /^[0-9a-f-]{36}$/i.test(String(selectedCampId || '')))
        ? [String(selectedCampId)]
        : [];
      if (msg === 'db' && ids.length > 1 && picked.length && ids.join(',') !== picked.join(',')) {
        _mbPoolBeatKey = '';
        _mbPoolRetry = picked;
        return;
      }
      _mbPoolFailStreak += 1;
      const slow = /abort|timeout|zaman/i.test(msg);
      if (slow && _mbPoolFailStreak < 3) {
        if (stopping) {
          _mbPoolRetry = [];
          _mbPoolRetryStatus = st;
        }
        return;
      }
      mbShowPoolFault(msg);
      if (now - _mbPoolErrAt > 20000 && typeof toast === 'function') {
        _mbPoolErrAt = Date.now();
        toast(mbPoolFaultText(msg), 'err', 3200);
      }
    } finally {
      _mbPoolBeatN = Math.max(0, _mbPoolBeatN - 1);
      if (_mbPoolBeatFlight === flight) _mbPoolBeatFlight = null;
      const again = _mbPoolRetry;
      const againStatus = _mbPoolRetryStatus || status;
      _mbPoolRetry = null;
      _mbPoolRetryStatus = '';
      if (again) {
        void mbServerPoolBeat(againStatus, again);
      } else if (st !== 'offline' && st !== 'break') {
        const live = typeof dialerStatus !== 'undefined' ? dialerStatus : '';
        const wantBreak = !!window._mbBreakHeld || window._mbManualHome === 'break' || live === 'break';
        const wantStop = wantBreak || !!window._mbPoolStopped || live === 'offline';
        if (wantStop) void mbServerPoolBeat(wantBreak ? 'break' : 'offline', []);
      }
    }
  })();
  _mbPoolBeatFlight = flight;
  return flight;
}

async function mbSyncPool() {
  if (window.MB_PASSIVE_VIEW) return;
  if (typeof mbPruneDeadHopperRows === 'function') mbPruneDeadHopperRows();
  if (typeof mbSweepStaleCalling === 'function') void mbSweepStaleCalling();
  // Ölü calling kilitlerini temizle (sonuçsuz birikmesin) — en fazla ~8 sn'de bir
  if (typeof mbSweepOwnCalling === 'function' && !_liveCallId && dialerStatus !== 'on_call' && dialerStatus !== 'wrapping') {
    const now = Date.now();
    if (now - _mbOwnSweepAt > 8000) {
      _mbOwnSweepAt = now;
      void mbSweepOwnCalling('no_answer');
    }
  }
  if (window._mbDialerPreview) return;
  if (dialerStatus === 'ready') {
    if (_mbDueCbBusy) return;
    if (await mbOpenDueCallback()) {
      void mbServerPoolBeat(dialerStatus);
      return;
    }
  }
  if (window._mbBreakHeld || window._mbManualHome === 'break') {
    if (window.__mbServerAmd && !_testMode && !window.__mbPoolSimulate) await mbServerPoolBeat('break', []);
    if (typeof mbRefreshHopperUi === 'function') mbRefreshHopperUi();
    return;
  }
  if (window.__mbServerAmd && !_testMode && !window.__mbPoolSimulate && !window._mbDialerPreview) {
    const ids = mbPoolCampaignIds();
    await mbServerPoolBeat(dialerStatus, ids);
    if (dialerStatus !== 'offline' && dialerStatus !== 'break') mbEnsurePoolTimer();
    if (typeof mbRefreshHopperUi === 'function') mbRefreshHopperUi();
    if (!ids.length && (dialerStatus === 'ready' || dialerStatus === 'calling') && typeof mbWarnNoActiveCampaign === 'function') {
      mbWarnNoActiveCampaign();
    }
    return;
  }
  if (_poolSyncing) return;
  if (dialerStatus === 'offline' || dialerStatus === 'break') return;
  if (_hopper.some((r) => r.manual && (r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'live'))) {
    mbRefreshHopperUi();
    if (dialerStatus === 'calling' && typeof showOutboundWait === 'function') showOutboundWait();
    return;
  }
  if (typeof mbManualRingingNow === 'function' && mbManualRingingNow()) {
    if (dialerStatus === 'calling' && typeof showOutboundWait === 'function') showOutboundWait();
    return;
  }
  if (!_autoDial && dialerStatus !== 'calling' && dialerStatus !== 'ready' && dialerStatus !== 'on_call' && dialerStatus !== 'wrapping') return;
  const campIds = typeof getAutoDialCampaignIds === 'function' ? getAutoDialCampaignIds() : [];
  const ids = campIds;
  if (!ids.length) {
    if (dialerStatus === 'ready' || dialerStatus === 'calling') {
      mbWarnNoActiveCampaign();
      if (dialerStatus === 'ready' && !_liveCallId && !_fakeCallActive && !_telnyxCall) {
        setDialerStatus('offline');
        updateSessionInDB('offline');
      }
    }
    if (dialerStatus === 'calling' && !_liveCallId && !_hopper.some((r) => r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'screen' || r.phase === 'live' || r.phase === 'hold') && typeof mbSettleEmptyCalling === 'function') {
      mbSettleEmptyCalling();
    }
    return;
  }
  _poolSyncing = true;
  try {
    mbStartCampSpeedWatch().catch(() => {});
    await mbPullDialSpeeds(ids);
    // Her temsilci yalnız kendi açık kampanyalarını çevirir.
    // Birden fazla açtıysa hızı kendi seçimleri arasında böler (10+10 → 5-5).
    // Başka temsilcinin kaç kampanya açtığı bunu etkilemez.
    const mine = 1;
    const blockNewDial = mbHopperBlocksNewDial();
    const ringingLocal = (cid) => _hopper.filter((r) => (r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'screen') && String(r.contact?.campaign_id || '') === String(cid));
    const openCount = ids.length;
    const plans = ids.map((cid) => {
      const local = ringingLocal(cid);
      const speed = mbSharedDialSpeed(mbCampaignDialSpeed(cid), openCount);
      const plan = mbPoolPlan(mine, speed, local.length, mine);
      plan.campId = cid;
      plan.local = local;
      // Personel meşgulken / hold varken hedefe tamamlamayı dondur
      if (blockNewDial) {
        plan.dial = 0;
        plan.drop = 0;
      }
      return plan;
    });
    const totalTarget = plans.reduce((sum, plan) => sum + plan.target, 0);
    _poolPlan = {
      ready: mine,
      speed: plans.length === 1 ? plans[0].speed : null,
      open: openCount,
      target: totalTarget,
      multi: plans.length > 1,
      blocked: blockNewDial,
    };
    plans.forEach((plan) => {
      if (plan.drop <= 0) return;
      plan.local.slice(-plan.drop).forEach((row) => {
        if (row.contact?.id) _hopperSkip.set(String(row.contact.id), Date.now() + 20000);
        try { row.call?.hangup(); } catch (e) {}
        if (!_hopper.includes(row)) return;
        _hopper = _hopper.filter((r) => r !== row);
        if (typeof mbCloseMiss === 'function') mbCloseMiss(row);
        else if (row.contact && typeof mbReleaseUnanswered === 'function') mbReleaseUnanswered(row.contact, 'no_answer');
      });
    });
    const canDial = !blockNewDial && (_testMode || window.__mbPoolSimulate || telnyxReady);
    if (canDial && plans.some((plan) => plan.dial > 0)) {
      let placed = 0;
      for (let i = 0; i < plans.length; i++) {
        const plan = plans[i];
        let left = plan.dial;
        while (left > 0) {
          if (dialerStatus === 'offline' || dialerStatus === 'break') break;
          if (mbHopperBlocksNewDial()) break;
          if (ringingLocal(plan.campId).length >= plan.target) break;
          const contact = await mbNextPoolContact([plan.campId]);
          if (!contact) break;
          await mbPlacePoolCall(contact);
          placed++;
          left--;
        }
      }
      if (!placed && !_hopper.length && !_liveCallId && !(typeof mbManualRingingNow === 'function' && mbManualRingingNow()) && (dialerStatus === 'ready' || dialerStatus === 'calling')) {
        toast(typeof t === 'function' ? t('dial.queue_empty') : '✅ Kuyrukta numara kalmadı', 'ok');
        if (typeof clearCustomerCard === 'function') clearCustomerCard();
        setDialerStatus('offline');
        updateSessionInDB('offline');
        if (typeof mbRefreshCampLeftSoon === 'function') mbRefreshCampLeftSoon();
      }
    }
    if (dialerStatus === 'calling' && !_outboundDialPending && !_liveCallId && !_hopper.some((r) => r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'screen' || r.phase === 'live' || r.phase === 'hold') && typeof mbSettleEmptyCalling === 'function') {
      mbSettleEmptyCalling();
    }
    mbRefreshHopperUi();
    if (typeof mbRefreshCampLeftSoon === 'function') mbRefreshCampLeftSoon();
    if (dialerStatus === 'calling' || dialerStatus === 'on_call' || dialerStatus === 'ready' || dialerStatus === 'wrapping') {
      mbEnsurePoolTimer();
    }
  } finally {
    _poolSyncing = false;
  }
}

async function dialNext() {
  if (window.MB_PASSIVE_VIEW) return;
  refreshDialerHealthPanel();
  if (_dialNextLock) return;
  if (window._mbBreakHeld || window._mbManualHome === 'break') return;
  if (dialerStatus !== 'ready') return;
  if (await mbAgentOpenGate({ force: true })) return;
  if (await mbOpenDueCallback()) return;
  if (_outboundDialPending || _telnyxCall || _fakeCallActive) return;
  const poolCamps = window.__mbServerAmd && !_testMode && !window.__mbPoolSimulate && !window._mbDialerPreview
    && typeof getAutoDialCampaignIds === 'function' ? getAutoDialCampaignIds() : [];
  if (!poolCamps.length && (!selectedCampId || !mbCampaignIsActive(selectedCampId))) {
    mbWarnNoActiveCampaign();
    setDialerStatus('offline');
    updateSessionInDB('offline');
    return;
  }
  if (!_testMode && !checkCallAllowed()) return;

  // Test modunda Telnyx gerekmez
  if (_testMode || window.__mbPoolSimulate) {
    _dialNextLock = true;
    try { await mbSyncPool(); }
    finally { _dialNextLock = false; }
    return;
  }

  if (!telnyxReady) {
    toast(typeof t === 'function' ? t('dial.line_waiting') : 'Hat bağlantısı bekleniyor...', 'err');
    return;
  }
  _dialNextLock = true;
  try {
  await _dialNextPlaced();
  } finally {
    _dialNextLock = false;
  }
}

async function _dialNextPlaced() {
  if (dialerStatus !== 'ready' && dialerStatus !== 'calling') return;
  const autoCampIds = getAutoDialCampaignIds();
  const poolReady = window.__mbServerAmd && !_testMode && !window.__mbPoolSimulate && !window._mbDialerPreview && autoCampIds.length > 0;
  if (!autoCampIds.length || (!poolReady && !mbCampaignIsActive(selectedCampId))) {
    mbWarnNoActiveCampaign();
    setDialerStatus('offline');
    updateSessionInDB('offline');
    return;
  }
  await mbSyncPool();
}

function dialerBusinessClock() {
  if (typeof mbBusinessNow === 'function') return mbBusinessNow();
  const now = new Date();
  return { dateStr: now.toISOString().split('T')[0], timeStr: now.toTimeString().slice(0, 8) };
}

function dialerHealthPair(ok, okKey, needKey, okFb, needFb) {
  const key = ok ? okKey : needKey;
  if (typeof tPair === 'function') return tPair(key);
  const fb = ok ? okFb : needFb;
  return { tr: fb, de: fb };
}

function getDialerHealthState() {
  const checks = [];
  const push = (ok, okKey, needKey, okFb, needFb) => {
    const pair = dialerHealthPair(ok, okKey, needKey, okFb, needFb);
    const label = typeof currentLang !== 'undefined' && currentLang === 'de' ? pair.de : pair.tr;
    checks.push({ ok, label, tr: pair.tr, de: pair.de });
  };
  const campActiveOk = !!selectedCampId && mbCampaignIsActive(selectedCampId);
  push(campActiveOk, 'dial.health.push.camp', 'dial.health.need.camp', 'Kampanya seçildi', 'Kampanya seçin');
  const lineOk = _testMode || !!telnyxReady;
  if (_testMode) push(true, 'dial.health.push.test', 'dial.health.push.test', 'Test modu aktif', 'Test modu aktif');
  else push(lineOk, 'dial.health.push.line', 'dial.health.need.line', 'Hat bağlantısı hazır', 'Hat bağlantısını bekleyin');
  const clock = dialerBusinessClock();
  const callWindow = isCallAllowed(clock.dateStr, clock.timeStr).allowed;
  const hoursOk = _testMode || callWindow;
  push(hoursOk, 'dial.health.push.hours', 'dial.health.need.hours', 'Saat kısıtı uygun', 'Arama saati dışında');
  const micOk = _testMode || (typeof micGranted === 'undefined' ? true : !!micGranted);
  push(micOk, 'dial.health.push.mic', 'dial.health.need.mic', 'Mikrofon izni', 'Mikrofon izni verin');
  const firstFail = checks.find((c) => !c.ok);
  const code = firstFail
    ? !campActiveOk
      ? 'DIAL-CAMP'
      : (!_testMode && !telnyxReady)
          ? 'DIAL-SIP'
          : (!_testMode && !callWindow)
            ? 'DIAL-HOURS'
            : 'DIAL-MIC'
    : 'DIAL-OK';
  const summary = firstFail
    ? { tr: firstFail.tr, de: firstFail.de }
    : dialerHealthPair(true, 'dial.health.ok', 'dial.health.ok', 'Hazırsınız, başlayabilirsiniz', 'Sie sind bereit, Sie können starten.');
  const msg = typeof currentLang !== 'undefined' && currentLang === 'de' ? summary.de : summary.tr;
  return { checks, code, msg, summary };
}

function toggleDialerHealthPanel() {
  const card = document.getElementById('dialer-reliability-card');
  if (!card) return;
  const open = card.classList.contains('is-collapsed');
  card.classList.toggle('is-collapsed', !open);
  const btn = document.getElementById('dialer-health-toggle');
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function refreshDialerHealthPanel() {
  if (typeof mbRetargetSelectedCamp === 'function') mbRetargetSelectedCamp();
  const codeEl = document.getElementById('dialer-health-code');
  const msgEl = document.getElementById('dialer-health-msg');
  const checksEl = document.getElementById('dialer-health-checks');
  if (!codeEl || !msgEl || !checksEl) return;
  const h = getDialerHealthState();
  const card = document.getElementById('dialer-reliability-card');
  codeEl.textContent = h.code;
  msgEl.textContent = h.msg;
  if (h.summary) {
    msgEl.setAttribute('data-tr', h.summary.tr);
    msgEl.setAttribute('data-de', h.summary.de);
  }
  if (card) {
    card.classList.toggle('is-ok', h.code === 'DIAL-OK');
    card.classList.toggle('is-bad', h.code !== 'DIAL-OK');
  }
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  checksEl.innerHTML = h.checks
    .map((c) => `<div style="display:flex;align-items:center;gap:6px;color:${c.ok ? 'var(--green)' : 'var(--yellow)'};"><span>${c.ok ? '✓' : '•'}</span><span>${esc(c.label)}</span></div>`)
    .join('');
  const btn = document.getElementById('btn-ready');
  const txt = document.getElementById('ready-text');
  if (!btn || !txt) return;
  if (typeof dialerStatus !== 'undefined' && (dialerStatus === 'calling' || dialerStatus === 'on_call' || dialerStatus === 'wrapping')) return;
  const ok = h.code === 'DIAL-OK';
  btn.disabled = !ok;
  btn.style.opacity = ok ? '' : '0.45';
  btn.style.cursor = ok ? 'pointer' : 'not-allowed';
  btn.title = ok ? '' : h.msg;

  if (typeof dialerStatus !== 'undefined' && dialerStatus === 'ready') {
    const whyKey =
      h.code === 'DIAL-CAMP' ? 'dial.why.camp' :
      h.code === 'DIAL-ACTIVE' ? 'dial.why.active' :
      h.code === 'DIAL-SIP' ? 'dial.why.sip_short' :
      h.code === 'DIAL-HOURS' ? 'dial.why.hours' :
      'dial.why.mic';
    const w = typeof tPair === 'function' ? tPair(whyKey) : { tr: '', de: '' };
    const st = typeof tPair === 'function' ? tPair('dial.stop') : { tr: 'Durdur', de: 'Stoppen' };
    txt.setAttribute('data-tr', ok ? st.tr : `${st.tr} (${w.tr})`);
    txt.setAttribute('data-de', ok ? st.de : `${st.de} (${w.de})`);
    txt.textContent =
      typeof currentLang !== 'undefined' && currentLang === 'de'
        ? (ok ? st.de : `${st.de} (${w.de})`)
        : (ok ? st.tr : `${st.tr} (${w.tr})`);
    mbApplyCampWarning();
    return;
  }

  const b = typeof tPair === 'function' ? tPair('dial.ready_start') : { tr: 'Hazır — Aramayı Başlat', de: 'Bereit — Start' };
  txt.setAttribute('data-tr', b.tr);
  txt.setAttribute('data-de', b.de);
  if (ok) {
    txt.textContent = typeof currentLang !== 'undefined' && currentLang === 'de' ? b.de : b.tr;
  } else {
    const whyKey =
      h.code === 'DIAL-CAMP' ? 'dial.why.camp' :
      h.code === 'DIAL-ACTIVE' ? 'dial.why.active' :
      h.code === 'DIAL-SIP' ? 'dial.why.sip_short' :
      h.code === 'DIAL-HOURS' ? 'dial.why.hours' :
      'dial.why.mic';
    const w = typeof tPair === 'function' ? tPair(whyKey) : { tr: '', de: '' };
    txt.textContent =
      typeof currentLang !== 'undefined' && currentLang === 'de'
        ? `${b.de} (${w.de})`
        : `${b.tr} (${w.tr})`;
  }
  mbApplyCampWarning();
}

async function updateSessionInDB(status, extra = {}) {
  if (!currentUser || window.MB_PASSIVE_VIEW) return;
  window._mbSelfStatus = status;
  window._mbSelfStatusAt = Date.now();
  try {
    const payload = {
      agent_id: currentUser.id, agent_name: currentUser.name,
      firm_id: currentUser.firm_id,
      status, last_seen: new Date().toISOString(),
      ...extra,
    };
    const personNow = (typeof currentContact !== 'undefined' && currentContact) || window._mbLastContact || null;
    const campId = personNow?.campaign_id || (typeof selectedCampId !== 'undefined' ? selectedCampId : '') || window._mbLiveCamp || '';
    const queueId = personNow?.queue_id || window._mbLiveQueue || '';
    if (/^[0-9a-f-]{36}$/i.test(String(campId))) {
      payload.campaign_id = campId;
      window._mbLiveCamp = campId;
    }
    if (/^[0-9a-f-]{36}$/i.test(String(queueId))) {
      payload.queue_id = queueId;
      window._mbLiveQueue = queueId;
    }
    const keepCall = status === 'on_call' || status === 'calling';
    if (!keepCall) {
      payload.current_contact_name  = null;
      payload.current_contact_phone = null;
      payload.current_contact_id = null;
      payload.telnyx_call_control_id = null;
      payload.call_started_at = null;
    } else if (status !== 'on_call') {
      const person = (typeof currentContact !== 'undefined' && currentContact) || window._mbLastContact || null;
      if (person && payload.current_contact_phone == null) {
        const nm = [person.first_name, person.last_name].filter(Boolean).join(' ').trim();
        payload.current_contact_name = nm || person.phone || null;
        payload.current_contact_phone = person.phone || person._dialTarget || null;
        payload.current_contact_id = person.id || null;
      }
    }
    await upsertAgentSession(payload);
    if (status !== 'offline' && typeof mbStartPresenceBeat === 'function') mbStartPresenceBeat();
    if (window.__mbServerAmd && !_testMode && typeof mbServerPoolBeat === 'function') {
      const heldBreak = !!(window._mbBreakHeld || window._mbManualHome === 'break');
      const poolStatus = heldBreak ? 'break' : status;
      const ids = (poolStatus === 'offline' || poolStatus === 'break') ? [] : (typeof mbPoolCampaignIds === 'function' ? mbPoolCampaignIds() : []);
      void mbServerPoolBeat(poolStatus, ids);
    }
  } catch(e) {}
}
