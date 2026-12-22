// Telefon arayüzü: tablo→kart, katlanır filtreler, alt sekme çubuğu, Ara / Yol tarifi / Paylaş.
const MB_PHONE_MQ = window.matchMedia('(max-width: 720px)');

function mbIsPhone() {
  return MB_PHONE_MQ.matches;
}

function _mbMobSay(key, tr, de) {
  if (typeof t === 'function') {
    const v = t(key);
    if (v && v !== key) return v;
  }
  return typeof currentLang !== 'undefined' && currentLang === 'de' ? de : tr;
}

function _mbMobEsc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ── Dış bağlantı / paylaşım (Android + iOS köprüsü, yoksa tarayıcı) ── */
function mbOpenExternal(url) {
  if (!url) return;
  try {
    if (window.CallinAndroid?.openExternal) { window.CallinAndroid.openExternal(url); return; }
    const ios = window.webkit?.messageHandlers?.callin;
    if (ios) { ios.postMessage({ type: 'openExternal', url }); return; }
  } catch (_) {}
  window.open(url, '_blank', 'noopener');
}

function mbMapsUrl(addr) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`;
}

function mbOpenRoute(addr) {
  const a = String(addr || '').trim();
  if (a) mbOpenExternal(mbMapsUrl(a));
}

async function mbShareText(text) {
  const body = String(text || '').trim();
  if (!body) return;
  try {
    if (window.CallinAndroid?.shareText) { window.CallinAndroid.shareText(body); return; }
    if (navigator.share) { await navigator.share({ text: body }); return; }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(body);
    if (typeof toast === 'function') toast(typeof t === 'function' ? t('ai.staff.copy') : 'Kopyalandı', 'ok');
  } catch (_) {}
}

async function mbCallTo(phone, contactId) {
  const p = String(phone || '').trim();
  if (!p || p === '—') return;
  const canDial = typeof userHasPagePerm !== 'function' || userHasPagePerm('dialer');
  if (!canDial || !document.getElementById('page-dialer')) {
    location.href = `tel:${p.replace(/[^\d+]/g, '')}`;
    return;
  }
  if (contactId && typeof openDialerForContact === 'function') {
    openDialerForContact(contactId);
    return;
  }
  navigate('dialer');
  if (typeof initDialer === 'function') await initDialer();
  const drawer = document.getElementById('manual-dial-drawer');
  if (drawer && (drawer.style.display === 'none' || drawer.style.display === '') && typeof toggleManualDialDrawer === 'function') {
    toggleManualDialDrawer();
  }
  const inp = document.getElementById('manual-dial-input');
  if (inp && typeof runManualDialSearch === 'function') {
    inp.value = p;
    await runManualDialSearch();
  }
}

function mbCallBtn(phone, contactId) {
  const p = String(phone || '').trim();
  if (!p || p === '—') return '';
  const cid = contactId && typeof isValidUUID === 'function' && isValidUUID(contactId) ? contactId : '';
  return `<button type="button" class="icon-btn mb-act mb-act--call" onclick="event.stopPropagation();mbCallTo('${_mbMobEsc(p.replace(/'/g, ''))}','${cid}')" title="${_mbMobEsc(_mbMobSay('mob.call', 'Ara', 'Anrufen'))}"><i class="ph ph-phone"></i></button>`;
}

function mbRouteBtn(addr) {
  const a = String(addr || '').trim();
  if (!a) return '';
  return `<button type="button" class="icon-btn mb-act mb-act--route" data-addr="${_mbMobEsc(a)}" onclick="event.stopPropagation();mbOpenRoute(this.dataset.addr)" title="${_mbMobEsc(_mbMobSay('mob.route', 'Yol tarifi', 'Route'))}"><i class="ph ph-navigation-arrow"></i></button>`;
}

function mbShareBtn(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  return `<button type="button" class="icon-btn mb-act mb-act--share" data-share="${_mbMobEsc(s)}" onclick="event.stopPropagation();mbShareText(this.dataset.share)" title="${_mbMobEsc(_mbMobSay('mob.share', 'Paylaş', 'Teilen'))}"><i class="ph ph-share-network"></i></button>`;
}

/* ── Tablo → kart: her hücreye başlık etiketini yazar (CSS telefonda kart çizer) ── */
function _mbMcardsLabels(table) {
  const row = table.tHead?.rows?.[0];
  if (!row) return [];
  return [...row.cells]
    .filter((th) => !th.hidden && th.style.display !== 'none')
    .map((th) => {
      const span = th.querySelector('span');
      return String((span || th).textContent || '').replace(/[▲▼↑↓⇅]/g, '').trim();
    });
}

function mbMcardsLabel(table) {
  if (!table?.tBodies?.length) return;
  const labels = _mbMcardsLabels(table);
  for (const tb of table.tBodies) {
    for (const tr of tb.rows) {
      const cells = [...tr.cells];
      if (cells.length === 1 && cells[0].colSpan > 1) {
        tr.classList.add('mc-msg');
        continue;
      }
      tr.classList.remove('mc-msg');
      cells.forEach((td, i) => {
        const lab = labels[i] || '';
        if (td.dataset.label !== lab) td.dataset.label = lab;
        const txt = td.textContent.trim();
        const empty = !td.querySelector('button,select,input,a,audio,img,.badge,.rd-status') && (txt === '' || txt === '—');
        td.classList.toggle('mc-empty', empty);
      });
    }
  }
}

const _mbMcardsObs = new WeakSet();
function mbMcardsBind(root) {
  (root || document).querySelectorAll('table.mb-mcards').forEach((table) => {
    mbMcardsLabel(table);
    if (_mbMcardsObs.has(table)) return;
    _mbMcardsObs.add(table);
    let raf = 0;
    const mo = new MutationObserver(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; mbMcardsLabel(table); });
    });
    mo.observe(table, { childList: true, subtree: true });
  });
}

/* ── Katlanır filtre şeridi: [data-mfold] içinde .mfold-keep dışındakiler telefonda gizlenir ── */
function mbMfoldBind(root) {
  (root || document).querySelectorAll('[data-mfold]').forEach((box) => {
    if (box.querySelector(':scope > .mb-mfold-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost btn-sm mb-mfold-btn mfold-keep';
    btn.innerHTML = `<i class="ph ph-funnel"></i> <span>${_mbMobEsc(_mbMobSay('mob.filters', 'Filtreler', 'Filter'))}</span>`;
    btn.onclick = () => {
      const open = box.classList.toggle('is-mfold-open');
      btn.classList.toggle('is-on', open);
    };
    box.insertBefore(btn, box.firstChild);
  });
}

/* ── Alt sekme çubuğu (telefon) ── */
const MB_TAB_ICONS = {
  dialer: 'ph-phone',
  wiedervorlage: 'ph-arrow-counter-clockwise',
  takvim: 'ph-calendar-blank',
  myhistory: 'ph-clock-counter-clockwise',
  dashboard: 'ph-squares-four',
  supervisor: 'ph-broadcast',
  randevular: 'ph-calendar-check',
  field: 'ph-map-pin',
};
const MB_TAB_LABEL = {
  dialer: ['mob.tab.dialer', 'Arama', 'Wählen'],
  wiedervorlage: ['mob.tab.wv', 'Aranacak', 'Rückruf'],
  takvim: ['mob.tab.cal', 'Takvim', 'Kalender'],
  myhistory: ['mob.tab.hist', 'Geçmiş', 'Verlauf'],
  dashboard: ['mob.tab.dash', 'Özet', 'Übersicht'],
  supervisor: ['mob.tab.live', 'Canlı', 'Live'],
  randevular: ['mob.tab.appts', 'Randevu', 'Termine'],
  field: ['mob.tab.field', 'Saha', 'Außendienst'],
};

function _mbSbItem(page) {
  if (page === 'takvim') return document.getElementById('nav-takvim-btn');
  return document.querySelector(`#sidebar .sb-item[onclick="navigate('${page}')"]`);
}

