// Canlı satır: dinle, fısılda, katıl, çağrıyı göster.
function mbSupervisorHeader(call) {
  const lists = [call?.options?.customHeaders, call?.customHeaders, call?.params?.customHeaders];
  for (let i = 0; i < lists.length; i++) {
    const list = lists[i];
    if (!Array.isArray(list)) continue;
    const hit = list.find((h) => String(h?.name || '').toLowerCase().replace(/_/g, '-') === 'x-mb-supervisor');
    if (hit) return String(hit.value || '');
  }
  return '';
}

function mbLiveAgentId(session) {
  return String(session?.agent_id || '').replace(/[^0-9a-f-]/gi, '');
}

function mbFindLiveSession(agentId) {
  const id = String(agentId || '');
  const lists = [];
  if (typeof _dashLiveCache !== 'undefined') lists.push(_dashLiveCache);
  if (typeof _supSessions !== 'undefined') lists.push(_supSessions);
  for (let i = 0; i < lists.length; i++) {
    const hit = (lists[i] || []).find((s) => String(s.agent_id) === id);
    if (hit) return hit;
  }
  return { agent_id: id, status: '' };
}

function mbLiveActionsHtml(session) {
  const aid = mbLiveAgentId(session);
  if (!aid) return '';
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const title = de ? 'Aktionen' : 'İşlemler';
  return `<div class="live-actions"><button type="button" class="live-more" title="${title}" aria-label="${title}" onclick="mbToggleLiveMenu(event,'${aid}')"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/></svg></button></div>`;
}

function mbCloseLiveMenu() {
  const menu = document.getElementById('mb-live-menu');
  if (menu) menu.remove();
  document.querySelectorAll('.live-more.is-on').forEach((btn) => btn.classList.remove('is-on'));
}

function mbBindLiveMenu() {
  if (window._mbLiveMenuBound) return;
  window._mbLiveMenuBound = true;
  document.addEventListener('click', (ev) => {
    const menu = document.getElementById('mb-live-menu');
    if (!menu) return;
    if (menu.contains(ev.target) || ev.target.closest?.('.live-more')) return;
    mbCloseLiveMenu();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') mbCloseLiveMenu();
  });
  window.addEventListener('resize', mbCloseLiveMenu);
  window.addEventListener('scroll', mbCloseLiveMenu, true);
}

