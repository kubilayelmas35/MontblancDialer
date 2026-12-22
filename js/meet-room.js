function meetSay(tr, de) {
  return (typeof currentLang !== 'undefined' && currentLang === 'de') ? de : tr;
}

function meetEsc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

let _meet = { api: null, room: null, allowed: false, invites: [], people: [], firms: [], pop: false };
const MEET_DOMAIN = 'jitsi.riot.im';
const MEET_POP_KEY = 'mb_meet_pop_box';

function meetSecret() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return `callin-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function meetMarkLive() {
  const on = !!_meet.api;
  document.getElementById('nav-toplanti-btn')?.classList.toggle('dialer-calling', on);
}

function meetBox() {
  const anchor = document.getElementById('meet-anchor');
  if (!anchor) return;
  if (!_meet.api) {
    anchor.hidden = true;
    return;
  }
  anchor.hidden = false;
  const onPage = !!document.getElementById('page-toplanti')?.classList.contains('active');
  const pop = _meet.pop || !onPage;
  anchor.classList.toggle('is-pop', pop);
  const bar = document.getElementById('meet-pop-bar');
  if (bar) bar.hidden = !pop;
  if (pop) {
    meetPopPaint(anchor, meetPopRead());
    return;
  }
  anchor.style.opacity = '1';
  const stage = document.querySelector('#page-toplanti .meet-stage');
  const rect = stage?.getBoundingClientRect();
  anchor.style.right = 'auto';
  anchor.style.bottom = 'auto';
  if (!rect || rect.width < 20 || rect.height < 20) return;
  anchor.style.top = `${rect.top}px`;
  anchor.style.left = `${rect.left}px`;
  anchor.style.width = `${rect.width}px`;
  anchor.style.height = `${rect.height}px`;
}

function meetWatchBox() {
  if (_meet.boxWatch) return;
  const stage = document.querySelector('#page-toplanti .meet-stage');
  if (stage && window.ResizeObserver) {
    _meet.boxWatch = new ResizeObserver(() => meetBox());
    _meet.boxWatch.observe(stage);
  }
  window.addEventListener('resize', meetBox);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && _meet.api) meetBox();
  });
}

function meetUnpark() {
  _meet.pop = false;
  meetBox();
  const lobby = document.getElementById('meet-lobby');
  if (lobby && _meet.api) lobby.hidden = true;
}

function meetPark() {
  if (!_meet.api) return false;
  _meet.pop = true;
  const title = document.getElementById('meet-pop-title');
  if (title) title.textContent = _meet.room?.title || meetSay('Toplantı', 'Besprechung');
  meetBox();
  const lobby = document.getElementById('meet-lobby');
  if (lobby) {
    lobby.hidden = false;
    lobby.innerHTML = `<div class="meet-lobby-card"><h2>${meetEsc(meetSay('Küçük pencerede', 'Im kleinen Fenster'))}</h2><p>${meetEsc(meetSay('Aynı toplantı sürüyor. Yeniden katılma.', 'Dieselbe Besprechung läuft. Nicht neu beitreten.'))}</p><button type="button" class="btn btn-primary" onclick="meetGrow()">${meetEsc(meetSay('Büyüt', 'Vergrößern'))}</button></div>`;
  }
  meetMarkLive();
  return true;
}

function meetGrow() {
  meetUnpark();
  if (!document.getElementById('page-toplanti')?.classList.contains('active') && typeof navigate === 'function') navigate('toplanti');
}

function meetPopToggle() {
  if (_meet.pop) meetGrow();
  else meetPark();
}

function meetPopRead() {
  const base = { x: null, y: null, w: 380, h: 248, o: 1 };
  try {
    const raw = JSON.parse(localStorage.getItem(MEET_POP_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return base;
    const x = Number(raw.x);
    const y = Number(raw.y);
    const w = Number(raw.w);
    const h = Number(raw.h);
    const o = Number(raw.o);
    return {
      x: Number.isFinite(x) ? x : null,
      y: Number.isFinite(y) ? y : null,
      w: Number.isFinite(w) ? w : 380,
      h: Number.isFinite(h) ? h : 248,
      o: Number.isFinite(o) ? o : 1,
    };
  } catch (e) {
    return base;
  }
}

function meetPopClamp(box) {
  const maxW = Math.max(240, window.innerWidth - 16);
  const maxH = Math.max(170, window.innerHeight - 16);
  const w = Math.round(Math.min(Math.max(box.w || 380, 240), maxW));
  const h = Math.round(Math.min(Math.max(box.h || 248, 170), maxH));
  const o = Math.min(Math.max(box.o ?? 1, 0.35), 1);
  let x = box.x;
  let y = box.y;
  if (x != null) x = Math.round(Math.min(Math.max(x, 8), Math.max(8, window.innerWidth - w - 8)));
  if (y != null) y = Math.round(Math.min(Math.max(y, 8), Math.max(8, window.innerHeight - h - 8)));
  return { x, y, w, h, o };
}

function meetPopPaint(anchor, box) {
  const next = meetPopClamp(box);
  anchor.style.width = `${next.w}px`;
  anchor.style.height = `${next.h}px`;
  anchor.style.opacity = String(next.o);
  if (next.x == null || next.y == null) {
    anchor.style.top = 'auto';
    anchor.style.left = 'auto';
    anchor.style.right = '18px';
    anchor.style.bottom = '18px';
  } else {
    anchor.style.right = 'auto';
    anchor.style.bottom = 'auto';
    anchor.style.left = `${next.x}px`;
    anchor.style.top = `${next.y}px`;
  }
  const fade = document.getElementById('meet-pop-fade');
  if (fade && document.activeElement !== fade) fade.value = String(Math.round(next.o * 100));
  return next;
}

function meetPopWrite(box) {
  const next = meetPopClamp({ ...meetPopRead(), ...box });
  try { localStorage.setItem(MEET_POP_KEY, JSON.stringify(next)); } catch (e) {}
  return next;
}

function meetPopTrack(ev, onMove) {
  const pointer = ev.pointerId;
  try { ev.currentTarget.setPointerCapture(pointer); } catch (e) {}
  let last = null;
  const move = (e) => {
    if (e.pointerId !== pointer) return;
    const patch = onMove(e);
    if (!patch) return;
    last = patch;
    const anchor = document.getElementById('meet-anchor');
    if (anchor) meetPopPaint(anchor, { ...meetPopRead(), ...patch });
  };
  const up = (e) => {
    if (e.pointerId !== pointer) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    if (last) meetPopWrite(last);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function meetPopDrag(ev) {
  if (ev.button != null && ev.button !== 0) return;
  if (ev.target.closest('button, input, .meet-pop-resize')) return;
  const anchor = document.getElementById('meet-anchor');
  if (!anchor?.classList.contains('is-pop')) return;
  ev.preventDefault();
  const rect = anchor.getBoundingClientRect();
  const dx = ev.clientX - rect.left;
  const dy = ev.clientY - rect.top;
  meetPopTrack(ev, (e) => ({ x: e.clientX - dx, y: e.clientY - dy }));
}

function meetPopResize(ev) {
  if (ev.button != null && ev.button !== 0) return;
  const anchor = document.getElementById('meet-anchor');
  if (!anchor?.classList.contains('is-pop')) return;
  ev.preventDefault();
  ev.stopPropagation();
  const rect = anchor.getBoundingClientRect();
  const sx = ev.clientX;
  const sy = ev.clientY;
  meetPopTrack(ev, (e) => ({
    x: rect.left,
    y: rect.top,
    w: rect.width + (e.clientX - sx),
    h: rect.height + (e.clientY - sy),
  }));
}

function meetPopFade(value) {
  const anchor = document.getElementById('meet-anchor');
  const next = meetPopWrite({ o: Number(value) / 100 });
  if (anchor?.classList.contains('is-pop')) meetPopPaint(anchor, next);
}

async function meetCopyGuestLink() {
  if (!meetHost() || !_meet.room?.secret) return;
  const url = `https://${MEET_DOMAIN}/${_meet.room.secret}`;
  try {
    await navigator.clipboard.writeText(url);
    if (typeof toast === 'function') toast(meetSay('Link kopyalandı. Üye olmayan kişi bu adresten girer.', 'Link kopiert. Personen ohne Konto treten über diesen Link bei.'), 'ok');
  } catch (e) {
    await mbPrompt(meetSay('Dışarı linki', 'Gastlink'), url);
  }
}

