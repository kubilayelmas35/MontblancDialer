// Mobil bildirim tercihleri. Yalnız yönetici. Android CallinAndroid köprüsünden okur.
const MB_MOBILE_KEY = 'mb-mobile-notif';
const MB_MOBILE_EVENTS = ['pick', 'book', 'drop', 'clear', 'move', 'online', 'offline', 'talk'];
const MB_MOBILE_METRICS = ['live', 'ring', 'talk', 'calling', 'ready', 'wrap', 'pause', 'today'];
const MB_MOBILE_SIDES = MB_MOBILE_METRICS.concat(['off']);
const MB_MOBILE_SIDE_LABEL = {
  live: ['Canlı', 'Live'],
  ring: ['Çalıyor', 'Klingelt'],
  talk: ['Görüşme', 'Gespräch'],
  calling: ['Arama', 'Anruf'],
  ready: ['Hazır', 'Bereit'],
  wrap: ['Sonuç', 'Abschluss'],
  pause: ['Mola', 'Pause'],
  today: ['Bugün', 'Heute'],
  off: ['Boş', 'Leer'],
};
const MB_MOBILE_COLORS = {
  live: '#22c55e',
  ring: '#fb7185',
  talk: '#ef4444',
  calling: '#f97316',
  ready: '#38bdf8',
  wrap: '#fbbf24',
  pause: '#a78bfa',
  today: '#e8b84a',
};
const MB_MOBILE_DEFAULT = {
  live: true,
  ring: true,
  talk: true,
  calling: true,
  ready: true,
  wrap: false,
  pause: false,
  today: true,
  chipLeft: 'live',
  chipCenter: 'calling',
  chipRight: 'today',
  colors: Object.assign({}, MB_MOBILE_COLORS),
  events: {
    pick: { on: true, sound: true, vibrate: true, names: true },
    book: { on: true, sound: true, vibrate: true, names: true },
    drop: { on: true, sound: true, vibrate: true, names: true },
    clear: { on: true, sound: true, vibrate: true, names: true },
    move: { on: true, sound: true, vibrate: true, names: true },
    online: { on: false, sound: true, vibrate: true, names: true },
    offline: { on: false, sound: true, vibrate: true, names: true },
    talk: { on: false, sound: true, vibrate: true, names: true },
  },
};

function mbMobileBool(value, fallback) {
  return typeof value === 'boolean' ? value : !!fallback;
}

function mbMobileSide(value, fallback, allowOff) {
  if (value === 'off') return allowOff ? 'off' : fallback;
  return MB_MOBILE_METRICS.indexOf(value) >= 0 ? value : fallback;
}

function mbMobileColor(value, fallback) {
  const raw = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toLowerCase() : fallback;
}

function mbMobileEvent(raw, fallback) {
  const base = fallback || { on: true, sound: true, vibrate: true, names: true };
  if (typeof raw === 'boolean') return { on: raw, sound: true, vibrate: true, names: true };
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    on: mbMobileBool(src.on, base.on),
    sound: mbMobileBool(src.sound, base.sound),
    vibrate: mbMobileBool(src.vibrate, base.vibrate),
    names: mbMobileBool(src.names, base.names),
  };
}

function mbMobileNormalize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {
    chipLeft: mbMobileSide(src.chipLeft, MB_MOBILE_DEFAULT.chipLeft),
    chipCenter: mbMobileSide(src.chipCenter, MB_MOBILE_DEFAULT.chipCenter, true),
    chipRight: mbMobileSide(src.chipRight, MB_MOBILE_DEFAULT.chipRight),
    colors: {},
    events: {},
  };
  const colors = src.colors && typeof src.colors === 'object' ? src.colors : {};
  MB_MOBILE_METRICS.forEach((key) => {
    out[key] = mbMobileBool(src[key], MB_MOBILE_DEFAULT[key]);
    out.colors[key] = mbMobileColor(colors[key], MB_MOBILE_COLORS[key]);
  });
  MB_MOBILE_EVENTS.forEach((key) => {
    const legacy = src[key];
    const nested = src.events && src.events[key];
    out.events[key] = mbMobileEvent(nested != null ? nested : legacy, MB_MOBILE_DEFAULT.events[key]);
  });
  return out;
}

function mbMobileIsAdmin() {
  const user = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;
  const role = String(user?.role || '');
  return role === 'firm_admin' || role === 'admin' || role === 'super_admin';
}

function mbMobileStored() {
  try {
    const raw = localStorage.getItem(MB_MOBILE_KEY);
    if (!raw) return mbMobileNormalize(MB_MOBILE_DEFAULT);
    return mbMobileNormalize(JSON.parse(raw));
  } catch (e) {
    return mbMobileNormalize(MB_MOBILE_DEFAULT);
  }
}

