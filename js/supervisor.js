// ─────────────────────────────────────────────
// Supervisor — Canlı kat: kim, ne kadar, kiminle
// ─────────────────────────────────────────────

let _supRealtimeSub = null;
let _supTickTimer    = null;
let _supPollTimer    = null;
let _supSessions     = [];
let _supCampaigns    = {};
let _supQuery        = '';

const _SUP_STATUS_LABEL = {
  on_call:  { tr: 'Çağrıda',     de: 'Im Gespräch', cls: 'sup-status--oncall'  },
  calling:  { tr: 'Aranıyor',    de: 'Wählt',        cls: 'sup-status--ready'   },
  ready:    { tr: 'Hazır',       de: 'Bereit',       cls: 'sup-status--ready'   },
  wrapping: { tr: 'Sonuç',       de: 'Nacharbeit',   cls: 'sup-status--wrap'    },
  break:    { tr: 'Mola',        de: 'Pause',        cls: 'sup-status--break'   },
  online:   { tr: 'Çevrimiçi',   de: 'Online',       cls: 'sup-status--online'  },
  offline:  { tr: 'Çevrimdışı',  de: 'Offline',      cls: 'sup-status--offline' },
};

function _supLang() {
  return (typeof currentLang !== 'undefined' && currentLang === 'de') ? 'de' : 'tr';
}

function _supIsAiAgent(agentId) {
  const id = String(agentId || '');
  if (!id) return false;
  const bags = Object.values(window._aiStaffByFirm || {});
  for (const list of bags) {
    if ((list || []).some((row) => String(row?.user_id || '') === id)) return true;
  }
  return false;
}

