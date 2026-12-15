const TOUR_GUN = { Mon: 'pzt', Tue: 'sal', Wed: 'car', Thu: 'per', Fri: 'cum', Sat: 'cmt', Sun: 'paz' };
const TOUR_DEFAULTS = {
  aktif: false,
  kuyrukMod: 'revert',
  kampanyaDegis: true,
  kuyrukYenile: true,
  hedefManuel: false,
  hedefTarih: '',
  secili: '',
  auto: true,
  autoSwitch: true,
  kampanyaOto: true,
  bekleyen: false,
  bekleyenEsik: 3,
  olay: true,
  onay: true,
  veriEsik: 500,
  radiusKm: 30,
  yakinAdet: 100,
  hazirEsik: 3000,
  terminHedef: true,
  terminGunluk: 20,
  terminOgle: 8,
  terminOgleSaat: '13:00',
  terminIkindi: 15,
  terminIkindiSaat: '15:30',
  yolUyari: true,
  yolDk: 30,
  bosSlotAtla: true,
  minBos: 1,
  gecisBos: 0,
  cumartesi: false,
  ufuk: 14,
  ayniPrefix: true,
  kuyrukYer: 'son',
  geriKim: ['no_answer', 'voicemail'],
  geriKere: 2,
  geoGun: 30,
  selfHeal: true,
  selfHealDeneme: 2,
  zamanlayici: false,
  zamanAktif: '09:55',
  zamanPasif: '18:35',
};

let _tourPlan = null;
let _ariaShown = '';
let _ariaGunluk = null;
let _tourAltaSlot = true;
let _tourBusy = false;
let _tourWatchSig = '';
let _tourWatch = null;
let _tourFirmGeri = null;
let _tourFirmOutcomes = null;
let _tourSettings = { ...TOUR_DEFAULTS };
let _tourTab = 'kampanya';
const TOUR_LOCK_KEYS = ['lastCampId', 'lastDay', 'lastTickAt'];

function tourUserId() {
  return (typeof currentUser !== 'undefined' && currentUser?.id) ? String(currentUser.id) : '';
}

function tourAccountPrefs() {
  const pref = tourPref();
  const out = {};
  Object.keys(TOUR_DEFAULTS).forEach((key) => { if (key !== 'geriKim') out[key] = pref[key]; });
  return out;
}

function tourAdoptPrefs(saved) {
  if (!saved || typeof saved !== 'object') return;
  const knobs = {};
  Object.keys(TOUR_DEFAULTS).forEach((key) => {
    if (key !== 'geriKim' && saved[key] !== undefined) knobs[key] = saved[key];
  });
  _tourSettings = { ...tourPref(), ...knobs };
  tourPaintSettings();
}

function tourSay(key, fb, vars) {
  const raw = typeof t === 'function' ? t(key) : fb;
  let text = !raw || raw === key ? fb : raw;
  if (vars) Object.entries(vars).forEach(([k, v]) => { text = text.split('{' + k + '}').join(String(v)); });
  return text;
}

let _ariaSpoken = '';

function tourStory(plan, extra) {
  if (!plan?.pick?.id) return tourSay('aria.none', 'Mimi: boş slotu olan kampanya yok.');
  const row = (plan.rows || []).find((item) => item.id === plan.pick.id);
  if (!row) return tourSay('aria.none', 'Mimi: boş slotu olan kampanya yok.');
  const focus = extra?.rowId ? ((plan.rows || []).find((item) => item.id === extra.rowId) || row) : row;
  const whyKey = extra?.hold ? 'aria.why.hold' : plan.pick.kind === 'stay' ? 'aria.why.stay' : plan.pick.kind === 'switch' ? 'aria.why.switch' : 'aria.why.pick';
  const whyFb = extra?.hold
    ? 'Kampanyayı değiştirmedim. {camp} açık kaldı.'
    : plan.pick.kind === 'stay'
    ? '{day} gününde {camp} hâlâ en çok boş slota sahip, {n} boş. Onda kaldım.'
    : plan.pick.kind === 'switch'
      ? '{day} en yakın boş gün. {camp} geride kaldı, {n} boş slotu var. Ona geçtim.'
      : '{day} en yakın boş gün. {camp} kampanyasında {n} boş slot var, onu seçtim.';
  const why = tourSay(whyKey, whyFb, { day: plan.day, camp: focus.name, n: focus.bos });
  if (extra?.kind === 'nearby' && extra.added) {
    return `${tourSay('aria.watch', 'Mimi: {why}', { why })} ${ariaRoundBit(extra, focus)}`;
  }
  if (extra?.kind === 'nearby0') {
    return tourSay('aria.near0', 'Mimi: {why} {plz} çevresinde eklenecek kişi bulamadım.', { why, plz: focus.anchor || '' });
  }
  if (extra?.kind === 'nearwait') {
    return tourSay('aria.nearwait', 'Mimi: {why} Yakından yükleyecektim, sekme kapalı olduğu için beklettim. Sırada {pending} kişi var, eşik {esik}.', {
      why, pending: extra.pending, esik: extra.esik,
    });
  }
  if (extra?.kind === 'revert') {
    return tourSay('aria.revert', 'Mimi: {why} Kuyrukta {pending} kişi vardı. {n} kişiyi tekrar aramaya aldım.', { why, pending: focus.pending, n: extra.moved });
  }
  if (extra?.kind === 'told') return `${tourSay('aria.told', 'Mimi: {why} Temsilcilere bildirdim.', { why })} ${ariaQueuePlan(focus)}`;
  return `${tourSay('aria.watch', 'Mimi: {why}', { why })} ${ariaQueuePlan(focus)}`;
}

function ariaPlzList(plzs, max) {
  const list = [];
  (Array.isArray(plzs) ? plzs : []).forEach((item) => {
    const plz = tourPlz(item);
    if (plz && !list.includes(plz)) list.push(plz);
  });
  const cap = Math.max(1, max || 12);
  const shown = list.slice(0, cap).join('-');
  return list.length > cap ? `${shown}…` : shown;
}

function ariaRoundBit(extra, row) {
  const esik = Math.max(1, Number(extra?.esik) || Number(tourPref().veriEsik) || 500);
  const pending = Number(extra?.pending ?? row?.pending) || 0;
  const added = Number(extra?.added) || 0;
  const now = pending + added;
  const rest = now >= esik
    ? tourSay('aria.round.done', 'Eşiğe geldim.')
    : tourSay('aria.round.rest', 'Kalanı sonraki turda.');
  const q = extra?.created
    ? tourSay('aria.queue.new', 'Yeni kuyruk «{q}» açtım.', { q: extra.queueName })
    : tourSay('aria.queue.add', 'Var olan «{q}» kuyruğuna ekledim.', { q: extra.queueName });
  return tourSay('aria.round', 'Bu tur {n} kişi yükledim. Posta kodları {plzs}. {q} Sırada {pending} kişi vardı, şimdi {now} var, eşik {esik}. {rest}', {
    n: added,
    plzs: ariaPlzList(extra?.plzs, 12) || extra?.anchor || row?.anchor || '',
    q,
    pending,
    now,
    esik,
    rest,
  });
}

function tourOtherWatch() {
  const watch = _tourWatch;
  const me = tourUserId();
  return !!(watch && watch.aktif && watch.userId && me && String(watch.userId) !== me);
}

function ariaWatchLine() {
  if (tourOtherWatch()) return tourSay('aria.other', 'Başka bir yönetici bakıyor. Kampanya değiştirmedim, kimse yüklemedim.');
  if (_tourWatch && _tourWatch.aktif && String(_tourWatch.userId || '') === tourUserId()) return tourSay('aria.mine', 'Bu hesap bakıyor.');
  return '';
}

function ariaQueuePlan(row) {
  const pref = tourPref();
  const esik = Math.max(1, Number(pref.veriEsik) || 500);
  const pending = Number(row?.pending) || 0;
  const args = { pending, esik };
  if (tourEffectivePasif()) return tourSay('aria.queue.pasif', 'Sırada {pending} kişi var. Kapalıyken kimse yüklemem.', args);
  if (pref.kuyrukYenile === false) return tourSay('aria.queue.off', 'Sırada {pending} kişi var. Kuyruk kapalı, kimse yüklemedim.', args);
  if (pending >= esik) return tourSay('aria.queue.full', 'Sırada {pending} kişi var, eşik {esik}. Sıra dolu, kimse yüklemedim.', args);
  if (pref.kuyrukMod === 'yakin') {
    if (!row?.anchor) return tourSay('aria.queue.noanchor', 'Sırada {pending} kişi var. Yakından yüklemek için bu kampanyada posta kodu yok.', args);
    return tourSay('aria.queue.need.near', 'Sırada {pending} kişi var, eşik {esik}. Yakından kişi yüklerim.', args);
  }
  if (!(row?.revertIds || []).length) return tourSay('aria.queue.norevert', 'Sırada {pending} kişi var. Yeniden sıraya alınacak açılmayan kişi yok.', args);
  return tourSay('aria.queue.need.revert', 'Sırada {pending} kişi var, eşik {esik}. Açılmayanları yeniden sıraya alırım.', args);
}

function ariaName() {
  let raw = '';
  try {
    if (typeof getMascotPref === 'function') raw = getMascotPref('mb_mascot_name', '');
  } catch (e) {}
  const name = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 28);
  return name || 'Callin';
}

function ariaPaintName() {
  const name = ariaName();
  document.querySelectorAll('[data-aria-name]').forEach((el) => {
    el.textContent = name;
    el.setAttribute('data-tr', name);
    el.setAttribute('data-de', name);
  });
  const chip = document.getElementById('aria-live');
  const chipName = chip?.querySelector('.aria-live-name');
  if (chipName) chipName.textContent = name;
  document.querySelectorAll('#page-tour .tour-switch, #aria-pop .tour-switch, .aria-pop .tour-switch').forEach((el) => {
    el.setAttribute('aria-label', name);
  });
  if (typeof MB_PAGES !== 'undefined') {
    const page = MB_PAGES.find((item) => item.key === 'tour');
    if (page) page.label = name;
  }
  if (typeof ALL_PAGES !== 'undefined') {
    const page = ALL_PAGES.find((item) => item.key === 'tour');
    if (page) page.label = name;
  }
  const who = document.querySelector('#aria-pop .aria-pop-who span:last-child');
  if (who) who.textContent = name;
  const go = document.querySelector('#aria-pop .aria-pop-go');
  if (go) go.textContent = tourSay('aria.pop.open', '{name} sayfası', { name });
}

function ariaVoice(text) {
  const name = ariaName().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(text || '').replace(new RegExp(`^(?:Aria|Mimi|${name}):\\s*`, 'i'), '').trim();
}

function ariaContext() {
  const plan = _tourPlan;
  const row = plan?.pick?.id ? (plan.rows || []).find((item) => item.id === plan.pick.id) : null;
  const pasif = tourEffectivePasif();
  const esik = Math.max(1, Number(tourPref().veriEsik) || 500);
  const day = tourShortDay(plan?.day) || '';
  return {
    pasif,
    mode: pasif ? tourSay('aria.mode.off', 'Kapalı') : tourSay('aria.mode.on', 'Açık'),
    day,
    camp: row ? row.name : '',
    slots: row ? tourSay('aria.pop.slots', '{n} boş slot', { n: row.bos }) : '',
    queue: row ? tourSay('aria.pop.queue', 'Kuyruk {pending} / {esik}', { pending: row.pending, esik }) : '',
    pct: row ? Math.max(0, Math.min(100, Math.round((Number(row.pending) || 0) / esik * 100))) : 0,
    line: ariaVoice(_ariaShown || (plan ? tourStory(plan) : '')) || tourSay('aria.idle', 'Bakıyorum.'),
  };
}

function ariaEarlier(current) {
  const today = tourClock().ymd;
  const lines = _ariaGunluk && _ariaGunluk.day === today && Array.isArray(_ariaGunluk.lines) ? _ariaGunluk.lines : [];
  return lines.map((item) => ({ at: item.at || '', text: ariaVoice(tourLogText(item)) })).filter((item) => item.text && item.text !== current);
}

function ariaPaintNow() {
  const now = ariaContext();
  const mode = document.getElementById('aria-status-mode');
  if (mode) {
    mode.textContent = now.mode;
    mode.classList.toggle('is-on', !now.pasif);
    mode.classList.toggle('is-off', now.pasif);
  }
  const box = document.getElementById('aria-now');
  if (!box) return;
  const chips = [now.day, now.camp, now.slots].filter(Boolean);
  if (!chips.length && !now.queue) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  box.innerHTML = `${chips.length ? `<div class="aria-pop-chips">${chips.map((item) => `<span>${tourEsc(item)}</span>`).join('')}</div>` : ''}
${now.queue ? `<div class="aria-pop-meta">${tourEsc(now.queue)}</div><div class="tour-fill"><span style="width:${now.pct}%"></span></div>` : ''}`;
}

function ariaLiveBits() {
  const pref = tourPref();
  const pasif = tourEffectivePasif();
  const looking = !!document.getElementById('aria-live')?.classList.contains('is-looking');
  const camp = pref.kampanyaDegis !== false;
  const queue = pref.kuyrukYenile !== false;
  const badge = pasif
    ? tourSay('aria.now.off', 'Duruyor')
    : (looking ? tourSay('aria.now.look', 'Bakıyor') : tourSay('aria.now.live', 'Şimdi'));
  const hold = tourSay('aria.job.hold', 'Bekliyor');
  const idle = tourSay('aria.job.wait', 'Yapmıyor');
  return {
    pasif,
    looking,
    camp,
    queue,
    badge,
    campWord: pasif ? hold : (camp ? tourSay('aria.job.camp.do', 'Değiştiriyor') : idle),
    queueWord: pasif ? hold : (queue ? tourSay('aria.job.queue.do', 'Dolduruyor') : idle),
  };
}

function ariaSetLooking(on) {
  const mark = document.getElementById('aria-looking');
  const chip = document.getElementById('aria-live');
  const page = document.getElementById('page-tour');
  const pop = document.getElementById('aria-pop');
  if (mark) mark.hidden = !on;
  if (chip) chip.classList.toggle('is-looking', !!on);
  if (page) page.classList.toggle('is-aria-looking', !!on);
  if (pop) {
    pop.classList.toggle('is-looking', !!on);
    const badge = pop.querySelector('.aria-now-kicker b');
    if (badge && !pop.hidden) badge.textContent = ariaLiveBits().badge;
  }
}

function tourShortDay(ymd) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(ymd || '')) ? `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}` : '';
}

function tourChipFacts(plan) {
  const row = plan?.pick?.id ? (plan.rows || []).find((item) => item.id === plan.pick.id) : null;
  if (!row) return null;
  const name = String(row.name || '').trim();
  const lead = name.match(/^(\d+)\b/);
  return { camp: lead ? lead[1] : name.slice(0, 14), n: Number(row.bos) || 0, day: tourShortDay(plan.day) };
}

function ariaAdmin() {
  const role = (typeof currentUser !== 'undefined' && currentUser?.role) || '';
  return ['super_admin', 'admin', 'firm_admin'].includes(role);
}

function ariaModeLine() {
  return tourEffectivePasif()
    ? tourSay('aria.chip.pasif', 'Kapalı. Kendi kendine bakmıyorum.')
    : tourSay('aria.chip.on', 'Açık. Kendi kendime bakıyorum.');
}

function ariaIsModeLine(text) {
  const raw = ariaVoice(text);
  if (!raw) return true;
  return [
    ariaModeLine(),
    tourSay('aria.chip.pasif', 'Kapalı. Kendi kendine bakmıyorum.'),
    tourSay('aria.chip.on', 'Açık. Kendi kendime bakıyorum.'),
    tourSay('aria.idle', 'Bakıyorum.'),
    'Pasif. Kendi kendine bakmıyorum.',
    'Passiv. Ich schaue nicht von selbst.',
    'Aktif. Kendi kendime bakıyorum.',
    'Aktiv. Ich schaue von selbst.',
    'Kapalı. Kendi kendine bakmıyorum.',
    'Açık. Kendi kendime bakıyorum.',
    'Aus. Ich schaue nicht von selbst.',
    'An. Ich schaue von selbst.',
    'Bakıyorum.',
    'Ich schaue.',
  ].some((item) => ariaVoice(item) === raw);
}

