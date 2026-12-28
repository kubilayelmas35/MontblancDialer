// ─────────────────────────────────────────────
// AUTH — giriş, çıkış, oturum yönetimi
// ─────────────────────────────────────────────
const MB_LOGIN_REMEMBER_KEY = 'mb_login_remember';

function _loginRememberEncode(pass) {
  try {
    return btoa(unescape(encodeURIComponent(String(pass || ''))));
  } catch (_) {
    return '';
  }
}

function _loginRememberDecode(raw) {
  try {
    return decodeURIComponent(escape(atob(String(raw || ''))));
  } catch (_) {
    return '';
  }
}

function readLoginRemember() {
  try {
    const raw = localStorage.getItem(MB_LOGIN_REMEMBER_KEY);
    if (!raw) return null;
    const row = JSON.parse(raw);
    const email = String(row?.email || '').trim().toLowerCase();
    const pass = _loginRememberDecode(row?.p);
    if (!email || !pass) return null;
    return { email, pass };
  } catch (_) {
    return null;
  }
}

function saveLoginRemember(email, pass) {
  const e = String(email || '').trim().toLowerCase();
  const p = String(pass || '');
  if (!e || !p) return;
  localStorage.setItem(MB_LOGIN_REMEMBER_KEY, JSON.stringify({
    email: e,
    p: _loginRememberEncode(p),
    at: Date.now(),
  }));
}

function clearLoginRemember(opts) {
  localStorage.removeItem(MB_LOGIN_REMEMBER_KEY);
  const keepFields = !!(opts && opts.keepFields);
  const box = document.getElementById('login-remember');
  if (box) box.checked = false;
  if (!keepFields) {
    const pass = document.getElementById('login-pass');
    if (pass) pass.value = '';
  }
  paintLoginRememberUi();
}

function onLoginRememberToggle() {
  const box = document.getElementById('login-remember');
  if (box && !box.checked && readLoginRemember()) {
    // İşaret kalkınca kayıtlı bilgiyi hemen silme — girişte karar verilir.
    // Kullanıcı silmek isterse "Kayıtlı bilgiyi sil" kullanır.
  }
  paintLoginRememberUi();
}

function paintLoginRememberUi() {
  const saved = readLoginRemember();
  const clearBtn = document.getElementById('login-remember-clear');
  if (clearBtn) clearBtn.hidden = !saved;
  const box = document.getElementById('login-remember');
  if (box && saved && document.activeElement !== box) box.checked = true;
}

function fillLoginRemember() {
  const saved = readLoginRemember();
  const emailEl = document.getElementById('login-email');
  const passEl = document.getElementById('login-pass');
  const box = document.getElementById('login-remember');
  if (saved) {
    if (emailEl && !emailEl.value) emailEl.value = saved.email;
    if (passEl && !passEl.value) passEl.value = saved.pass;
    if (box) box.checked = true;
  }
  paintLoginRememberUi();
}

async function doLogin() {
const email  = document.getElementById('login-email').value.trim().toLowerCase();
const pass   = document.getElementById('login-pass').value;
const errEl  = document.getElementById('login-err');
const btn    = document.getElementById('login-submit');
const remember = !!document.getElementById('login-remember')?.checked;
if (!email || !pass) {
errEl.textContent = (typeof t === 'function' ? t('login.err.required') : 'Kullanıcı adı ve şifre gerekli');
errEl.style.display = 'block';
return;
}
btn.disabled = true;
const _lbl = document.getElementById('login-btn-label');
if (_lbl) _lbl.textContent = (typeof t === 'function' ? t('login.signingIn') : 'Giriş yapılıyor...');
else btn.textContent = (typeof t === 'function' ? t('login.signingIn') : 'Giriş yapılıyor...');
errEl.style.display = 'none';
try {
const res = await fetch(`${SB_URL}/rest/v1/rpc/verify_password`, {
method: 'POST',
headers: {
'apikey': SB_KEY,
'Authorization': `Bearer ${SB_KEY}`,
'Content-Type': 'application/json'
},
body: JSON.stringify({ p_email: email, p_password: pass })
});
const data = await res.json();
if (!data || !data.length) {
errEl.textContent = (typeof t === 'function' ? t('login.err.bad') : (currentLang==='tr' ? 'E-posta veya şifre hatalı' : 'E-Mail oder Passwort falsch'));
errEl.style.display = 'block';
btn.disabled = false;
if (_lbl) _lbl.textContent = (typeof t === 'function' ? t('login.btn') : 'Giriş Yap');
else btn.textContent = (typeof t === 'function' ? t('login.btn') : 'Giriş Yap');
return;
}
const u = data[0];
if (!u.session_token) {
errEl.textContent = (typeof t === 'function' ? t('login.err.conn') : 'Bağlantı hatası: ') + 'session';
errEl.style.display = 'block';
btn.disabled = false;
if (_lbl) _lbl.textContent = (typeof t === 'function' ? t('login.btn') : 'Giriş Yap');
else btn.textContent = (typeof t === 'function' ? t('login.btn') : 'Giriş Yap');
return;
}
if (remember) saveLoginRemember(email, pass);
else localStorage.removeItem(MB_LOGIN_REMEMBER_KEY);
currentUser = {
id:        u.user_id,
firm_id:   u.firm_id,
email:     email,
name:      u.name,
role:      u.role,
firm_name: u.firm_name,
initials:  u.name.charAt(0).toUpperCase(),
session_token: u.session_token
};
_baseUser = { ...currentUser };
_impersonation = null;
localStorage.setItem('mb_session', JSON.stringify(currentUser));
localStorage.setItem('mb_base_session', JSON.stringify(_baseUser));
localStorage.removeItem('mb_impersonation');
_syncOwnAgentPresence('online');
document.getElementById('page-login').style.display = 'none';
document.getElementById('app').style.display = 'flex';
bootApp();
} catch(e) {
errEl.textContent = (typeof t === 'function' ? t('login.err.conn') : 'Bağlantı hatası: ') + e.message;
errEl.style.display = 'block';
btn.disabled = false;
if (_lbl) _lbl.textContent = (typeof t === 'function' ? t('login.btn') : 'Giriş Yap');
else btn.textContent = (typeof t === 'function' ? t('login.btn') : 'Giriş Yap');
}
}

