let _jobPosts = [];
let _jobPostWorkers = [];
let _jobPostSubs = [];
let _jobPostSlots = [];
let _jobGeoRules = [];
let _jobFirmStats = {};
let _jobListTab = 'active';
let _jobPreset = '';
let _jobPermissionsCache = {};
let _jobPermissionsFirmId = null;
let _jobMap = null;
let _jobPolygonPoints = [];
let _jobPolygonLayer = null;
let _jobVertexMarkers = [];
let _jobRadiusCircle = null;
let _jobRadiusMarker = null;
let _jmSubmitByJob = {};
let _jobApplications = [];
let _jobCapacityFilter = '';
let _jmFirmNames = {};

const JM_WORK_TYPES = [
  { key: 'heat_pump', tr: 'Isı pompası', de: 'Wärmepumpe' },
  { key: 'solar', tr: 'Solar / PV', de: 'Solar / PV' },
  { key: 'power', tr: 'Strom', de: 'Strom' },
  { key: 'gas', tr: 'Gas', de: 'Gas' },
  { key: 'gas_boiler', tr: 'Kombi / doğalgaz', de: 'Therme / Gas' },
  { key: 'ac', tr: 'Klima', de: 'Klima' },
  { key: 'energy_audit', tr: 'Enerji danışmanlığı', de: 'Energieberatung' },
];

const JM_WORK_BRIEFS = {
  power: {
    capacity: 'quota',
    hint: { tr: 'Tarife posta kodu ve yıllık tüketimle bulunur. Şehir PLZ’den gelir.', de: 'Der Tarif folgt aus PLZ und Jahresverbrauch. Der Ort kommt aus der PLZ.' },
    questions: [
      { key: 'kwh', tr: 'Yıllık tüketim (kWh)', de: 'Jahresverbrauch (kWh)' },
      { key: 'provider', tr: 'Mevcut sağlayıcı', de: 'Aktueller Anbieter' },
      { key: 'meter', tr: 'Sayaç numarası', de: 'Zählernummer', optional: true },
    ],
  },
  gas: {
    capacity: 'quota',
    hint: { tr: 'Gaz tarifesi de PLZ ve yıllık tüketimle bulunur. Şehir ayrıca seçilmez.', de: 'Auch Gas folgt aus PLZ und Jahresverbrauch. Kein extra Ort.' },
    questions: [
      { key: 'kwh', tr: 'Yıllık gaz tüketimi (kWh)', de: 'Gasverbrauch im Jahr (kWh)' },
      { key: 'provider', tr: 'Mevcut sağlayıcı', de: 'Aktueller Anbieter' },
      { key: 'meter', tr: 'Sayaç numarası', de: 'Zählernummer', optional: true },
    ],
  },
  heat_pump: {
    capacity: 'calendar',
    hint: { tr: 'Keşif randevusu. Yer, takvimde açılan slotlardır. Adres PLZ’den gelir.', de: 'Vor-Ort-Termin. Plätze sind die Kalenderslots. Die Adresse folgt aus der PLZ.' },
    questions: [
      { key: 'owner', tr: 'Ev sahibi', de: 'Eigentümer' },
      { key: 'house', tr: 'Müstakil ev', de: 'Einfamilienhaus' },
      { key: 'sqm', tr: 'Yaşam alanı (m²)', de: 'Wohnfläche (m²)' },
      { key: 'heating', tr: 'Mevcut ısıtma', de: 'Aktuelle Heizung' },
    ],
  },
  solar: {
    capacity: 'calendar',
    hint: { tr: 'Çatı keşfi. PLZ yeterli, şehir kendiliğinden gelir.', de: 'Dachtermin. Die PLZ reicht, der Ort folgt.' },
    questions: [
      { key: 'owner', tr: 'Ev sahibi', de: 'Eigentümer' },
      { key: 'roof', tr: 'Çatı tipi ve yönü', de: 'Dachart und Ausrichtung' },
      { key: 'kwh', tr: 'Yıllık elektrik tüketimi', de: 'Stromverbrauch im Jahr' },
    ],
  },
  gas_boiler: {
    capacity: 'calendar',
    hint: { tr: 'Kombi değişimi keşif randevusudur.', de: 'Thermenwechsel ist ein Vor-Ort-Termin.' },
    questions: [
      { key: 'owner', tr: 'Ev sahibi', de: 'Eigentümer' },
      { key: 'house', tr: 'Müstakil ev', de: 'Einfamilienhaus' },
      { key: 'age', tr: 'Mevcut kombi yaşı', de: 'Alter der Therme' },
    ],
  },
  ac: {
    capacity: 'calendar',
    hint: { tr: 'Klima keşfi, takvim slotu kadar yer.', de: 'Klima-Termin, ein Platz je Slot.' },
    questions: [
      { key: 'owner', tr: 'Ev sahibi', de: 'Eigentümer' },
      { key: 'rooms', tr: 'Oda sayısı', de: 'Anzahl der Räume' },
    ],
  },
  energy_audit: {
    capacity: 'calendar',
    hint: { tr: 'Enerji danışmanlığı yerinde randevudur.', de: 'Energieberatung ist ein Vor-Ort-Termin.' },
    questions: [
      { key: 'owner', tr: 'Ev sahibi', de: 'Eigentümer' },
      { key: 'sqm', tr: 'Yaşam alanı (m²)', de: 'Wohnfläche (m²)' },
      { key: 'year', tr: 'Bina yılı', de: 'Baujahr' },
    ],
  },
};

function _jmEsc(s) {
  const d = document.createElement('div');
  d.textContent = s ?? '';
  return d.innerHTML;
}

function _jmCanManage() {
  return mbIsFirmAdmin();
}

function defaultJobPermissions() {
  return {
    can_publish_job: true,
    can_join_job: true,
    can_submit_job: true,
    can_qc_job: true,
    can_manage_wallet: true
  };
}

const JOB_PERMISSION_DEFS = [
  { key: 'can_publish_job', label: 'jm.perm.publish' },
  { key: 'can_join_job', label: 'jm.perm.join' },
  { key: 'can_submit_job', label: 'jm.perm.submit' },
  { key: 'can_qc_job', label: 'jm.perm.qc' },
  { key: 'can_manage_wallet', label: 'jm.perm.wallet' }
];

const JM_APPT_CAT_LABELS = {
  heat_pump: 'jm.cat.heat_pump',
  solar: 'jm.cat.solar',
  gas_boiler: 'jm.cat.gas_boiler',
  ac: 'jm.cat.ac',
  energy_audit: 'jm.cat.energy_audit',
  other: 'jm.cat.other',
  general: 'jm.cat.general'
};

function _jmAppointmentCategoryKeyFromRequirements(req) {
  const m = String(req || '').match(/^JM_APPOINTMENT_CATEGORY:([a-z0-9_]+)\s*\n?/i);
  return m ? m[1].toLowerCase() : null;
}

function _jmAppointmentCategoryLabelFromRequirements(req) {
  const k = _jmAppointmentCategoryKeyFromRequirements(req);
  if (!k) return '';
  return JM_APPT_CAT_LABELS[k] ? t(JM_APPT_CAT_LABELS[k]) : k.replace(/_/g, ' ');
}

function syncJobMarketFilterUi() {
  document.querySelectorAll('#page-jobmarket .jm-tab-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === _jobListTab));
  document.querySelectorAll('#page-jobmarket .jm-preset').forEach((b) => b.classList.toggle('is-active', (b.dataset.preset || '') === _jobPreset));
  document.querySelectorAll('#page-jobmarket .jm-cap').forEach((b) => b.classList.toggle('is-active', (b.dataset.cap || '') === _jobCapacityFilter));
}

function jmWorkMeta(post) {
  const req = String(post?.requirements || '');
  const fromReq = (key) => {
    const m = req.match(new RegExp(`^${key}:([^\\n]+)`, 'm'));
    return m ? m[1].trim() : '';
  };
  const type = post?.work_type || fromReq('JM_WORK_TYPE') || _jmAppointmentCategoryKeyFromRequirements(req) || '';
  const known = JM_WORK_TYPES.find((row) => row.key === type);
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const knownLabel = known ? (de ? known.de : known.tr) : '';
  const storedLabel = String(post?.work_type_label || fromReq('JM_WORK_LABEL') || '').trim();
  const storedIsStock = !!known && (storedLabel === known.tr || storedLabel === known.de);
  const label = (storedIsStock ? knownLabel : storedLabel) || knownLabel || (type ? type.replace(/_/g, ' ') : '');
  const cap = post?.capacity_mode || fromReq('JM_CAPACITY') || (post?.job_type === 'appointment' ? 'calendar' : 'quota');
  return { type, label, cap };
}

function jmHeldUnits(postId) {
  const firms = new Set();
  (_jobPostSubs || []).forEach((row) => {
    if (row.job_post_id === postId && row.worker_firm_id && ['approved', 'qc_pending', 'submitted'].includes(row.status)) {
      firms.add(row.worker_firm_id);
    }
  });
  (_jobApplications || []).forEach((row) => {
    if (row.job_post_id === postId && row.status === 'accepted') firms.add(row.applicant_firm_id);
  });
  let total = 0;
  firms.forEach((firmId) => {
    const accepted = (_jobApplications || []).find((row) => row.job_post_id === postId && row.applicant_firm_id === firmId && row.status === 'accepted');
    const delivered = (_jobPostSubs || []).filter((row) => row.job_post_id === postId && row.worker_firm_id === firmId && ['approved', 'qc_pending', 'submitted'].includes(row.status)).length;
    total += Math.max(Number(accepted?.requested_units || 0), delivered);
  });
  return total;
}

function jmMyApplication(postId) {
  const fid = currentUser?.firm_id;
  if (!fid) return null;
  return (_jobApplications || []).find((row) => row.job_post_id === postId && row.applicant_firm_id === fid) || null;
}

function setJobCapacity(cap) {
  _jobCapacityFilter = cap || '';
  syncJobMarketFilterUi();
  renderJobPostList();
}

function openJobCompose() {
  const modal = document.getElementById('jm-compose-modal');
  if (!modal) return;
  modal.classList.add('open');
  onJobCapacityChange();
  onJobWorkTypeChange();
  refreshWalletInfo();
  fillJobCampaignSelect();
  setTimeout(() => {
    const mapEl = document.getElementById('jm-map');
    if (mapEl && mapEl.offsetParent) {
      ensureJobMarketMap();
      refreshJobMarketMap();
    }
  }, 80);
}

function closeJobCompose() {
  document.getElementById('jm-compose-modal')?.classList.remove('open');
}

function onJobCapacityChange() {
  const cap = document.getElementById('jm-capacity')?.value || 'calendar';
  const typeEl = document.getElementById('jm-type');
  if (typeEl) {
    typeEl.style.display = cap === 'calendar' ? 'none' : '';
    if (cap === 'calendar') typeEl.value = 'appointment';
    else if (typeEl.value === 'appointment') typeEl.value = 'lead';
  }
  const qty = document.getElementById('jm-qty-wrap');
  if (qty) qty.style.display = cap === 'calendar' ? 'none' : '';
  const priceLabel = document.getElementById('jm-price-label');
  if (priceLabel) priceLabel.textContent = cap === 'calendar' ? t('jm.price.per_appt') : t('jm.price.per_unit');
  const priceInput = document.getElementById('jm-unit-price');
  if (priceInput) priceInput.placeholder = cap === 'calendar' ? t('jm.price.per_appt') : t('jm.price.per_unit');
  const ownCal = document.getElementById('jm-calendar-section');
  if (ownCal) ownCal.style.display = 'none';
  const campCal = document.getElementById('jm-camp-cal');
  if (campCal) campCal.style.display = cap === 'calendar' ? '' : 'none';
  onJobTypeChange();
  if (cap === 'calendar') onJobCampaignPicked();
}

function onJobWorkTypeChange() {
  const type = document.getElementById('jm-work-type')?.value || 'custom';
  const custom = document.getElementById('jm-work-custom');
  if (custom) custom.style.display = type === 'custom' ? '' : 'none';
  const capEl = document.getElementById('jm-capacity');
  if (capEl && capEl.value !== 'calendar') capEl.value = 'calendar';
  jmRenderBrief();
}

let _jmCustomQuestions = [];
let _jmCampOpenSlots = [];
let _jmPickedSlotIds = new Set();

function jmAllQuestions() {
  const seen = new Set();
  const list = [];
  Object.values(JM_WORK_BRIEFS).forEach((brief) => {
    (brief.questions || []).forEach((q) => {
      if (seen.has(q.key)) return;
      seen.add(q.key);
      list.push(q);
    });
  });
  return list;
}

function jmAddCustomQuestion() {
  const input = document.getElementById('jm-q-add');
  const text = String(input?.value || '').trim();
  if (!text) return;
  if (!_jmCustomQuestions.includes(text)) _jmCustomQuestions.push(text);
  if (input) input.value = '';
  jmRenderBrief();
}

function jmRenderBrief() {
  const host = document.getElementById('jm-brief');
  if (!host) return;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const type = document.getElementById('jm-work-type')?.value || 'custom';
  const brief = JM_WORK_BRIEFS[type];
  const defaults = new Set((brief?.questions || []).map((q) => q.key));
  const hint = brief ? (de ? brief.hint.de : brief.hint.tr) : (de ? 'Eigene Fragen hinzufügen. Die Standardfragen der Art sind vorausgewählt.' : 'Kendi sorularını ekle. Türün varsayılanları işaretli gelir.');
  const boxes = jmAllQuestions().map((q) => `<label class="jm-check"><input type="checkbox" data-jm-q="${q.key}" data-jm-label="${_jmEsc(de ? q.de : q.tr)}" ${defaults.has(q.key) ? 'checked' : ''}> ${_jmEsc(de ? q.de : q.tr)}</label>`).join('');
  const extras = _jmCustomQuestions.map((text) => `<label class="jm-check"><input type="checkbox" data-jm-q="custom" data-jm-label="${_jmEsc(text)}" checked> ${_jmEsc(text)}</label>`).join('');
  host.innerHTML = `<div class="jm-hint">${_jmEsc(hint)}</div><div class="jm-kicker">${de ? 'Der Agent fragt' : 'Temsilci şunları sorar'}</div>${boxes}${extras}<div class="jm-add-q"><input class="form-input" id="jm-q-add" placeholder="${de ? 'Eigene Frage' : 'Kendi sorun'}"><button type="button" class="btn btn-ghost btn-sm" onclick="jmAddCustomQuestion()">${de ? 'Hinzufügen' : 'Ekle'}</button></div>`;
}

let _jmPlzTimer = null;
function jmLookupPlz() {
  const input = document.getElementById('jm-postal-code');
  const place = document.getElementById('jm-place-name');
  const city = document.getElementById('jm-city');
  if (!input) return;
  const raw = String(input.value || '').replace(/\D/g, '').slice(0, 5);
  input.value = raw;
  clearTimeout(_jmPlzTimer);
  if (city) city.value = '';
  if (raw.length !== 5) {
    if (place) place.textContent = t('jm.plz.hint');
    return;
  }
  if (place) place.textContent = t('jm.plz.searching');
  _jmPlzTimer = setTimeout(async () => {
    try {
      const res = await fetch(`https://openplzapi.org/de/Localities?postalCode=${raw}`);
      const rows = await res.json();
      const name = rows?.[0]?.name || '';
      const state = rows?.[0]?.federalState?.name || '';
      if (city) city.value = name;
      if (place) place.textContent = name ? `${raw} ${name}${state ? ' · ' + state : ''}` : t('jm.plz.not_found');
    } catch (e) {
      if (place) place.textContent = t('jm.plz.no_service');
    }
  }, 280);
}

function jmSelectedQuestions() {
  return [...document.querySelectorAll('#jm-brief [data-jm-q]:checked')].map((el) => el.getAttribute('data-jm-label') || '').filter(Boolean);
}

function jmPaintCampSlots(hostId) {
  const host = document.getElementById(hostId || 'jm-camp-slots');
  if (!host) return;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const live = new Set(_jmCampOpenSlots.map((slot) => slot.id));
  _jmPickedSlotIds = new Set([..._jmPickedSlotIds].filter((id) => live.has(id)));
  if (!_jmCampOpenSlots.length) {
    host.innerHTML = `<span class="jm-hint">${de ? 'Keine freien Termine. Oben einen Slot anlegen.' : 'Açık slot yok. Yukarıdan oluştur.'}</span>`;
    jmSyncPickedQuantity();
    return;
  }
  host.innerHTML = _jmCampOpenSlots.map((slot) => {
    const time = String(slot.baslangic_saat || '').slice(0, 5);
    const checked = _jmPickedSlotIds.has(slot.id) ? 'checked' : '';
    return `<label class="jm-check"><input type="checkbox" data-jm-slot="${_jmEsc(slot.id)}" ${checked} onchange="jmToggleOfferedSlot('${slot.id}', this.checked)"> ${_jmEsc(slot.tarih)} ${time}</label>`;
  }).join('');
  jmSyncPickedQuantity();
}

function jmToggleOfferedSlot(id, on) {
  if (on) _jmPickedSlotIds.add(id);
  else _jmPickedSlotIds.delete(id);
  jmSyncPickedQuantity();
}

function jmSyncPickedQuantity() {
  const qty = document.getElementById('jm-quantity');
  if (qty) qty.value = String(_jmPickedSlotIds.size);
  updateJobPricePreview();
  jmPaintJobSlotSummary();
}

function jmPaintJobSlotSummary() {
  const host = document.getElementById('jm-job-slot-summary');
  if (!host) return;
  const n = _jmPickedSlotIds.size;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  host.textContent = n
    ? (de ? `${n} Slots für dieses Inserat. Normale Kalenderslots bleiben außen vor.` : `${n} slot bu ilana yazıldı. Normal takvimden açılan boş slota iş konmaz.`)
    : (de ? 'Noch kein Slot. Im Kalender wählen oder anlegen.' : 'Henüz slot yok. Takvimden seç veya oluştur.');
}

function jmJobPickOn() {
  return !!(window._jmCalPick && window._jmCalPick.on);
}

function jmNoteJobSlot(id) {
  if (!id || !window._jmCalPick) return;
  window._jmCalPick.ids.add(id);
  _jmPickedSlotIds = new Set(window._jmCalPick.ids);
  jmSyncPickedQuantity();
  document.querySelectorAll(`[data-slot-id="${id}"]`).forEach((el) => el.classList.add('jm-slot-picked'));
}

function jmTogglePickedSlot(slot) {
  const pick = window._jmCalPick;
  if (!pick || !slot?.id || slot.durum !== 'bos' || slot.gun_kapali || slot.appointment_id) return;
  if (pick.ids.has(slot.id)) pick.ids.delete(slot.id);
  else pick.ids.add(slot.id);
  _jmPickedSlotIds = new Set(pick.ids);
  jmSyncPickedQuantity();
  document.querySelectorAll(`[data-slot-id="${slot.id}"]`).forEach((el) => el.classList.toggle('jm-slot-picked', pick.ids.has(slot.id)));
}

function jmRestylePickedSlots() {
  const pick = window._jmCalPick;
  if (!pick?.on) return;
  document.querySelectorAll('.takvim-slot-el').forEach((el) => {
    el.classList.toggle('jm-slot-picked', pick.ids.has(el.dataset.slotId));
  });
}

function jmPaintJobCalBar() {
  const panel = document.querySelector('#takvim-popup-overlay .takvim-fs-panel');
  if (!panel) return;
  let bar = document.getElementById('jm-job-cal-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'jm-job-cal-bar';
    bar.className = 'jm-job-cal-bar';
    panel.insertBefore(bar, panel.children[1] || null);
  }
  const n = window._jmCalPick?.ids?.size || 0;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  bar.innerHTML = `<span>${de ? 'Auftragsinserat. Leere Slots antippen zum Wählen. Ein Klick auf eine leere Stunde legt einen Slot nur für dieses Inserat an.' : 'İş ilanı. Boş slota tıklayınca seçilir. Boş saate tıklayınca slot yalnız bu ilana yazılır.'} <b>${n}</b></span><button type="button" class="btn btn-primary btn-sm" onclick="jmFinishJobCalendar()">${de ? 'Auswahl übernehmen' : 'Seçimi al'}</button>`;
}

async function jmOpenRealJobCalendar() {
  const id = String(document.getElementById('jm-campaign')?.value || '').trim();
  if (!id) { toast('Önce kampanya seçin', 'warn'); return; }
  window._jmCalPick = { on: true, campaignId: id, ids: new Set(_jmPickedSlotIds), prevCamp: typeof takvimCampId !== 'undefined' ? takvimCampId : null };
  if (typeof takvimCampId !== 'undefined') takvimCampId = id;
  if (typeof openTakvimOverlay !== 'function') { toast(t('jm.cal.open_fail'), 'err'); return; }
  await openTakvimOverlay();
  if (typeof takvimCampId !== 'undefined') takvimCampId = id;
  const sel = document.getElementById('takvim-camp-select-ov');
  if (sel && [...sel.options].some((opt) => opt.value === id)) sel.value = id;
  if (typeof loadTakvimSlots === 'function') await loadTakvimSlots();
  jmPaintJobCalBar();
  jmRestylePickedSlots();
}

function jmCommitJobPick() {
  const pick = window._jmCalPick;
  if (!pick?.on) return;
  _jmPickedSlotIds = new Set(pick.ids || []);
  pick.on = false;
  jmSyncPickedQuantity();
  document.getElementById('jm-job-cal-bar')?.remove();
}

function jmFinishJobCalendar() {
  jmCommitJobPick();
  if (typeof closeTakvimOverlay === 'function') closeTakvimOverlay();
}

function jmSlotBlockedForWorker(slot) {
  if (!slot || slot.job_offer || jmJobPickOn()) return false;
  const camp = (typeof campaigns !== 'undefined' ? campaigns : []).find((row) => String(row.id) === String(slot.campaign_id || (typeof takvimCampId !== 'undefined' ? takvimCampId : '')));
  return typeof jmIsGuestCampaign === 'function' && jmIsGuestCampaign(camp);
}

async function jmFinishEndedSlotJobs() {
  const fid = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
  const open = (_jobPosts || []).filter((post) => post.requester_firm_id === fid && ['published', 'in_progress'].includes(post.status) && Array.isArray(post.offered_slot_ids) && post.offered_slot_ids.length);
  if (!open.length) return;
  const ids = [...new Set(open.flatMap((post) => post.offered_slot_ids))];
  const slots = await sb(`takvim_slots?id=in.(${ids.join(',')})&select=id,tarih,bitis_saat`).catch(() => null);
  if (!Array.isArray(slots)) return;
  const byId = Object.fromEntries(slots.map((slot) => [slot.id, slot]));
  for (const post of open) {
    const mine = post.offered_slot_ids.map((id) => byId[id]).filter(Boolean);
    const future = mine.some((slot) => {
      const stamp = new Date(`${slot.tarih}T${String(slot.bitis_saat || '23:59:00').slice(0, 8)}`);
      return stamp.getTime() >= Date.now();
    });
    if (future) continue;
    await fetch(`${SB_URL}/rest/v1/rpc/withdraw_job_post`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_job_post_id: post.id })
    }).catch(() => {});
  }
}

