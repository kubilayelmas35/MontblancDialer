// Takvim slot işlemleri — appointments.js ile aynı kapsam
const TAKVIM_APPT_COL = {
  name: 'nachname',
  phone: 'telefonnummer',
  phone2: 'telefon2',
  address: 'strasse',
  plz: 'plz',
  city: 'ortschaft',
  hausart: 'hausart',
  baujahr: 'baujahr',
  qm: 'qm',
  heizung: 'heizung',
  alter_der_heizung: 'alter_der_heizung',
  verbrauch_pro_jahr: 'verbrauch_pro_jahr',
  personen: 'personen',
  interesse_an_pv: 'interesse_an_pv',
};

const TAKVIM_BOOK_ID = {
  name: 'tf-name',
  phone: 'tf-tel',
  phone2: 'tf-tel2',
  address: 'tf-str',
  plz: 'tf-plz',
  city: 'tf-ort',
  hausart: 'tf-hausart',
  baujahr: 'tf-bj',
  qm: 'tf-qm',
  heizung: 'tf-hz',
  alter_der_heizung: 'tf-ah',
  verbrauch_pro_jahr: 'tf-vj',
  personen: 'tf-pe',
  interesse_an_pv: 'tf-pv',
};

function takvimEsc(v) {
  return typeof escapeHtml === 'function' ? escapeHtml(v) : String(v ?? '');
}

async function takvimEnsureCamp(apptOrId) {
  let camp = takvimCampOf(apptOrId);
  const id = typeof apptOrId === 'string'
    ? apptOrId
    : (apptOrId?.campaign_id || (typeof takvimCampId !== 'undefined' ? takvimCampId : '') || (typeof selectedCampId !== 'undefined' ? selectedCampId : ''));
  if (!id || typeof sb !== 'function') return camp;
  try {
    const rows = await sb(`campaigns?id=eq.${id}&select=id,name,field_config,settings,firm_id&limit=1`);
    if (rows?.[0]) {
      if (typeof takvimMergeCamps === 'function') takvimMergeCamps(rows);
      camp = takvimCampOf(id) || rows[0];
    }
  } catch (e) {}
  return camp;
}

function takvimCampOf(apptOrId) {
  const id = typeof apptOrId === 'string'
    ? apptOrId
    : (apptOrId?.campaign_id || (typeof takvimCampId !== 'undefined' ? takvimCampId : '') || (typeof selectedCampId !== 'undefined' ? selectedCampId : ''));
  return (typeof campaigns !== 'undefined' ? campaigns : []).find((c) => c.id === id) || null;
}

function takvimFormEkObject(appt) {
  const raw = appt?.form_ek;
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) { return {}; }
  }
  return typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function takvimLayout(camp) {
  const fc = typeof mbParseFieldConfig === 'function' ? mbParseFieldConfig(camp) : {};
  const cards = (typeof mbMergeCampFields === 'function' ? mbMergeCampFields(fc) : []).filter((f) => f.show && f.key !== 'notes');
  let forms = [];
  try {
    forms = typeof dialerTerminFields === 'function' ? dialerTerminFields(camp) : [];
  } catch (e) { forms = []; }
  return { cards, forms };
}

function takvimNoteFallback(note, forms) {
  const map = {};
  const lines = String(note || '').split('\n');
  (forms || []).forEach((f) => {
    if (TAKVIM_APPT_COL[f.key]) return;
    const label = String(f.l || f.label || '').trim();
    if (!label) return;
    const hit = lines.find((line) => line.startsWith(`${label}: `));
    if (hit) map[f.key] = hit.slice(label.length + 2).trim();
  });
  return map;
}

function takvimYesNo(v) {
  if (v === true || v === 'true' || v === 'Evet' || v === 'evet' || v === 'Ja') return typeof t === 'function' ? t('ui.yes') : 'Evet';
  if (v === false || v === 'false' || v === 'Hayır' || v === 'hayır' || v === 'Nein') return typeof t === 'function' ? t('ui.no') : 'Hayır';
  return v == null ? '' : String(v);
}

function takvimFieldRaw(appt, contact, key, forms) {
  const col = TAKVIM_APPT_COL[key];
  if (appt && col && appt[col] != null && appt[col] !== '') return appt[col];
  const ek = takvimFormEkObject(appt);
  if (ek[key] != null && ek[key] !== '') return ek[key];
  if (key === 'attempt') return contact?.attempt_count ?? '';
  if (key === 'name') {
    if (appt?.nachname) return appt.nachname;
    return `${contact?.first_name || ''} ${contact?.last_name || ''}`.trim();
  }
  if (contact && typeof mbContactFieldText === 'function') {
    const text = mbContactFieldText(contact, key);
    if (text) return text;
  }
  if (contact && contact[key] != null && contact[key] !== '') return contact[key];
  return takvimNoteFallback(appt?.agent_notu, forms)[key] || '';
}

function takvimShowValue(appt, contact, field, forms) {
  const raw = takvimFieldRaw(appt, contact, field.key, forms);
  if (field.type === 'boolean' || field.key === 'interesse_an_pv') {
    if (raw === '' || raw == null) return '';
    return takvimYesNo(raw);
  }
  if (field.key === 'attempt' && raw !== '' && raw != null) return typeof tReplace === 'function' ? tReplace('dial.attempt', { n: raw }) : `${raw}. arama`;
  return raw == null ? '' : String(raw);
}

function takvimLabel(text) {
  const raw = text || '';
  return typeof ncLabelShown === 'function' ? ncLabelShown(raw) : raw;
}

async function takvimLoadContact(appt) {
  const id = appt?.contact_id;
  if (!id || typeof sb !== 'function' || (typeof isValidUUID === 'function' && !isValidUUID(id))) return null;
  try {
    const rows = await sb(`contacts?id=eq.${id}&select=extra,attempt_count,notes,first_name,last_name,phone,phone2,plz,city,address&limit=1`);
    return rows?.[0] || null;
  } catch (e) { return null; }
}

function takvimDetailCells(camp, appt, contact) {
  const { cards, forms } = takvimLayout(camp);
  const seen = new Set();
  const cells = [];
  const cell = (label, value, wide) => `<div style="background:var(--bg-3);padding:8px;border-radius:6px;${wide ? 'grid-column:1/-1;' : ''}"><div style="font-size:10px;color:var(--text-3);text-transform:uppercase;letter-spacing:.3px;">${takvimEsc(label)}</div><div style="font-weight:700;">${takvimEsc(value || '—')}</div></div>`;
  const push = (field) => {
    if (!field?.key || seen.has(field.key)) return;
    seen.add(field.key);
    cells.push(cell(takvimLabel(field.label || field.l || field.defaultLabel || field.key), takvimShowValue(appt, contact, field, forms), field.key === 'address'));
  };
  cards.forEach(push);
  forms.forEach((field) => push({ ...field, label: field.l }));
  return cells.join('');
}

function takvimControlId(mode, key) {
  if (mode === 'book' && TAKVIM_BOOK_ID[key]) return TAKVIM_BOOK_ID[key];
  return `${mode === 'book' ? 'tf-x-' : 'te-'}${String(key).replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function takvimControl(field, value, mode, contactField) {
  const key = field.key;
  const id = takvimControlId(mode, key);
  const label = takvimLabel(field.label || field.l || field.defaultLabel || key);
  const required = mode === 'book'
    ? !!(field.required || key === 'name' || key === 'phone' || key === 'plz')
    : (key === 'name' || key === 'phone');
  const wide = key === 'name' || key === 'address';
  const isBool = field.type === 'boolean' || key === 'interesse_an_pv';
  const col = TAKVIM_APPT_COL[key] || '';
  const readOnly = key === 'attempt';
  const esc = takvimEsc;
  const attrs = `id="${esc(id)}" data-takvim-key="${esc(key)}"${col ? ` data-takvim-col="${col}"` : ' data-takvim-ek="1"'}${contactField ? ' data-takvim-contact="1"' : ''}${isBool ? ' data-takvim-bool="1"' : ''}${required ? ' data-takvim-required="1"' : ''}`;
  let control;
  if (readOnly) {
    control = `<input class="form-input" ${attrs} value="${esc(value ?? '')}" readonly>`;
  } else if (field.type === 'select') {
    let options = Array.isArray(field.opts) ? field.opts.slice() : [''].concat(field.options || []);
    const optValue = (opt) => (opt && typeof opt === 'object' ? String(opt.value ?? '') : String(opt ?? ''));
    const optLabel = (opt) => (opt && typeof opt === 'object' ? String(opt.label || opt.value || '') : String(opt ?? ''));
    const optAlt = (opt) => (opt && typeof opt === 'object' ? String(opt.alt || '') : '');
    const cur = String(value ?? '');
    if (cur && !options.some((opt) => optValue(opt) === cur || optLabel(opt) === cur || optAlt(opt) === cur)) options = options.concat([cur]);
    control = `<select class="form-input" ${attrs}>${options.map((opt) => {
      const stored = optValue(opt);
      const shown = optLabel(opt);
      const on = stored === cur || shown === cur || optAlt(opt) === cur;
      return `<option value="${esc(stored)}"${on ? ' selected' : ''}>${esc(shown || t('field.pick'))}</option>`;
    }).join('')}</select>`;
  } else if (isBool) {
    const cur = value === true || value === 'true' || value === 'Evet' ? 'true' : (value === false || value === 'false' || value === 'Hayır' ? 'false' : '');
    control = `<select class="form-input" ${attrs}><option value="">${esc(t('field.pick'))}</option><option value="true"${cur === 'true' ? ' selected' : ''}>${esc(t('ui.yes'))}</option><option value="false"${cur === 'false' ? ' selected' : ''}>${esc(t('ui.no'))}</option></select>`;
  } else {
    const inputType = field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text';
    const min = field.min != null && field.min !== '' ? ` min="${esc(field.min)}"` : '';
    const max = field.max != null && field.max !== '' ? ` max="${esc(field.max)}"` : '';
    control = `<input class="form-input" type="${inputType}" ${attrs}${min}${max} value="${esc(value ?? '')}">`;
  }
  return `<div class="form-row"${wide ? ' style="grid-column:1/-1;"' : ''}><label class="form-label">${esc(label)}${required ? ' *' : ''}</label>${control}</div>`;
}

function takvimFieldsMarkup(camp, appt, contact, mode) {
  const { cards, forms } = takvimLayout(camp);
  const seen = new Set();
  const rows = [];
  const push = (field, contactField) => {
    if (!field?.key || seen.has(field.key)) return;
    seen.add(field.key);
    rows.push(takvimControl(field, takvimFieldRaw(appt, contact, field.key, forms), mode, contactField));
  };
  cards.forEach((field) => push(field, !TAKVIM_APPT_COL[field.key] && field.key !== 'attempt'));
  forms.forEach((field) => push({ ...field, label: field.l }, false));
  return rows.join('');
}

function takvimCollectPatch(root, appt) {
  const body = {};
  const ek = { ...takvimFormEkObject(appt) };
  const contactExtra = {};
  if (!root) return { body, ek, contactExtra };
  root.querySelectorAll('[data-takvim-key]').forEach((el) => {
    if (el.hasAttribute('readonly')) return;
    const key = el.getAttribute('data-takvim-key');
    const col = el.getAttribute('data-takvim-col');
    const val = String(el.value || '').trim();
    const isBool = el.getAttribute('data-takvim-bool') === '1';
    if (col) {
      body[col] = isBool ? (val === '' ? null : val === 'true') : (val || null);
      return;
    }
    if (el.getAttribute('data-takvim-contact') === '1') contactExtra[key] = val;
    if (val) ek[key] = isBool ? (val === 'true' ? 'Evet' : 'Hayır') : val;
    else delete ek[key];
  });
  return { body, ek, contactExtra };
}

async function takvimSaveContactExtras(contactId, contactExtra) {
  const keys = Object.keys(contactExtra || {});
  if (!contactId || !keys.length || typeof sb !== 'function') return;
  try {
    const rows = await sb(`contacts?id=eq.${contactId}&select=extra&limit=1`);
    const extra = { ...(rows?.[0]?.extra && typeof rows[0].extra === 'object' ? rows[0].extra : {}) };
    keys.forEach((key) => { extra[key] = contactExtra[key]; });
    await sb(`contacts?id=eq.${contactId}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ extra }) });
  } catch (e) {}
}

function terminColumnValues() {
  const out = {};
  Object.entries(TAKVIM_APPT_COL).forEach(([key, col]) => {
    if (['name', 'phone', 'phone2', 'address', 'plz', 'city'].includes(key)) return;
    const el = document.getElementById(`tf2-${key}`);
    if (!el) return;
    const val = String(el.value || '').trim();
    const choices = el.tagName === 'SELECT' ? [...el.options].map((opt) => opt.value) : [];
    const isBool = key === 'interesse_an_pv' || (choices.includes('true') && choices.includes('false') && choices.length <= 3);
    out[col] = isBool ? (val === '' ? null : val === 'true') : (val || null);
  });
  return out;
}