function tourPaintLive(plan, line, speak) {
  let text = line || '';
  if (!text && !tourEffectivePasif() && plan?.pick?.id) text = tourStory(plan);
  if (!text || ariaIsModeLine(text)) text = ariaModeLine();
  if (text) _ariaShown = text;
  const chip = document.getElementById('aria-live');
  if (chip) {
    const facts = tourChipFacts(plan);
    const day = document.getElementById('aria-live-day');
    const camp = document.getElementById('aria-live-camp');
    const count = document.getElementById('aria-live-n');
    chip.hidden = !ariaAdmin();
    if (!chip.hidden && typeof mbFitStatus === 'function') requestAnimationFrame(() => mbFitStatus());
    chip.classList.toggle('is-on', !!facts);
    chip.classList.toggle('is-pasif', tourEffectivePasif());
    if (day) day.textContent = facts ? facts.day : '';
    if (camp) camp.textContent = facts ? facts.camp : '';
    if (count) count.textContent = facts ? String(facts.n) : '';
    const brand = ariaName();
    const chipName = chip.querySelector('.aria-live-name');
    if (chipName) chipName.textContent = brand;
    chip.removeAttribute('title');
    chip.setAttribute('aria-label', facts ? `${brand} ${facts.day} ${facts.camp}` : brand);
  }
  const note = document.getElementById('aria-last');
  if (note) note.textContent = ariaVoice(text);
  if (speak && text && text !== _ariaSpoken) {
    _ariaSpoken = text;
    tourSpeak(text);
  }
  ariaPaintName();
  ariaPaintNow();
  const pop = document.getElementById('aria-pop');
  if (pop && !pop.hidden) ariaFillPop();
  else void ariaRefreshAi(false);
}

function ariaPlacePop() {
  const pop = document.getElementById('aria-pop');
  const btn = document.getElementById('aria-live');
  if (!pop || !btn) return;
  if (pop.parentElement !== document.body) document.body.appendChild(pop);
  const rect = btn.getBoundingClientRect();
  const width = 360;
  let left = rect.left;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  if (left < 8) left = 8;
  pop.style.top = `${Math.round(rect.bottom + 8)}px`;
  pop.style.left = `${Math.round(left)}px`;
}

let _ariaAiSnap = null;
let _ariaAiTimer = null;
let _ariaCamps = [];
let _ariaCampsFirm = '';
let _ariaCampsAt = 0;
let _ariaHealth = null;
let _ariaHealthFirm = '';
let _ariaHealthAt = 0;
let _ariaHealthBusy = false;
const _ariaCampPick = Object.create(null);
const _ariaCampTimer = Object.create(null);
const _ariaAiBusy = Object.create(null);
let _ariaAiScroll = 0;
let _ariaAiBgTimer = null;

function ariaStartAiWatch() {
  if (_ariaAiBgTimer) return;
  _ariaAiBgTimer = setInterval(() => {
    const chip = document.getElementById('aria-live');
    if (!chip || chip.hidden || !ariaAdmin()) return;
    void ariaRefreshAi(false);
  }, 8000);
  void ariaRefreshAi(false);
}

function ariaAiPhaseWord(row) {
  if (row?.phase === 'talking') return tourSay('aria.ai.talk', 'Konuşuyor');
  if (row?.phase === 'ringing') return tourSay('aria.ai.ring', 'Arıyor');
  if (row?.running) return tourSay('aria.ai.run', 'Çalışıyor');
  if (row?.stopWhy) return row.stopWhy;
  return tourSay('aria.ai.stop', 'Duruyor');
}

function ariaAiTodayBits() {
  const stats = (typeof _callinDesk !== 'undefined' && _callinDesk?.stats) || window._callinAiCostToday || null;
  const appt = Number(stats?.appt) || 0;
  const dial = Number(stats?.dialed ?? stats?.n) || 0;
  const errs = typeof callinDeskErrors === 'function'
    ? callinDeskErrors().filter((row) => Date.now() - row.at < 30 * 60 * 1000).length
    : 0;
  return { appt, dial, errs };
}

function ariaAiPins() {
  try {
    const raw = JSON.parse(localStorage.getItem('mb_callin_pins') || '[]');
    return Array.isArray(raw) ? raw.map(String).filter(Boolean).slice(0, 2) : [];
  } catch (e) { return []; }
}

function ariaAiTogglePin(staffId) {
  const id = String(staffId || '');
  if (!id) return;
  let pins = ariaAiPins();
  if (pins.includes(id)) pins = pins.filter((item) => item !== id);
  else {
    pins = [id, ...pins.filter((item) => item !== id)].slice(0, 2);
  }
  try { localStorage.setItem('mb_callin_pins', JSON.stringify(pins)); } catch (e) {}
  void ariaRefreshAi(true);
}