async function meetHangup() {
  const was = !!_meet.api;
  const roomId = _meet.room?.id;
  const host = was && meetHost();
  _meet.pop = false;
  const api = _meet.api;
  _meet.api = null;
  _meet.people = [];
  if (was) _meet.invites = [];
  try { api?.dispose(); } catch (e) {}
  const slot = document.getElementById('meet-anchor-slot');
  if (slot) slot.replaceChildren();
  meetBox();
  meetMarkLive();
  if (host && roomId && typeof sb === 'function') {
    await sb(`meet_invites?room_id=eq.${roomId}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
  }
  if (roomId && String(_meet.room?.id || '') !== String(roomId)) return;
  if (was) {
    meetPaint();
    if (host) meetSearchUsers();
  } else meetPaintPeople();
}

function meetLoadApi() {
  if (window.JitsiMeetExternalAPI && window._meetApiDomain === MEET_DOMAIN) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://${MEET_DOMAIN}/external_api.js`;
    script.async = true;
    script.onload = () => {
      window._meetApiDomain = MEET_DOMAIN;
      resolve();
    };
    script.onerror = () => reject(new Error('meet'));
    document.head.appendChild(script);
  });
}

function meetHost() {
  return (typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin())
    && (
      (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())
      || String(currentUser?.firm_id || '') === String(_meet.room?.firm_id || '')
    );
}