function _mbShown(el) {
  for (let n = el; n && n.id !== 'sidebar'; n = n.parentElement) {
    if (n.hidden || n.style?.display === 'none') return false;
    if (n.classList.contains('sb-sub')) continue;
    if (getComputedStyle(n).display === 'none') return false;
  }
  return !!el;
}

function _mbTabPages() {
  const role = String(currentUser?.role || '');
  const admin = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  const order = admin
    ? ['dashboard', 'supervisor', 'randevular', 'dialer', 'takvim']
    : role === 'field_agent'
      ? ['field', 'takvim', 'randevular', 'myhistory', 'dialer']
      : ['dialer', 'wiedervorlage', 'takvim', 'myhistory', 'randevular'];
  const all = typeof ALL_PAGES !== 'undefined' && Array.isArray(ALL_PAGES) ? ALL_PAGES : [];
  return order.filter((p) => {
    if (!document.getElementById(`page-${p}`)) return false;
    if (typeof userHasPagePerm === 'function' && all.some((x) => x.key === p) && !userHasPagePerm(p)) return false;
    const it = _mbSbItem(p);
    return it && _mbShown(it);
  }).slice(0, 4);
}

let _mbTabKey = '';
function mbTabBuild() {
  const app = document.getElementById('app');
  if (!app || !currentUser) return;
  const pages = _mbTabPages();
  const key = `${currentUser.role}|${typeof currentLang !== 'undefined' ? currentLang : ''}|${pages.join(',')}`;
  let bar = document.getElementById('mb-tabbar');
  if (bar && key === _mbTabKey) return;
  _mbTabKey = key;
  if (!bar) {
    bar = document.createElement('nav');
    bar.id = 'mb-tabbar';
    bar.className = 'mb-tabbar';
    bar.setAttribute('aria-label', 'Tabs');
    app.appendChild(bar);
    document.body.classList.add('has-mb-tabbar');
  }
  const btn = (page) => {
    const [k, tr, de] = MB_TAB_LABEL[page];
    const badge = page === 'wiedervorlage' ? '<span class="mb-tab-badge" data-src="sb-badge-wv" hidden></span>'
      : page === 'dialer' ? '<span class="mb-tab-badge" data-src="sb-badge-open" hidden></span>' : '';
    return `<button type="button" class="mb-tab" data-page="${page}" onclick="mbTabGo('${page}')"><i class="ph ${MB_TAB_ICONS[page]}"></i>${badge}<span>${_mbMobEsc(_mbMobSay(k, tr, de))}</span></button>`;
  };
  bar.innerHTML = pages.map(btn).join('')
    + `<button type="button" class="mb-tab" data-page="__menu" onclick="mbTabMenu()"><i class="ph ph-list"></i><span>${_mbMobEsc(_mbMobSay('mob.menu', 'Menü', 'Menü'))}</span></button>`;
  mbTabSync();
}