function mbMobilePrefsForAccount() {
  return mbMobileRead();
}

function mbMobileRead() {
  const prefs = mbMobileStored();
  prefs.colors = prefs.colors || {};
  MB_MOBILE_METRICS.forEach((key) => {
    const el = document.getElementById('mb-m-' + key);
    if (el) prefs[key] = !!el.checked;
    const color = document.getElementById('mb-c-' + key);
    if (color) prefs.colors[key] = mbMobileColor(color.value, MB_MOBILE_COLORS[key]);
  });
  const left = document.getElementById('mb-m-left');
  const center = document.getElementById('mb-m-center');
  const right = document.getElementById('mb-m-right');
  if (left) prefs.chipLeft = mbMobileSide(left.value, prefs.chipLeft);
  if (center) prefs.chipCenter = mbMobileSide(center.value, prefs.chipCenter, true);
  if (right) prefs.chipRight = mbMobileSide(right.value, prefs.chipRight);
  document.querySelectorAll('.mb-evt[data-evt]').forEach((row) => {
    const key = row.getAttribute('data-evt');
    if (MB_MOBILE_EVENTS.indexOf(key) < 0) return;
    const tune = prefs.events[key] || mbMobileEvent(null, MB_MOBILE_DEFAULT.events[key]);
    const on = row.querySelector('[data-on]');
    const sound = row.querySelector('[data-sound]');
    const vibrate = row.querySelector('[data-vibrate]');
    const names = row.querySelector('[data-names]');
    if (on) tune.on = !!on.checked;
    if (sound) tune.sound = !!sound.checked;
    if (vibrate) tune.vibrate = !!vibrate.checked;
    if (names) tune.names = !!names.checked;
    prefs.events[key] = tune;
  });
  return prefs;
}

function mbMobileSideLabel(key) {
  const pair = MB_MOBILE_SIDE_LABEL[key] || MB_MOBILE_SIDE_LABEL.live;
  const de = typeof currentLang === 'string' && currentLang === 'de';
  return de ? pair[1] : pair[0];
}

function mbMobilePreview(prefs) {
  const slots = [
    ['left', prefs.chipLeft],
    ['center', prefs.chipCenter],
    ['right', prefs.chipRight],
  ];
  const colors = prefs.colors || {};
  slots.forEach(([side, key]) => {
    const box = document.getElementById('mb-chip-' + side + '-box');
    const lbl = document.getElementById('mb-chip-' + side + '-lbl');
    const num = document.getElementById('mb-chip-' + side);
    const hidden = key === 'off';
    if (box) box.hidden = hidden;
    if (hidden) return;
    if (lbl) lbl.textContent = mbMobileSideLabel(key);
    if (num) num.style.color = mbMobileColor(colors[key], MB_MOBILE_COLORS[key] || '#22c55e');
  });
}

function mbMobilePaint(prefs) {
  const next = mbMobileNormalize(prefs);
  MB_MOBILE_METRICS.forEach((key) => {
    const el = document.getElementById('mb-m-' + key);
    if (el) el.checked = !!next[key];
    const color = document.getElementById('mb-c-' + key);
    if (color) color.value = mbMobileColor(next.colors && next.colors[key], MB_MOBILE_COLORS[key]);
  });
  const left = document.getElementById('mb-m-left');
  const center = document.getElementById('mb-m-center');
  const right = document.getElementById('mb-m-right');
  if (left) left.value = next.chipLeft;
  if (center) center.value = next.chipCenter;
  if (right) right.value = next.chipRight;
  document.querySelectorAll('.mb-evt[data-evt]').forEach((row) => {
    const key = row.getAttribute('data-evt');
    const tune = next.events[key];
    if (!tune) return;
    const on = row.querySelector('[data-on]');
    const sound = row.querySelector('[data-sound]');
    const vibrate = row.querySelector('[data-vibrate]');
    const names = row.querySelector('[data-names]');
    if (on) on.checked = !!tune.on;
    if (sound) sound.checked = !!tune.sound;
    if (vibrate) vibrate.checked = !!tune.vibrate;
    if (names) names.checked = !!tune.names;
  });
  mbMobilePreview(next);
  try { localStorage.setItem(MB_MOBILE_KEY, JSON.stringify(next)); } catch (e) {}
}

function mbMobileApplyRemote(raw) {
  mbMobilePaint(raw);
  mbMobilePush(true);
}