function meetCanCreate(firmId) {
  if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) return true;
  return typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin() && String(currentUser?.firm_id || '') === String(firmId || '');
}

async function meetEnsureRoom(firmId, title) {
  const rows = await sb(`meet_rooms?firm_id=eq.${firmId}&select=id,firm_id,title,secret&limit=1`).catch(() => []);
  if (rows?.[0]) return rows[0];
  if (!meetCanCreate(firmId)) return null;
  const body = {
    firm_id: firmId,
    title: title || meetSay('Toplantı', 'Besprechung'),
    secret: meetSecret(),
    created_by: currentUser?.id || null,
  };
  try {
    const made = await sb('meet_rooms', { method: 'POST', prefer: 'return=representation', body: JSON.stringify(body) });
    return Array.isArray(made) ? made[0] : made;
  } catch (e) {
    const again = await sb(`meet_rooms?firm_id=eq.${firmId}&select=id,firm_id,title,secret&limit=1`).catch(() => []);
    return again?.[0] || null;
  }
}

async function meetAllowed(room) {
  if (!room) return false;
  if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) return true;
  if (typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin() && String(currentUser?.firm_id || '') === String(room.firm_id)) return true;
  const rows = await sb(`meet_invites?room_id=eq.${room.id}&user_id=eq.${currentUser.id}&select=user_id&limit=1`).catch(() => []);
  return !!rows?.length;
}

async function meetLoadInvites() {
  if (!_meet.room || !meetHost()) { _meet.invites = []; return; }
  const rows = await sb(`meet_invites?room_id=eq.${_meet.room.id}&select=user_id,users(name,role)&order=created_at.asc`).catch(() => []);
  _meet.invites = rows || [];
}

function meetPaintPeople() {
  const leave = document.getElementById('meet-leave-btn');
  if (leave) leave.hidden = !_meet.api;
  const host = document.getElementById('meet-live');
  if (!host) return;
  if (!_meet.api) {
    host.innerHTML = `<div class="meet-empty">${meetEsc(meetSay('Henüz katılmadın', 'Sie sind noch nicht beigetreten'))}</div>`;
    return;
  }
  const rows = _meet.people.length
    ? _meet.people.map((name) => `<div class="meet-person"><b>${meetEsc(name)}</b></div>`).join('')
    : `<div class="meet-empty">${meetEsc(meetSay('Bağlanıyor', 'Wird verbunden…'))}</div>`;
  host.innerHTML = rows;
}