function ariaAiFmtClock(secs) {
  const n = Math.max(0, Math.floor(Number(secs) || 0));
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function ariaAiLiveLineHtml(snap) {
  const who = String(snap?.talkWho || '').trim();
  const phase = snap?.talkPhase || '';
  if (!who && phase !== 'talking' && phase !== 'ringing') return '';
  const label = phase === 'talking'
    ? tourSay('aria.ai.talk', 'Konuşuyor')
    : tourSay('aria.ai.ring', 'Arıyor');
  const elapsed = snap?.talkAt ? ariaAiFmtClock((Date.now() - snap.talkAt) / 1000) : '';
  const staff = snap?.talkStaff ? ` · ${snap.talkStaff}` : '';
  return `<div class="aria-ai-live">
    <span class="aria-ai-live-dot" aria-hidden="true"></span>
    <b>${tourEsc(who || '—')}</b>
    <span>${tourEsc(label)}${elapsed ? ` · ${tourEsc(elapsed)}` : ''}${tourEsc(staff)}</span>
  </div>`;
}

function ariaQueueChipHtml() {
  const plan = typeof _tourPlan !== 'undefined' ? _tourPlan : null;
  const pref = typeof tourPref === 'function' ? tourPref() : {};
  const esik = Math.max(1, Number(pref.veriEsik) || 500);
  const pick = plan?.pick || null;
  const rows = Array.isArray(plan?.rows) ? plan.rows : [];
  const focus = pick?.id ? (rows.find((row) => row.id === pick.id) || pick) : null;
  const pending = focus
    ? Number(focus.pending) || 0
    : rows.reduce((sum, row) => sum + (Number(row.pending) || 0), 0);
  if (!plan && !pending) return '';
  if (!(pending > 0)) {
    const empty = tourSay('aria.pop.queue_empty', 'Kuyruk boş — aranacak kişi yok');
    return `<button type="button" class="aria-pop-chip is-bad" onclick="ariaOpenQueue()">${tourEsc(empty)}</button>`;
  }
  const tone = pending < esik ? 'is-bad' : pending < esik * 1.2 ? 'is-mid' : 'is-ok';
  const line = tourSay('aria.pop.queue_chip', '{n} bekliyor / eşik {e}')
    .replace('{n}', String(pending))
    .replace('{e}', String(esik));
  return `<button type="button" class="aria-pop-chip ${tone}" onclick="ariaOpenQueue()">${tourEsc(line)}</button>`;
}

function ariaAiTodayHtml() {
  const { appt, dial, errs } = ariaAiTodayBits();
  if (!appt && !dial && !errs) return '';
  const line = tourSay('aria.ai.today', '{appt} randevu · {dial} arama · {err} hata')
    .replace('{appt}', String(appt))
    .replace('{dial}', String(dial))
    .replace('{err}', String(errs));
  return `<button type="button" class="aria-ai-today" onclick="ariaOpenAiHist()">${tourEsc(line)}</button>`;
}

function ariaAiToolsHtml() {
  const soundOn = typeof callinDeskSoundOn === 'function' && callinDeskSoundOn();
  return `<div class="aria-ai-tools">
    <button type="button" class="aria-ai-tool${soundOn ? ' is-on' : ''}" onclick="ariaToggleSound()">${tourEsc(soundOn ? tourSay('callin.desk.sound.on', 'Ses açık') : tourSay('callin.desk.sound.off', 'Ses kapalı'))}</button>
  </div>`;
}

function ariaAiBlockHtml(snap) {
  const staff = snap?.staff || [];
  if (!staff.length) {
    return `<div class="aria-ai-box"><div class="aria-ai-hd">${tourEsc(tourSay('aria.ai.title', 'YZ personel'))}</div><p class="aria-pop-job">${tourEsc(tourSay('aria.ai.empty', 'Henüz YZ personel yok. Callin → Personel kur’dan ekle.'))}</p></div>`;
  }
  const pins = ariaAiPins();
  const today = window._callinStaffToday || {};
  const week = window._callinStaffWeek || {};
  const used = (row) => [Number(today[String(row.id)]?.dialed) || 0, Number(week[String(row.id)]?.dialed) || 0];
  const ordered = [...staff].sort((a, b) => {
    const pa = pins.indexOf(String(a.id));
    const pb = pins.indexOf(String(b.id));
    const wa = pa >= 0 ? pa : 99;
    const wb = pb >= 0 ? pb : 99;
    if (wa !== wb) return wa - wb;
    const [ta, ka] = used(a);
    const [tb, kb] = used(b);
    return (tb - ta) || (kb - ka) || String(a.name || '').localeCompare(String(b.name || ''), 'tr');
  });
  const sum = tourSay('aria.ai.sum', '{run} çalışıyor · {talk} konuşuyor · {ring} arıyor')
    .replace('{run}', String(snap.running || 0))
    .replace('{talk}', String(snap.talking || 0))
    .replace('{ring}', String(snap.ringing || 0));
  const stopAll = (snap.running || 0) > 0
    ? `<button type="button" class="aria-ai-stopall" onclick="ariaAiStopAll()">${tourEsc(tourSay('aria.ai.stop_all', 'Hepsini durdur'))}</button>`
    : '';
  const rows = ordered.map((row) => {
    const kind = row.kind === 'qc' ? tourSay('aria.ai.kind.qc', 'Kalite') : tourSay('aria.ai.kind.sales', 'Randevu');
    const who = row.who ? `<small class="aria-ai-who">${tourEsc(row.who)}${row.phone ? ` · ${tourEsc(row.phone)}` : ''}</small>` : '';
    const on = !!row.running;
    const talk = row.phase === 'talking';
    const ring = row.phase === 'ringing';
    const pinned = pins.includes(String(row.id));
    const phaseCls = talk ? ' is-talk' : (ring ? ' is-ring' : (on ? ' is-run' : ''));
    const whyCls = !on && row.stopWhy ? ' is-why' : '';
    const nowBtn = '';
    const busy = !!_ariaAiBusy[String(row.id)];
    return `<div class="aria-ai-row${on ? ' is-on' : ''}${phaseCls}${whyCls}${pinned ? ' is-pin' : ''}">
      <div class="aria-ai-main">
        <b><button type="button" class="aria-ai-pin${pinned ? ' is-on' : ''}" onclick="ariaAiTogglePin('${tourEsc(row.id)}')" title="${tourEsc(tourSay('aria.ai.pin', 'Üste sabitle'))}">${pinned ? '★' : '☆'}</button><span class="aria-ai-dot" aria-hidden="true"></span>${typeof mbAiMarkHtml === 'function' ? mbAiMarkHtml('is-blink', row) : ''}${tourEsc(row.name || row.id)}</b>
        <span class="aria-ai-kind">${tourEsc(kind)}</span>
        <small class="aria-ai-phase${whyCls}">${tourEsc(ariaAiPhaseWord(row))}</small>
        ${who}
      </div>
      <div class="aria-ai-acts">
        <div class="aria-ai-camps" role="group" aria-label="${tourEsc(tourSay('aria.ai.camps', 'Aktif kampanyalar'))}">${ariaAiCampsHtml(row)}</div>
        ${nowBtn}
        <div class="aria-ai-run${busy ? ' is-busy' : ''}">
          <span class="ai-run-cap${on ? ' is-on' : ''}">${tourEsc(on ? tourSay('aria.ai.run', 'Çalışıyor') : tourSay('ai.run.idle', 'Duruyor.'))}</span>
          <label class="ai-switch"><input type="checkbox"${on ? ' checked' : ''}${busy ? ' disabled' : ''} onchange="ariaAiToggle('${tourEsc(row.id)}', this.checked)"><i></i><span>${tourEsc(tourSay('ai.run.work', 'Çalışsın'))}</span></label>
        </div>
      </div>
    </div>`;
  }).join('');
  const liveCls = (snap?.talking || 0) > 0 ? ' is-talk' : ((snap?.ringing || 0) > 0 ? ' is-ring' : ((snap?.running || 0) > 0 ? ' is-run' : ''));
  return `<div class="aria-ai-box${liveCls}">
    <div class="aria-ai-hd"><span><span class="aria-ai-dot" aria-hidden="true"></span>${tourEsc(tourSay('aria.ai.title', 'YZ personel'))}</span><small>${tourEsc(sum)}</small></div>
    ${ariaAiLiveLineHtml(snap)}
    ${ariaAiTodayHtml()}
    ${ariaAiToolsHtml()}
    ${stopAll}
    <div class="aria-ai-list" onscroll="_ariaAiScroll=this.scrollTop">${rows}</div>
  </div>`;
}

/** Listede iki personel tam, üçüncünün yarısı görünür; kalanı kaydırılır. */
function ariaAiFitList(root) {
  const list = (root || document).querySelector?.('#aria-pop .aria-ai-list, .aria-ai-list');
  if (!list) return;
  const rows = list.querySelectorAll('.aria-ai-row');
  if (rows.length <= 2) {
    list.style.maxHeight = '';
    list.classList.remove('is-scroll');
    return;
  }
  const top = list.getBoundingClientRect().top;
  const third = rows[2].getBoundingClientRect();
  const cap = Math.round(third.top - top + Math.min(third.height * 0.45, 48));
  if (cap > 40) {
    list.style.maxHeight = `${cap}px`;
    list.classList.add('is-scroll');
  }
  list.scrollTop = _ariaAiScroll;
}

function ariaAiPaintHost(host) {
  if (!host || !_ariaAiSnap) return;
  host.innerHTML = ariaAiBlockHtml(_ariaAiSnap);
  ariaAiFitList(host);
}

function ariaPaintAiState(snap) {
  const talk = Number(snap?.talking || 0);
  const ring = Number(snap?.ringing || 0);
  const run = Number(snap?.running || 0);
  const live = talk > 0 || ring > 0 || run > 0;
  const who = String(snap?.talkWho || '').trim();
  const chip = document.getElementById('aria-live');
  if (chip) {
    chip.classList.toggle('is-ai-live', live);
    chip.classList.toggle('is-ai-talk', talk > 0);
    chip.classList.toggle('is-ai-ring', talk <= 0 && ring > 0);
    chip.classList.toggle('is-ai-run', talk <= 0 && ring <= 0 && run > 0);
    const n = document.getElementById('aria-live-ai');
    if (n) {
      n.hidden = !live;
      n.classList.toggle('is-talk', talk > 0);
      n.classList.toggle('is-ring', talk <= 0 && ring > 0);
      n.classList.toggle('is-who', !!(talk > 0 && who));
      if (talk > 0 && who) {
        n.textContent = who.length > 12 ? `${who.slice(0, 11)}…` : who;
        n.title = `${tourSay('aria.ai.talk', 'Konuşuyor')}: ${who}${snap?.talkStaff ? ` · ${snap.talkStaff}` : ''}`;
      } else if (talk > 0) {
        n.textContent = String(talk);
        n.title = tourSay('aria.ai.talk', 'Konuşuyor');
      } else if (ring > 0) {
        n.textContent = who ? (who.length > 12 ? `${who.slice(0, 11)}…` : who) : String(ring);
        n.title = who
          ? `${tourSay('aria.ai.ring', 'Arıyor')}: ${who}`
          : tourSay('aria.ai.ring', 'Arıyor');
        n.classList.toggle('is-who', !!who);
      } else if (run > 0) {
        n.textContent = String(run);
        n.title = tourSay('aria.ai.run', 'Çalışıyor');
      } else {
        n.textContent = '';
        n.title = '';
      }
    }
    const errEl = document.getElementById('aria-live-err');
    if (errEl) {
      const errs = typeof callinDeskErrors === 'function'
        ? callinDeskErrors().filter((row) => Date.now() - row.at < 30 * 60 * 1000).length
        : 0;
      errEl.hidden = errs <= 0;
      errEl.textContent = errs > 9 ? '9+' : String(errs || '');
      const tip = typeof callinDeskErrTip === 'function' ? callinDeskErrTip(5) : '';
      errEl.title = tip || tourSay('aria.ai.err_chip', '{n} hata · son 30 dk').replace('{n}', String(errs));
      errEl.onclick = (ev) => {
        ev.stopPropagation();
        ariaOpenErrors();
      };
    }
  }
  const pop = document.getElementById('aria-pop');
  if (pop) {
    pop.classList.toggle('is-ai-live', live);
    pop.classList.toggle('is-ai-talk', talk > 0);
    pop.classList.toggle('is-ai-ring', talk <= 0 && ring > 0);
    pop.classList.toggle('is-ai-run', talk <= 0 && ring <= 0 && run > 0);
  }
}

function ariaAiCampOn(row, campId, active) {
  const id = String(campId || '');
  if (ariaAiCampTone(row, id).blocked) return false;
  const focus = (Array.isArray(row?.focus_ids) ? row.focus_ids : []).map(String).filter((item) => active.includes(item));
  if (focus.length) return focus.includes(id);
  const allowed = (typeof mbAiCampIds === 'function' ? mbAiCampIds(row) : []).filter((item) => active.includes(item));
  if (allowed.length && allowed.length < active.length) return allowed.includes(id);
  return true;
}

function ariaAiCampTone(row, campId) {
  const health = _ariaHealth;
  const id = String(campId || '');
  if (!health || !id || health.failed?.has(id)) return { cls: '', title: '', blocked: false };
  if (row?.kind === 'qc') {
    if (!health.qcKnown) return { cls: '', title: '', blocked: false };
    const tomorrow = health.qcTomorrow?.has(id);
    const later = health.qcLater?.has(id);
    if (!tomorrow && !later) {
      return { cls: 'is-noslot is-blocked', title: tourSay('ai.run.camp.qc.none', 'Yarın ve sonrası için kalite bekleyen yok'), blocked: true };
    }
    if (!tomorrow && later) {
      return { cls: 'is-nodata', title: tourSay('ai.run.camp.qc.tomorrow', 'Yarın için kalite bekleyen yok'), blocked: false };
    }
    return { cls: '', title: '', blocked: false };
  }
  const nodata = !health.data?.has(id);
  const noslot = !!health.cal?.has(id) && !health.free?.has(id);
  const tips = [];
  if (nodata) tips.push(tourSay('ai.run.camp.nodata', 'Veri yok'));
  if (noslot) tips.push(tourSay('ai.run.camp.noslot', 'Takvimde boş saat yok'));
  const cls = nodata && noslot ? 'is-both' : nodata ? 'is-nodata' : noslot ? 'is-noslot' : '';
  return { cls, title: tips.join('. '), blocked: false };
}

function ariaAiCampsHtml(row) {
  const camps = _ariaCamps || [];
  if (!camps.length) {
    return `<span class="aria-ai-camp-empty">${tourEsc(tourSay('aria.ai.no_camp', 'Aktif kampanya yok.'))}</span>`;
  }
  const active = camps.map((camp) => String(camp.id));
  const local = _ariaCampPick[String(row.id)];
  const staffId = tourEsc(row.id);
  return camps.map((camp) => {
    const cid = String(camp.id);
    const tone = ariaAiCampTone(row, cid);
    const on = !tone.blocked && (Array.isArray(local) ? local.includes(cid) : ariaAiCampOn(row, cid, active));
    const name = String(camp.name || '').trim() || cid.slice(0, 6);
    const short = name.length > 16 ? `${name.slice(0, 15)}…` : name;
    const title = tone.title ? `${name} · ${tone.title}` : name;
    return `<button type="button" class="aria-ai-camp${on ? ' is-on' : ''}${tone.cls ? ` ${tone.cls}` : ''}" data-aria-camp="${staffId}" data-camp="${tourEsc(cid)}" aria-pressed="${on ? 'true' : 'false'}" title="${tourEsc(title)}" onclick="ariaAiCampToggle('${staffId}','${tourEsc(cid)}')">${tourEsc(short)}</button>`;
  }).join('');
}

function ariaAiPack(row) {
  const active = (_ariaCamps || []).map((camp) => String(camp.id)).filter((id) => typeof mbAiUuid !== 'function' || mbAiUuid(id));
  const savedFocus = (Array.isArray(row?.focus_ids) ? row.focus_ids : []).map(String).filter((id) => typeof mbAiUuid !== 'function' || mbAiUuid(id));
  const savedAll = typeof mbAiCampIds === 'function' ? mbAiCampIds(row) : savedFocus;
  const local = _ariaCampPick[String(row?.id || '')];
  let focus;
  if (Array.isArray(local)) focus = local.filter((id) => (!active.length || active.includes(id)) && !ariaAiCampTone(row, id).blocked);
  else if (active.length) focus = active.filter((id) => ariaAiCampOn(row, id, active));
  else focus = savedFocus.length ? savedFocus : savedAll;
  const hidden = savedAll.filter((id) => !active.includes(id));
  return { focus, all: [...focus, ...hidden] };
}

async function ariaLoadCamps(firmId) {
  const fid = String(firmId || '');
  if (!fid) {
    _ariaCamps = [];
    return _ariaCamps;
  }
  if (_ariaCampsFirm === fid && Date.now() - _ariaCampsAt < 20000) return _ariaCamps;
  let rows = [];
  if (typeof _aiDesk !== 'undefined' && _aiDesk && String(typeof _aiFirmId !== 'undefined' ? _aiFirmId : '') === fid) {
    rows = (_aiDesk.camps || []).filter((camp) => String(camp?.status || 'active') === 'active');
  }
  if (!rows.length && typeof sb === 'function') {
    rows = await sb(`campaigns?firm_id=eq.${encodeURIComponent(fid)}&status=eq.active&select=id,name,status&order=name.asc`).catch(() => []) || [];
  }
  _ariaCamps = (Array.isArray(rows) ? rows : []).filter((camp) => camp?.id).map((camp) => ({
    id: String(camp.id),
    name: String(camp.name || '').trim(),
    status: camp.status || 'active',
  }));
  _ariaCamps.forEach((camp) => {
    if (typeof mbAiCampNameRemember === 'function') mbAiCampNameRemember(camp.id, camp.name);
  });
  _ariaCampsFirm = fid;
  _ariaCampsAt = Date.now();
  return _ariaCamps;
}

async function ariaLoadCampHealth(firmId) {
  const fid = String(firmId || '');
  if (!fid || typeof mbAiCampHealth !== 'function' || _ariaHealthBusy) return _ariaHealth;
  if (_ariaHealth && _ariaHealthFirm === fid && Date.now() - _ariaHealthAt < 20000) return _ariaHealth;
  _ariaHealthBusy = true;
  try {
    const ids = (_ariaCamps || []).map((camp) => camp.id);
    const needQc = (_ariaAiSnap?.staff || []).some((row) => row.kind === 'qc');
    const health = await mbAiCampHealth(fid, ids, needQc);
    if (String(_ariaAiSnap?.firmId || '') !== fid) return _ariaHealth;
    _ariaHealth = health;
    _ariaHealthFirm = fid;
    _ariaHealthAt = Date.now();
    const pop = document.getElementById('aria-pop');
    const host = pop && !pop.hidden ? pop.querySelector('[data-aria-ai]') : null;
    ariaAiPaintHost(host);
  } finally {
    _ariaHealthBusy = false;
  }
  return _ariaHealth;
}

function ariaAiCampToggle(staffId, campId) {
  const row = (_ariaAiSnap?.staff || []).find((item) => String(item.id) === String(staffId));
  if (!row) return;
  const tone = ariaAiCampTone(row, campId);
  if (tone.blocked) {
    if (typeof toast === 'function') toast(tone.title || tourSay('ai.run.camp.qc.none', 'Yarın ve sonrası için kalite bekleyen yok'), 'warn');
    return;
  }
  const active = (_ariaCamps || []).map((camp) => String(camp.id));
  const current = Array.isArray(_ariaCampPick[String(staffId)])
    ? _ariaCampPick[String(staffId)].slice()
    : active.filter((id) => ariaAiCampOn(row, id, active));
  const id = String(campId || '');
  const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
  _ariaCampPick[String(staffId)] = next;
  document.querySelectorAll(`[data-aria-camp="${CSS.escape(String(staffId))}"]`).forEach((btn) => {
    const on = next.includes(String(btn.getAttribute('data-camp') || ''));
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  clearTimeout(_ariaCampTimer[staffId]);
  _ariaCampTimer[staffId] = setTimeout(() => { void ariaAiCampCommit(staffId); }, 350);
}

async function ariaAiCampCommit(staffId) {
  const ids = _ariaCampPick[String(staffId)];
  if (!Array.isArray(ids) || typeof mbAiSaveStaffCamps !== 'function') return;
  const row = (_ariaAiSnap?.staff || []).find((item) => String(item.id) === String(staffId));
  const pack = ariaAiPack(row || { id: staffId, focus_ids: ids, campaign_ids: ids });
  const firmId = _ariaAiSnap?.firmId || (typeof tourFirmId === 'function' ? tourFirmId() : '') || '';
  const ok = await mbAiSaveStaffCamps(staffId, pack, firmId);
  if (!ok || !row) return;
  row.focus_ids = pack.focus.slice();
  row.campaign_ids = pack.all.slice();
  row.campaign_id = pack.all.length === 1 ? pack.all[0] : '';
}

async function ariaRefreshAi(forcePaint) {
  if (typeof mbAiLiveSnapshot !== 'function') return null;
  _ariaAiSnap = await mbAiLiveSnapshot().catch(() => null);
  if (forcePaint) {
    await ariaLoadCamps(_ariaAiSnap?.firmId);
    void ariaLoadCampHealth(_ariaAiSnap?.firmId);
  }
  const desk = typeof _callinDesk !== 'undefined' ? _callinDesk : null;
  if ((!desk?.stats || desk.firmId !== _ariaAiSnap?.firmId) && typeof callinDeskLoadStats === 'function') {
    try { await callinDeskLoadStats(); } catch (_) {}
  }
  ariaPaintAiState(_ariaAiSnap);
  const pop = document.getElementById('aria-pop');
  if (forcePaint && pop && !pop.hidden) {
    ariaAiPaintHost(pop.querySelector('[data-aria-ai]'));
  }
  return _ariaAiSnap;
}

async function ariaAiGateStart(row) {
  if (!row) return false;
  const settings = window._aiFirmSettings?.[_ariaAiSnap?.firmId]
    || (typeof _aiDesk !== 'undefined' ? _aiDesk?.settings : null)
    || {};
  if (typeof mbAiFirmReady === 'function' && !mbAiFirmReady(settings)) {
    if (typeof toast === 'function') toast(tourSay('ai.run.not_ready', 'Önce şirket adı ve dakika fiyatı hazır olsun.'), 'err');
    return false;
  }
  if (typeof mbAiWithinHours === 'function' && !mbAiWithinHours(row)) {
    if (typeof toast === 'function') {
      toast(tourSay('ai.run.hours_lock', 'Çalışma saati dışında açılamaz ({from}–{until}).')
        .replace('{from}', String(row.call_from || '').slice(0, 5))
        .replace('{until}', String(row.call_until || '').slice(0, 5)), 'err');
    }
    return false;
  }
  if (typeof mbAiQuotaBlocked === 'function' && mbAiQuotaBlocked(settings)) {
    if (typeof toast === 'function') toast(tourSay('ai.run.quota_lock', 'Günlük YZ dakika kotası doldu. Yeni arama yok.'), 'err');
    return false;
  }
  if (row.kind === 'qc') return true;
  const focus = typeof mbAiFocusIds === 'function' ? mbAiFocusIds(row) : [];
  const pool = focus.length ? focus : (typeof mbAiCampIds === 'function' ? mbAiCampIds(row) : []);
  if (!pool.length) {
    if (typeof toast === 'function') toast(tourSay('ai.run.no_camp', 'Önce personel kartında kampanya seçin.'), 'err');
    return false;
  }
  const firmId = _ariaAiSnap?.firmId || (typeof _aiFirmId !== 'undefined' ? _aiFirmId : '') || '';
  if (typeof mbAiCampsHaveQueue === 'function') {
    const hasQueue = await mbAiCampsHaveQueue(firmId, pool);
    if (!hasQueue) {
      if (typeof toast === 'function') {
        toast(tourSay('ai.run.noqueue', 'Seçili kampanyalarda aranacak kişi yok (pending / geri arama / cevapsız).'), 'warn');
      }
      return false;
    }
  }
  if (typeof mbAiCampsMissingSlots !== 'function') return true;
  const missing = await mbAiCampsMissingSlots(pool);
  if (!missing.length) return true;
  const labels = typeof mbAiResolveCampNames === 'function'
    ? await mbAiResolveCampNames(missing)
    : missing.map((id) => (typeof mbAiCampName === 'function' ? mbAiCampName(id) : id) || id);
  const names = (labels || []).filter(Boolean).join(', ');
  const ask = tourSay('ai.run.noslot_ask', 'Şu takvimlerde boş slot yok: {names}. Yine de başlatılsın mı?')
    .replace('{names}', names || '—');
  if (typeof mbConfirm === 'function') return mbConfirm(ask, tourSay('aria.ai.start', 'Başlat'));
  return window.confirm(ask);
}

async function ariaAiToggle(staffId, on) {
  const sid = String(staffId || '');
  if (typeof mbAiSetRunning !== 'function' || !sid || _ariaAiBusy[sid]) return;
  const want = on === true || on === 'true';
  const row = (_ariaAiSnap?.staff || []).find((item) => String(item.id) === sid);
  clearTimeout(_ariaCampTimer[sid]);
  const pack = row ? ariaAiPack(row) : { focus: [], all: [] };
  const repaint = () => {
    const pop = document.getElementById('aria-pop');
    if (pop && !pop.hidden) ariaAiPaintHost(pop.querySelector('[data-aria-ai]'));
  };
  _ariaAiBusy[sid] = true;
  repaint();
  let ok = false;
  try {
    if (want) {
      if (row?.kind !== 'qc' && !pack.focus.length) {
        if (typeof toast === 'function') toast(tourSay('aria.ai.pick', 'Önce bir kampanya seç.'), 'err');
        return;
      }
      if (row && pack.focus.length) {
        row.focus_ids = pack.focus.slice();
        row.campaign_ids = pack.all.slice();
        row.campaign_id = pack.all.length === 1 ? pack.all[0] : '';
      }
      const gate = await ariaAiGateStart(row);
      if (!gate) return;
    } else if (typeof mbAiSetStopWhy === 'function') {
      mbAiSetStopWhy(sid, 'manual');
    }
    const firmId = _ariaAiSnap?.firmId || (typeof tourFirmId === 'function' ? tourFirmId() : '') || '';
    ok = await mbAiSetRunning(sid, want, firmId, want && pack.focus.length ? pack : undefined);
    if (!ok && typeof toast === 'function') toast(tourSay('aria.ai.err', 'YZ personel güncellenemedi'), 'err');
    if (ok && row) row.running = want;
  } finally {
    delete _ariaAiBusy[sid];
    if (!ok) repaint();
  }
  await ariaRefreshAi(true);
  if (typeof toast === 'function' && ok) {
    toast(want
      ? tourSay('aria.ai.started', 'YZ personel çalışıyor')
      : tourSay('aria.ai.stopped', 'YZ personel durdu'), 'ok');
  }
}

async function ariaAiStopAll() {
  const list = (_ariaAiSnap?.staff || []).filter((row) => row.running);
  if (!list.length) return;
  const ask = tourSay('callin.desk.stop_ask', 'Çalışan tüm YZ personeli dursun mu?');
  const ok = typeof mbConfirm === 'function'
    ? await mbConfirm(ask, tourSay('aria.ai.stop_all', 'Hepsini durdur'))
    : window.confirm(ask);
  if (!ok) return;
  if (typeof mbAiStopAll === 'function' && typeof _aiDesk !== 'undefined' && _aiDesk?.staff?.length) {
    await mbAiStopAll();
  } else {
    for (const row of list) {
      if (typeof mbAiSetStopWhy === 'function') mbAiSetStopWhy(row.id, 'stop_all');
      await mbAiSetRunning(row.id, false);
    }
  }
  await ariaRefreshAi(true);
  if (typeof toast === 'function') {
    toast(tourSay('callin.desk.stop_ok', '{n} YZ durdu.').replace('{n}', String(list.length)), 'ok');
  }
}

function ariaOpenAiRun() {
  ariaClosePop();
  if (typeof navigate === 'function') navigate('tour');
  setTimeout(() => { if (typeof callinTab === 'function') callinTab('run'); }, 80);
}

function ariaOpenAiHist() {
  ariaClosePop();
  if (typeof mbAiScoreOpenHist === 'function') {
    mbAiScoreOpenHist('', '');
    return;
  }
  ariaOpenAiRun();
}

function ariaOpenQueue() {
  ariaClosePop();
  if (typeof navigate === 'function') navigate('tour');
  setTimeout(() => { if (typeof callinTab === 'function') callinTab('auto'); }, 80);
}

function ariaOpenErrors() {
  ariaClosePop();
  if (typeof navigate === 'function') navigate('tour');
  setTimeout(() => {
    if (typeof callinTab === 'function') callinTab('auto');
    document.getElementById('callin-desk')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 80);
}

function ariaToggleSound() {
  if (typeof callinDeskToggleSound === 'function') callinDeskToggleSound();
  void ariaRefreshAi(true);
}

function ariaToggleTrust() {
  if (typeof callinDeskToggleTrust === 'function') callinDeskToggleTrust();
  void ariaRefreshAi(true);
}

function ariaAiCallNow(staffId) {
  ariaClosePop();
  if (typeof navigate === 'function') navigate('tour');
  setTimeout(() => {
    if (typeof callinTab === 'function') callinTab('run');
    if (typeof mbAskRunCallNow === 'function') void mbAskRunCallNow(staffId || '');
  }, 120);
}

function ariaFillPop() {
  const pop = document.getElementById('aria-pop');
  if (!pop) return;
  const now = ariaContext();
  const live = ariaLiveBits();
  const chips = [now.day, now.camp, now.slots].filter(Boolean);
  const earlier = ariaEarlier(now.line).slice(-3);
  const qChip = ariaQueueChipHtml();
  const { errs } = ariaAiTodayBits();
  const errTip = typeof callinDeskErrTip === 'function' ? callinDeskErrTip(5) : '';
  const errChip = errs
    ? `<button type="button" class="aria-pop-chip is-err" title="${tourEsc(errTip || tourSay('aria.ai.err_chip', '{n} hata · son 30 dk').replace('{n}', String(errs)))}" onclick="ariaOpenErrors()">${tourEsc(tourSay('aria.ai.err_chip', '{n} hata · son 30 dk').replace('{n}', String(errs)))}</button>`
    : '';
  pop.classList.toggle('is-off', live.pasif);
  pop.classList.toggle('is-live', !live.pasif);
  pop.classList.toggle('is-looking', live.looking);
  pop.innerHTML = `<div class="aria-pop-head">
  <span class="aria-pop-who"><span class="aria-orb" aria-hidden="true"></span><span>${tourEsc(ariaName())}</span></span>
  <div class="tour-switch aria-pop-switch" role="group" aria-label="${tourEsc(ariaName())}">
    <button type="button" class="tour-switch-btn is-off-side${now.pasif ? ' is-on' : ''}" onclick="tourSetMode(false)">${tourEsc(tourSay('aria.mode.off', 'Kapalı'))}</button>
    <button type="button" class="tour-switch-btn is-on-side${now.pasif ? '' : ' is-on'}" onclick="tourSetMode(true)">${tourEsc(tourSay('aria.mode.on', 'Açık'))}</button>
  </div>
</div>
<div class="aria-now-card">
  <div class="aria-now-kicker"><span class="aria-ping" aria-hidden="true"></span><b>${tourEsc(live.badge)}</b></div>
  <p class="aria-pop-line">${tourEsc(now.line)}</p>
</div>
<div class="aria-pop-jobs">
  <label class="aria-job${live.camp && !live.pasif ? ' is-doing' : ''}${live.camp ? '' : ' is-wait'}" title="${tourEsc(tourSay('aria.job.camp.tip', 'Açıkken kampanyayı değiştirir. Kapalıyken açık kampanyada kalır.'))}"><input type="checkbox" ${live.camp ? 'checked' : ''} onchange="tourFlag('kampanyaDegis', this)"><span class="aria-job-copy"><b>${tourEsc(tourSay('aria.job.camp', 'Kampanya'))}</b><small>${tourEsc(live.campWord)}</small></span></label>
  <label class="aria-job${live.queue && !live.pasif ? ' is-doing' : ''}${live.queue ? '' : ' is-wait'}" title="${tourEsc(tourSay('aria.job.queue.tip', 'Açıkken kuyruğu doldurur. Kapalıyken kuyruğa kimse yazmaz.'))}"><input type="checkbox" ${live.queue ? 'checked' : ''} onchange="tourFlag('kuyrukYenile', this)"><span class="aria-job-copy"><b>${tourEsc(tourSay('aria.job.queue', 'Kuyruk'))}</b><small>${tourEsc(live.queueWord)}</small></span></label>
</div>
${ariaWatchLine() ? `<p class="aria-pop-job">${tourEsc(ariaWatchLine())}</p>` : ''}
${chips.length || qChip || errChip ? `<div class="aria-pop-chips">${chips.map((item) => `<span>${tourEsc(item)}</span>`).join('')}${qChip}${errChip}</div>` : ''}
${now.queue ? `<div class="aria-pop-meta">${tourEsc(now.queue)}</div><div class="tour-fill"><span style="width:${now.pct}%"></span></div>` : ''}
<div data-aria-ai>${ariaAiBlockHtml(_ariaAiSnap)}</div>
${earlier.length ? `<div class="aria-pop-earlier"><span>${tourEsc(tourSay('aria.earlier', 'Bugün daha önce'))}</span>${earlier.map((item) => `<p><b>${tourEsc(item.at)}</b> ${tourEsc(item.text)}</p>`).join('')}</div>` : ''}
<button type="button" class="aria-pop-go" onclick="ariaOpenAiRun()">${tourEsc(tourSay('aria.pop.go_run', 'Callin · YZ arama'))}</button>`;
  ariaAiFitList(pop);
  void ariaRefreshAi(true);
}

function ariaOpenPop() {
  const pop = document.getElementById('aria-pop');
  const btn = document.getElementById('aria-live');
  if (!pop || !btn || btn.hidden) return;
  if (typeof mbCloseTopbarPops === 'function') mbCloseTopbarPops('aria');
  ariaFillPop();
  pop.hidden = false;
  btn.classList.add('is-open');
  btn.setAttribute('aria-expanded', 'true');
  ariaPlacePop();
  if (_ariaAiTimer) clearInterval(_ariaAiTimer);
  _ariaAiTimer = setInterval(() => {
    const open = document.getElementById('aria-pop');
    if (!open || open.hidden) {
      clearInterval(_ariaAiTimer);
      _ariaAiTimer = null;
      return;
    }
    void ariaRefreshAi(true);
  }, 2000);
}

function ariaClosePop() {
  const pop = document.getElementById('aria-pop');
  const btn = document.getElementById('aria-live');
  if (pop) pop.hidden = true;
  if (btn) {
    btn.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
  }
  if (_ariaAiTimer) {
    clearInterval(_ariaAiTimer);
    _ariaAiTimer = null;
  }
}

function ariaTogglePop(ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const pop = document.getElementById('aria-pop');
  if (!pop) return;
  if (!pop.hidden) ariaClosePop();
  else ariaOpenPop();
}

function ariaShowPop() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  clearTimeout(window._ariaPopHide);
  const pop = document.getElementById('aria-pop');
  if (pop && !pop.hidden) return;
  ariaOpenPop();
}

function ariaScheduleHide() {
  clearTimeout(window._ariaPopHide);
  window._ariaPopHide = setTimeout(() => {
    const pop = document.getElementById('aria-pop');
    const btn = document.getElementById('aria-live');
    if (!pop || pop.hidden) return;
    if (btn?.matches(':hover') || pop.matches(':hover')) return;
    ariaClosePop();
  }, 180);
}

function ariaChipBos() {
  const row = _tourPlan?.pick?.id ? (_tourPlan.rows || []).find((item) => item.id === _tourPlan.pick.id) : null;
  return row ? Number(row.bos) || 0 : null;
}

function ariaHm(value) {
  return String(value || '').slice(0, 5);
}

function ariaWatched(ymd, campId) {
  if (!_tourPlan?.day || !_tourPlan?.pick?.id) return false;
  if (ymd && ymd !== _tourPlan.day) return false;
  if (campId && campId !== _tourPlan.pick.id) return false;
  return true;
}

function ariaDelta(kind, detail) {
  const d = detail || {};
  const hit = (ymd, campId) => ariaWatched(ymd, campId);
  if (kind === 'alta-open' || kind === 'add' || kind === 'free') return hit(d.day, d.campId) ? 1 : 0;
  if (kind === 'book') return hit(d.day, d.campId) ? -1 : 0;
  if (kind === 'del') return d.empty && hit(d.day, d.campId) ? -1 : 0;
  if (kind === 'move') {
    let n = 0;
    if (hit(d.toDay, d.campId)) n -= 1;
    if (hit(d.fromDay, d.campId)) n += 1;
    return n;
  }
  return 0;
}

function ariaCountBit(was, now, otherDay) {
  if (now == null) return '';
  if (otherDay) return tourSay('aria.cal.other', 'Baktığım günde boş slot {n}.', { n: now });
  if (was == null || was === now) return tourSay('aria.cal.same', 'Boş slot {n}.', { n: now });
  return tourSay('aria.cal.delta', 'Boş slot {was} iken {n} oldu.', { was, n: now });
}

function ariaCalendarLine(kind, detail, was, now) {
  const d = detail || {};
  const saat = ariaHm(d.saat || d.toSaat);
  const from = ariaHm(d.fromSaat);
  const eventDay = d.day || d.toDay || '';
  const otherDay = !!(_tourPlan?.day && eventDay && eventDay !== _tourPlan.day);
  const bit = ariaCountBit(was, now, otherDay);
  let why = '';
  if (kind === 'alta-open') why = tourSay('aria.cal.alta.open', '{saat} alta alındı. Onun için aynı saate yeni boş slot açtım.', { saat });
  else if (kind === 'alta') why = tourSay('aria.cal.alta', '{saat} alta alındı. Yeni boş slot açmadım.', { saat });
  else if (kind === 'move') why = from
    ? tourSay('aria.cal.move', '{from} saatinden {saat} saatine randevu taşıdım. Eski saat boşaldı, bu saat doldu.', { from, saat })
    : tourSay('aria.cal.move.here', '{saat} saatine bir randevu taşıdım.', { saat });
  else if (kind === 'book') why = tourSay('aria.cal.book', '{saat} doldu, randevu yazıldı.', { saat });
  else if (kind === 'add') why = tourSay('aria.cal.add', '{saat} için bir boş yer daha açtım.', { saat });
  else if (kind === 'del') why = tourSay('aria.cal.del', '{saat} yerini sildim.', { saat });
  else if (kind === 'free') why = tourSay('aria.cal.free', '{saat} yine boş. Randevu kalktı.', { saat });
  else if (kind === 'up') why = tourSay('aria.cal.up', '{saat} randevusunu alttan üste aldım.', { saat });
  else return '';
  return tourSay('aria.cal.wrap', 'Mimi: {why} {bit}', { why, bit }).replace(/\s+/g, ' ').trim();
}

let _ariaCalQueue = null;
let _ariaCalRun = false;

async function ariaAfterCalendar(kind, detail, wasKnown) {
  const was = wasKnown == null ? ariaChipBos() : wasKnown;
  if (wasKnown == null) {
    const delta = ariaDelta(kind, detail);
    if (was != null && delta) {
      const count = document.getElementById('aria-live-n');
      if (count) count.textContent = String(Math.max(0, was + delta));
    }
  }
  _ariaCalQueue = { kind, detail: detail || {}, was };
  if (_ariaCalRun) return;
  _ariaCalRun = true;
  try {
    while (_ariaCalQueue) {
      const job = _ariaCalQueue;
      _ariaCalQueue = null;
      let spins = 0;
      while (_tourBusy && spins < 25) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        spins += 1;
      }
      if (_tourBusy) {
        const pending = _ariaCalQueue || job;
        _ariaCalQueue = null;
        setTimeout(() => { void ariaAfterCalendar(pending.kind, pending.detail, pending.was); }, 600);
        break;
      }
      await tourRefresh({ silent: true });
      const now = ariaChipBos();
      const line = ariaCalendarLine(job.kind, job.detail, job.was, now);
      if (!line) continue;
      tourPaintLive(_tourPlan, line, true);
      void tourRemember({ k: 'cal', text: line, day: job.detail.day || job.detail.toDay || _tourPlan?.day || '', camp: job.detail.campId || '', n: now });
    }
  } finally {
    _ariaCalRun = false;
  }
}

function ariaOpenPage() {
  ariaClosePop();
  if (typeof navigate === 'function') navigate('tour');
}

function tourSpeak(text) {
  const gm = document.getElementById('global-mascot');
  const bubble = document.getElementById('cust-empty-bubble');
  if (typeof mascotSpeechOn === 'function' && !mascotSpeechOn('assist')) return;
  if (!bubble || (typeof isMimiBubbleMuted === 'function' && isMimiBubbleMuted())) return;
  const hidden = typeof isMimiHidden === 'function' && isMimiHidden();
  if (hidden) return;
  if (gm) gm.classList.add('global-mascot--aria');
  if (typeof _showCustEmptyBubbleMsg === 'function') {
    _showCustEmptyBubbleMsg(text, 'assist');
    return;
  }
  bubble.textContent = typeof formatMascotSpokenLine === 'function' ? formatMascotSpokenLine(text) : text;
  bubble.style.display = 'block';
  bubble.classList.remove('cust-empty-bubble--pop');
  void bubble.offsetWidth;
  bubble.classList.add('cust-empty-bubble--pop');
  if (typeof placeGlobalMascotBubble === 'function') placeGlobalMascotBubble();
  if (typeof _ensureBubblePlacer === 'function') _ensureBubblePlacer();
}

function tourWhy(entry) {
  const kind = entry?.kind || 'pick';
  const key = kind === 'stay' ? 'aria.why.stay' : kind === 'switch' ? 'aria.why.switch' : 'aria.why.pick';
  const fb = kind === 'stay'
    ? '{day} gününde {camp} hâlâ en çok boş slota sahip, {n} boş. Onda kaldım.'
    : kind === 'switch'
      ? '{day} en yakın boş gün. {camp} geride kaldı, {n} boş slotu var. Ona geçtim.'
      : '{day} en yakın boş gün. {camp} kampanyasında {n} boş slot var, onu seçtim.';
  return tourSay(key, fb, { day: entry?.day || '', camp: entry?.camp || '', n: entry?.n || 0 });
}

function tourLogText(item) {
  if (!item) return '';
  if (item.text) return item.text;
  const why = tourWhy(item);
  if (item.k === 'near') {
    const q = item.created
      ? tourSay('aria.queue.new', 'Yeni kuyruk «{q}» açtım.', { q: item.q || '' })
      : tourSay('aria.queue.add', 'Var olan «{q}» kuyruğuna ekledim.', { q: item.q || '' });
    return tourSay('aria.near', 'Mimi: {why} Kuyrukta {pending} kişi vardı, eşik {esik}. {plz} çevresinden {km} km içinde {n} kişi, {codes} posta kodu. {q}', {
      why, pending: item.pending, esik: item.esik, plz: item.plz || '', km: item.km, n: item.added, codes: item.codes || 0, q,
    });
  }
  if (item.k === 'near0') return tourSay('aria.near0', 'Mimi: {why} {plz} çevresinde eklenecek kişi bulamadım.', { why, plz: item.plz || '' });
  if (item.k === 'revert') return tourSay('aria.revert', 'Mimi: {why} Kuyrukta {pending} kişi vardı. {n} kişiyi tekrar aramaya aldım.', { why, pending: item.pending, n: item.moved });
  if (item.k === 'nearwait') return tourSay('aria.nearwait', 'Mimi: {why} Yakından yükleyecektim, sekme kapalı olduğu için beklettim. Sırada {pending} kişi var, eşik {esik}.', { why, pending: item.pending, esik: item.esik });
  if (item.k === 'told') return tourSay('aria.told', 'Mimi: {why} Temsilcilere bildirdim.', { why });
  return '';
}

function tourPaintLog(gunluk) {
  _ariaGunluk = gunluk && typeof gunluk === 'object' ? gunluk : null;
  const box = document.getElementById('aria-log');
  if (!box) return;
  const today = tourClock().ymd;
  const lines = _ariaGunluk && _ariaGunluk.day === today && Array.isArray(_ariaGunluk.lines) ? _ariaGunluk.lines : [];
  const title = `<p class="aria-log-kicker">${tourEsc(tourSay('aria.log', 'Bugün'))}</p>`;
  box.hidden = false;
  box.innerHTML = lines.length
    ? title + lines.map((item) => `<p class="aria-log-line"><span class="aria-log-at">${tourEsc(item.at || '')}</span><span class="aria-log-text">${tourEsc(ariaVoice(tourLogText(item)))}</span></p>`).join('')
    : title + `<p class="aria-log-empty">${tourEsc(tourSay('aria.log.empty', 'Bugün henüz bir şey söylemedim.'))}</p>`;
  const pop = document.getElementById('aria-pop');
  if (pop && !pop.hidden) ariaFillPop();
}

async function tourRemember(entry) {
  if (!entry || !entry.k) return;
  const firmId = tourFirmId();
  if (!firmId || typeof sb !== 'function') return;
  const clock = tourClock();
  const hm = `${String(Math.floor(clock.mins / 60)).padStart(2, '0')}:${String(clock.mins % 60).padStart(2, '0')}`;
  const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const existing = firms?.[0]?.settings || {};
  const prev = existing.tour && typeof existing.tour === 'object' ? existing.tour : {};
  const gunluk = prev.gunluk && prev.gunluk.day === clock.ymd ? prev.gunluk : { day: clock.ymd, lines: [] };
  const lines = Array.isArray(gunluk.lines) ? gunluk.lines.slice() : [];
  const last = lines[lines.length - 1];
  if (last && entry.text && last.text === entry.text) {
    tourPaintLog({ day: clock.ymd, lines });
    return;
  }
  if (last && last.k === entry.k && last.camp === entry.camp && last.day === entry.day && last.added === entry.added && last.moved === entry.moved && !entry.text) {
    tourPaintLog({ day: clock.ymd, lines });
    return;
  }
  lines.push({ at: hm, ...entry });
  const next = { day: clock.ymd, lines: lines.slice(-30) };
  await sb(`firms?id=eq.${firmId}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ settings: { ...existing, tour: { ...prev, gunluk: next } } }),
  });
  tourPaintLog(next);
}

function tourEsc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function tourFirmId() {
  const active = typeof getActiveFirmId === 'function' ? (getActiveFirmId() || '') : '';
  if (active) return active;
  if (typeof _impersonation !== 'undefined' && _impersonation?.firm_id) return _impersonation.firm_id;
  if (typeof currentUser !== 'undefined' && currentUser?.firm_id && currentUser.role !== 'super_admin') return currentUser.firm_id;
  return '';
}

function tourPref() {
  return { ...TOUR_DEFAULTS, ...(_tourSettings || {}) };
}

function tourStatusOk(key) {
  const name = String(key || '').toLowerCase();
  if (!/^[a-z0-9_]{1,40}$/.test(name)) return false;
  return !['pending', 'appointment', 'appointment_done', 'dnc', 'calling', 'new'].includes(name);
}

function tourOutcomeStatus(key, row) {
  const name = String(key || '').trim();
  if (name === 'dnc') return 'dnc';
  if (name === 'appointment' || name === 'appointment_done') return 'appointment';
  const cat = typeof mbOutcomeCategory === 'function'
    ? mbOutcomeCategory({ key: name, category: row?.category })
    : (name === 'negative' || name === 'callback' ? name : 'neutral');
  if (cat === 'appointment') return 'appointment';
  if (cat === 'negative') return 'negative';
  if (cat === 'callback') return 'callback';
  return name.toLowerCase();
}

function tourOutcomeNames(key, row, status) {
  const pack = typeof OUTCOME_I18N !== 'undefined' ? (OUTCOME_I18N[key] || OUTCOME_I18N[status]) : null;
  const raw = String(row?.label || '').trim();
  if (pack && (!raw || raw === key || raw === status || raw === pack.tr || raw === pack.de)) return { tr: pack.tr, de: pack.de };
  const name = raw || (pack ? pack.tr : status);
  return { tr: name, de: name };
}

function tourGeriKim() {
  const allowed = new Set((Array.isArray(_tourFirmOutcomes) ? _tourFirmOutcomes : []).map((row) => row.status));
  const source = Array.isArray(_tourFirmGeri) ? _tourFirmGeri : ['no_answer', 'voicemail'];
  return source.map((key) => String(key || '').toLowerCase()).filter((key) => tourStatusOk(key) && (!allowed.size || allowed.has(key)));
}

function tourGeriKere() {
  return Math.max(1, Math.min(10, Number(tourPref().geriKere) || 2));
}

function tourGeoGun() {
  return Math.max(1, Math.min(100, Number(tourPref().geoGun) || 30));
}

function tourEffectivePasif() {
  const pref = tourPref();
  if (pref.zamanlayici) {
    const clock = tourClock();
    const on = tourHm(pref.zamanAktif);
    const off = tourHm(pref.zamanPasif);
    if (on != null && off != null) {
      if (on < off) return clock.mins < on || clock.mins >= off;
      return clock.mins >= off && clock.mins < on;
    }
  }
  return !pref.aktif;
}

async function tourLoadSettings() {
  _tourSettings = { ...TOUR_DEFAULTS };
  _tourFirmGeri = null;
  _tourFirmOutcomes = null;
  const userId = tourUserId();
  const firmId = tourFirmId();
  if (typeof sb === 'function' && userId) {
    const rows = await sb(`users?id=eq.${userId}&select=ui_prefs`).catch(() => []);
    const saved = rows?.[0]?.ui_prefs?.tour;
    if (saved && typeof saved === 'object') tourAdoptPrefs(saved);
  }
  let gunluk = null;
  if (typeof sb === 'function' && firmId) {
    const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
    const tk = firms?.[0]?.settings?.default_takvim;
    _tourAltaSlot = !tk || tk.altaYeniSlot !== false;
    const firmTour = firms?.[0]?.settings?.tour;
    if (firmTour && typeof firmTour === 'object') {
      TOUR_LOCK_KEYS.forEach((key) => {
        if (firmTour[key] != null && firmTour[key] !== '') _tourSettings[key] = firmTour[key];
      });
      gunluk = firmTour.gunluk;
      _tourWatch = firmTour.watch && typeof firmTour.watch === 'object' ? firmTour.watch : null;
      if (Array.isArray(firmTour.geriKim)) _tourFirmGeri = firmTour.geriKim;
      else if (Array.isArray(_tourWatch?.geriKim)) _tourFirmGeri = _tourWatch.geriKim;
      else _tourFirmGeri = null;
    } else {
      _tourWatch = null;
      _tourFirmGeri = null;
    }
    await tourLoadFirmOutcomes(firmId);
  } else {
    _tourWatch = null;
    _tourFirmGeri = null;
    _tourFirmOutcomes = null;
  }
  tourPaintLog(gunluk);
  tourPaintSettings();
  return _tourSettings;
}

async function tourSave(patch) {
  _tourSettings = { ...tourPref(), ...patch };
  tourPaintSettings();
  const keys = Object.keys(patch || {});
  if (keys.some((key) => !TOUR_LOCK_KEYS.includes(key))) {
    await tourSaveUser();
    await tourSaveWatch();
  }
  if (keys.some((key) => TOUR_LOCK_KEYS.includes(key))) await tourSaveLock();
  return _tourSettings;
}

async function tourSaveUser() {
  const userId = tourUserId();
  if (!userId || typeof sb !== 'function') return;
  const rows = await sb(`users?id=eq.${userId}&select=ui_prefs`).catch(() => []);
  const existing = rows?.[0]?.ui_prefs && typeof rows[0].ui_prefs === 'object' ? rows[0].ui_prefs : {};
  await sb(`users?id=eq.${userId}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ ui_prefs: { ...existing, tour: tourAccountPrefs() } }),
  });
}