function terminFormEk() {
  const extra = {};
  document.querySelectorAll('#termin-fields-section [data-tf-key]').forEach((el) => {
    const key = el.getAttribute('data-tf-key');
    if (!key || TAKVIM_APPT_COL[key]) return;
    const input = document.getElementById(`tf2-${key}`);
    if (!input) return;
    const val = String(input.value || '').trim();
    if (!val) return;
    const choices = input.tagName === 'SELECT' ? [...input.options].map((opt) => opt.value) : [];
    const isBool = choices.includes('true') && choices.includes('false') && choices.length <= 3;
    extra[key] = isBool ? (val === 'true' ? 'Evet' : val === 'false' ? 'Hayır' : val) : val;
  });
  return extra;
}

function takvimCardExtras(contact, camp) {
  const { cards } = takvimLayout(camp);
  const ek = {};
  cards.forEach((field) => {
    if (TAKVIM_APPT_COL[field.key] || field.key === 'attempt') return;
    const val = takvimFieldRaw(null, contact, field.key, []);
    if (val) ek[field.key] = String(val);
  });
  return ek;
}

function takvimWhenFace(slot, appt) {
  if (slot) {
    const start = String(slot.baslangic_saat || '').slice(0, 5);
    const end = slot.bitis_saat ? String(slot.bitis_saat).slice(0, 5) : '';
    return `${slot.tarih || ''} ${start}${end ? '–' + end : ''}`.trim();
  }
  return String(appt?.termin_tarih || '').replace('T', ' ').slice(0, 16);
}

function takvimWhenBox(when, editable) {
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const say = typeof t === 'function' ? t : (k) => k;
  const hint = editable ? `<div style="font-size:10px;color:var(--accent-text);font-weight:650;margin-top:2px;">${esc(say('cal.when.edit'))}</div>` : '';
  const click = editable ? 'cursor:pointer;' : '';
  const act = editable ? 'onclick="openTakvimWhenEdit()"' : '';
  return `<div id="takvim-when-box" ${act} style="background:var(--bg-3);padding:8px;border-radius:6px;grid-column:1/-1;text-align:left;border:0;${click}"><div style="font-size:10px;color:var(--text-3);">${esc(say('appt.when.label'))}</div><div id="takvim-when-face" style="font-weight:700;">${esc(when || '—')}</div>${hint}</div>`;
}

function openTakvimWhenEdit() {
  const box = document.getElementById('takvim-when-box');
  const ctx = window._takvimWhenCtx || {};
  if (!box || !mbIsFirmAdmin() || box.dataset.editing === '1') return;
  const slot = ctx.slot || null;
  const appt = ctx.appt || null;
  const day = slot?.tarih || String(appt?.termin_tarih || '').slice(0, 10);
  const start = String(slot?.baslangic_saat || String(appt?.termin_tarih || '').slice(11, 16) || '09:00').slice(0, 5);
  let end = String(slot?.bitis_saat || '').slice(0, 5);
  if (!end && typeof takvimAddHours === 'function') end = takvimAddHours(start, typeof takvimSlotDurHours === 'function' ? takvimSlotDurHours() : 2);
  const say = typeof t === 'function' ? t : (k) => k;
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  box.dataset.editing = '1';
  box.removeAttribute('onclick');
  box.innerHTML = `<div style="font-size:10px;color:var(--text-3);margin-bottom:6px;">${esc(say('appt.when.label'))}</div>
<div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:6px;">
<label style="font-size:10px;color:var(--text-3);">${esc(say('cal.when.day'))}<input class="form-input" id="takvim-when-day" type="date" value="${esc(day)}" style="margin-top:2px;"></label>
<label style="font-size:10px;color:var(--text-3);">${esc(say('cal.when.start'))}<input class="form-input" id="takvim-when-start" type="time" step="60" value="${esc(start)}" style="margin-top:2px;"></label>
<label style="font-size:10px;color:var(--text-3);">${esc(say('cal.when.end'))}<input class="form-input" id="takvim-when-end" type="time" step="60" value="${esc(end)}" style="margin-top:2px;"></label>
</div>
<div style="display:flex;gap:6px;margin-top:8px;">
<button type="button" class="btn btn-primary btn-sm" onclick="saveTakvimWhenEdit()">${esc(say('cal.when.save'))}</button>
<button type="button" class="btn btn-ghost btn-sm" onclick="closeTakvimWhenEdit()">${esc(typeof currentLang !== 'undefined' && currentLang === 'de' ? 'Abbrechen' : 'Vazgeç')}</button>
</div>`;
}

function closeTakvimWhenEdit() {
  const box = document.getElementById('takvim-when-box');
  const ctx = window._takvimWhenCtx || {};
  if (!box) return;
  const face = takvimWhenFace(ctx.slot, ctx.appt);
  const editable = mbIsFirmAdmin() && !!(ctx.slot?.id || ctx.appt?.id);
  box.outerHTML = takvimWhenBox(face, editable);
}

async function saveTakvimWhenEdit() {
  if (!mbIsFirmAdmin()) return;
  const ctx = window._takvimWhenCtx || {};
  const slot = ctx.slot || null;
  const appt = ctx.appt || null;
  const day = String(document.getElementById('takvim-when-day')?.value || '');
  const start = String(document.getElementById('takvim-when-start')?.value || '').slice(0, 5);
  const end = String(document.getElementById('takvim-when-end')?.value || '').slice(0, 5);
  const say = typeof t === 'function' ? t : (k) => k;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
    toast(say('cal.when.bad'), 'warn');
    return;
  }
  if (typeof takvimTimeToMinutes === 'function' && takvimTimeToMinutes(end) <= takvimTimeToMinutes(start)) {
    toast(say('cal.when.bad'), 'warn');
    return;
  }
  try {
    if (slot?.id) {
      await sb(`takvim_slots?id=eq.${slot.id}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ tarih: day, baslangic_saat: start, bitis_saat: end })
      });
      slot.tarih = day;
      slot.baslangic_saat = start;
      slot.bitis_saat = end;
    }
    if (appt?.id) {
      const termin = `${day}T${start}:00`;
      await sb(`appointments?id=eq.${appt.id}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ termin_tarih: termin })
      });
      appt.termin_tarih = termin;
    }
    closeTakvimWhenEdit();
    toast(say('cal.when.saved'), 'ok');
    if (slot?.id && typeof loadTakvimSlots === 'function' && typeof takvimCampId !== 'undefined' && takvimCampId) await loadTakvimSlots();
  } catch (e) {
    toast('Hata: ' + (e?.message || ''), 'err');
  }
}

