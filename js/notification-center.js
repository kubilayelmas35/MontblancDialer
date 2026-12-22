// ─────────────────────────────────────────────
// Unified notification center (chat + field + qc)
// ─────────────────────────────────────────────

let _notifTimer = null;
/** Maskot bildirim ipucu: ilk yüklemede tetikleme yok */
let _notifLastUnreadForMascot = null;
function _isValidFirmId(fid) {
  const v = String(fid || '').trim();
  if (!v || v === 'all') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

async function notifPickFirm() {
  const sel = document.getElementById('notif-firm-sel');
  const mine = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '') || currentUser?.firm_id || '';
  const superUser = typeof isSuperAdmin === 'function' && isSuperAdmin();
  if (!sel || !superUser) {
    if (sel) sel.hidden = true;
    return mine;
  }
  sel.hidden = false;
  if (sel.dataset.ready !== '1') {
    let firms = (typeof _allFirms !== 'undefined' && Array.isArray(_allFirms) && _allFirms.length) ? _allFirms : [];
    if (!firms.length && typeof sb === 'function') {
      firms = await sb('firms?select=id,name&order=name.asc').catch(() => []) || [];
    }
    const preferred = _isValidFirmId(mine) ? mine : 'all';
    sel.replaceChildren();
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = typeof t === 'function' ? t('notif.allfirms') : 'Tümü';
    sel.appendChild(allOpt);
    firms.forEach((f) => {
      if (!_isValidFirmId(f?.id)) return;
      const opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = f.name || f.id;
      sel.appendChild(opt);
    });
    sel.value = [...sel.options].some((o) => o.value === preferred) ? preferred : 'all';
    sel.dataset.ready = '1';
  }
  return sel.value || 'all';
}

function toggleNotificationCenter(forceOpen) {
  const el = document.getElementById('notification-center');
  if (!el) return;
  const open = forceOpen === undefined ? el.style.display === 'none' || !el.style.display : !!forceOpen;
  el.style.display = open ? 'block' : 'none';
  if (open && typeof opsMarkNoticesSeen === 'function') opsMarkNoticesSeen();
  if (open) loadNotificationCenter();
}

const NOTIF_CATS = [
  ['live', 'notif.cat.live', 'Canlı'],
  ['wv', 'notif.cat.wv', 'Aranacaklar'],
  ['appt', 'notif.cat.appt', 'Randevu'],
  ['cal', 'notif.cat.cal', 'Takvim'],
  ['meet', 'notif.cat.meet', 'Toplantı'],
  ['camp', 'notif.cat.camp', 'Kampanya'],
  ['qc', 'notif.cat.qc', 'QC'],
  ['field', 'notif.cat.field', 'Saha'],
  ['chat', 'notif.cat.chat', 'Sohbet'],
  ['job', 'notif.cat.job', 'İş'],
];
let _notifFilter = 'all';
let _notifItems = [];
let _notifGen = 0;

function notifOrderKey() {
  return `mb_notif_order_${currentUser?.id || '0'}`;
}

function notifCatIds() {
  return NOTIF_CATS.map((row) => row[0]);
}

function notifCatOrder() {
  const base = notifCatIds();
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(notifOrderKey()) || '[]'); } catch (e) {}
  const known = new Set(base);
  const order = (Array.isArray(saved) ? saved : []).filter((id) => known.has(id));
  base.forEach((id) => { if (!order.includes(id)) order.push(id); });
  return order;
}

function notifOrderedCats() {
  const order = notifCatOrder();
  return [...NOTIF_CATS].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
}

function notifMoveCat(id, dir) {
  const order = notifCatOrder();
  const visible = order.filter((cat) => _notifItems.some((item) => item.cat === cat));
  const from = visible.indexOf(id);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= visible.length) return;
  const a = order.indexOf(visible[from]);
  const b = order.indexOf(visible[to]);
  const swap = order[a];
  order[a] = order[b];
  order[b] = swap;
  try { localStorage.setItem(notifOrderKey(), JSON.stringify(order)); } catch (e) {}
  notifPaint();
}

function notifSay(key, fallback) {
  const value = typeof t === 'function' ? t(key) : '';
  return value && value !== key ? value : fallback;
}

function notifOwnApptsOnly() {
  return String(currentUser?.role || '') === 'agent';
}