async function tourSaveWatch() {
  const firmId = tourFirmId();
  const userId = tourUserId();
  if (!firmId || !userId || typeof sb !== 'function') return;
  const pref = tourPref();
  const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const existing = firms?.[0]?.settings || {};
  const prev = existing.tour && typeof existing.tour === 'object' ? existing.tour : {};
  const mine = !prev.watch || !prev.watch.userId || prev.watch.userId === userId;
  const other = !!(prev.watch && prev.watch.aktif && prev.watch.userId && prev.watch.userId !== userId);
  let watch = prev.watch || null;
  if (pref.aktif && !other) {
    watch = {
      aktif: true,
      userId,
      kuyrukMod: pref.kuyrukMod === 'yakin' ? 'yakin' : 'revert',
      kuyrukYer: pref.kuyrukYer === 'yeni' ? 'yeni' : 'son',
      kampanyaDegis: pref.kampanyaDegis !== false,
      kuyrukYenile: pref.kuyrukYenile !== false,
      geriKim: tourGeriKim(),
      geriKere: tourGeriKere(),
      geoGun: tourGeoGun(),
      veriEsik: Math.max(50, Math.min(20000, Number(pref.veriEsik) || 500)),
      bosSlotAtla: pref.bosSlotAtla !== false,
      minBos: Math.max(1, Math.min(20, Number(pref.minBos) || 1)),
      gecisBos: Math.max(0, Math.min(20, Number(pref.gecisBos) || 0)),
      cumartesi: !!pref.cumartesi,
      ufuk: [7, 14, 21].includes(Number(pref.ufuk)) ? Number(pref.ufuk) : 14,
      hedefManuel: !!pref.hedefManuel,
      hedefTarih: /^\d{4}-\d{2}-\d{2}$/.test(pref.hedefTarih) ? pref.hedefTarih : '',
      zamanlayici: !!pref.zamanlayici,
      zamanAktif: pref.zamanAktif || '09:55',
      zamanPasif: pref.zamanPasif || '18:35',
    };
  } else if (mine && !pref.aktif) watch = { aktif: false, userId };
  _tourWatch = watch;
  await sb(`firms?id=eq.${firmId}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ settings: { ...existing, tour: { ...prev, watch } } }),
  });
}

async function tourSaveLock() {
  const firmId = tourFirmId();
  if (!firmId || typeof sb !== 'function') return;
  const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const existing = firms?.[0]?.settings || {};
  const prev = existing.tour && typeof existing.tour === 'object' ? existing.tour : {};
  const lock = {};
  TOUR_LOCK_KEYS.forEach((key) => {
    if (_tourSettings[key] != null && _tourSettings[key] !== '') lock[key] = _tourSettings[key];
  });
  await sb(`firms?id=eq.${firmId}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ settings: { ...existing, tour: { ...prev, ...lock } } }),
  });
}

