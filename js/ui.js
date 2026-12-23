// ─────────────────────────────────────────────
// UI — sidebar, navigasyon, tema, dil, toast, modaller
// ─────────────────────────────────────────────

function escapeHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
try { window.escapeHtml = escapeHtml; } catch (_) {}

/** Operator label: AI staff get a robot badge; humans stay plain. */
function mbIsAiOperator(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.ai_staff_id || row.is_ai === true) return true;
  const work = String(row.work_type || '');
  if (work === 'ai_qc' || work === 'ai_sales' || work.startsWith('ai_')) return true;
  const role = String(row.users?.role || row.role || '');
  return role === 'ai';
}

function mbOperatorName(row, fallback) {
  if (!row || typeof row !== 'object') return fallback || '—';
  const named = String(row.operator_name || row.users?.name || row.agent_name || '').trim();
  if (named) return named;
  return fallback || '—';
}

/** Personel id, oturum kullanıcısı veya adıyla YZ personelinin ses cinsiyeti. */
function mbAiStaffGender(key) {
  const want = String(key || '').trim();
  if (!want) return '';
  const lists = [];
  if (typeof _aiDesk !== 'undefined' && Array.isArray(_aiDesk?.staff)) lists.push(_aiDesk.staff);
  Object.values(window._aiStaffByFirm || {}).forEach((list) => { if (Array.isArray(list)) lists.push(list); });
  for (const list of lists) {
    const hit = list.find((row) => [row?.id, row?.user_id, row?.name].some((v) => v && String(v) === want));
    if (hit) return hit.gender === 'female' ? 'female' : 'male';
  }
  return '';
}

/** Callin göz-kırpan markası — AI / Callin yerlerinde robot yerine. Kadın sesli personelde sağ göz pembe. */
function mbAiMarkHtml(extraClass, who) {
  const gender = who && typeof who === 'object'
    ? (who.gender === 'female' ? 'female' : mbAiStaffGender(who.id || who.user_id || who.name))
    : mbAiStaffGender(who);
  const cls = ['mb-ai-mark', extraClass, gender === 'female' ? 'is-female' : ''].filter(Boolean).join(' ');
  return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 64 64" focusable="false"><g transform="rotate(-38 32 32)"><rect class="mb-ai-mark-l" x="12" y="18" width="16" height="28" rx="8"/><rect class="mb-ai-mark-r" x="36" y="18" width="16" height="28" rx="8"/></g></svg></span>`;
}

function mbOperatorHtml(row, opts) {
  const name = mbOperatorName(row, opts?.fallback);
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const ai = mbIsAiOperator(row);
  const title = ai
    ? (typeof t === 'function' ? t('ai.op.badge') : 'YZ personel')
    : '';
  const cls = ai ? ' mb-op is-ai' : ' mb-op';
  const mark = ai
    ? mbAiMarkHtml('is-blink', row.ai_staff_id || row.agent_id || name)
    : `<i class="ph ${opts?.icon || 'ph-user'}"></i>`;
  return `<span class="${cls.trim()}"${title ? ` title="${esc(title)}"` : ''}>${mark}<span class="mb-op-label">${esc(name)}</span></span>`;
}

/** Sığmayan isim: kayarak geçsin (kampanya pill’leriyle aynı animasyon). */
function mbFitMarquee(el, text) {
  if (!el) return;
  const op = el.querySelector(':scope > .mb-op, .mb-op');
  if (op && el.contains(op)) {
    const icon = op.querySelector(':scope > .mb-ai-mark, :scope > i.ph');
    let label = op.querySelector(':scope > .mb-op-label');
    const raw = String(text ?? el.dataset.full ?? label?.textContent ?? '').trim()
      || [...op.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent || '').join('').trim();
    if (!label) {
      label = document.createElement('span');
      label.className = 'mb-op-label';
      op.replaceChildren();
      if (icon) op.appendChild(icon);
      op.appendChild(label);
    }
    if (el.dataset.full === raw && label.classList.contains('is-slide') && el.clientWidth > 0) return;
    el.dataset.full = raw;
    label.textContent = raw;
    label.classList.remove('is-slide');
    label.style.removeProperty('--slide');
    label.style.animationDuration = '';
    el.classList.remove('is-slide');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const iconW = icon ? icon.offsetWidth + 4 : 0;
    const room = Math.max(0, el.clientWidth - iconW);
    if (reduce || room <= 0 || label.scrollWidth <= room + 2) return;
    const dist = Math.max(0, label.scrollWidth - room);
    if (dist < 2) return;
    label.style.setProperty('--slide', `-${dist}px`);
    label.style.animationDuration = `${Math.min(14000, Math.max(4500, dist * 35))}ms`;
    label.classList.add('is-slide');
    el.classList.add('is-slide');
    return;
  }
  if (typeof opsFitMarquee === 'function') {
    opsFitMarquee(el, text ?? el.dataset.full ?? el.textContent ?? '');
    return;
  }
  const label = String(text ?? el.dataset.full ?? el.textContent ?? '');
  if (el.dataset.full === label && el.clientWidth > 0 && (el.classList.contains('is-slide') || el.scrollWidth <= el.clientWidth + 2)) return;
  el.dataset.full = label;
  el.classList.remove('is-slide');
  el.style.removeProperty('--slide');
  el.textContent = label;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || el.clientWidth <= 0 || el.scrollWidth <= el.clientWidth + 2) return;
  const inner = document.createElement('i');
  inner.textContent = label;
  el.replaceChildren(inner);
  const dist = Math.max(0, inner.offsetWidth - el.clientWidth);
  if (dist < 2) {
    el.textContent = label;
    return;
  }
  el.style.setProperty('--slide', `-${dist}px`);
  inner.style.animationDuration = `${Math.min(14000, Math.max(4500, dist * 35))}ms`;
  el.classList.add('is-slide');
}

function mbFitLiveNames(root) {
  const host = root || document;
  host.querySelectorAll('.sup-agent-name, .live-name').forEach((el) => {
    const line = el.closest('.live-line, .sup-card, tr');
    const offline = !!line && [...line.classList].some((name) => name.endsWith('--offline'));
    if (offline) {
      el.classList.remove('is-slide');
      el.style.removeProperty('--slide');
      const full = el.dataset.full || el.textContent || '';
      if (full) el.textContent = full;
      return;
    }
    mbFitMarquee(el, el.dataset.full || el.textContent || '');
  });
}

/** Sol+sağ göz ve tüm AI markaları aynı anda kırsın. */
function mbAiMarkLockBlink(root) {
  const scope = root || document;
  const anims = [];
  const pick = (el) => {
    el.getAnimations().forEach((anim) => {
      if (anim.animationName === 'mbLogoBlink' || anim.animationName === 'mbLogoBlinkAlt') anims.push(anim);
    });
  };
  scope.querySelectorAll('.mb-ai-mark.is-blink .mb-ai-mark-l, .mb-ai-mark.is-blink .mb-ai-mark-r').forEach(pick);
  document.querySelectorAll('.tb-logo.is-blink .tb-logo-eye').forEach(pick);
  if (!anims.length) return;
  let start = anims.find((a) => a.startTime != null)?.startTime;
  if (start == null) start = document.timeline?.currentTime ?? 0;
  anims.forEach((anim) => { anim.startTime = start; });
}

function mbAfterLivePaint(root) {
  const host = root || document;
  requestAnimationFrame(() => {
    if (typeof mbFitLiveNames === 'function') mbFitLiveNames(host);
    requestAnimationFrame(() => {
      mbAiMarkLockBlink(host);
      setTimeout(() => mbAiMarkLockBlink(host), 40);
    });
  });
}
try {
  window.mbIsAiOperator = mbIsAiOperator;
  window.mbOperatorName = mbOperatorName;
  window.mbOperatorHtml = mbOperatorHtml;
  window.mbAiMarkHtml = mbAiMarkHtml;
  window.mbAiStaffGender = mbAiStaffGender;
  window.mbFitMarquee = mbFitMarquee;
  window.mbFitLiveNames = mbFitLiveNames;
  window.mbAiMarkLockBlink = mbAiMarkLockBlink;
  window.mbAfterLivePaint = mbAfterLivePaint;
} catch (_) {}

// ── SIDEBAR ──────────────────────────────────
function toggleSidebar() {
const sb   = document.getElementById('sidebar');
const ov   = document.getElementById('sidebar-overlay');
const mob  = window.innerWidth <= 1024;
if (mob) {
const open = sb.classList.contains('open');
if (open) { sb.classList.remove('open'); ov.classList.remove('show'); }
else       { sb.classList.add('open');   ov.classList.add('show'); }
} else {
sb.classList.toggle('collapsed');
}
if (typeof syncGlobalMascotDock === 'function') syncGlobalMascotDock();
}

function closeSidebar() {
document.getElementById('sidebar').classList.remove('open');
document.getElementById('sidebar-overlay').classList.remove('show');
}

window.addEventListener('resize', () => {
if (window.innerWidth > 1024) {
document.getElementById('sidebar-overlay').classList.remove('show');
document.getElementById('sidebar').classList.remove('open');
}
});

// ── NAVIGATION ───────────────────────────────
function _mbPageFn(name) {
  try {
    const fn = globalThis[name];
    return typeof fn === 'function' ? fn : null;
  } catch (_) {
    return null;
  }
}