function mbTabGo(page) {
  if (page === 'takvim' && typeof openNavTakvim === 'function') openNavTakvim();
  else navigate(page);
  if (navigator.vibrate) try { navigator.vibrate(8); } catch (_) {}
}

function mbTabMenu() {
  if (typeof toggleSidebar === 'function') toggleSidebar();
}

function mbTabSync() {
  const bar = document.getElementById('mb-tabbar');
  if (!bar) return;
  const active = document.querySelector('#main > .page.active')?.id?.replace(/^page-/, '') || '';
  bar.querySelectorAll('.mb-tab').forEach((b) => b.classList.toggle('is-on', b.dataset.page === active));
  bar.querySelectorAll('.mb-tab-badge').forEach((el) => {
    const src = document.getElementById(el.dataset.src);
    const n = src && !src.hidden && src.style.display !== 'none' ? String(src.textContent || '').trim() : '';
    el.hidden = !n || n === '0';
    el.textContent = n;
  });
}

/* ── Görüşme: ekran açık, titreşim, kulaklık düğmesi, sabit çağrı çubuğu ── */
let _mbWakeLock = null;
let _mbKeepAwake = false;

async function mbKeepAwake(on) {
  _mbKeepAwake = !!on;
  try { window.CallinAndroid?.keepScreenOn?.(_mbKeepAwake); } catch (_) {}
  try { window.webkit?.messageHandlers?.callin?.postMessage({ type: 'keepAwake', on: _mbKeepAwake }); } catch (_) {}
  if (!('wakeLock' in navigator)) return;
  try {
    if (_mbKeepAwake && !_mbWakeLock && document.visibilityState === 'visible') {
      _mbWakeLock = await navigator.wakeLock.request('screen');
      _mbWakeLock.addEventListener?.('release', () => { _mbWakeLock = null; });
    } else if (!_mbKeepAwake && _mbWakeLock) {
      const l = _mbWakeLock;
      _mbWakeLock = null;
      await l.release();
    }
  } catch (_) { _mbWakeLock = null; }
}