function tourSetChecked(id, on) {
  const el = document.getElementById(id);
  if (el) el.checked = !!on;
}

function tourPaintSettings() {
  const pref = tourPref();
  const pasif = tourEffectivePasif();
  const off = document.getElementById('tour-mode-off');
  const on = document.getElementById('tour-mode-on');
  const page = document.getElementById('page-tour');
  if (off) {
    off.classList.toggle('is-on', pasif);
    off.setAttribute('aria-pressed', pasif ? 'true' : 'false');
  }
  if (on) {
    on.classList.toggle('is-on', !pasif);
    on.setAttribute('aria-pressed', pasif ? 'false' : 'true');
  }
  if (page) page.classList.toggle('is-aria-on', !pasif);
  const sayOn = document.getElementById('tour-say-on');
  const sayOff = document.getElementById('tour-say-off');
  if (sayOn) sayOn.hidden = pasif;
  if (sayOff) sayOff.hidden = !pasif;
  ariaPaintNow();
  const wait = document.getElementById('tour-wait-n');
  if (wait) wait.value = String(pref.bekleyenEsik);
  const esik = document.getElementById('tour-esik');
  if (esik) esik.value = String(pref.veriEsik);
  const minBos = document.getElementById('tour-min-bos');
  if (minBos) minBos.value = String(Math.max(1, Math.min(20, Number(pref.minBos) || 1)));
  const margin = document.getElementById('tour-margin');
  if (margin) margin.value = String(Math.max(0, Math.min(20, Number(pref.gecisBos) || 0)));
  const horizon = document.getElementById('tour-horizon');
  if (horizon) horizon.value = String([7, 14, 21].includes(Number(pref.ufuk)) ? Number(pref.ufuk) : 14);
  const kuyruk = document.getElementById('tour-kuyruk');
  if (kuyruk) kuyruk.value = pref.kuyrukMod === 'yakin' ? 'yakin' : 'revert';
  const near = pref.kuyrukMod === 'yakin';
  document.querySelectorAll('.tour-yakin').forEach((el) => { el.hidden = !near; });
  document.querySelectorAll('.tour-geri').forEach((el) => { el.hidden = near; });
  tourPaintGeri(near);
  const kere = document.getElementById('tour-geri-kere');
  if (kere) kere.value = String(tourGeriKere());
  const geoGun = document.getElementById('tour-geo-gun');
  if (geoGun) geoGun.value = String(tourGeoGun());
  const place = document.getElementById('tour-kuyruk-yer');
  if (place) place.value = pref.kuyrukYer === 'yeni' ? 'yeni' : 'son';
  const radius = document.getElementById('tour-radius');
  if (radius) radius.value = String([10, 20, 30, 50].includes(Number(pref.radiusKm)) ? pref.radiusKm : 30);
  const yakinN = document.getElementById('tour-yakin-n');
  if (yakinN) yakinN.value = String(pref.yakinAdet);
  const onWrap = document.getElementById('tour-on-wrap');
  const offWrap = document.getElementById('tour-off-wrap');
  if (onWrap) onWrap.classList.toggle('is-off', !pref.zamanlayici);
  if (offWrap) offWrap.classList.toggle('is-off', !pref.zamanlayici);
  const hazir = document.getElementById('tour-hazir');
  if (hazir) hazir.value = String(pref.hazirEsik);
  const yol = document.getElementById('tour-yol-dk');
  if (yol) yol.value = String(pref.yolDk);
  const gunluk = document.getElementById('tour-gunluk');
  if (gunluk) gunluk.value = String(pref.terminGunluk);
  const ogle = document.getElementById('tour-ogle');
  if (ogle) ogle.value = String(pref.terminOgle);
  const ogleSaat = document.getElementById('tour-ogle-saat');
  if (ogleSaat) ogleSaat.value = pref.terminOgleSaat;
  const ikindi = document.getElementById('tour-ikindi');
  if (ikindi) ikindi.value = String(pref.terminIkindi);
  const ikindiSaat = document.getElementById('tour-ikindi-saat');
  if (ikindiSaat) ikindiSaat.value = pref.terminIkindiSaat;
  const heal = document.getElementById('tour-heal-n');
  if (heal) heal.value = String(pref.selfHealDeneme);
  const onAt = document.getElementById('tour-on-at');
  if (onAt) onAt.value = pref.zamanAktif;
  const offAt = document.getElementById('tour-off-at');
  if (offAt) offAt.value = pref.zamanPasif;
  tourSetChecked('tour-auto', pref.auto);
  tourSetChecked('tour-switch', pref.autoSwitch);
  tourSetChecked('tour-oto', pref.kampanyaOto);
  tourSetChecked('tour-wait', pref.bekleyen);
  tourSetChecked('tour-event', pref.olay);
  tourSetChecked('tour-approve', pref.onay);
  tourSetChecked('tour-hedef', pref.terminHedef);
  tourSetChecked('tour-yol', pref.yolUyari);
  tourSetChecked('tour-skip', pref.bosSlotAtla);
  tourSetChecked('tour-sat', pref.cumartesi);
  tourSetChecked('tour-camp-auto', pref.kampanyaDegis !== false);
  tourSetChecked('tour-camp-auto-run', pref.kampanyaDegis !== false);
  tourSetChecked('tour-queue-auto', pref.kuyrukYenile !== false);
  tourSetChecked('tour-queue-auto-run', pref.kuyrukYenile !== false);
  const campJob = document.getElementById('tour-camp-auto-run')?.closest('.aria-job');
  const queueJob = document.getElementById('tour-queue-auto-run')?.closest('.aria-job');
  if (campJob) campJob.title = tourSay('aria.job.camp.tip', 'Açıkken kampanyayı değiştirir. Kapalıyken açık kampanyada kalır.');
  if (queueJob) queueJob.title = tourSay('aria.job.queue.tip', 'Açıkken kuyruğu doldurur. Kapalıyken kuyruğa kimse yazmaz.');
  const pop = document.getElementById('aria-pop');
  if (pop && !pop.hidden && typeof ariaFillPop === 'function') ariaFillPop();
  tourSetChecked('tour-alta-slot', _tourAltaSlot);
  tourSetChecked('tour-prefix', pref.ayniPrefix);
  tourSetChecked('tour-heal', pref.selfHeal);
  tourSetChecked('tour-clock', pref.zamanlayici);
  const day = document.getElementById('tour-day-label');
  if (day) day.textContent = (pref.hedefManuel && pref.hedefTarih) || _tourPlan?.day || '—';
  tourPaintPlain();
}