async function jmCreateOfferedSlot() {
  const campId = String(document.getElementById('jm-campaign')?.value || '').trim();
  const date = String(document.getElementById('jm-new-slot-date')?.value || '').trim();
  const start = String(document.getElementById('jm-new-slot-start')?.value || '10:00').trim();
  const end = String(document.getElementById('jm-new-slot-end')?.value || '12:00').trim();
  if (!campId) { toast('Önce kampanya seçin', 'warn'); return; }
  if (!date) { toast(t('jm.slot.need_day'), 'warn'); return; }
  const camp = (Array.isArray(campaigns) ? campaigns : []).find((row) => String(row.id) === campId);
  const pad = (value) => (value.length === 5 ? `${value}:00` : value);
  try {
    const rows = await sb('takvim_slots', {
      method: 'POST',
      prefer: 'return=representation',
      body: JSON.stringify({
        campaign_id: campId,
        firm_id: camp?.firm_id || currentUser?.firm_id,
        tarih: date,
        baslangic_saat: pad(start),
        bitis_saat: pad(end),
        durum: 'bos',
        gun_kapali: false
      })
    });
    const created = Array.isArray(rows) ? rows[0] : rows;
    await jmLoadCampaignOpenSlots(campId);
    if (created?.id) {
      _jmPickedSlotIds.add(created.id);
      jmPaintCampSlots();
    }
    toast(t('jm.slot.added'), 'ok');
  } catch (e) {
    toast('Slot oluşturulamadı: ' + (e.message || ''), 'err');
  }
}

async function jmLoadCampaignOpenSlots(campaignId) {
  _jmCampOpenSlots = [];
  if (!campaignId) {
    jmPaintCampSlots();
    return [];
  }
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const rows = await sb(`takvim_slots?campaign_id=eq.${campaignId}&appointment_id=is.null&tarih=gte.${iso}&select=id,tarih,baslangic_saat,bitis_saat,gun_kapali&order=tarih.asc,baslangic_saat.asc&limit=80`).catch(() => []);
  _jmCampOpenSlots = (rows || []).filter((slot) => !slot.gun_kapali);
  jmPaintCampSlots();
  return _jmCampOpenSlots;
}

async function onJobCampaignPicked() {
  const id = String(document.getElementById('jm-campaign')?.value || '').trim();
  const descEl = document.getElementById('jm-description');
  const box = document.getElementById('jm-camp-cal');
  if (box) box.style.display = id ? '' : 'none';
  if (!id) {
    _jmCampOpenSlots = [];
    _jmPickedSlotIds = new Set();
    jmPaintCampSlots();
    jmSyncPickedQuantity();
    return;
  }
  _jmPickedSlotIds = new Set();
  let camp = (Array.isArray(campaigns) ? campaigns : []).find((row) => String(row.id) === id);
  if (!camp || camp.description == null || camp.settings == null) {
    const rows = await sb(`campaigns?id=eq.${id}&select=id,name,description,settings`).catch(() => []);
    camp = rows?.[0] || camp;
  }
  const settings = camp?.settings && typeof camp.settings === 'object' ? camp.settings : {};
  const rules = [camp?.description, settings.script].map((part) => String(part || '').trim()).filter(Boolean);
  if (descEl && rules.length) descEl.value = rules.join('\n\n');
  if (document.getElementById('jm-capacity')?.value === 'calendar') await jmLoadCampaignOpenSlots(id);
  else {
    _jmCampOpenSlots = [];
    jmPaintCampSlots();
  }
}

function jmBriefFromPost(post) {
  const req = String(post?.requirements || '');
  const m = req.match(/^JM_QUESTIONS:([^\n]+)/m);
  if (!m) return [];
  return m[1].split('|').map((item) => item.trim()).filter(Boolean);
}

function onApplyModeChange() {
  const solo = !!document.getElementById('jm-apply-solo')?.checked;
  const staff = document.getElementById('jm-apply-staff-wrap');
  if (staff) staff.style.display = solo ? 'none' : '';
}

async function applyJobFormDefaultsFromFirm() {
  const ownerFirmId = mbIsSuperAdmin()
    ? (document.getElementById('jm-owner-firm')?.value || currentUser?.firm_id)
    : (getActiveFirmId() || currentUser?.firm_id);
  if (!ownerFirmId) return;
  const rows = await sb(`firms?id=eq.${ownerFirmId}&select=settings:settings_public`).catch(() => []);
  const s = rows?.[0]?.settings || {};
  const cur = String(s.currency || s.payroll_currency || s.payroll?.currency || s.fx?.default_currency || '').trim().toUpperCase();
  const sel = document.getElementById('jm-currency');
  if (sel && cur && [...sel.options].some((o) => o.value === cur)) sel.value = cur;
}

let _jmCalYear = new Date().getFullYear();
let _jmCalMonth = new Date().getMonth();
let _jmCalSelectedYmd = '';
let _jmCalView = 'week';
let _jmCalDate = new Date();
let _jmCalShowSat = false;
let _jmCalShowSun = false;
let _jmCalSlotHours = 2;
let _jmCalSelections = [];
let _jmAppliedSlots = [];

const JM_WD_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const JM_MONTH_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const JM_WD_DE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const JM_MONTH_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

function jmWd() {
  return typeof currentLang !== 'undefined' && currentLang === 'de' ? JM_WD_DE : JM_WD_TR;
}

function jmMonths() {
  return typeof currentLang !== 'undefined' && currentLang === 'de' ? JM_MONTH_DE : JM_MONTH_TR;
}

function jmLocale() {
  return typeof mbLocale === 'function' ? mbLocale() : 'tr-TR';
}

function syncJmSlotSummary() {
  const el = document.getElementById('jm-slot-summary');
  if (!el) return;
  const date = String(document.getElementById('jm-slot-date')?.value || '').trim();
  const t0 = String(document.getElementById('jm-slot-start')?.value || '').trim();
  const t1 = String(document.getElementById('jm-slot-end')?.value || '').trim();
  if (_jmAppliedSlots.length > 1) {
    const first = _jmAppliedSlots[0];
    el.textContent = tReplace('jm.slot.picked_first', { n: _jmAppliedSlots.length, when: `${String(first.date || '').split('-').reverse().join('.')} ${String(first.start || '').slice(0, 5)}` });
    return;
  }
  if (!date || !t0 || !t1) {
    el.textContent = t('jm.slot.none_yet_cta');
    return;
  }
  const [y, m, d] = date.split('-').map(Number);
  const label = `${d}.${m}.${y} · ${t0.slice(0, 5)}–${t1.slice(0, 5)}`;
  el.innerHTML = `<span style="color:var(--text-2);font-weight:600;">${label}</span>`;
}