function toggleLoginPass() {
  const inp = document.getElementById('login-pass');
  const eye = document.getElementById('login-eye');
  if (!inp) return;
  const eyeOpen = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOff = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/></svg>';
  if (inp.type === 'password') {
    inp.type = 'text';
    if (eye) eye.innerHTML = eyeOff;
  } else {
    inp.type = 'password';
    if (eye) eye.innerHTML = eyeOpen;
  }
}

async function doLogout() {
// Test çerçevesi süper adminin oturum anahtarını kullanır; kapatırsa ana sekme de düşer.
if (window.MB_PASSIVE_VIEW) return;
try {
if (typeof mbDropSlotHold === 'function') await mbDropSlotHold();
await fetch(`${SB_URL}/rest/v1/rpc/end_app_session`, {
method: 'POST',
headers: mbAuthHeaders(),
body: '{}'
});
} catch (_) {}
if (window._mbPresenceBeat) {
  clearInterval(window._mbPresenceBeat);
  window._mbPresenceBeat = null;
}
if (currentUser?.id) {
await _syncOwnAgentPresence('offline');
}
localStorage.removeItem('mb_session');
localStorage.removeItem('mb_base_session');
localStorage.removeItem('mb_impersonation');
if (typeof mbMobileClear === 'function') mbMobileClear();
currentUser = null;
_baseUser = null;
_impersonation = null;
document.getElementById('page-login').style.display = 'flex';
document.getElementById('app').style.display = 'none';
fillLoginRemember();
mbPlayLoginIntro();
}

let _mbWhoamiAt = 0;

function mbSingleSessionRole(role) {
  return !['admin', 'firm_admin', 'super_admin'].includes(String(role || ''));
}

function mbDropDeadSession(reason) {
  if (window.MB_PASSIVE_VIEW) return;
  _mbWhoamiAt = 0;
  if (window._mbPresenceBeat) {
    clearInterval(window._mbPresenceBeat);
    window._mbPresenceBeat = null;
  }
  if (window._mbSessionWatch) {
    clearInterval(window._mbSessionWatch);
    window._mbSessionWatch = null;
  }
  const elsewhere = reason === 'elsewhere';
  // Yeni giriş localStorage'a yazılmış olabilir. Eski sekme yeni anahtarı silmesin.
  let storedToken = '';
  try {
    storedToken = JSON.parse(localStorage.getItem('mb_session') || 'null')?.session_token || '';
  } catch (_) {}
  const mine = currentUser?.session_token || _baseUser?.session_token || '';
  if (!storedToken || !mine || storedToken === mine) {
    localStorage.removeItem('mb_session');
    localStorage.removeItem('mb_base_session');
    localStorage.removeItem('mb_impersonation');
  }
  currentUser = null;
  _baseUser = null;
  _impersonation = null;
  const app = document.getElementById('app');
  const login = document.getElementById('page-login');
  if (app) app.style.display = 'none';
  if (login) login.style.display = 'flex';
  const errEl = document.getElementById('login-err');
  if (errEl) {
    errEl.textContent = elsewhere
      ? (typeof t === 'function' ? t('login.err.elsewhere') : 'Başka bir yerde oturum açıldı. Bu oturum kapatıldı.')
      : (typeof t === 'function' ? t('login.err.session') : 'Oturum sona erdi. Tekrar giriş yapın.');
    errEl.style.display = 'block';
  }
  fillLoginRemember();
  mbPlayLoginIntro();
}