function meetPaint() {
  const lobby = document.getElementById('meet-lobby');
  const title = document.getElementById('meet-title');
  const sub = document.getElementById('meet-sub');
  const side = document.getElementById('meet-invites');
  const inviteBox = document.getElementById('meet-invite-box');
  if (title) title.textContent = meetSay('Toplantı', 'Besprechung');
  if (sub) {
    const roomName = String(_meet.room?.title || '').trim();
    const state = _meet.allowed
      ? meetSay('Kamera ve mikrofon bu odada kalır', 'Kamera und Mikrofon bleiben in diesem Raum')
      : meetSay('Bu odaya davet edilmedin', 'Sie sind nicht in diesen Raum eingeladen');
    sub.textContent = roomName ? `${roomName} · ${state}` : state;
  }
  if (lobby) {
    lobby.hidden = !!_meet.api;
    lobby.innerHTML = _meet.allowed
      ? `<div class="meet-lobby-card"><h2>${meetEsc(_meet.room?.title || '')}</h2><p>${meetEsc(meetSay('Mikrofonda başlarsın. İstediğin an kapatabilirsin.', 'Sie starten mit Mikrofon. Sie können es jederzeit ausschalten.'))}</p><button type="button" class="btn btn-primary" onclick="meetJoin()">${meetEsc(meetSay('Odaya katıl', 'Raum betreten'))}</button></div>`
      : `<div class="meet-lobby-card"><h2>${meetEsc(meetSay('Kapalı oda', 'Geschlossener Raum'))}</h2><p>${meetEsc(meetSay('Yöneticin seni davet edince buradan girersin.', 'Sie können beitreten, sobald die Leitung Sie einlädt.'))}</p></div>`;
  }
  if (inviteBox) inviteBox.hidden = !meetHost();
  if (side) {
    const guests = _meet.invites.filter((row) => row.users?.role !== 'ai');
    if (!meetHost()) {
      side.innerHTML = `<div class="meet-empty">${meetEsc(_meet.allowed ? meetSay('Yöneticin seni bu odaya aldı', 'Die Leitung hat Sie in diesen Raum geholt') : meetSay('Davet bekleniyor', 'Warten auf Einladung'))}</div>`;
    } else if (!guests.length) {
      side.innerHTML = `<div class="meet-empty">${meetEsc(meetSay('Davetli yok', 'Keine Eingeladenen'))}</div>`;
    } else {
      side.innerHTML = guests.map((row) => {
        const name = row.users?.name || row.user_id;
        const kick = meetHost()
          ? `<button type="button" class="btn btn-ghost btn-sm" onclick="meetUninvite('${meetEsc(row.user_id)}')">${meetEsc(meetSay('Çıkar', 'Entfernen'))}</button>`
          : '';
        return `<div class="meet-person"><b>${meetEsc(name)}</b>${kick}</div>`;
      }).join('');
    }
  }
  meetPaintPeople();
}