function renderSelectedSlotsEditor() {
  const box = document.getElementById('jm-slot-selected-list');
  if (!box) return;
  const sorted = [..._jmCalSelections].sort((a, b) => (a.ymd + a.hh).localeCompare(b.ymd + b.hh));
  if (!sorted.length) {
    box.innerHTML = `<div style="font-size:11px;color:var(--text-3);">${t('jm.slot.none_picked')}</div>`;
    return;
  }
  box.innerHTML = sorted.map((s, i) => {
    const h = Number(String(s.hh || '00:00').slice(0, 2));
    const eh = String(Math.min(23, h + _jmCalSlotHours)).padStart(2, '0');
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-bottom:1px dashed var(--border);">
<span style="font-size:11px;">${i + 1}) ${_jmEsc(s.ymd)} ${_jmEsc(s.hh.slice(0, 5))}–${eh}:00</span>
<button type="button" class="btn btn-ghost btn-sm" onclick="jmRemoveSelection('${s.ymd}','${s.hh}')" style="padding:2px 6px;">${t('cal.detail.delete')}</button>
</div>`;
  }).join('');
}

function jmRemoveSelection(ymd, hh) {
  const key = jmSelectionKey(ymd, hh);
  _jmCalSelections = _jmCalSelections.filter((s) => jmSelectionKey(s.ymd, s.hh) !== key);
  jmCalRecomputeFromSelections();
  renderJobMarketCalendarGrid();
}

function jmClearSelections() {
  _jmCalSelections = [];
  jmCalRecomputeFromSelections();
  renderJobMarketCalendarGrid();
}

function openJobMarketSlotCalendarModal() {
  if (String(document.getElementById('jm-type')?.value || '') !== 'appointment') {
    toast('Önce ilan türü Randevu olmalı', 'warn');
    return;
  }
  const hid = document.getElementById('jm-slot-date');
  const cur = String(hid?.value || '').trim();
  if (cur) {
    const p = cur.split('-');
    if (p.length === 3) {
      _jmCalYear = Number(p[0]);
      _jmCalMonth = Number(p[1]) - 1;
      _jmCalSelectedYmd = cur;
    }
  } else {
    const n = new Date();
    _jmCalYear = n.getFullYear();
    _jmCalMonth = n.getMonth();
    _jmCalSelectedYmd = '';
  }
  _jmCalDate = _jmCalSelectedYmd
    ? new Date(_jmCalYear, _jmCalMonth, Number(String(_jmCalSelectedYmd).slice(8, 10)) || 1)
    : new Date();
  _jmCalSlotHours = 2;
  _jmCalSelections = (_jmAppliedSlots || []).map((s) => ({
    ymd: String(s.date || ''),
    hh: String(s.start || '10:00').slice(0, 5),
  })).filter((s) => s.ymd);
  if (_jmAppliedSlots[0]?.start && _jmAppliedSlots[0]?.end) {
    const sh = Number(String(_jmAppliedSlots[0].start).slice(0, 2));
    const eh = Number(String(_jmAppliedSlots[0].end).slice(0, 2));
    if (eh > sh) _jmCalSlotHours = eh - sh;
  }
  document.getElementById('jm-cal-modal')?.remove();
  const ov = document.createElement('div');
  ov.id = 'jm-cal-modal';
  ov.className = 'modal-overlay open';
  ov.innerHTML = `<div class="modal" style="max-width:980px;width:95vw;">
<div class="modal-hdr"><div class="modal-title">${t('jm.cal.title')}</div><button type="button" class="modal-close" onclick="document.getElementById('jm-cal-modal').remove()">&times;</button></div>
<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid var(--border);background:var(--bg-3);">
  <button type="button" class="btn btn-ghost btn-sm" onclick="jmCalSetView('day')">${t('tb.res.span.day')}</button>
  <button type="button" class="btn btn-ghost btn-sm" onclick="jmCalSetView('week')">${t('tb.res.span.week')}</button>
  <button type="button" class="btn btn-ghost btn-sm" onclick="jmCalSetView('month')">${t('tb.res.span.month')}</button>
  <button type="button" class="btn btn-ghost btn-sm" onclick="jmCalMove(-1)">◀</button>
  <span id="jm-cal-range" style="font-size:12px;font-weight:700;min-width:160px;text-align:center;">—</span>
  <button type="button" class="btn btn-ghost btn-sm" onclick="jmCalMove(1)">▶</button>
  <button type="button" class="btn btn-ghost btn-sm" onclick="jmCalToday()">${t('tb.res.today')}</button>
  <label style="display:flex;align-items:center;gap:5px;font-size:11px;color:var(--text-2);margin-left:8px;"><input type="checkbox" id="jm-cal-show-sat" ${_jmCalShowSat ? 'checked' : ''} onchange="jmCalToggleWeekend()">${jmWd()[5]}</label>
  <label style="display:flex;align-items:center;gap:5px;font-size:11px;color:var(--text-2);"><input type="checkbox" id="jm-cal-show-sun" ${_jmCalShowSun ? 'checked' : ''} onchange="jmCalToggleWeekend()">${jmWd()[6]}</label>
</div>
<div id="jm-cal-modal-body" style="padding:12px 16px;max-height:62vh;overflow:auto;"></div>
<div id="jm-slot-selected-list" style="margin:0 16px 8px 16px;padding:8px 10px;background:var(--bg-3);border:1px solid var(--border);border-radius:8px;"></div>
<div class="modal-footer" style="flex-wrap:wrap;gap:8px;align-items:end;">
<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;min-width:260px;">
<div><label class="form-label" style="font-size:11px;">${t('jm.cal.start_time')}</label><input type="time" class="form-input" id="jm-cal-t0" value="${String(document.getElementById('jm-slot-start')?.value || '10:00').slice(0, 5)}"></div>
<div><label class="form-label" style="font-size:11px;">${t('jm.cal.end_time')}</label><input type="time" class="form-input" id="jm-cal-t1" value="${String(document.getElementById('jm-slot-end')?.value || '11:00').slice(0, 5)}"></div>
</div>
<div style="min-width:140px;">
<label class="form-label" style="font-size:11px;">${t('jm.cal.slot_count')}</label>
<input type="number" class="form-input" id="jm-cal-count" min="1" max="48" value="${Math.max(1, Number(document.getElementById('jm-quantity')?.value || 1))}" readonly>
</div>
<div style="min-width:120px;">
<label class="form-label" style="font-size:11px;">${t('jm.cal.slot_len')}</label>
<select class="form-input" id="jm-cal-slot-hours" onchange="jmCalOnSlotHoursChange()">
  <option value="1">${tReplace('jm.cal.hours', { n: 1 })}</option>
  <option value="2" selected>${tReplace('jm.cal.hours', { n: 2 })}</option>
  <option value="3">${tReplace('jm.cal.hours', { n: 3 })}</option>
  <option value="4">${tReplace('jm.cal.hours', { n: 4 })}</option>
</select>
</div>
<button type="button" class="btn btn-ghost" onclick="jmClearSelections()">${t('jm.cal.clear')}</button>
<button type="button" class="btn btn-primary" onclick="jmCalApply()">${t('jm.cal.apply')}</button>
</div>
</div>`;
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
  const t0 = String(document.getElementById('jm-slot-start')?.value || '10:00').slice(0, 5);
  const t1 = String(document.getElementById('jm-slot-end')?.value || '12:00').slice(0, 5);
  const h0 = Number(t0.split(':')[0] || 10);
  const h1 = Number(t1.split(':')[0] || 12);
  const guess = Math.max(1, Math.min(4, (h1 - h0) || 2));
  _jmCalSlotHours = guess;
  const selDur = document.getElementById('jm-cal-slot-hours');
  if (selDur) selDur.value = String(_jmCalSlotHours);
  jmCalSetView('week');
}

function jmFmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function jmGetMonday(d) {
  const dt = new Date(d);
  const day = dt.getDay() || 7;
  if (day !== 1) dt.setDate(dt.getDate() - (day - 1));
  dt.setHours(0, 0, 0, 0);
  return dt;
}

function jmCalSetView(view) {
  _jmCalView = view;
  document.querySelectorAll('#jm-cal-modal .btn.btn-ghost.btn-sm').forEach((b) => {
    const dayLbl = t('tb.res.span.day');
    const weekLbl = t('tb.res.span.week');
    const monthLbl = t('tb.res.span.month');
    if ([dayLbl, weekLbl, monthLbl].includes(String(b.textContent || '').trim())) {
      const active = (view === 'day' && b.textContent.includes(dayLbl)) || (view === 'week' && b.textContent.includes(weekLbl)) || (view === 'month' && b.textContent.includes(monthLbl));
      b.style.background = active ? 'var(--accent)' : '';
      b.style.color = active ? '#fff' : '';
      b.style.borderColor = active ? 'var(--accent)' : '';
    }
  });
  renderJobMarketCalendarGrid();
}

function jmCalMove(delta) {
  if (_jmCalView === 'day') _jmCalDate.setDate(_jmCalDate.getDate() + delta);
  else if (_jmCalView === 'week') _jmCalDate.setDate(_jmCalDate.getDate() + (delta * 7));
  else _jmCalDate.setMonth(_jmCalDate.getMonth() + delta);
  _jmCalYear = _jmCalDate.getFullYear();
  _jmCalMonth = _jmCalDate.getMonth();
  renderJobMarketCalendarGrid();
}

function jmCalToday() {
  _jmCalDate = new Date();
  _jmCalYear = _jmCalDate.getFullYear();
  _jmCalMonth = _jmCalDate.getMonth();
  renderJobMarketCalendarGrid();
}

function jmCalToggleWeekend() {
  _jmCalShowSat = !!document.getElementById('jm-cal-show-sat')?.checked;
  _jmCalShowSun = !!document.getElementById('jm-cal-show-sun')?.checked;
  renderJobMarketCalendarGrid();
}

function jmSelectionKey(ymd, hh) {
  return `${ymd}@${hh}`;
}

function jmCalOnSlotHoursChange() {
  _jmCalSlotHours = Math.max(1, Number(document.getElementById('jm-cal-slot-hours')?.value || 2));
  if (_jmCalSelections.length) jmCalRecomputeFromSelections();
  renderSelectedSlotsEditor();
}

function jmCalRecomputeFromSelections() {
  const t0El = document.getElementById('jm-cal-t0');
  const t1El = document.getElementById('jm-cal-t1');
  const cEl = document.getElementById('jm-cal-count');
  if (!_jmCalSelections.length) {
    if (cEl) cEl.value = '1';
    const t0 = document.getElementById('jm-cal-t0');
    const t1 = document.getElementById('jm-cal-t1');
    if (t0 && !t0.value) t0.value = '10:00';
    if (t1 && !t1.value) t1.value = '12:00';
    return;
  }
  const sorted = [..._jmCalSelections].sort((a, b) => (a.ymd + a.hh).localeCompare(b.ymd + b.hh));
  const first = sorted[0];
  const h = Number(first.hh.split(':')[0] || 10);
  const endHour = Math.min(23, h + _jmCalSlotHours);
  if (t0El) t0El.value = first.hh.slice(0, 5);
  if (t1El) t1El.value = `${String(endHour).padStart(2, '0')}:00`;
  if (cEl) cEl.value = String(sorted.length);
}

function renderJobMarketCalendarGrid() {
  const body = document.getElementById('jm-cal-modal-body');
  const rangeEl = document.getElementById('jm-cal-range');
  if (!body) return;
  const today = new Date();
  if (_jmCalView === 'month') {
    const first = new Date(_jmCalYear, _jmCalMonth, 1);
    const startPad = (first.getDay() + 6) % 7;
    const dim = new Date(_jmCalYear, _jmCalMonth + 1, 0).getDate();
    const todayYmd = jmFmtDate(today);
    if (rangeEl) rangeEl.textContent = `${jmMonths()[_jmCalMonth]} ${_jmCalYear}`;
    let cells = '';
    for (let i = 0; i < startPad; i++) cells += '<div style="padding:6px;"></div>';
    for (let d = 1; d <= dim; d++) {
      const ymd = `${_jmCalYear}-${String(_jmCalMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isSel = _jmCalSelectedYmd === ymd;
      const isToday = todayYmd === ymd;
      const st = [
        'cursor:pointer;text-align:center;padding:8px 4px;border-radius:8px;font-size:12px;font-weight:700;',
        isSel ? 'background:var(--accent);color:#fff;' : 'background:var(--bg-3);color:var(--text-1);',
        isToday && !isSel ? 'outline:2px solid var(--accent);' : ''
      ].join('');
      cells += `<div class="jm-cal-day" data-ymd="${ymd}" style="${st}" onclick="jmCalPickDay('${ymd}')">${d}</div>`;
    }
    body.innerHTML = `
<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:8px;font-size:10px;color:var(--text-3);text-align:center;">${jmWd().map((w) => `<div>${w}</div>`).join('')}</div>
<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;">${cells}</div>
<div class="jm-hint" style="margin-top:8px;">${t('jm.cal.month_hint')}</div>`;
    return;
  }
  const startDt = _jmCalView === 'day' ? new Date(_jmCalDate) : jmGetMonday(_jmCalDate);
  const dayOffsets = _jmCalView === 'day'
    ? [((_jmCalDate.getDay() + 6) % 7)]
    : [0, 1, 2, 3, 4, ...(_jmCalShowSat ? [5] : []), ...(_jmCalShowSun ? [6] : [])];
  const daysCount = dayOffsets.length;
  const endDt = new Date(startDt);
  endDt.setDate(endDt.getDate() + (dayOffsets[dayOffsets.length - 1] || 0));
  if (rangeEl) {
    rangeEl.textContent = _jmCalView === 'day'
      ? startDt.toLocaleDateString(jmLocale(), { weekday: 'long', day: '2-digit', month: 'short' })
      : `${startDt.toLocaleDateString(jmLocale(), { day: '2-digit', month: 'short' })} – ${endDt.toLocaleDateString(jmLocale(), { day: '2-digit', month: 'short' })}`;
  }
  let html = `<div style="display:grid;grid-template-columns:52px repeat(${daysCount},1fr);">`;
  html += '<div style="background:var(--bg-3);border-bottom:1px solid var(--border);border-right:1px solid var(--border);padding:8px 4px;"></div>';
  for (let d = 0; d < daysCount; d++) {
    const dt = new Date(startDt);
    dt.setDate(dt.getDate() + dayOffsets[d]);
    const ds = jmFmtDate(dt);
    const isToday = ds === jmFmtDate(today);
    html += `<div style="background:${isToday ? 'rgba(37,99,235,.08)' : 'var(--bg-3)'};border-bottom:1px solid var(--border);border-right:1px solid var(--border);padding:6px 4px;text-align:center;font-size:10px;font-weight:800;color:${isToday ? 'var(--accent)' : 'var(--text-2)'};">
${jmWd()[(dt.getDay() + 6) % 7]}<br><span style="font-size:13px;font-weight:900;">${dt.getDate()}</span></div>`;
  }
  for (let hr = 8; hr <= 20; hr++) {
    const hh = String(hr).padStart(2, '0');
    html += `<div style="height:42px;background:var(--bg-2);border-bottom:1px solid var(--border);border-right:1px solid var(--border);font-size:9px;font-weight:700;color:var(--text-3);text-align:center;padding-top:4px;font-family:var(--mono);">${hh}:00</div>`;
    for (let d = 0; d < daysCount; d++) {
      const dt = new Date(startDt);
      dt.setDate(dt.getDate() + dayOffsets[d]);
      const ymd = jmFmtDate(dt);
      const hrNum = Number(hh);
      const isSel = _jmCalSelections.some((s) => {
        if (s.ymd !== ymd) return false;
        const sHr = Number(String(s.hh || '00:00').slice(0, 2));
        return hrNum >= sHr && hrNum < (sHr + _jmCalSlotHours);
      });
      html += `<div onclick="jmCalPickCell('${ymd}','${hh}:00')" style="height:42px;position:relative;border-bottom:1px solid var(--border);border-right:1px solid var(--border);cursor:pointer;background:${isSel ? 'rgba(37,99,235,.28)' : ''};"></div>`;
    }
  }
  html += '</div>';
  const preview = _jmCalSelections.length
    ? _jmCalSelections
      .slice()
      .sort((a, b) => (a.ymd + a.hh).localeCompare(b.ymd + b.hh))
      .map((s, i) => `${i + 1}) ${s.ymd} ${s.hh.slice(0, 5)}–${String(Math.min(23, Number(s.hh.slice(0, 2)) + _jmCalSlotHours)).padStart(2, '0')}:00`)
      .join(' · ')
    : t('jm.cal.no_pick');
  body.innerHTML = `${html}<div class="jm-hint" style="margin-top:8px;">${t('jm.cal.week_hint')}</div><div class="jm-hint" style="margin-top:6px;"><b>${t('jm.cal.picked')}</b> ${preview}</div>`;
  renderSelectedSlotsEditor();
}

function jmCalPickDay(ymd) {
  _jmCalSelectedYmd = ymd;
  _jmCalDate = new Date(ymd);
  _jmCalYear = _jmCalDate.getFullYear();
  _jmCalMonth = _jmCalDate.getMonth();
  renderJobMarketCalendarGrid();
}

function jmCalPickCell(ymd, startTime) {
  _jmCalSelectedYmd = ymd;
  const hh = startTime.slice(0, 5);
  const key = jmSelectionKey(ymd, hh);
  const idx = _jmCalSelections.findIndex((s) => jmSelectionKey(s.ymd, s.hh) === key);
  if (idx >= 0) _jmCalSelections.splice(idx, 1);
  else _jmCalSelections.push({ ymd, hh });
  jmCalRecomputeFromSelections();
  renderJobMarketCalendarGrid();
}

function jmCalApply() {
  if (!_jmCalSelections.length) {
    toast('Takvimden en az bir slot seçin', 'warn');
    return;
  }
  const t0 = String(document.getElementById('jm-cal-t0')?.value || '').trim();
  const t1 = String(document.getElementById('jm-cal-t1')?.value || '').trim();
  const cnt = Math.max(1, Number(document.getElementById('jm-cal-count')?.value || _jmCalSelections.length || 1));
  if (!t0 || !t1) {
    toast('Başlangıç ve bitiş saati gerekli', 'warn');
    return;
  }
  const sorted = [..._jmCalSelections].sort((a, b) => (a.ymd + a.hh).localeCompare(b.ymd + b.hh));
  const hid = document.getElementById('jm-slot-date');
  const hs = document.getElementById('jm-slot-start');
  const he = document.getElementById('jm-slot-end');
  const q = document.getElementById('jm-quantity');
  if (hid) hid.value = sorted[0].ymd;
  if (hs) hs.value = t0.length === 5 ? `${t0}:00` : t0;
  if (he) he.value = t1.length === 5 ? `${t1}:00` : t1;
  if (q) q.value = String(cnt);
  _jmAppliedSlots = sorted.map((s) => {
    const h = Number(String(s.hh || '10:00').slice(0, 2));
    const endH = Math.min(23, h + _jmCalSlotHours);
    return {
      date: s.ymd,
      start: String(s.hh || '10:00').slice(0, 5),
      end: `${String(endH).padStart(2, '0')}:00`,
    };
  });
  syncJmSlotSummary();
  updateJobPricePreview();
  refreshJobSlotPreview();
  document.getElementById('jm-cal-modal')?.remove();
  toast(currentLang === 'de' ? `Kalender gewählt; ${cnt} Slots ins Formular übernommen` : `Takvim seçildi; ${cnt} slot için forma işlendi`, 'ok');
}

async function geocodePostalCode(country, postalCode) {
  const q = String(postalCode || '').trim();
  if (!q) return null;
  const cc = String(country || '').toLowerCase().includes('alm') || String(country || '').toLowerCase().includes('deutsch') ? 'de' : 'tr';
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=${encodeURIComponent(cc)}&postalcode=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const rows = await res.json();
  const r = rows?.[0];
  if (!r) return null;
  return { lat: Number(r.lat), lng: Number(r.lon) };
}

async function refreshJobRadiusPreview() {
  if (!_jobMap) return;
  const postal = String(document.getElementById('jm-postal-code')?.value || '').trim();
  const country = String(document.getElementById('jm-country')?.value || '').trim();
  const radiusKm = Number(document.getElementById('jm-radius')?.value || 0);
  if (_jobRadiusCircle) { _jobMap.removeLayer(_jobRadiusCircle); _jobRadiusCircle = null; }
  if (_jobRadiusMarker) { _jobMap.removeLayer(_jobRadiusMarker); _jobRadiusMarker = null; }
  if (!postal || radiusKm <= 0) return;
  try {
    const loc = await geocodePostalCode(country, postal);
    if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return;
    _jobRadiusMarker = L.marker([loc.lat, loc.lng]).addTo(_jobMap);
    _jobRadiusCircle = L.circle([loc.lat, loc.lng], { radius: radiusKm * 1000, color: '#16a34a', fillColor: '#16a34a', fillOpacity: 0.12 }).addTo(_jobMap);
    _jobMap.fitBounds(_jobRadiusCircle.getBounds(), { padding: [20, 20] });
  } catch (_) {}
}

function refreshJobMarketMap() {
  const mapEl = document.getElementById('jm-map');
  const pg = document.getElementById('page-jobmarket');
  if (!mapEl || typeof L === 'undefined') return;
  if (!pg?.classList.contains('active')) return;
  mapEl.style.minHeight = '220px';
  mapEl.style.width = '100%';
  mapEl.style.background = 'var(--bg-3)';
  if (!_jobMap) ensureJobMarketMap();
  const fix = () => {
    try {
      _jobMap?.invalidateSize({ animate: false });
    } catch (_) {}
  };
  requestAnimationFrame(fix);
  setTimeout(fix, 80);
  setTimeout(fix, 400);
}

async function runJobMarketAutoWithdrawals() {
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/job_market_run_auto_withdrawals`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: '{}'
    });
    const txt = await res.text();
    if (!res.ok) return;
    const rows = txt ? JSON.parse(txt) : [];
    const row = rows?.[0];
    const w = Number(row?.withdrawn ?? 0);
    if (w > 0) toast(currentLang === 'de' ? `${w} Termininserate automatisch zurückgezogen (kein CRM-Termin)` : `${w} randevu ilanı otomatik geri çekildi (CRM randevusu yok)`, 'ok', 4500);
  } catch (_) {}
}

function refreshJobSlotPreview() {
  const wrap = document.getElementById('jm-slot-preview');
  if (!wrap) return;
  const jobType = String(document.getElementById('jm-type')?.value || '');
  if (jobType !== 'appointment') {
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    return;
  }
  if (_jmAppliedSlots.length) {
    const lines = _jmAppliedSlots.slice(0, 24).map((s, i) => {
      const parts = String(s.date || '').split('-');
      const label = parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : s.date;
      return `${i + 1}. ${label} ${String(s.start || '').slice(0, 5)} – ${String(s.end || '').slice(0, 5)}`;
    });
    if (_jmAppliedSlots.length > 24) lines.push(tReplace('jm.slot.more', { n: _jmAppliedSlots.length - 24 }));
    wrap.style.display = '';
    wrap.innerHTML = `<div style="font-weight:700;margin-bottom:6px;font-size:11px;color:var(--text-2);">${t('jm.slot.to_save')}</div>${lines.map((l) => `<div style="padding:2px 0;">${_jmEsc(l)}</div>`).join('')}`;
    return;
  }
  const date = String(document.getElementById('jm-slot-date')?.value || '').trim();
  const t0 = String(document.getElementById('jm-slot-start')?.value || '').trim();
  const t1 = String(document.getElementById('jm-slot-end')?.value || '').trim();
  const qty = Math.max(1, Number(document.getElementById('jm-quantity')?.value || 1));
  if (!date || !t0 || !t1) {
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    return;
  }
  const t0p = t0.slice(0, 5);
  const t1p = t1.slice(0, 5);
  const toMin = (hhmm) => {
    const [h, m] = String(hhmm || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const fromMin = (total) => {
    const day = Math.floor(total / 1440);
    const mins = ((total % 1440) + 1440) % 1440;
    return { day, label: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}` };
  };
  const dayLabel = (iso, extra) => {
    const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return iso;
    const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + extra));
    return `${String(dt.getUTCDate()).padStart(2, '0')}.${String(dt.getUTCMonth() + 1).padStart(2, '0')}.`;
  };
  const startMin = toMin(t0p);
  let durMin = toMin(t1p) - startMin;
  if (durMin <= 0) durMin = 60;
  const lines = [];
  for (let i = 0; i < Math.min(qty, 24); i++) {
    const a = fromMin(startMin + i * durMin);
    const b = fromMin(startMin + i * durMin + durMin);
    lines.push(`${i + 1}. ${dayLabel(date, a.day)} ${a.label} – ${b.label}`);
  }
  if (qty > 24) lines.push(tReplace('jm.slot.more_preview', { n: qty - 24 }));
  wrap.style.display = '';
  wrap.innerHTML = `<div style="font-weight:700;margin-bottom:6px;font-size:11px;color:var(--text-2);">${t('jm.slot.preview')}</div>${lines.map((l) => `<div style="padding:2px 0;">${_jmEsc(l)}</div>`).join('')}`;
}