async function mbSessionReplaced() {
  const token = currentUser?.session_token || _baseUser?.session_token || '';
  if (!token || typeof SB_URL === 'undefined') return false;
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/mb_session_replaced`, {
      method: 'POST',
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Content-Type': 'application/json',
        'x-mb-session': token,
      },
      body: '{}',
    });
    if (!res.ok) return false;
    const data = await res.json();
    return data === true;
  } catch (_) {
    return false;
  }
}

function mbWatchSingleSession() {
  if (window._mbSessionWatch || !currentUser || !mbSingleSessionRole(currentUser.role)) return;
  window._mbSessionWatch = setInterval(() => {
    if (!currentUser || !mbSingleSessionRole(currentUser.role)) return;
    if (typeof mbEnsureSession === 'function') mbEnsureSession({ force: true }).catch(() => {});
  }, 20000);
}

if (!window._mbSessionStorageBound) {
  window._mbSessionStorageBound = true;
  window.addEventListener('storage', (event) => {
    if (event.key !== 'mb_session' || !currentUser || !mbSingleSessionRole(currentUser.role)) return;
    let next = null;
    try { next = event.newValue ? JSON.parse(event.newValue) : null; } catch (_) { next = null; }
    if (!next || String(next.session_token || '') !== String(currentUser.session_token || '')) {
      mbDropDeadSession('elsewhere');
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !currentUser || !mbSingleSessionRole(currentUser.role)) return;
    if (typeof mbEnsureSession === 'function') mbEnsureSession({ force: true }).catch(() => {});
  });
}

function mbApplyWhoami(me) {
  if (!me?.user_id || !currentUser) return;
  if (_impersonation && String(me.user_id) !== String(currentUser.id)) return;
  const firmChanged = String(me.firm_id || '') !== String(currentUser.firm_id || '');
  currentUser.firm_id = me.firm_id || currentUser.firm_id;
  currentUser.role = me.role || currentUser.role;
  currentUser.name = me.name || currentUser.name;
  currentUser.email = me.email || currentUser.email;
  currentUser.firm_name = me.firm_name || currentUser.firm_name;
  currentUser.sip_extension = me.sip_extension || currentUser.sip_extension || '';
  if (me.sip_secret) currentUser.sip_secret = me.sip_secret;
  if (_baseUser && String(_baseUser.id) === String(currentUser.id)) {
    _baseUser.firm_id = currentUser.firm_id;
    _baseUser.role = currentUser.role;
    _baseUser.name = currentUser.name;
    _baseUser.firm_name = currentUser.firm_name;
    _baseUser.session_token = currentUser.session_token || _baseUser.session_token;
    localStorage.setItem('mb_base_session', JSON.stringify(_baseUser));
  }
  const sessionCopy = { ...currentUser };
  delete sessionCopy.sip_secret;
  localStorage.setItem('mb_session', JSON.stringify(sessionCopy));
  if (firmChanged) {
    const roleEl = document.getElementById('tb-urole');
    if (roleEl && currentUser.firm_name) {
      const suffix = ` · ${currentUser.firm_name}`;
      if (!String(roleEl.textContent || '').includes(currentUser.firm_name)) {
        roleEl.textContent = String(roleEl.textContent || currentUser.role || '').replace(/\s·\s.*$/, '') + suffix;
      }
    }
  }
}

async function mbWhoami() {
  try {
    const rows = await sb('rpc/mb_whoami', { method: 'POST', body: '{}' });
    if (Array.isArray(rows)) return rows[0] || null;
    return rows || null;
  } catch (_) {
    return { _error: true };
  }
}

async function mbEnsureSession(opts = {}) {
  if (!currentUser?.id) return false;
  if (!opts.force && Date.now() - _mbWhoamiAt < 15000 && currentUser.firm_id) return true;
  let me = await mbWhoami();
  if (me?._error) return true;
  if (!me?.user_id) {
    const baseTok = _baseUser?.session_token;
    const curTok = currentUser.session_token;
    const sameUser = _baseUser && String(_baseUser.id) === String(currentUser.id);
    if (sameUser && baseTok && baseTok !== curTok) {
      currentUser.session_token = baseTok;
      me = await mbWhoami();
      if (me?._error) return true;
    }
  }
  if (!me?.user_id) {
    const replaced = mbSingleSessionRole(currentUser?.role) && await mbSessionReplaced();
    mbDropDeadSession(replaced ? 'elsewhere' : '');
    return false;
  }
  mbApplyWhoami(me);
  _mbWhoamiAt = Date.now();
  return true;
}

async function bootApp() {
if (typeof mbApplyChartTheme === 'function') mbApplyChartTheme();
if (!(await mbEnsureSession({ force: true }))) return;
if (!currentUser) return;
mbWatchSingleSession();
if (!currentUser.initials) currentUser.initials = (currentUser.name||'?').charAt(0).toUpperCase();
document.getElementById('tb-av').textContent = currentUser.initials.charAt(0);
document.getElementById('tb-uname').textContent = currentUser.name;
const isAdmin = mbIsFirmAdmin();
if (typeof mbApplyNavAccess === 'function') mbApplyNavAccess();
if (typeof mbRestoreFirmPick === 'function') mbRestoreFirmPick();
mbPaintTopFirm();
navigate(typeof mbBootPage === 'function' ? mbBootPage() : (typeof mbHomePage === 'function' ? mbHomePage(currentUser.role) : 'dialer'));
void mbFinishBoot(isAdmin);
}

async function mbFinishBoot(isAdmin) {
try {
if (typeof mbReclaimSlotHold === 'function') await mbReclaimSlotHold();
} catch (_) {}
if (mbIsSuperAdmin()) { loadAllFirms(); }
loadFirmCallHours(); // arama kısıtlamalarını yükle
if (typeof loadFirmAppointmentGoals === 'function') void loadFirmAppointmentGoals();
if (typeof loadFirmDialerSettingsCache === 'function') void loadFirmDialerSettingsCache();
if (typeof loadIncomingCallsSettingsPage === 'function') void loadIncomingCallsSettingsPage();
if (typeof applyFeatureFlagsOnBoot === 'function') applyFeatureFlagsOnBoot().catch(() => {});
if (isAdmin || currentUser.role === 'agent') {
updateTopbarStats();
// 45 sn: üst bar canlısı dialer ile daha az yarışır.
setInterval(updateTopbarStats, 45000);
}
if (typeof mbStartLinePing === 'function') mbStartLinePing();
loadWvBadge();
if (typeof refreshUserPagePerms === 'function') refreshUserPagePerms().catch(() => {});
if (typeof mbLoadUiPrefs === 'function') mbLoadUiPrefs().catch(() => {});
if (typeof mbLogoBootRemote === 'function') mbLogoBootRemote().catch(() => {});
if (typeof mbMascotDefaultBoot === 'function') mbMascotDefaultBoot().catch(() => {});
if (typeof initChat === 'function') initChat();
if (typeof initNotificationCenter === 'function') initNotificationCenter();
initRTCListener();
localStorage.removeItem('mb-sip-pass');
try {
  if (typeof mbBootFirmIntegrations === 'function') {
    const line = await mbBootFirmIntegrations();
    const sipOk = line?.voice_provider === 'sip'
      && line?.sip_host && line?.sip_ext_user && line?.sip_ext_pass && line?.sip_wss;
    const telnyxOk = line?.voice_provider !== 'sip' && line?.sip_username && line?.sip_password;
    if (!sipOk && !telnyxOk) updateConnectionStatus('disconnected');
  } else {
    updateConnectionStatus('disconnected');
  }
} catch (e) {
  updateConnectionStatus('disconnected');
}
if (typeof reloadMascotStateForUser === 'function') reloadMascotStateForUser();
if (typeof mbAnnouncePresence === 'function') mbAnnouncePresence();
if (typeof uzakWatchStart === 'function') uzakWatchStart();
}

// ── Süper Admin Global Firma Seçici ──────────────────
function isSuperAdmin() { return mbIsSuperAdmin(); }

async function _syncOwnAgentPresence(status) {
  if (!currentUser?.id || window.MB_PASSIVE_VIEW) return;
  const dial = ['agent', 'qc', 'firm_admin', 'admin', 'super_admin'].includes(currentUser.role || '');
  if (!dial || !currentUser.firm_id) {
    await sb(`agent_sessions?agent_id=eq.${currentUser.id}`, {
      method: 'DELETE',
      prefer: 'return=minimal',
    }).catch(() => {});
    return;
  }
  if (typeof upsertAgentSession === 'function') {
    await upsertAgentSession({
      agent_id: currentUser.id,
      agent_name: currentUser.name,
      firm_id: currentUser.firm_id,
      status: status || 'offline',
      last_seen: new Date().toISOString(),
    });
    if ((status || 'offline') !== 'offline' && typeof mbStartPresenceBeat === 'function') mbStartPresenceBeat();
  }
}

function mbRestoreFirmPick() {
  if (typeof mbIsSuperAdmin !== 'function' || !mbIsSuperAdmin() || _impersonation) return;
  try {
    const saved = localStorage.getItem('mb_firm_pick') || '';
    if (saved) _selectedFirmId = saved;
  } catch (e) {}
}

function mbRememberFirmPick() {
  if (typeof mbIsSuperAdmin !== 'function' || !mbIsSuperAdmin() || _impersonation) return;
  try {
    const id = _selectedFirmId || '';
    if (!id) {
      localStorage.removeItem('mb_firm_pick');
      localStorage.removeItem('mb_firm_pick_name');
      return;
    }
    const hit = (_allFirms || []).find((f) => String(f.id) === String(id));
    localStorage.setItem('mb_firm_pick', id);
    if (hit?.name) localStorage.setItem('mb_firm_pick_name', hit.name);
  } catch (e) {}
}

function mbFirmLabel() {
  if (!currentUser) return '';
  if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) || _impersonation) {
    return currentUser.firm_name || '';
  }
  const id = _selectedFirmId || '';
  if (!id) return typeof t === 'function' ? t('nav.firm_all') : 'Tüm firmalar';
  const hit = (_allFirms || []).find((f) => String(f.id) === String(id));
  if (hit?.name) return hit.name;
  try { return localStorage.getItem('mb_firm_pick_name') || currentUser.firm_name || ''; } catch (e) { return currentUser.firm_name || ''; }
}

function mbPaintTopFirm() {
  const roleEl = document.getElementById('tb-urole');
  if (!roleEl || !currentUser) return;
  const roleName = typeof mbRoleLabel === 'function' ? mbRoleLabel(currentUser.role) : (currentUser.role || '');
  const firm = mbFirmLabel();
  const suffix = firm ? ` · ${firm}` : '';
  const imp = _impersonation ? ` · ${typeof t === 'function' ? t('authx.imp.mode') : 'Temsil Modu'}` : '';
  roleEl.textContent = roleName + suffix + imp;
}

function getActiveFirmId() {
return isSuperAdmin() ? _selectedFirmId : currentUser?.firm_id;
}

/** Süper admin firma seçimini kod tarafında günceller (ör. sohbetten atlama) */
function mbApplySuperFirm(firmId) {
  if (typeof mbIsSuperAdmin !== 'function' || !mbIsSuperAdmin() || _impersonation) return;
  const next = firmId || null;
  const changed = String(next || '') !== String(_selectedFirmId || '');
  _selectedFirmId = next;
  if (typeof mbRememberFirmPick === 'function') mbRememberFirmPick();
  if (typeof mbPaintTopFirm === 'function') mbPaintTopFirm();
  if (typeof mbGeoconOnFirm === 'function') mbGeoconOnFirm();
  document.querySelectorAll('select[id$="-sel"]').forEach((sel) => {
    if (sel.id === 'imp-firm') return;
    const want = next || '';
    if ([...sel.options].some((o) => o.value === want) && sel.value !== want) sel.value = want;
  });
  if (!changed) return;
  const activePage = (document.querySelector('.page.active')?.id || '').replace(/^page-/, '');
  if (activePage && typeof runPageEntry === 'function') runPageEntry(activePage);
}

function setSuperAdminFirmSelection(firmId) {
  if (!mbIsSuperAdmin() || !firmId) return;
  mbApplySuperFirm(firmId);
}

function getFirmFilter(prefix='') {
const fid = getActiveFirmId();
return fid ? `${prefix}firm_id=eq.${fid}` : '';
}

async function loadAllFirms() {
if (!isSuperAdmin()) return;
try {
_allFirms = await sb('firms?select=id,name,slug&order=name.asc') || [];
} catch(e) { _allFirms = []; }
if (_selectedFirmId && !_allFirms.some((f) => String(f.id) === String(_selectedFirmId))) {
  _selectedFirmId = null;
  try { localStorage.removeItem('mb_firm_pick'); localStorage.removeItem('mb_firm_pick_name'); } catch (e) {}
}
if (typeof mbPaintTopFirm === 'function') mbPaintTopFirm();
}

function renderFirmSelector(containerId, callbackFn) {
const el = document.getElementById(containerId);
if (!el) return;
if (!isSuperAdmin()) { el.innerHTML = ''; return; }
const onChange = function() {
  const next = this.value || null;
  if (next === (_selectedFirmId || null)) return;
  _selectedFirmId = next;
  if (typeof mbRememberFirmPick === 'function') mbRememberFirmPick();
  if (typeof mbPaintTopFirm === 'function') mbPaintTopFirm();
  if (typeof mbGeoconOnFirm === 'function') mbGeoconOnFirm();
  if (typeof callbackFn === 'function') callbackFn();
};
const buildSelect = () => {
  const selId = `${containerId}-sel`;
  const sig = (_allFirms || []).map((f) => f.id).join(',');
  const existing = document.getElementById(selId);
  if (existing && existing.dataset.firms === sig) {
    existing.onchange = onChange;
    if (document.activeElement !== existing) {
      const want = _selectedFirmId || '';
      if (existing.value !== want) existing.value = want;
    }
    return;
  }
  const names = (_allFirms || []).map((f) => {
    const label = String(f.name || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const id = String(f.id || '').replace(/"/g, '');
    const selected = String(f.id) === String(_selectedFirmId || '') ? ' selected' : '';
    return `<option value="${id}"${selected}>${label}</option>`;
  }).join('');
  el.innerHTML = `
<div style="display:flex;align-items:center;gap:6px;">
<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--text-3);flex-shrink:0;"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
<select class="form-input" id="${selId}" data-firms="${sig}" style="font-size:12px;padding:4px 10px;min-width:160px;">
<option value="" data-tr="Tüm firmalar" data-de="Alle Firmen">${typeof t === 'function' ? t('nav.firm_all') : 'Tüm firmalar'}</option>
${names}
</select>
</div>`;
  const sel = document.getElementById(selId);
  if (sel) sel.onchange = onChange;
};
if (!_allFirms.length) {
sb('firms?select=id,name,slug&order=name.asc').then(firms => {
_allFirms = firms || [];
if (_selectedFirmId && !_allFirms.some((f) => String(f.id) === String(_selectedFirmId))) {
  _selectedFirmId = null;
  try { localStorage.removeItem('mb_firm_pick'); localStorage.removeItem('mb_firm_pick_name'); } catch (e) {}
}
if (typeof mbPaintTopFirm === 'function') mbPaintTopFirm();
buildSelect();
}).catch(() => buildSelect());
} else {
buildSelect();
}
}

function canUseImpersonation() {
  return mbIsSuperAdmin(_baseUser?.role || currentUser?.role);
}

function handleTopbarUserClick() {
  if (canUseImpersonation()) {
    openImpersonationModal();
    return;
  }
  navigate('settings');
}

function _escHtml(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function openImpersonationModal() {
  if (!canUseImpersonation()) return navigate('settings');
  document.getElementById('m-impersonation')?.remove();
  const firms = (_allFirms && _allFirms.length) ? _allFirms : (await sb('firms?select=id,name&order=name.asc').catch(() => []));
  _allFirms = firms || [];
  const activeFirmId = _impersonation?.firm_id || _selectedFirmId || '';
  const allLabel = typeof t === 'function' ? t('nav.firm_all') : 'Tüm firmalar';
  const hint = typeof t === 'function' ? t('imp.hint') : 'Firma seçince temsil olmadan o firmanın verisinde çalışırsınız. Kullanıcı seçip temsil başlatırsanız o kişi olursunuz.';
  const say = (k, fb) => (typeof t === 'function' ? t(k) : fb);
  const ov = document.createElement('div');
  ov.id = 'm-impersonation';
  ov.className = 'modal-overlay open';
  ov.innerHTML = `<div class="modal" style="max-width:560px;">