const _NAVIGATE_LOADERS = {
  dashboard: () => {
    _mbPageFn('loadDashboard')?.();
    _mbPageFn('loadJobMarketKpi')?.();
  },
  campaigns: () => { _mbPageFn('loadCampaigns')?.(); },
  queues: () => { _mbPageFn('loadQueuesPage')?.(); },
  agents: () => { _mbPageFn('loadAgents')?.(); },
  stats: () => { _mbPageFn('initStatsFilters')?.(); _mbPageFn('loadStats')?.(); },
  callhistory: () => { _mbPageFn('initCallHistoryFilters')?.(); _mbPageFn('loadCallHistory')?.(); },
  export: () => { _mbPageFn('loadExportTerminPage')?.(); },
  randevular: () => { _mbPageFn('loadRandevularPage')?.(); },
  performance: () => { _mbPageFn('loadPerformancePage')?.(); },
  dialer: () => {
    _mbPageFn('initDialer')?.();
    _mbPageFn('refreshDialerHealthPanel')?.();
    setTimeout(() => _mbPageFn('mbFitAgentCampNames')?.(), 60);
  },
  field: () => {
    _mbPageFn('loadFieldPage')?.();
    _mbPageFn('loadNotificationCenter')?.();
  },
  fieldops: () => { _mbPageFn('loadFieldOpsPage')?.(); },
  jobmarket: () => {
    _mbPageFn('loadJobMarketPage')?.();
    if (_mbPageFn('refreshJobMarketMap')) {
      setTimeout(() => _mbPageFn('refreshJobMarketMap')?.(), 0);
      setTimeout(() => _mbPageFn('refreshJobMarketMap')?.(), 280);
    }
  },
  myhistory: () => { _mbPageFn('initMyHistoryFilters')?.(); _mbPageFn('loadMyHistory')?.(); },
  settings: () => {
    _mbPageFn('loadSavedSettings')?.();
    _mbPageFn('loadRolesPage')?.();
    _mbPageFn('loadIncomingCallsSettingsPage')?.();
    _mbPageFn('loadAppointmentResultsSettings')?.();
    _mbPageFn('loadQcScopeSettings')?.();
    setTimeout(() => _mbPageFn('initSettingsTabs')?.(window.__settingsTab || mbSettingsLastTab() || 'general'), 0);
    _mbPageFn('loadMesaiSettings')?.();
    _mbPageFn('loadCallHoursSettings')?.();
    _mbPageFn('loadGoalSettingsForm')?.();
    _mbPageFn('loadChatSettingsPage')?.();
    _mbPageFn('loadFieldSettingsPage')?.();
    _mbPageFn('loadSmsSettingsPage')?.();
    _mbPageFn('loadFeatureFlagsPage')?.();
    _mbPageFn('loadAuditEventsPage')?.();
    _mbPageFn('loadJobPermissionsSettings')?.();
  },
  wiedervorlage: () => { _mbPageFn('loadWvPage')?.(); },
  blacklist: () => { _mbPageFn('loadBlacklistPage')?.(); },
  qc: () => {
    _mbPageFn('loadQcData')?.();
    _mbPageFn('loadJobMarketQcQueue')?.();
  },
  supervisor: () => { _mbPageFn('loadSupervisorPanel')?.(); },
  firms: () => { _mbPageFn('loadFirmsPage')?.(); },
  spend: () => { _mbPageFn('loadSpendPage')?.(); },
  firmdesk: () => { _mbPageFn('loadFirmDesk')?.(); },
  takvim: () => { _mbPageFn('loadTakvimPage')?.(); },
  leave: () => { _mbPageFn('loadLeavePage')?.(); },
  attendance: () => { _mbPageFn('loadAttendancePage')?.(); },
  muhasebe: () => { _mbPageFn('loadMuhasebePage')?.(); },
  maasim: () => { _mbPageFn('loadMaasimPage')?.(); },
  performansim: () => { _mbPageFn('loadPerformansimPage')?.(); },
  mail: () => { _mbPageFn('loadMailPage')?.(); },
  toplanti: () => { _mbPageFn('loadMeetPage')?.(); },
  competition: () => { _mbPageFn('loadCompetitionPage')?.(); },
  geocon: () => { _mbPageFn('loadGeoconPage')?.(); },
  diagnose: () => { _mbPageFn('loadDiagnosePage')?.(); },
  uzak: () => { _mbPageFn('uzakLoad')?.(); },
  tour: () => {
    _mbPageFn('tourRefresh')?.();
    _mbPageFn('mbLoadAiStaff')?.();
    if (typeof callinDeskStart === 'function') callinDeskStart();
    else if (typeof callinDeskPaint === 'function') callinDeskPaint();
  },
};

function runPageEntry(page) {
  const run = _NAVIGATE_LOADERS[page];
  if (typeof run === 'function') {
    try { run(); } catch (e) { console.error(e); }
  }
  if (typeof syncGlobalMascotDock === 'function') setTimeout(() => syncGlobalMascotDock(), 0);
}

function navigate(page) {
document.getElementById('mb-camp-notif')?.remove();
const pg = document.getElementById(`page-${page}`);
if (!pg) {
  if (typeof toast === 'function') toast(typeof t === 'function' ? t('nav.missing_page') : 'Bu sayfa yok', 'warn');
  return;
}
if (typeof userHasPagePerm === 'function' && Array.isArray(ALL_PAGES) && ALL_PAGES.some((p) => p.key === page) && !userHasPagePerm(page)) {
  if (typeof toast === 'function') toast(typeof t === 'function' ? t('nav.no_perm') : 'Bu sayfa için yetkiniz yok', 'warn');
  return;
}
if (page !== 'supervisor' && typeof unloadSupervisorPanel === 'function') unloadSupervisorPanel();
if (page === 'toplanti') {
  if (typeof meetUnpark === 'function') meetUnpark();
} else if (!(typeof meetPark === 'function' && meetPark())) {
  if (typeof meetHangup === 'function') meetHangup();
}
if (page !== 'agents' && typeof agentsStopPoll === 'function') agentsStopPoll();
if (page !== 'dialer') {
  if (window._qcReviewApptId) selectedOutcome = null;
  window._qcReviewApptId = null;
  if (typeof _qcRestoreOutcomeChrome === 'function') _qcRestoreOutcomeChrome();
  if (typeof closeMicAudioDrawer === 'function') closeMicAudioDrawer();
  if (typeof closeManualDialDrawer === 'function') closeManualDialDrawer();
  if (typeof stopCustEmptyCoach === 'function') stopCustEmptyCoach();
}
document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
document.querySelectorAll('.sb-item').forEach(s => s.classList.remove('active'));
pg.classList.add('active');
const btn = document.querySelector(`.sb-item[onclick="navigate('${page}')"]`)
  || (page === 'takvim' ? document.getElementById('nav-takvim-btn') : null);
if (btn) {
  btn.classList.add('active');
  btn.closest('.sb-group')?.classList.remove('is-collapsed');
}
if (window.innerWidth <= 1024) closeSidebar();
if (page !== 'dialer' && typeof stopInboundTestSimulationScheduler === 'function') stopInboundTestSimulationScheduler();
runPageEntry(page);
if (typeof mbClearToasts === 'function') mbClearToasts();
const notif = document.getElementById('notification-center');
if (notif) notif.style.display = 'none';
if (typeof toggleTeamChat === 'function') toggleTeamChat(false);
if (typeof mbSyncInboundStrip === 'function') mbSyncInboundStrip();
if (typeof mbRefreshOpenBadge === 'function') mbRefreshOpenBadge(false);
if (typeof mbClearNavSearch === 'function') mbClearNavSearch();
if (typeof mbPersonClose === 'function') mbPersonClose();
try {
  localStorage.setItem('mb_last_page', page);
  if (page === 'stats' && window._statsReport) localStorage.setItem('mb_last_report', window._statsReport);
  else localStorage.removeItem('mb_last_report');
} catch (e) {}
}

function mbSettingsStaffRole() {
  return ['agent', 'qc', 'field_agent'].includes(String(currentUser?.role || ''));
}

function mbSettingsAssignGroups() {
  const page = document.getElementById('page-settings');
  if (!page) return;
  const cards = [...page.querySelectorAll('.settings-layout > .card')];
  const groups = {
    general: new Set(['settings-appearance-card']),
    login: new Set(['login-theme-card']),
    logo: new Set(['logo-settings-card']),
    mascot: new Set(['settings-mascot-card', 'mascot-default-card']),
    communication: new Set(['incoming-calls-settings-card', 'chat-settings-card']),
    notifications: new Set(['notif-settings-card']),
    operations: new Set(['settings-goals-card']),
    quality: new Set(['results-settings-card', 'qc-scope-card']),
    takvim: new Set(['default-takvim-firm-card']),
    mesai: new Set(['mesai-plan-card', 'call-hours-card']),
    field: new Set(['field-settings-card']),
    lines: new Set(['buy-tariff-card', 'line-firms-card']),
    system: new Set(['feature-flags-card', 'job-permissions-card', 'audit-log-card', 'roles-card', 'sb-settings']),
  };
  cards.forEach((card) => {
    if (!card.id) return;
    for (const [key, set] of Object.entries(groups)) {
      if (set.has(card.id)) {
        card.dataset.settingsGroup = key;
        break;
      }
    }
  });
}

function initSettingsTabs(preferTab) {
  const page = document.getElementById('page-settings');
  if (!page) return;
  mbSettingsAssignGroups();
  mbSyncSettingsTabs();
  const staff = mbSettingsStaffRole();
  const personal = ['general', 'mascot', 'notifications', 'mobile'];
  const tab = staff
    ? (personal.includes(preferTab) ? preferTab : 'general')
    : (preferTab || 'general');
  window.__settingsTab = '';
  const tabBtn = document.querySelector(`#settings-tabs .settings-tab-btn[data-tab="${tab}"]`);
  setSettingsTab(tabBtn && tabBtn.style.display !== 'none' ? tab : 'general');
  if (tab === 'notifications' && typeof opsEnsureNotifFirmForm === 'function') opsEnsureNotifFirmForm();
}