function openJobSlotsModal(jobPostId) {
  document.getElementById('jm-slots-modal')?.remove();
  const post = (_jobPosts || []).find((p) => p.id === jobPostId);
  const slots = (_jobPostSlots || []).filter((s) => s.job_post_id === jobPostId).sort((a, b) => new Date(a.slot_start_at) - new Date(b.slot_start_at));
  const title = post?.title || t('jm.slots.title');
  const canManage = post && (post.requester_firm_id === (getActiveFirmId() || currentUser?.firm_id) || mbIsSuperAdmin());
  const rows = slots.length
    ? slots.map((s) => {
      const st = s.status || 'open';
      const a = typeof mbFormatWall === 'function'
        ? mbFormatWall(s.slot_start_at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : new Date(s.slot_start_at).toLocaleString(jmLocale(), { timeZone: 'Europe/Berlin' });
      const b = typeof mbFormatWall === 'function'
        ? mbFormatWall(s.slot_end_at, { hour: '2-digit', minute: '2-digit' })
        : new Date(s.slot_end_at).toLocaleTimeString(jmLocale(), { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
      const stLbl = ({ open: t('jm.slot.st.open'), cancelled: t('jm.slot.st.cancelled') })[st] || st;
      const act = canManage && st === 'open'
        ? `<button class="btn btn-ghost btn-sm" type="button" style="padding:2px 6px;" onclick="editJobSlot('${s.id}')">${t('cal.detail.edit')}</button>
           <button class="btn btn-ghost btn-sm" type="button" style="padding:2px 6px;color:var(--red);border-color:var(--red);" onclick="deleteJobSlot('${s.id}','${jobPostId}')">${t('cal.detail.delete')}</button>`
        : '';
      return `<tr><td style="padding:6px 8px;font-size:12px;">${_jmEsc(a)}</td><td style="padding:6px 8px;font-size:12px;">${_jmEsc(b)}</td><td style="padding:6px 8px;font-size:12px;">${_jmEsc(stLbl)}</td><td style="padding:6px 8px;font-size:12px;">${act}</td></tr>`;
    }).join('')
    : `<tr><td colspan="4" style="padding:12px;font-size:12px;color:var(--text-3);">${t('jm.slots.empty')}</td></tr>`;
  const ov = document.createElement('div');
  ov.id = 'jm-slots-modal';
  ov.className = 'modal-overlay open';
  ov.innerHTML = `<div class="modal" style="max-width:560px;">
<div class="modal-hdr"><div class="modal-title">${_jmEsc(title)}</div><button type="button" class="modal-close" onclick="document.getElementById('jm-slots-modal').remove()">&times;</button></div>
<div style="padding:12px 16px;max-height:62vh;overflow:auto;">
<div class="jm-hint" style="margin-bottom:10px;">${t('jm.slots.hint')}</div>
<table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr style="text-align:left;border-bottom:1px solid var(--border);">
<th style="padding:6px 8px;">${t('cal.when.start')}</th><th style="padding:6px 8px;">${t('jm.slots.end_col')}</th><th style="padding:6px 8px;">${t('cal.detail.status')}</th><th style="padding:6px 8px;">${t('qc.action')}</th>
</tr></thead><tbody>${rows}</tbody></table>
</div>
<div class="modal-footer">
<button type="button" class="btn btn-ghost" onclick="document.getElementById('jm-slots-modal').remove()">${t('cal.detail.close')}</button>
</div>
</div>`;
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}

function openJobRegionModal(jobPostId) {
  const post = (_jobPosts || []).find((p) => p.id === jobPostId);
  if (!post) return;
  const geo = (_jobGeoRules || []).find((g) => g.job_post_id === jobPostId) || {};
  document.getElementById('jm-region-modal')?.remove();
  const ov = document.createElement('div');
  ov.id = 'jm-region-modal';
  ov.className = 'modal-overlay open';
  ov.innerHTML = `<div class="modal" style="max-width:760px;">
<div class="modal-hdr"><div class="modal-title">${t('jm.region.title')}</div><button type="button" class="modal-close" onclick="document.getElementById('jm-region-modal').remove()">&times;</button></div>
<div style="padding:10px 14px;">
  <div style="font-size:12px;color:var(--text-3);margin-bottom:8px;">${_jmEsc(post.country || '')} ${_jmEsc(post.city || '')} ${_jmEsc(post.postal_code || '')} · ${t('jm.region.radius')}: ${Number(geo.radius_km || 0).toFixed(1)} km</div>
  <div id="jm-region-map" style="height:320px;border:1px solid var(--border);border-radius:8px;"></div>
</div>
<div class="modal-footer"><button type="button" class="btn btn-ghost" onclick="document.getElementById('jm-region-modal').remove()">${t('cal.detail.close')}</button></div>
</div>`;
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
  if (typeof L === 'undefined') return;
  const map = L.map('jm-region-map', { scrollWheelZoom: true }).setView([51.1657, 10.4515], 7);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  const place = [post.country, post.postal_code, post.city].filter(Boolean).join(' ');
  geocodePostalCode(post.country, post.postal_code || post.city || '').then((loc) => {
    if (!loc) return;
    L.marker([loc.lat, loc.lng]).addTo(map);
    const rk = Number(geo.radius_km || 0);
    if (rk > 0) {
      const c = L.circle([loc.lat, loc.lng], { radius: rk * 1000, color: '#16a34a', fillColor: '#16a34a', fillOpacity: 0.12 }).addTo(map);
      map.fitBounds(c.getBounds(), { padding: [20, 20] });
    } else {
      map.setView([loc.lat, loc.lng], 11);
    }
  }).catch(() => {});
}

async function deleteJobSlot(slotId, jobPostId) {
  if (!slotId) return;
  if (!(await mbConfirm('Bu açık slot silinsin mi?', 'Slot Sil'))) return;
  try {
    await sb(`job_post_slots?id=eq.${slotId}&status=eq.open`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ status: 'cancelled' }) });
    toast('Slot silindi', 'ok');
    await loadJobPosts();
    openJobSlotsModal(jobPostId);
  } catch (e) {
    toast(t('jm.slot.del_fail'), 'err');
  }
}

async function editJobSlot(slotId) {
  const slot = (_jobPostSlots || []).find((s) => s.id === slotId);
  if (!slot) return;
  const startRaw = new Date(slot.slot_start_at);
  const endRaw = new Date(slot.slot_end_at);
  const newStart = await mbPrompt('Yeni başlangıç (YYYY-MM-DD HH:MM)', `${startRaw.getFullYear()}-${String(startRaw.getMonth() + 1).padStart(2, '0')}-${String(startRaw.getDate()).padStart(2, '0')} ${String(startRaw.getHours()).padStart(2, '0')}:${String(startRaw.getMinutes()).padStart(2, '0')}`, t('jm.slot.edit_title'));
  if (!newStart) return;
  const newEnd = await mbPrompt('Yeni bitiş (YYYY-MM-DD HH:MM)', `${endRaw.getFullYear()}-${String(endRaw.getMonth() + 1).padStart(2, '0')}-${String(endRaw.getDate()).padStart(2, '0')} ${String(endRaw.getHours()).padStart(2, '0')}:${String(endRaw.getMinutes()).padStart(2, '0')}`, t('jm.slot.edit_title'));
  if (!newEnd) return;
  const s = new Date(newStart.replace(' ', 'T'));
  const e = new Date(newEnd.replace(' ', 'T'));
  if (!Number.isFinite(s.getTime()) || !Number.isFinite(e.getTime()) || e <= s) { toast('Tarih/saat geçersiz', 'warn'); return; }
  try {
    await sb(`job_post_slots?id=eq.${slotId}&status=eq.open`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ slot_start_at: s.toISOString(), slot_end_at: e.toISOString() })
    });
    toast('Slot güncellendi', 'ok');
    await loadJobPosts();
  } catch (err) {
    toast('Slot güncellenemedi', 'err');
  }
}

async function getJobPermissions(fid) {
  const firmId = fid || getActiveFirmId() || currentUser?.firm_id;
  if (!firmId) return defaultJobPermissions();
  if (_jobPermissionsCache[firmId]) return _jobPermissionsCache[firmId];
  const rows = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const perms = { ...defaultJobPermissions(), ...(rows?.[0]?.settings?.job_permissions || {}) };
  _jobPermissionsCache[firmId] = perms;
  return perms;
}

async function loadJobPermissionsSettings() {
  const card = document.getElementById('job-permissions-card');
  const list = document.getElementById('job-permissions-list');
  if (!card || !list) return;
  list.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:6px 2px;">${t('ui.loading')}</div>`;
  const role = currentUser?.role || '';
  const canView = mbIsFirmAdmin(role);
  card.style.display = canView ? '' : 'none';
  if (!canView) return;
  const row = document.getElementById('job-permissions-firm-row');
  const sel = document.getElementById('job-permissions-firm-select');
  if (mbIsSuperAdmin(role)) {
    if (row) row.style.display = '';
    if (sel && !sel.options.length) {
      const firms = await sb('firms?select=id,name&order=name.asc').catch(() => []);
      sel.innerHTML = (firms || []).map((f) => `<option value="${f.id}">${_jmEsc(f.name || f.id)}</option>`).join('');
      if (!sel.value) {
        const preferred = _selectedFirmId || currentUser?.firm_id || '';
        if (preferred && [...sel.options].some((o) => o.value === preferred)) sel.value = preferred;
      }
    }
    _jobPermissionsFirmId = sel?.value || currentUser?.firm_id || null;
  } else {
    if (row) row.style.display = 'none';
    _jobPermissionsFirmId = currentUser?.firm_id || null;
  }
  if (!_jobPermissionsFirmId) {
    list.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:6px 2px;">${t('jm.perm.no_firm')}</div>`;
    return;
  }
  const perms = await getJobPermissions(_jobPermissionsFirmId);
  list.innerHTML = JOB_PERMISSION_DEFS.map((d) => `<label style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:var(--bg-3);border-radius:8px;font-size:12px;cursor:pointer;">
<input type="checkbox" data-jp-key="${d.key}" ${perms[d.key] !== false ? 'checked' : ''} style="width:15px;height:15px;">
<span>${t(d.label)}</span>
</label>`).join('');
}

async function onJobPermissionsFirmChange() {
  _jobPermissionsFirmId = document.getElementById('job-permissions-firm-select')?.value || null;
  await loadJobPermissionsSettings();
}