<div class="modal-hdr">
  <div class="modal-title">${_escHtml(say('authx.imp.title', 'Süper Admin Test Temsili'))}</div>
  <button class="modal-close" onclick="closeImpersonationModal()">✕</button>
</div>
<div style="padding:14px 20px;display:flex;flex-direction:column;gap:10px;">
  <div class="jm-hint" style="margin:0;">${_escHtml(hint)}</div>
  <div class="form-row">
    <label class="form-label">${_escHtml(say('authx.imp.firm', 'Firma'))}</label>
    <select id="imp-firm" class="form-input" onchange="onImpersonationFirmChange(true)">
      <option value="" data-tr="Tüm firmalar" data-de="Alle Firmen" ${activeFirmId ? '' : 'selected'}>${_escHtml(allLabel)}</option>
      ${_allFirms.map((f) => `<option value="${_escHtml(f.id)}" ${String(f.id)===String(activeFirmId)?'selected':''}>${_escHtml(f.name || f.id)}</option>`).join('')}
    </select>
  </div>
  <div class="form-row">
    <label class="form-label">${_escHtml(say('authx.imp.user', 'Kullanıcı'))}</label>
    <select id="imp-user" class="form-input"><option value="">${_escHtml(say('ui.loading', 'Yükleniyor…'))}</option></select>
  </div>
  <div id="imp-info" style="font-size:12px;color:var(--text-3);"></div>