function mbBuzz(pattern) {
  try {
    if (window.CallinAndroid?.vibrate) { window.CallinAndroid.vibrate(JSON.stringify(pattern)); return; }
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (_) {}
}

function mbHeadsetButton() {
  if (typeof dialerStatus === 'undefined') return;
  if (dialerStatus === 'on_call' || dialerStatus === 'calling') {
    if (typeof hangup === 'function') hangup();
    mbBuzz(60);
  }
}

function _mbMediaSessionBind(active) {
  const ms = navigator.mediaSession;
  if (!ms?.setActionHandler) return;
  const acts = ['pause', 'play', 'stop', 'hangup'];
  acts.forEach((a) => {
    try { ms.setActionHandler(a, active ? mbHeadsetButton : null); } catch (_) {}
  });
  try { ms.playbackState = active ? 'playing' : 'none'; } catch (_) {}
}

function _mbCallbarEnsure() {
  let bar = document.getElementById('mb-callbar');
  if (bar) return bar;
  bar = document.createElement('div');
  bar.id = 'mb-callbar';
  bar.className = 'mb-callbar';
  bar.hidden = true;
  bar.innerHTML = `
<button type="button" class="mb-cb-info" onclick="navigate('dialer')">
<span class="mb-cb-dot"></span>
<span class="mb-cb-name"></span>
<span class="mb-cb-time">00:00</span>
</button>
<button type="button" class="mb-cb-btn mb-cb-mute" onclick="toggleMute()"><i class="ph ph-microphone"></i></button>
<button type="button" class="mb-cb-btn mb-cb-spk" onclick="mbCallbarSpeaker()"><i class="ph ph-speaker-high"></i></button>
<button type="button" class="mb-cb-btn mb-cb-end" onclick="hangup()"><i class="ph-fill ph-phone-disconnect"></i></button>`;
  const tab = document.getElementById('mb-tabbar');
  const app = document.getElementById('app');
  if (tab) app.insertBefore(bar, tab);
  else app?.appendChild(bar);
  return bar;
}

function mbCallbarSpeaker() {
  if (typeof mbMobilePickRoute !== 'function') return;
  const spk = typeof mbMobileSpeakerOn === 'function' && mbMobileSpeakerOn();
  mbMobilePickRoute(spk ? 'ear' : 'speaker');
  mbCallbarPaint();
}

function _mbHasRouteBridge() {
  return !!(window.CallinAndroid?.setCallRoute || window.webkit?.messageHandlers?.callin);
}

function mbCallbarPaint() {
  const bar = document.getElementById('mb-callbar');
  if (!bar) return;
  const st = typeof dialerStatus === 'undefined' ? '' : dialerStatus;
  const live = st === 'on_call' || st === 'calling';
  const onDialer = document.getElementById('page-dialer')?.classList.contains('active');
  bar.hidden = !live || !mbIsPhone() || !!onDialer;
  document.body.classList.toggle('has-mb-callbar', !bar.hidden);
  if (bar.hidden) return;
  const c = typeof currentContact !== 'undefined' ? currentContact : null;
  const name = c ? `${c.first_name || ''} ${c.last_name || ''}`.trim() || c.phone || '' : '';
  bar.querySelector('.mb-cb-name').textContent = name || (st === 'calling' ? '…' : '');
  const sec = typeof callSeconds !== 'undefined' ? Number(callSeconds) || 0 : 0;
  bar.querySelector('.mb-cb-time').textContent = st === 'calling' ? '•••' : `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  bar.classList.toggle('is-ringing', st === 'calling');
  const muted = typeof isMuted !== 'undefined' && isMuted;
  const mute = bar.querySelector('.mb-cb-mute');
  mute.classList.toggle('is-on', !!muted);
  mute.querySelector('i').className = muted ? 'ph ph-microphone-slash' : 'ph ph-microphone';
  const spk = bar.querySelector('.mb-cb-spk');
  spk.hidden = !_mbHasRouteBridge();
  spk.classList.toggle('is-on', typeof mbMobileSpeakerOn === 'function' && mbMobileSpeakerOn());
}

let _mbCallbarTick = 0;
function mbMobileCallState(s, prev) {
  const live = s === 'on_call' || s === 'calling';
  void mbKeepAwake(live);
  _mbMediaSessionBind(live);
  if (s === 'on_call' && prev !== 'on_call') mbBuzz([30, 40, 30]);
  if (s === 'wrapping' && (prev === 'on_call' || prev === 'calling')) mbBuzz(70);
  if (s !== prev && window.CallinAndroid?.callActivity) {
    const c = typeof currentContact !== 'undefined' ? currentContact : null;
    const name = c ? `${c.first_name || ''} ${c.last_name || ''}`.trim() : '';
    try { window.CallinAndroid.callActivity(live ? s : '', name); } catch (_) {}
  }
  _mbCallbarEnsure();
  mbCallbarPaint();
  clearInterval(_mbCallbarTick);
  if (live) _mbCallbarTick = setInterval(mbCallbarPaint, 500);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && _mbKeepAwake) void mbKeepAwake(true);
});

/* ── Uygulama kilidi (parmak izi / yüz / ekran kilidi) ── */
function mbBioPaint() {
  const bridge = window.CallinAndroid;
  const ok = !!(bridge?.setBioLock && bridge?.bioAvailable?.());
  let btn = document.getElementById('mb-bio-toggle');
  if (!ok) { if (btn) btn.hidden = true; return; }
  if (!btn) {
    const host = document.querySelector('.sb-foot-main');
    if (!host) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'mb-bio-toggle';
    btn.className = 'mb-bio-toggle';
    btn.addEventListener('click', () => {
      const next = !window.CallinAndroid.bioLock();
      window.CallinAndroid.setBioLock(next);
      mbBioPaint();
      mbBuzz(20);
    });
    host.prepend(btn);
  }
  const on = !!bridge.bioLock?.();
  btn.hidden = false;
  btn.classList.toggle('is-on', on);
  btn.textContent = `${on ? '🔒' : '🔓'} ${t('mob.bio')}: ${t(on ? 'mob.bio.on' : 'mob.bio.off')}`;
  btn.title = t('mob.bio.hint');
}

function mbMobileInit() {
  mbMcardsBind();
  mbMfoldBind();
  mbBioPaint();
  new MutationObserver(mbBioPaint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const nav = window.navigate;
  if (typeof nav === 'function' && !nav._mbTab) {
    const wrapped = function () {
      const r = nav.apply(this, arguments);
      try { mbTabBuild(); mbTabSync(); mbCallbarPaint(); } catch (_) {}
      return r;
    };
    wrapped._mbTab = true;
    window.navigate = wrapped;
  }
  ['sb-badge-wv', 'sb-badge-open'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) new MutationObserver(mbTabSync).observe(el, { childList: true, characterData: true, subtree: true, attributes: true });
  });
  MB_PHONE_MQ.addEventListener?.('change', () => {
    if (typeof renderCampGrid === 'function' && document.getElementById('page-campaigns')?.classList.contains('active')) {
      if (typeof paintCampViewToggle === 'function') paintCampViewToggle();
      renderCampGrid();
    }
  });
  let tries = 0;
  const boot = setInterval(() => {
    if (currentUser && document.getElementById('app')?.style.display !== 'none') {
      mbTabBuild();
      clearInterval(boot);
    } else if (++tries > 240) clearInterval(boot);
  }, 500);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mbMobileInit);
else mbMobileInit();