function notifSlotWhen(tarih, saat) {
  const bits = String(tarih || '').split('-');
  const hm = String(saat || '').slice(0, 5);
  if (bits.length < 3) return hm;
  return `${bits[2]}.${bits[1]}.${bits[0]} ${hm}`.trim();
}

function notifHideKey() {
  return `mb_notif_hide_${currentUser?.id || '0'}`;
}

function notifHidden() {
  try {
    const rows = JSON.parse(localStorage.getItem(notifHideKey()) || '[]');
    return new Set(Array.isArray(rows) ? rows : []);
  } catch (e) {
    return new Set();
  }
}

function notifRememberHide(ids) {
  const set = notifHidden();
  ids.forEach((id) => { if (id) set.add(id); });
  try { localStorage.setItem(notifHideKey(), JSON.stringify([...set].slice(-300))); } catch (e) {}
}

function notifStoreId(row) {
  if (row?.id) return String(row.id);
  return `live:${row?.at || ''}:${row?.title || ''}:${String(row?.text || '').slice(0, 80)}`;
}

function notifSeenAt() {
  let seen = '';
  try { seen = localStorage.getItem(`mb_ops_notice_seen_${currentUser?.id || ''}`) || ''; } catch (e) {}
  return seen ? new Date(seen).getTime() : 0;
}

function notifPush(bucket, hidden, item) {
  if (!item?.id || hidden.has(item.id) || bucket.some((row) => row.id === item.id)) return;
  bucket.push(item);
}

function notifEmptyCard(title, body) {
  const card = document.createElement('div');
  card.className = 'notif-card';
  const head = document.createElement('div');
  head.className = 'notif-card-title';
  head.textContent = title || notifSay('notif.empty', 'Bildirim yok');
  const text = document.createElement('div');
  text.className = 'notif-card-body';
  text.textContent = body || notifSay('notif.none', 'Yeni bildirim bulunmuyor');
  card.append(head, text);
  return card;
}

function notifCard(item) {
  const card = document.createElement('div');
  card.className = 'notif-card';
  if (item.color && typeof opsHex === 'function') {
    const color = opsHex(item.color, '');
    if (color) {
      card.style.borderLeft = `4px solid ${color}`;
      card.style.background = typeof opsTint === 'function' ? opsTint(color) : '';
      card.style.color = '#1f2937';
    }
  }
  const top = document.createElement('div');
  top.className = 'notif-card-top';
  const title = document.createElement('div');
  title.className = 'notif-card-title';
  title.textContent = item.title;
  const meta = document.createElement('div');
  meta.className = 'notif-card-meta';
  meta.textContent = item.meta || '';
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'notif-del';
  del.dataset.notifDel = item.id;
  del.dataset.notifSrc = item.src;
  del.setAttribute('aria-label', notifSay('notif.del', 'Sil'));
  del.textContent = '×';
  top.append(title, meta, del);
  const body = document.createElement('div');
  body.className = 'notif-card-body';
  body.textContent = item.body || '';
  card.append(top, body);
  if (item.kind) {
    card.dataset.notifKind = item.kind;
    card.classList.add('is-link');
  }
  if (item.firmId) card.dataset.notifFirm = item.firmId;
  return card;
}