async function openTakvimSlotDetail(slot, appt) {
  if (appt && typeof takvimOwnsAppt === 'function' && !takvimOwnsAppt(appt)) return;
  if (!appt && typeof jmSlotBlockedForWorker === 'function' && jmSlotBlockedForWorker(slot)) {
    toast(t('appt.job.notJobSlot'), 'warn');
    return;
  }
  const role = currentUser?.role || '';
  const isAdmin = mbIsFirmAdmin(role);
  const canAssignField = mbIsFirmAdmin(role);
  const canManageAppt = ['admin','super_admin','firm_admin','qc'].includes(currentUser?.role||'');
  const resultCfg = await loadFirmAppointmentResults(getActiveFirmId() || currentUser?.firm_id);
  const resultMap = {};
  (resultCfg || []).forEach(r => { resultMap[r.key] = r; });
  const say = typeof t === 'function' ? t : (k) => k;
  window._takvimDetailAppt = appt || null;
  document.getElementById('takvim-detail-title').textContent = appt ? appt.nachname : say('cal.detail.empty_title');
  openModal('m-takvim-detail');
  const body = document.getElementById('takvim-detail-body');
  const footer = document.getElementById('takvim-detail-footer');
  if (!appt) {
    const whenLoc = typeof mbLocale === 'function' ? mbLocale() : 'tr-TR';
    const showLocker = slot.durum === 'kilitli' && isAdmin;
    const lockerName = showLocker ? ((typeof mbLockerName === 'function' ? mbLockerName(slot.kilitli_agent_id) : '') || '—') : '';
    const lockInfo = slot.durum==='kilitli' && isAdmin ?
      `<div style="margin-top:8px;padding:6px 10px;background:rgba(37,99,235,.08);border:1px solid rgba(37,99,235,.3);border-radius:5px;font-size:11px;">${showLocker ? `<b>${say('cal.detail.locker')}:</b> ${lockerName}<br>` : ''}<b>${say('cal.detail.locked_at')}:</b> ${slot.kilitli_at?new Date(slot.kilitli_at).toLocaleString(whenLoc):'—'}</div>` : '';
    body.innerHTML = `<div style="text-align:center;padding:20px;">
<div style="font-weight:800;font-size:14px;">${slot.tarih} · ${slot.baslangic_saat?.slice(0,5)} – ${slot.bitis_saat?.slice(0,5)}</div>
<div style="color:var(--text-3);font-size:12px;margin-top:4px;">${slot.durum==='kilitli'?say('cal.detail.locked_slot'):say('cal.detail.empty_slot')}</div>
${lockInfo}
</div>`;
    footer.innerHTML = `<button class="btn btn-ghost" onclick="closeModal('m-takvim-detail')">${say('cal.detail.close')}</button>
${isAdmin?`<button class="btn btn-ghost" style="color:var(--red);" onclick="deleteTakvimSlot('${slot.id}')">${say('cal.detail.delete')}</button>${slot.durum==='kilitli'?`<button class="btn btn-ghost" style="color:var(--yellow);" onclick="closeModal('m-takvim-detail');unlockSlot('${slot.id}')">${say('cal.detail.unlock')}</button>`:''}`:''}
<button class="btn btn-primary" onclick="closeModal('m-takvim-detail');lockAndBookSlot(takvimSlots.find(s=>s.id==='${slot.id}'))">${say('cal.detail.book')}</button>`;
    if (typeof takvimFreezeDetail === 'function') takvimFreezeDetail();
    return;
  }
  const statusCfg = resultMap[_normResultKey(appt.durum)] || {};
  const dc = statusCfg.color || 'var(--accent)';
  const statusLabel = typeof mbResultLabel === 'function'
    ? mbResultLabel(statusCfg.key || appt.durum, statusCfg.label, statusCfg.label_de)
    : (statusCfg.label || (appt.durum || '').replace('_', ' ').toUpperCase());
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const cell = (label, value) => `<div style="background:var(--bg-3);padding:8px;border-radius:6px;"><div style="font-size:10px;color:var(--text-3);">${label}</div><div style="font-weight:700;">${esc(value || '—')}</div></div>`;
  const agentName = String(appt.agent_name || window._takvimAgentNameById?.[appt.agent_id] || '').trim();
  const when = takvimWhenFace(slot, appt);
  window._takvimWhenCtx = { slot, appt };
  const created = appt.kayit_tarihi
    ? (typeof mbFormatWall === 'function'
      ? mbFormatWall(appt.kayit_tarihi, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : new Date(appt.kayit_tarihi).toLocaleString('tr-TR', { timeZone: 'Europe/Berlin' }))
    : '';
  const camp = await takvimEnsureCamp(appt);
  const contact = await takvimLoadContact(appt);
  body.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
<div style="background:var(--bg-3);padding:8px;border-radius:6px;grid-column:1/-1;"><div style="font-size:10px;color:var(--text-3);">${say('cal.detail.status')}</div><div style="font-weight:800;font-size:14px;color:${dc};">${esc(statusLabel)}</div></div>
${takvimDetailCells(camp, appt, contact)}
${cell(say('cal.detail.agent'), agentName)}
${takvimWhenBox(when, isAdmin && !(typeof takvimAllView === 'function' && takvimAllView()) && !!(slot?.id || appt?.id))}
${cell(say('cal.detail.created'), created)}
<div style="background:var(--bg-3);padding:8px;border-radius:6px;grid-column:1/-1;"><div style="font-size:10px;color:var(--text-3);">${say('cal.detail.neighbor')}</div><div id="takvim-neighbor-dist" style="font-weight:700;">${say('cal.detail.calc')}</div></div>
<div id="takvim-appt-recs" style="background:var(--bg-3);padding:8px;border-radius:6px;grid-column:1/-1;"><div style="font-size:10px;color:var(--text-3);font-weight:700;">${typeof t === 'function' ? t('cal.recs.title') : 'Görüşme kayıtları'}</div><div style="margin-top:6px;font-size:12px;color:var(--text-3);">${typeof t === 'function' ? t('cal.recs.loading') : 'Yükleniyor…'}</div></div>
</div>`;
  takvimFillNeighborDist(slot, appt);
  takvimFillApptRecordings(appt);
  const canEditNote = canManageAppt || appt.agent_id === currentUser?.id;
  if (canEditNote || appt.agent_notu) {
    const noteWrap = document.createElement('div');
    noteWrap.style.cssText = 'margin-top:8px;';
    const noteLab = document.createElement('div');
    noteLab.style.cssText = 'font-size:10px;color:var(--text-3);font-weight:700;';
    noteLab.textContent = typeof t === 'function' ? t('cal.detail.note') : 'Not';
    noteWrap.appendChild(noteLab);
    if (canEditNote) {
      const note = document.createElement('textarea');
      note.id = 'takvim-detail-note';
      note.className = 'form-input';
      note.rows = 3;
      note.style.marginTop = '4px';
      note.value = appt.agent_notu || '';
      noteWrap.appendChild(note);
    } else {
      const noteText = document.createElement('div');
      noteText.style.cssText = 'margin-top:4px;font-size:12px;white-space:pre-wrap;';
      noteText.textContent = appt.agent_notu || '';
      noteWrap.appendChild(noteText);
    }
    body.appendChild(noteWrap);
  }
  if (canManageAppt) {
    const qcWrap = document.createElement('div');
    qcWrap.id = 'takvim-qc-note-wrap';
    qcWrap.style.marginTop = '8px';
    if (!String(appt.qc_notu || '').trim()) qcWrap.hidden = true;
    const qcLab = document.createElement('div');
    qcLab.style.cssText = 'font-size:10px;color:var(--text-3);font-weight:700;';
    qcLab.textContent = say('cal.detail.qcnote');
    const qc = document.createElement('textarea');
    qc.id = 'takvim-qc-note';
    qc.className = 'form-input';
    qc.rows = 3;
    qc.style.marginTop = '4px';
    qc.value = appt.qc_notu || '';
    qcWrap.append(qcLab, qc);
    body.appendChild(qcWrap);
  }
  footer.innerHTML = `<button class="btn btn-ghost" onclick="closeModal('m-takvim-detail')">${say('cal.detail.close')}</button>
<button class="btn btn-ghost" onclick="openDialerForContact(window._takvimDetailAppt&&window._takvimDetailAppt.contact_id, window._takvimDetailAppt)">${say('cal.detail.dialer')}</button>
${isAdmin && slot?.id && !slot.alta_tasindi ? `<button class="btn btn-ghost" onclick="closeModal('m-takvim-detail');slotAltaTasi('${slot.id}')">${say('cal.detail.down')}</button>` : ''}
${slot?.alta_tasindi && isAdmin ? `<button class="btn btn-primary" onclick="closeModal('m-takvim-detail');slotUsteCikar('${slot.id}')">${say('cal.up')}</button>` : ''}
${isAdmin ? `<button class="btn btn-ghost" onclick="openTakvimApptEdit('${appt.id}')">${say('cal.detail.edit')}</button>` : ''}
${canAssignField ? `<button class="btn btn-primary" onclick="openFieldAssignModal('${appt.id}','${appt.firm_id || currentUser.firm_id}')">${say('cal.detail.field')}</button>` : ''}
${canManageAppt ? `
<select class="form-input" id="appt-status-sel" style="width:auto;font-size:12px;padding:6px 10px;" onchange="takvimStatusOpensQcNote(this.value)">
<option value="">${say('cal.detail.change')}</option>
${(resultCfg||[]).map(r=>`<option value="${esc(r.key)}">${esc(typeof mbResultLabel === 'function' ? mbResultLabel(r.key, r.label, r.label_de) : r.label)}</option>`).join('')}
</select>` : ''}
${canEditNote ? `<button class="btn btn-primary" onclick="takvimSaveSlotDetail('${appt.id}')">${say('cal.detail.save')}</button>` : ''}`;
  if (typeof takvimFreezeDetail === 'function') takvimFreezeDetail();
  if (canManageAppt && !(typeof takvimAllView === 'function' && takvimAllView())) {
    _getCustomerCtx(appt.customer_id).then(ctx => {
      if (!ctx?.customers?.length) return;
      const el = document.createElement('div');
      el.className = 'form-row';
      el.style.cssText = 'margin-top:8px;';
      el.innerHTML = `<label class="form-label">${typeof t === 'function' ? t('cal.detail.customer') : 'Müşteri'}</label>
      <select class="form-input" id="appt-customer-sel" style="width:100%;font-size:12px;padding:6px 10px;">
        <option value="">${typeof t === 'function' ? t('field.pick') : 'Seçin'}...</option>
        ${ctx.customers.map(c => `<option value="${c.id}" ${String(appt.customer_id||'')===String(c.id)?'selected':''}>${(c.code?c.code+' · ':'')+c.name}</option>`).join('')}
      </select>`;
      body.appendChild(el);
    }).catch(()=>{});
  }
}

async function takvimSaveSlotDetail(apptId) {
  const statusEl = document.getElementById('appt-status-sel');
  const custEl = document.getElementById('appt-customer-sel');
  const noteEl = document.getElementById('takvim-detail-note');
  const qcEl = document.getElementById('takvim-qc-note');
  const status = statusEl ? statusEl.value : '';
  const body = {};
  if (status) body.durum = status;
  if (custEl) body.customer_id = custEl.value || null;
  if (noteEl) body.agent_notu = noteEl.value.trim() || null;
  if (qcEl && !document.getElementById('takvim-qc-note-wrap')?.hidden) body.qc_notu = qcEl.value.trim() || null;
  if (!Object.keys(body).length) {
    toast(typeof t === 'function' ? t('cal.detail.need') : 'Kaydedilecek bir şey yok', 'err');
    return;
  }
  await takvimQcUpdate(apptId, status, custEl ? (custEl.value || null) : undefined, body.agent_notu, !!noteEl, body.qc_notu, Object.prototype.hasOwnProperty.call(body, 'qc_notu'));
}

function takvimStatusOpensQcNote(value) {
  const wrap = document.getElementById('takvim-qc-note-wrap');
  if (!wrap) return;
  if (value) wrap.hidden = false;
}

async function takvimFillNeighborDist(slot, appt) {
  const host = document.getElementById('takvim-neighbor-dist');
  if (!host) return;
  if (!slot || !appt?.plz) {
    host.textContent = '—';
    return;
  }
  const day = (takvimSlots || [])
    .filter((s) => s.durum === 'dolu' && s.appointment_id && s.tarih === slot.tarih)
    .slice()
    .sort((a, b) => String(a.baslangic_saat || '').localeCompare(String(b.baslangic_saat || '')));
  const idx = day.findIndex((s) => s.id === slot.id);
  const prev = idx > 0 ? day[idx - 1] : null;
  const next = idx >= 0 && idx < day.length - 1 ? day[idx + 1] : null;
  if (!prev && !next) {
    host.textContent = typeof mbDe === 'function' ? mbDe('Aynı günde komşu randevu yok') : 'Aynı günde komşu randevu yok';
    return;
  }
  const line = async (other, label) => {
    if (!other) return '';
    const otherAppt = (takvimAppts || []).find((a) => a.id === other.appointment_id);
    if (!otherAppt?.plz || typeof takvimRoutePlz !== 'function') return `${label}: —`;
    const from = typeof takvimNormalizePlz === 'function' ? takvimNormalizePlz(appt.plz) : String(appt.plz);
    const dest = typeof takvimNormalizePlz === 'function' ? takvimNormalizePlz(otherAppt.plz) : String(otherAppt.plz);
    let row = await takvimRoutePlz(from, dest);
    if (!row) row = await takvimRoutePlz(from, dest);
    return row ? `${label}: ${typeof takvimDistHtml === 'function' ? takvimDistHtml(row.km, row.min) : `${row.km} km · ${row.min} dk`}` : `${label}: —`;
  };
  const say = typeof mbDe === 'function' ? mbDe : (s) => s;
  const parts = [await line(prev, say('Üstteki termin')), await line(next, say('Alttaki termin'))].filter(Boolean);
  if (document.getElementById('takvim-neighbor-dist') === host) host.innerHTML = parts.join(' · ');
}

function takvimRecordingVisible(log, appt) {
  const role = currentUser?.role || '';
  const mine = String(log?.agent_id || '') === String(currentUser?.id || '');
  if (typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin(role)) return true;
  if (role === 'qc') return mine || String(log?.agent_id || '') === String(appt?.agent_id || '');
  return mine;
}

async function takvimFillApptRecordings(appt) {
  const host = document.getElementById('takvim-appt-recs');
  if (!host || !appt) return;
  const say = typeof t === 'function' ? t : (k) => ({ 'cal.recs.title': 'Görüşme kayıtları', 'cal.recs.empty': 'Kayıt yok' }[k] || k);
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const title = say('cal.recs.title');
  const paint = (inner) => {
    if (document.getElementById('takvim-appt-recs') !== host) return;
    host.innerHTML = `<div style="font-size:10px;color:var(--text-3);font-weight:700;">${esc(title)}</div>${inner}`;
  };
  const fid = appt.firm_id || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
  const select = 'id,started_at,duration_sec,recording_url,agent_id,firm_id,users(name)';
  let rows = [];
  try {
    if (appt.contact_id && (typeof isValidUUID !== 'function' || isValidUUID(appt.contact_id))) {
      const firmQ = fid ? `&firm_id=eq.${fid}` : '';
      rows = await sb(`call_logs?contact_id=eq.${appt.contact_id}${firmQ}&select=${select}&order=started_at.desc&limit=30`) || [];
    } else if (appt.call_log_id) {
      rows = await sb(`call_logs?id=eq.${appt.call_log_id}&select=${select}&limit=1`) || [];
    }
  } catch (e) {
    try {
      const bare = 'id,started_at,duration_sec,recording_url,agent_id,firm_id';
      if (appt.contact_id) {
        const firmQ = fid ? `&firm_id=eq.${fid}` : '';
        rows = await sb(`call_logs?contact_id=eq.${appt.contact_id}${firmQ}&select=${bare}&order=started_at.desc&limit=30`) || [];
      }
    } catch (_) { rows = []; }
  }
  const visible = (rows || []).filter((log) => {
    if (fid && log.firm_id && String(log.firm_id) !== String(fid)) return false;
    return String(log.recording_url || '').trim() && takvimRecordingVisible(log, appt);
  });
  if (!visible.length) {
    paint(`<div style="margin-top:6px;font-size:12px;color:var(--text-3);">${esc(say('cal.recs.empty'))}</div>`);
    return;
  }
  const showWho = (typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin()) || currentUser?.role === 'qc';
  const html = visible.map((log) => {
    const when = log.started_at
      ? (typeof mbFormatWall === 'function'
        ? mbFormatWall(log.started_at, { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
        : new Date(log.started_at).toLocaleString('tr-TR', { timeZone: 'Europe/Berlin' }))
      : '';
    const sec = typeof _logDurationSec === 'function' ? _logDurationSec(log) : (Number(log.duration_sec) || 0);
    const dur = sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '';
    const who = Array.isArray(log.users) ? log.users[0]?.name : log.users?.name;
    const meta = [when, dur, showWho ? who : ''].filter(Boolean).join(' · ');
    const player = typeof mbRecPlayerHtml === 'function'
      ? mbRecPlayerHtml(log.id, log.recording_url, sec, typeof mbRecMeta === 'function' ? mbRecMeta(log, { first_name: appt.vorname || '', last_name: appt.nachname || '', phone: appt.telefonnummer || '' }) : null)
      : `<audio controls preload="none" src="${esc(log.recording_url)}" style="width:100%;height:32px;"></audio>`;
    return `<div style="margin-top:8px;">
<div style="font-size:11px;color:var(--text-2);margin-bottom:4px;">${esc(meta)}</div>
${player}
</div>`;
  }).join('');
  paint(html);
}

function takvimEditSelect(id, label, value, options) {
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const cur = String(value || '');
  const pick = typeof t === 'function' ? t('field.pick') : 'Seçin';
  const opts = options.map((opt) => `<option value="${esc(opt)}"${opt === cur ? ' selected' : ''}>${esc(opt || pick)}</option>`).join('');
  return `<div class="form-row"><label class="form-label">${label}</label><select class="form-input" id="${id}">${opts}</select></div>`;
}

async function openTakvimApptEdit(apptId) {
  const appt = (takvimAppts || []).find((a) => a.id === apptId);
  if (!appt || !mbIsFirmAdmin()) return;
  const slot = (takvimSlots || []).find((s) => s.appointment_id === apptId) || null;
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const ctx = await _getCustomerCtx(appt.customer_id).catch(() => null);
  const contact = await takvimLoadContact(appt);
  const camp = await takvimEnsureCamp(appt);
  document.getElementById('takvim-detail-title').textContent = typeof t === 'function' ? t('cal.detail.edit_title') : 'Randevuyu düzenle';
  const when = slot ? `${slot.tarih || ''} ${String(slot.baslangic_saat || '').slice(0, 5)}` : '';
  document.getElementById('takvim-detail-body').innerHTML = `
<div style="background:var(--bg-3);padding:8px;border-radius:6px;margin-bottom:12px;font-size:12px;font-weight:600;">${esc(when)}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
${takvimFieldsMarkup(camp, appt, contact, 'edit')}
${ctx ? _renderCustomerField({ ...ctx, selectedId: appt.customer_id || '' }, 'te-customer') : ''}
</div>
<div class="form-row" style="margin-top:8px;"><label class="form-label">${esc(typeof t === 'function' ? t('cal.detail.note') : 'Not')}</label><textarea class="form-input" id="te-note" rows="2" style="resize:vertical;">${esc(appt.agent_notu || '')}</textarea></div>`;
  document.getElementById('takvim-detail-footer').innerHTML = `<button class="btn btn-ghost" onclick="openTakvimSlotDetail(takvimSlots.find(s=>s.appointment_id==='${apptId}'), takvimAppts.find(a=>a.id==='${apptId}'))">${typeof t === 'function' ? t('cal.detail.back') : 'Vazgeç'}</button><button class="btn btn-primary" onclick="saveTakvimApptEdit('${apptId}')">${typeof t === 'function' ? t('cal.detail.save') : 'Kaydet'}</button>`;
}

async function saveTakvimApptEdit(apptId) {
  if (!mbIsFirmAdmin()) return;
  const appt = (takvimAppts || []).find((a) => a.id === apptId) || {};
  const root = document.getElementById('takvim-detail-body');
  const missing = [...(root?.querySelectorAll('[data-takvim-required="1"]') || [])].filter((el) => !String(el.value || '').trim());
  if (missing.length) {
    toast('Ad ve telefon gerekli', 'err');
    return;
  }
  const { body, ek, contactExtra } = takvimCollectPatch(root, appt);
  body.form_ek = ek;
  body.agent_notu = (document.getElementById('te-note')?.value || '').trim() || null;
  const cust = document.getElementById('te-customer');
  if (cust) body.customer_id = cust.value || null;
  try {
    await sb(`appointments?id=eq.${apptId}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify(body) });
    await takvimSaveContactExtras(appt.contact_id, contactExtra);
    closeModal('m-takvim-detail');
    const known = (typeof takvimAppts !== 'undefined' ? takvimAppts : []).find((a) => a.id === apptId);
    if (known) Object.assign(known, body);
    if (typeof renderTakvimGrid === 'function') renderTakvimGrid();
    if (typeof renderTakvimFailed === 'function') renderTakvimFailed();
    if (typeof loadTakvimSlots === 'function') void loadTakvimSlots();
    toast('Randevu güncellendi ✓', 'ok');
  } catch (e) {
    toast('Hata: ' + (e.message || ''), 'err');
  }
}