function mbMobileSession() {
  const user = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;
  if (!user?.id || !user.session_token) return null;
  return {
    token: String(user.session_token),
    userId: String(user.id),
    firmId: String((typeof getActiveFirmId === 'function' && getActiveFirmId()) || user.firm_id || ''),
    role: String(user.role || ''),
    name: String(user.name || ''),
    lang: (typeof currentLang === 'string' && currentLang === 'de') ? 'de' : 'tr',
  };
}

function mbMobilePush(force) {
  const bridge = window.CallinAndroid;
  if (!bridge || typeof bridge.setSession !== 'function') return;
  if (!mbMobileIsAdmin()) {
    mbMobileClear();
    return;
  }
  const session = mbMobileSession();
  if (!session) {
    let saved = false;
    try { saved = !!localStorage.getItem('mb_session'); } catch (e) {}
    if (!saved && !mbMobilePush._cleared) {
      mbMobilePush._cleared = true;
      mbMobileClear();
    }
    return;
  }
  mbMobilePush._cleared = false;
  const prefs = mbMobileRead();
  const sig = JSON.stringify({ session, prefs });
  if (!force && sig === mbMobilePush._sig) return;
  mbMobilePush._sig = sig;
  try {
    bridge.setSession(JSON.stringify(session));
    bridge.setPrefs(JSON.stringify(prefs));
  } catch (e) {}
}

function mbMobileSave() {
  const prefs = mbMobileRead();
  mbMobilePreview(prefs);
  try { localStorage.setItem(MB_MOBILE_KEY, JSON.stringify(prefs)); } catch (e) {}
  mbMobilePush(true);
  if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
}

function mbMobileClear() {
  mbMobilePush._sig = '';
  try { window.CallinAndroid?.clearSession?.(); } catch (e) {}
}

function mbMobileTest() {
  try { window.CallinAndroid?.testNotif?.(); } catch (e) {}
}

function mbMobileBattery() {
  try { window.CallinAndroid?.requestBattery?.(); } catch (e) {}
}

function mbMobileSystem() {
  try { window.CallinAndroid?.openSystemSettings?.(); } catch (e) {}
}

function mbMobileCallActive() {
  if (typeof dialerStatus === 'undefined') return false;
  return dialerStatus === 'calling' || dialerStatus === 'on_call';
}

function mbMobileSpeakerOn() {
  try { return localStorage.getItem('mb_mobile_speaker') === 'speaker'; } catch (e) { return false; }
}

function mbMobileSyncAudio() {
  const bridge = window.CallinAndroid;
  if (!bridge || typeof bridge.setCallRoute !== 'function') return;
  try { bridge.setCallRoute(mbMobileCallActive(), mbMobileSpeakerOn()); } catch (e) {}
}

function mbMobilePickRoute(which) {
  try { localStorage.setItem('mb_mobile_speaker', which === 'speaker' ? 'speaker' : 'ear'); } catch (e) {}
  mbMobilePaintRoute();
  mbMobileSyncAudio();
}

function mbMobilePaintRoute() {
  const box = document.getElementById('mic-mobile-route');
  const on = !!(window.CallinAndroid && typeof window.CallinAndroid.setCallRoute === 'function');
  if (box) box.hidden = !on;
  const speaker = mbMobileSpeakerOn();
  const ear = document.getElementById('mic-route-ear');
  const spk = document.getElementById('mic-route-speaker');
  if (ear) ear.classList.toggle('is-on', !speaker);
  if (spk) spk.classList.toggle('is-on', speaker);
}

function mbMobilePaintChrome() {
  const on = !!window.CallinAndroid;
  const test = document.getElementById('mb-m-test');
  const battery = document.getElementById('mb-m-battery');
  const system = document.getElementById('mb-m-system');
  if (test) test.hidden = !on;
  if (battery) battery.hidden = !on;
  if (system) system.hidden = !on;
  mbMobilePaintRoute();
  const hint = document.getElementById('mb-mobile-hint');
  if (hint && on) {
    const de = typeof currentLang === 'string' && currentLang === 'de';
    hint.textContent = de
      ? 'Nur für die Leitung. Die dauerhafte Zeile bleibt stehen und erneuert die beiden Zahlen.'
      : 'Yalnız yöneticide. Kalıcı satır telefonda durur ve iki sayı yenilenir.';
  }
}

function mbMobileBoot() {
  mbMobilePaint(mbMobileStored());
  mbMobilePaintChrome();
  mbMobilePush(true);
  mbMobileSyncAudio();
}

if (!window._mbMobileTimer) {
  window._mbMobileTimer = setInterval(() => {
    mbMobilePaintChrome();
    mbMobilePush(false);
    mbMobileSyncAudio();
  }, 4000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mbMobileBoot);
  else mbMobileBoot();
}