function mbToggleLiveMenu(ev, agentId) {
  if (ev) { ev.preventDefault(); ev.stopPropagation(); }
  mbBindLiveMenu();
  const btn = ev?.currentTarget;
  const open = document.getElementById('mb-live-menu');
  const same = open && open.dataset.agent === String(agentId || '');
  mbCloseLiveMenu();
  if (same || !btn) return;
  const session = mbFindLiveSession(agentId);
  const aid = mbLiveAgentId(session);
  if (!aid) return;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const say = (tr, ger) => (de ? ger : tr);
  const live = session.status === 'on_call' || session.status === 'calling';
  const self = currentUser?.id && aid === String(currentUser.id);
  const item = (label, title, code) =>
    `<button type="button" title="${title}" onclick="${code} mbCloseLiveMenu()">${label}</button>`;
  const coach = (live && !self) ? `
    ${item(say('Dinle', 'Hören'), say('Çağrıyı dinle', 'Anruf mithören'), `mbCoachCall('${aid}','monitor');`)}
    ${item(say('Fısılda', 'Flüstern'), say('Yalnız temsilci duyar', 'Nur der Mitarbeiter hört'), `mbCoachCall('${aid}','whisper');`)}
    ${item(say('Katıl', 'Beitreten'), say('Çağrıya katıl', 'Anruf beitreten'), `mbCoachCall('${aid}','barge');`)}
    ${item(say('Göster', 'Zeigen'), say('Çağrıyı göster', 'Anruf zeigen'), `mbShowLiveCall('${aid}');`)}
    ${window._mbCoachCall && window._mbCoachCall.__mbSpyAgent === aid ? item(say('Dinlemeyi bitir', 'Mithören beenden'), say('Dinleme hattını kapat', 'Mithören beenden'), 'mbCoachStop();') : ''}
    <div class="live-menu-gap"></div>` : '';
  const isAi = typeof _supIsAiAgent === 'function' && _supIsAiAgent(aid);
  const watched = mbLiveAiWatchGet(aid);
  const aiBits = isAi ? `
    ${item(watched ? say('İzlemeyi kaldır', 'Beobachtung beenden') : say('İzleniyor işaretle', 'Als beobachtet markieren'), say('YZ hattını işaretle', 'KI-Leitung markieren'), `mbLiveAiWatchToggle('${aid}');`)}
    ${item(say('Not ekle', 'Notiz hinzufügen'), say('YZ için kısa not', 'Kurze Notiz zur KI'), `mbLiveAiWatchNote('${aid}');`)}
    <div class="live-menu-gap"></div>` : '';
  const menu = document.createElement('div');
  menu.id = 'mb-live-menu';
  menu.className = 'live-menu';
  menu.dataset.agent = aid;
  menu.innerHTML = `${coach}${aiBits}
    ${item(say('Hazır', 'Bereit'), say('Hazır yap', 'Bereit setzen'), `remoteChangeAgentStatus('${aid}','ready');`)}
    ${item(say('Mola', 'Pause'), say('Molaya al', 'Pause setzen'), `remoteChangeAgentStatus('${aid}','break');`)}
    ${item(say('Çıkış', 'Abmelden'), say('Oturumu kapat', 'Sitzung beenden'), `remoteChangeAgentStatus('${aid}','offline');`)}`;
  document.body.appendChild(menu);
  const rect = btn.getBoundingClientRect();
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  let left = rect.right - width;
  let top = rect.bottom + 6;
  if (left < 8) left = 8;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  btn.classList.add('is-on');
}

function mbPublishLiveLeg(row) {
  if (!row || typeof updateSessionInDB !== 'function') return;
  const call = row.call;
  if (call && (mbSupervisorHeader(call) || call.__mbSupervisor)) return;
  const contact = row.contact || (typeof currentContact !== 'undefined' ? currentContact : null);
  const ids = call?.telnyxIDs || {};
  const ccid = String(ids.telnyxCallControlId || '');
  const name = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ') || null;
  const extra = {
    current_contact_name: name,
    current_contact_phone: contact?.phone || null,
    call_started_at: new Date().toISOString(),
  };
  if (contact?.id) extra.current_contact_id = contact.id;
  const sipKey = String(call?.sipCallId || call?.__mbSip?.request?.call_id || call?.__mbSip?._request?.call_id || '').trim();
  if (ccid && !ccid.startsWith('sim-')) extra.telnyx_call_control_id = ccid;
  else if (sipKey) extra.telnyx_call_control_id = `sip:${sipKey}`;
  updateSessionInDB('on_call', extra);
  if (!extra.telnyx_call_control_id && call && !call.__mbPublishTimer) {
    let tries = 0;
    const tick = () => {
      tries += 1;
      const again = String(call?.telnyxIDs?.telnyxCallControlId || '');
      if (again) {
        call.__mbPublishTimer = null;
        updateSessionInDB('on_call', { telnyx_call_control_id: again });
        return;
      }
      if (tries < 4) call.__mbPublishTimer = setTimeout(tick, 1200);
      else call.__mbPublishTimer = null;
    };
    call.__mbPublishTimer = setTimeout(tick, 1200);
  }
}

async function mbShowLiveCall(agentId) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const rows = await sb(`agent_sessions?agent_id=eq.${agentId}&select=current_contact_id,current_contact_name,current_contact_phone,agent_name&limit=1`).catch(() => []);
  const s = rows?.[0];
  if (!s?.current_contact_id && !s?.current_contact_phone) {
    toast(de ? 'Kein offenes Gespräch' : 'Bu temsilcinin açık görüşmesi yok', 'warn');
    return;
  }
  let contact = null;
  if (s.current_contact_id) {
    const list = await sb(`contacts?id=eq.${s.current_contact_id}&select=*&limit=1`).catch(() => []);
    contact = list?.[0] || null;
  }
  if (!contact) {
    contact = {
      phone: s.current_contact_phone || '',
      first_name: s.current_contact_name || '',
      last_name: '',
    };
  }
  if (typeof navigate === 'function') navigate('dialer');
  if (typeof showCustomerCard === 'function') showCustomerCard(contact);
  toast(de ? `Anruf von ${s.agent_name || 'Mitarbeiter'} · nur ansehen` : `${s.agent_name || 'Temsilci'} görüşmesi · yalnız izleme`, 'ok', 3200);
}

