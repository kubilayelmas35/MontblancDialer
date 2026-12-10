function meetSay(tr, de) {
  return (typeof currentLang !== 'undefined' && currentLang === 'de') ? de : tr;
}

function meetEsc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

let _meet = { api: null, room: null, allowed: false, invites: [], people: [], firms: [], pop: false };
const MEET_DOMAIN = 'jitsi.riot.im';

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
    anchor.style.top = 'auto';
    anchor.style.left = 'auto';
    anchor.style.right = '18px';
    anchor.style.bottom = '18px';
    anchor.style.width = 'min(380px, calc(100vw - 24px))';
    anchor.style.height = '248px';
    return;
  }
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
    if (!_meet.api) return;
    if (document.visibilityState === 'hidden') {
      void meetOpenTabPip();
    } else {
      meetBox();
      if (document.pictureInPictureElement) document.exitPictureInPicture?.().catch(() => {});
    }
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

function meetStopTabPip() {
  try { _meet.capture?.getTracks?.().forEach((track) => track.stop()); } catch (e) {}
  _meet.capture = null;
  const video = _meet.pipVideo;
  if (video) {
    video.srcObject = null;
    if (document.pictureInPictureElement === video) document.exitPictureInPicture?.().catch(() => {});
  }
  try {
    navigator.mediaSession?.setMicrophoneActive?.(false);
    navigator.mediaSession?.setCameraActive?.(false);
    navigator.mediaSession?.setActionHandler?.('enterpictureinpicture', null);
  } catch (e) {}
}

function meetArmTabPip() {
  try {
    if (!navigator.mediaSession?.setActionHandler) return;
    navigator.mediaSession.setMicrophoneActive?.(true);
    navigator.mediaSession.setCameraActive?.(true);
    navigator.mediaSession.setActionHandler('enterpictureinpicture', () => meetOpenTabPip());
  } catch (e) {}
}

function meetStartCapture() {
  if (_meet.capture?.getVideoTracks?.().some((track) => track.readyState === 'live')) return Promise.resolve(_meet.capture);
  if (!navigator.mediaDevices?.getDisplayMedia) return Promise.resolve(null);
  const opts = {
    video: { frameRate: 30 },
    audio: false,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    monitorTypeSurfaces: 'exclude',
    surfaceSwitching: 'exclude',
  };
  const run = (options) => navigator.mediaDevices.getDisplayMedia(options).then((stream) => {
    _meet.capture = stream;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (_meet.capture === stream) _meet.capture = null; });
    return stream;
  });
  return run(opts).catch(() => run({ video: true, audio: false }).catch(() => null));
}

async function meetCropCapture() {
  const track = _meet.capture?.getVideoTracks?.()[0];
  const anchor = document.getElementById('meet-anchor');
  if (!track || !anchor || track._meetCrop || !window.RestrictionTarget?.fromElement) return;
  try {
    const target = await RestrictionTarget.fromElement(anchor);
    await track.restrictTo(target);
    track._meetCrop = true;
  } catch (e) {}
}

async function meetOpenTabPip() {
  if (!_meet.api || _meet.pipOpening || document.pictureInPictureElement) return;
  const stream = _meet.capture;
  if (!stream) return;
  _meet.pipOpening = true;
  try {
    let video = _meet.pipVideo;
    if (!video) {
      video = document.createElement('video');
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.className = 'meet-tab-pip';
      document.body.appendChild(video);
      _meet.pipVideo = video;
    }
    if (video.srcObject !== stream) video.srcObject = stream;
    await video.play().catch(() => {});
    if (document.pictureInPictureElement !== video) await video.requestPictureInPicture();
  } catch (e) {}
  _meet.pipOpening = false;
}

function meetHangup() {
  const was = !!_meet.api;
  meetStopTabPip();
  _meet.pop = false;
  const api = _meet.api;
  _meet.api = null;
  _meet.people = [];
  try { api?.dispose(); } catch (e) {}
  const slot = document.getElementById('meet-anchor-slot');
  if (slot) slot.replaceChildren();
  meetBox();
  meetMarkLive();
  if (was) meetPaint();
  else meetPaintPeople();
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
  const host = document.getElementById('meet-live');
  if (!host) return;
  if (!_meet.api) {
    host.innerHTML = `<div class="meet-empty">${meetEsc(meetSay('Henüz katılmadın', 'Du bist noch nicht dabei'))}</div>`;
    return;
  }
  const rows = _meet.people.length
    ? _meet.people.map((name) => `<div class="meet-person"><b>${meetEsc(name)}</b></div>`).join('')
    : `<div class="meet-empty">${meetEsc(meetSay('Bağlanıyor', 'Verbinden'))}</div>`;
  host.innerHTML = rows;
}