</div>
<div class="modal-footer">
  <button class="btn btn-ghost" onclick="navigate('settings'); closeImpersonationModal();">${_escHtml(say('uix.page.settings', 'Ayarlar'))}</button>
  <button class="btn btn-ghost" onclick="stopImpersonation()" ${_impersonation ? '' : 'disabled'}>${_escHtml(say('authx.imp.stop', 'Temsili Durdur'))}</button>
  <button class="btn btn-primary" onclick="applyImpersonation()">${_escHtml(say('authx.imp.start', 'Temsili Başlat'))}</button>
</div>
</div>`;
  ov.onclick = (e) => { if (e.target === ov) closeImpersonationModal(); };
  document.body.appendChild(ov);
  await onImpersonationFirmChange(false);
}

function closeImpersonationModal() {
  document.getElementById('m-impersonation')?.remove();
}

async function onImpersonationFirmChange(applyFirm) {
  const firmId = document.getElementById('imp-firm')?.value || '';
  const userSel = document.getElementById('imp-user');
  const info = document.getElementById('imp-info');
  if (!userSel) return;
  if (applyFirm && !_impersonation && typeof mbApplySuperFirm === 'function') mbApplySuperFirm(firmId);
  if (!firmId) {
    const wait = typeof t === 'function' ? t('imp.user_all') : 'Temsil için önce bir firma seçin';
    userSel.innerHTML = `<option value="">${_escHtml(wait)}</option>`;
    if (info) info.textContent = _impersonation
      ? _mbImpActiveText()
      : (typeof t === 'function' ? t('imp.watching_all') : 'Temsil yok. Tüm firmalara kendi hesabınızla bakıyorsunuz.');
    return;
  }
  userSel.innerHTML = `<option value="">${_escHtml(typeof t === 'function' ? t('ui.loading') : 'Yükleniyor…')}</option>`;
  const users = await sb(`users?firm_id=eq.${firmId}&is_active=eq.true&select=id,name,email,role,firm_id&order=name.asc`).catch(() => []);
  userSel.innerHTML = (users || []).map((u) => {
    const selected = _impersonation?.user_id === u.id ? 'selected' : '';
    return `<option value="${_escHtml(u.id)}" ${selected}>${_escHtml(u.name)} · ${_escHtml(u.role)} · ${_escHtml(u.email || '')}</option>`;
  }).join('') || `<option value="">${_escHtml(typeof t === 'function' ? t('authx.imp.no_users') : 'Aktif kullanıcı yok')}</option>`;
  if (info) info.textContent = _impersonation
    ? _mbImpActiveText()
    : (typeof t === 'function' ? t('imp.watching_firm') : 'Temsil yok. Bu firmanın verisine kendi hesabınızla bakıyorsunuz.');
}

function _mbImpActiveText() {
  const role = _impersonation?.role || '';
  const vars = { name: _impersonation?.name || '', role: typeof mbRoleLabel === 'function' ? mbRoleLabel(role) : role };
  if (typeof tReplace === 'function') return tReplace('authx.imp.active', vars);
  return `Aktif: ${vars.name} (${vars.role})`;
}

function persistImpersonationState() {
  const sessionCopy = { ...currentUser };
  delete sessionCopy.sip_secret;
  localStorage.setItem('mb_session', JSON.stringify(sessionCopy));
  if (_baseUser) localStorage.setItem('mb_base_session', JSON.stringify(_baseUser));
  if (_impersonation) localStorage.setItem('mb_impersonation', JSON.stringify(_impersonation));
  else localStorage.removeItem('mb_impersonation');
}

async function applyImpersonation() {
  if (!canUseImpersonation()) return;
  const firmId = document.getElementById('imp-firm')?.value || '';
  const userId = document.getElementById('imp-user')?.value || '';
  if (!firmId || !userId) { toast('Firma ve kullanıcı seçin', 'warn'); return; }
  const users = await sb(`users?id=eq.${userId}&select=id,name,email,role,firm_id&limit=1`).catch(() => []);
  const u = users?.[0];
  if (!u) { toast('Kullanıcı bulunamadı', 'err'); return; }
  const firmName = (_allFirms.find((f) => String(f.id) === String(u.firm_id))?.name) || '';
  _impersonation = {
    user_id: u.id,
    firm_id: u.firm_id,
    name: u.name,
    role: u.role,
    email: u.email || '',
    firm_name: firmName
  };
  _selectedFirmId = u.firm_id || _selectedFirmId;
  currentUser = {
    id: u.id,
    firm_id: u.firm_id,
    email: u.email || '',
    name: u.name || 'Temsil',
    role: u.role || 'agent',
    firm_name: firmName,
    initials: (u.name || 'T').charAt(0).toUpperCase(),
    session_token: _baseUser?.session_token || ''
  };
  persistImpersonationState();
  closeImpersonationModal();
  bootApp();
  toast(currentLang === 'de' ? `Vertretung aktiv: ${u.name}` : `Temsil aktif: ${u.name}`, 'ok');
}

function stopImpersonation() {
  if (!_impersonation || !_baseUser) return;
  const firmSel = document.getElementById('imp-firm');
  currentUser = { ..._baseUser };
  _impersonation = null;
  if (firmSel) _selectedFirmId = firmSel.value || null;
  if (typeof mbRememberFirmPick === 'function') mbRememberFirmPick();
  persistImpersonationState();
  closeImpersonationModal();
  bootApp();
  toast('Temsil modu kapatıldı', 'ok');
}

// API keylerini başta yükle
_googleApiKey = localStorage.getItem('mb_google_key') || DEFAULT_GOOGLE_KEY;

function _isValidSessionUserShape(u) {
  if (!u || typeof u !== 'object') return false;
  const roles = typeof mbKnownRoles === 'function' ? mbKnownRoles() : [];
  if (!u.id || !isValidUUID?.(u.id)) return false;
  if (!u.email || typeof u.email !== 'string') return false;
  if (!u.name || typeof u.name !== 'string') return false;
  if (!u.role || !roles.includes(u.role)) return false;
  if (u.firm_id && !isValidUUID?.(u.firm_id)) return false;
  return true;
}

function _hasSessionToken(u) {
  return typeof u?.session_token === 'string' && u.session_token.length >= 32;
}

function _clearSessionStorageSafe() {
  localStorage.removeItem('mb_session');
  localStorage.removeItem('mb_base_session');
  localStorage.removeItem('mb_impersonation');
}

// Sayfa yenilenince session geri yükle
(function restoreSession() {
try {
const saved = localStorage.getItem('mb_session');
if (saved) {
currentUser = JSON.parse(saved);
if (!_isValidSessionUserShape(currentUser)) {
_clearSessionStorageSafe();
currentUser = null;
return;
}
const baseSaved = localStorage.getItem('mb_base_session');
_baseUser = baseSaved ? JSON.parse(baseSaved) : { ...currentUser };
if (!_isValidSessionUserShape(_baseUser)) _baseUser = { ...currentUser };
if (!_hasSessionToken(_baseUser) && _hasSessionToken(currentUser)) _baseUser.session_token = currentUser.session_token;
if (!_hasSessionToken(currentUser) && _hasSessionToken(_baseUser)) currentUser.session_token = _baseUser.session_token;
if (String(_baseUser?.id || '') === String(currentUser?.id || '') && _hasSessionToken(currentUser)) {
  _baseUser.session_token = currentUser.session_token;
}
if (!_hasSessionToken(currentUser)) {
_clearSessionStorageSafe();
currentUser = null;
_baseUser = null;
return;
}
const impSaved = localStorage.getItem('mb_impersonation');
_impersonation = impSaved ? JSON.parse(impSaved) : null;
mbPaintSessionShell();
if (document.readyState === 'loading') {
document.addEventListener('DOMContentLoaded', mbStartBoot);
setTimeout(mbStartBoot, 4000);
} else mbStartBoot();
}
} catch(e) { _clearSessionStorageSafe(); }
})();

function mbPaintSessionShell() {
  const login = document.getElementById('page-login');
  const app = document.getElementById('app');
  if (!login || !app || !currentUser) return false;
  login.style.display = 'none';
  app.style.display = 'flex';
  return true;
}

let _mbBootStarted = false;
function mbStartBoot() {
  if (_mbBootStarted || !currentUser) return;
  _mbBootStarted = true;
  bootApp();
}

function mbLoginInk(el) {
  if (!el || el.dataset.inked === '1') return;
  let n = 0;
  const walk = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === 3) {
        const text = child.textContent || '';
        if (!text.trim()) return;
        const frag = document.createDocumentFragment();
        for (const ch of text) {
          if (ch.trim() === '') {
            frag.appendChild(document.createTextNode(ch));
            continue;
          }
          const span = document.createElement('span');
          span.className = 'login-ink';
          span.style.setProperty('--i', String(n));
          span.textContent = ch;
          frag.appendChild(span);
          n += 1;
        }
        child.replaceWith(frag);
      } else if (child.nodeType === 1 && !child.classList.contains('login-ink')) {
        walk(child);
      }
    });
  };
  walk(el);
  el.dataset.inked = '1';
}

function mbLoginIntroCard() {
  const cardEl = document.querySelector('#page-login .login-card');
  if (!cardEl) return null;
  const card = cardEl.getBoundingClientRect();
  if (card.width < 40 || card.height < 40) return null;
  return card;
}

function mbPlayLoginIntro() {
  const page = document.getElementById('page-login');
  const morph = document.getElementById('login-intro-morph');
  const shape = document.getElementById('login-intro-shape');
  if (!page || !morph || !shape) return;
  if (window._loginIntroTimers) window._loginIntroTimers.forEach((id) => clearTimeout(id));
  window._loginIntroTimers = [];
  const eyes = [...shape.querySelectorAll('.login-intro-eye')];
  const stopMotion = () => {
    shape.getAnimations?.().forEach((anim) => anim.cancel());
    eyes.forEach((el) => el.getAnimations?.().forEach((anim) => anim.cancel()));
  };
  stopMotion();
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const classic = page.classList.contains('login-classic');
  const hidden = page.style.display === 'none';
  const hasSession = !!localStorage.getItem('mb_session');
  const revealAll = () => {
    page.classList.remove('is-login-playing');
    page.classList.add('is-login-shown', 'is-login-box', 'is-login-fill', 'is-login-write');
  };
  if (reduce || classic || hidden || hasSession) {
    revealAll();
    morph.style.opacity = '';
    morph.style.transition = '';
    shape.style.cssText = '';
    eyes.forEach((el) => { el.style.cssText = ''; });
    return;
  }
  const card = mbLoginIntroCard();
  if (!card) {
    revealAll();
    return;
  }
  page.classList.add('is-login-playing');
  page.classList.remove('is-login-shown', 'is-login-box', 'is-login-fill', 'is-login-write');
  morph.style.transition = 'none';
  morph.style.opacity = '1';
  const ew = 104;
  const eh = 196;
  const gap = 36;
  const spread = ew + gap;
  const ease = 'cubic-bezier(.45,0,.2,1)';
  const shadow = '0 24px 60px rgba(15, 23, 42, 0.28)';
  shape.style.position = 'fixed';
  shape.style.left = `${window.innerWidth / 2}px`;
  shape.style.top = `${window.innerHeight / 2}px`;
  shape.style.width = '0';
  shape.style.height = '0';
  shape.style.margin = '0';
  shape.style.background = 'transparent';
  shape.style.transformOrigin = '0 0';
  shape.style.transform = 'translate(0px, 0px) rotate(-38deg)';
  eyes.forEach((el, i) => {
    const side = i === 0 ? -1 : 1;
    el.style.position = 'absolute';
    el.style.left = `${side * spread / 2 - ew / 2}px`;
    el.style.top = `${-eh / 2}px`;
    el.style.width = `${ew}px`;
    el.style.height = `${eh}px`;
    el.style.margin = '0';
    el.style.borderRadius = '999px';
    el.style.background = '#fff';
    el.style.boxShadow = i === 0 ? shadow : 'none';
    el.style.transformOrigin = 'center center';
    el.style.transform = 'scaleY(1)';
    el.style.opacity = '0';
    el.style.animation = 'none';
  });
  eyes.forEach((el) => {
    el.animate([
      { offset: 0, opacity: 0, transform: 'scaleY(1)' },
      { offset: 0.14, opacity: 1, transform: 'scaleY(1)' },
      { offset: 0.46, opacity: 1, transform: 'scaleY(1)' },
      { offset: 0.58, opacity: 1, transform: 'scaleY(0.08)' },
      { offset: 0.72, opacity: 1, transform: 'scaleY(1)' },
      { offset: 1, opacity: 1, transform: 'scaleY(1)' }
    ], { duration: 1200, easing: 'ease', fill: 'forwards' });
  });
  const bigEye = (c) => {
    const h = Math.round(c.height);
    const w = Math.round(h * (ew / eh));
    return { w, h };
  };
  const merge = window.setTimeout(() => {
    const c = mbLoginIntroCard() || card;
    const big = bigEye(c);
    eyes.forEach((el, i) => {
      const side = i === 0 ? -1 : 1;
      el.animate([
        {
          left: `${side * spread / 2 - ew / 2}px`,
          top: `${-eh / 2}px`,
          width: `${ew}px`,
          height: `${eh}px`,
          borderRadius: '999px'
        },
        {
          left: `${-big.w / 2}px`,
          top: `${-big.h / 2}px`,
          width: `${big.w}px`,
          height: `${big.h}px`,
          borderRadius: '999px'
        }
      ], { duration: 780, easing: ease, fill: 'forwards' });
    });
  }, 1200);
  const turn = window.setTimeout(() => {
    const c = mbLoginIntroCard() || card;
    const dx = (c.left + c.width / 2) - window.innerWidth / 2;
    const dy = (c.top + c.height / 2) - window.innerHeight / 2;
    shape.animate([
      { transform: 'translate(0px, 0px) rotate(-38deg)' },
      { transform: `translate(${dx}px, ${dy}px) rotate(0deg)` }
    ], { duration: 620, easing: ease, fill: 'forwards' });
  }, 1980);
  const open = window.setTimeout(() => {
    const c = mbLoginIntroCard() || card;
    const big = bigEye(c);
    eyes.forEach((el) => {
      el.animate([
        {
          left: `${-big.w / 2}px`,
          top: `${-big.h / 2}px`,
          width: `${big.w}px`,
          height: `${big.h}px`,
          borderRadius: `${Math.round(big.w / 2)}px`
        },
        {
          left: `${-c.width / 2}px`,
          top: `${-c.height / 2}px`,
          width: `${c.width}px`,
          height: `${c.height}px`,
          borderRadius: '22px'
        }
      ], { duration: 560, easing: ease, fill: 'forwards' });
    });
  }, 2600);
  const settle = window.setTimeout(() => {
    page.classList.add('is-login-box');
    morph.style.transition = 'opacity .45s ease';
    requestAnimationFrame(() => { morph.style.opacity = '0'; });
  }, 3180);
  const fill = window.setTimeout(() => {
    page.classList.add('is-login-fill');
  }, 3600);
  const write = window.setTimeout(() => {
    mbLoginInk(page.querySelector('.login-brand-name'));
    mbLoginInk(page.querySelector('.login-version'));
    page.classList.add('is-login-write', 'is-login-shown');
  }, 4780);
  window._loginIntroTimers = [merge, turn, open, settle, fill, write];
}

const MB_LOGIN_THEMES = ['aurora', 'noel', 'noel-gold', 'noel-pine', 'night', 'ember', 'sea'];

function mbLoginThemeName(theme) {
  return MB_LOGIN_THEMES.includes(theme) ? theme : 'aurora';
}

function mbApplyLoginTheme(theme) {
  const page = document.getElementById('page-login');
  if (!page) return 'aurora';
  const name = mbLoginThemeName(theme);
  page.classList.toggle('is-login-noel', name.indexOf('noel') === 0);
  page.dataset.loginTheme = name;
  return name;
}

async function mbPrimeLoginTheme() {
  let theme = 'aurora';
  try { theme = localStorage.getItem('mb_login_theme') || 'aurora'; } catch (_) {}
  mbApplyLoginTheme(theme);
  if (typeof SB_URL !== 'string' || typeof SB_KEY !== 'string') return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 700);
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/mb_login_theme`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (!res.ok) return;
    const saved = await res.json();
    if (typeof saved === 'string' && saved) {
      const name = mbApplyLoginTheme(saved);
      try { localStorage.setItem('mb_login_theme', name); } catch (_) {}
    }
  } catch (_) {}
  finally { clearTimeout(timer); }
}