async function mbCoachCall(agentId, role) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const allowed = role === 'monitor' || role === 'whisper' || role === 'barge';
  if (!allowed || !agentId || String(agentId) === String(currentUser?.id || '')) return;
  const rows = await sb(`agent_sessions?agent_id=eq.${agentId}&select=agent_name,firm_id,campaign_id,status,telnyx_call_control_id&limit=1`).catch(() => []);
  const s = rows?.[0];
  if (!s || (s.status !== 'on_call' && s.status !== 'calling')) {
    toast(de ? 'Kein offenes Gespräch' : 'Açık görüşme yok', 'warn');
    return;
  }
  const sipLine = (typeof mbIsSipVoice === 'function' && mbIsSipVoice()) || !!window.__mbServerAmd;
  if (sipLine) {
    await mbSpyCall(agentId, role);
    return;
  }
  if (!s.telnyx_call_control_id) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    const again = await sb(`agent_sessions?agent_id=eq.${agentId}&select=telnyx_call_control_id&limit=1`).catch(() => []);
    if (again?.[0]?.telnyx_call_control_id) s.telnyx_call_control_id = again[0].telnyx_call_control_id;
  }
  if (!s.telnyx_call_control_id || String(s.telnyx_call_control_id).startsWith('sip:')) {
    if (window.__mbServerAmd) {
      await mbSpyCall(agentId, role);
      return;
    }
    toast(de ? 'Die Leitung dieses Anrufs ist noch nicht bereit' : 'Bu çağrının hat kimliği henüz yok', 'warn');
    return;
  }
  if (window._mbCoachCall) {
    try { window._mbCoachCall.hangup(); } catch (e) {}
    window._mbCoachCall = null;
  }
  window._mbCoachExpect = { role, until: Date.now() + 20000 };
  const label = role === 'monitor' ? (de ? 'Hören' : 'Dinle') : role === 'whisper' ? (de ? 'Flüstern' : 'Fısılda') : (de ? 'Beitreten' : 'Katıl');
  toast(de ? `${label} wird verbunden…` : `${label} bağlanıyor…`, 'ok', 2200);
  let out = null;
  try {
    const res = await fetch(`${SB_URL}/functions/v1/sip-amd`, {
      method: 'POST',
      headers: { ...mbAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'coach', agent_id: agentId, role }),
    });
    out = await res.json().catch(() => null);
  } catch (e) {
    window._mbCoachExpect = null;
    toast(de ? 'Leitung nicht erreichbar' : 'Hat servisine ulaşılamadı', 'err');
    return;
  }
  if (out?.ok) return;
  if (String(out?.error || '') === 'call' && window.__mbServerAmd) {
    await mbSpyCall(agentId, role);
    return;
  }
  window._mbCoachExpect = null;
  const err = String(out?.error || '');
  if (err === 'line') {
    toast(de ? 'Die Leitungseinstellung der Firma ist unvollständig' : 'Firma hat ayarı eksik', 'warn');
  } else if (err === 'did') {
    toast(de ? 'Die Kampagne hat keine Leitung' : 'Kampanyanın hattı yok', 'warn');
  } else {
    const detail = String(out?.detail || '');
    toast((de ? 'Beitritt fehlgeschlagen' : 'Katılım olmadı') + (detail ? `: ${detail}` : ''), 'err', 4200);
  }
}

function mbCoachLabel(role) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  if (role === 'whisper') return de ? 'Flüstern' : 'Fısıltı';
  if (role === 'barge') return de ? 'Beigetreten' : 'Katıldın';
  return de ? 'Sie hören mit' : 'Dinliyorsun';
}