async function saveJobPermissionsSettings() {
  const fid = _jobPermissionsFirmId || currentUser?.firm_id;
  if (!fid) return;
  const perms = { ...defaultJobPermissions() };
  document.querySelectorAll('[data-jp-key]').forEach((el) => {
    perms[el.getAttribute('data-jp-key')] = !!el.checked;
  });
  try {
    const rows = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    const old = rows?.[0]?.settings || {};
    await sb(`firms?id=eq.${fid}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ settings: { ...old, job_permissions: perms } })
    });
    _jobPermissionsCache[fid] = perms;
    toast('İş platformu izinleri kaydedildi', 'ok');
    if (typeof logAuditEvent === 'function') await logAuditEvent('job_permissions_updated', 'firm', fid, { perms });
  } catch (e) {
    toast('İzinler kaydedilemedi', 'err');
  }
}

async function loadJobMarketPage() {
  const list = document.getElementById('job-market-list');
  if (!list) return;
  if (!_jmCanManage()) {
    list.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:10px;">${t('jm.page.no_perm')}</div>`;
    return;
  }
  if (typeof isFeatureEnabledForCurrentFirm === 'function') {
    const enabled = await isFeatureEnabledForCurrentFirm('job_market_enabled');
    if (!enabled) {
      list.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:10px;">${t('jm.page.disabled')}</div>`;
      return;
    }
  }
  await bindJobOwnerFirmSelector();
  await applyJobFormDefaultsFromFirm();
  renderFirmSelector('job-market-firm-selector', loadJobMarketPage);
  ensureJobMarketMap();
  onJobTypeChange();
  refreshJobSlotPreview();
  await applyJobPermissionUi();
  await refreshWalletInfo();
  await fillJobCampaignSelect();
  await loadJobPosts();
  setTimeout(refreshJobMarketMap, 60);
  setTimeout(refreshJobMarketMap, 400);
}

async function applyJobPermissionUi() {
  const perms = await getJobPermissions();
  const publishBtn = document.querySelector('#page-jobmarket button[onclick="createJobPost()"]');
  if (publishBtn) publishBtn.disabled = !perms.can_publish_job;
}

async function bindJobOwnerFirmSelector() {
  const row = document.getElementById('jm-owner-firm-row');
  const sel = document.getElementById('jm-owner-firm');
  if (!row || !sel) return;
  const isSuper = mbIsSuperAdmin();
  row.style.display = isSuper ? '' : 'none';
  if (!isSuper) return;
  if (sel.options.length) return;
  const firms = await sb('firms?is_active=eq.true&select=id,name&order=name.asc').catch(() => []);
  sel.innerHTML = (firms || []).map((f) => `<option value="${f.id}">${_jmEsc(f.name || f.id)}</option>`).join('');
  if (!sel.value && currentUser?.firm_id) sel.value = currentUser.firm_id;
  sel.onchange = () => {
    refreshWalletInfo(sel.value);
    applyJobFormDefaultsFromFirm();
  };
}

async function fillJobCampaignSelect() {
  const sel = document.getElementById('jm-campaign');
  if (!sel) return;
  const prev = sel.value;
  const fid = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
  let rows = Array.isArray(campaigns) ? campaigns : [];
  if (!rows.length && fid) {
    rows = await sb(`campaigns?select=id,name&firm_id=eq.${fid}&order=name.asc&limit=200`).catch(() => []) || [];
  }
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  window._jmCampNames = window._jmCampNames || {};
  (rows || []).forEach((c) => { if (c?.id) window._jmCampNames[c.id] = c.name || ''; });
  sel.innerHTML = `<option value="">${de ? 'Kampagne wählen' : 'Kampanya seçin'}</option>` +
    (rows || []).map((c) => `<option value="${_jmEsc(c.id)}">${_jmEsc(c.name || '')}</option>`).join('');
  if (prev) sel.value = prev;
  sel.onchange = () => { onJobCampaignPicked(); };
}

async function loadJobPosts() {
  const list = document.getElementById('job-market-list');
  if (!list) return;
  const fid = getActiveFirmId() || currentUser?.firm_id;
  if (!fid) {
    list.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:10px;">${t('ui.select_firm_first')}</div>`;
    return;
  }
  list.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:10px;">${typeof t === 'function' ? t('ui.loading') : 'Yükleniyor...'}</div>`;
  try {
    void runJobMarketAutoWithdrawals();
    const posts = await sb(`job_posts?order=created_at.desc&limit=80`);
    if (!posts) throw new Error(t('jm.list.fetch_fail'));
    const ids = (posts || []).map((p) => p.id).filter((id) => typeof isValidUUID !== 'function' || isValidUUID(id));
    const inList = ids.join(',');
    const [workers, subs, slots, geoRules, applications] = ids.length
      ? await Promise.all([
        sb(`job_post_workers?select=id,job_post_id,worker_firm_id,status&job_post_id=in.(${inList})`).catch(() => []),
        (typeof mbFetchAll === 'function'
          ? mbFetchAll(`job_submissions?select=id,job_post_id,worker_firm_id,status,created_at,appointment_id&job_post_id=in.(${inList})`, { fresh: true })
          : sb(`job_submissions?select=id,job_post_id,worker_firm_id,status,created_at,appointment_id&job_post_id=in.(${inList})&order=id.asc`)
        ).catch(() => []),
        sb(`job_post_slots?select=id,job_post_id,status,slot_start_at,slot_end_at&job_post_id=in.(${inList})&order=slot_start_at.asc&limit=400`).catch(() => []),
        sb(`job_post_geo_rules?select=job_post_id,radius_km,polygon_geojson&job_post_id=in.(${inList})&limit=200`).catch(() => []),
        (typeof mbFetchAll === 'function'
          ? mbFetchAll(`job_applications?select=id,job_post_id,applicant_firm_id,applicant_user_id,staff_count,requested_units,solo,status,campaign_id,note&job_post_id=in.(${inList})`, { fresh: true })
          : sb(`job_applications?select=id,job_post_id,applicant_firm_id,staff_count,requested_units,solo,status,campaign_id,note&job_post_id=in.(${inList})`)
        ).catch(() => []),
      ])
      : [[], [], [], [], []];
    _jobPosts = posts || [];
    _jobPostWorkers = workers || [];
    _jobPostSubs = subs || [];
    _jobPostSlots = slots || [];
    _jobGeoRules = geoRules || [];
    _jobApplications = applications || [];
    _jobFirmStats = buildJobFirmStats(_jobPostSubs);
    void jmFinishEndedSlotJobs();
    renderJobPostList();
    if (typeof loadJobMarketKpi === 'function') loadJobMarketKpi();
  } catch (e) {
    list.innerHTML = `<div style="font-size:12px;color:var(--red);padding:10px;">${t('jm.list.load_fail')} ${_jmEsc(e.message || e)}</div>`;
  }
}

function buildJobFirmStats(subs) {
  const st = {};
  (subs || []).forEach((s) => {
    const fid = s.worker_firm_id;
    if (!fid) return;
    if (!st[fid]) st[fid] = { approved: 0, rejected: 0, total: 0 };
    st[fid].total++;
    if (s.status === 'approved') st[fid].approved++;
    if (s.status === 'rejected') st[fid].rejected++;
  });
  return st;
}

function calcJobMatchScore(post, viewerFirmId) {
  const scoreBase = 50;
  const byCountry = post.country ? 10 : 0;
  const byCity = post.city ? 10 : 0;
  const stats = _jobFirmStats[viewerFirmId] || { approved: 0, rejected: 0, total: 0 };
  const quality = stats.total ? Math.round((stats.approved / stats.total) * 30) : 10;
  return Math.max(0, Math.min(100, scoreBase + byCountry + byCity + quality - (stats.rejected * 2)));
}

function renderJobMarketSummary() {
  const el = document.getElementById('job-market-summary');
  if (!el) return;
  const de = (typeof currentLang !== 'undefined' && currentLang === 'de');
  const posts = _jobPosts || [];
  const open = posts.filter((p) => ['published', 'in_progress'].includes(p.status)).length;
  const apps = (_jobPostSubs || []).length;
  const slots = (_jobPostSlots || []).length;
  const byCur = {};
  posts.forEach((p) => {
    const c = String(p.currency || 'EUR').toUpperCase();
    byCur[c] = (byCur[c] || 0) + Number(p.budget || 0);
  });
  const mix = Object.keys(byCur).length
    ? Object.entries(byCur).map(([c, v]) => (typeof formatMoney === 'function' ? formatMoney(v, c) : `${Number(v).toFixed(2)} ${c}`)).join(' · ')
    : '—';
  const cells = [
    [de ? 'Offene Inserate' : 'Açık ilan', String(open)],
    [de ? 'Lieferungen' : 'Teslim', String(apps)],
    [de ? 'Slots an Inseraten' : 'İlana bağlı slot', String(slots)],
    [de ? 'Budget' : 'Bütçe', mix],
  ];
  el.innerHTML = cells.map(([lbl, val], i) => `<div class="jm-sum-card"${i === 2 ? ` title="${_jmEsc(de ? 'Mit Inseraten verknüpfte Kalender-Slots. Kann von der Plätze-Zahl im Inserat abweichen.' : 'İlanlara bağlı takvim slotları. İlandaki adet sayısından farklı olabilir.')}"` : ''}><div class="jm-sum-lbl">${_jmEsc(lbl)}</div><div class="jm-sum-val">${_jmEsc(val)}</div></div>`).join('');
}

function renderJobPostList() {
  const list = document.getElementById('job-market-list');
  if (!list) return;
  renderJobMarketSummary();
  const q = String(document.getElementById('jm-search')?.value || '').trim().toLowerCase();
  const fid = getActiveFirmId() || currentUser?.firm_id;
   let items = (_jobPosts || []).filter((p) => {
    if (!p?.id) return false;
    if (!q) return true;
    const cat = _jmAppointmentCategoryLabelFromRequirements(p.requirements);
    return `${p.title || ''} ${p.city || ''} ${p.postal_code || ''} ${p.country || ''} ${cat}`.toLowerCase().includes(q);
  });
  if (_jobCapacityFilter) items = items.filter((p) => jmWorkMeta(p).cap === _jobCapacityFilter);
  if (_jobListTab === 'active') items = items.filter((p) => ['published', 'in_progress'].includes(p.status));
  if (_jobListTab === 'pending_qc') items = items.filter((p) => p.status === 'pending_qc');
  if (_jobListTab === 'completed') items = items.filter((p) => p.status === 'completed');
  if (_jobListTab === 'cancelled') items = items.filter((p) => p.status === 'cancelled');
  if (_jobListTab === 'rejected') {
    const rejectedJobIds = new Set(_jobPostSubs.filter((s) => s.status === 'rejected').map((s) => s.job_post_id));
    items = items.filter((p) => rejectedJobIds.has(p.id));
  }
  if (_jobPreset === 'today') {
    const d = typeof mbBusinessToday === 'function' ? mbBusinessToday() : jmBerlinYmd(new Date().toISOString());
    items = items.filter((p) => jmBerlinYmd(p.created_at) === d);
  } else if (_jobPreset === 'this_week') {
    const now = new Date();
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    items = items.filter((p) => (new Date(p.created_at || 0)).getTime() >= start.getTime());
  } else if (_jobPreset === 'high_budget') {
    items = items.filter((p) => Number(p.budget || 0) >= 500);
  }
  if (!items.length) {
    const de = (typeof currentLang !== 'undefined' && currentLang === 'de');
    list.innerHTML = `<div class="jm-empty">${de ? 'In dieser Ansicht keine Inserate.' : 'Bu görünüm için ilan yok.'}</div>`;
    syncJobMarketFilterUi();
    return;
  }
  list.innerHTML = items.map((p) => {
    const deCard = typeof currentLang !== 'undefined' && currentLang === 'de';
    const meta = jmWorkMeta(p);
    const money = (n) => (typeof formatMoney === 'function' ? formatMoney(Number(n || 0), p.currency || 'EUR') : `${Number(n || 0).toFixed(2)} ${p.currency || 'EUR'}`);
    const workers = _jobPostWorkers.filter((w) => w.job_post_id === p.id && ['working', 'submitted'].includes(w.status));
    const isOwner = p.requester_firm_id === fid;
    const myWorker = _jobPostWorkers.find((w) => w.job_post_id === p.id && w.worker_firm_id === fid);
    const mySubs = _jobPostSubs.filter((s) => s.job_post_id === p.id && s.worker_firm_id === fid);
    const slots = _jobPostSlots.filter((s) => s.job_post_id === p.id);
    const geoKm = (_jobGeoRules.find((g) => g.job_post_id === p.id) || {}).radius_km;
    const postSubs = _jobPostSubs.filter((s) => s.job_post_id === p.id);
    const approvedN = postSubs.filter((s) => s.status === 'approved').length;
    const pendingN = postSubs.filter((s) => s.status === 'qc_pending' || s.status === 'submitted').length;
    const qty = Math.max(1, Number(p.quantity || slots.length || 1));
    const openUnits = Math.max(0, qty - approvedN - pendingN);
    const pct = Math.max(0, Math.min(100, Math.round((approvedN / qty) * 100)));
    const apptCat = p.job_type === 'appointment' ? _jmAppointmentCategoryLabelFromRequirements(p.requirements) : '';
    const deadline = p.deadline_at ? (typeof mbFormatWall === 'function' ? mbFormatWall(p.deadline_at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : new Date(p.deadline_at).toLocaleString('tr-TR', { timeZone: 'Europe/Berlin' })) : '—';
    const rdMs = p.retraction_deadline_at ? new Date(p.retraction_deadline_at).getTime() : 0;
    const deadlinePassed = !p.retraction_deadline_at || !!(rdMs && Date.now() >= rdMs);
    const hasApptLinkBlock = p.job_type === 'appointment' && p.status !== 'pending_qc' && postSubs.some((s) => s.appointment_id && ['submitted', 'qc_pending'].includes(s.status));
    const autoPath = p.status === 'pending_qc' || (p.job_type === 'appointment' && !hasApptLinkBlock);
    const canManagePost = isOwner || mbIsSuperAdmin();
    const canWithdrawUi = canManagePost && openUnits > 0 && ['published', 'in_progress', 'pending_qc'].includes(p.status) && (autoPath || deadlinePassed) && !hasApptLinkBlock;
    const payLabel = p.qc_mode === 'required'
      ? (deCard ? 'Zahlung nach QC' : 'Ödeme onayda')
      : (deCard ? 'Zahlung bei Lieferung' : 'Ödeme teslimde');
    const statusLabel = ({
      published: deCard ? 'Offen' : 'Yayında',
      in_progress: deCard ? 'Läuft' : 'Sürüyor',
      pending_qc: deCard ? 'QC ausstehend' : 'QC bekliyor',
      completed: deCard ? 'Abgeschlossen' : 'Tamamlandı',
      cancelled: deCard ? 'Geschlossen' : 'Kapandı',
    })[p.status] || p.status || (deCard ? 'Offen' : 'Yayında');
    const reservedN = jmHeldUnits(p.id);
    const applyOpen = Math.max(0, qty - reservedN);
    const capWord = meta.cap === 'calendar' ? (deCard ? 'Kalender' : 'Takvim') : (deCard ? 'Stück' : 'Adet');
    const fillLbl = deCard
      ? `${approvedN}/${qty} freigegeben · ${reservedN} vergeben · ${applyOpen} offen`
      : `${approvedN}/${qty} onaylı · ${reservedN} ayrıldı · ${applyOpen} başvuruya açık`;
    const camp = p.campaign_id && (window._jmCampNames || {})[p.campaign_id];
    const closeLbl = approvedN > 0 ? (deCard ? 'Rest schließen' : 'Kalanı kapat') : (deCard ? 'Zurückziehen' : 'İlanı geri çek');
    const place = [p.postal_code, p.city].filter(Boolean).join(' ') || (deCard ? 'PLZ fehlt' : 'PLZ yok');
    const km = geoKm != null && geoKm !== '' ? `${Number(geoKm)} km` : '';
    return `<article class="jm-card" onclick="openJobDetail('${p.id}')">
<div class="jm-card-main">
<div class="jm-card-krow">
<span class="jm-kicker">${_jmEsc(meta.label || capWord)}</span>
<span class="jm-status jm-status-${_jmEsc(p.status || 'published')}">${_jmEsc(statusLabel)}</span>
</div>
<h3 class="jm-card-title">${_jmEsc(p.title || (deCard ? 'Auftrag' : 'İş ilanı'))}</h3>
<div class="jm-card-meta">${_jmEsc(place)}${km ? ` · ${_jmEsc(km)}` : ''}${meta.cap === 'calendar' ? (deCard ? ' · Kalender' : ' · Takvim') : ''}${camp ? ` · ${_jmEsc(camp)}` : ''}</div>
<div class="jm-meter" aria-hidden="true"><div class="jm-meter-bar" style="width:${pct}%"></div></div>
<div class="jm-meter-lbl"><span>${_jmEsc(fillLbl)}</span><span>${_jmEsc(payLabel)}</span></div>
</div>
<div class="jm-card-side">
<div class="jm-price">${money(p.unit_price || p.budget)}</div>
<div class="jm-price-sub">${deCard ? 'pro Einheit' : 'birim ücret'} · ${qty} ${deCard ? 'Plätze' : 'yer'}</div>
<button type="button" class="btn btn-primary btn-sm" onclick="event.stopPropagation();openJobDetail('${p.id}')">${deCard ? 'Ansehen' : 'İncele'}</button>
${canWithdrawUi ? `<button type="button" class="btn btn-ghost btn-sm jm-withdraw" onclick="event.stopPropagation();withdrawJobPost('${p.id}')">${closeLbl}</button>` : ''}
</div>
</article>`;
  }).join('');
  syncJobMarketFilterUi();
}

async function createJobPost() {
  const perms = await getJobPermissions();
  if (!perms.can_publish_job) { toast('İlan yayınlama yetkiniz yok', 'err'); return; }
  const ownerFirmId = mbIsSuperAdmin()
    ? (document.getElementById('jm-owner-firm')?.value || currentUser?.firm_id)
    : (getActiveFirmId() || currentUser?.firm_id);
  const title = String(document.getElementById('jm-title')?.value || '').trim();
  const description = String(document.getElementById('jm-description')?.value || '').trim();
  const capacity = String(document.getElementById('jm-capacity')?.value || 'calendar');
  const workType = String(document.getElementById('jm-work-type')?.value || 'custom');
  const customLabel = String(document.getElementById('jm-work-custom')?.value || '').trim();
  const workOpt = document.querySelector(`#jm-work-type option[value="${workType}"]`);
  const workLabel = workType === 'custom' ? customLabel : String(workOpt?.textContent || workType).trim();
  let jobType = String(document.getElementById('jm-type')?.value || 'lead').trim();
  if (capacity === 'calendar') jobType = 'appointment';
  else if (jobType === 'appointment') jobType = 'lead';
  const unitPrice = Number(document.getElementById('jm-unit-price')?.value || 0);
  let quantity = Number(document.getElementById('jm-quantity')?.value || 1);
  const explicitSlots = [];
  let budget = Math.round(unitPrice * quantity * 100) / 100;
  const qcMode = 'required';
  const currency = String(document.getElementById('jm-currency')?.value || 'EUR').trim().toUpperCase();
  const apptCat = String(document.getElementById('jm-appt-category')?.value || '').trim();
  const city = String(document.getElementById('jm-city')?.value || '').trim();
  const postalCode = String(document.getElementById('jm-postal-code')?.value || '').trim();
  const radiusKm = Number(document.getElementById('jm-radius')?.value || 0);
  const shareQueue = !!document.getElementById('jm-share-queue')?.checked;
  if (workType === 'custom' && !customLabel) {
    toast(t('jm.form.need_type'), 'warn');
    return;
  }
  const campEarly = String(document.getElementById('jm-campaign')?.value || '').trim();
  if (!campEarly) {
    toast(t('jm.form.need_camp'), 'warn');
    return;
  }
  let offeredIds = [];
  if (capacity === 'calendar') {
    if (!_jmCampOpenSlots.length) await jmLoadCampaignOpenSlots(campEarly);
    offeredIds = _jmCampOpenSlots.map((slot) => slot.id).filter((id) => _jmPickedSlotIds.has(id));
    if (!offeredIds.length) {
      toast(t('jm.form.need_slot'), 'warn');
      return;
    }
    quantity = offeredIds.length;
    budget = Math.round(unitPrice * quantity * 100) / 100;
    const qEl = document.getElementById('jm-quantity');
    if (qEl) qEl.value = String(quantity);
  }
  if (!title || unitPrice <= 0 || quantity <= 0) {
    toast('Başlık, işlem başı ücret ve adet zorunlu', 'warn');
    return;
  }
  const plz = String(document.getElementById('jm-postal-code')?.value || '').replace(/\D/g, '');
  const placeName = String(document.getElementById('jm-city')?.value || '').trim();
  if (!/^\d{5}$/.test(plz) || !placeName) {
    toast(t('jm.form.need_plz'), 'warn');
    return;
  }
  const questions = jmSelectedQuestions();
  const requirementLines = [
    `JM_WORK_TYPE:${workType}`,
    `JM_WORK_LABEL:${workLabel.replace(/\n/g, ' ')}`,
    `JM_CAPACITY:${capacity}`,
    `JM_QUESTIONS:${questions.join('|').replace(/\n/g, ' ')}`,
    `JM_SHARE_QUEUE:${shareQueue ? '1' : '0'}`,
  ];
  if (offeredIds.length) requirementLines.push(`JM_OFFERED_SLOTS:${offeredIds.join(',')}`);
  if (workType !== 'custom') requirementLines.push(`JM_APPOINTMENT_CATEGORY:${workType}`);
  else if (apptCat) requirementLines.push(`JM_APPOINTMENT_CATEGORY:${apptCat}`);
  const requirementsPayload = `${requirementLines.join('\n')}\n${description}`;
  const wallet = await getFirmWallet(ownerFirmId);
  if (budget > wallet.available) {
    toast('Toplam ücret kullanılabilir bakiyeyi aşıyor', 'err');
    return;
  }
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/create_job_post`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({
        p_title: title,
        p_description: description,
        p_job_type: jobType,
        p_budget: budget,
        p_unit_price: unitPrice,
        p_quantity: quantity,
        p_currency: currency,
        p_requester_firm_id: ownerFirmId,
        p_country: 'Deutschland',
        p_city: placeName,
        p_postal_code: plz,
        p_radius_km: Number.isFinite(radiusKm) ? radiusKm : null,
        p_polygon_geojson: null,
        p_requirements: requirementsPayload || null,
        p_deadline_at: null,
        p_qc_mode: 'required',
        p_slot_date: null,
        p_slot_start: null,
        p_slot_end: null,
        p_retraction_deadline_at: null,
        p_slots: explicitSlots.length ? explicitSlots : null
      })
    });
    const raw = await res.text();
    if (!res.ok) throw new Error(raw.slice(0, 180));
    let created = null;
    try { created = JSON.parse(raw); } catch (e) { created = null; }
    const jobId = (Array.isArray(created) ? created[0] : created)?.job_post_id;
    const campId = String(document.getElementById('jm-campaign')?.value || '').trim();
    if (jobId) {
      const patch = {
        capacity_mode: capacity,
        work_type: workType,
        work_type_label: workLabel,
        campaign_id: campId,
        qc_mode: 'required',
        share_queue: shareQueue,
        offered_slot_ids: offeredIds
      };
      await sb(`job_posts?id=eq.${jobId}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify(patch) }).catch(() => {});
      if (workType === 'custom' && ownerFirmId) await rememberCustomWorkType(ownerFirmId, workLabel);
    }
    if (typeof logAuditEvent === 'function') await logAuditEvent('job_post_created', 'job_post', title, { budget, unit_price: unitPrice, quantity, currency, qc_mode: qcMode, owner_firm_id: ownerFirmId, campaign_id: campId || null });
    toast('İlan yayınlandı', 'ok');
    closeJobCompose();
    ['jm-title','jm-description','jm-city','jm-postal-code','jm-radius'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    _jmAppliedSlots = [];
    _jmCalSelections = [];
    _jmPickedSlotIds = new Set();
    const shareEl = document.getElementById('jm-share-queue');
    if (shareEl) shareEl.checked = false;
    clearJobPolygon();
    syncJmSlotSummary();
    refreshJobSlotPreview();
    await refreshWalletInfo();
    await loadJobPosts();
  } catch (e) {
    toast('İlan açılamadı: ' + (e.message || ''), 'err');
  }
}