function mbPickLoginTheme(theme) {
  document.querySelectorAll('[data-login-theme]').forEach((btn) => {
    btn.classList.toggle('is-on', btn.dataset.loginTheme === theme);
  });
}

async function mbLoadLoginThemeForm() {
  let theme = 'aurora';
  try { theme = localStorage.getItem('mb_login_theme') || 'aurora'; } catch (_) {}
  if (typeof sb === 'function') {
    try {
      const rows = await sb('firms?id=eq.00000000-0000-0000-0000-000000000001&select=settings:settings_public');
      const saved = rows?.[0]?.settings?.login_theme;
      if (MB_LOGIN_THEMES.includes(saved)) theme = saved;
    } catch (_) {}
  }
  mbPickLoginTheme(theme);
}

async function mbSaveLoginTheme() {
  if (typeof mbIsSuperAdmin === 'function' && !mbIsSuperAdmin()) return;
  const theme = mbLoginThemeName(document.querySelector('[data-login-theme].is-on')?.dataset.loginTheme);
  mbApplyLoginTheme(theme);
  try { localStorage.setItem('mb_login_theme', theme); } catch (_) {}
  if (typeof sb !== 'function') return;
  try {
    const firms = await sb('firms?select=id,settings:settings_public');
    for (const firm of firms || []) {
      if (!firm?.id) continue;
      const prev = firm.settings && typeof firm.settings === 'object' ? firm.settings : {};
      await sb(`firms?id=eq.${firm.id}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ settings: { ...prev, login_theme: theme } }),
      });
    }
    const savedKey = theme === 'aurora' ? 'login.theme.savedDefault' : 'login.theme.saved';
    if (typeof toast === 'function') toast(typeof t === 'function' ? t(savedKey) : 'Giriş teması kaydedildi', 'success');
  } catch (_) {
    if (typeof toast === 'function') toast(typeof t === 'function' ? t('login.theme.saveFail') : 'Tema bu tarayıcıda duruyor, kayıt yazılamadı', 'warn');
  }
}

(function bootLoginRemember() {
  const run = async () => {
    try { fillLoginRemember(); } catch (_) {}
    try { mbPlayLoginIntro(); } catch (_) {}
    try { await mbPrimeLoginTheme(); } catch (_) {}
  };
  if (document.getElementById('page-login')) run();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();