// Asterisk ChanSpy: yöneticinin kendi hattı çalar; açık dinlemede mod tuşla değişir (4 dinle, 5 fısılda, 6 katıl).
async function mbSpyCall(agentId, role) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const cur = window._mbCoachCall;
  if (cur?.__mbSip && cur.__mbSpyAgent === String(agentId) && cur.state === 'active') {
    const key = role === 'whisper' ? '5' : role === 'barge' ? '6' : '4';
    try { cur.__mbSip.sendDTMF(key, { duration: 120 }); } catch (e) {}
    cur.__mbSupervisorRole = role;
    toast(mbCoachLabel(role), 'ok', 2200);
    return;
  }
  if (cur) {
    try { cur.hangup(); } catch (e) {}
    window._mbCoachCall = null;
  }
  const ownExt = String(currentUser?.sip_extension || '').trim();
  const ownPass = String(currentUser?.sip_secret || '').trim();
  if (ownExt && ownPass && String(window.__mbSipExtUser || '') !== ownExt && typeof mbSipConnect === 'function') {
    window.__mbSipExtUser = ownExt;
    window.__mbSipExtPass = ownPass;
    window.__mbSipRegister = true;
    mbSipConnect();
    const until = Date.now() + 4000;
    while (Date.now() < until && !(typeof telnyxReady !== 'undefined' && telnyxReady && String(window.__mbSipExtUser || '') === ownExt)) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  if (typeof telnyxReady !== 'undefined' && !telnyxReady) {
    toast(de ? 'Ihre Leitung ist nicht verbunden' : 'Önce kendi hattını bağla', 'warn');
    return;
  }
  window._mbCoachExpect = { role, agentId: String(agentId), until: Date.now() + 30000 };
  toast(de ? 'Mithören wird geöffnet…' : 'Dinleme açılıyor…', 'ok', 20000);
  let out = null;
  try {
    out = await mbAmdEdge('spy', { agent_id: agentId, role, my_ext: String(window.__mbSipExtUser || ownExt || '') }, 26000);
  } catch (e) {
    out = { error: String(e?.message || 'ami') };
  }
  if (out?.ok) {
    if (window._mbSpyTimer) clearTimeout(window._mbSpyTimer);
    window._mbSpyTimer = setTimeout(() => {
      const live = window._mbCoachCall;
      const up = live && (live.state === 'active' || live.state === 'held');
      if (up) return;
      window._mbCoachExpect = null;
      if (live) { try { live.hangup(); } catch (e) {} }
      window._mbCoachCall = null;
      toast(de ? 'Mithören kam nicht zustande. Ist Ihre Leitung verbunden?' : 'Dinleme bağlanamadı. Kendi hattın açık mı?', 'err', 5000);
    }, 8000);
    return;
  }
  window._mbCoachExpect = null;
  const err = String(out?.error || '');
  const detail = String(out?.detail || '').trim();
  const msg = {
    idle: de ? 'Mitarbeiter ist gerade nicht im Gespräch' : 'Temsilci şu an görüşmede değil',
    agent_ext: de ? 'Mitarbeiter hat keine Durchwahl' : 'Temsilcinin dahili hattı yok',
    my_ext: de ? 'Sie haben keine eigene Durchwahl' : 'Senin dahili hattın yok',
    my_offline: de ? 'Ihre Leitung ist nicht registriert. Laden Sie die Seite neu und warten Sie, bis die Leitung bereit ist.' : 'Kendi hattın santralde kayıtlı değil. Sayfayı yenile, hat hazır yazısını bekle.',
    no_answer: de ? 'Ihre Leitung hat nicht geklingelt. Laden Sie die Seite neu, warten Sie, bis die Leitung bereit ist, und tippen Sie dann erneut auf Hören.' : 'Hat çalmadı. Sayfayı yenile, hat hazır yazısını bekle, sonra tekrar Dinle.',
    role: de ? 'Keine Berechtigung' : 'Bu işlem için yetkin yok',
    session: de ? 'Mitarbeiter nicht gefunden' : 'Temsilci bulunamadı',
  }[err];
  const fallback = de ? 'Mithören fehlgeschlagen' : 'Dinleme başlatılamadı';
  toast((msg || fallback) + (detail && !msg ? `: ${detail}` : ''), msg ? 'warn' : 'err', 5000);
}