function _supFmtDuration(isoStart) {
  if (!isoStart) return '—';
  const sec = Math.floor((mbNow() - new Date(isoStart).getTime()) / 1000);
  if (sec < 0) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function _supAgo(iso) {
  if (!iso) return '—';
  const sec = Math.floor((mbNow() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(sec) || sec < 0) return '—';
  const de = _supLang() === 'de';
  if (sec < 45) return de ? 'gerade' : 'az önce';
  const m = Math.floor(sec / 60);
  if (m < 60) return de ? `vor ${m} Min.` : `${m} dk önce`;
  const h = Math.floor(m / 60);
  return de ? `vor ${h} Std.` : `${h} sa önce`;
}

function _supStatusInfo(status) {
  return _SUP_STATUS_LABEL[status] || { tr: status, de: status, cls: 'sup-status--offline' };
}

function _supCampaignName(id) {
  if (!id) return '—';
  return _supCampaigns[id] || '—';
}

function _supFiltered() {
  const q = _supQuery;
  const on = typeof liveFloorFilter === 'function' ? liveFloorFilter() : null;
  const aiOnly = typeof liveFloorAiOnly === 'function' ? liveFloorAiOnly() : !!window._liveFloorAiOnly;
  const rows = [..._supSessions].sort((a, b) => {
    if (typeof compareLiveAgents === 'function') return compareLiveAgents(a, b);
    const order = { on_call: 0, wrapping: 1, ready: 2, break: 3, online: 4, offline: 5 };
    return (order[a.status] ?? 9) - (order[b.status] ?? 9);
  });
  return rows.filter((s) => {
    if (aiOnly && !(typeof _supIsAiAgent === 'function' && _supIsAiAgent(s.agent_id))) return false;
    if (on && on[s.status] === false) return false;
    if (!q) return true;
    const camp = _supCampaignName(s.campaign_id);
    return [
      s.agent_name, s.status, s.current_contact_name, s.current_contact_phone, camp
    ].some((v) => String(v || '').toLowerCase().includes(q));
  });
}

function _supOnSearch(value) {
  _supQuery = String(value || '').trim().toLowerCase();
  _supRenderCards();
}

function _supRenderCards() {
  const grid = document.getElementById('sup-agent-grid');
  const board = document.getElementById('sup-live-board');
  if (!grid) return;
  const lang = _supLang();
  const de = lang === 'de';
  const sorted = _supFiltered();

  const calls = sorted.filter((s) => s.status === 'on_call' && (s.current_contact_name || s.current_contact_phone || s.telnyx_call_control_id));
  if (board) {
    if (!calls.length) {
      board.innerHTML = `<div class="sup-live-empty">${de ? 'Gerade keine Gespräche.' : 'Şu an görüşme yok.'}</div>`;
    } else {
      board.innerHTML = `<table class="sup-live-table"><thead><tr>
        <th>${de ? 'Mitarbeiter' : 'Temsilci'}</th>
        <th>${de ? 'Dauer' : 'Süre'}</th>
        <th>${de ? 'Kontakt' : 'Müşteri'}</th>
        <th>${de ? 'Nummer' : 'Numara'}</th>
        <th>${de ? 'Kampagne' : 'Kampanya'}</th>
        <th>${de ? 'Warteschlange' : 'Kuyruk'}</th>
      </tr></thead><tbody>${calls.map((s) => {
        const agentRaw = s.agent_name || s.agent_id?.slice(0, 8) || '?';
        const agentAi = typeof _supIsAiAgent === 'function' && _supIsAiAgent(s.agent_id);
        const mark = agentAi && typeof mbAiMarkHtml === 'function' ? mbAiMarkHtml('is-blink', s.agent_id) : '';
        const agent = escapeHtml(agentRaw);
        const name = escapeHtml(s.current_contact_name || '—');
        const phone = escapeHtml(s.current_contact_phone || '—');
        const camp = escapeHtml(_supCampaignName(s.campaign_id));
        const queue = escapeHtml((window._mbQueueNames || {})[s.queue_id] || '—');
        const since = typeof liveStateSinceIso === 'function' ? liveStateSinceIso(s) : (s.call_started_at || s.call_start || '');
        const age = typeof liveAgeUnit === 'function' ? liveAgeUnit(s) : 0;
        const deep = age >= 0.55 ? ' live-tone--deep' : '';
        const dur = typeof liveClock === 'function' ? liveClock(since, de) : _supFmtDuration(since);
        return `<tr class="live-line live-line--on_call${deep}" data-since="${escapeHtml(since)}" style="--live-age:${Number(age).toFixed(3)}">
          <td><span class="sup-live-dot" aria-hidden="true"></span>${mark}<span class="sup-agent-name" data-full="${escapeHtml(agentRaw)}">${agent}</span></td>
          <td class="sup-dur" data-clock>${dur}</td>
          <td>${name}</td>
          <td class="sup-mono">${phone}</td>
          <td>${camp}</td>
          <td>${queue}</td>
        </tr>`;
      }).join('')}</tbody></table>`;
      if (typeof mbAfterLivePaint === 'function') mbAfterLivePaint(board);
      else if (typeof mbFitLiveNames === 'function') requestAnimationFrame(() => mbFitLiveNames(board));
    }
  }

  const layout = typeof liveFloorLayout === 'function' ? liveFloorLayout() : 'grid';
  const asRows = layout === 'rows';
  const paint = () => {
    grid.classList.toggle('sup-agent-grid--rows', asRows);
    grid.classList.remove('sup-agent-grid--strip');
    if (!sorted.length) {
      const offHidden = typeof liveFloorFilter === 'function' && liveFloorFilter().offline === false;
      const showOff = offHidden
        ? `<div style="margin-top:8px;"><button type="button" class="btn btn-ghost btn-sm" onclick="toggleLiveFloorStatus('offline')">${de ? 'Offline-Mitarbeiter sind ausgeblendet – anzeigen' : 'Çevrimdışı temsilciler gizli – göster'}</button></div>`
        : '';
      grid.innerHTML = `<div class="sup-empty">${de ? 'Keine passende Sitzung.' : 'Eşleşen oturum yok.'}${showOff}</div>`;
      return;
    }
    const lines = sorted.map((s) => {
    const info = _supStatusInfo(s.status);
    const label = de ? info.de : info.tr;
    const agentRaw = s.agent_name || s.agent_id?.slice(0, 8) || '?';
    const agentAi = typeof _supIsAiAgent === 'function' && _supIsAiAgent(s.agent_id);
    const agentName = escapeHtml(agentRaw);
    const tone = _SUP_STATUS_LABEL[s.status] ? s.status : 'offline';
    const avatar = agentAi
      ? (typeof mbAiMarkHtml === 'function' ? mbAiMarkHtml(tone === 'offline' ? 'is-on-dark' : 'is-blink is-on-dark', s.agent_id) : escapeHtml(String(agentRaw).trim().charAt(0).toUpperCase() || '?'))
      : escapeHtml(String(agentRaw).trim().charAt(0).toUpperCase() || '?');
    const withCustomer = tone === 'on_call' || tone === 'calling' || tone === 'wrapping';
    const name = escapeHtml(withCustomer ? (s.current_contact_name || '—') : '—');
    const phone = escapeHtml(withCustomer ? (s.current_contact_phone || '—') : '—');
    const camp = escapeHtml(_supCampaignName(s.campaign_id));
    const queue = escapeHtml((window._mbQueueNames || {})[s.queue_id] || '—');
    const since = typeof liveStateSinceIso === 'function' ? liveStateSinceIso(s) : (s.call_started_at || s.last_seen || '');
    const age = typeof liveAgeUnit === 'function' ? liveAgeUnit(s) : 0;
    const deep = age >= 0.55 ? ' live-tone--deep' : '';
    const dur = typeof liveClock === 'function' ? liveClock(since, de) : _supFmtDuration(since);
    const sid = escapeHtml(s.agent_id || '');
    const sinceAttr = escapeHtml(since);
    const fullAttr = escapeHtml(agentRaw);
    if (asRows) {
      return `<div class="live-line live-line--${tone}${deep}" data-live-id="${sid}" data-since="${sinceAttr}" style="--live-age:${Number(age).toFixed(3)}">
        <div class="live-line-who"><span class="live-av${agentAi ? ' is-ai' : ''}">${avatar}</span><span class="live-name" data-full="${fullAttr}">${agentName}${agentAi && typeof mbLiveAiWatchBadge === 'function' ? mbLiveAiWatchBadge(s.agent_id) : ''}</span></div>
        <div class="live-status">${label}</div>
        <div class="live-dur" data-clock>${dur}</div>
        <div class="live-line-clip">${name}</div>
        <div class="live-line-clip">${phone}</div>
        <div class="live-line-clip">${camp}</div>
        <div class="live-line-clip">${queue}</div>
        ${typeof mbLiveActionsHtml === 'function' ? mbLiveActionsHtml(s) : ''}
      </div>`;
    }
    const callInfo = `
  <div class="sup-call-info">
    <div class="sup-call-row"><span class="sup-call-lbl">${de ? 'Kontakt' : 'Müşteri'}</span><span class="sup-call-val">${name}</span></div>
    <div class="sup-call-row"><span class="sup-call-lbl">${de ? 'Nummer' : 'Numara'}</span><span class="sup-call-val">${phone}</span></div>
    <div class="sup-call-row"><span class="sup-call-lbl">${de ? 'Kampagne' : 'Kampanya'}</span><span class="sup-call-val">${camp}</span></div>
    <div class="sup-call-row"><span class="sup-call-lbl">${de ? 'Warteschlange' : 'Kuyruk'}</span><span class="sup-call-val">${queue}</span></div>
  </div>`;
    return `
<div class="sup-card sup-card--${tone}${deep}" data-live-id="${sid}" data-since="${sinceAttr}" style="--live-age:${Number(age).toFixed(3)}">
  <div class="sup-card-top">
    <div class="sup-avatar${agentAi ? ' is-ai' : ''}"${agentAi ? ` title="${de ? 'KI' : 'YZ'}"` : ''}>${avatar}</div>
    <div class="sup-agent-info">
      <div class="sup-agent-name" data-full="${fullAttr}">${agentName}${agentAi && typeof mbLiveAiWatchBadge === 'function' ? mbLiveAiWatchBadge(s.agent_id) : ''}</div>
      <span class="sup-status ${info.cls}">${label}</span>
    </div>
    <div class="sup-dur" data-clock>${dur}</div>
    ${typeof mbLiveActionsHtml === 'function' ? mbLiveActionsHtml(s) : ''}
  </div>
  ${callInfo}
</div>`;
    }).join('');
    grid.innerHTML = asRows
      ? `<div class="live-rows live-rows--act">${`<div class="live-rows-head live-rows-head--act">
          <span>${de ? 'Mitarbeiter' : 'Temsilci'}</span>
          <span>${de ? 'Status' : 'Durum'}</span>
          <span>${de ? 'Dauer' : 'Süre'}</span>
          <span>${de ? 'Kontakt' : 'Müşteri'}</span>
          <span>${de ? 'Nummer' : 'Numara'}</span>
          <span>${de ? 'Kampagne' : 'Kampanya'}</span>
          <span>${de ? 'Warteschlange' : 'Kuyruk'}</span>
          <span>${de ? 'Aktion' : 'İşlem'}</span>
        </div>`}${lines}</div>`
      : lines;
    if (typeof mbAfterLivePaint === 'function') mbAfterLivePaint(grid);
    else if (typeof mbFitLiveNames === 'function') requestAnimationFrame(() => mbFitLiveNames(grid));
  };
  if (typeof _liveFlip === 'function') _liveFlip(grid, paint);
  else paint();
  _supApplyAiFocus();
}

function _supApplyAiFocus() {
  let focus = false;
  try { focus = sessionStorage.getItem('mb_live_focus_ai') === '1'; } catch (e) {}
  if (!focus) return;
  const root = document.getElementById('page-supervisor');
  if (!root) return;
  root.classList.add('is-ai-focus');
  const prefer = root.querySelector('.sup-card--on_call .sup-avatar.is-ai, .live-line--on_call .live-av.is-ai, .sup-avatar.is-ai, .live-av.is-ai');
  const card = prefer?.closest('.sup-card, .live-line, tr.live-line');
  if (card) {
    card.classList.add('is-ai-pulse');
    try { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
  }
  setTimeout(() => {
    try { sessionStorage.removeItem('mb_live_focus_ai'); } catch (e) {}
    root.classList.remove('is-ai-focus');
  }, 12000);
}

function _supTickDurations() {
  const root = document.getElementById('page-supervisor');
  if (!root) return;
  root.querySelectorAll('[data-since]').forEach((el) => {
    if (typeof livePaintAge === 'function') livePaintAge(el);
  });
}

function _supUpdateSummary() {
  const total = _supSessions.length;
  const count = (st) => _supSessions.filter((s) => s.status === st).length;
  const onCall = count('on_call');
  const lang = _supLang();
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('sup-pill-total', total);
  set('sup-pill-oncall', onCall);
  set('sup-pill-ready', count('ready'));
  set('sup-pill-wrap', count('wrapping'));
  set('sup-pill-break', count('break'));
  set('sup-pill-online', count('online'));
  set('sup-pill-offline', count('offline'));
  const on = typeof liveFloorFilter === 'function' ? liveFloorFilter() : {};
  const mark = (id, st) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('inactive', on[st] === false);
  };
  mark('sup-filter-on_call', 'on_call');
  mark('sup-filter-ready', 'ready');
  mark('sup-filter-wrap', 'wrapping');
  mark('sup-filter-break', 'break');
  mark('sup-filter-online', 'online');
  mark('sup-filter-offline', 'offline');
  const statusEl = document.getElementById('sup-live-badge');
  if (statusEl) statusEl.textContent = lang === 'tr' ? `${onCall} aktif görüşme` : `${onCall} aktive Gespräche`;
}

async function _supLoadRows(firmQ) {
  const scope = typeof mbLiveSessionScope === 'function' ? mbLiveSessionScope() : '';
  const full = `agent_sessions?select=agent_id,agent_name,status,campaign_id,queue_id,firm_id,current_contact_id,current_contact_name,current_contact_phone,telnyx_call_control_id,call_started_at,call_start,break_start,updated_at,last_seen${scope}&order=agent_name.asc${firmQ}`;
  const plain = `agent_sessions?select=agent_id,agent_name,status,campaign_id,firm_id,current_contact_name,current_contact_phone,call_started_at,updated_at,last_seen${scope}&order=agent_name.asc${firmQ}`;
  const quick = { timeoutMs: 8000 };
  try {
    return (await sb(full, quick)) || [];
  } catch (_) {
    return (await sb(plain, quick)) || [];
  }
}

async function _supFetchSessions() {
  const grid = document.getElementById('sup-agent-grid');
  if (!currentUser?.firm_id && !(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) {
    if (grid) grid.innerHTML = `<div class="sup-empty">${_supLang() === 'de' ? 'Keine Firma ausgewählt.' : 'Firma seçilmedi.'}</div>`;
    return;
  }
  const firmQ = (typeof getFirmFilter === 'function' ? getFirmFilter('&') : '') || '';
  const firmId = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '') || currentUser?.firm_id || '';
  const wantOff = typeof liveFloorFilter === 'function' && liveFloorFilter().offline === true;
  let rows = [];
  try {
    if (typeof mbFetchLiveFloor === 'function') {
      const pack = await mbFetchLiveFloor(firmId, wantOff);
      if (pack && typeof mbApplyLiveFloorPack === 'function') {
        const sessions = mbApplyLiveFloorPack(pack);
        if (Array.isArray(sessions)) {
          rows = sessions;
          _supCampaigns = {};
          (Array.isArray(pack.camps) ? pack.camps : []).forEach((c) => {
            if (c?.id) _supCampaigns[c.id] = c.name || c.id;
          });
          window._supMetaAt = Date.now();
        }
      }
    }
    if (!rows.length && !_supSessions.length && !(typeof mbSbCongested === 'function' && mbSbCongested())) {
      rows = await _supLoadRows(firmQ);
    }
  } catch (e) {
    if (_supSessions.length) {
      try { _supRenderCards(); _supUpdateSummary(); } catch (_) {}
      return;
    }
    if (grid) grid.innerHTML = `<div class="sup-empty">${escapeHtml(e?.message || t('ui.load_failed'))}</div>`;
    return;
  }
  if (!rows.length && _supSessions.length) {
    try { _supRenderCards(); _supUpdateSummary(); } catch (_) {}
    return;
  }
  _supSessions = typeof mbWithLiveStatus === 'function' ? mbWithLiveStatus(rows) : (Array.isArray(rows) ? rows : []);
  try {
    _supRenderCards();
    _supUpdateSummary();
  } catch (e) {
    if (grid) grid.innerHTML = `<div class="sup-empty">${escapeHtml(e?.message || t('ui.load_failed'))}</div>`;
    return;
  }
}

let _supRtDebounce = null;
// agent_sessions Realtime'dan çıkarıldı: her 20 sn'lik last_seen nabzı Realtime'ı
// meşgul ediyordu (tablodaki ~72 bin güncellemenin neredeyse hepsi). Canlı ekran
// mbStartLiveWatch ile zaten yenileniyor; burada abonelik açmaya gerek yok.
async function _supStartRealtime() {}

async function _supStopRealtime() {
  if (_supRtDebounce) {
    clearTimeout(_supRtDebounce);
    _supRtDebounce = null;
  }
  if (_supRealtimeSub) {
    try {
      const client = typeof getSupabaseClient === 'function' ? await getSupabaseClient() : null;
      if (client) await client.removeChannel(_supRealtimeSub);
    } catch (_) {}
    _supRealtimeSub = null;
  }
  if (_supTickTimer) {
    clearInterval(_supTickTimer);
    _supTickTimer = null;
  }
  if (_supPollTimer) {
    clearInterval(_supPollTimer);
    _supPollTimer = null;
  }
}

async function loadSupervisorPanel() {
  const page = document.getElementById('page-supervisor');
  if (!page) return;
  const de = _supLang() === 'de';

  page.innerHTML = `
<div class="page-hdr">
  <div>
    <div class="page-title">${de ? 'Live-Ansicht' : 'Canlı ekran'}</div>
    <div class="page-sub" id="sup-live-badge">—</div>
  </div>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
    <div class="live-layout-seg" role="group" aria-label="${de ? 'Ansicht' : 'Görünüm'}">
      <button type="button" class="live-layout-btn" data-live-layout="grid" onclick="setLiveFloorLayout('grid')">${de ? 'Karten' : 'Kart'}</button>
      <button type="button" class="live-layout-btn" data-live-layout="rows" onclick="setLiveFloorLayout('rows')">${de ? 'Zeile' : 'Satır'}</button>
    </div>
    <button class="btn btn-sm" onclick="_supFetchSessions()" style="gap:6px;">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23,4 23,10 17,10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
      ${de ? 'Aktualisieren' : 'Yenile'}
    </button>
  </div>
</div>

<div class="sup-pills">
  <button type="button" class="sup-pill" onclick="toggleLiveFloorStatus('*')"><span class="sup-pill-num" id="sup-pill-total">—</span><span class="sup-pill-lbl">${de ? 'Alle' : 'Tümü'}</span></button>
  <button type="button" class="sup-pill${typeof liveFloorAiOnly === 'function' && liveFloorAiOnly() ? ' is-on' : ''}" data-live-ai-only="1" onclick="toggleLiveFloorAiOnly()"><span class="sup-pill-num">${typeof mbAiMarkHtml === 'function' ? mbAiMarkHtml('is-blink') : 'YZ'}</span><span class="sup-pill-lbl">${de ? 'Nur KI' : 'Yalnız YZ'}</span></button>
  <button type="button" class="sup-pill sup-pill--oncall" id="sup-filter-on_call" onclick="toggleLiveFloorStatus('on_call')"><span class="sup-pill-num" id="sup-pill-oncall">—</span><span class="sup-pill-lbl">${de ? 'Im Gespräch' : 'Çağrıda'}</span></button>
  <button type="button" class="sup-pill sup-pill--ready" id="sup-filter-ready" onclick="toggleLiveFloorStatus('ready')"><span class="sup-pill-num" id="sup-pill-ready">—</span><span class="sup-pill-lbl">${de ? 'Bereit' : 'Hazır'}</span></button>
  <button type="button" class="sup-pill sup-pill--wrap" id="sup-filter-wrap" onclick="toggleLiveFloorStatus('wrapping')"><span class="sup-pill-num" id="sup-pill-wrap">—</span><span class="sup-pill-lbl">${de ? 'Nacharbeit' : 'Sonuç'}</span></button>
  <button type="button" class="sup-pill sup-pill--break" id="sup-filter-break" onclick="toggleLiveFloorStatus('break')"><span class="sup-pill-num" id="sup-pill-break">—</span><span class="sup-pill-lbl">${de ? 'Pause' : 'Mola'}</span></button>
  <button type="button" class="sup-pill sup-pill--online" id="sup-filter-online" onclick="toggleLiveFloorStatus('online')"><span class="sup-pill-num" id="sup-pill-online">—</span><span class="sup-pill-lbl">${de ? 'Online' : 'Çevrimiçi'}</span></button>
  <button type="button" class="sup-pill sup-pill--offline" id="sup-filter-offline" onclick="toggleLiveFloorStatus('offline')"><span class="sup-pill-num" id="sup-pill-offline">—</span><span class="sup-pill-lbl">${de ? 'Offline' : 'Çevrimdışı'}</span></button>
</div>

<div class="sup-toolbar">
  <input class="form-input" id="sup-search" placeholder="${de ? 'Mitarbeiter, Kunde, Nummer, Kampagne' : 'Temsilci, müşteri, numara, kampanya'}" oninput="_supOnSearch(this.value)">
</div>

<div class="card sup-live-card">
  <div class="card-title">${de ? 'Wer spricht gerade' : 'Şu an kim konuşuyor'}</div>
  <div id="sup-live-board" class="sup-live-board"></div>
</div>

<div class="sup-agent-grid" id="sup-agent-grid">
  <div class="sup-empty">${de ? 'Wird geladen…' : 'Yükleniyor…'}</div>
</div>`;

  await _supFetchSessions();
  _supStartRealtime();

  if (_supTickTimer) clearInterval(_supTickTimer);
  _supTickTimer = setInterval(() => {
    _supTickDurations();
    _supUpdateSummary();
  }, 1000);
  if (_supPollTimer) clearInterval(_supPollTimer);
  _supPollTimer = null;
  if (typeof mbStartLiveWatch === 'function') mbStartLiveWatch();
}

function unloadSupervisorPanel() {
  _supStopRealtime();
}

try {
  window.loadSupervisorPanel  = loadSupervisorPanel;
  window.unloadSupervisorPanel = unloadSupervisorPanel;
  window._supFetchSessions    = _supFetchSessions;
  window._supOnSearch         = _supOnSearch;
} catch (_) {}