async function meetJoin() {
  if (!_meet.allowed || !_meet.room?.secret || _meet.api) return;
  const slot = document.getElementById('meet-anchor-slot');
  const lobby = document.getElementById('meet-lobby');
  if (!slot) return;
  try {
    await meetLoadApi();
  } catch (e) {
    if (typeof toast === 'function') toast(meetSay('Toplantı motoru açılmadı', 'Besprechungsdienst startet nicht'), 'err');
    return;
  }
  slot.replaceChildren();
  _meet.pop = false;
  if (lobby) lobby.hidden = true;
  const name = String(currentUser?.name || meetSay('Katılımcı', 'Teilnehmer'));
  _meet.people = [name];
  meetPaintPeople();
  const api = new window.JitsiMeetExternalAPI(MEET_DOMAIN, {
    roomName: _meet.room.secret,
    parentNode: slot,
    width: '100%',
    height: '100%',
    userInfo: { displayName: name },
    configOverwrite: {
      prejoinPageEnabled: false,
      startWithAudioMuted: false,
      startWithVideoMuted: false,
      startWithTileView: false,
      disableTileEnlargement: false,
      disableDeepLinking: true,
      subject: _meet.room.title || 'callin',
      defaultLanguage: (typeof currentLang !== 'undefined' && currentLang === 'de') ? 'de' : 'tr',
      toolbarButtons: ['microphone', 'camera', 'desktop', 'select-background', 'chat', 'raisehand', 'tileview', 'fullscreen', 'hangup'],
    },
    interfaceConfigOverwrite: {
      DEFAULT_BACKGROUND: '#111827',
      SHOW_JITSI_WATERMARK: false,
      SHOW_WATERMARK_FOR_GUESTS: false,
      SHOW_BRAND_WATERMARK: false,
      SHOW_POWERED_BY: false,
      MOBILE_APP_PROMO: false,
      TOOLBAR_BUTTONS: ['microphone', 'camera', 'desktop', 'select-background', 'chat', 'raisehand', 'tileview', 'fullscreen', 'hangup'],
    },
  });
  _meet.api = api;
  meetWatchBox();
  meetBox();
  requestAnimationFrame(meetBox);
  meetMarkLive();
  const remember = (who) => {
    const label = String(who?.displayName || who?.formattedDisplayName || '').trim();
    if (!label || _meet.people.includes(label)) return;
    _meet.people.push(label);
    meetPaintPeople();
  };
  api.addListener('videoConferenceJoined', (who) => remember(who));
  api.addListener('participantJoined', (who) => remember(who));
  api.addListener('participantLeft', (who) => {
    const label = String(who?.displayName || '').trim();
    _meet.people = _meet.people.filter((item) => item !== label);
    meetPaintPeople();
  });
  api.addListener('readyToClose', () => meetHangup());
}

async function meetSearchUsers() {
  const q = document.getElementById('meet-user-q')?.value.trim() || '';
  const list = document.getElementById('meet-user-list');
  if (!list || !_meet.room) return;
  const firm = _meet.room.firm_id;
  const superUser = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin();
  let path = 'users?select=id,name,role,firm_id&is_active=eq.true&role=neq.ai&order=name.asc&limit=200';
  if (superUser && q) path += `&name=ilike.*${encodeURIComponent(q)}*`;
  else path += `&firm_id=eq.${firm}`;
  if (!superUser && q) path += `&name=ilike.*${encodeURIComponent(q)}*`;
  const rows = await sb(path).catch(() => []);
  const invited = new Set(_meet.invites.map((row) => row.user_id));
  const mine = String(currentUser?.id || '');
  list.innerHTML = (rows || []).filter((row) => row.id !== mine && row.role !== 'ai').map((row) => {
    const on = invited.has(row.id);
    const act = on
      ? `<button type="button" class="btn btn-ghost btn-sm" onclick="meetInvite('${meetEsc(row.id)}')">${meetEsc(meetSay('Yeniden çağır', 'Erneut rufen'))}</button>`
      : `<button type="button" class="btn btn-ghost btn-sm" onclick="meetInvite('${meetEsc(row.id)}')"><i class="ph ph-plus"></i> ${meetEsc(meetSay('Davet', 'Einladen'))}</button>`;
    return `<div class="meet-person"><b>${meetEsc(row.name || '')}</b>${act}</div>`;
  }).join('') || `<div class="meet-empty">${meetEsc(meetSay('Kimse yok', 'Niemand'))}</div>`;
}