function notifPaint() {
  const list = document.getElementById('notification-center-list');
  const cats = document.getElementById('notif-cats');
  const badge = document.getElementById('tb-notif-badge');
  if (!list) return;
  const items = _notifItems;
  const groups = notifOrderedCats().map(([id, key, fb]) => ({
    id,
    label: notifSay(key, fb),
    items: items.filter((item) => item.cat === id),
  })).filter((group) => group.items.length);
  if (!groups.some((group) => group.id === _notifFilter)) _notifFilter = 'all';
  if (cats) {
    cats.replaceChildren();
    if (items.length) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = `notif-chip${_notifFilter === 'all' ? ' is-on' : ''}`;
      all.dataset.notifCat = 'all';
      all.textContent = `${notifSay('notif.cat.all', 'Tümü')} ${items.length}`;
      cats.appendChild(all);
      groups.forEach((group) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `notif-chip${_notifFilter === group.id ? ' is-on' : ''}`;
        chip.dataset.notifCat = group.id;
        chip.textContent = `${group.label} ${group.items.length}`;
        cats.appendChild(chip);
      });
    }
  }
  list.replaceChildren();
  const shown = _notifFilter === 'all' ? groups : groups.filter((group) => group.id === _notifFilter);
  if (!shown.length) {
    list.appendChild(notifEmptyCard());
  } else {
    shown.forEach((group) => {
      const sec = document.createElement('section');
      sec.className = 'notif-sec';
      const index = groups.findIndex((row) => row.id === group.id);
      const head = document.createElement('div');
      head.className = 'notif-sec-h';
      const name = document.createElement('span');
      name.textContent = group.label;
      const tools = document.createElement('div');
      tools.className = 'notif-sec-tools';
      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'notif-move';
      up.dataset.notifMove = 'up';
      up.dataset.notifMoveId = group.id;
      up.disabled = index <= 0;
      up.setAttribute('aria-label', notifSay('notif.up', 'Yukarı'));
      up.textContent = '↑';
      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'notif-move';
      down.dataset.notifMove = 'down';
      down.dataset.notifMoveId = group.id;
      down.disabled = index < 0 || index >= groups.length - 1;
      down.setAttribute('aria-label', notifSay('notif.down', 'Aşağı'));
      down.textContent = '↓';
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'notif-clear';
      clear.dataset.notifClear = group.id;
      clear.textContent = notifSay('notif.clear', 'Temizle');
      tools.append(up, down, clear);
      head.append(name, tools);
      sec.appendChild(head);
      group.items.forEach((item) => sec.appendChild(notifCard(item)));
      list.appendChild(sec);
    });
  }
  const unread = items.reduce((sum, item) => sum + (item.unread ? 1 : 0), 0);
  if (badge) {
    badge.textContent = unread > 99 ? '99+' : String(unread);
    badge.style.display = unread > 0 ? 'inline-flex' : 'none';
  }
  return unread;
}

function notifDropStored(ids) {
  if (!ids.size || typeof opsNoticeRows !== 'function' || typeof opsNoticeKey !== 'function') return;
  const rows = opsNoticeRows().filter((row) => !ids.has(notifStoreId(row)));
  try { localStorage.setItem(opsNoticeKey(), JSON.stringify(rows)); } catch (e) {}
}

function notifDismiss(id, src) {
  if (!id) return;
  if (src === 'store') notifDropStored(new Set([id]));
  else notifRememberHide([id]);
  _notifItems = _notifItems.filter((item) => item.id !== id);
  notifPaint();
}

function notifClearAll() {
  if (typeof opsNoticeKey === 'function') {
    try { localStorage.setItem(opsNoticeKey(), '[]'); } catch (e) {}
  }
  notifRememberHide(_notifItems.filter((item) => item.src !== 'store').map((item) => item.id));
  _notifItems = [];
  _notifFilter = 'all';
  notifPaint();
}

function notifClearCat(cat) {
  const gone = _notifItems.filter((item) => item.cat === cat);
  if (!gone.length) return;
  notifDropStored(new Set(gone.filter((item) => item.src === 'store').map((item) => item.id)));
  notifRememberHide(gone.filter((item) => item.src !== 'store').map((item) => item.id));
  _notifItems = _notifItems.filter((item) => item.cat !== cat);
  if (_notifFilter === cat) _notifFilter = 'all';
  notifPaint();
}

function notifBind() {
  const list = document.getElementById('notification-center-list');
  const cats = document.getElementById('notif-cats');
  if (list && list.dataset.bound !== '1') {
    list.dataset.bound = '1';
    list.addEventListener('click', (ev) => {
      const del = ev.target.closest('[data-notif-del]');
      if (del) {
        notifDismiss(del.dataset.notifDel, del.dataset.notifSrc);
        return;
      }
      const meet = ev.target.closest('[data-notif-kind="meet"]');
      if (meet) {
        if (typeof meetAcceptInvite === 'function') meetAcceptInvite(meet.dataset.notifFirm || '');
        toggleNotificationCenter(false);
        return;
      }
      const move = ev.target.closest('[data-notif-move]');
      if (move && !move.disabled) {
        notifMoveCat(move.dataset.notifMoveId, move.dataset.notifMove === 'down' ? 1 : -1);
        return;
      }
      const clear = ev.target.closest('[data-notif-clear]');
      if (clear) notifClearCat(clear.dataset.notifClear);
    });
  }
  if (cats && cats.dataset.bound !== '1') {
    cats.dataset.bound = '1';
    cats.addEventListener('click', (ev) => {
      const chip = ev.target.closest('[data-notif-cat]');
      if (!chip) return;
      _notifFilter = chip.dataset.notifCat || 'all';
      notifPaint();
    });
  }
}