async function withdrawJobPost(jobPostId) {
  if (!jobPostId) return;
  if (!(await mbConfirm(t('jm.withdraw.confirm')))) return;
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/withdraw_job_post`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_job_post_id: jobPostId })
    });
    const txt = await res.text();
    let rows;
    try {
      rows = txt ? JSON.parse(txt) : [];
    } catch (_) {
      rows = [];
    }
    if (!res.ok) throw new Error(txt || res.statusText);
    const row = rows?.[0];
    if (!row?.ok) {
      const msg = String(row?.message || '');
      const friendly = {
        not_authenticated: t('jm.withdraw.err.auth'),
        not_allowed: t('jm.withdraw.err.not_allowed'),
        job_not_found: t('jm.withdraw.err.not_found'),
        job_not_withdrawable: t('jm.withdraw.err.not_withdrawable'),
        retraction_not_yet_allowed: t('jm.withdraw.err.too_early'),
        job_has_approved_submission: t('jm.withdraw.err.approved'),
        appointment_already_linked: t('jm.withdraw.err.linked')
      };
      toast(friendly[msg] || msg || t('jm.withdraw.fail'), 'warn');
      return;
    }
    toast('İlan geri çekildi', 'ok');
    await refreshWalletInfo();
    await loadJobPosts();
  } catch (e) {
    toast('Geri çekme başarısız: ' + (e.message || ''), 'err');
  }
}

function onJobTypeChange() {
  const t = String(document.getElementById('jm-type')?.value || 'custom');
  const slotWrap = document.getElementById('jm-slot-wrap');
  const apptWrap = document.getElementById('jm-appt-wrap');
  const calSec = document.getElementById('jm-calendar-section');
  if (calSec) calSec.style.display = t === 'appointment' ? '' : 'none';
  if (slotWrap) slotWrap.style.display = t === 'appointment' ? '' : 'none';
  if (apptWrap) apptWrap.style.display = 'none';
  updateJobPricePreview();
  if (t === 'appointment') syncJmSlotSummary();
  refreshJobSlotPreview();
  ensureJobMarketMap();
  refreshJobMarketMap();
  refreshJobRadiusPreview();
}

function onJobQuantityInput() {
  const q = Number(document.getElementById('jm-quantity')?.value || 1);
  if (_jmAppliedSlots.length && q !== _jmAppliedSlots.length) _jmAppliedSlots = [];
  updateJobPricePreview();
  refreshJobSlotPreview();
  syncJmSlotSummary();
}

function jmTypeLabel(type) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const map = {
    appointment: de ? 'Termin' : 'Randevu',
    lead: 'Lead',
    field_task: de ? 'Außendienst' : 'Saha işi',
    call_capacity: de ? 'Anrufkapazität' : 'Çağrı kapasitesi',
    custom: de ? 'Sonstiges' : 'Diğer',
  };
  return map[type] || type || (de ? 'Sonstiges' : 'Diğer');
}

function jmBerlinYmd(iso) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  } catch (_) {
    return String(iso || '').slice(0, 10);
  }
}

function updateJobPricePreview() {
  const unitPrice = Number(document.getElementById('jm-unit-price')?.value || 0);
  const qty = _jmPickedSlotIds.size || Number(document.getElementById('jm-quantity')?.value || 0);
  const total = Math.max(0, Math.round(unitPrice * qty * 100) / 100);
  const cur = String(document.getElementById('jm-currency')?.value || 'EUR').toUpperCase();
  const totalLabel = (typeof formatMoney === 'function') ? formatMoney(total, cur) : `${total.toFixed(2)} ${cur}`;
  const el = document.getElementById('jm-price-preview');
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  if (el) {
    el.textContent = qty
      ? (de ? `Höchstbetrag ${totalLabel} · ${qty} Slots` : `Maksimum ödeme ${totalLabel} · ${qty} slot`)
      : (de ? 'Höchstbetrag erscheint nach den Slots.' : 'Maksimum ödeme, seçilen ve oluşturulan slot sayısına göre çıkar.');
  }
}

function ensureJobMarketMap() {
  const mapEl = document.getElementById('jm-map');
  if (!mapEl || typeof L === 'undefined') return;
  if (!_jobMap) {
    _jobMap = L.map(mapEl, { scrollWheelZoom: true }).setView([51.1657, 10.4515], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(_jobMap);
    _jobMap.on('click', (ev) => {
      _jobPolygonPoints.push([Number(ev.latlng.lng), Number(ev.latlng.lat)]);
      drawJobPolygon();
    });
    if (typeof ResizeObserver !== 'undefined' && !mapEl._jmResizeObs) {
      mapEl._jmResizeObs = new ResizeObserver(() => {
        try {
          _jobMap?.invalidateSize({ animate: false });
        } catch (_) {}
      });
      mapEl._jmResizeObs.observe(mapEl);
    }
  }
  const fix = () => {
    try {
      _jobMap?.invalidateSize({ animate: false });
    } catch (_) {}
  };
  requestAnimationFrame(() => {
    fix();
    setTimeout(fix, 120);
    setTimeout(fix, 450);
  });
  refreshJobRadiusPreview();
}

function drawJobPolygon() {
  if (!_jobMap) return;
  if (_jobPolygonLayer) _jobMap.removeLayer(_jobPolygonLayer);
  _jobVertexMarkers.forEach((m) => _jobMap.removeLayer(m));
  _jobVertexMarkers = [];
  const latLngs = _jobPolygonPoints.map((p) => [p[1], p[0]]);
  if (latLngs.length >= 2) {
    const closed = _jobPolygonPoints.length >= 3 && _jobPolygonPoints[0][0] === _jobPolygonPoints[_jobPolygonPoints.length - 1][0] && _jobPolygonPoints[0][1] === _jobPolygonPoints[_jobPolygonPoints.length - 1][1];
    _jobPolygonLayer = (closed ? L.polygon(latLngs, { color: '#2563eb', fillOpacity: 0.1 }) : L.polyline(latLngs, { color: '#2563eb' })).addTo(_jobMap);
  }
  _jobPolygonPoints.forEach((p, i) => {
    const isLastDuplicate = i === _jobPolygonPoints.length - 1 && _jobPolygonPoints.length >= 2 && p[0] === _jobPolygonPoints[0][0] && p[1] === _jobPolygonPoints[0][1];
    if (isLastDuplicate) return;
    const marker = L.circleMarker([p[1], p[0]], { radius: 5, color: '#0ea5e9', fillColor: '#0ea5e9', fillOpacity: 0.8, draggable: true });
    marker.addTo(_jobMap);
    marker.on('mousedown', () => {
      if (!_jobMap?.dragging) return;
      _jobMap.dragging.disable();
    });
    marker.on('mouseup', () => _jobMap?.dragging?.enable());
    marker.on('mousemove', (ev) => {
      if (!(ev.originalEvent?.buttons & 1)) return;
      const latlng = ev.latlng || marker.getLatLng();
      _jobPolygonPoints[i] = [Number(latlng.lng), Number(latlng.lat)];
      if (_jobPolygonPoints.length >= 2 && _jobPolygonPoints[0][0] === _jobPolygonPoints[_jobPolygonPoints.length - 1][0] && _jobPolygonPoints[0][1] === _jobPolygonPoints[_jobPolygonPoints.length - 1][1]) {
        _jobPolygonPoints[_jobPolygonPoints.length - 1] = [..._jobPolygonPoints[0]];
      }
      drawJobPolygon();
    });
    _jobVertexMarkers.push(marker);
  });
  const polyEl = document.getElementById('jm-polygon');
  if (polyEl) {
    polyEl.value = JSON.stringify({
      type: 'Polygon',
      coordinates: [_jobPolygonPoints.length >= 3 ? [..._jobPolygonPoints, _jobPolygonPoints[0]] : _jobPolygonPoints]
    });
  }
}

function closeJobPolygon() {
  if (_jobPolygonPoints.length >= 3 && !(_jobPolygonPoints[0][0] === _jobPolygonPoints[_jobPolygonPoints.length - 1][0] && _jobPolygonPoints[0][1] === _jobPolygonPoints[_jobPolygonPoints.length - 1][1])) {
    _jobPolygonPoints = [..._jobPolygonPoints, [..._jobPolygonPoints[0]]];
    drawJobPolygon();
  }
}

function undoJobPolygonPoint() {
  if (!_jobPolygonPoints.length) return;
  const closed = _jobPolygonPoints.length >= 2 && _jobPolygonPoints[0][0] === _jobPolygonPoints[_jobPolygonPoints.length - 1][0] && _jobPolygonPoints[0][1] === _jobPolygonPoints[_jobPolygonPoints.length - 1][1];
  if (closed) _jobPolygonPoints.pop();
  _jobPolygonPoints.pop();
  drawJobPolygon();
}

function clearJobPolygon() {
  _jobPolygonPoints = [];
  if (_jobMap && _jobPolygonLayer) {
    _jobMap.removeLayer(_jobPolygonLayer);
    _jobPolygonLayer = null;
  }
  _jobVertexMarkers.forEach((m) => _jobMap?.removeLayer(m));
  _jobVertexMarkers = [];
  const polyEl = document.getElementById('jm-polygon');
  if (polyEl) polyEl.value = '';
}

async function joinJobPost(jobPostId) {
  const perms = await getJobPermissions();
  if (!perms.can_join_job) { toast('Bu işe katılma yetkiniz yok', 'err'); return; }
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/join_job_post`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_job_post_id: jobPostId })
    });
    if (!res.ok) throw new Error(await res.text());
    toast('İşe çalışma kaydınız alındı', 'ok');
    await loadJobPosts();
  } catch (e) {
    toast('Katılım başarısız: ' + (e.message || ''), 'err');
  }
}

function _jmFlightFor(jobPostId) {
  if (!_jmSubmitByJob[jobPostId]) {
    _jmSubmitByJob[jobPostId] = {
      key: `${currentUser?.id || 'u'}-${jobPostId}-${Date.now()}`,
      busy: false
    };
  }
  return _jmSubmitByJob[jobPostId];
}