function meetPaint() {
  const lobby = document.getElementById('meet-lobby');
  const title = document.getElementById('meet-title');
  const sub = document.getElementById('meet-sub');
  const side = document.getElementById('meet-invites');
  const inviteBox = document.getElementById('meet-invite-box');
  if (title) title.textContent = _meet.room?.title || meetSay('Toplantı', 'Besprechung');
  if (sub) {
    sub.textContent = _meet.allowed
      ? meetSay('Kamera ve mikrofon bu odada kalır', 'Kamera und Mikrofon bleiben in diesem Raum')
      : meetSay('Bu odaya davet edilmedin', 'Du bist nicht eingeladen');
  }
  if (lobby) {
    lobby.hidden = !!_meet.api;
    lobby.innerHTML = _meet.allowed
      ? `<div class="meet-lobby-card"><h2>${meetEsc(_meet.room?.title || '')}</h2><p>${meetEsc(meetSay('Mikrofonda başlarsın. İstediğin an kapatabilirsin.', 'Du startest mit Mikrofon. Du kannst es jederzeit ausschalten.'))}</p><button type="button" class="btn btn-primary" onclick="meetJoin()">${meetEsc(meetSay('Odaya katıl', 'Raum betreten'))}</button></div>`
      : `<div class="meet-lobby-card"><h2>${meetEsc(meetSay('Kapalı oda', 'Geschlossener Raum'))}</h2><p>${meetEsc(meetSay('Yöneticin seni davet edince buradan girersin.', 'Du trittst bei, sobald dich die Leitung einlädt.'))}</p></div>`;
  }
  if (inviteBox) inviteBox.hidden = !meetHost();
  if (side) {
    const guests = _meet.invites.filter((row) => row.users?.role !== 'ai');
    if (!meetHost()) {
      side.innerHTML = `<div class="meet-empty">${meetEsc(_meet.allowed ? meetSay('Yöneticin seni bu odaya aldı', 'Die Leitung hat dich eingeladen') : meetSay('Davet bekleniyor', 'Einladung offen'))}</div>`;
    } else if (!guests.length) {
      side.innerHTML = `<div class="meet-empty">${meetEsc(meetSay('Davetli yok', 'Keine Gäste'))}</div>`;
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
  const captureP = meetStartCapture();
  meetArmTabPip();
  try {
    await meetLoadApi();
  } catch (e) {
    captureP.then(() => meetStopTabPip());
    if (typeof toast === 'function') toast(meetSay('Toplantı motoru açılmadı', 'Besprechung startet nicht'), 'err');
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
  captureP.then(() => meetCropCapture());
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
      ? `<span>${meetEsc(meetSay('Davetli', 'Eingeladen'))}</span>`
      : `<button type="button" class="btn btn-primary btn-sm" onclick="meetInvite('${meetEsc(row.id)}')">${meetEsc(meetSay('Davet', 'Einladen'))}</button>`;
    return `<div class="meet-person"><b>${meetEsc(row.name || '')}</b>${act}</div>`;
  }).join('') || `<div class="meet-empty">${meetEsc(meetSay('Kimse yok', 'Niemand'))}</div>`;
}

async function meetInvite(userId) {
  if (!_meet.room || !meetHost() || !userId) return;
  try {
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

function meetInviteCard(row) {
  const roomId = String(row.room_id || '');
  const title = row.meet_rooms?.title || meetSay('Toplantı', 'Besprechung');
  const card = document.createElement('div');
  card.className = 'meet-invite-card';
  card.dataset.room = roomId;
  card.innerHTML = `<div class="meet-invite-kicker">${meetEsc(meetSay('Toplantı daveti', 'Besprechungseinladung'))}</div><strong>${meetEsc(title)}</strong><p>${meetEsc(meetSay('Seni odaya aldılar.', 'Du wurdest in den Raum geholt.'))}</p><div class="meet-invite-actions"><button type="button" class="btn btn-primary btn-sm">${meetEsc(meetSay('Katıl', 'Beitreten'))}</button><button type="button" class="btn btn-ghost btn-sm">${meetEsc(meetSay('Sonra', 'Später'))}</button></div>`;
  const [join, later] = card.querySelectorAll('button');
  join.onclick = () => {
    meetDismiss(roomId);
    card.remove();
    meetAcceptInvite(row.meet_rooms?.firm_id || '');
  };
  later.onclick = () => {
    meetDismiss(roomId);
    card.remove();
  };
  meetInviteStack().appendChild(card);
}

async function meetInviteTick() {
  const uid = currentUser?.id;
  if (!uid || typeof sb !== 'function') return;
  let rows = await sb(`meet_invites?user_id=eq.${uid}&select=room_id,created_at,meet_rooms(title,firm_id)&order=created_at.desc&limit=8`).catch(() => null);
  if (!Array.isArray(rows)) {
    rows = await sb(`meet_invites?user_id=eq.${uid}&select=room_id,created_at&order=created_at.desc&limit=8`).catch(() => null);
  }
  if (!Array.isArray(rows)) return;
  for (const row of rows) {
    const id = String(row.room_id || '');
    if (!id || _meetDismissed.has(id) || _meetShown.has(id)) continue;
    if (_meet.api && String(_meet.room?.id || '') === id) {
      meetDismiss(id);
      continue;
    }
    if (!row.meet_rooms) {
      const rooms = await sb(`meet_rooms?id=eq.${id}&select=title,firm_id&limit=1`).catch(() => []);
      row.meet_rooms = rooms?.[0] || null;
    }
    _meetShown.add(id);
    meetInviteCard(row);
  }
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
} catch (e) {}
setTimeout(() => { try { meetInviteWatch(); } catch (e) {} }, 1200);