function mbSettingsTier() {
  if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) return 'super';
  if (typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin()) return 'firm';
  return 'staff';
}

function mbSyncSettingsTabs() {
  const tier = mbSettingsTier();
  const staffTabs = new Set(['general', 'mascot', 'notifications', 'mobile']);
  const firmTabs = new Set([...staffTabs, 'communication', 'quality', 'takvim', 'operations', 'mesai', 'field']);
  const allow = tier === 'super' ? null : (tier === 'firm' ? firmTabs : staffTabs);
  document.querySelectorAll('#settings-tabs .settings-tab-btn').forEach((btn) => {
    btn.style.display = !allow || allow.has(btn.dataset.tab) ? '' : 'none';
  });
  document.querySelectorAll('#settings-tabs .settings-nav-group').forEach((group) => {
    group.hidden = ![...group.querySelectorAll('.settings-tab-btn')].some((btn) => btn.style.display !== 'none');
  });
  const sub = document.getElementById('settings-role-sub');
  if (sub) {
    const copy = {
      staff: ['Tema, renk, maskot ve kendi bildirim sesin.', 'Thema, Farbe, Maskottchen und Ihr eigener Hinweiston.'],
      firm: ['Firmanın iletişimi, kalitesi, takvimi, hedefi, mesaisi ve sahası. Fiyat ve hat süper adminde.', 'Kommunikation, Qualität, Kalender, Ziel, Schicht und Außendienst der Firma. Tarif und Leitungen verwaltet der Super-Admin.'],
      super: ['Tüm ayarlar, hat ve sistem. Fiyat Firmalar sayfasında, firmanın Ücret düğmesinde.', 'Alle Einstellungen, Leitungen und System. Den Tarif finden Sie unter Firmen, Schaltfläche „Tarif“ der Firma.'],
    }[tier];
    sub.dataset.tr = copy[0];
    sub.dataset.de = copy[1];
    const de = typeof currentLang !== 'undefined' && currentLang === 'de';
    sub.textContent = de ? copy[1] : copy[0];
  }
  const active = document.querySelector('#settings-tabs .settings-tab-btn.active');
  if (active && active.style.display === 'none') setSettingsTab('general');
}

function setSettingsTab(tabId) {
  const page = document.getElementById('page-settings');
  if (!page) return;
  const cards = [...page.querySelectorAll('.settings-layout > .card')];
  cards.forEach((card) => {
    const group = card.dataset.settingsGroup || 'operations';
    const hide = group !== tabId;
    card.classList.toggle('settings-card-tab-hidden', hide);
  });
  if (tabId === 'takvim') {
    const card = document.getElementById('default-takvim-firm-card');
    if (card) {
      card.dataset.settingsGroup = 'takvim';
      card.classList.remove('settings-card-tab-hidden');
      card.style.display = '';
    }
  }
  if (tabId === 'general') {
    const look = document.getElementById('settings-appearance-card');
    if (look) {
      look.dataset.settingsGroup = 'general';
      look.classList.remove('settings-card-tab-hidden');
      look.style.display = '';
    }
  }
  if (tabId === 'login' && typeof mbLoadLoginThemeForm === 'function') mbLoadLoginThemeForm();
  if (tabId === 'mascot') {
    const mascot = document.getElementById('settings-mascot-card');
    if (mascot) {
      mascot.dataset.settingsGroup = 'mascot';
      mascot.classList.remove('settings-card-tab-hidden');
      mascot.style.display = '';
    }
  }
  const tabs = page.querySelectorAll('.settings-tab-btn');
  tabs.forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tabId));
  const nav = document.getElementById('settings-tabs');
  const activeBtn = nav?.querySelector('.settings-tab-btn.active');
  if (nav && activeBtn && nav.scrollWidth > nav.clientWidth) {
    nav.scrollLeft += activeBtn.getBoundingClientRect().left - nav.getBoundingClientRect().left - 12;
  }
  if (tabId === 'lines' && typeof mbLoadLineFirms === 'function') mbLoadLineFirms();
  if (tabId === 'mesai' && typeof loadMesaiPlanCard === 'function') loadMesaiPlanCard();
  if (tabId === 'mobile' && typeof mbUiPaint === 'function') mbUiPaint();
  mbRenderSettingsJump(tabId);
  try { localStorage.setItem(mbSettingsTabKey(), tabId); } catch (e) {}
}

function mbSettingsTabKey() {
  return `mb_settings_tab_${currentUser?.id || ''}`;
}

function mbSettingsLastTab() {
  try { return localStorage.getItem(mbSettingsTabKey()) || ''; } catch (e) { return ''; }
}

let _settingsFindHits = [];
let _settingsFindPick = 0;

function _settingsHiddenInCard(el, card) {
  for (let node = el; node && node !== card; node = node.parentElement) {
    if (node.classList.contains('ops-subpane')) {
      const subBtn = card.querySelector(`.ops-subnav button[data-sub="${node.dataset.sub}"]`);
      if (subBtn && getComputedStyle(subBtn).display === 'none') return true;
      continue;
    }
    if (node.hidden || getComputedStyle(node).display === 'none') return true;
  }
  return false;
}

function mbSettingsCollect(raw) {
  const page = document.getElementById('page-settings');
  const loc = typeof currentLang !== 'undefined' && currentLang === 'de' ? 'de-DE' : 'tr-TR';
  const norm = (s) => String(s || '').toLocaleLowerCase(loc).replace(/\s+/g, ' ').trim();
  const q = norm(raw);
  if (!page || q.length < 2) return [];
  mbSettingsAssignGroups();
  let found = [];
  const tabs = {};
  page.querySelectorAll('#settings-tabs .settings-tab-btn').forEach((btn) => {
    if (btn.style.display === 'none' || btn.closest('.settings-nav-group')?.hidden) return;
    tabs[btn.dataset.tab] = btn.querySelector('.settings-nav-txt b')?.textContent?.trim() || btn.textContent.trim();
  });
  const seen = new Set();
  page.querySelectorAll('.settings-layout > .card').forEach((card) => {
    const tab = card.dataset.settingsGroup || 'operations';
    if (!tabs[tab] || card.style.display === 'none') return;
    const targets = [];
    const title = card.querySelector('.card-title')?.textContent?.trim();
    if (title) targets.push({ el: card, text: title });
    card.querySelectorAll('.form-label, label b, [data-tr]').forEach((label) => {
      if (label.matches('[data-tr]') && !label.matches('.form-label, label b')) {
        if (label.children.length || label.closest('button, select, small, .btn, .form-hint, .card-sub, .card-title')) return;
      }
      const text = label.textContent.trim();
      if (!text || text.length > 48) return;
      const el = label.closest('.form-row') || label.closest('label') || label.parentElement || label;
      if (!_settingsHiddenInCard(el, card)) targets.push({ el, text });
    });
    targets.forEach((hit) => {
      const text = norm(hit.text);
      const key = `${tab}|${text}`;
      const at = text.indexOf(q);
      if (at < 0 || seen.has(key)) return;
      seen.add(key);
      const rank = at === 0 ? 0 : (/[\s(/–-]/.test(text[at - 1]) ? 1 : 2);
      found.push({ ...hit, tab, tabName: tabs[tab], rank });
    });
  });
  return found
    .map((hit, i) => ({ hit, i }))
    .sort((a, b) => a.hit.rank - b.hit.rank || a.i - b.i)
    .map(({ hit }) => hit);
}

function mbSettingsFind(raw) {
  const list = document.getElementById('settings-find-list');
  if (!list) return;
  _settingsFindPick = 0;
  if (String(raw || '').trim().length < 2) {
    _settingsFindHits = [];
    list.hidden = true;
    list.innerHTML = '';
    return;
  }
  mbSettingsPrimeMesai(() => {
    const cur = String(document.getElementById('settings-find')?.value || '');
    if (cur.trim().length >= 2) mbSettingsFind(cur);
  });
  _settingsFindHits = mbSettingsCollect(raw).slice(0, 12);
  if (!_settingsFindHits.length) {
    list.innerHTML = `<div class="settings-find-empty">${_uiEsc(t('settings.find.none'))}</div>`;
    list.hidden = false;
    return;
  }
  list.innerHTML = _settingsFindHits.map((hit, i) => `<button type="button" role="option" class="${i === 0 ? 'is-on' : ''}" onmousedown="event.preventDefault()" onclick="mbSettingsFindGo(${i})"><span class="settings-find-tab">${_uiEsc(hit.tabName)}</span><span>${_uiEsc(hit.text)}</span></button>`).join('');
  list.hidden = false;
}

function mbSettingsFindKey(event) {
  const list = document.getElementById('settings-find-list');
  if (event.key === 'Escape') {
    event.target.value = '';
    mbSettingsFind('');
    return;
  }
  if (!_settingsFindHits.length || !list) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    _settingsFindPick = (_settingsFindPick + step + _settingsFindHits.length) % _settingsFindHits.length;
    list.querySelectorAll('button').forEach((btn, i) => btn.classList.toggle('is-on', i === _settingsFindPick));
    list.querySelectorAll('button')[_settingsFindPick]?.scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter') {
    event.preventDefault();
    mbSettingsFindGo(_settingsFindPick);
  }
}