function tourPaintPlain() {
  const pref = tourPref();
  const camp = document.getElementById('tour-camp-plain');
  const queue = document.getElementById('tour-queue-plain');
  if (camp) {
    if (pref.kampanyaDegis === false) {
      camp.textContent = tourSay('tour.plain.camp.off', 'Kampanya seçimi kapalı. Açık kampanya değişmez.');
    } else {
      const min = Math.max(1, Math.min(20, Number(pref.minBos) || 1));
      const gap = Math.max(0, Math.min(20, Number(pref.gecisBos) || 0));
      const days = [7, 14, 21].includes(Number(pref.ufuk)) ? Number(pref.ufuk) : 14;
      camp.textContent = [
        tourSay('tour.plain.camp.on', 'En az {min} boş saati olan kampanyayı seçer. {days} gün ileri bakar.', { min, days }),
        gap ? tourSay('tour.plain.gap', 'Başka kampanyaya ancak {gap} saat daha boşsa geçer.', { gap }) : tourSay('tour.plain.gap0', 'Bir saat daha boş olan kampanyaya hemen geçer.'),
        pref.cumartesi ? tourSay('tour.plain.sat', 'Cumartesi sayılır.') : tourSay('tour.plain.nosat', 'Cumartesi atlanır.'),
        pref.bosSlotAtla ? tourSay('tour.plain.skip', 'Boş günü atlar.') : tourSay('tour.plain.noskip', 'Yalnız bir sonraki iş gününe bakar.'),
      ].join(' ');
    }
  }
  if (queue) {
    if (pref.kuyrukYenile === false) {
      queue.textContent = tourSay('tour.plain.queue.off', 'Sıra doldurma kapalı. Kimse eklenmez.');
    } else if (pref.kuyrukMod === 'yakin') {
      queue.textContent = tourSay('tour.plain.queue.near', 'Sırada {n} kişiden az kalınca, {km} km çevresinden bir seferde en fazla {adet} kişi ekler.', {
        n: pref.veriEsik,
        km: pref.radiusKm,
        adet: pref.yakinAdet,
      });
    } else {
      queue.textContent = tourSay('tour.plain.queue.revert', 'Sırada {n} kişiden az kalınca, {k} kereden az aranmış kişileri yeniden sıraya alır.', {
        n: pref.veriEsik,
        k: tourGeriKere(),
      });
    }
  }
}

function tourClock() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Berlin',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  const hour = Number(get('hour'));
  const minute = Number(get('minute'));
  return {
    ymd: `${get('year')}-${get('month')}-${get('day')}`,
    gun: TOUR_GUN[get('weekday')] || 'pzt',
    mins: (Number.isFinite(hour) ? hour : 0) * 60 + (Number.isFinite(minute) ? minute : 0),
  };
}

function tourAddDays(ymd, days) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function tourWeekend(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (dow === 0) return true;
  return dow === 6 && tourPref().cumartesi !== true;
}

function tourNextBusiness(ymd) {
  let day = tourAddDays(ymd, 1);
  while (tourWeekend(day)) day = tourAddDays(day, 1);
  return day;
}

function tourBerlinMins(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return hour * 60 + minute;
}

function tourHm(value) {
  const match = String(value || '').match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function tourYmd(value) {
  const text = String(value || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function tourPlz(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length < 4 || digits.length > 5) return '';
  return digits.padStart(5, '0').slice(-5);
}

function tourNo(name) {
  const match = String(name || '').match(/^(\d+)/);
  return match ? Number(match[1]) : 99999;
}

function tourChoose(rows, currentId) {
  const pref = tourPref();
  const minBos = Math.max(1, Math.min(20, Number(pref.minBos) || 1));
  const margin = Math.max(0, Math.min(20, Number(pref.gecisBos) || 0));
  const candidates = (rows || []).filter((row) => row.bos >= minBos).slice().sort((a, b) => b.bos - a.bos || tourNo(a.name) - tourNo(b.name) || String(a.name).localeCompare(String(b.name)));
  const leader = candidates[0] || null;
  const current = candidates.find((row) => row.id === currentId) || null;
  if (!leader) return { kind: 'none', id: '' };
  if (current && current.bos + margin >= leader.bos) return { kind: 'stay', id: current.id };
  if (current && current.id !== leader.id) return { kind: 'switch', id: leader.id };
  return { kind: 'pick', id: leader.id };
}

function tourShift(plan, clock) {
  if (!plan) return { label: 'noplan' };
  const row = plan[clock.gun];
  if (!row || row.off) return { label: 'off' };
  const start = tourHm(row.start);
  const end = tourHm(row.end);
  if (start == null || end == null || clock.mins < start || clock.mins >= end) return { label: 'out' };
  for (const item of row.breaks || []) {
    const a = tourHm(item.start);
    const z = tourHm(item.end);
    if (a == null || z == null || clock.mins < a || clock.mins >= z) continue;
    return { label: z - clock.mins <= 5 ? 'breaksoon' : 'break', breakEnd: item.end };
  }
  return { label: 'in' };
}

function tourAnchor(appts, slots) {
  if (!appts.length) return '';
  const slotMins = slots.map((s) => tourHm(s.time)).filter((n) => n != null);
  if (!slotMins.length) return appts[0].plz;
  let best = appts[0];
  let bestGap = Infinity;
  appts.forEach((appt) => {
    if (appt.mins == null) return;
    const gap = Math.min(...slotMins.map((s) => Math.abs(s - appt.mins)));
    if (gap < bestGap) {
      bestGap = gap;
      best = appt;
    }
  });
  return best.plz;
}

async function tourCount(path) {
  if (typeof mbHeadCount === 'function') return mbHeadCount(path);
  const rows = await sb(`${path}&limit=1`);
  return Array.isArray(rows) ? rows.length : 0;
}

const TOUR_TOP_TTL = 60 * 60 * 1000;
let _tourTop = { firmId: '', at: 0, rows: [] };

async function tourTopPlz(firmId) {
  const fresh = _tourTop.firmId === firmId
    && Date.now() - _tourTop.at < TOUR_TOP_TTL
    && !(window._mbApptAddAt > _tourTop.at);
  if (fresh) return _tourTop.rows;
  try {
    const rows = await sb('rpc/mb_tour_top_plz', {
      method: 'POST',
      body: JSON.stringify({ p_firm: firmId }),
      timeoutMs: 6000,
    });
    if (Array.isArray(rows)) _tourTop = { firmId, at: Date.now(), rows };
  } catch (_) {}
  return _tourTop.firmId === firmId ? _tourTop.rows : [];
}

async function tourBuild() {
  const firmId = tourFirmId();
  const clock = tourClock();
  if (!firmId || typeof sb !== 'function') {
    return { firmId: '', clock, shift: { label: 'noplan' }, day: '', rows: [], pick: { kind: 'none' } };
  }
  const pref = tourPref();
  const nextDay = tourNextBusiness(clock.ymd);
  const span = [7, 14, 21].includes(Number(pref.ufuk)) ? Number(pref.ufuk) : 14;
  let start = nextDay;
  let end = tourAddDays(start, span);
  if (pref.hedefManuel && /^\d{4}-\d{2}-\d{2}$/.test(pref.hedefTarih)) {
    if (pref.hedefTarih < start) start = pref.hedefTarih;
    if (pref.hedefTarih > end) end = pref.hedefTarih;
  }
  const load = () => Promise.all([
    sb(`firms?id=eq.${firmId}&select=settings:settings_public`),
    sb(`campaigns?firm_id=eq.${firmId}&select=id,name,active_for_agents&order=name.asc&limit=200`),
    mbFetchAll(`takvim_slots?firm_id=eq.${firmId}&tarih=gte.${start}&tarih=lte.${end}&gun_kapali=eq.false&select=id,campaign_id,tarih,baslangic_saat,durum,appointment_id&order=tarih.asc,id.asc`),
    mbFetchAll(`appointments?firm_id=eq.${firmId}&termin_tarih=gte.${start}T00:00:00&termin_tarih=lte.${end}T23:59:59&durum=not.in.(iptal,basarisiz)&select=id,campaign_id,plz,termin_tarih&order=termin_tarih.asc,id.asc`),
    tourTopPlz(firmId),
  ]);
  let firmRows; let camps; let slots; let appts; let history;
  const tries = pref.selfHeal ? Math.max(1, Math.min(5, Number(pref.selfHealDeneme) || 1)) : 1;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      [firmRows, camps, slots, appts, history] = await load();
      break;
    } catch (err) {
      if (attempt + 1 >= tries) throw err;
    }
  }
  const mesai = typeof opsNormalizeMesaiPlan === 'function' ? opsNormalizeMesaiPlan(firmRows?.[0]?.settings?.mesai_plan) : null;
  const shift = tourShift(mesai, clock);
  const slotRows = Array.isArray(slots) ? slots : [];
  const tally = new Map();
  slotRows.forEach((slot) => {
    const ymd = tourYmd(slot.tarih);
    if (!ymd || tourWeekend(ymd) || slot.durum !== 'bos' || slot.appointment_id) return;
    tally.set(ymd, (tally.get(ymd) || 0) + 1);
  });
  let outlook = [...tally.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 8).map(([ymd, bos]) => ({ ymd, bos }));
  if (pref.hedefManuel && /^\d{4}-\d{2}-\d{2}$/.test(pref.hedefTarih) && !outlook.some((item) => item.ymd === pref.hedefTarih)) {
    outlook = [{ ymd: pref.hedefTarih, bos: tally.get(pref.hedefTarih) || 0 }, ...outlook].slice(0, 8);
  }
  const days = [...tally.keys()].sort();
  let day = pref.bosSlotAtla ? (days[0] || nextDay) : nextDay;
  if (pref.hedefManuel && /^\d{4}-\d{2}-\d{2}$/.test(pref.hedefTarih)) day = pref.hedefTarih;
  const names = new Map((Array.isArray(camps) ? camps : []).map((c) => [c.id, c.name || '']));
  const byCamp = new Map();
  const ensure = (id) => {
    if (!id || !names.has(id)) return null;
    if (!byCamp.has(id)) byCamp.set(id, { id, name: names.get(id), bos: 0, slots: [], appts: [], plzs: new Set(), pending: 0, revertIds: [], anchor: '', top: '' });
    return byCamp.get(id);
  };
  slotRows.forEach((slot) => {
    if (tourYmd(slot.tarih) !== day || slot.durum !== 'bos' || slot.appointment_id) return;
    const row = ensure(slot.campaign_id);
    if (!row) return;
    row.bos += 1;
    row.slots.push({ time: slot.baslangic_saat || '' });
  });
  (Array.isArray(appts) ? appts : []).forEach((appt) => {
    if (tourYmd(appt.termin_tarih) !== day) return;
    const row = ensure(appt.campaign_id);
    if (!row) return;
    const plz = tourPlz(appt.plz);
    const mins = tourBerlinMins(appt.termin_tarih);
    if (plz) row.plzs.add(plz);
    row.appts.push({ plz, mins });
  });
  (Array.isArray(history) ? history : []).forEach((item) => {
    const row = byCamp.get(item.campaign_id);
    const plz = tourPlz(item.plz);
    if (!row || !plz) return;
    row.top = plz;
    row.topCount = Number(item.n) || 0;
  });
  const campRows = Array.isArray(camps) ? camps : [];
  const marked = campRows.find((camp) => camp.active_for_agents);
  const currentId = pref.lastCampId || marked?.id || '';
  let rows = [...byCamp.values()].filter((row) => row.bos > 0);
  if (pref.kampanyaDegis === false && currentId && !rows.some((row) => row.id === currentId)) {
    const camp = campRows.find((item) => item.id === currentId);
    const held = byCamp.get(currentId) || (camp ? { id: camp.id, name: camp.name || '', bos: 0, slots: [], appts: [], plzs: new Set(), pending: 0, revertIds: [], anchor: '', top: '' } : null);
    if (held) rows = [held, ...rows];
  }
  const manualRows = await sb(`queues?firm_id=eq.${firmId}&name=ilike.manuel&select=id,campaign_id&limit=200`).catch(() => []);
  const manualByCamp = new Map();
  (Array.isArray(manualRows) ? manualRows : []).forEach((q) => {
    const list = manualByCamp.get(q.campaign_id) || [];
    if (q.id) list.push(q.id);
    manualByCamp.set(q.campaign_id, list);
  });
  await Promise.all(rows.map(async (row) => {
    const manualIds = manualByCamp.get(row.id) || [];
    const skipManual = manualIds.length ? `&or=(queue_id.is.null,queue_id.not.in.(${manualIds.join(',')}))` : '';
    row.pending = await tourCount(`contacts?firm_id=eq.${firmId}&campaign_id=eq.${row.id}&status=eq.pending${skipManual}&select=id`).catch(() => 0);
    row.anchor = tourAnchor(row.appts.filter((a) => a.plz), row.slots) || row.top || '';
    const kim = tourGeriKim();
    const kere = tourGeriKere();
    if (row.pending >= pref.veriEsik || !row.plzs.size || !kim.length) return;
    if (typeof mbSbCongested === 'function' && mbSbCongested()) return;
    const attempt = `or(attempt_count.lt.${kere},attempt_count.is.null)`;
    const who = manualIds.length
      ? `&and=(${attempt},or(queue_id.is.null,queue_id.not.in.(${manualIds.join(',')})))`
      : `&${attempt.replace('or(', 'or=(')}`;
    const got = await sb(`contacts?firm_id=eq.${firmId}&campaign_id=eq.${row.id}&status=in.(${kim.join(',')})${who}&select=id,plz,queue_id&order=id.asc&limit=400`).catch(() => []);
    const blocked = new Set(manualIds);
    row.revertIds = (Array.isArray(got) ? got : [])
      .filter((c) => !blocked.has(c.queue_id) && row.plzs.has(tourPlz(c.plz)))
      .map((c) => c.id)
      .filter(Boolean);
  }));
  const pick = tourChoose(rows, currentId);
  return { firmId, clock, shift, day, rows, pick, activeId: currentId, manual: !!pref.hedefManuel, outlook };
}

function tourLevel(row) {
  const pref = tourPref();
  if (row.pending < pref.veriEsik) return 'critical';
  if (row.pending < pref.hazirEsik) return 'prep';
  return 'enough';
}

