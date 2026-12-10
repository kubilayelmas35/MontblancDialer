function meetSay(tr, de) {
  return (typeof currentLang !== 'undefined' && currentLang === 'de') ? de : tr;
}

function meetEsc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

let _meet = { api: null, room: null, allowed: false, invites: [], people: [], firms: [] };
const MEET_DOMAIN = 'jitsi.hamburg.ccc.de';

function meetSecret() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return `callin-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function meetPipRestore() {
  const frame = document.getElementById('meet-frame');
  const stage = document.querySelector('#page-toplanti .meet-stage');
  if (!frame || !stage || frame.parentElement === stage) return;
  stage.appendChild(frame);
}

function meetDisarmPip() {
  try {
    navigator.mediaSession?.setMicrophoneActive?.(false);
    navigator.mediaSession?.setCameraActive?.(false);
    navigator.mediaSession?.setActionHandler?.('enterpictureinpicture', null);
  } catch (e) {}
  meetPipRestore();
  try { window.documentPictureInPicture?.window?.close(); } catch (e) {}
}

async function meetEnterPip() {
  if (!_meet.api) return;
  if (!window.documentPictureInPicture) {
    if (typeof toast === 'function') toast(meetSay('Bu tarayıcı küçük pencereyi açamıyor', 'Dieser Browser kann kein kleines Fenster öffnen'), 'err');
    return;
  }
  if (documentPictureInPicture.window) return;
  const frame = document.getElementById('meet-frame');
  if (!frame?.childElementCount) return;
  try {
    const pip = await documentPictureInPicture.requestWindow({ width: 480, height: 300 });
    const style = pip.document.createElement('style');
    style.textContent = 'html,body{margin:0;height:100%;background:#0e1324;}#meet-frame{position:fixed;inset:0;}#meet-frame iframe{width:100%!important;height:100%!important;border:0;}';
    pip.document.head.appendChild(style);
    pip.document.body.appendChild(frame);
    pip.addEventListener('pagehide', () => meetPipRestore());
  } catch (e) {
    if (typeof toast === 'function') toast(meetSay('Küçük pencere açılmadı', 'Kleines Fenster öffnet nicht'), 'err');
  }
}

function meetArmPip() {
  try {
    if (!navigator.mediaSession?.setActionHandler) return;
    navigator.mediaSession.setMicrophoneActive?.(true);
    navigator.mediaSession.setCameraActive?.(true);
    navigator.mediaSession.setActionHandler('enterpictureinpicture', () => meetEnterPip());
  } catch (e) {}
}

function meetHangup() {
  meetDisarmPip();
  const api = _meet.api;
  _meet.api = null;
  _meet.people = [];
  try { api?.dispose(); } catch (e) {}
  const frame = document.getElementById('meet-frame');
  if (frame) frame.replaceChildren();
  const lobby = document.getElementById('meet-lobby');
  if (lobby) lobby.hidden = false;
  meetPaintPeople();
}

function meetLoadApi() {
  if (window.JitsiMeetExternalAPI) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://${MEET_DOMAIN}/external_api.js`;
    script.async = true;
    script.onload = () => resolve();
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
  const frame = document.getElementById('meet-frame');
  const lobby = document.getElementById('meet-lobby');
  if (!frame) return;
  try {
    await meetLoadApi();
  } catch (e) {
    if (typeof toast === 'function') toast(meetSay('Toplantı motoru açılmadı', 'Besprechung startet nicht'), 'err');
    return;
  }
  frame.replaceChildren();
  if (lobby) lobby.hidden = true;
  const name = String(currentUser?.name || meetSay('Katılımcı', 'Teilnehmer'));
  _meet.people = [name];
  meetPaintPeople();
  const api = new window.JitsiMeetExternalAPI(MEET_DOMAIN, {
    roomName: _meet.room.secret,
    parentNode: frame,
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
      virtualBackground: { enableV2: true },
      toolbarButtons: ['microphone', 'camera', 'desktop', 'select-background', 'chat', 'raisehand', 'tileview', 'fullscreen', 'hangup'],
    },
    interfaceConfigOverwrite: {
      SHOW_JITSI_WATERMARK: false,
      SHOW_WATERMARK_FOR_GUESTS: false,
      SHOW_BRAND_WATERMARK: false,
      SHOW_POWERED_BY: false,
      MOBILE_APP_PROMO: false,
      TOOLBAR_BUTTONS: ['microphone', 'camera', 'desktop', 'select-background', 'chat', 'raisehand', 'tileview', 'fullscreen', 'hangup'],
    },
  });
  _meet.api = api;
  meetArmPip();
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

async function loadMeetPage() {
  meetHangup();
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
  const firm = _meet.firms.find((row) => row.id === firmId);
  const title = firm?.name || currentUser?.firm_name || meetSay('Toplantı', 'Besprechung');
  try {
    await meetOpenFirm(firmId, title);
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
  window.meetEnterPip = meetEnterPip;
  window.meetInvite = meetInvite;
  window.meetUninvite = meetUninvite;
  window.meetSearchUsers = meetSearchUsers;
  window.meetPickFirm = meetPickFirm;
} catch (e) {}