async function openJobSubmissionModal(jobPostId) {
  const flight = _jmSubmitByJob[jobPostId];
  const deEarly = typeof currentLang !== 'undefined' && currentLang === 'de';
  if (flight?.busy) {
    toast(deEarly ? 'Lieferung wird gesendet' : 'Teslim gönderiliyor', 'warn');
    return;
  }
  document.getElementById('jm-submit-modal')?.remove();
  const post = (_jobPosts || []).find((p) => p.id === jobPostId);
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const fid = currentUser?.firm_id;
  let apptOpts = `<option value="">${de ? 'Kein Termin' : 'Randevu bağlama'}</option>`;
  if (fid) {
    const rows = await sb(`appointments?select=id,nachname,telefonnummer,termin_tarih,termin_zaman&firm_id=eq.${fid}&order=termin_tarih.desc&limit=40`).catch(() => []);
    (rows || []).forEach((a) => {
      const who = [a.nachname, a.telefonnummer].filter(Boolean).join(' · ') || a.id;
      const when = [a.termin_tarih, a.termin_zaman].filter(Boolean).join(' ');
      apptOpts += `<option value="${_jmEsc(a.id)}">${_jmEsc(who)}${when ? ` · ${_jmEsc(when)}` : ''}</option>`;
    });
  }
  _jmFlightFor(jobPostId);
  const type = post?.job_type || 'custom';
  const ov = document.createElement('div');
  ov.id = 'jm-submit-modal';
  ov.className = 'modal-overlay open';
  ov.innerHTML = `<div class="modal" style="max-width:520px;">
<div class="modal-hdr"><div class="modal-title">${de ? 'Lieferung' : 'Teslim Gir'}</div><button class="modal-close" onclick="document.getElementById('jm-submit-modal').remove()">✕</button></div>
<div style="padding:14px 20px;display:flex;flex-direction:column;gap:8px;">
<div class="jm-hint" style="margin:0;">${de ? 'Notiz reicht. Termin ist optional.' : 'Not yeterli. Randevu bağlamak isteğe bağlı.'}</div>
<select class="form-input" id="jm-submit-type">
<option value="appointment">${jmTypeLabel('appointment')}</option>
<option value="lead">${jmTypeLabel('lead')}</option>
<option value="field_task">${jmTypeLabel('field_task')}</option>
<option value="call_capacity">${jmTypeLabel('call_capacity')}</option>
<option value="custom">${jmTypeLabel('custom')}</option>
</select>
<label class="form-label" style="font-size:11px;margin:0;">${de ? 'Termin (optional)' : 'Randevu (opsiyonel)'}</label>
<select class="form-input" id="jm-submit-appointment">${apptOpts}</select>
<textarea class="form-input" id="jm-submit-note" rows="4" placeholder="${de ? 'Was wurde geliefert?' : 'Ne teslim edildi?'}"></textarea>
</div>
<div class="modal-footer">
<button class="btn btn-ghost" onclick="document.getElementById('jm-submit-modal').remove()">${de ? 'Abbrechen' : 'Vazgeç'}</button>
<button class="btn btn-primary" id="jm-submit-send" onclick="submitJobSubmission('${jobPostId}')">${de ? 'Senden' : 'Teslim Gönder'}</button>
</div>
</div>`;
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
  const typeEl = document.getElementById('jm-submit-type');
  if (typeEl) typeEl.value = type;
}

async function submitJobSubmission(jobPostId) {
  const flight = _jmFlightFor(jobPostId);
  if (flight.busy) return;
  const perms = await getJobPermissions();
  if (!perms.can_submit_job) { toast(t('jm.submit.no_perm'), 'err'); return; }
  const type = String(document.getElementById('jm-submit-type')?.value || 'custom').trim();
  const appointmentId = String(document.getElementById('jm-submit-appointment')?.value || '').trim() || null;
  const note = String(document.getElementById('jm-submit-note')?.value || '').trim();
  if (!note && !appointmentId) {
    toast(typeof currentLang !== 'undefined' && currentLang === 'de' ? 'Notiz oder Termin nötig' : 'Not veya randevu gerekli', 'warn');
    return;
  }
  const payload = note ? { note } : {};
  const sendBtn = document.getElementById('jm-submit-send');
  const idempotencyKey = flight.key;
  flight.busy = true;
  if (sendBtn) sendBtn.disabled = true;
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/submit_job_submission`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({
        p_job_post_id: jobPostId,
        p_submission_type: type,
        p_payload: payload,
        p_appointment_id: appointmentId,
        p_field_task_id: null,
        p_idempotency_key: idempotencyKey
      })
    });
    if (!res.ok) throw new Error(await res.text());
    delete _jmSubmitByJob[jobPostId];
    document.getElementById('jm-submit-modal')?.remove();
    toast('Teslim başarıyla gönderildi', 'ok');
    try {
      await loadJobPosts();
      if (typeof loadJobMarketQcQueue === 'function') await loadJobMarketQcQueue();
    } catch (e) {
      toast(typeof currentLang !== 'undefined' && currentLang === 'de' ? 'Gespeichert, Liste nicht aktualisiert' : 'Teslim kaydedildi, liste yenilenemedi', 'warn');
    }
  } catch (e) {
    flight.busy = false;
    if (sendBtn) sendBtn.disabled = false;
    toast('Teslim gönderilemedi: ' + (e.message || ''), 'err');
  }
}

async function rememberCustomWorkType(firmId, label) {
  const name = String(label || '').trim();
  if (!firmId || !name) return;
  const rows = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const old = rows?.[0]?.settings || {};
  const list = Array.isArray(old.job_work_types) ? old.job_work_types.slice() : [];
  if (list.some((item) => String(item).toLowerCase() === name.toLowerCase())) return;
  list.push(name);
  await sb(`firms?id=eq.${firmId}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ settings: { ...old, job_work_types: list.slice(-40) } })
  }).catch(() => {});
}

async function jmEnsureFirmNames(ids) {
  const missing = [...new Set((ids || []).filter(Boolean))].filter((id) => !_jmFirmNames[id]);
  if (!missing.length) return;
  const rows = await sb(`firms?select=id,name&id=in.(${missing.join(',')})`).catch(() => []);
  (rows || []).forEach((firm) => { _jmFirmNames[firm.id] = firm.name || firm.id; });
}

function jmApplicationStatusLabel(status, de) {
  const map = {
    pending: de ? 'In Prüfung' : 'İnceleniyor',
    accepted: de ? 'Angenommen' : 'Kabul edildi',
    rejected: de ? 'Abgelehnt' : 'Reddedildi',
    withdrawn: de ? 'Zurückgezogen' : 'Geri çekildi',
  };
  return map[status] || status;
}

async function openJobDetail(jobPostId) {
  const post = (_jobPosts || []).find((row) => row.id === jobPostId);
  if (!post) return;
  document.getElementById('jm-detail-modal')?.remove();
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const fid = currentUser?.firm_id;
  const meta = jmWorkMeta(post);
  const geoKm = (_jobGeoRules.find((g) => g.job_post_id === post.id) || {}).radius_km;
  const qty = Math.max(1, Number(post.quantity || 1));
  const reserved = jmHeldUnits(post.id);
  const applyOpen = Math.max(0, qty - reserved);
  const money = (n) => (typeof formatMoney === 'function' ? formatMoney(Number(n || 0), post.currency || 'EUR') : `${Number(n || 0).toFixed(2)}`);
  const isOwner = post.requester_firm_id === (getActiveFirmId() || fid);
  const mine = jmMyApplication(post.id);
  const apps = (_jobApplications || []).filter((row) => row.job_post_id === post.id);
  await jmEnsureFirmNames(apps.map((row) => row.applicant_firm_id));
  const capText = meta.cap === 'calendar'
    ? (de ? 'Kontingent = freie Kalenderplätze. Nur diese Slots können gefüllt werden.' : 'Kontenjan, takvimde açılan boş slotlardır. Yalnız bu slotlar doldurulur.')
    : (de ? 'Kontingent ist eine Stückzahl. Kein Kalender.' : 'Kontenjan bir sayıdır. Takvim yoktur.');
  let action = '';
  if (!isOwner && ['published', 'in_progress', 'pending_qc'].includes(post.status)) {
    if (!mine || mine.status === 'rejected' || mine.status === 'withdrawn') {
      action = `<div class="jm-apply">
<div class="jm-kicker">${de ? 'Bewerbung' : 'Başvuru'}</div>
<label class="jm-check"><input type="checkbox" id="jm-apply-solo" onchange="onApplyModeChange()"> ${de ? 'Ich arbeite allein' : 'Tek başıma çalışacağım'}</label>
<div id="jm-apply-staff-wrap">
<label class="form-label">${de ? 'Anzahl Mitarbeiter' : 'Personel sayısı'}</label>
<input class="form-input" id="jm-apply-staff" type="number" min="1" value="1">
</div>
<label class="form-label">${de ? 'Übernommene Plätze' : 'Üstleneceğim yer'}</label>
<input class="form-input" id="jm-apply-units" type="number" min="1" max="${applyOpen}" value="${Math.max(1, Math.min(applyOpen || 1, 1))}">
<div class="jm-hint">${de ? 'Offen für neue Bewerbungen' : 'Yeni başvuruya açık yer'}: ${applyOpen}</div>
<textarea class="form-input" id="jm-apply-note" rows="2" placeholder="${de ? 'Kurze Notiz' : 'Kısa not'}"></textarea>
<button class="btn btn-primary btn-sm" type="button" onclick="applyJobPost('${post.id}')">${de ? 'Bewerben' : 'Başvur'}</button>
</div>`;
    } else if (mine.status === 'pending') {
      action = `<div class="jm-apply"><div class="jm-note">${de ? 'Bewerbung wird geprüft' : 'Başvurunuz inceleniyor'} · ${mine.requested_units} ${de ? 'Plätze' : 'yer'}${mine.solo ? '' : ` · ${mine.staff_count} ${de ? 'Personen' : 'personel'}`}</div></div>`;
    } else if (mine.status === 'accepted') {
      const used = (_jobPostSubs || []).filter((row) => row.job_post_id === post.id && row.worker_firm_id === fid && ['approved', 'qc_pending', 'submitted'].includes(row.status)).length;
      const room = Math.max(0, Number(mine.requested_units || 0) - used);
      let camp = '';
      if (!mine.solo && !post.campaign_id) {
        const options = (Array.isArray(campaigns) ? campaigns : []).map((row) => `<option value="${_jmEsc(row.id)}">${_jmEsc(row.name || '')}</option>`).join('');
        camp = `<label class="form-label">${de ? 'Kampagne für das Team' : 'Ekibin göreceği kampanya'}</label>
<select class="form-input" id="jm-bind-campaign"><option value="">${de ? 'Kampagne wählen' : 'Kampanya seçin'}</option>${options}</select>
<button class="btn btn-ghost btn-sm" type="button" onclick="bindJobCampaign('${mine.id}')">${de ? 'Kampagne verbinden' : 'Kampanyayı bağla'}</button>
<div class="jm-hint">${de ? 'Hat das Inserat keine Kampagne, wählt der annehmende Admin sie hier. Danach sehen alle dieselbe Kampagne.' : 'İlanda kampanya yoksa kabul eden admin buradan seçer. Sonra herkes aynı kampanyayı görür.'}</div>`;
      } else if (post.campaign_id) {
        camp = `<div class="jm-hint">${de ? 'Kampagne des Inserats. Nur Personal und Tempo, sonst ändert sich nichts.' : 'İş ilanı kampanyası. Yalnız personel ve hız. Başka bir şey değişmez.'} ${_jmEsc((window._jmCampNames || {})[post.campaign_id] || '')}</div>
<button class="btn btn-ghost btn-sm" type="button" onclick="jmOpenJobCampaign('${post.campaign_id}')">${de ? 'Kampagne öffnen' : 'Kampanyaya git'}</button>
<div class="jm-kicker">${de ? 'QC-Aufnahme' : 'Kalite kaydı'}</div>
<div id="jm-detail-recs" class="jm-slot-checks"><span class="jm-hint">${de ? 'Aufnahme wird geladen' : 'Kayıt yükleniyor'}</span></div>`;
      }
      action = `<div class="jm-apply">
<div class="jm-note">${de ? 'Angenommen' : 'Kabul edildi'} · ${used}/${mine.requested_units}</div>
${camp}
${room > 0 ? `<button class="btn btn-primary btn-sm" type="button" onclick="document.getElementById('jm-detail-modal')?.remove();openJobSubmissionModal('${post.id}')">${de ? 'Liefern' : 'Teslim gir'}</button>` : `<div class="jm-hint">${de ? 'Ihr Kontingent ist voll.' : 'Kontenjanınız doldu.'}</div>`}
</div>`;
    }
  }
  const appList = isOwner ? `<div class="jm-apply"><div class="jm-kicker">${de ? 'Bewerbungen' : 'Başvurular'}</div>${apps.length ? apps.map((row) => `<div class="jm-app-row">
<div><b>${_jmEsc(_jmFirmNames[row.applicant_firm_id] || (de ? 'Firma' : 'Firma'))}</b>
<div class="jm-hint" style="margin:0;">${row.solo ? (de ? 'Einzeln' : 'Tek çalışan') : `${row.staff_count} ${de ? 'Personen' : 'personel'}`} · ${row.requested_units} ${de ? 'Plätze' : 'yer'} · ${jmApplicationStatusLabel(row.status, de)}</div>
${row.note ? `<div class="jm-card-sub">${_jmEsc(row.note)}</div>` : ''}</div>
${row.status === 'pending' && ['published', 'in_progress', 'pending_qc'].includes(post.status) ? `<div class="jm-card-actions">
<button class="btn btn-ghost btn-sm" type="button" onclick="reviewJobApplication('${row.id}', false)">${de ? 'Ablehnen' : 'Reddet'}</button>
<button class="btn btn-primary btn-sm" type="button" onclick="reviewJobApplication('${row.id}', true)">${de ? 'Annehmen' : 'Kabul et'}</button>
</div>` : ''}
</div>`).join('') : `<div class="jm-hint">${de ? 'Noch keine Bewerbung.' : 'Henüz başvuru yok.'}</div>`}</div>` : '';
  const ov = document.createElement('div');
  ov.id = 'jm-detail-modal';
  ov.className = 'modal-overlay open';
  ov.innerHTML = `<div class="modal jm-detail" role="dialog">
<div class="modal-hdr"><div class="modal-title">${_jmEsc(post.title || '')}</div><button class="modal-close" type="button" onclick="document.getElementById('jm-detail-modal')?.remove()">✕</button></div>
<div class="jm-detail-body">
<div class="jm-kicker">${_jmEsc(meta.label || (meta.cap === 'calendar' ? (de ? 'Termin' : 'Randevu') : (de ? 'Stück' : 'Adet')))}</div>
<div class="jm-payline"><b>${money(post.unit_price || post.budget)}</b><span>${de ? 'pro Einheit' : 'birim'} · ${money(post.budget)} ${de ? 'gesamt' : 'toplam'}</span></div>
<p class="jm-hint">${_jmEsc(capText)}</p>
<p class="jm-card-sub">${_jmEsc([post.postal_code, post.city].filter(Boolean).join(' ') || 'PLZ')} · Deutschland${geoKm != null && geoKm !== '' ? ` · ${Number(geoKm)} km` : ''}</p>
${meta.cap === 'calendar' ? `<div class="jm-kicker">${de ? 'Freie Termine' : 'Açık randevular'}</div><div id="jm-detail-slots" class="jm-slot-chips"><span class="jm-hint">${post.campaign_id ? (de ? 'Kalender wird geladen' : 'Kampanya takvimi yükleniyor') : (de ? 'Kein Kampagnenkalender' : 'Kampanya takvimi bağlı değil')}</span></div>` : ''}
${jmBriefFromPost(post).length ? `<div class="jm-kicker">${de ? 'Fragen' : 'Sorulacaklar'}</div><ul class="jm-questions">${jmBriefFromPost(post).map((q) => `<li>${_jmEsc(q)}</li>`).join('')}</ul>` : ''}
${post.description ? `<p class="jm-rules">${_jmEsc(post.description)}</p>` : ''}
<div class="jm-meter"><div class="jm-meter-bar" style="width:${Math.max(0, Math.min(100, Math.round(((qty - applyOpen) / qty) * 100)))}%"></div></div>
<div class="jm-meter-lbl"><span>${reserved}/${qty} ${de ? 'vergeben' : 'ayrıldı'}</span><span>${applyOpen} ${de ? 'offen' : 'açık'}</span></div>
${action}
${appList}
</div>
</div>`;
  ov.onclick = (event) => { if (event.target === ov) ov.remove(); };
  document.body.appendChild(ov);
  if (meta.cap === 'calendar' && post.campaign_id) {
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const rows = await sb(`takvim_slots?campaign_id=eq.${post.campaign_id}&appointment_id=is.null&tarih=gte.${iso}&select=id,tarih,baslangic_saat,bitis_saat,gun_kapali&order=tarih.asc,baslangic_saat.asc&limit=80`).catch(() => []);
    const offered = jmOfferedSlotIds(post);
    const open = (rows || []).filter((slot) => !slot.gun_kapali && (!offered || offered.includes(slot.id)));
    const host = document.getElementById('jm-detail-slots');
    if (host) {
      host.innerHTML = open.length
        ? open.slice(0, 16).map((slot) => `<span class="jm-slot-chip">${_jmEsc(slot.tarih)} ${String(slot.baslangic_saat || '').slice(0, 5)}</span>`).join('')
        : `<span class="jm-hint">${de ? 'Keine freien Termine.' : 'Açık slot yok.'}</span>`;
    }
    if (mine?.status === 'accepted' && !isOwner) jmPaintJobRecordings(post);
  }
}