async function loadNotificationCenter() {
  const list = document.getElementById('notification-center-list');
  const badge = document.getElementById('tb-notif-badge');
  const cats = document.getElementById('notif-cats');
  if (!list || !currentUser) return;
  const gen = ++_notifGen;
  const picked = await notifPickFirm();
  if (gen !== _notifGen) return;
  const fid = picked === 'all' ? 'all' : picked;
  if (fid !== 'all' && !_isValidFirmId(fid)) {
    _notifItems = [];
    if (cats) cats.replaceChildren();
    list.replaceChildren(notifEmptyCard(notifSay('notif.empty', 'Bildirim yok'), notifSay('ops.panel.needfirm', 'Önce firma seçin')));
    if (badge) badge.style.display = 'none';
    return;
  }
  const ff = fid === 'all' ? '' : `firm_id=eq.${fid}&`;
  const hidden = notifHidden();
  const out = [];
  const seenAt = notifSeenAt();
  const clock = (iso) => {
    const d = new Date(iso || '');
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  };

    if (typeof opsNoticeRows === 'function') {
    const lockTitles = new Set(['Slot seçildi', 'Slot gewählt', 'Slot kilitlendi', 'Slot gesperrt']);
    opsNoticeRows().forEach((row) => {
      if (row?.cat === 'cal' && lockTitles.has(String(row.title || ''))) return;
      const id = notifStoreId(row);
      notifPush(out, hidden, {
        cat: notifCatIds().includes(row?.cat) ? row.cat : 'live',
        src: 'store',
        id,
        title: `${row?.title || 'Bildirim'}${Number(row?.n) > 1 ? ` ×${row.n}` : ''}`,
        body: row?.text || '',
        meta: typeof opsNoticeWhen === 'function' ? opsNoticeWhen(row?.at) : clock(row?.at),
        color: row?.color || '',
        unread: new Date(row?.at || 0).getTime() > seenAt,
      });
    });
  }

  const ownAppts = notifOwnApptsOnly();
  try {
    if (ownAppts || window.MB_CHAT_ENABLED === false) throw new Error('skip');
    const chat = await sb(`chat_messages?${ff}order=created_at.desc&limit=5`).catch(() => []);
    const senderIds = [...new Set((chat || []).map((x) => x.sender_id).filter(Boolean))];
    let names = {};
    if (senderIds.length) {
      const users = await sb(`users?id=in.(${senderIds.join(',')})&select=id,name`).catch(() => []);
      (users || []).forEach((u) => { names[u.id] = u.name; });
    }
    (chat || []).forEach((c) => {
      notifPush(out, hidden, {
        cat: 'chat',
        src: 'hide',
        id: `chat:${c.id || `${c.sender_id}:${c.created_at}`}`,
        title: notifSay('notif.chat.title', 'Sohbet'),
        body: `${names[c.sender_id] || notifSay('notif.chat.user', 'Kullanıcı')}: ${c.body || c.file_name || notifSay('notif.chat.msg', 'Mesaj')}`,
        meta: clock(c.created_at),
        unread: c.sender_id !== currentUser.id,
      });
    });
  } catch (e) {}

  try {
    if (ownAppts) throw new Error('skip');
    const field = await sb(`field_tasks?${ff}status=eq.assigned&order=created_at.desc&limit=5`).catch(() => []);
    (field || []).forEach((task) => {
      const mine = task.assigned_to === currentUser.id;
      const fresh = Date.now() - new Date(task.created_at).getTime() < 48 * 3600 * 1000;
      notifPush(out, hidden, {
        cat: 'field',
        src: 'hide',
        id: `field:${task.id || task.created_at}`,
        title: notifSay('notif.field.title', 'Saha görevi'),
        body: `${typeof t === 'function' ? t('field.status.assigned') : 'Atandı'} · ${task.result_key && typeof fieldResultLabel === 'function' ? fieldResultLabel(task.result_key) : (typeof t === 'function' ? t('field.result.pending') : '')}`,
        meta: new Date(task.created_at).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
        unread: mine || (fresh && mbIsFirmAdmin()),
      });
    });
  } catch (e) {}

  try {
    const mine = ownAppts && currentUser?.id ? `agent_id=eq.${currentUser.id}&` : '';
    const qcRows = await sb(`appointments?${ff}${mine}durum=eq.qc_bekleniyor&select=id,nachname,son_guncelleme,agent_id&order=son_guncelleme.desc&limit=8`).catch(() => []);
    const loc = typeof mbLocale === 'function' ? mbLocale() : 'tr-TR';
    (qcRows || []).forEach((a) => {
      if (ownAppts && String(a.agent_id || '') !== String(currentUser.id)) return;
      const who = a.nachname || notifSay('notif.customer', 'Müşteri');
      notifPush(out, hidden, {
        cat: 'qc',
        src: 'hide',
        id: `qc:${a.id}`,
        title: notifSay('notif.qc.title', 'QC bekleyen'),
        body: (typeof tReplace === 'function' ? tReplace('notif.qc.body', { name: who }) : `${who} için değerlendirme bekleniyor`),
        meta: new Date(a.son_guncelleme || Date.now()).toLocaleDateString(loc),
        unread: ownAppts || ['qc', 'admin', 'firm_admin', 'super_admin'].includes(currentUser.role),
      });
    });
  } catch (e) {}

  try {
    if (ownAppts) throw new Error('skip');
    const events = await sb(`job_events?select=id,event_type,created_at,job_posts!inner(id,title,requester_firm_id)&order=created_at.desc&limit=12`).catch(() => []);
    (events || []).forEach((ev) => {
      const title = ev?.job_posts?.title || notifSay('notif.job.post', 'İş ilanı');
      const own = fid === 'all' || ev?.job_posts?.requester_firm_id === fid;
      const isWithdraw = ev.event_type === 'job_withdrawn';
      const eventLabel = {
        job_created: notifSay('notif.job.created', 'İlan yayınlandı'),
        job_withdrawn: notifSay('notif.job.withdraw', 'İlan geri çekildi'),
        job_joined: notifSay('notif.job.joined', 'İlana katılım'),
        submission_created: notifSay('notif.job.submitted', 'Teslim geldi'),
      }[ev.event_type] || notifSay('notif.job.update', 'İş güncellemesi');
      notifPush(out, hidden, {
        cat: 'job',
        src: 'hide',
        id: `job:${ev.id || ev.created_at}`,
        title: isWithdraw ? notifSay('notif.job.withdraw', 'İlan geri çekildi') : notifSay('notif.job.title', 'İş platformu'),
        body: isWithdraw ? `${title} · ${notifSay('notif.job.withdraw_body', 'rezerv iade edildi, ilan iptal')}` : `${title} · ${eventLabel}`,
        meta: clock(ev.created_at),
        unread: own || ['admin', 'firm_admin', 'super_admin', 'qc'].includes(currentUser.role),
      });
    });
  } catch (e) {}

  try {
    if (typeof meetMyInvites === 'function') {
      const invites = await meetMyInvites();
      (invites || []).forEach((row) => {
        const title = row.meet_rooms?.title || notifSay('notif.meet.title', 'Toplantı daveti');
        notifPush(out, hidden, {
          cat: 'meet',
          src: 'hide',
          kind: 'meet',
          firmId: row.meet_rooms?.firm_id || '',
          id: `meet:${row.room_id}:${row.created_at || ''}`,
          title: notifSay('notif.meet.title', 'Toplantı daveti'),
          body: `${title} · ${notifSay('notif.meet.body', 'Seni odaya aldılar.')}`,
          meta: clock(row.created_at),
          unread: true,
        });
      });
    }
  } catch (e) {}

  try {
    const prefs = typeof opsNotifyPrefs === 'function' ? opsNotifyPrefs() : null;
    if (prefs?.appt !== false && currentUser?.id) {
      const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
      const appts = await sb(`appointments?${ff}agent_id=eq.${currentUser.id}&termin_tarih=gte.${today}&select=id,nachname,telefonnummer,termin_tarih&order=termin_tarih.asc&limit=5`).catch(() => []);
      (appts || []).forEach((a) => {
        notifPush(out, hidden, {
          cat: 'appt',
          src: 'hide',
          id: `appt:${a.id}`,
          title: notifSay('ops.notice.appt', 'Randevun'),
          body: `${a.nachname || '—'} · ${a.termin_tarih || ''} · ${a.telefonnummer || ''}`,
          meta: '',
          unread: true,
        });
      });
    }
    if (!ownAppts && prefs?.campaign !== false && typeof opsRoleSeesWarn === 'function' && opsRoleSeesWarn()) {
      const ids = (typeof _opsDirective !== 'undefined' && Array.isArray(_opsDirective.ids)) ? _opsDirective.ids : [];
      if (ids.length) {
        const names = ids.map((id) => (typeof opsCampName === 'function' ? opsCampName(id) : id)).filter(Boolean).join(', ');
        notifPush(out, hidden, {
          cat: 'camp',
          src: 'hide',
          id: `camp:${ids.join(',')}`,
          title: notifSay('ops.notice.camps', 'Çalışılacak kampanyalar'),
          body: names,
          meta: '',
          unread: true,
        });
      }
    }
  } catch (e) {}

  try {
    if (fid !== 'all' && typeof sb === 'function') {
      if (typeof ensureFirmTakvimDefaultsLoaded === 'function') await ensureFirmTakvimDefaultsLoaded(fid);
      const since = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
      const locks = await sb(`takvim_slots?firm_id=eq.${fid}&durum=eq.kilitli&kilitli_at=gte.${since}&select=id,campaign_id,tarih,baslangic_saat,kilitli_agent_id,kilitli_at&order=kilitli_at.desc&limit=12`).catch(() => []);
      const rows = (locks || []).filter((slot) => slot?.id && String(slot.kilitli_agent_id || '') !== String(currentUser.id || ''));
      const adminSeesLock = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
      const lockNamed = (slot) => adminSeesLock || (typeof mbShowLockName === 'function' && mbShowLockName(slot.campaign_id));
      const needNames = rows.filter(lockNamed).map((slot) => slot.kilitli_agent_id).filter(Boolean);
      if (needNames.length && typeof opsNames === 'function') await opsNames(needNames);
      else if (needNames.length) {
        window._takvimAgentNameById = window._takvimAgentNameById || {};
        const missing = [...new Set(needNames.map(String))].filter((id) => !window._takvimAgentNameById[id]);
        if (missing.length) {
          const users = await sb(`users?id=in.(${missing.join(',')})&select=id,name`).catch(() => []);
          (users || []).forEach((u) => { if (u?.id) window._takvimAgentNameById[u.id] = u.name || ''; });
        }
      }
      if (typeof opsEnsureCampNames === 'function') await opsEnsureCampNames(rows.map((slot) => slot.campaign_id));
      rows.forEach((slot) => {
        const camp = (typeof opsCampName === 'function' && opsCampName(slot.campaign_id)) || notifSay('notif.slot.camp', 'Kampanya');
        const when = notifSlotWhen(slot.tarih, slot.baslangic_saat);
        const named = lockNamed(slot);
        const person = named ? ((typeof opsPerson === 'function' && opsPerson(slot.kilitli_agent_id)) || (typeof mbLockerName === 'function' ? mbLockerName(slot.kilitli_agent_id) : '')) : '';
        const body = person
          ? (typeof tReplace === 'function' ? tReplace('notif.slot.lock_name', { name: person, camp, when }) : `${person}, ${camp} kampanyasında ${when} slotunu kilitledi`)
          : (typeof tReplace === 'function' ? tReplace('notif.slot.lock', { camp, when }) : `${camp} kampanyasında ${when} slotu kilitlendi`);
        notifPush(out, hidden, {
          cat: 'cal',
          src: 'hide',
          id: `slot:${slot.id}`,
          title: notifSay('notif.slot.title', 'Slot kilitlendi'),
          body,
          meta: notifSlotWhen(slot.tarih, slot.baslangic_saat),
          unread: true,
        });
      });
    }
  } catch (e) {}

  if (gen !== _notifGen) return;
  _notifItems = out;
  const unread = notifPaint();
  if (_notifLastUnreadForMascot !== null && unread > _notifLastUnreadForMascot) {
    if (typeof window.hintCustEmptyNotifUnread === 'function') window.hintCustEmptyNotifUnread(unread);
  }
  _notifLastUnreadForMascot = unread;
}

function initNotificationCenter() {
  notifBind();
  if (_notifTimer) clearInterval(_notifTimer);
  _notifTimer = setInterval(() => {
    if (!currentUser) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof mbSbCongested === 'function' && mbSbCongested()) return;
    loadNotificationCenter();
  }, 45000);
  loadNotificationCenter();
}
