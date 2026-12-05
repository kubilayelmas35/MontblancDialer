// Mobil bildirim tercihleri. Android uygulaması CallinAndroid köprüsünden okur.
const MB_MOBILE_KEY = 'mb-mobile-notif';
const MB_MOBILE_DEFAULT = {
  pick: true,
  book: true,
  drop: true,
  clear: true,
  move: true,
  live: true,
  calling: true,
  today: true,
  chipLeft: 'live',
  chipRight: 'today',
};

const MB_MOBILE_SIDES = ['live', 'calling', 'today'];

function mbMobileBool(value, fallback) {
  return typeof value === 'boolean' ? value : !!fallback;
}

function mbMobileSide(value, fallback) {
  return MB_MOBILE_SIDES.indexOf(value) >= 0 ? value : fallback;
}

function mbMobileNormalize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(MB_MOBILE_DEFAULT).forEach((key) => {
    if (key === 'chipLeft' || key === 'chipRight') return;
    out[key] = mbMobileBool(src[key], MB_MOBILE_DEFAULT[key]);
  });
  out.chipLeft = mbMobileSide(src.chipLeft, MB_MOBILE_DEFAULT.chipLeft);
  out.chipRight = mbMobileSide(src.chipRight, MB_MOBILE_DEFAULT.chipRight);
  return out;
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
  const map = {
    pick: 'mb-m-pick',
    book: 'mb-m-book',
    drop: 'mb-m-drop',
    clear: 'mb-m-clear',
    move: 'mb-m-move',
    live: 'mb-m-live',
    calling: 'mb-m-calling',
    today: 'mb-m-today',
  };
  Object.keys(map).forEach((key) => {
    const el = document.getElementById(map[key]);
    if (el) prefs[key] = !!el.checked;
  });
  const left = document.getElementById('mb-m-left');
  const right = document.getElementById('mb-m-right');
  if (left) prefs.chipLeft = mbMobileSide(left.value, prefs.chipLeft);
  if (right) prefs.chipRight = mbMobileSide(right.value, prefs.chipRight);
  return prefs;
}

function mbMobilePaint(prefs) {
  const next = mbMobileNormalize(prefs);
  const map = {
    pick: 'mb-m-pick',
    book: 'mb-m-book',
    drop: 'mb-m-drop',
    clear: 'mb-m-clear',
    move: 'mb-m-move',
    live: 'mb-m-live',
    calling: 'mb-m-calling',
    today: 'mb-m-today',
  };
  Object.keys(map).forEach((key) => {
    const el = document.getElementById(map[key]);
    if (el) el.checked = !!next[key];
  });
  const left = document.getElementById('mb-m-left');
  const right = document.getElementById('mb-m-right');
  if (left) left.value = next.chipLeft;
  if (right) right.value = next.chipRight;
  mbMobilePreview(next);
  try { localStorage.setItem(MB_MOBILE_KEY, JSON.stringify(next)); } catch (e) {}
}

function mbMobilePreview(prefs) {
  const caps = {
    live: 'live',
    calling: 'calling',
    today: 'today',
    pick: 'pick',
    book: 'book',
    move: 'move',
  };
  Object.keys(caps).forEach((key) => {
    const el = document.querySelector('#mb-chip-preview [data-cap="' + key + '"]');
    if (el) el.classList.toggle('is-off', !prefs[key]);
  });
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

function mbMobilePaintChrome() {
  const on = !!window.CallinAndroid;
  const test = document.getElementById('mb-m-test');
  const battery = document.getElementById('mb-m-battery');
  const system = document.getElementById('mb-m-system');
  if (test) test.hidden = !on;
  if (battery) battery.hidden = !on;
  if (system) system.hidden = !on;
  const hint = document.getElementById('mb-mobile-hint');
  if (hint && on) {
    const de = typeof currentLang === 'string' && currentLang === 'de';
    hint.textContent = de
      ? 'Diese App darf auch geschlossen benachrichtigen. Die dauerhafte Zeile bleibt stehen und erneuert die Zahlen.'
      : 'Bu uygulama kapalıyken de bildirim gelir. Kalıcı satır telefonda durur ve sayılar yenilenir.';
  }
}

function mbMobileBoot() {
  mbMobilePaint(mbMobileStored());
  mbMobilePaintChrome();
  mbMobilePush(true);
}

if (!window._mbMobileTimer) {
  window._mbMobileTimer = setInterval(() => {
    mbMobilePaintChrome();
    mbMobilePush(false);
  }, 4000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mbMobileBoot);
  else mbMobileBoot();
}
