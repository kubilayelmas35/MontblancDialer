// Mobil bildirim tercihleri. Yalnız yönetici. Android CallinAndroid köprüsünden okur.
const MB_MOBILE_KEY = 'mb-mobile-notif';
const MB_MOBILE_EVENTS = ['pick', 'book', 'drop', 'clear', 'move', 'online', 'offline', 'talk'];
const MB_MOBILE_METRICS = ['live', 'ring', 'talk', 'calling', 'ready', 'wrap', 'pause', 'busy', 'today', 'hour'];
const MB_MOBILE_SLOT_COUNT = 10;
const MB_MOBILE_HUB = ['cal', 'work', 'floor', 'appts'];
const MB_MOBILE_SIDE_LABEL = {
  live: ['Canlı', 'Live'],
  ring: ['Çalıyor', 'Klingelt'],
  talk: ['Görüşme', 'Gespräch'],
  calling: ['Arama', 'Anruf'],
  ready: ['Hazır', 'Bereit'],
  wrap: ['Sonuç', 'Abschluss'],
  pause: ['Mola', 'Pause'],
  busy: ['Meşgul', 'Belegt'],
  today: ['Bugün', 'Heute'],
  hour: ['Bu saat', 'Diese Stunde'],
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
  busy: '#f43f5e',
  today: '#60a5fa',
  hour: '#2dd4bf',
};
const MB_MOBILE_DEFAULT = {
  live: true,
  ring: true,
  talk: true,
  calling: true,
  ready: true,
  wrap: true,
  pause: true,
  busy: true,
  today: true,
  hour: true,
  slots: MB_MOBILE_METRICS.slice(),
  textSize: 2,
  hub: MB_MOBILE_HUB.slice(),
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

function mbMobileSlotValue(value) {
  if (value === 'off') return 'off';
  return MB_MOBILE_METRICS.indexOf(value) >= 0 ? value : 'off';
}

function mbMobileSlots(src) {
  if (src && Array.isArray(src.slots) && src.slots.length) {
    return Array.from({ length: MB_MOBILE_SLOT_COUNT }, (_, i) => mbMobileSlotValue(src.slots[i]));
  }
  const seeded = [];
  ['chipLeft', 'chipCenter', 'chipRight'].forEach((key) => {
    const value = src && src[key];
    if (value && value !== 'off' && MB_MOBILE_METRICS.indexOf(value) >= 0 && seeded.indexOf(value) < 0) seeded.push(value);
  });
  MB_MOBILE_METRICS.forEach((key) => {
    if (seeded.indexOf(key) < 0) seeded.push(key);
  });
  return seeded.slice(0, MB_MOBILE_SLOT_COUNT);
}

function mbMobileColor(value, fallback) {
  const raw = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(raw) && raw.toLowerCase() !== '#e8b84a' ? raw.toLowerCase() : fallback;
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

function mbMobileTextSize(value) {
  const n = Number(value);
  return n === 1 || n === 3 ? n : 2;
}

function mbMobileHub(value) {
  if (!Array.isArray(value)) return MB_MOBILE_HUB.slice();
  return MB_MOBILE_HUB.filter((key) => value.indexOf(key) >= 0);
}

function mbMobileNormalize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {
    slots: mbMobileSlots(src),
    textSize: mbMobileTextSize(src.textSize),
    hub: mbMobileHub(src.hub),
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
  prefs.slots = Array.from({ length: MB_MOBILE_SLOT_COUNT }, (_, i) => {
    const el = document.getElementById('mb-slot-' + i);
    return el ? mbMobileSlotValue(el.value) : (prefs.slots[i] || 'off');
  });
  const sizeBtn = document.querySelector('#mb-size button.is-on');
  prefs.textSize = sizeBtn ? mbMobileTextSize(sizeBtn.getAttribute('data-size')) : mbMobileTextSize(prefs.textSize);
  const hubBoxes = document.querySelectorAll('.mb-hub[data-hub]');
  if (hubBoxes.length) {
    const on = [];
    hubBoxes.forEach((el) => { if (el.checked) on.push(el.getAttribute('data-hub')); });
    prefs.hub = mbMobileHub(on);
  }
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

function mbMobileSlotMarkup(selected) {
  const de = typeof currentLang === 'string' && currentLang === 'de';
  return ['off'].concat(MB_MOBILE_METRICS).map((key) => {
    const pair = MB_MOBILE_SIDE_LABEL[key] || MB_MOBILE_SIDE_LABEL.off;
    const label = de ? pair[1] : pair[0];
    return `<option value="${key}" data-tr="${pair[0]}" data-de="${pair[1]}"${key === selected ? ' selected' : ''}>${label}</option>`;
  }).join('');
}

function mbMobileEnsureSlots(prefs) {
  const host = document.getElementById('mb-slot-list');
  if (!host) return;
  if (host.childElementCount !== MB_MOBILE_SLOT_COUNT) {
    host.innerHTML = '';
    for (let i = 0; i < MB_MOBILE_SLOT_COUNT; i += 1) {
      const label = document.createElement('label');
      label.innerHTML = `<span data-tr="Sayı ${i + 1}" data-de="Zahl ${i + 1}">Sayı ${i + 1}</span><select id="mb-slot-${i}" class="form-input" onchange="mbMobileSave()"></select>`;
      host.appendChild(label);
    }
  }
  prefs.slots.forEach((key, i) => {
    const el = document.getElementById('mb-slot-' + i);
    if (el) el.innerHTML = mbMobileSlotMarkup(key);
  });
}

function mbMobilePreview(prefs) {
  const host = document.getElementById('mb-chip-grid');
  if (!host) return;
  const shown = (prefs.slots || []).filter((key) => key && key !== 'off');
  const size = mbMobileTextSize(prefs.textSize);
  host.classList.toggle('is-sm', size === 1);
  host.classList.toggle('is-lg', size === 3);
  host.innerHTML = '';
  const colors = prefs.colors || {};
  shown.forEach((key) => {
    const box = document.createElement('span');
    box.className = 'mb-chip-side';
    const num = document.createElement('span');
    num.className = 'mb-chip-num';
    num.textContent = '0';
    num.style.color = mbMobileColor(colors[key], MB_MOBILE_COLORS[key] || '#22c55e');
    const lbl = document.createElement('span');
    lbl.className = 'mb-chip-lbl';
    lbl.textContent = mbMobileSideLabel(key);
    box.appendChild(num);
    box.appendChild(lbl);
    host.appendChild(box);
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
  mbMobileEnsureSlots(next);
  document.querySelectorAll('#mb-size button').forEach((btn) => {
    btn.classList.toggle('is-on', mbMobileTextSize(btn.getAttribute('data-size')) === mbMobileTextSize(next.textSize));
  });
  document.querySelectorAll('.mb-hub[data-hub]').forEach((el) => {
    el.checked = next.hub.indexOf(el.getAttribute('data-hub')) >= 0;
  });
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

function mbMobileCamps() {
  const list = (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) ? campaigns : [];
  const uid = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : '';
  const out = [];
  list.forEach((camp) => {
    if (!camp || !camp.id) return;
    if (String(camp.status || 'active') === 'archived') return;
    if (typeof mbUserSeesCampaign === 'function' && uid && !mbUserSeesCampaign(camp, uid)) return;
    const name = String(camp.name || '').trim();
    if (!name) return;
    const id = String(camp.id);
    if (out.some((row) => row.id === id)) return;
    out.push({ id, name });
  });
  return out.slice(0, 16);
}

function mbMobileSession() {
  const user = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;
  if (!user?.id || !user.session_token) return null;
  const role = String(user.role || '');
  const camps = mbMobileCamps();
  const campId = (typeof selectedCampId !== 'undefined' && selectedCampId) ? String(selectedCampId) : '';
  const camp = camps.find((row) => row.id === campId);
  return {
    token: String(user.session_token),
    userId: String(user.id),
    firmId: String((typeof getActiveFirmId === 'function' ? getActiveFirmId() : user.firm_id) || ''),
    role,
    name: String(user.name || ''),
    lang: (typeof currentLang === 'string' && currentLang === 'de') ? 'de' : 'tr',
    firmName: (typeof mbFirmLabel === 'function' ? String(mbFirmLabel() || '') : ''),
    roleLabel: (typeof mbRoleLabel === 'function' ? String(mbRoleLabel(role) || '') : role),
    campId,
    campName: camp ? camp.name : '',
    camps,
  };
}

function mbWatchSelectCamp(id) {
  const campId = String(id || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(campId) || typeof selectCamp !== 'function') return;
  const list = (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) ? campaigns : [];
  const camp = list.find((row) => String(row.id) === campId);
  if (camp && typeof mbUserSeesCampaign === 'function' && !mbUserSeesCampaign(camp, currentUser && currentUser.id)) return;
  selectCamp(campId, (camp && camp.name) || campId);
  mbMobilePush(true);
}

function mbMobileSize(n) {
  document.querySelectorAll('#mb-size button').forEach((btn) => {
    btn.classList.toggle('is-on', mbMobileTextSize(btn.getAttribute('data-size')) === mbMobileTextSize(n));
  });
  mbMobileSave();
}

function mbMobilePush(force) {
  const bridge = window.CallinAndroid;
  if (!bridge || typeof bridge.setSession !== 'function') return;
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
  const prefs = mbMobileIsAdmin() ? mbMobileRead() : null;
  const sig = JSON.stringify({ session, prefs });
  if (!force && sig === mbMobilePush._sig) return;
  mbMobilePush._sig = sig;
  try {
    bridge.setSession(JSON.stringify(session));
    if (prefs) bridge.setPrefs(JSON.stringify(prefs));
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
      ? 'Nur für die Leitung. Die Zahlen stehen mittig. Die Schriftgröße bleibt so, wie Sie sie wählen.'
      : 'Yalnız yöneticide. Sayılar ortaya dizilir. Yazı boyutu seçtiğin ölçüde kalır.';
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