function tourRender(plan) {
  const panel = document.getElementById('tour-panel');
  if (!panel) return;
  const locked = plan?.shift?.label === 'break';
  const shiftKey = plan?.shift?.label || 'noplan';
  const head = tourEffectivePasif()
    ? `<p class="tour-note">${tourEsc(tourSay('tour.pasif', 'Kapalı. Karar görünür, bildirim ve kuyruk işlemi gitmez.'))}</p>`
    : `<p class="tour-note">${tourEsc(tourSay('tour.note', 'Açık. En yakın boş güne bir kampanya bildirilir.'))}</p>`;
  if (!plan?.firmId) {
    panel.innerHTML = head + `<p class="tour-note">${tourEsc(tourSay('tour.needfirm', 'Firma seç'))}</p>`;
    return;
  }
  const pickRow = plan.rows.find((row) => row.id === plan.pick.id);
  const pickName = pickRow?.name || '';
  const pickKey = plan.pick.kind === 'stay' ? 'tour.stay' : plan.pick.kind === 'switch' ? 'tour.moved' : 'tour.picknew';
  const pickLine = plan.pick.kind === 'none'
    ? tourSay('tour.none', 'Boş slotu olan kampanya yok')
    : `${tourSay(pickKey, plan.pick.kind)} · ${pickName}`;
  const cards = plan.rows.length ? plan.rows.map((row) => {
    const level = tourLevel(row);
    const tag = tourSay('tour.' + level, level);
    const cls = level === 'critical' ? 'is-bad' : level === 'prep' ? 'is-mid' : 'is-ok';
    const picked = row.id === plan.pick.id ? ' is-pick' : '';
    const revert = row.revertIds.length && !locked
      ? `<button type="button" class="btn btn-ghost btn-sm" onclick="tourRevert('${row.id}')">${tourEsc(tourSay('tour.revert', '{n} kişiyi kuyruğa al', { n: row.revertIds.length }))}</button>`
      : '';
    const pack = row.anchor && row.bos > 0 && level !== 'enough' && !locked
      ? `<button type="button" class="btn btn-primary btn-sm" onclick="tourPackage('${row.id}')">${tourEsc(tourSay('tour.package', 'Paketi aç'))}</button>`
      : '';
    const esik = Math.max(1, Number(tourPref().veriEsik) || 500);
    const pct = Math.max(0, Math.min(100, Math.round((Number(row.pending) || 0) / esik * 100)));
    return `<div class="tour-row${picked}">
      <b>${tourEsc(row.name)}</b><span class="tour-tag ${cls}">${tourEsc(tag)}</span>
      <div class="tour-meta">${row.pending} ${tourEsc(tourSay('tour.pending', 'bekliyor'))} · ${row.bos} ${tourEsc(tourSay('tour.slots', 'boş'))}${row.anchor ? ' · ' + tourEsc(tourSay('tour.anchor', 'referans')) + ' ' + tourEsc(row.anchor) : ''}</div>
      <div class="tour-fill"><span style="width:${pct}%"></span></div>
      <div class="tour-actions">${revert}${pack}</div>
    </div>`;
  }).join('') : '';
  const list = cards
    ? `<div class="tour-list">${cards}</div>`
    : `<p class="tour-note">${tourEsc(tourSay('tour.none', 'Boş slotu olan kampanya yok'))}</p>`;
  const outlook = Array.isArray(plan.outlook) ? plan.outlook : [];
  const daysHtml = `<p class="aria-day-title">${tourEsc(tourSay('aria.daywatch', 'Hangi güne bakıyor'))}</p><div class="aria-days"><button type="button" class="aria-day${plan.manual ? '' : ' is-pick'}" onclick="tourDayAuto()"><b>${tourEsc(tourSay('aria.nearest', 'En yakın'))}</b><span>${tourEsc(plan.manual ? '—' : (tourShortDay(plan.day) || '—'))}</span></button>${outlook.map((item) => `<button type="button" class="aria-day${plan.manual && item.ymd === plan.day ? ' is-pick' : ''}" onclick="tourPinDay('${item.ymd}')"><b>${tourEsc(tourShortDay(item.ymd))}</b><span>${item.bos} ${tourEsc(tourSay('tour.slots', 'boş'))}</span></button>`).join('')}</div>`;
  panel.innerHTML = `${head}
${daysHtml}
<p class="tour-meta">${tourEsc(tourSay('tour.day', 'Hedef gün'))}: <b>${tourEsc(plan.day)}</b> · ${tourEsc(tourSay('tour.' + shiftKey, shiftKey))}${plan.shift.breakEnd ? ' ' + tourEsc(plan.shift.breakEnd) : ''}</p>
<p class="tour-meta">${tourEsc(tourSay('tour.pick', 'Çalışılacak'))}: ${tourEsc(pickLine)}</p>
${locked ? `<p class="tour-note">${tourEsc(tourSay('tour.blocked', 'Molada işlem yok'))}</p>` : ''}
${list}`;
  if (typeof callinQueueHealthPaint === 'function') callinQueueHealthPaint(plan);
}

async function tourRefresh(opts) {
  if (_tourBusy) return;
  const apply = !!(opts && opts.apply);
  const force = !!(opts && opts.force);
  const panel = document.getElementById('tour-panel');
  if (panel && document.getElementById('page-tour')?.classList.contains('active')) {
    panel.innerHTML = `<p class="tour-note">${tourEsc(tourSay('tour.loading', 'Kayıtlar okunuyor'))}</p>`;
  }
  _tourBusy = true;
  ariaSetLooking(true);
  try {
    await tourLoadSettings();
    _tourPlan = await tourBuild();
    tourRender(_tourPlan);
    tourArm();
    if (apply) await tourApply(_tourPlan, force);
    else if (!(opts && opts.silent)) tourPaintLive(_tourPlan, null, true);
  } catch (e) {
    if (typeof toast === 'function') toast(tourSay('tour.err', '{name} okunamadı', { name: ariaName() }), 'err');
    if (_tourPlan) tourRender(_tourPlan);
  } finally {
    _tourBusy = false;
    ariaSetLooking(false);
  }
}

async function tourRunNow() {
  if (tourPref().onay) {
    const ok = typeof mbConfirm === 'function'
      ? await mbConfirm(tourSay('tour.askrun', 'Seçilen kampanya bildirilsin. Kuyruk eşiğin altındaysa doldurulsun?'), tourSay('tour.title', '{name}', { name: ariaName() }))
      : false;
    if (!ok) return;
  }
  await tourRefresh({ apply: true, force: true });
}

function tourArm() {
  clearInterval(window._tourTimer);
  if (tourEffectivePasif()) return;
  const role = (typeof currentUser !== 'undefined' && currentUser?.role) || '';
  if (!['super_admin', 'admin', 'firm_admin'].includes(role)) return;
  const wait = 60000;
  window._tourTimer = setInterval(() => {
    if (!currentUser) return;
    void tourRefresh({ apply: true });
  }, wait);
}

async function tourNotify(plan, row) {
  const firmId = plan.firmId;
  const writeOpts = { method: 'PATCH', prefer: 'return=minimal', timeoutMs: 8000 };
  await sb(`campaigns?firm_id=eq.${firmId}&id=neq.${row.id}&active_for_agents=eq.true`, {
    ...writeOpts,
    body: JSON.stringify({ active_for_agents: false }),
  }).catch(() => {});
  const msg = tourSay('tour.notifmsg', '{day} · {n} boş slot', { day: plan.day, n: row.bos });
  try {
    if (typeof setActiveCampaign === 'function') await setActiveCampaign(row.id, msg);
    else {
      await sb(`campaigns?id=eq.${row.id}`, {
        ...writeOpts,
        body: JSON.stringify({ active_for_agents: true, notif_ts: Date.now(), notif_message: msg }),
      });
    }
  } catch (_) {}
  const work_directive = {
    ids: [String(row.id)],
    at: new Date().toISOString(),
    by: ariaName() || (typeof currentUser !== 'undefined' ? (currentUser?.name || '') : ''),
  };
  if (typeof _opsDirective !== 'undefined') _opsDirective = work_directive;
  if (row?.name && typeof _opsCampNames !== 'undefined') _opsCampNames[row.id] = row.name;
  if (typeof opsPaintCampWarn === 'function') opsPaintCampWarn();
  // Firma settings yazımı ağır; canlı şeridi bekletmesin.
  void (async () => {
    const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`, { timeoutMs: 6000 }).catch(() => []);
    const existing = firms?.[0]?.settings || {};
    await sb(`firms?id=eq.${firmId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      timeoutMs: 8000,
      body: JSON.stringify({ settings: { ...existing, work_directive } }),
    }).catch(() => {});
    if (typeof opsEnsureCampNames === 'function') await opsEnsureCampNames(work_directive.ids).catch(() => {});
    if (typeof logAuditEvent === 'function') {
      void logAuditEvent('radius_tour_notify', 'campaign', row.id, { day: plan.day, bos: row.bos, kind: plan.pick.kind });
    }
  })();
}

function tourAskRows(row, limit) {
  const frame = document.getElementById('geocon-frame');
  if (!frame || !row?.anchor) return Promise.resolve([]);
  const requestId = `tour-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return new Promise((resolve) => {
    let done = false;
    const finish = (rows) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      resolve(Array.isArray(rows) ? rows : []);
    };
    const timer = setTimeout(() => finish([]), Math.min(120000, 40000 + Number(limit || 0) * 30));
    function onMsg(event) {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== 'mb-geocon-rows' || data.requestId !== requestId) return;
      finish(data.rows);
    }
    window.addEventListener('message', onMsg);
    const send = () => {
      try {
        frame.contentWindow.postMessage({
          type: 'mb-geocon-rows-ask',
          requestId,
          anchorPlz: row.anchor,
          allowOtherPrefix: tourPref().ayniPrefix === false,
          limit,
          radiusKm: [10, 20, 30, 50].includes(Number(tourPref().radiusKm)) ? Number(tourPref().radiusKm) : 30,
          skipUsedDays: tourGeoGun(),
        }, window.location.origin);
      } catch (_) {
        finish([]);
      }
    };
    if (frame.dataset.loaded === '1' && frame.src && frame.src.indexOf('geocon.html') !== -1) setTimeout(send, 400);
    else {
      frame.addEventListener('load', () => setTimeout(send, 800), { once: true });
      if (typeof loadGeoconPage === 'function') loadGeoconPage();
    }
  });
}

async function tourNearbyInsert(row) {
  const cap = Math.max(20, Math.min(2000, Number(tourPref().yakinAdet) || 100));
  const gap = Math.max(20, Number(tourPref().veriEsik) - Number(row.pending || 0));
  const limit = Math.min(cap, gap);
  const frame = document.getElementById('geocon-frame');
  if (!frame || !frame.contentWindow) return { added: 0, queueName: '', created: false, plzs: [], anchor: row.anchor || '', reason: 'closed' };
  const raw = await tourAskRows(row, limit);
  const norm = (value) => (typeof mbNormalizeDialPhone === 'function' ? mbNormalizeDialPhone(value) : String(value || '').trim());
  const mapped = [];
  const seen = new Set();
  (Array.isArray(raw) ? raw : []).forEach((item) => {
    const phone = norm(item?.telefon || item?.phone || '');
    if (!phone || seen.has(phone)) return;
    seen.add(phone);
    mapped.push({
      phone,
      first_name: String(item.vorname || item.first_name || '').slice(0, 80),
      last_name: String(item.name || item.nachname || item.last_name || '').slice(0, 80),
      plz: tourPlz(item.plz) || row.anchor,
      city: String(item.ort || item.city || '').slice(0, 80),
      address: String(item.strasse || item.address || '').slice(0, 160),
      campaign_id: row.id,
      firm_id: tourFirmId(),
      status: 'pending',
    });
  });
  const empty = { added: 0, queueName: '', created: false, plzs: [], anchor: row.anchor || '', reason: frame.dataset.loaded === '1' ? '' : 'closed' };
  if (!mapped.length) return empty;
  let fresh = mapped;
  if (typeof mbFindExistingPhonePlaces === 'function') {
    const places = await mbFindExistingPhonePlaces(mapped.map((item) => item.phone), 'campaign', row.id);
    fresh = mapped.filter((item) => !places.has(item.phone));
  }
  if (!fresh.length) return { ...empty, reason: '' };
  const firmId = tourFirmId();
  if (typeof mbAddrKey === 'function' && firmId) {
    const addrKeys = new Set();
    let offset = 0;
    for (;;) {
      const part = await sb(`contacts?firm_id=eq.${firmId}&campaign_id=eq.${row.id}&select=address,plz,city&limit=1000&offset=${offset}`).catch(() => []);
      (Array.isArray(part) ? part : []).forEach((item) => {
        const key = mbAddrKey(item.address, item.plz, '', item.city);
        if (key) addrKeys.add(key);
      });
      if (!Array.isArray(part) || part.length < 1000 || offset >= 4000) break;
      offset += 1000;
    }
    fresh = fresh.filter((item) => {
      const key = mbAddrKey(item.address, item.plz, '', item.city);
      if (!key) return true;
      if (addrKeys.has(key)) return false;
      addrKeys.add(key);
      return true;
    });
    if (!fresh.length) return { ...empty, reason: '' };
  }
  const plzName = ariaPlzList(fresh.map((item) => item.plz), 8) || `Yakın ${row.anchor || ''}`.trim();
  const wantNew = tourPref().kuyrukYer === 'yeni';
  const found = wantNew ? [] : await sb(`queues?campaign_id=eq.${row.id}&select=id,name,total_contacts&order=created_at.desc&limit=1`).catch(() => []);
  let queue = Array.isArray(found) ? found[0] : null;
  let createdQueue = false;
  if (!queue?.id) {
    createdQueue = true;
    const created = await sb('queues', {
      method: 'POST',
      prefer: 'return=representation',
      body: JSON.stringify({ campaign_id: row.id, firm_id: firmId, name: plzName, total_contacts: fresh.length }),
    });
    queue = Array.isArray(created) ? created[0] : created;
  }
  if (!queue?.id) return empty;
  const withQ = fresh.map((item) => ({ ...item, queue_id: queue.id }));
  for (let i = 0; i < withQ.length; i += 100) {
    await sb('contacts', { method: 'POST', prefer: 'return=minimal', body: JSON.stringify(withQ.slice(i, i + 100)) });
  }
  await sb(`queues?id=eq.${queue.id}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ total_contacts: Number(queue.total_contacts || 0) + withQ.length }),
  });
  if (typeof logAuditEvent === 'function') {
    void logAuditEvent('radius_tour_nearby', 'campaign', row.id, { moved: withQ.length, anchor: row.anchor, queue: queue.name || '', created: createdQueue, day: _tourPlan?.day });
  }
  return {
    added: withQ.length,
    queueName: queue.name || plzName,
    created: createdQueue,
    plzs: [...new Set(withQ.map((item) => tourPlz(item.plz)).filter(Boolean))],
    anchor: row.anchor || '',
  };
}

async function tourApply(plan, force) {
  const prefEarly = tourPref();
  const heldEarly = prefEarly.kampanyaDegis === false
    ? (plan?.rows || []).find((item) => item.id === plan?.activeId)
    : null;
  if (!plan?.firmId || (!plan.pick?.id && !heldEarly)) {
    tourPaintLive(plan, null, !!force);
    return;
  }
  if (plan.shift?.label === 'break') {
    tourPaintLive(plan, null, false);
    return;
  }
  const role = (typeof currentUser !== 'undefined' && currentUser?.role) || '';
  if (!['super_admin', 'admin', 'firm_admin'].includes(role)) return;
  if (!force && tourEffectivePasif()) {
    tourPaintLive(plan, null, false);
    return;
  }
  if (!force && tourOtherWatch()) {
    tourPaintLive(plan, tourSay('aria.other', 'Başka bir yönetici bakıyor. Kampanya değiştirmedim, kimse yüklemedim.'), true);
    return;
  }
  const pref = tourPref();
  const now = Date.now();
  const inCooldown = !force && pref.lastTickAt && now - Number(pref.lastTickAt) < 50000;
  const row = plan.rows.find((item) => item.id === plan.pick.id) || heldEarly;
  if (!row) {
    tourPaintLive(plan, null, !!force);
    return;
  }
  const changeCamp = pref.kampanyaDegis !== false;
  let work = row;
  if (!changeCamp) {
    work = plan.rows.find((item) => item.id === plan.activeId) || null;
    if (!work) {
      tourPaintLive(plan, tourSay('aria.hold.none', 'Kampanyayı değiştirmedim. Açık kampanya yok, kuyruğa yazmadım.'), true);
      return;
    }
  }
  const directed = (typeof _opsDirective !== 'undefined' && Array.isArray(_opsDirective.ids))
    ? _opsDirective.ids.map(String).filter(Boolean)
    : [];
  const pillBehind = changeCamp && (directed.length !== 1 || directed[0] !== String(work.id));
  if (inCooldown && !pillBehind) {
    tourPaintLive(plan, null, false);
    return;
  }
  if (!inCooldown) await tourSave({ lastTickAt: now });
  const fillQueue = !inCooldown && pref.kuyrukYenile !== false
    && !(typeof mbSbCongested === 'function' && mbSbCongested());
  let told = false;
  if (changeCamp && (work.id !== pref.lastCampId || plan.day !== pref.lastDay || pillBehind)) {
    await tourNotify(plan, work);
    await tourSave({ lastCampId: work.id, lastDay: plan.day, lastTickAt: now });
    told = true;
  }
  let extra = null;
  if (!changeCamp) extra = { hold: true, rowId: work.id };
  if (fillQueue && work.pending < pref.veriEsik && pref.kuyrukMod === 'yakin' && work.anchor) {
    const detail = await tourNearbyInsert(work).catch(() => null);
    const mark = { hold: !changeCamp, rowId: work.id };
    extra = detail && detail.added
      ? { kind: 'nearby', ...detail, pending: work.pending, esik: pref.veriEsik, radius: pref.radiusKm, ...mark }
      : detail && detail.reason === 'closed'
        ? { kind: 'nearwait', pending: work.pending, esik: pref.veriEsik, ...mark }
        : { kind: 'nearby0', ...mark };
  } else if (fillQueue && work.pending < pref.veriEsik && work.revertIds.length) {
    const moved = await tourRevert(work.id, { auto: true });
    if (moved) extra = { ...(extra || {}), kind: 'revert', moved, hold: !changeCamp, rowId: work.id };
  }
  if (!extra && told) extra = { kind: 'told' };
  else if (extra && !extra.kind && told) extra.kind = 'told';
  const view = !changeCamp ? { ...plan, pick: { id: work.id, kind: 'stay', bos: work.bos } } : plan;
  const line = tourStory(view, extra);
  tourPaintLive(plan, line, !!(force || extra?.kind || told));
  if (extra?.kind || told) {
    const entry = { day: plan.day, camp: work.name, n: work.bos, kind: changeCamp ? plan.pick.kind : 'stay' };
    if (extra?.kind === 'nearby') Object.assign(entry, { k: 'near', added: extra.added, pending: extra.pending, esik: extra.esik, plz: extra.anchor, plzs: ariaPlzList(extra.plzs, 12), km: extra.radius, codes: (extra.plzs || []).length, q: extra.queueName, created: !!extra.created, text: line });
    else if (extra?.kind === 'nearby0') Object.assign(entry, { k: 'near0', plz: work.anchor || '' });
    else if (extra?.kind === 'nearwait') Object.assign(entry, { k: 'nearwait', pending: work.pending, esik: pref.veriEsik, text: line });
    else if (extra?.kind === 'revert') Object.assign(entry, { k: 'revert', moved: extra.moved, pending: work.pending });
    else if (told) entry.k = 'told';
    await tourRemember(entry);
  }
  if (extra && typeof toast === 'function') toast(ariaVoice(line), extra.kind === 'nearby0' ? 'warn' : 'ok');
}