async function takvimQcUpdate(apptId, status, customerId, note, noteSet, qcNote, qcSet) {
  if (!status && customerId === undefined && !noteSet && !qcSet) { toast(typeof t === 'function' ? t('cal.detail.need') : 'Durum veya müşteri seçin','err'); return; }
  try {
    const body = {};
    if (status) body.durum = status;
    if (customerId !== undefined) body.customer_id = customerId || null;
    if (noteSet) body.agent_notu = note || null;
    if (qcSet) body.qc_notu = qcNote || null;
    await sb(`appointments?id=eq.${apptId}`, {method:'PATCH', prefer:'return=minimal', body: JSON.stringify(body)});
    if (status) {
      const resultCfg = await loadFirmAppointmentResults(getActiveFirmId() || currentUser?.firm_id);
      const cfg = (resultCfg || []).find(r => r.key === _normResultKey(status));
      if (cfg?.auto_move_down) {
        const slots = await sb(`takvim_slots?appointment_id=eq.${apptId}&select=id&limit=1`).catch(() => []);
        if (slots?.[0]?.id) await slotAltaTasi(slots[0].id);
      }
    }
    closeModal('m-takvim-detail');
    const known = (typeof takvimAppts !== 'undefined' ? takvimAppts : []).find((a) => a.id === apptId) || {};
    if (known && typeof known === 'object') {
      if (status) known.durum = status;
      if (customerId !== undefined) known.customer_id = customerId || null;
      if (noteSet) known.agent_notu = note || null;
      if (qcSet) known.qc_notu = qcNote || null;
    }
    if (status && typeof opsAnnounceQc === 'function') {
      opsAnnounceQc({
        ...known,
        id: apptId,
        durum: status,
        campaign_id: known.campaign_id || (typeof takvimCampId !== 'undefined' ? takvimCampId : ''),
      }, status);
    }
    // Yerel boya + arka plan yenileme: sonuç kaydı takvim timeout’una takılmasın.
    if (typeof renderTakvimGrid === 'function') renderTakvimGrid();
    if (typeof renderTakvimFailed === 'function') renderTakvimFailed();
    if (typeof loadTakvimSlots === 'function') void loadTakvimSlots();
    toast(typeof t === 'function' ? t('cal.detail.saved') : 'Randevu güncellendi ✓', 'ok');
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

async function unlockSlot(slotId) {
  if (!(await mbConfirm('Slot kilidi kaldırılsın mı?', 'Slot Kilidi'))) return;
  try {
    // Dolu randevuyu boşaltma; yalnız kilitli boş slotlar.
    await sb(`takvim_slots?id=eq.${slotId}&appointment_id=is.null`,{method:'PATCH',prefer:'return=minimal',body:JSON.stringify({durum:'bos',kilitli_agent_id:null,kilitli_at:null})});
    if (mbReadSlotHold() === String(slotId || '')) mbForgetSlotHold();
    await loadTakvimSlots();
    toast('Kilit kaldırıldı ✓','ok');
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

// Randevu formu yer tutunca slot kilitlenir. Yenileme, kapatma ve çıkış bu kilidi bırakır.
// Milisaniye 777 yalnızca bu geçici tutmayı işaretler; yönetici kilidi 000 kalır ve süreli değildir.
const MB_HOLD_KEY = 'mb_slot_hold';
const MB_HOLD_STALE_MS = 90000;
let _mbHoldTimer = 0;
let _mbHoldSweepAt = 0;

function mbHoldUuid(v) {
  return /^[0-9a-f-]{36}$/i.test(String(v || ''));
}

function mbHoldStamp() {
  const d = new Date();
  d.setUTCMilliseconds(777);
  return d.toISOString();
}

function mbPlainLockStamp() {
  const d = new Date();
  d.setUTCMilliseconds(0);
  return d.toISOString();
}

function mbHoldLease(iso) {
  const raw = String(iso || '');
  if (raw.includes('.777')) return true;
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return false;
  return new Date(t).getUTCMilliseconds() === 777;
}

function mbReadSlotHold() {
  try { return String(sessionStorage.getItem(MB_HOLD_KEY) || ''); } catch (e) { return ''; }
}

function mbForgetSlotHold() {
  try { sessionStorage.removeItem(MB_HOLD_KEY); } catch (e) {}
  if (_mbHoldTimer) {
    clearInterval(_mbHoldTimer);
    _mbHoldTimer = 0;
  }
}

function mbSlotHoldPatch(slotId, keepalive, extra) {
  const id = String(slotId || '');
  if (!mbHoldUuid(id) || typeof SB_URL !== 'string') return Promise.resolve();
  const path = `takvim_slots?id=eq.${id}&durum=eq.kilitli&appointment_id=is.null${extra || ''}`;
  const body = JSON.stringify({ durum: 'bos', kilitli_agent_id: null, kilitli_at: null });
  if (keepalive) {
    try {
      fetch(`${SB_URL}/rest/v1/${path}`, {
        method: 'PATCH',
        keepalive: true,
        headers: mbAuthHeaders({ Prefer: 'return=minimal' }),
        body,
      });
    } catch (e) {}
    return Promise.resolve();
  }
  if (typeof sb !== 'function') return Promise.resolve();
  return sb(path, { method: 'PATCH', prefer: 'return=minimal', body }).catch(() => {});
}

function mbStartSlotHoldBeat(slotId) {
  if (_mbHoldTimer) clearInterval(_mbHoldTimer);
  const id = String(slotId || '');
  _mbHoldTimer = setInterval(() => {
    const uid = String(currentUser?.id || '');
    if (mbReadSlotHold() !== id || !mbHoldUuid(uid) || typeof sb !== 'function') return;
    sb(`takvim_slots?id=eq.${id}&durum=eq.kilitli&kilitli_agent_id=eq.${uid}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ kilitli_at: mbHoldStamp() }),
    }).catch(() => {});
  }, 25000);
}

function mbRememberSlotHold(slotId) {
  const id = String(slotId || '');
  if (!mbHoldUuid(id)) return;
  try { sessionStorage.setItem(MB_HOLD_KEY, id); } catch (e) {}
  mbStartSlotHoldBeat(id);
}

function mbWireSlotHoldLeave() {
  if (window._mbHoldLeaveWired) return;
  window._mbHoldLeaveWired = true;
  window.addEventListener('pagehide', (ev) => {
    if (ev.persisted) return;
    const id = mbReadSlotHold();
    const uid = String(currentUser?.id || '');
    if (!mbHoldUuid(id) || !mbHoldUuid(uid)) return;
    mbSlotHoldPatch(id, true, `&kilitli_agent_id=eq.${uid}`);
  });
}

async function mbDropSlotHold() {
  const id = mbReadSlotHold();
  const uid = String(currentUser?.id || '');
  mbForgetSlotHold();
  if (!mbHoldUuid(id) || !mbHoldUuid(uid)) return;
  await mbSlotHoldPatch(id, false, `&kilitli_agent_id=eq.${uid}`);
}

async function mbSweepSlotHolds() {
  const now = Date.now();
  if (now - _mbHoldSweepAt < 15000) return;
  _mbHoldSweepAt = now;
  if (typeof sb !== 'function') return;
  const cutoff = new Date(now - MB_HOLD_STALE_MS).toISOString();
  const rows = await sb(`takvim_slots?durum=eq.kilitli&appointment_id=is.null&kilitli_at=lt.${cutoff}&select=id,kilitli_at&limit=40`).catch(() => []);
  const own = mbReadSlotHold();
  const ids = (Array.isArray(rows) ? rows : [])
    .filter((row) => row?.id && String(row.id) !== own && mbHoldLease(row.kilitli_at))
    .map((row) => String(row.id));
  await Promise.all(ids.map((id) => mbSlotHoldPatch(id, false, `&kilitli_at=lt.${cutoff}`)));
}

async function mbReclaimSlotHold() {
  if (!window._mbHoldReclaimed) {
    window._mbHoldReclaimed = true;
    if (mbReadSlotHold()) await mbDropSlotHold();
  }
  await mbSweepSlotHolds();
}

mbWireSlotHoldLeave();

async function agentCancelAppt(slotId, apptId) {
  if (!(await mbConfirm(t('appt.cancel.ask'), t('appt.cancel.title')))) return;
  try {
    await sb(`appointments?id=eq.${apptId}`,{method:'PATCH',prefer:'return=minimal',body:JSON.stringify({durum:'iptal'})});
    const prev = (takvimSlots || []).find((s) => s.id === slotId);
    await sb(`takvim_slots?id=eq.${slotId}`,{method:'PATCH',prefer:'return=minimal',body:JSON.stringify({durum:'bos',appointment_id:null})});
    await loadTakvimSlots();
    if (typeof ariaAfterCalendar === 'function') {
      void ariaAfterCalendar('free', { day: prev?.tarih, saat: prev?.baslangic_saat, campId: prev?.campaign_id });
    }
    toast('Randevu iptal edildi','ok');
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

async function deleteTakvimSlot(slotId) {
  if (!(await mbConfirm(t('appt.slot.delAsk'), t('cal.menu.del')))) return;
  const prev = (takvimSlots || []).find((s) => s.id === slotId);
  await sb(`takvim_slots?id=eq.${slotId}`,{method:'DELETE',prefer:'return=minimal'}).catch(e=>toast('Hata: '+e.message,'err'));
  closeModal('m-takvim-detail');
  await loadTakvimSlots();
  if (typeof ariaAfterCalendar === 'function' && prev) {
    void ariaAfterCalendar('del', {
      day: prev.tarih,
      saat: prev.baslangic_saat,
      campId: prev.campaign_id,
      empty: prev.durum === 'bos' && !prev.appointment_id,
    });
  }
  toast('Slot silindi','ok');
}

function mbAgentMayLockSlot() {
  if (String(currentUser?.role || '') !== 'agent') return true;
  const st = String(typeof dialerStatus !== 'undefined' ? dialerStatus : '');
  const live = st === 'calling' || st === 'on_call' || st === 'wrapping';
  const person = typeof currentContact !== 'undefined' && currentContact && (currentContact.id || currentContact.phone);
  return live && !!person;
}

async function lockAndBookSlot(slot) {
  if (!slot) return;
  if (typeof jmSlotBlockedForWorker === 'function' && jmSlotBlockedForWorker(slot)) {
    toast(t('appt.job.notJobSlot'), 'warn');
    return;
  }
  if (!mbAgentMayLockSlot()) {
    toast(typeof t === 'function' ? t('cal.lock.needcall') : 'Aktif arama ve müşteri yokken slot kilitlenmez', 'warn');
    return;
  }
  const prev = mbReadSlotHold();
  if (prev && prev !== String(slot.id)) await mbDropSlotHold();
  try {
    await sb(`takvim_slots?id=eq.${slot.id}`,{method:'PATCH',prefer:'return=minimal',body:JSON.stringify({durum:'kilitli',kilitli_agent_id:currentUser.id,kilitli_at:mbHoldStamp()})});
  } catch(e) { toast('Slot kilitlenemiyor: '+e.message,'err'); return; }
  _bookingSlot = slot;
  mbRememberSlotHold(slot.id);
  // If we're in dialer context, show randevu section instead of popup
  // Agent, dialer sayfasındayken takvim overlay'inden slot seçti
  const inDialerCtx = typeof onAgentSlotSelected === 'function' && typeof dialerStatus !== 'undefined';
  if (inDialerCtx) {
    // Overlay'i kapat
    const _ov = document.getElementById('takvim-popup-overlay');
    if (_ov) _ov.classList.remove('open');
    // Randevu formunu göster (navigate gereksiz — onAgentSlotSelected UI'yı yönetiyor)
    onAgentSlotSelected(slot);
  } else {
    openTakvimBookForm(slot);
  }
}

async function openTakvimBookForm(slot) {
  const contact = currentContact||{};
  const campId = (typeof takvimCampId !== 'undefined' && takvimCampId) || (typeof selectedCampId !== 'undefined' ? selectedCampId : null) || contact.campaign_id;
  const preset = typeof mbCampCustomerForDate === 'function' ? mbCampCustomerForDate(campId, slot?.tarih) : (typeof mbCampDefaultCustomerId === 'function' ? mbCampDefaultCustomerId(campId) : null);
  const custCtx = await _getCustomerCtx(preset);
  document.getElementById('takvim-detail-title').textContent = tReplace('appt.book.title', { when: `${slot.tarih} ${slot.baslangic_saat?.slice(0,5)}` });
  openModal('m-takvim-detail');
  const bookCamp = await takvimEnsureCamp(campId);
  const escBook = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  document.getElementById('takvim-detail-body').innerHTML = `
<div style="background:var(--bg-3);padding:8px;border-radius:6px;margin-bottom:12px;font-size:12px;font-weight:600;">${slot.tarih} · ${slot.baslangic_saat?.slice(0,5)}–${slot.bitis_saat?.slice(0,5)}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
${takvimFieldsMarkup(bookCamp, null, contact, 'book')}
${_renderCustomerField(custCtx, 'tf-customer')}
</div>
<div class="form-row" style="margin-top:8px;"><label class="form-label">${escBook(t('cal.detail.note'))}</label><textarea class="form-input" id="tf-note" rows="2" style="resize:vertical;">${escBook(contact.notes || '')}</textarea></div>`;
  document.getElementById('takvim-detail-footer').innerHTML = `<button class="btn btn-ghost" onclick="cancelTakvimBook('${slot.id}')">${escBook(t('cal.move.cancel'))}</button><button class="btn btn-primary" onclick="submitTakvimBook('${slot.id}')">${escBook(t('cal.detail.save'))}</button>`;
}

function terminNoteWithExtras(noteId) {
  const note = document.getElementById(noteId)?.value?.trim() || '';
  const known = new Set(['hausart','baujahr','qm','heizung','alter_der_heizung','verbrauch_pro_jahr','personen','interesse_an_pv']);
  const extra = [];
  document.querySelectorAll('#termin-fields-section [data-tf-key]').forEach((el) => {
    const key = el.getAttribute('data-tf-key');
    if (!key || known.has(key)) return;
    const val = document.getElementById('tf2-' + key)?.value?.trim() || '';
    if (!val) return;
    const label = el.querySelector('div')?.textContent?.replace('*', '').trim() || key;
    extra.push(`${label}: ${val}`);
  });
  return [note, ...extra].filter(Boolean).join('\n');
}

// Save termin directly from the inline termin-fields-section
function _markMissingTerminFields(keys) {
  document.querySelectorAll('#termin-fields-section [data-tf-key]').forEach((el) => {
    const key = el.getAttribute('data-tf-key');
    const bad = keys.includes(key);
    el.style.borderColor = bad ? 'var(--red)' : '';
  });
}

function _releaseBookedContact(contact) {
  const id = contact?.id ? String(contact.id) : '';
  if (id && typeof _hopperSkip !== 'undefined' && _hopperSkip && typeof _hopperSkip.set === 'function') {
    _hopperSkip.set(id, Date.now() + 10 * 60 * 1000);
  }
  if (id && typeof _hopper !== 'undefined' && Array.isArray(_hopper)) {
    _hopper = _hopper.filter((row) => {
      if (String(row?.contact?.id || '') !== id) return true;
      try { row.call?.hangup(); } catch (e) {}
      if (typeof _liveCallId !== 'undefined' && row.id === _liveCallId) _liveCallId = null;
      return false;
    });
    if (typeof _outboundDialPending !== 'undefined') {
      _outboundDialPending = _hopper.some((r) => r.phase === 'dialing' || r.phase === 'ringing');
    }
  }
  const otherStillUp = typeof _hopper !== 'undefined' && Array.isArray(_hopper) && _hopper.some((r) => r.phase === 'dialing' || r.phase === 'ringing' || r.phase === 'live' || r.phase === 'hold');
  if (otherStillUp) return;
  try {
    if (typeof sendToRTC === 'function' && (_telnyxCall || _outboundDialPending || _fakeCallActive)) sendToRTC('MB_HANGUP');
  } catch (e) {}
  if (typeof _telnyxCall !== 'undefined') _telnyxCall = null;
  if (typeof _fakeCallActive !== 'undefined') _fakeCallActive = false;
  if (typeof _outboundDialPending !== 'undefined') _outboundDialPending = false;
  if (typeof dialerStatus !== 'undefined' && (dialerStatus === 'on_call' || dialerStatus === 'calling')) {
    if (typeof handleCallEnd === 'function') handleCallEnd(Math.floor(typeof callSeconds === 'number' ? callSeconds : 0) || 0);
    else if (typeof setDialerStatus === 'function') setDialerStatus('wrapping');
  }
}

async function saveTerminFromSection() {
  const slot = _bookingSlot || window._selectedBookingSlot;
  const slotRequired = typeof mbAppointmentSlotRequired === 'function' && mbAppointmentSlotRequired();
  if (!slot && slotRequired) { toast('Önce takvimden bir slot seçin','err'); return; }
  const g = id => document.getElementById(id)?.value?.trim()||'';
  const requiredKeys = [...document.querySelectorAll('#termin-fields-section [data-required="1"]')].map((el) => el.getAttribute('data-tf-key')).filter(Boolean);
  const must = requiredKeys.length ? requiredKeys : ['hausart','baujahr','qm','heizung','alter_der_heizung'];
  const missing = must.filter((k) => !g('tf2-' + k));
  let needCustomer = false;
  try {
    const custCtx = await _getCustomerCtx(null);
    const apptCampId = currentContact?.campaign_id || (typeof selectedCampId !== 'undefined' ? selectedCampId : null);
    needCustomer = !!(custCtx?.mustSelect && typeof mbResolveApptCustomerId === 'function' && !mbResolveApptCustomerId('tf2-customer', apptCampId));
    const custEl = document.getElementById('tf2-customer');
    if (custEl) custEl.style.borderColor = needCustomer ? 'var(--red)' : '';
  } catch (e) {}
  _markMissingTerminFields(missing);
  if (missing.length || needCustomer) {
    toast('Randevu için zorunlu alanları doldurmalısınız', 'err', 4200);
    return;
  }
  if (!slot) {
    const packed = typeof terminNoteWithExtras === 'function' ? terminNoteWithExtras('tf2-note') : (document.getElementById('tf2-note')?.value || '');
    const out = document.getElementById('outcome-note');
    if (out) out.value = packed;
    if (currentContact) currentContact.notes = packed;
    if (typeof mbOutcomeCategory !== 'function' || mbOutcomeCategory(typeof mbFindOutcome === 'function' ? mbFindOutcome(selectedOutcome) : { key: selectedOutcome }) !== 'appointment') selectedOutcome = 'appointment';
    const ts = document.getElementById('termin-fields-section');
    if (ts) ts.style.display = 'none';
    if (typeof submitOutcome === 'function') await submitOutcome(false);
    if (typeof mbDeliverApptNotice === 'function') {
      mbDeliverApptNotice({
        campaignId: currentContact?.campaign_id || selectedCampId,
        phone: currentContact?.phone || '',
        name: `${currentContact?.first_name || ''} ${currentContact?.last_name || ''}`.trim(),
        firmId: currentUser?.firm_id,
        payload: {
          contact: {
            name: `${currentContact?.first_name || ''} ${currentContact?.last_name || ''}`.trim(),
            phone: currentContact?.phone || '',
            phone2: currentContact?.phone2 || '',
            address: currentContact?.address || '',
            plz: currentContact?.plz || '',
            city: currentContact?.city || '',
          },
          slot: null,
          notes: String(packed || '').slice(0, 2000),
          agent_name: currentUser?.name || '',
        },
      }).catch(() => {});
    }
    return;
  }
  const contact = currentContact || {};
  const saatNorm = (t) => t ? t.slice(0,5) : '10:00';
  try {
    const data = {
      slot_id: slot.id, contact_id: isValidUUID(contact.id) ? contact.id : null,
      agent_id: currentUser.id, campaign_id: takvimCampId||selectedCampId, firm_id: currentUser.firm_id,
      nachname: `${contact.first_name||''} ${contact.last_name||''}`.trim() || contact.phone || '—',
      telefonnummer: contact.phone||'', telefon2: contact.phone2||'',
      strasse: contact.address||'', plz: contact.plz||'', ortschaft: contact.city||'',
      ...terminColumnValues(),
      form_ek: { ...takvimCardExtras(contact, takvimCampOf(contact.campaign_id || takvimCampId || selectedCampId)), ...terminFormEk() },
      agent_notu: (document.getElementById('tf2-note')?.value || '').trim() || null, durum: 'qc_bekleniyor',
      customer_id: mbResolveApptCustomerId('tf2-customer', takvimCampId||selectedCampId||contact.campaign_id, slot.tarih),
      termin_tarih: `${slot.tarih}T${saatNorm(slot.baslangic_saat)}:00`
    };
    const created = await _createAppointmentWithCustomerFallback(data);
    const aid = Array.isArray(created) ? created[0]?.id : created?.id;
    await sb(`takvim_slots?id=eq.${slot.id}`,{method:'PATCH',prefer:'return=minimal',body:JSON.stringify({durum:'dolu',appointment_id:aid,kilitli_agent_id:null,kilitli_at:null})});
    mbForgetSlotHold();
    if (typeof ariaAfterCalendar === 'function') {
      void ariaAfterCalendar('book', { day: slot.tarih, saat: slot.baslangic_saat, campId: slot.campaign_id || takvimCampId });
    }
    const ts = document.getElementById('termin-fields-section');
    if (ts) ts.style.display = 'none';
    const badge = document.getElementById('termin-slot-badge');
    if (badge) badge.textContent = t('dial.slot_none');
    if (typeof mbOutcomeCategory !== 'function' || mbOutcomeCategory(typeof mbFindOutcome === 'function' ? mbFindOutcome(selectedOutcome) : { key: selectedOutcome }) !== 'appointment') selectedOutcome = 'appointment';
    if (isValidUUID(contact.id) && typeof sb === 'function') {
      await sb(`contacts?id=eq.${contact.id}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ status: 'appointment', locked_by: null, locked_at: null, last_called_at: new Date().toISOString() }),
      }).catch(() => {});
    }
    _releaseBookedContact(contact);
    toast('Randevu kaydedildi', 'ok', 1800);
    if (typeof opsCue === 'function') opsCue('slot');
    if (typeof mbDeliverApptNotice === 'function') {
      mbDeliverApptNotice({
        campaignId: data.campaign_id,
        phone: contact.phone || '',
        name: data.nachname,
        date: slot.tarih || '',
        time: saatNorm(slot.baslangic_saat),
        firmId: currentUser?.firm_id,
        payload: {
          appointment_id: aid || null,
          contact: { name: data.nachname, phone: contact.phone || '', phone2: contact.phone2 || '', address: contact.address || '', plz: contact.plz || '', city: contact.city || '' },
          slot: { date: slot.tarih || '', time: saatNorm(slot.baslangic_saat) },
          notes: String(data.agent_notu || '').slice(0, 2000),
          agent_name: currentUser?.name || '',
        },
      }).catch(() => {});
    }
    if (typeof submitOutcome === 'function') await submitOutcome(false);
    _bookingSlot = null;
    window._selectedBookingSlot = null;
    if (typeof switchContactTab === 'function') switchContactTab('info');
  } catch(e) {
    const msg = String(e?.message || e || '');
    if (/null value|not-null|23502/i.test(msg)) {
      toast('Randevu için zorunlu alanları doldurmalısınız', 'err', 4200);
      return;
    }
    toast('Hata: ' + msg, 'err');
    console.error(e);
  }
}

async function cancelTakvimBook(slotId) {
  await sb(`takvim_slots?id=eq.${slotId}&appointment_id=is.null`,{method:'PATCH',prefer:'return=minimal',body:JSON.stringify({durum:'bos',kilitli_agent_id:null,kilitli_at:null})}).catch(()=>{});
  if (!slotId || mbReadSlotHold() === String(slotId)) mbForgetSlotHold();
  _bookingSlot = null;
  closeModal('m-takvim-detail');
}

async function submitTakvimBook(slotId) {
  const custCtx = await _getCustomerCtx(null);
  if (!_validateCustomerSelection(custCtx, 'tf-customer', takvimCampId||selectedCampId||currentContact?.campaign_id)) return;
  const root = document.getElementById('takvim-detail-body');
  const missing = [...(root?.querySelectorAll('[data-takvim-required="1"]') || [])].filter((el) => !String(el.value || '').trim());
  if (missing.length) {
    toast('Zorunlu alanları doldurun!','err'); return;
  }
  const slot = _bookingSlot || takvimSlots.find(s=>s.id===slotId);
  try {
    // Fix 22007: baslangic_saat may be 'HH:MM:SS' from DB — normalize to 'HH:MM'
    const saatNorm = (t) => t ? t.slice(0,5) : '10:00';
    const { body, ek, contactExtra } = takvimCollectPatch(root, null);
    const data = {
      slot_id:slotId, contact_id:isValidUUID(currentContact?.id) ? currentContact.id : null,
      agent_id:currentUser.id, campaign_id:takvimCampId||selectedCampId, firm_id:currentUser.firm_id,
      ...body,
      nachname: body.nachname || `${currentContact?.first_name || ''} ${currentContact?.last_name || ''}`.trim() || currentContact?.phone || '—',
      telefonnummer: (() => {
        const raw = body.telefonnummer || currentContact?.phone || '';
        const glued = typeof mbSplitGluedPhones === 'function' ? mbSplitGluedPhones(raw) : { phone: raw, phone2: '' };
        return glued.phone || raw;
      })(),
      telefon2: body.telefon2 || (() => {
        const raw = body.telefonnummer || currentContact?.phone || '';
        const glued = typeof mbSplitGluedPhones === 'function' ? mbSplitGluedPhones(raw) : { phone2: '' };
        return glued.phone2 || currentContact?.phone2 || null;
      })(),
      form_ek: ek,
      agent_notu:(document.getElementById('tf-note')?.value || '').trim() || null, durum:'qc_bekleniyor',
      customer_id: mbResolveApptCustomerId('tf-customer', takvimCampId||selectedCampId||currentContact?.campaign_id, slot?.tarih),
      termin_tarih: slot ? `${slot.tarih}T${saatNorm(slot.baslangic_saat)}:00` : new Date().toISOString()
    };
    const created = await _createAppointmentWithCustomerFallback(data);
    const aid = Array.isArray(created) ? created[0]?.id : created?.id;
    await takvimSaveContactExtras(currentContact?.id, contactExtra);
    await sb(`takvim_slots?id=eq.${slotId}`,{method:'PATCH',prefer:'return=minimal',body:JSON.stringify({durum:'dolu',appointment_id:aid,kilitli_agent_id:null,kilitli_at:null})});
    mbForgetSlotHold();
    if (typeof ariaAfterCalendar === 'function') {
      void ariaAfterCalendar('book', { day: slot?.tarih, saat: slot?.baslangic_saat, campId: slot?.campaign_id || takvimCampId });
    }
    _bookingSlot = null;
    closeModal('m-takvim-detail');
    await loadTakvimSlots();
    toast('Randevu kaydedildi ✓','ok');
    if (typeof opsCue === 'function') opsCue('slot');
    if (typeof mbDeliverApptNotice === 'function') {
      mbDeliverApptNotice({
        campaignId: data.campaign_id,
        phone: data.telefonnummer,
        name: data.nachname,
        date: slot?.tarih || '',
        time: slot ? saatNorm(slot.baslangic_saat) : '',
        firmId: currentUser?.firm_id,
        payload: {
          appointment_id: aid || null,
          contact: { name: data.nachname, phone: data.telefonnummer, phone2: data.telefon2 || '', address: data.strasse || '', plz: data.plz || '', city: data.ortschaft || '' },
          slot: slot ? { date: slot.tarih || '', time: saatNorm(slot.baslangic_saat) } : null,
          notes: String(data.agent_notu || '').slice(0, 2000),
          agent_name: currentUser?.name || '',
        },
      }).catch(() => {});
    }
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

function tSay(key, fb) {
  const s = typeof t === 'function' ? t(key) : '';
  return s && s !== key ? s : (fb || '');
}

function escTs(v) {
  return typeof escapeHtml === 'function' ? escapeHtml(v) : String(v ?? '');
}

async function mbLoadWeekCustomerChoices(firmId) {
  let rows = [];
  try {
    if (firmId && typeof loadFirmCustomers === 'function') rows = await loadFirmCustomers(firmId, true);
    if (!rows?.length && firmId && typeof sb === 'function') {
      rows = await sb(`customers?firm_id=eq.${firmId}&is_active=eq.true&select=id,name,code&order=name.asc`) || [];
    }
  } catch (e) {
    rows = [];
  }
  rows = (rows || []).filter((c) => c?.id);
  if (!rows.length) {
    return { html: `<div style="font-size:12px;color:var(--text-3);">${escTs(tSay('cal.week.empty', 'Bu firmada müşteri yok. Önce Muhasebe ayarlarından ekleyin.'))}</div>` };
  }
  const camp = (typeof campaigns !== 'undefined' ? campaigns : []).find((c) => c.id === takvimCampId);
  const key = typeof mbFocusedWeekKey === 'function' ? mbFocusedWeekKey() : '';
  const map = typeof mbCampWeekCustomerMap === 'function' ? mbCampWeekCustomerMap(camp) : {};
  const stored = key && Object.prototype.hasOwnProperty.call(map, key) ? String(map[key] || '').trim() : '';
  const fallback = typeof mbCampDefaultCustomerId === 'function' ? (mbCampDefaultCustomerId(camp) || '') : '';
  let selected = stored === 'qc' ? 'qc' : (stored || fallback || 'qc');
  if (selected !== 'qc' && !rows.some((c) => String(c.id) === String(selected))) {
    selected = fallback && rows.some((c) => String(c.id) === String(fallback)) ? String(fallback) : 'qc';
  }
  const qcLabel = typeof campT === 'function'
    ? campT('camp.customer.qc', 'Tümü — Kalite kontrol seçer')
    : tSay('camp.customer.qc', 'Tümü — Kalite kontrol seçer');
  const opts = [`<option value="qc"${selected === 'qc' ? ' selected' : ''}>${escTs(qcLabel)}</option>`].concat(rows.map((c) => {
    const label = `${c.code ? c.code + ' · ' : ''}${c.name || ''}`.trim() || String(c.id);
    return `<option value="${escTs(c.id)}"${String(c.id) === String(selected) ? ' selected' : ''}>${escTs(label)}</option>`;
  }));
  return { html: `<select class="form-input" id="ts-week-customer">${opts.join('')}</select>` };
}

function mbWeekCustomerPatch(existingSettings) {
  const base = existingSettings && typeof existingSettings === 'object' ? existingSettings : {};
  const el = document.getElementById('ts-week-customer');
  if (!el) return base;
  const pick = String(el.value || '').trim() || 'qc';
  const key = typeof mbFocusedWeekKey === 'function' ? mbFocusedWeekKey() : '';
  if (!key) return base;
  const map = { ...(typeof mbCampWeekCustomerMap === 'function' ? mbCampWeekCustomerMap({ settings: base }) : {}) };
  map[key] = pick === 'qc' ? 'qc' : pick;
  return { ...base, week_customers: map };
}

async function openTakvimSettings() {
  if (typeof takvimReadOnlyStop === 'function' && takvimReadOnlyStop()) return;
  if (!takvimCampId) { toast(tSay('cal.set.needcamp', 'Önce kampanya seçin'), 'err'); return; }
  const c0 = (typeof campaigns !== 'undefined' && campaigns) ? campaigns.find((c) => c.id === takvimCampId) : null;
  const c0Settings = _objOrEmpty(c0?.settings);
  let resolvedFirmId = c0?.firm_id || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
  await ensureFirmTakvimDefaultsLoaded(resolvedFirmId);
  try {
    const rows = await sb(`campaigns?id=eq.${takvimCampId}&select=settings,firm_id`);
    const rowSettings = _objOrEmpty(rows?.[0]?.settings);
    const tk = _objOrEmpty(rowSettings?.takvim);
    resolvedFirmId = rows?.[0]?.firm_id || resolvedFirmId;
    const idx = (typeof campaigns !== 'undefined' && campaigns) ? campaigns.findIndex((c) => c.id === takvimCampId) : -1;
    if (idx >= 0) {
      campaigns[idx] = { ...campaigns[idx], settings: { ...c0Settings, ...rowSettings, takvim: tk }, firm_id: rows?.[0]?.firm_id || campaigns[idx].firm_id };
    }
  } catch (_) {}
  const cfg = getCampaignTakvimSettings();
  const weekCustomers = await mbLoadWeekCustomerChoices(resolvedFirmId);
  const old = document.getElementById('m-takvim-settings');
  if (old) old.remove();
  const m = document.createElement('div');
  m.id = 'm-takvim-settings';
  m.className = 'modal-overlay open';
  const dayNames = (typeof currentLang !== 'undefined' && currentLang === 'de')
    ? {pzt:'Montag',sal:'Dienstag',car:'Mittwoch',per:'Donnerstag',cum:'Freitag',cmt:'Samstag',paz:'Sonntag'}
    : {pzt:'Pazartesi',sal:'Salı',car:'Çarşamba',per:'Perşembe',cum:'Cuma',cmt:'Cumartesi',paz:'Pazar'};
  const slotOpts = [1, 2, 3, 4].map((n) =>
    `<option value="${n}"${cfg.slot_dur === n ? ' selected' : ''}>${n} ${escTs(tSay('cal.set.hour', 'saat'))}</option>`
  ).join('');
  m.innerHTML = `<div class="modal" style="max-width:560px;">
<div class="modal-hdr">
<div class="modal-title">${escTs(tSay('cal.set.title', 'Takvim ayarları'))}</div>
<button class="modal-close" onclick="this.closest('.modal-overlay').remove()">✕</button>
</div>
<div style="padding:16px 20px 10px;display:flex;flex-direction:column;gap:12px;">
<div style="display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid var(--border);padding-bottom:10px;">
<button type="button" class="btn btn-ghost btn-sm ts-tab-btn active" data-tab="work" onclick="setTakvimSettingsTab('work')">${escTs(tSay('cal.set.work', 'Çalışma düzeni'))}</button>
<button type="button" class="btn btn-ghost btn-sm ts-tab-btn" data-tab="slot" onclick="setTakvimSettingsTab('slot')">${escTs(tSay('cal.set.slots', 'Slot kuralları'))}</button>
<button type="button" class="btn btn-ghost btn-sm ts-tab-btn" data-tab="confirm" onclick="setTakvimSettingsTab('confirm')">${escTs(tSay('cal.set.confirm', 'Onay'))}</button>
<button type="button" class="btn btn-ghost btn-sm ts-tab-btn" data-tab="customer" onclick="setTakvimSettingsTab('customer')">${escTs(tSay('cal.week.tab', 'Müşteri'))}</button>
</div>

<div id="ts-tab-work" class="ts-tab-pane" style="display:flex;flex-direction:column;gap:14px;">
<div>
<div style="font-size:12px;font-weight:800;margin-bottom:8px;color:var(--text-2);">${escTs(tSay('cal.set.days', 'Çalışma günleri'))}</div>
<div style="display:flex;gap:4px;flex-wrap:wrap;" id="ts-days">
${Object.entries(dayNames).map(([k, v]) => {
  const on = cfg.active_days.includes(k);
  const st = on ? 'background:var(--accent);color:#fff;border-color:var(--accent)' : '';
  return '<button type="button" class="btn btn-ghost btn-sm ts-day-btn' + (on ? ' active' : '') + '" data-d="' + k + '"'
    + ' style="' + st + '"'
    + ' onclick="this.classList.toggle(\'active\');this.style.background=this.classList.contains(\'active\')?\'var(--accent)\':\'\';this.style.color=this.classList.contains(\'active\')?\'#fff\':\'\';this.style.borderColor=this.classList.contains(\'active\')?\'var(--accent)\':\'\';">'
    + v.slice(0, 3) + '</button>';
}).join('')}
</div>
</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
<div class="form-row">
<label class="form-label">${escTs(tSay('cal.when.start', 'Başlangıç'))}</label>
<input type="time" class="form-input" id="ts-start" step="60" value="${cfg.start_hour}">
</div>
<div class="form-row">
<label class="form-label">${escTs(tSay('cal.when.end', 'Bitiş'))}</label>
<input type="time" class="form-input" id="ts-end" step="60" value="${cfg.end_hour}">
</div>
</div>
<div class="form-row">
<label class="form-label">${escTs(tSay('cal.shift', 'Kaydırma adımı'))}</label>
<select class="form-input" id="ts-shift" style="width:140px;">${takvimShiftChoices().map((n) => `<option value="${n}"${cfg.shift_min === n ? ' selected' : ''}>${n} ${escTs(tSay('cal.shift.unit', 'dk'))}</option>`).join('')}</select>
<div style="font-size:11px;color:var(--text-3);margin-top:4px;">${escTs(tSay('cal.shift.help', 'Oklar slotu bu kadar dakika kaydırır. 10 seçilirse 10:10 gibi saatler de olur.'))}</div>
</div>
</div>

<div id="ts-tab-slot" class="ts-tab-pane" style="display:none;flex-direction:column;gap:14px;">
<div class="form-row">
<label class="form-label">${escTs(tSay('cal.set.dur', 'Slot süresi (saat)'))}</label>
<select class="form-input" id="ts-slot-dur">${slotOpts}</select>
</div>
<div class="form-row">
<label class="form-label">${escTs(tSay('cal.set.perday', 'Gün başına maks. slot'))}</label>
<input type="number" class="form-input" id="ts-max-slots" value="${cfg.max_slots}" min="1" max="40" style="width:80px;">
</div>
<div class="form-row">
<label class="form-label">${escTs(tSay('cal.clear.label', 'Boş slotları kaldır'))}</label>
<select class="form-input" id="ts-empty-clear">
${[
  ['off', tSay('cal.clear.off', 'Kapalı')],
  ['same_day', tSay('cal.clear.same', 'Aynı gün')],
  ['after_day', tSay('cal.clear.day', '1 gün sonra')],
  ['after_time', tSay('cal.clear.time', 'Saati geçince')],
  ['after_3', tSay('cal.clear.d3', '3 gün sonra')],
  ['after_7', tSay('cal.clear.d7', '7 gün sonra')],
].map(([value, label]) => `<option value="${value}"${cfg.empty_slot_clear === value ? ' selected' : ''}>${escTs(label)}</option>`).join('')}
</select>
<div style="font-size:11px;color:var(--text-3);margin-top:4px;line-height:1.45;">${escTs(tSay('cal.clear.help', 'Dolu ve kilitli slot durur. Aynı gün: 7’sinde duran 8’in boş slotu, takvim 8’ine dönünce kalkar. 1 gün sonra: 8’in boş slotu 9’unda kalkar. Saati geçince: bitiş saati geçen boş slot kalkar.'))}</div>
</div>
<label style="display:flex;align-items:flex-start;gap:8px;font-size:12px;cursor:pointer;">
<input type="checkbox" id="ts-lock-name" ${cfg.show_lock_name ? 'checked' : ''}>
<span>${escTs(tSay('cal.lockname', 'Kilitleyenin adı görünsün'))}<br><span style="color:var(--text-3);font-weight:500;">${escTs(tSay('cal.lockname.help', 'Açıksa bildirimde ve takvimde slotu kilitleyenin adı yazar. Kapalıysa temsilci yalnız kampanya, tarih ve saat görür. Yönetici adı yine görür.'))}</span></span>
</label>
</div>

<div id="ts-tab-confirm" class="ts-tab-pane" style="display:none;flex-direction:column;gap:14px;">
<label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
<input type="checkbox" id="ts-confirm-slot" ${cfg.confirm_new_slot !== false ? 'checked' : ''}> ${escTs(tSay('cal.set.ask', 'Yeni slot eklerken onay penceresi göster'))}
</label>
<div style="font-size:10px;color:var(--text-3);">${escTs(tSay('cal.set.ask_help', 'Kapalıysa hücreye tıklayınca doğrudan slot oluşturulur.'))}</div>
</div>

<div id="ts-tab-customer" class="ts-tab-pane" style="display:none;flex-direction:column;gap:10px;">
<div style="font-size:12px;font-weight:800;color:var(--text-2);">${escTs(mbWeekRangeLabel(takvimFmtD(takvimDate)) || '')}</div>
<div class="form-row">
<label class="form-label">${escTs(tSay('cal.week.customer', 'Bu haftanın müşterisi'))}</label>
${weekCustomers.html}
</div>
<div style="font-size:11px;color:var(--text-3);line-height:1.45;">${escTs(tSay('cal.week.hint', ''))}</div>
</div>
</div>
<div class="modal-footer">
<button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">${escTs(tSay('cal.set.cancel', 'İptal'))}</button>
<button class="btn btn-ghost" onclick="saveTakvimSettings(true)">${escTs(tSay('cal.set.all', 'Tümüne uygula'))}</button>
<button class="btn btn-primary" onclick="saveTakvimSettings(false)">${escTs(tSay('cal.set.save', 'Kaydet'))}</button>
</div>
</div>`;
  document.body.appendChild(m);
  m.style.zIndex = '1205';
}

async function renderTakvimSettingsResultColorRows(firmId) {
  const root = document.getElementById('m-takvim-settings');
  const host = document.getElementById('ts-result-color-rows');
  if (!root || !host) return;
  const fid = firmId || getActiveFirmId() || currentUser?.firm_id;
  root.dataset.firmId = fid || '';
  if (!fid) {
    host.innerHTML = `<div style="font-size:12px;color:var(--text-3);">${escTs(t('appt.firm.none'))}</div>`;
    return;
  }
  const rows = await loadFirmAppointmentResults(fid, true).catch(() => defaultAppointmentResults());
  const safe = Array.isArray(rows) && rows.length ? rows : defaultAppointmentResults();
  host.innerHTML = safe.map((r, i) => {
    const color = /^#[0-9A-Fa-f]{6}$/.test(String(r.color || '').trim()) ? String(r.color).trim() : '#64748b';
    const label = String((typeof mbResultLabel === 'function' ? mbResultLabel(r.key, r.label, r.label_de) : r.label) || r.key || '').trim();
    return `<div style="display:grid;grid-template-columns:1fr 88px;gap:10px;align-items:center;">
<div style="font-size:12px;font-weight:700;color:var(--text-2);">${label}</div>
<input type="color" class="form-input ts-result-color" data-key="${r.key}" value="${color}" style="width:84px;height:36px;padding:2px;">
</div>`;
  }).join('');
}

function setTakvimSettingsTab(tabId) {
  const root = document.getElementById('m-takvim-settings');
  if (!root) return;
  const panes = root.querySelectorAll('.ts-tab-pane');
  panes.forEach((pane) => {
    pane.style.display = pane.id === `ts-tab-${tabId}` ? 'flex' : 'none';
  });
  const tabs = root.querySelectorAll('.ts-tab-btn');
  tabs.forEach((btn) => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    btn.style.background = active ? 'var(--accent)' : '';
    btn.style.color = active ? '#fff' : '';
    btn.style.borderColor = active ? 'var(--accent)' : '';
  });
}

function _objOrEmpty(v) {
  if (v && typeof v === 'object') return v;
  if (typeof v === 'string') {
    try { return JSON.parse(v) || {}; } catch (_) { return {}; }
  }
  return {};
}

async function saveTakvimSettings(applyAll = false) {
  if (!takvimCampId) { toast(tSay('cal.set.nocamp', 'Kampanya seçili değil'), 'err'); return; }
  const prevCfg = getCampaignTakvimSettings();
  const activeDays = [...document.querySelectorAll('.ts-day-btn.active')].map(b=>b.dataset.d);
  if (!activeDays.length) { toast(tSay('cal.set.needday', 'En az bir çalışma günü seçin'), 'warn'); return; }
  const start    = document.getElementById('ts-start')?.value    || '08:00';
  const end      = document.getElementById('ts-end')?.value      || '20:00';
  const shift_min = takvimShiftMin(document.getElementById('ts-shift')?.value);
  const dur      = parseInt(document.getElementById('ts-slot-dur')?.value||'2');
  const maxSlots = parseInt(document.getElementById('ts-max-slots')?.value||'5');
  const bosColor = prevCfg.bos_color || '#3b82f6';
  const confirm_new_slot = !!document.getElementById('ts-confirm-slot')?.checked;
  const show_lock_name = !!document.getElementById('ts-lock-name')?.checked;
  const empty_slot_clear = typeof mbEmptySlotClearMode === 'function'
    ? mbEmptySlotClearMode(document.getElementById('ts-empty-clear')?.value)
    : 'off';
  const { startH, endH, startM, endM, ...keptTakvim } = prevCfg;
  const takvimSettings = {
    ...keptTakvim,
    active_days: activeDays,
    start_hour: start,
    end_hour: end,
    shift_min,
    slot_dur: dur,
    max_slots: maxSlots,
    bos_color: bosColor,
    confirm_new_slot,
    show_lock_name,
    empty_slot_clear
  };
  if (prevCfg.bos_color_from) takvimSettings.bos_color_from = prevCfg.bos_color_from;
  try {
    const modal = document.getElementById('m-takvim-settings');
    const fid = modal?.dataset?.firmId || getActiveFirmId() || currentUser?.firm_id;

    if (applyAll) {
      if (!fid) { toast(tSay('cal.set.nofirm', 'Firma bilgisi eksik'), 'err'); return; }
      const firmCamps = await sb(`campaigns?firm_id=eq.${fid}&select=id,settings`);
      for (const c of (firmCamps || [])) {
        const st = _objOrEmpty(c?.settings);
        await sb(`campaigns?id=eq.${c.id}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: JSON.stringify({ settings: { ...st, takvim: takvimSettings } })
        });
        const idx = (typeof campaigns !== 'undefined' && campaigns) ? campaigns.findIndex((x) => x.id === c.id) : -1;
        if (idx >= 0) campaigns[idx].settings = { ..._objOrEmpty(campaigns[idx].settings), takvim: takvimSettings };
      }
    } else {
      const camps = await sb(`campaigns?id=eq.${takvimCampId}&select=settings`);
      const existingSettings = _objOrEmpty(camps?.[0]?.settings);
      await sb(`campaigns?id=eq.${takvimCampId}`, {
        method: 'PATCH', prefer: 'return=minimal',
        body: JSON.stringify({ settings: { ...existingSettings, takvim: takvimSettings } })
      });
      const verifyRows = await sb(`campaigns?id=eq.${takvimCampId}&select=id,settings,firm_id&limit=1`);
      const savedSettings = _objOrEmpty(verifyRows?.[0]?.settings);
      const savedTakvim = _objOrEmpty(savedSettings.takvim);
      const idx = (typeof campaigns !== 'undefined' && campaigns) ? campaigns.findIndex((c) => c.id === takvimCampId) : -1;
      if (idx >= 0) {
        campaigns[idx].settings = {
          ..._objOrEmpty(campaigns[idx].settings),
          ...savedSettings,
          takvim: {
            ...takvimSettings,
            ...savedTakvim
          }
        };
        if (verifyRows?.[0]?.firm_id) campaigns[idx].firm_id = verifyRows[0].firm_id;
      }
    }
    const fresh = await sb(`campaigns?id=eq.${takvimCampId}&select=settings`);
    const weekBase = _objOrEmpty(fresh?.[0]?.settings);
    const withWeek = mbWeekCustomerPatch(weekBase);
    if (withWeek.week_customers) {
      await sb(`campaigns?id=eq.${takvimCampId}`, {
        method: 'PATCH', prefer: 'return=minimal',
        body: JSON.stringify({ settings: withWeek }),
      });
      const idxWeek = (typeof campaigns !== 'undefined' && campaigns) ? campaigns.findIndex((c) => c.id === takvimCampId) : -1;
      if (idxWeek >= 0) {
        campaigns[idxWeek].settings = { ..._objOrEmpty(campaigns[idxWeek].settings), ...withWeek };
      }
    }
    document.getElementById('m-takvim-settings')?.remove();
    toast(applyAll ? tSay('cal.set.saved_all', 'Takvim ayarları tüm kampanyalara uygulandı ✓') : tSay('cal.set.saved', 'Takvim ayarları kaydedildi ✓'), 'ok');
    if (takvimCampId) await loadTakvimSlots();
  } catch(e) { toast('Hata: '+e.message, 'err'); }
}

function openBulkSlotModal() {
  if (typeof takvimReadOnlyStop === 'function' && takvimReadOnlyStop()) return;
  if (!takvimCampId) { toast(tSay('cal.set.needcamp', 'Önce kampanya seçin'), 'err'); return; }
  openModal('m-bulk-slot');
}

async function saveBulkSlots() {
  const days = [...document.querySelectorAll('.bulk-day.active')].map(b=>parseInt(b.dataset.d));
  if (!days.length) { toast('En az 1 gün seçin','err'); return; }
  const count = parseInt(document.getElementById('bulk-count').value);
  const st = document.getElementById('bulk-start').value||'10:00';
  const [sh,sm] = st.split(':').map(Number);
  const hours = Array.from({length:count},(_,i)=>String(sh+i*2).padStart(2,'0')+':'+String(sm).padStart(2,'0'));
  const monday = takvimGetMonday(takvimDate);
  const slots = [];
  days.forEach(d=>{
    const dt = new Date(monday); dt.setDate(dt.getDate()+(d-1));
    const ds = takvimFmtD(dt);
    const job = typeof jmJobPickOn === 'function' && jmJobPickOn();
    hours.forEach(h=>slots.push({campaign_id:takvimCampId,firm_id:currentUser.firm_id,tarih:ds,baslangic_saat:h,bitis_saat:takvimAddHours(h,takvimSlotDurHours()),durum:'bos',gun_kapali:false,job_offer:!!job}));
  });
  try {
    const created = await sb('takvim_slots',{method:'POST',prefer:'return=representation',body:JSON.stringify(slots)});
    if (typeof jmJobPickOn === 'function' && jmJobPickOn() && typeof jmNoteJobSlot === 'function') {
      (Array.isArray(created) ? created : []).forEach((row) => jmNoteJobSlot(row.id));
    }
    closeModal('m-bulk-slot');
    await loadTakvimSlots();
    toast(currentLang === 'de' ? `${slots.length} Slots hinzugefügt ✓` : `${slots.length} slot eklendi ✓`, 'ok');
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

function takvimAdminRandevuEkle(slot) {
  if (!slot || slot.durum !== 'bos' || slot.gun_kapali) return;
  _bookingSlot = slot;
  openTakvimBookForm(slot);
}

async function takvimAdminKilitle(slot) {
  if (!slot || slot.durum !== 'bos' || slot.gun_kapali) return;
  if (!mbIsFirmAdmin()) return;
  try {
    await sb(`takvim_slots?id=eq.${slot.id}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({
        durum: 'kilitli',
        kilitli_agent_id: currentUser.id,
        kilitli_at: mbPlainLockStamp()
      })
    });
    await loadTakvimSlots();
    toast('Slot kilitlendi ✓', 'ok');
  } catch (e) {
    toast('Hata: ' + e.message, 'err');
  }
}

async function openTakvimChangeCampaignModal(slot, appt) {
  if (!mbIsFirmAdmin()) return;
  document.getElementById('m-takvim-change-campaign')?.remove();
  const firmId = appt?.firm_id || slot?.firm_id || currentUser?.firm_id;
  if (!firmId) {
    toast('Firma bilgisi eksik', 'err');
    return;
  }
  let rows =
    typeof campaigns !== 'undefined' && Array.isArray(campaigns)
      ? campaigns.filter(
          (c) =>
            String(c.firm_id || '') === String(firmId) &&
            String(c.status || 'active').toLowerCase() === 'active'
        )
      : [];
  if (!rows.length) {
    rows = (await sb(`campaigns?firm_id=eq.${firmId}&status=eq.active&select=id,name&order=name.asc`).catch(() => [])) || [];
  }
  if (!rows.length) {
    toast('Aktif kampanya bulunamadı', 'warn');
    return;
  }
  const cur = String(appt?.campaign_id || slot?.campaign_id || takvimCampId || '');
  const say = typeof t === 'function' ? t : (k) => k;
  const m = document.createElement('div');
  m.id = 'm-takvim-change-campaign';
  m.className = 'modal-overlay open';
  m.innerHTML =
    '<div class="modal" style="max-width:420px;">' +
    `<div class="modal-hdr"><div class="modal-title">${say('cal.camp.title')}</div>` +
    '<button type="button" class="modal-close" onclick="document.getElementById(\'m-takvim-change-campaign\')?.remove()">✕</button></div>' +
    '<div style="padding:16px 20px;display:flex;flex-direction:column;gap:12px;">' +
    `<div class="form-row"><label class="form-label">${say('cal.camp.new')}</label>` +
    '<select class="form-input" id="tcc-sel">' +
    rows
      .map((c) => {
        const nm = String(c.name || '').replace(/[<>&"']/g, '');
        return `<option value="${c.id}" ${String(c.id) === cur ? 'selected' : ''}>${nm}</option>`;
      })
      .join('') +
    '</select></div>' +
    `<div style="font-size:11px;color:var(--text-3);">${say('cal.camp.hint')}</div></div>` +
    '<div class="modal-footer">' +
    `<button type="button" class="btn btn-ghost" onclick="document.getElementById('m-takvim-change-campaign')?.remove()">${say('cal.move.cancel')}</button>` +
    `<button type="button" class="btn btn-primary" onclick="takvimSaveChangeCampaign('${slot.id}','${appt.id}')">${say('cal.detail.save')}</button>` +
    '</div></div>';
  document.body.appendChild(m);
}

async function takvimSaveChangeCampaign(slotId, apptId) {
  const sel = document.getElementById('tcc-sel');
  const newId = sel?.value;
  if (!newId) {
    toast('Kampanya seçin', 'warn');
    return;
  }
  try {
    await sb(`appointments?id=eq.${apptId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ campaign_id: newId })
    });
    await sb(`takvim_slots?id=eq.${slotId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ campaign_id: newId })
    });
    document.getElementById('m-takvim-change-campaign')?.remove();
    toast('Kampanya güncellendi ✓', 'ok');
    await loadTakvimSlots();
  } catch (e) {
    toast('Hata: ' + e.message, 'err');
  }
}

function _takvimAddDays(dateObj, deltaDays) {
  const d = new Date(dateObj);
  d.setDate(d.getDate() + deltaDays);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Taşıma hedefi için ekrandaki haftadan bağımsız geniş aralıkta boş slotlar */
async function takvimFetchEmptySlotsForMove(campaignId, centerDate) {
  const c = centerDate instanceof Date ? new Date(centerDate) : new Date(centerDate);
  if (Number.isNaN(c.getTime())) c.setTime(Date.now());
  c.setHours(0, 0, 0, 0);
  const startD = takvimFmtD(_takvimAddDays(c, -42));
  const endD = takvimFmtD(_takvimAddDays(c, 84));
  const q = `takvim_slots?campaign_id=eq.${campaignId}&durum=eq.bos&gun_kapali=eq.false&tarih=gte.${startD}&tarih=lte.${endD}&order=tarih.asc,baslangic_saat.asc&select=id,tarih,baslangic_saat,bitis_saat,campaign_id,durum,gun_kapali,alta_tasindi,appointment_id`;
  const rows = await sb(q);
  const list = Array.isArray(rows) ? rows : [];
  return list.filter(
    (s) =>
      s &&
      s.durum === 'bos' &&
      !s.gun_kapali &&
      !s.alta_tasindi &&
      (s.appointment_id == null || s.appointment_id === '')
  );
}

async function takvimExecuteMoveAppointment(fromSlotId, toSlotId, apptId) {
  const chk = await sb(`takvim_slots?id=eq.${toSlotId}&select=id,durum,appointment_id,tarih,baslangic_saat&limit=1`);
  const t = chk?.[0];
  if (!t || t.durum !== 'bos' || (t.appointment_id != null && String(t.appointment_id) !== '')) {
    toast('Hedef slot artık uygun değil; takvimi yenileyin.', 'warn');
    return false;
  }
  const srcRows = await sb(`takvim_slots?id=eq.${fromSlotId}&select=id,durum,appointment_id&limit=1`);
  const s0 = srcRows?.[0];
  if (!s0 || s0.durum !== 'dolu' || String(s0.appointment_id || '') !== String(apptId)) {
    toast('Kaynak slot güncellenmiş; takvimi yenileyin.', 'warn');
    return false;
  }
  const emptyPatch = {
    durum: 'bos',
    appointment_id: null,
    alta_tasindi: false,
    kilitli_agent_id: null,
    kilitli_at: null
  };
  const fillPatch = {
    durum: 'dolu',
    appointment_id: apptId,
    alta_tasindi: false,
    kilitli_agent_id: null,
    kilitli_at: null
  };
  let destFilled = false;
  try {
    await sb(`takvim_slots?id=eq.${fromSlotId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify(emptyPatch)
    });
    await sb(`takvim_slots?id=eq.${toSlotId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify(fillPatch)
    });
    destFilled = true;
    const saat = String(t.baslangic_saat || '00:00').slice(0, 5);
    await sb(`appointments?id=eq.${apptId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ slot_id: toSlotId, termin_tarih: `${t.tarih}T${saat}:00` })
    });
    return true;
  } catch (e) {
    if (destFilled) {
      await sb(`takvim_slots?id=eq.${toSlotId}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify(emptyPatch)
      }).catch(() => {});
    }
    await sb(`takvim_slots?id=eq.${fromSlotId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify(fillPatch)
    }).catch(() => {});
    toast('Taşıma hatası: ' + e.message, 'err');
    return false;
  }
}

function takvimStartMovePickFromModal(fromSlotId, apptId, campaignId) {
  document.getElementById('m-takvim-move-appt')?.remove();
  window._takvimMovePick = { fromSlotId, apptId, campaignId: String(campaignId || '') };
  document.body.classList.add('takvim-move-pick');
  toast('Taşımak için aynı kampanyadaki boş slota tıklayın.', 'ok');
}

async function openTakvimMoveAppointmentModal(slot, appt) {
  if (!mbIsFirmAdmin()) return;
  document.getElementById('m-takvim-move-appt')?.remove();
  const camp = String(slot.campaign_id || takvimCampId || '');
  if (!camp) {
    toast('Kampanya bilgisi yok', 'warn');
    return;
  }
  const sid = slot.id;
  const aid = appt.id;
  const say = typeof t === 'function' ? t : (k) => k;
  const m = document.createElement('div');
  m.id = 'm-takvim-move-appt';
  m.className = 'modal-overlay open';
  m.innerHTML =
    '<div class="modal" style="max-width:440px;">' +
    `<div class="modal-hdr"><div class="modal-title">${say('cal.move.title')}</div>` +
    '<button type="button" class="modal-close" onclick="document.getElementById(\'m-takvim-move-appt\')?.remove()">✕</button></div>' +
    '<div style="padding:16px 20px;display:flex;flex-direction:column;gap:12px;" id="tma-body">' +
    `<div style="font-size:13px;color:var(--text-2);">${say('cal.move.loading')}</div></div>` +
    '<div class="modal-footer" id="tma-footer" style="display:none;">' +
    `<button type="button" class="btn btn-ghost" onclick="document.getElementById('m-takvim-move-appt')?.remove()">${say('cal.move.cancel')}</button>` +
    `<button type="button" class="btn btn-primary" onclick="takvimSaveMoveAppointment('${sid}','${aid}')">${say('cal.move.go')}</button>` +
    '</div></div>';
  document.body.appendChild(m);
  let center = takvimDate;
  if (slot.tarih && /^\d{4}-\d{2}-\d{2}$/.test(String(slot.tarih))) {
    const p = String(slot.tarih).split('-').map(Number);
    center = new Date(p[0], p[1] - 1, p[2]);
    center.setHours(0, 0, 0, 0);
  }
  let targets = [];
  try {
    targets = (await takvimFetchEmptySlotsForMove(camp, center)).filter((s) => s.id !== sid);
  } catch (e) {
    const body = document.getElementById('tma-body');
    if (body) body.innerHTML = `<div style="color:var(--red);font-size:13px;">${typeof t === 'function' ? t('cal.move.fail') : 'Yüklenemedi: '}${String(e.message || e)}</div>`;
    return;
  }
  const body = document.getElementById('tma-body');
  const footer = document.getElementById('tma-footer');
  if (!targets.length) {
    if (body) {
      const say = typeof t === 'function' ? t : (k) => k;
      body.innerHTML =
        `<div style="font-size:13px;color:var(--text-2);line-height:1.45;">${say('cal.move.none')}</div>` +
        `<div style="margin-top:12px;"><button type="button" class="btn btn-primary" onclick="takvimStartMovePickFromModal('${sid}','${aid}','${camp}')">${say('cal.move.pick')}</button></div>`;
    }
    if (footer) footer.style.display = 'none';
    return;
  }
  const byDate = new Map();
  targets.forEach((s) => {
    const k = s.tarih || '';
    if (!byDate.has(k)) byDate.set(k, []);
    byDate.get(k).push(s);
  });
  let opts = '';
  for (const [d, arr] of byDate) {
    opts +=
      `<optgroup label="${d}">` +
      arr
        .map(
          (s) =>
            `<option value="${s.id}">${String(s.baslangic_saat || '').slice(0, 5)}–${String(s.bitis_saat || '').slice(0, 5)}</option>`
        )
        .join('') +
      '</optgroup>';
  }
  if (body) {
    const say = typeof t === 'function' ? t : (k) => k;
    body.innerHTML =
      `<div class="form-row"><label class="form-label">${say('cal.move.target')}</label>` +
      '<select class="form-input" id="tma-sel">' +
      opts +
      '</select></div>' +
      `<div style="font-size:11px;color:var(--text-3);">${say('cal.move.hint')}</div>` +
      `<div style="margin-top:10px;"><button type="button" class="btn btn-ghost" onclick="takvimStartMovePickFromModal('${sid}','${aid}','${camp}')">${say('cal.move.click')}</button></div>`;
  }
  if (footer) footer.style.display = '';
}

async function takvimSaveMoveAppointment(fromSlotId, apptId) {
  const toId = document.getElementById('tma-sel')?.value;
  if (!toId) {
    toast('Hedef slot seçin', 'warn');
    return;
  }
  if (!(await mbConfirm('Randevu seçilen boş slota taşınsın mı?', 'Randevuyu taşı'))) return;
  const from = (takvimSlots || []).find((s) => s.id === fromSlotId);
  const to = (takvimSlots || []).find((s) => s.id === toId);
  const ok = await takvimExecuteMoveAppointment(fromSlotId, toId, apptId);
  if (!ok) return;
  if (typeof ariaAfterCalendar === 'function') {
    void ariaAfterCalendar('move', {
      fromDay: from?.tarih,
      fromSaat: from?.baslangic_saat,
      toDay: to?.tarih,
      toSaat: to?.baslangic_saat,
      campId: to?.campaign_id || from?.campaign_id,
    });
  }
  takvimClearMovePickMode();
  document.getElementById('m-takvim-move-appt')?.remove();
  await loadTakvimSlots();
  toast('Randevu taşındı ✓', 'ok');
}