function mbTakeSpyCall(session, role) {
  const expect = window._mbCoachExpect && Date.now() < window._mbCoachExpect.until ? window._mbCoachExpect : null;
  if (!expect || typeof mbWrapSipSession !== 'function') {
    try { session.terminate(); } catch (e) {}
    return;
  }
  window._mbCoachExpect = null;
  const call = mbWrapSipSession(session, 'inbound', '');
  call.__mbSupervisor = true;
  call.__mbSupervisorRole = ['monitor', 'whisper', 'barge'].includes(role) ? role : expect.role;
  call.__mbSpyAgent = expect.agentId;
  window._mbCoachCall = call;
  if (typeof mbFastIce === 'function') mbFastIce(session, 'spy');
  call.answer();
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  if (typeof toast === 'function') toast(de ? 'Leitung ist offen, Ton kommt…' : 'Hat açıldı, ses geliyor…', 'ok', 4000);
}

function mbCoachStop() {
  const cur = window._mbCoachCall;
  window._mbCoachCall = null;
  window._mbCoachExpect = null;
  if (cur) {
    try { cur.hangup(); } catch (e) {}
  }
}

function mbLiveAiWatchMap() {
  try {
    const raw = sessionStorage.getItem('mb_live_ai_watch');
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function mbLiveAiWatchSave(map) {
  try { sessionStorage.setItem('mb_live_ai_watch', JSON.stringify(map || {})); } catch (e) {}
}

function mbLiveAiWatchGet(agentId) {
  const id = String(agentId || '');
  if (!id) return null;
  return mbLiveAiWatchMap()[id] || null;
}

function mbLiveAiWatchToggle(agentId) {
  const id = String(agentId || '');
  if (!id) return;
  const map = mbLiveAiWatchMap();
  if (map[id]) delete map[id];
  else {
    map[id] = {
      at: Date.now(),
      by: currentUser?.name || currentUser?.id || '',
      note: '',
    };
  }
  mbLiveAiWatchSave(map);
  if (typeof _supRenderCards === 'function') _supRenderCards();
  if (typeof _paintDashLive === 'function') _paintDashLive();
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  if (typeof toast === 'function') {
    toast(map[id]
      ? (de ? 'Als beobachtet markiert' : 'İzleniyor olarak işaretlendi')
      : (de ? 'Beobachtung entfernt' : 'İzleme kaldırıldı'), 'ok');
  }
}

async function mbLiveAiWatchNote(agentId) {
  const id = String(agentId || '');
  if (!id) return;
  const map = mbLiveAiWatchMap();
  const prev = map[id]?.note || '';
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const next = await mbPrompt(de ? 'Notiz zur KI-Leitung' : 'YZ hattı için not', prev);
  if (next == null) return;
  map[id] = {
    at: Date.now(),
    by: currentUser?.name || currentUser?.id || '',
    note: String(next).trim().slice(0, 200),
  };
  mbLiveAiWatchSave(map);
  if (typeof _supRenderCards === 'function') _supRenderCards();
  if (typeof _paintDashLive === 'function') _paintDashLive();
  if (typeof toast === 'function') toast(de ? 'Notiz gespeichert' : 'Not kaydedildi', 'ok');
}

function mbLiveAiWatchBadge(agentId) {
  const w = mbLiveAiWatchGet(agentId);
  if (!w) return '';
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const tip = w.note
    ? (typeof escapeHtml === 'function' ? escapeHtml(w.note) : String(w.note).replace(/"/g, '&quot;'))
    : (de ? 'Beobachtet' : 'İzleniyor');
  const lab = de ? 'KI' : 'YZ';
  return `<span class="live-ai-watch" title="${tip}">${lab}</span>`;
}