async function meetInvite(userId) {
  if (!_meet.room || !meetHost() || !userId) return;
  try {
    await sb(`meet_invites?room_id=eq.${_meet.room.id}&user_id=eq.${userId}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
    await sb('meet_invites', {
      method: 'POST',
      prefer: 'return=minimal',
      body: JSON.stringify({ room_id: _meet.room.id, user_id: userId, invited_by: currentUser?.id || null }),
    });
    await meetLoadInvites();
    meetPaint();
    meetSearchUsers();
    if (typeof toast === 'function') toast(meetSay('Davet edildi', 'Eingeladen'), 'ok');
  } catch (e) {
    if (typeof toast === 'function') toast(e?.message || meetSay('Davet gitmedi', 'Einladung fehlgeschlagen'), 'err');
  }
}

async function meetUninvite(userId) {
  if (!_meet.room || !meetHost() || !userId) return;
  if (typeof mbConfirm === 'function') {
    const ok = await mbConfirm(meetSay('Daveti kaldırmak istiyor musun?', 'Einladung entfernen?'), meetSay('Davet', 'Einladung'));
    if (!ok) return;
  }
  await sb(`meet_invites?room_id=eq.${_meet.room.id}&user_id=eq.${userId}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
  await meetLoadInvites();
  meetPaint();
  meetSearchUsers();
}

async function meetOpenFirm(firmId, title) {
  meetHangup();
  _meet.room = null;
  _meet.allowed = false;
  _meet.invites = [];
  if (!firmId) { meetPaint(); return; }
  _meet.room = await meetEnsureRoom(firmId, title);
  _meet.allowed = await meetAllowed(_meet.room);
  await meetLoadInvites();
  meetPaint();
  if (meetHost()) meetSearchUsers();
}

async function meetPickFirm(firmId) {
  const firm = _meet.firms.find((row) => row.id === firmId);
  await meetOpenFirm(firmId, firm?.name ? `${firm.name}` : '');
}

const _meetShown = new Set();
const _meetDismissed = new Set();

function meetDismissLoad() {
  try {
    JSON.parse(localStorage.getItem('mb_meet_dismissed') || '[]').forEach((id) => _meetDismissed.add(String(id)));
  } catch (e) {}
}

function meetDismiss(id) {
  const key = String(id || '');
  if (!key) return;
  _meetDismissed.add(key);
  _meetShown.add(key);
  try { localStorage.setItem('mb_meet_dismissed', JSON.stringify([..._meetDismissed].slice(-80))); } catch (e) {}
}

function meetInviteStack() {
  let host = document.getElementById('meet-invite-stack');
  if (!host) {
    host = document.createElement('div');
    host.id = 'meet-invite-stack';
    document.body.appendChild(host);
  }
  return host;
}

function meetInviteKey(row) {
  return `${row?.room_id || ''}:${row?.created_at || ''}`;
}

async function meetMyInvites() {
  const uid = currentUser?.id;
  if (!uid || typeof sb !== 'function') return [];
  let rows = await sb(`meet_invites?user_id=eq.${uid}&select=room_id,created_at,meet_rooms(title,firm_id)&order=created_at.desc&limit=8`).catch(() => null);
  if (!Array.isArray(rows)) {
    rows = await sb(`meet_invites?user_id=eq.${uid}&select=room_id,created_at&order=created_at.desc&limit=8`).catch(() => null);
  }
  if (!Array.isArray(rows)) return [];
  for (const row of rows) {
    if (row.meet_rooms || !row.room_id) continue;
    const rooms = await sb(`meet_rooms?id=eq.${row.room_id}&select=title,firm_id&limit=1`).catch(() => []);
    row.meet_rooms = rooms?.[0] || null;
  }
  return rows;
}

function meetInviteCard(row) {
  const roomId = String(row.room_id || '');
  const key = meetInviteKey(row);
  const title = row.meet_rooms?.title || meetSay('Toplantı', 'Besprechung');
  const card = document.createElement('div');
  card.className = 'meet-invite-card';
  card.dataset.room = roomId;
  card.innerHTML = `<div class="meet-invite-kicker">${meetEsc(meetSay('Toplantı daveti', 'Besprechungseinladung'))}</div><strong>${meetEsc(title)}</strong><p>${meetEsc(meetSay('Seni odaya aldılar.', 'Sie wurden in den Raum geholt.'))}</p><div class="meet-invite-actions"><button type="button" class="btn btn-primary btn-sm">${meetEsc(meetSay('Katıl', 'Beitreten'))}</button><button type="button" class="btn btn-ghost btn-sm">${meetEsc(meetSay('Sonra', 'Später'))}</button></div>`;
  const [join, later] = card.querySelectorAll('button');
  const hide = () => {
    meetDismiss(key);
    if (typeof notifRememberHide === 'function') notifRememberHide([`meet:${key}`]);
    card.remove();
    if (typeof loadNotificationCenter === 'function') loadNotificationCenter();
  };
  join.onclick = () => {
    hide();
    meetAcceptInvite(row.meet_rooms?.firm_id || '');
  };
  later.onclick = () => hide();
  meetInviteStack().appendChild(card);
}

async function meetInviteTick() {
  const rows = await meetMyInvites();
  let fresh = false;
  for (const row of rows) {
    const id = String(row.room_id || '');
    const key = meetInviteKey(row);
    if (!id || _meetDismissed.has(key) || _meetShown.has(key)) continue;
    if (_meet.api && String(_meet.room?.id || '') === id) continue;
    _meetShown.add(key);
    meetInviteCard(row);
    fresh = true;
  }
  if (fresh && typeof loadNotificationCenter === 'function') loadNotificationCenter();
}

function meetInviteWatch() {
  if (window._meetInviteTimer) return;
  meetDismissLoad();
  window._meetInviteTimer = setInterval(() => { void meetInviteTick(); }, 8000);
  window.addEventListener('focus', () => { void meetInviteTick(); });
  void meetInviteTick();
}

function meetAcceptInvite(firmId) {
  window._meetWantJoin = true;
  if (firmId && typeof mbApplySuperFirm === 'function') mbApplySuperFirm(firmId);
  if (typeof navigate === 'function') navigate('toplanti');
}

async function loadMeetPage() {
  meetInviteWatch();
  const pick = document.getElementById('meet-room-pick');
  const superUser = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin();
  if (pick) pick.hidden = !superUser;
  let firmId = (typeof getActiveFirmId === 'function' && getActiveFirmId()) || currentUser?.firm_id || '';
  if (superUser) {
    const firms = await sb('firms?select=id,name&order=name.asc').catch(() => []);
    _meet.firms = firms || [];
    if (pick) {
      const current = firmId || pick.value || _meet.firms[0]?.id || '';
      pick.innerHTML = _meet.firms.map((firm) => `<option value="${meetEsc(firm.id)}"${firm.id === current ? ' selected' : ''}>${meetEsc(firm.name || '')}</option>`).join('');
      firmId = pick.value || current;
    }
  }
  if (_meet.api && _meet.room && String(_meet.room.firm_id) === String(firmId)) {
    meetUnpark();
    meetPaint();
    meetMarkLive();
    requestAnimationFrame(meetBox);
    window._meetWantJoin = false;
    return;
  }
  const firm = _meet.firms.find((row) => row.id === firmId);
  const title = firm?.name || currentUser?.firm_name || meetSay('Toplantı', 'Besprechung');
  try {
    await meetOpenFirm(firmId, title);
    if (window._meetWantJoin && _meet.allowed) {
      window._meetWantJoin = false;
      await meetJoin();
    } else {
      window._meetWantJoin = false;
    }
  } catch (e) {
    const lobby = document.getElementById('meet-lobby');
    if (lobby) {
      lobby.hidden = false;
      lobby.innerHTML = `<div class="meet-lobby-card"><h2>${meetEsc(meetSay('Oda açılmadı', 'Raum öffnet nicht'))}</h2><p>${meetEsc(e?.message || '')}</p></div>`;
    }
  }
}

try {
  window.loadMeetPage = loadMeetPage;
  window.meetJoin = meetJoin;
  window.meetHangup = meetHangup;
  window.meetPark = meetPark;
  window.meetUnpark = meetUnpark;
  window.meetGrow = meetGrow;
  window.meetPopToggle = meetPopToggle;
  window.meetInvite = meetInvite;
  window.meetUninvite = meetUninvite;
  window.meetSearchUsers = meetSearchUsers;
  window.meetPickFirm = meetPickFirm;
  window.meetAcceptInvite = meetAcceptInvite;
  window.meetPopDrag = meetPopDrag;
  window.meetPopResize = meetPopResize;
  window.meetPopFade = meetPopFade;
  window.meetCopyGuestLink = meetCopyGuestLink;
  window.meetMyInvites = meetMyInvites;
} catch (e) {}
setTimeout(() => { try { meetInviteWatch(); } catch (e) {} }, 1200);