async function applyJobPost(jobPostId) {
  const solo = !!document.getElementById('jm-apply-solo')?.checked;
  const staff = solo ? 1 : Number(document.getElementById('jm-apply-staff')?.value || 1);
  const units = Number(document.getElementById('jm-apply-units')?.value || 0);
  const note = String(document.getElementById('jm-apply-note')?.value || '').trim();
  if (units <= 0) { toast(t('jm.apply.need_units'), 'warn'); return; }
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/apply_job_post`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({
        p_job_post_id: jobPostId,
        p_requested_units: units,
        p_staff_count: staff,
        p_solo: solo,
        p_note: note || null
      })
    });
    if (!res.ok) throw new Error(await res.text());
    toast(t('jm.apply.sent'), 'ok');
    document.getElementById('jm-detail-modal')?.remove();
    await loadJobPosts();
  } catch (e) {
    toast(t('jm.apply.send_fail') + ' ' + (e.message || ''), 'err');
  }
}

async function reviewJobApplication(applicationId, accept) {
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/review_job_application`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_application_id: applicationId, p_accept: !!accept, p_note: null })
    });
    if (!res.ok) throw new Error(await res.text());
    toast(accept ? t('jm.apply.accepted') : t('jm.apply.rejected'), 'ok');
    document.getElementById('jm-detail-modal')?.remove();
    await loadJobPosts();
  } catch (e) {
    toast(t('jm.apply.update_fail') + ' ' + (e.message || ''), 'err');
  }
}

async function bindJobCampaign(applicationId) {
  const campaignId = String(document.getElementById('jm-bind-campaign')?.value || '').trim();
  if (!campaignId) { toast('Kampanya seçin', 'warn'); return; }
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/bind_job_campaign`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_application_id: applicationId, p_campaign_id: campaignId })
    });
    if (!res.ok) throw new Error(await res.text());
    toast(t('jm.camp.bound'), 'ok');
    document.getElementById('jm-detail-modal')?.remove();
    await loadJobPosts();
  } catch (e) {
    toast(t('jm.camp.bind_fail') + ' ' + (e.message || ''), 'err');
  }
}

function setJobListTab(tab) {
  _jobListTab = tab;
  syncJobMarketFilterUi();
  renderJobPostList();
}

function setJobPreset(preset) {
  _jobPreset = preset || '';
  syncJobMarketFilterUi();
  renderJobPostList();
}

async function loadJobMarketKpi() {
  const wrap = document.getElementById('dash-job-market-kpi');
  if (!wrap) return;
  const canView = mbIsFirmAdmin();
  if (!canView) { wrap.style.display = 'none'; return; }
  if (window._mbJobKpiBusy) return;
  if (wrap.dataset.kpiReady === '1' && Date.now() - (window._mbJobKpiAt || 0) < 20000) return;
  window._mbJobKpiBusy = true;
  const jobs = await sb(`job_posts?select=id,status,created_at,first_submission_at,retraction_deadline_at&order=created_at.desc&limit=400`).catch(() => []);
  if (!jobs?.length) {
    window._mbJobKpiBusy = false;
    wrap.style.display = 'none';
    return;
  }
  wrap.style.display = '';
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
  set('kpi-job-published', (jobs || []).filter((x) => ['published', 'in_progress'].includes(x.status)).length);
  set('kpi-job-qc', (jobs || []).filter((x) => x.status === 'pending_qc').length);
  set('kpi-job-done', (jobs || []).filter((x) => x.status === 'completed').length);
  const subs = await sb(`job_submissions?select=status,created_at,reviewed_at,job_post_id&order=created_at.desc&limit=800`).catch(() => []);
  const rejected = (subs || []).filter((s) => s.status === 'rejected').length;
  const reviewed = (subs || []).filter((s) => ['approved', 'rejected'].includes(s.status)).length;
  const rejectRate = reviewed ? ((rejected / reviewed) * 100).toFixed(1) : '0.0';
  const closeCandidates = (jobs || []).filter((j) => j.status === 'completed' && j.created_at && j.first_submission_at);
  let avgClose = 0;
  if (closeCandidates.length) {
    avgClose = Math.round(closeCandidates.reduce((acc, j) => acc + ((new Date(j.first_submission_at).getTime() - new Date(j.created_at).getTime()) / 60000), 0) / closeCandidates.length);
  }
  if (!document.getElementById('kpi-job-advanced')) {
    const el = document.createElement('div');
    el.id = 'kpi-job-advanced';
    el.style.cssText = 'margin-top:6px;font-size:11px;color:var(--text-3);';
    wrap.appendChild(el);
  }
  const adv = document.getElementById('kpi-job-advanced');
  const isTr = typeof currentLang === 'undefined' || currentLang !== 'de';
  if (adv) adv.textContent = isTr
    ? `Red oranı: %${rejectRate} · Ortalama kapanış: ${avgClose} dk`
    : `Ablehnungsquote: ${rejectRate}% · Ø Abschluss: ${avgClose} Min.`;
  const nowMs = Date.now();
  const retractable = (jobs || []).filter((j) => {
    if (!['published', 'in_progress', 'pending_qc'].includes(j.status)) return false;
    if (j.status === 'pending_qc') return true;
    if (j.job_type === 'appointment' && j.retraction_deadline_at && new Date(j.retraction_deadline_at).getTime() <= nowMs) return true;
    if (j.retraction_deadline_at && new Date(j.retraction_deadline_at).getTime() <= nowMs) return true;
    return false;
  }).length;
  const seriesElId = 'kpi-job-retract-hint';
  if (!document.getElementById(seriesElId)) {
    const t = document.createElement('div');
    t.id = seriesElId;
    t.style.cssText = 'margin-top:6px;font-size:11px;color:var(--text-3);';
    wrap.appendChild(t);
  }
  const tEl = document.getElementById(seriesElId);
  if (tEl) tEl.textContent = isTr
    ? `Geri çekmeye uygun (tahmini): ${retractable} · Otomatik kural + tarih`
    : `Rückzug möglich (geschätzt): ${retractable} · Automatik + Datum`;
  wrap.dataset.kpiReady = '1';
  window._mbJobKpiAt = Date.now();
  window._mbJobKpiBusy = false;
}

function exportJobPolygon() {
  const text = document.getElementById('jm-polygon')?.value || '';
  if (!text.trim()) { toast(t('jm.polygon.none'), 'warn'); return; }
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `job-polygon-${Date.now()}.geojson`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function importJobPolygon(fileInput) {
  const file = fileInput?.files?.[0];
  if (!file) return;
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const geo = JSON.parse(String(fr.result || '{}'));
      const coords = geo?.coordinates?.[0] || [];
      _jobPolygonPoints = coords.map((p) => [Number(p[0]), Number(p[1])]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
      drawJobPolygon();
      toast('Polygon içe aktarıldı', 'ok');
    } catch (e) {
      toast('GeoJSON geçersiz', 'err');
    }
  };
  fr.readAsText(file);
  fileInput.value = '';
}

function jmOfferedSlotIds(post) {
  if (Array.isArray(post?.offered_slot_ids) && post.offered_slot_ids.length) return post.offered_slot_ids.map(String);
  const match = String(post?.requirements || '').match(/^JM_OFFERED_SLOTS:([^\n]+)/m);
  if (!match) return null;
  const ids = match[1].split(',').map((id) => id.trim()).filter(Boolean);
  return ids.length ? ids : null;
}

function jmSharesQueue(post) {
  if (typeof post?.share_queue === 'boolean') return post.share_queue;
  return /^JM_SHARE_QUEUE:1/m.test(String(post?.requirements || ''));
}

function jmIsGuestCampaign(camp) {
  if (!camp?._jobListing) return false;
  if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) return false;
  return String(camp.firm_id || '') !== String(currentUser?.firm_id || '');
}

async function jmPaintJobRecordings(post) {
  const host = document.getElementById('jm-detail-recs');
  if (!host || !post?.campaign_id) return;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const rows = await sb(`call_logs?campaign_id=eq.${post.campaign_id}&recording_url=not.is.null&select=id,recording_url,duration_sec,started_at,phone&order=started_at.desc&limit=6`).catch(() => []);
  if (!rows?.length) {
    host.innerHTML = `<span class="jm-hint">${de ? 'Die QC-Aufnahme erscheint hier, sobald der Termin-Anruf eine Datei hat.' : 'Kalite kaydı, randevuyu koyduğun çağrıda dosya olunca burada çalar.'}</span>`;
    return;
  }
  host.innerHTML = rows.map((log) => (
    typeof mbRecPlayerHtml === 'function'
      ? mbRecPlayerHtml(log.id, log.recording_url, log.duration_sec || 0, { phone: log.phone || '', at: log.started_at || '' })
      : `<audio controls src="${_jmEsc(log.recording_url)}"></audio>`
  )).join('');
}

async function jmOpenJobCampaign(campaignId) {
  document.getElementById('jm-detail-modal')?.remove();
  if (typeof navigate === 'function') navigate('campaigns');
  if (typeof loadCampaigns === 'function') await loadCampaigns({ force: true });
  else await jmAttachJobCampaigns();
  if (typeof openCampDetail === 'function') openCampDetail(campaignId);
}

async function jmAttachJobCampaigns() {
  const fid = currentUser?.firm_id;
  if (!fid || !Array.isArray(campaigns)) return;
  const apps = await sb(`job_applications?applicant_firm_id=eq.${fid}&status=eq.accepted&select=job_post_id,job_posts(id,title,campaign_id,share_queue,status,requirements)&limit=40`).catch(() => []);
  const posts = (apps || []).map((row) => row.job_posts).filter((post) => post?.campaign_id && ['published', 'in_progress', 'pending_qc'].includes(post.status));
  if (!posts.length) return;
  const ids = [...new Set(posts.map((post) => post.campaign_id))];
  const campSelect = 'id,name,status,dial_speed,firm_id,settings,description,queues(id,name,status,total_contacts,dialed_count),agent_campaigns(id,agent_id,campaign_id)';
  const rows = await sb(`campaigns?id=in.(${ids.join(',')})&select=${campSelect}`, { timeoutMs: 15000 }).catch(() => []);
  window._jmLocalSpeed = window._jmLocalSpeed || {};
  window._jmPausedQueues = window._jmPausedQueues || {};
  const prefs = await sb(`job_campaign_prefs?firm_id=eq.${fid}&campaign_id=in.(${ids.join(',')})&select=campaign_id,dial_speed,paused_queue_ids`).catch(() => []);
  (prefs || []).forEach((pref) => {
    if (pref.dial_speed) window._jmLocalSpeed[pref.campaign_id] = pref.dial_speed;
    window._jmPausedQueues[pref.campaign_id] = pref.paused_queue_ids || [];
  });
  (rows || []).forEach((row) => {
    const post = posts.find((item) => item.campaign_id === row.id);
    const share = post ? jmSharesQueue(post) : false;
    const guest = String(row.firm_id || '') !== String(fid);
    row._jobListing = guest;
    row._shareQueue = share;
    row._jobTitle = post?.title || '';
    if (guest && !share) row.queues = [];
    if (guest && window._jmLocalSpeed[row.id]) row.dial_speed = window._jmLocalSpeed[row.id];
    const existing = campaigns.find((camp) => camp.id === row.id);
    if (existing) {
      existing._jobListing = guest;
      existing._shareQueue = share;
      existing._jobTitle = row._jobTitle;
      if (guest && !share) existing.queues = [];
      if (guest && window._jmLocalSpeed[row.id]) existing.dial_speed = window._jmLocalSpeed[row.id];
      if (guest && share && !(existing.queues || []).length) existing.queues = row.queues || [];
    } else campaigns.push(row);
  });
  if (typeof renderCampGrid === 'function') renderCampGrid();
}

function jmApplyJobCampaignLock(camp) {
  const root = document.getElementById('camp-detail');
  if (!root) return;
  let bar = document.getElementById('jm-camp-lock-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'jm-camp-lock-bar';
    bar.className = 'jm-lock-bar';
    root.prepend(bar);
  }
  const locked = jmIsGuestCampaign(camp);
  root.classList.toggle('jm-camp-locked', locked);
  bar.style.display = locked ? '' : 'none';
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  bar.textContent = locked
    ? (de
      ? 'Auftragskampagne. Nur Personal und Tempo. Die Kampagne selbst ändert sich nicht.'
      : 'İş ilanı kampanyası. Yalnız personel atarsın ve hızı kendin için ayarlarsın. Kampanya değişmez.')
    : '';
}

async function jmSaveLocalPref(campaignId, patch) {
  const firmId = currentUser?.firm_id;
  if (!firmId || !campaignId) return;
  const paused = window._jmPausedQueues?.[campaignId] || [];
  const speed = window._jmLocalSpeed?.[campaignId] || null;
  const body = {
    firm_id: firmId,
    campaign_id: campaignId,
    dial_speed: patch.dial_speed ?? speed,
    paused_queue_ids: patch.paused_queue_ids || paused
  };
  await sb('job_campaign_prefs?on_conflict=firm_id,campaign_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: JSON.stringify(body)
  });
}

async function jmSaveLocalSpeed(campaignId, speed) {
  const n = mbClampDialSpeed(speed);
  window._jmLocalSpeed = window._jmLocalSpeed || {};
  window._jmLocalSpeed[campaignId] = n;
  const camp = (campaigns || []).find((row) => row.id === campaignId);
  if (camp) camp.dial_speed = n;
  if (typeof mbApplyDialSpeed === 'function') mbApplyDialSpeed(campaignId, n);
  await jmSaveLocalPref(campaignId, { dial_speed: n });
  toast(typeof campT === 'function' ? campT('camp.speed.saved', 'Hız {v} olarak kaydedildi').replace('{v}', String(n)) : `Hız ${n}`, 'ok');
}

async function jmGuestPersonnel(camp, userId, on) {
  if (!camp || !userId) return;
  const firmId = currentUser?.firm_id;
  try {
    if (on) {
      await sb('agent_campaigns', {
        method: 'POST',
        prefer: 'return=minimal',
        body: JSON.stringify({ agent_id: userId, campaign_id: camp.id, firm_id: firmId })
      });
    } else {
      await sb(`agent_campaigns?agent_id=eq.${userId}&campaign_id=eq.${camp.id}&firm_id=eq.${firmId}`, { method: 'DELETE', prefer: 'return=minimal' });
    }
    camp.agent_campaigns = camp.agent_campaigns || [];
    if (on) camp.agent_campaigns.push({ agent_id: userId, campaign_id: camp.id, firm_id: firmId });
    else camp.agent_campaigns = camp.agent_campaigns.filter((row) => String(row.agent_id) !== String(userId));
    toast(t('jm.staff.saved'), 'ok');
  } catch (e) {
    toast(e.message || t('jm.staff.save_fail'), 'err');
    if (typeof loadCampPersonnel === 'function') loadCampPersonnel();
  }
}

async function jmToggleLocalQueue(campaignId, queueId) {
  window._jmPausedQueues = window._jmPausedQueues || {};
  const current = (window._jmPausedQueues[campaignId] || []).map(String);
  const id = String(queueId);
  const next = current.includes(id) ? current.filter((item) => item !== id) : current.concat(id);
  window._jmPausedQueues[campaignId] = next;
  await jmSaveLocalPref(campaignId, { paused_queue_ids: next });
  const camp = (campaigns || []).find((row) => row.id === campaignId);
  if (camp && typeof renderCampQueues === 'function') renderCampQueues(camp);
  toast(current.includes(id) ? t('jm.queue.on') : t('jm.queue.off'), 'ok');
}