function tourTab(name) {
  _tourTab = name || 'kampanya';
  document.querySelectorAll('.tour-tab').forEach((btn) => {
    const on = btn.dataset.tab === _tourTab;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('.tour-pane').forEach((pane) => pane.classList.toggle('is-on', pane.dataset.pane === _tourTab));
}

async function tourSetMode(aktif) {
  _tourSettings = { ...tourPref(), aktif: !!aktif };
  tourPaintLive(_tourPlan, null, false);
  await tourSave({ aktif: !!aktif });
  tourArm();
  if (aktif) await tourRefresh({ apply: true, force: true });
  else await tourRefresh();
}

function tourQueueMode(el) {
  const mode = el && el.value === 'yakin' ? 'yakin' : 'revert';
  void tourSave({ kuyrukMod: mode });
}

function tourQueuePlace(el) {
  void tourSave({ kuyrukYer: el && el.value === 'yeni' ? 'yeni' : 'son' });
}

function tourGeriPick() {
  const picked = [...document.querySelectorAll('#tour-geri-who input[data-status]')]
    .filter((el) => el.checked)
    .map((el) => String(el.dataset.status || '').toLowerCase())
    .filter((key) => tourStatusOk(key));
  _tourFirmGeri = picked;
  void tourSaveFirmGeri(picked);
}

const TOUR_GERI_ORDER = ['no_answer', 'voicemail', 'callback', 'negative'];

async function tourLoadFirmOutcomes(firmId) {
  _tourFirmOutcomes = [];
  if (!firmId || typeof sb !== 'function') return;
  const camps = await sb(`campaigns?firm_id=eq.${firmId}&select=settings&limit=200`).catch(() => []);
  const map = new Map();
  const lists = (Array.isArray(camps) ? camps : []).map((camp) => {
    const settings = typeof getCampSettings === 'function' ? getCampSettings(camp) : (camp?.settings || {});
    const rows = Array.isArray(settings?.outcomes) && settings.outcomes.length ? settings.outcomes : (typeof DEFAULT_OUTCOMES !== 'undefined' ? DEFAULT_OUTCOMES : []);
    return rows;
  });
  lists.forEach((rows) => {
    rows.forEach((row) => {
      const key = String(row?.key || '').trim();
      if (!key || row?.enabled === false) return;
      const status = tourOutcomeStatus(key, row);
      if (!tourStatusOk(status) || map.has(status)) return;
      const names = tourOutcomeNames(key, row, status);
      map.set(status, { status, tr: names.tr, de: names.de });
    });
  });
  _tourFirmOutcomes = [...map.values()].sort((a, b) => {
    const ai = TOUR_GERI_ORDER.indexOf(a.status);
    const bi = TOUR_GERI_ORDER.indexOf(b.status);
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    return String(a.tr).localeCompare(String(b.tr), 'tr');
  });
}

function tourPaintGeri(near) {
  const host = document.getElementById('tour-geri-who');
  if (!host) return;
  host.hidden = !!near;
  if (near) return;
  if (!tourFirmId()) {
    host.innerHTML = '<p class="tour-note" data-tr="Önce bir firma seç. Sonuçlar o firmanın kampanyalarından gelir." data-de="Zuerst eine Firma wählen. Die Ergebnisse kommen aus den Kampagnen dieser Firma.">Önce bir firma seç. Sonuçlar o firmanın kampanyalarından gelir.</p>';
    return;
  }
  if (!Array.isArray(_tourFirmOutcomes)) return;
  const rows = Array.isArray(_tourFirmOutcomes) ? _tourFirmOutcomes : [];
  if (!rows.length) {
    host.innerHTML = '<p class="tour-note" data-tr="Bu firmada sıraya alınacak sonuç yok. Randevu ve kara liste sıraya dönmez." data-de="Diese Firma hat kein Ergebnis für die Reihe. Termin und Sperrliste kommen nicht zurück.">Bu firmada sıraya alınacak sonuç yok. Randevu ve kara liste sıraya dönmez.</p>';
    return;
  }
  const kim = new Set(tourGeriKim());
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  host.innerHTML = rows.map((row) => {
    const name = tourEsc(de ? row.de : row.tr);
    return `<label class="tour-check"><span class="tour-copy"><span class="tour-name" data-tr="${tourEsc(row.tr)}" data-de="${tourEsc(row.de)}">${name}</span>
<small class="tour-help" data-tr="İşaretli sonuçtaki kişiler yeniden sıraya girer." data-de="Personen mit diesem Ergebnis kommen wieder in die Reihe.">İşaretli sonuçtaki kişiler yeniden sıraya girer.</small></span>
<input type="checkbox" data-status="${tourEsc(row.status)}"${kim.has(row.status) ? ' checked' : ''} onchange="tourGeriPick()"></label>`;
  }).join('');
}

async function tourSaveFirmGeri(picked) {
  const firmId = tourFirmId();
  const userId = tourUserId();
  if (!firmId || typeof sb !== 'function') return;
  const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const existing = firms?.[0]?.settings || {};
  const prev = existing.tour && typeof existing.tour === 'object' ? existing.tour : {};
  const watch = prev.watch && typeof prev.watch === 'object' ? { ...prev.watch } : null;
  if (watch && (!watch.userId || watch.userId === userId)) watch.geriKim = picked;
  await sb(`firms?id=eq.${firmId}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ settings: { ...existing, tour: { ...prev, geriKim: picked, ...(watch ? { watch } : {}) } } }),
  });
  if (watch) _tourWatch = watch;
}

async function tourAltaSlot(el) {
  const firmId = tourFirmId();
  const on = !!(el && el.checked);
  if (!firmId || typeof sb !== 'function') {
    if (el) el.checked = _tourAltaSlot;
    return;
  }
  const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const existing = firms?.[0]?.settings || {};
  const prev = existing.default_takvim && typeof existing.default_takvim === 'object' ? existing.default_takvim : {};
  const next = { ...prev, altaYeniSlot: on };
  await sb(`firms?id=eq.${firmId}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ settings: { ...existing, default_takvim: next } }),
  });
  _tourAltaSlot = on;
  window._firmDefaultTakvimByFirm = window._firmDefaultTakvimByFirm || {};
  window._firmDefaultTakvimByFirm[firmId] = { ...(window._firmDefaultTakvimByFirm[firmId] || {}), ...next };
}

async function tourFlag(key, el) {
  await tourSave({ [key]: !!el.checked });
  if (key === 'olay' || key === 'zamanlayici') tourArm();
  else await tourRefresh();
}

async function tourNum(key, el, min, max) {
  let n = Number(el.value);
  if (!Number.isFinite(n)) n = TOUR_DEFAULTS[key];
  n = Math.max(min, Math.min(max, Math.round(n)));
  el.value = String(n);
  await tourSave({ [key]: n });
  await tourRefresh();
}

async function tourTime(key, el) {
  const value = String(el.value || TOUR_DEFAULTS[key] || '');
  await tourSave({ [key]: value });
  if (key === 'zamanAktif' || key === 'zamanPasif') tourArm();
}

function tourPickHorizon(el) {
  const n = Number(el && el.value);
  const span = [7, 14, 21].includes(n) ? n : 14;
  if (el) el.value = String(span);
  void tourSave({ ufuk: span }).then(() => tourRefresh());
}

async function tourPinDay(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))) return;
  await tourSave({ hedefManuel: true, hedefTarih: ymd });
  await tourRefresh();
}

function tourPickRadius(el) {
  const n = Number(el.value);
  void tourSave({ radiusKm: [10, 20, 30, 50].includes(n) ? n : 30 });
}

function tourPickWait(el) {
  tourSave({ bekleyenEsik: Number(el.value) || 3 }).then(() => tourRefresh());
}

function tourPickYol(el) {
  const n = Number(el.value);
  tourSave({ yolDk: [20, 30, 40, 50, 60].includes(n) ? n : 30 }).then(() => tourRefresh());
}

async function tourNudgeDay(delta) {
  const pref = tourPref();
  const base = (pref.hedefManuel && pref.hedefTarih) || _tourPlan?.day || tourNextBusiness(tourClock().ymd);
  let day = tourAddDays(base, delta < 0 ? -1 : 1);
  while (tourWeekend(day)) day = tourAddDays(day, delta < 0 ? -1 : 1);
  await tourSave({ hedefManuel: true, hedefTarih: day });
  await tourRefresh();
}

async function tourDayAuto() {
  await tourSave({ hedefManuel: false, hedefTarih: '' });
  await tourRefresh();
}

function tourFillSelects() {
  const rows = _tourPlan?.rows || [];
  ['tour-camp-pick', 'tour-camp-data'].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const cur = id === 'tour-camp-pick' ? (tourPref().secili || sel.value) : sel.value;
    sel.innerHTML = '<option value="">—</option>' + rows.map((row) => `<option value="${tourEsc(row.id)}">${tourEsc(row.name)}</option>`).join('');
    if (cur && [...sel.options].some((opt) => opt.value === cur)) sel.value = cur;
  });
  const label = document.getElementById('tour-day-label');
  if (label && _tourPlan?.day) label.textContent = _tourPlan.day + (_tourPlan.manual ? '' : '');
}

async function tourKeepCamp() {
  const id = document.getElementById('tour-camp-pick')?.value || '';
  if (!id) return;
  await tourSave({ secili: id, kampanyaOto: false });
  await tourRefresh();
}

function tourAddData() {
  const id = document.getElementById('tour-camp-data')?.value || '';
  if (!id) return;
  tourPackage(id);
}

function tourPrepDay() {
  const n = (_tourPlan?.rows || []).filter((row) => row.pending < tourPref().hazirEsik).length;
  if (typeof toast === 'function') toast(tourSay('tour.prepok', '{n} kampanya güne hazır eşiğinin altında', { n }), n ? 'warn' : 'ok');
  void tourRefresh();
}

async function tourRevert(campaignId, opts) {
  const auto = !!(opts && opts.auto);
  const plan = _tourPlan;
  const row = plan?.rows?.find((item) => item.id === campaignId);
  if (!row || plan.shift?.label === 'break') {
    if (!auto && typeof toast === 'function') toast(tourSay('tour.blocked', 'Molada işlem yok'), 'warn');
    return 0;
  }
  const n = row.revertIds.length;
  if (!n) {
    if (!auto && typeof toast === 'function') toast(tourSay('tour.revert0', 'Uygun kişi kalmadı'), 'warn');
    return 0;
  }
  if (!auto && tourPref().onay) {
    const ok = typeof mbConfirm === 'function' ? await mbConfirm(tourSay('tour.confirm', '{n} kişi tekrar aransın? Yarınki randevu kodları.', { n }), row.name) : false;
    if (!ok) return 0;
  }
  let advance = !!auto;
  if (!auto) {
    advance = typeof mbConfirm === 'function'
      ? await mbConfirm(tourSay('tour.nextphone', 'Sonraki numaraya geçilsin mi? İkinci, üçüncü ve dördüncü telefon sırayla aranır. Tek numara varsa ya da sıra bitince birinciye döner.'), row.name)
      : true;
  }
  let moved = 0;
  for (let i = 0; i < row.revertIds.length; i += 60) {
    const chunk = row.revertIds.slice(i, i + 60);
    const kim = tourGeriKim();
    if (!kim.length) continue;
    const live = await sb(`contacts?id=in.(${chunk.join(',')})&status=in.(${kim.join(',')})&select=id,phone,phone2,extra`).catch(() => []);
    const rows = Array.isArray(live) ? live.filter((c) => c.id) : [];
    if (!rows.length) continue;
    for (let j = 0; j < rows.length; j += 8) {
      await Promise.all(rows.slice(j, j + 8).map((c) => sb(`contacts?id=eq.${c.id}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({
          status: 'pending',
          last_called_at: null,
          extra: typeof mbBumpRevertExtra === 'function' ? mbBumpRevertExtra(c, advance) : (c.extra || {}),
        }),
      })));
    }
    moved += rows.length;
  }
  if (typeof logAuditEvent === 'function') {
    void logAuditEvent('radius_tour_revert', 'campaign', campaignId, { moved, day: plan.day, anchor: row.anchor });
  }
  if (!auto && typeof toast === 'function') toast(moved ? tourSay('tour.reverted', '{n} kişi kuyruğa alındı', { n: moved }) : tourSay('tour.revert0', 'Uygun kişi kalmadı'), moved ? 'ok' : 'warn');
  if (!auto) await tourRefresh();
  return moved;
}

function tourPackage(campaignId) {
  const plan = _tourPlan;
  const row = plan?.rows?.find((item) => item.id === campaignId);
  if (!row || plan.shift?.label === 'break') {
    if (typeof toast === 'function') toast(tourSay('tour.blocked', 'Molada işlem yok'), 'warn');
    return;
  }
  if (!row.anchor) {
    if (typeof toast === 'function') toast(tourSay('tour.noanchor', 'Bu kampanyada referans kod yok'), 'warn');
    return;
  }
  if (typeof navigate === 'function') navigate('geocon');
  const frame = document.getElementById('geocon-frame');
  if (!frame) return;
  const send = () => {
    try {
      frame.contentWindow.postMessage({
        type: 'mb-geocon-tour',
        campaignId: row.id,
        campaignName: row.name,
        anchorPlz: row.anchor,
        allowOtherPrefix: !tourPref().ayniPrefix,
        pairMaxMin: tourPref().yolUyari ? tourPref().yolDk : 0,
      }, window.location.origin);
    } catch (_) {}
  };
  const kick = () => setTimeout(send, 500);
  if (frame.dataset.loaded === '1' && frame.src && frame.src.indexOf('geocon.html') !== -1) kick();
  else {
    frame.addEventListener('load', kick, { once: true });
    if (typeof loadGeoconPage === 'function') loadGeoconPage();
  }
  if (typeof toast === 'function') toast(tourSay('tour.sent', 'Paket haritada açıldı. İşaretleyip aktar.'), 'ok');
}

function tourShowChip() {
  const chip = document.getElementById('aria-live');
  if (!chip || !ariaAdmin()) return false;
  chip.hidden = false;
  if (typeof mbFitStatus === 'function') requestAnimationFrame(() => mbFitStatus());
  ariaStartAiWatch();
  return true;
}

function tourBoot() {
  if (window._tourBooted) return;
  window._tourBooted = true;
  ariaPaintName();
  const start = () => {
    if (!tourShowChip()) return false;
    setTimeout(() => void tourLoadSettings().then(async () => {
      tourArm();
      if (tourFirmId() && !tourEffectivePasif()) {
        await tourRefresh({ apply: true });
        return;
      }
      if (tourFirmId()) _tourPlan = await tourBuild().catch(() => _tourPlan);
      tourPaintLive(_tourPlan, null, false);
    }), 8000);
    return true;
  };
  const attempt = (n) => {
    if (start()) return;
    if (n < 30) setTimeout(() => attempt(n + 1), 1000);
  };
  attempt(0);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tourBoot);
else tourBoot();

document.addEventListener('click', (ev) => {
  const pop = document.getElementById('aria-pop');
  if (!pop || pop.hidden) return;
  if (!ev.target?.isConnected) return;
  if (ev.target.closest && ev.target.closest('#aria-pop, #aria-live, .modal-overlay, .mb-confirm')) return;
  ariaClosePop();
});