function mbSettingsFindGo(index) {
  const hit = _settingsFindHits[index];
  if (!hit) return;
  const input = document.getElementById('settings-find');
  if (input) input.value = '';
  mbSettingsFind('');
  const tabBtn = document.querySelector(`#settings-tabs .settings-tab-btn[data-tab="${hit.tab}"]`);
  if (tabBtn) tabBtn.click();
  else setSettingsTab(hit.tab);
  const pane = hit.el.closest('.ops-subpane');
  if (pane?.hidden && typeof opsNotifSub === 'function') opsNotifSub(pane.dataset.sub);
  requestAnimationFrame(() => {
    hit.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    hit.el.classList.remove('settings-find-hit');
    void hit.el.offsetWidth;
    hit.el.classList.add('settings-find-hit');
    setTimeout(() => hit.el.classList.remove('settings-find-hit'), 1800);
  });
}

let _mbSetPalHits = [];

// Mesai kartı ilk açılışta geç yüklenir; aramada çıkması için bir kez arka planda hazırla.
function mbSettingsPrimeMesai(done) {
  if (window._mbMesaiPrimed || typeof loadMesaiPlanCard !== 'function') return;
  if (document.querySelector('#settings-tabs .settings-tab-btn[data-tab="mesai"]')?.style.display === 'none') return;
  window._mbMesaiPrimed = true;
  Promise.resolve(loadMesaiPlanCard()).then(() => { if (typeof done === 'function') done(); }).catch(() => {});
}

function mbSettingsPalette(raw) {
  const pop = document.getElementById('sb-set-pop');
  if (!pop) return;
  _mbSetPalHits = [];
  const q = String(raw || '').trim();
  if (q.length >= 2) {
    mbSettingsPrimeMesai(() => {
      const cur = String(document.getElementById('sb-nav-search')?.value || '').trim();
      if (cur.length >= 2) mbSettingsPalette(cur);
    });
  }
  if (q.length >= 2 && !document.getElementById('sidebar')?.classList.contains('collapsed')) {
    _mbSetPalHits = mbSettingsCollect(q).slice(0, 5);
  }
  if (!_mbSetPalHits.length) {
    pop.hidden = true;
    pop.innerHTML = '';
    if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
    return;
  }
  const rows = _mbSetPalHits.map((hit, i) => `<button type="button" class="sb-person-row" data-set-idx="${i}"><span class="sb-person-name">${_uiEsc(hit.text)}</span><span class="sb-person-meta">${_uiEsc(hit.tabName)}</span><span class="sb-person-open">${_uiEsc(t('settings.pal.open'))}</span></button>`).join('');
  pop.innerHTML = `<div class="sb-person-label">${_uiEsc(t('settings.pal.title'))}</div>${rows}`;
  pop.hidden = false;
  mbSettingsPalettePlace();
  if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
}

function mbSettingsPalettePlace() {
  const pop = document.getElementById('sb-set-pop');
  const input = document.getElementById('sb-nav-search');
  if (!pop || pop.hidden || !input) return;
  if (input.offsetParent === null) { pop.hidden = true; return; }
  const r = input.getBoundingClientRect();
  const width = Math.max(160, Math.round(r.width));
  pop.style.width = `${width}px`;
  pop.style.left = `${Math.max(8, Math.min(Math.round(r.left), window.innerWidth - width - 8))}px`;
  const height = pop.offsetHeight || 120;
  const people = document.getElementById('sb-person-pop');
  const pr = people && !people.hidden ? people.getBoundingClientRect() : null;
  const above = (pr ? Math.min(pr.top, r.top) : r.top) - 6 - height;
  pop.style.top = `${Math.round(above >= 8 ? above : (pr ? Math.max(pr.bottom, r.bottom) : r.bottom) + 6)}px`;
}

function mbSettingsPaletteGo(index) {
  const hit = _mbSetPalHits[index];
  if (!hit) return;
  if (typeof mbClearNavSearch === 'function') mbClearNavSearch();
  mbSettingsPalette('');
  if (typeof navigate === 'function') navigate('settings');
  setTimeout(() => {
    _settingsFindHits = [hit];
    mbSettingsFindGo(0);
  }, 320);
}

document.getElementById('sb-set-pop')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-set-idx]');
  if (btn) mbSettingsPaletteGo(Number(btn.getAttribute('data-set-idx')));
});
window.addEventListener('resize', () => mbSettingsPalettePlace());
document.addEventListener('click', (e) => {
  const pop = document.getElementById('sb-set-pop');
  if (!pop || pop.hidden || pop.contains(e.target) || document.getElementById('sb-nav-search')?.contains(e.target)) return;
  mbSettingsPalette('');
});

function mbRenderSettingsJump(tabId) {
  const bar = document.getElementById('settings-jump');
  const page = document.getElementById('page-settings');
  if (!bar || !page) return;
  const cards = [...page.querySelectorAll('.settings-layout > .card')]
    .filter((card) => (card.dataset.settingsGroup || 'operations') === tabId && card.style.display !== 'none');
  const rows = [];
  cards.forEach((card) => {
    card.querySelectorAll(':scope > .form-row, :scope > div > .form-row').forEach((row) => {
      const label = row.querySelector(':scope > .form-label');
      const text = label?.textContent?.trim();
      if (text) rows.push({ row, text });
    });
  });
  if (rows.length < 5) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  bar.innerHTML = '';
  rows.forEach(({ row, text }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = text;
    btn.addEventListener('click', () => row.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    bar.appendChild(btn);
  });
  bar.hidden = false;
}

window._apptResultsByFirm = window._apptResultsByFirm || {};
function _uiEsc(s) {
  return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? '');
}

function mbResultPack(key) {
  const k = typeof _normResultKey === 'function' ? _normResultKey(key) : String(key || '');
  const mapKey = {
    qc_bekleniyor: 'res.qc_bekleniyor',
    basarili: 'res.basarili',
    basarisiz: 'res.basarisiz',
    beklemede: 'res.beklemede',
    ulasilamadi: 'res.ulasilamadi',
    iptal: 'res.iptal',
  }[k];
  if (!mapKey || typeof MB_I18N === 'undefined') return null;
  return { i18n: mapKey, tr: MB_I18N.tr[mapKey], de: MB_I18N.de[mapKey] };
}

function mbResultIsDefault(key, text) {
  const raw = String(text || '').trim();
  const k = typeof _normResultKey === 'function' ? _normResultKey(key) : String(key || '');
  const legacy = k === 'qc_bekleniyor' && (raw === 'QC Bekleniyor' || raw === 'QC ausstehend' || raw === 'KK Bekleniyor');
  if (!raw || raw === k || raw === key || legacy) return true;
  const pack = mbResultPack(key);
  return !!(pack && (raw === pack.tr || raw === pack.de));
}

function mbResultLabel(key, storedLabel, storedDe) {
  const pack = mbResultPack(key);
  const tr = String(storedLabel || '').trim();
  const de = storedDe == null ? '' : String(storedDe).trim();
  const trDefault = mbResultIsDefault(key, tr);
  const deDefault = !de || mbResultIsDefault(key, de);
  if (pack && trDefault && deDefault && typeof t === 'function') return t(pack.i18n);
  const trText = trDefault && pack ? pack.tr : tr;
  const deText = de || (trDefault && pack ? pack.de : '');
  if (typeof mbLangText === 'function') return mbLangText(trText, deText) || key || '';
  const wantDe = typeof currentLang !== 'undefined' && currentLang === 'de';
  return (wantDe ? (deText || trText) : (trText || deText)) || key || '';
}

function mbResultEditPair(row) {
  const pack = mbResultPack(row?.key);
  const tr = String(row?.label || '').trim();
  const deSaved = row?.label_de == null ? '' : String(row.label_de).trim();
  const de = deSaved || (mbResultIsDefault(row?.key, tr) && pack ? pack.de : '');
  return { tr: tr || pack?.tr || '', de };
}

function defaultAppointmentResults() {
  return [
    { key: 'qc_bekleniyor', label: 'Kalite kontrol bekliyor', color: '#2563eb', contact_status: 'qc bekleniyor', auto_move_down: false },
    { key: 'basarili', label: 'Başarılı', color: '#16a34a', contact_status: 'başarılı', auto_move_down: false },
    { key: 'basarisiz', label: 'Başarısız', color: '#dc2626', contact_status: 'başarısız', auto_move_down: true },
    { key: 'beklemede', label: 'Beklemede', color: '#f59e0b', contact_status: 'beklemede', auto_move_down: true },
    { key: 'ulasilamadi', label: 'Ulaşılamadı', color: '#64748b', contact_status: 'ulaşılamadı', auto_move_down: true },
    { key: 'iptal', label: 'İptal', color: '#b91c1c', contact_status: 'iptal', auto_move_down: true },
  ];
}

function _normResultKey(v) {
  return String(v || '')
    .toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
}

