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
};

function mbMobileBool(value, fallback) {
  return typeof value === 'boolean' ? value : !!fallback;
}

function mbMobileNormalize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(MB_MOBILE_DEFAULT).forEach((key) => {
    out[key] = mbMobileBool(src[key], MB_MOBILE_DEFAULT[key]);
  });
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

function mbMobilePaintChrome() {
  const on = !!window.CallinAndroid;
  const test = document.getElementById('mb-m-test');
  const battery = document.getElementById('mb-m-battery');
  if (test) test.hidden = !on;
  if (battery) battery.hidden = !on;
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