function _normalizeResultColor(v) {
  const s = String(v || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : '#64748b';
}

function appointmentResultToContactStatus(resultKey) {
  const k = _normResultKey(resultKey);
  const map = {
    qc_bekleniyor: 'qc bekleniyor',
    basarili: 'başarılı',
    basarisiz: 'başarısız',
    beklemede: 'beklemede',
    ulasilamadi: 'ulaşılamadı',
    iptal: 'iptal',
  };
  return map[k] || k.replaceAll('_', ' ');
}

function contactStatusToAppointmentResult(contactStatus) {
  const s = String(contactStatus || '').toLowerCase().trim();
  const map = {
    'qc bekleniyor': 'qc_bekleniyor',
    'başarılı': 'basarili',
    'başarısız': 'basarisiz',
    'beklemede': 'beklemede',
    'ulaşılamadı': 'ulasilamadi',
    'iptal': 'iptal',
  };
  return map[s] || _normResultKey(s.replaceAll(' ', '_'));
}

async function loadFirmAppointmentResults(fid, force = false) {
  const firmId = fid || getActiveFirmId() || currentUser?.firm_id;
  if (!firmId) return defaultAppointmentResults();
  if (!force && window._apptResultsByFirm[firmId]) return window._apptResultsByFirm[firmId];
  let settings = {};
  try {
    const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`);
    settings = firms?.[0]?.settings || {};
  } catch (e) {
    if (window._apptResultsByFirm[firmId]) return window._apptResultsByFirm[firmId];
    return defaultAppointmentResults();
  }
  const raw = Array.isArray(settings?.appointment_results) ? settings.appointment_results : [];
  const norm = raw.length
    ? raw.map(r => ({
        key: _normResultKey(r?.key),
        label: String(r?.label || r?.key || '').trim(),
        label_de: r?.label_de == null ? '' : String(r.label_de).trim(),
        color: String(r?.color || '').trim() || '#64748b',
        color_from: /^#[0-9A-Fa-f]{6}$/.test(String(r?.color_from || '').trim()) ? String(r.color_from).trim() : '',
        contact_status: String(r?.contact_status || appointmentResultToContactStatus(r?.key)).trim(),
        auto_move_down: !!r?.auto_move_down,
      })).filter(r => r.key && (r.label || r.label_de))
    : defaultAppointmentResults();
  window._apptResultsByFirm[firmId] = norm;
  return norm;
}

async function loadAppointmentResultsSettings() {
  const box = document.getElementById('results-settings-card');
  const wrap = document.getElementById('s-appt-results-rows');
  const selectorHost = document.getElementById('results-firm-selector');
  if (!wrap || !box) return;
  const canEdit = mbIsFirmAdmin();
  box.style.display = canEdit ? '' : 'none';
  if (!canEdit) return;
  if (selectorHost) {
    renderFirmSelector('results-firm-selector', loadAppointmentResultsSettings);
    selectorHost.style.display = isSuperAdmin() ? '' : 'none';
  }
  const fid = getActiveFirmId() || currentUser?.firm_id;
  if (!fid) {
    wrap.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:8px 0;">${_uiEsc(t('uix.res.need_firm'))}</div>`;
    const bosHost = document.getElementById('s-bos-color-row');
    if (bosHost) bosHost.innerHTML = '';
    return;
  }
  const rows = await loadFirmAppointmentResults(fid, true);
  renderAppointmentResultRows(rows);
  if (typeof mbReloadFirmTakvimDefaults === 'function') await mbReloadFirmTakvimDefaults(fid);
  renderBosSlotColor(window._firmDefaultTakvimByFirm?.[fid] || {});
}

function renderAppointmentResultRows(rows) {
  const wrap = document.getElementById('s-appt-results-rows');
  if (!wrap) return;
  const safe = rows?.length ? rows : [defaultAppointmentResults()[0]];
  const gripLabel = (typeof currentLang !== 'undefined' && currentLang === 'de') ? 'Reihenfolge ändern' : 'Sırayı değiştir';
  const nameLabel = (typeof currentLang !== 'undefined' && currentLang === 'de') ? 'Anzeigename' : 'Görünen ad';
  wrap.innerHTML = safe.map((r, i) => {
    const pair = mbResultEditPair(r);
    return `
    <div class="ar-row">
      <button type="button" class="ar-grip" draggable="true" aria-label="${gripLabel}" title="${gripLabel}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="7" r="1.4"/><circle cx="15" cy="7" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="17" r="1.4"/><circle cx="15" cy="17" r="1.4"/></svg>
      </button>
      <div class="form-row">
        <label class="form-label">${_uiEsc(t('uix.res.type'))}</label>
        <select class="form-input" id="ar-type-${i}" onchange="syncAppointmentResultLabel(${i})">
          <option value="qc_bekleniyor" ${r.key==='qc_bekleniyor'?'selected':''}>${_uiEsc(t('res.qc_bekleniyor'))}</option>
          <option value="basarili" ${r.key==='basarili'?'selected':''}>${_uiEsc(t('res.basarili'))}</option>
          <option value="basarisiz" ${r.key==='basarisiz'?'selected':''}>${_uiEsc(t('res.basarisiz'))}</option>
          <option value="beklemede" ${r.key==='beklemede'?'selected':''}>${_uiEsc(t('res.beklemede'))}</option>
          <option value="ulasilamadi" ${r.key==='ulasilamadi'?'selected':''}>${_uiEsc(t('res.ulasilamadi'))}</option>
          <option value="iptal" ${r.key==='iptal'?'selected':''}>${_uiEsc(t('res.iptal'))}</option>
          <option value="__custom" ${!['qc_bekleniyor','basarili','basarisiz','beklemede','ulasilamadi','iptal'].includes(r.key)?'selected':''}>${_uiEsc(t('uix.res.custom'))}</option>
        </select>
      </div>
      <div class="form-row"><label class="form-label" data-tr="Görünen ad" data-de="Anzeigename">${nameLabel}</label><div class="ar-lang"><input class="form-input" id="ar-label-${i}" placeholder="TR" value="${_uiEsc(pair.tr)}"><input class="form-input" id="ar-label-de-${i}" placeholder="DE" value="${_uiEsc(pair.de)}"></div></div>
      <div class="form-row ar-colors">
        <label class="form-label">${_uiEsc(typeof t === 'function' ? t('qc.color.pair') : 'Renk')}</label>
        <div class="ar-grad">
          <input class="form-input" id="ar-color-from-${i}" type="color" data-auto="${r.color_from ? '0' : '1'}" value="${_uiEsc(r.color_from ? _normalizeResultColor(r.color_from) : _resultAutoFrom(r.color))}" title="${_uiEsc(typeof t === 'function' ? t('qc.color.start') : 'Başlangıç')}">
          <input class="form-input" id="ar-color-${i}" type="color" value="${_uiEsc(_normalizeResultColor(r.color))}" title="${_uiEsc(typeof t === 'function' ? t('qc.color.end') : 'Bitiş')}">
          <span class="ar-grad-bar"></span>
        </div>
      </div>
      <label class="ar-move"><input type="checkbox" id="ar-move-${i}" ${r.auto_move_down?'checked':''}> ${_uiEsc(t('uix.res.auto_down'))}</label>
      <button class="btn btn-ghost btn-sm" type="button" onclick="removeAppointmentResultRow(${i})">${_uiEsc(t('uix.res.remove'))}</button>
    </div>
  `;
  }).join('');
  wrap.dataset.count = String(safe.length);
  wrap.querySelectorAll('.ar-row').forEach((row) => mbBindResultGradient(row));
  mbBindResultReorder(wrap);
}

function renderBosSlotColor(tk) {
  const host = document.getElementById('s-bos-color-row');
  if (!host) return;
  const say = typeof t === 'function' ? t : ((k) => k);
  const color = _normalizeResultColor(tk?.bos_color || '#3b82f6');
  const storedFrom = /^#[0-9A-Fa-f]{6}$/.test(String(tk?.bos_color_from || '').trim()) ? String(tk.bos_color_from).trim() : '';
  host.innerHTML = `<div class="ar-row ar-row-bos">
    <span class="ar-grip" aria-hidden="true"></span>
    <div class="form-row"><label class="form-label">${_uiEsc(say('uix.res.type'))}</label><input class="form-input" value="${_uiEsc(say('qc.color.bos'))}" disabled></div>
    <div class="form-row"><label class="form-label">${_uiEsc(say('uix.res.name'))}</label><input class="form-input" value="${_uiEsc(say('cal.filter.empty'))}" disabled></div>
    <div class="form-row ar-colors">
      <label class="form-label">${_uiEsc(say('qc.color.pair'))}</label>
      <div class="ar-grad">
        <input class="form-input" id="ar-color-from-bos" type="color" data-auto="${storedFrom ? '0' : '1'}" value="${_uiEsc(storedFrom || _resultAutoFrom(color))}" title="${_uiEsc(say('qc.color.start'))}">
        <input class="form-input" id="ar-color-bos" type="color" value="${_uiEsc(color)}" title="${_uiEsc(say('qc.color.end'))}">
        <span class="ar-grad-bar"></span>
      </div>
    </div>
    <span></span>
    <span></span>
  </div>`;
  const row = host.querySelector('.ar-row');
  if (row) mbBindResultGradient(row);
}

function readBosSlotColor() {
  const colorEl = document.getElementById('ar-color-bos');
  const fromEl = document.getElementById('ar-color-from-bos');
  if (!colorEl) return null;
  const color = _normalizeResultColor(colorEl.value || '#3b82f6');
  const out = { color };
  if (fromEl && fromEl.dataset.auto !== '1') out.color_from = _normalizeResultColor(fromEl.value);
  return out;
}

function _resultAutoFrom(color) {
  const end = _normalizeResultColor(color);
  if (typeof takvimGradientFromAccent === 'function') return takvimGradientFromAccent(end).from;
  return end;
}

function mbPaintResultGradient(row) {
  if (!row) return;
  const fromEl = row.querySelector('input[id^="ar-color-from-"]');
  const colorEl = [...row.querySelectorAll('input[type="color"]')].find((el) => /^ar-color-(?:\d+|bos)$/.test(el.id));
  const bar = row.querySelector('.ar-grad-bar');
  if (!colorEl || !bar) return;
  const end = _normalizeResultColor(colorEl.value);
  if (fromEl && fromEl.dataset.auto === '1') fromEl.value = _resultAutoFrom(end);
  const start = _normalizeResultColor(fromEl?.value || end);
  bar.style.background = `linear-gradient(135deg, ${start}, ${end})`;
}

function mbBindResultGradient(row) {
  const fromEl = row.querySelector('input[id^="ar-color-from-"]');
  const colorEl = [...row.querySelectorAll('input[type="color"]')].find((el) => /^ar-color-(?:\d+|bos)$/.test(el.id));
  colorEl?.addEventListener('input', () => {
    if (fromEl?.dataset.auto === '1') fromEl.value = _resultAutoFrom(colorEl.value);
    mbPaintResultGradient(row);
  });
  fromEl?.addEventListener('input', () => {
    fromEl.dataset.auto = '0';
    mbPaintResultGradient(row);
  });
  mbPaintResultGradient(row);
}

function mbBindResultReorder(wrap) {
  wrap.querySelectorAll('.ar-grip').forEach((grip) => {
    grip.addEventListener('dragstart', (ev) => {
      const row = grip.closest('.ar-row');
      wrap._dragRow = row;
      wrap._dragBefore = readAppointmentResultRows().map((item) => item.key).join('|');
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', 'result');
      row.classList.add('is-dragging');
    });
    grip.addEventListener('dragend', async () => {
      const row = wrap._dragRow;
      row?.classList.remove('is-dragging');
      wrap._dragRow = null;
      const parsed = readAppointmentResultRows();
      if (parsed.map((item) => item.key).join('|') === wrap._dragBefore) return;
      renderAppointmentResultRows(parsed);
      await saveAppointmentResultsSettings();
    });
  });
  if (wrap.dataset.reorder === '1') return;
  wrap.dataset.reorder = '1';
  wrap.addEventListener('dragover', (ev) => {
    const dragRow = wrap._dragRow;
    if (!dragRow) return;
    ev.preventDefault();
    const row = ev.target.closest?.('.ar-row');
    if (!row || row === dragRow || !wrap.contains(row)) return;
    const mid = row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2;
    wrap.insertBefore(dragRow, ev.clientY > mid ? row.nextSibling : row);
  });
}

function syncAppointmentResultLabel(idx) {
  const picked = document.getElementById(`ar-type-${idx}`)?.value || '';
  const l = document.getElementById(`ar-label-${idx}`);
  const d = document.getElementById(`ar-label-de-${idx}`);
  if (picked === '__custom') return;
  const pack = mbResultPack(picked);
  if (l && !String(l.value || '').trim()) l.value = pack?.tr || picked;
  if (d && !String(d.value || '').trim()) d.value = pack?.de || '';
}

function _uniqueResultKey(base, used) {
  let key = _normResultKey(base) || 'ozel';
  if (!used.has(key)) return key;
  let n = 2;
  while (used.has(`${key}_${n}`)) n += 1;
  return `${key}_${n}`;
}

function readAppointmentResultRows() {
  const wrap = document.getElementById('s-appt-results-rows');
  const domRows = [...(wrap?.querySelectorAll(':scope > .ar-row') || [])];
  const out = [];
  const used = new Set();
  domRows.forEach((row, i) => {
    const picked = row.querySelector('select')?.value || '';
    const label = String(row.querySelector('input[id^="ar-label-"]:not([id^="ar-label-de-"])')?.value || '').trim();
    const labelDe = String(row.querySelector('input[id^="ar-label-de-"]')?.value || '').trim();
    const colorEl = [...row.querySelectorAll('input[type="color"]')].find((el) => /^ar-color-(?:\d+|bos)$/.test(el.id));
    const fromEl = row.querySelector('input[id^="ar-color-from-"]');
    const color = _normalizeResultColor(colorEl?.value || '#64748b');
    const auto_move_down = !!row.querySelector('input[type="checkbox"]')?.checked;
    const base = picked === '__custom' ? (label || labelDe || `ozel_${i + 1}`) : picked;
    const key = _uniqueResultKey(base, used);
    if (!key) return;
    used.add(key);
    const item = { key, label: label || (labelDe ? '' : key), label_de: labelDe, color, contact_status: appointmentResultToContactStatus(key), auto_move_down };
    if (fromEl && fromEl.dataset.auto !== '1') item.color_from = _normalizeResultColor(fromEl.value);
    out.push(item);
  });
  return out;
}

function addAppointmentResultRow() {
  const cur = readAppointmentResultRows();
  const used = new Set(cur.map((row) => row.key));
  const key = _uniqueResultKey('yeni_sonuc', used);
  cur.push({ key, label: 'Yeni sonuç', label_de: '', color: '#7c3aed', contact_status: appointmentResultToContactStatus(key), auto_move_down: false });
  renderAppointmentResultRows(cur);
}

function removeAppointmentResultRow(idx) {
  const cur = readAppointmentResultRows().filter((_, i) => i !== idx);
  renderAppointmentResultRows(cur);
}

async function saveAppointmentResultsSettings() {
  const box = document.getElementById('results-settings-card');
  const fid = getActiveFirmId() || currentUser?.firm_id;
  if (!box || box.style.display === 'none') return;
  if (!fid) { toast('Önce firma seçin', 'warn'); return; }
  const parsed = readAppointmentResultRows();
  if (!parsed.length) { toast('En az bir sonuç girin', 'err'); return; }
  try {
    const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    const existing = firms?.[0]?.settings || {};
    const prevTk = existing.default_takvim && typeof existing.default_takvim === 'object' ? existing.default_takvim : {};
    const bos = readBosSlotColor();
    const default_takvim = { ...prevTk, bos_color: bos?.color || prevTk.bos_color || '#3b82f6' };
    if (bos?.color_from) default_takvim.bos_color_from = bos.color_from;
    else delete default_takvim.bos_color_from;
    await sb(`firms?id=eq.${fid}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ settings: { ...existing, appointment_results: parsed, default_takvim } }),
    });
    window._apptResultsByFirm[fid] = parsed;
    if (typeof mbRememberFirmTakvim === 'function') mbRememberFirmTakvim(fid, default_takvim);
    if (typeof renderTakvimSlots === 'function') renderTakvimSlots();
    if (typeof renderTakvimFailed === 'function') renderTakvimFailed();
    if (typeof loadMyMiniStats === 'function') loadMyMiniStats();
    if (typeof mbPaintTodayResults === 'function') mbPaintTodayResults();
    toast('Randevu sonuçları kaydedildi', 'ok');
  } catch (e) {
    toast('Kaydetme hatası: ' + e.message, 'err');
  }
}

// ── LANG ─────────────────────────────────────
function setLang(l) {
const langChanged = currentLang !== l;
currentLang = l;
document.querySelectorAll('.modal-overlay.open').forEach((m) => {
  if (m.id === 'm-system-dialog') return;
  m.classList.remove('open');
});
const langBtn = document.getElementById('lang-btn');
if (langBtn) langBtn.textContent = l.toUpperCase();
document.documentElement.lang = l;
if (typeof applyDomI18n === 'function') applyDomI18n();
const other = l === 'de' ? 'tr' : 'de';
document.querySelectorAll('[data-tr],[data-de]').forEach(el => {
const v = el.getAttribute(`data-${l}`) || el.getAttribute(`data-${other}`);
if (!v) return;
if (el.tagName==='INPUT'||el.tagName==='TEXTAREA') {
el.placeholder = v;
} else if (el.tagName==='OPTION') {
el.textContent = v;
} else if (el.querySelector('[data-tr],[data-de]')) {
return;
} else {
el.textContent = v;
}
});
document.querySelectorAll('[data-tr-title],[data-de-title]').forEach((el) => {
  const v = el.getAttribute(`data-${l}-title`) || el.getAttribute(`data-${other}-title`);
  if (v) el.setAttribute('title', v);
});
document.querySelectorAll('[data-tr-aria],[data-de-aria]').forEach((el) => {
  const v = el.getAttribute(`data-${l}-aria`) || el.getAttribute(`data-${other}-aria`);
  if (v) el.setAttribute('aria-label', v);
});
try { localStorage.setItem('mb-lang', l); } catch (_) {}
try {
  const geoFrame = document.getElementById('geocon-frame');
  if (geoFrame && geoFrame.contentWindow) {
    geoFrame.contentWindow.postMessage({ type: 'mb-geocon-lang', lang: l === 'de' ? 'de' : 'tr' }, window.location.origin);
  }
} catch (_) {}
if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
if (typeof window._mbConnStatus === 'string' && typeof updateConnectionStatus === 'function') {
  updateConnectionStatus(window._mbConnStatus);
}
if (typeof renderHotkeyHints === 'function') renderHotkeyHints();
if (typeof mbPaintTopFirm === 'function') mbPaintTopFirm();
if (typeof ariaPaintName === 'function') ariaPaintName();
if (typeof tourPaintPlain === 'function') tourPaintPlain();
if (typeof refreshGlobalMascotInfoPanel === 'function') refreshGlobalMascotInfoPanel();
const testBtn = document.getElementById('test-mode-btn');
if (testBtn && typeof t === 'function') {
  testBtn.textContent = (typeof _testMode !== 'undefined' && _testMode) ? t('dial.test_btn_on') : t('dial.test_btn_off');
}
if (typeof _syncGoalTabChromeFromPerf === 'function') _syncGoalTabChromeFromPerf();
if (typeof _mbPaintMonthFaces === 'function') _mbPaintMonthFaces();
if (typeof refreshDialerHealthPanel === 'function') refreshDialerHealthPanel();
if (document.getElementById('page-dashboard')?.classList.contains('active') && typeof mbAgentDay === 'function') void mbAgentDay();
const activePage = (document.querySelector('.page.active')?.id || '').replace(/^page-/, '');
const inCall = typeof dialerStatus !== 'undefined' && (dialerStatus === 'on_call' || dialerStatus === 'wrapping');
if (langChanged && !(typeof _mbPrefsApplying !== 'undefined' && _mbPrefsApplying) && currentUser && activePage && activePage !== 'settings' && !(activePage === 'dialer' && inCall) && typeof runPageEntry === 'function') {
  runPageEntry(activePage);
}
if (typeof dialerStatus !== 'undefined' && dialerStatus === 'break' && typeof refreshBreakCustEmpty === 'function') {
  refreshBreakCustEmpty();
}
if (typeof dialerStatus !== 'undefined' && dialerStatus === 'on_call' && typeof refreshHangupFinalizeButton === 'function') {
  refreshHangupFinalizeButton();
}
if (typeof syncDialerBottomChrome === 'function') syncDialerBottomChrome();
if (typeof mbLogoRefresh === 'function') mbLogoRefresh();
if (activePage === 'settings' && langChanged) {
  const settingsTab = document.querySelector('#settings-tabs .settings-tab-btn.active')?.dataset.tab;
  if (settingsTab) mbRenderSettingsJump(settingsTab);
  if (typeof fieldSettingsRelang === 'function') fieldSettingsRelang();
  if (document.querySelector('#s-appt-results-rows > .ar-row')) {
    const bos = readBosSlotColor();
    renderAppointmentResultRows(readAppointmentResultRows());
    if (bos) renderBosSlotColor({ bos_color: bos.color, bos_color_from: bos.color_from || '' });
  }
}
if (typeof showCampScript === 'function' && typeof currentContact !== 'undefined' && currentContact) {
  showCampScript(currentContact);
}
const attemptBadge = document.getElementById('cust-attempt-badge');
if (attemptBadge && typeof currentContact !== 'undefined' && currentContact && typeof uqSay === 'function') {
  attemptBadge.textContent = uqSay('dial.attempt', '{n}. arama', { n: currentContact.attempt_count || 1 });
}
if (typeof mbRepaintDashLang === 'function') mbRepaintDashLang();
if (typeof mbPaintDialerStatusLabel === 'function') mbPaintDialerStatusLabel();
const micEl = document.getElementById('mic-status');
if (micEl && typeof updateMicStatus === 'function') updateMicStatus(micEl.classList.contains('is-on'));
if (typeof mbRepaintCustLabels === 'function') mbRepaintCustLabels();
  const _ce = document.getElementById('cust-empty');
  if (_ce && _ce.style.display !== 'none' && typeof refreshCustEmptyCoachBubble === 'function') {
    refreshCustEmptyCoachBubble();
  }
}

function cycleLang() {
setLang(currentLang==='tr'?'de':'tr');
}

function applyLang() {
setLang(currentLang);
}

// ── THEME & PALETTE ──────────────────────────
function setTheme(t) {
currentTheme = t;
document.documentElement.setAttribute('data-theme', t);
if (typeof mbGeoconOnTheme === 'function') mbGeoconOnTheme(t);
const icon = document.getElementById('theme-icon');
if (icon) icon.innerHTML = t==='light'
  ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
  : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 3.5v2M12 18.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3.5 12h2M18.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
localStorage.setItem('mb-theme', t);
mbSyncOnAccent();
mbApplyChartTheme();
if (typeof mbPaintLiveGradForm === 'function') mbPaintLiveGradForm();
if (typeof mbApplySbScrollPrefs === 'function') mbApplySbScrollPrefs();
if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
}

function mbApplyChartTheme() {
  if (typeof Chart === 'undefined') return;
  const cs = getComputedStyle(document.documentElement);
  const text = cs.getPropertyValue('--text-2').trim() || '#d5dcec';
  const grid = cs.getPropertyValue('--border-2').trim() || 'rgba(255,255,255,0.18)';
  Chart.defaults.color = text;
  Chart.defaults.borderColor = grid;
}

function toggleTheme() {
setTheme(currentTheme==='light'?'dark':'light');
}

const MB_PALETTE_KEYS = ['blue','sky','cyan','teal','green','lime','gold','amber','orange','rose','pink','fuchsia','violet','indigo','slate','custom'];

function mbNormPaletteHex(value) {
  const s = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return '';
}

function mbShadePaletteHex(hex, factor) {
  const h = mbNormPaletteHex(hex);
  if (!h) return '#1d4ed8';
  const r = Math.round(parseInt(h.slice(1, 3), 16) * factor);
  const g = Math.round(parseInt(h.slice(3, 5), 16) * factor);
  const b = Math.round(parseInt(h.slice(5, 7), 16) * factor);
  const clamp = (n) => Math.max(0, Math.min(255, n));
  return `#${[clamp(r), clamp(g), clamp(b)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

function mbClearCustomPaletteVars() {
  const root = document.documentElement;
  root.style.removeProperty('--mb-custom-accent');
  root.style.removeProperty('--mb-custom-accent-2');
  root.style.removeProperty('--mb-custom-accent-soft');
}

function mbInkOn(hex) {
  const h = mbNormPaletteHex(hex);
  if (!h) return '#ffffff';
  const lin = [1, 3, 5].map((i) => {
    const s = parseInt(h.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const L = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  const white = 1.05 / (L + 0.05);
  return white < 3.1 ? '#111827' : '#ffffff';
}

function mbPaletteLum(hex) {
  const h = mbNormPaletteHex(hex);
  if (!h) return 0;
  const lin = [1, 3, 5].map((i) => {
    const s = parseInt(h.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

// Koyu temada koyu vurgu (ör. lacivert/mor) yazı olarak okunmaz; yazı tonu beyaza karıştırılarak açılır.
function mbAccentTextFor(hex, dark) {
  const h = mbNormPaletteHex(hex);
  if (!h || !dark) return '';
  const surface = mbPaletteLum('#13161e');
  const ratio = (c) => (mbPaletteLum(c) + 0.05) / (surface + 0.05);
  if (ratio(h) >= 4.5) return '';
  const rgb = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  for (let t = 0.1; t <= 1; t += 0.05) {
    const mix = `#${rgb.map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0')).join('')}`;
    if (ratio(mix) >= 4.5) return mix;
  }
  return '#e5e7eb';
}

// Sonuç/durum renkleri yazı olarak basılırken: koyu temada koyu ton okunur hale getirilir, açık temada aynen kalır.
function mbTextInk(color) {
  const raw = String(color || '').trim();
  if (!mbNormPaletteHex(raw)) return raw;
  return mbAccentTextFor(raw, document.documentElement.getAttribute('data-theme') === 'dark') || raw;
}

function mbSyncOnAccent() {
  const root = document.documentElement;
  root.style.removeProperty('--accent-text');
  const cs = getComputedStyle(root);
  const accent = cs.getPropertyValue('--accent').trim();
  root.style.setProperty('--on-accent', mbInkOn(accent));
  const text = mbAccentTextFor(accent, root.getAttribute('data-theme') === 'dark');
  if (text) root.style.setProperty('--accent-text', text);
}

function mbApplyCustomPalette(hex) {
  const color = mbNormPaletteHex(hex) || '#2563eb';
  const darker = mbShadePaletteHex(color, 0.78);
  const root = document.documentElement;
  root.style.setProperty('--mb-custom-accent', color);
  root.style.setProperty('--mb-custom-accent-2', darker);
  root.style.setProperty('--mb-custom-accent-soft', `${color}18`);
  const hexLbl = document.getElementById('palette-custom-hex');
  if (hexLbl) hexLbl.textContent = color;
  const i1 = document.getElementById('palette-custom-input');
  const i2 = document.getElementById('palette-custom-input-2');
  if (i1) i1.value = color;
  if (i2) i2.value = color;
}

function setPalette(p, hex) {
  let key = String(p || 'blue');
  if (hex) key = 'custom';
  if (!MB_PALETTE_KEYS.includes(key)) key = 'blue';
  currentPalette = key;
  const root = document.documentElement;
  if (key === 'custom') {
    const color = mbNormPaletteHex(hex) || mbNormPaletteHex(localStorage.getItem('mb-palette-hex')) || '#2563eb';
    mbApplyCustomPalette(color);
    root.setAttribute('data-palette', 'custom');
    try {
      localStorage.setItem('mb-palette', 'custom');
      localStorage.setItem('mb-palette-hex', color);
    } catch (_) {}
  } else {
    mbClearCustomPaletteVars();
    root.setAttribute('data-palette', key);
    try {
      localStorage.setItem('mb-palette', key);
      localStorage.removeItem('mb-palette-hex');
    } catch (_) {}
  }
  document.querySelectorAll('.palette-dot').forEach((d) => d.classList.toggle('sel', d.dataset.p === key));
  mbSyncOnAccent();
  if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
}

let _systemDialogResolve = null;
let _systemDialogType = 'alert';

// Restore theme/palette
(()=>{
const t = localStorage.getItem('mb-theme');
const p = localStorage.getItem('mb-palette');
const hex = localStorage.getItem('mb-palette-hex');
const savedLang = localStorage.getItem('mb-lang');
if (t) setTheme(t);
if (p === 'custom' || (hex && p === 'custom')) setPalette('custom', hex);
else if (p) setPalette(p);
if (savedLang === 'de' || savedLang === 'tr') setLang(savedLang);
document.querySelectorAll('.palette-dot').forEach((d) => d.classList.toggle('sel', d.dataset.p === (p || 'blue')));
})();

// ── TOAST ────────────────────────────────────
function mbClearToasts() {
  const host = document.getElementById('toast');
  if (!host) return;
  [...host.children].forEach((item) => {
    clearTimeout(item._mbTimer);
    item.remove();
  });
}

function toast(msg, type='ok', durationMs) {
  const host = document.getElementById('toast');
  if (!host) return;
  const raw = String(msg || '');
  // Şerit dolunca her sayfa aynı anda toast basıp “her yer çöktü” hissi veriyordu.
  if ((type === 'err' || type === 'warn') && /İstek sırası dolu|zaman aşımı \(\d+ms\)/i.test(raw)) {
    try { console.warn('[sb-soft]', raw.slice(0, 220)); } catch (_) {}
    return;
  }
  const kind = type === 'err' || type === 'warn' ? type : 'ok';
  const mark = kind === 'ok' ? '✓ ' : kind === 'err' ? '✕ ' : '';
  const item = document.createElement('div');
  item.className = `toast-item ${kind}`;
  const shown = typeof mbDe === 'function' ? mbDe(msg) : raw;
  item.textContent = mark + shown;
  host.appendChild(item);
  while (host.children.length > 6) {
    const oldest = host.firstElementChild;
    clearTimeout(oldest._mbTimer);
    oldest.remove();
  }
  requestAnimationFrame(() => item.classList.add('show'));
  const d = Number(durationMs) > 0 ? Number(durationMs) : 3000;
  item._mbTimer = setTimeout(() => {
    item.classList.remove('show');
    item._mbTimer = setTimeout(() => item.remove(), 240);
  }, d);
}

// Alias used in some places
function showToast(msg, type, duration) {
toast(msg, type, duration);
}

function _openSystemDialog({ type = 'alert', title = 'Bildirim', message = '', defaultValue = '', okText = 'Tamam', cancelText = 'İptal' }) {
  return new Promise((resolve) => {
    const ov = document.getElementById('m-system-dialog');
    const titleEl = document.getElementById('sysdlg-title');
    const msgEl = document.getElementById('sysdlg-message');
    const inputWrap = document.getElementById('sysdlg-input-wrap');
    const input = document.getElementById('sysdlg-input');
    const ok = document.getElementById('sysdlg-ok');
    const cancel = document.getElementById('sysdlg-cancel');
    if (!ov || !titleEl || !msgEl || !inputWrap || !input || !ok || !cancel) {
      if (type === 'confirm') return resolve(false);
      if (type === 'prompt') return resolve(null);
      return resolve(true);
    }
    _systemDialogType = type;
    _systemDialogResolve = resolve;
    const say = typeof mbDe === 'function' ? mbDe : (s) => s;
    titleEl.textContent = say(title);
    msgEl.textContent = say(message || '');
    ok.textContent = say(okText || 'Tamam');
    cancel.textContent = say(cancelText || 'İptal');
    cancel.style.display = type === 'alert' ? 'none' : '';
    inputWrap.style.display = type === 'prompt' ? '' : 'none';
    input.value = defaultValue == null ? '' : String(defaultValue);
    openModal('m-system-dialog');
    setTimeout(() => {
      if (type === 'prompt') input.focus();
      else ok.focus();
    }, 0);
  });
}

function closeSystemDialog(ok) {
  const ov = document.getElementById('m-system-dialog');
  if (!ov || !_systemDialogResolve) return;
  const resolve = _systemDialogResolve;
  _systemDialogResolve = null;
  closeModal('m-system-dialog');
  const input = document.getElementById('sysdlg-input');
  if (_systemDialogType === 'confirm') resolve(!!ok);
  else if (_systemDialogType === 'prompt') resolve(ok ? (input?.value ?? '') : null);
  else resolve(true);
}

async function mbAlert(message, title = 'Bilgi') {
  await _openSystemDialog({ type: 'alert', title, message, okText: 'Tamam' });
}

async function mbConfirm(message, title = 'Onay') {
  return await _openSystemDialog({ type: 'confirm', title, message, okText: 'Evet', cancelText: 'Hayır' });
}

async function mbPrompt(message, defaultValue = '', title = 'Girdi') {
  return await _openSystemDialog({ type: 'prompt', title, message, defaultValue, okText: 'Kaydet', cancelText: 'İptal' });
}

// Safety: legacy code paths calling native dialogs get redirected to in-app.
window.alert = (msg) => { mbAlert(String(msg ?? '')); };
window.confirm = (msg) => { console.warn('Use mbConfirm instead of confirm:', msg); return false; };
window.prompt = (msg, def) => { console.warn('Use mbPrompt instead of prompt:', msg); return null; };

// ── MODALS ───────────────────────────────────
function openModal(id) {
const el = document.getElementById(id);
if (!el) { console.warn('openModal: element not found:', id); return; }
if (id === 'm-upload-q' && typeof resetUploadQueueForm === 'function') resetUploadQueueForm();
el.style.removeProperty('display');
el.classList.add('open');
}

function closeModal(id) {
  document.getElementById(id)?.classList.remove('open');
  if (id === 'm-upload-q' && typeof mbGeoconSetMode === 'function') mbGeoconSetMode(false);
}

document.querySelectorAll('.modal-overlay').forEach(m=>{
m.addEventListener('click',e=>{ if(e.target===m) m.classList.remove('open'); });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const notif = document.getElementById('notification-center');
    if (notif && notif.style.display === 'block') {
      notif.style.display = 'none';
      e.preventDefault();
      return;
    }
    if (typeof toggleTeamChat === 'function') {
      const panel = document.getElementById('team-chat-panel');
      if (panel && panel.classList.contains('team-chat-panel--open')) {
        toggleTeamChat(false);
        e.preventDefault();
        return;
      }
    }
    const sysOpen = document.getElementById('m-system-dialog');
    const openModals = [...document.querySelectorAll('.modal-overlay.open')].filter((m) => m !== sysOpen);
    const top = openModals.pop();
    if (top) {
      e.preventDefault();
      top.classList.remove('open');
      if (top.id === 'm-field-settings' || top.id === 'jm-slots-modal' || top.id === 'jm-region-modal') top.remove();
      return;
    }
  }
  const ov = document.getElementById('m-system-dialog');
  if (!ov || !ov.classList.contains('open')) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeSystemDialog(false);
  } else if (e.key === 'Enter') {
    const typePrompt = document.getElementById('sysdlg-input-wrap')?.style.display !== 'none';
    if (typePrompt || document.activeElement?.id === 'sysdlg-ok') {
      e.preventDefault();
      closeSystemDialog(true);
    }
  }
});

// ── SETTINGS — SIP bilgilerini kaydet ve bağlan ──
async function saveSettings() {
if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) return;
const fid = (typeof _mbIntegFirmId !== 'undefined' && _mbIntegFirmId) || currentUser?.firm_id;
if (!fid || typeof mbSaveFirmIntegrations !== 'function') return;
const sipUser = document.getElementById('s-sip-user')?.value.trim()||'';
const sipPass = document.getElementById('s-sip-pass')?.value.trim()||'';
const apiKey  = document.getElementById('s-telnyx-key')?.value.trim()||'';
const connId  = document.getElementById('s-conn-id')?.value.trim()||'';
try {
  const prev = await mbLoadFirmIntegrations(fid);
  const saved = await mbSaveFirmIntegrations(fid, {
    telnyx_api_key: apiKey || prev.telnyx_api_key,
    sip_connection_id: connId || prev.sip_connection_id,
    sip_username: sipUser || prev.sip_username,
    sip_password: sipPass || prev.sip_password,
  });
  if (String(fid) === String(currentUser?.firm_id)) mbApplyFirmIntegrationsLocal(saved, true);
  else if (typeof mbFillIntegForms === 'function') mbFillIntegForms(saved);
  toast(t('ui.settings_sip_saved'),'ok');
} catch (e) {
  toast((typeof t === 'function' ? t('dial.log_err') : 'Kayıt hatası: ') + e.message, 'err');
}
}

async function loadSavedSettings() {
loadApiSettings();
if (typeof mbPrepareIntegFirmSelects === 'function') await mbPrepareIntegFirmSelects();
const fid = (typeof _mbIntegFirmId !== 'undefined' && _mbIntegFirmId) || currentUser?.firm_id;
if (fid && typeof mbLoadFirmIntegrations === 'function' && typeof mbFillIntegForms === 'function') {
  mbFillIntegForms(await mbLoadFirmIntegrations(fid));
}
if (typeof loadMascotSettingsForm === 'function') loadMascotSettingsForm();
}

// ── INIT ─────────────────────────────────────
document.getElementById('dash-date').textContent =
new Date().toLocaleDateString(typeof mbLocale === 'function' ? mbLocale() : 'tr-TR', {weekday:'long',day:'numeric',month:'long',year:'numeric'});

// Takvim overlay'dan gelen mesajları dinle
window.addEventListener('message', (e) => {
if (!e.data?.type) return;
if (e.data.type === 'TAKVIM_BOOKED') {
closeTakvimPopup();
toast(typeof t === 'function' ? t('uix.takvim.booked') : '🗓️ Randevu takvime kaydedildi ✓', 'ok');
if (currentContact && dialerStatus === 'on_call') {
selectedOutcome = 'appointment';
const map = {appointment:'.ob-appointment'};
document.querySelectorAll('.outcome-btn').forEach(b=>b.style.outline='none');
document.querySelector(map.appointment)?.style.setProperty('outline','2px solid currentColor');
}
}
});
