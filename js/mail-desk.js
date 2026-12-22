// Firma mektubu: her firma kendi metnini kaydeder. Gönderim kenar fonksiyonundadır.

const MB_WT_FIRM = '00000000-0000-0000-0000-000000000001';

function mailSay(tr, de) {
  return (typeof currentLang !== 'undefined' && currentLang === 'de') ? de : tr;
}

function mailEsc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function mailHttps(raw) {
  try {
    const url = new URL(String(raw || '').trim());
    return url.protocol === 'https:' ? url.toString() : '';
  } catch (e) {
    return '';
  }
}

function mailDefaultLetter(firmName, firmId) {
  if (String(firmId || '') === MB_WT_FIRM) {
    return {
      subject: 'Ihre Terminbestätigung: Beratung zur modernen Wärmepumpe',
      headline: 'Ihre Terminbestätigung: Beratung zur modernen Wärmepumpe',
      body: 'Guten Tag {ad} {soyad},\n\nvielen Dank für Ihr Interesse an einer zukunftssicheren und energieeffizienten Heizlösung. Hiermit bestätigen wir Ihnen gerne unseren gemeinsamen Beratungstermin.\n\nWir werden am {tarih} um {saat} Uhr an folgender Adresse für Sie vor Ort sein:\n\n{adres}\n\nIm Gespräch zeigen wir Ihnen, wie Sie mit einer modernen Wärmepumpe Ihre Heizkosten langfristig senken und einen Beitrag zum Umweltschutz leisten können. Wir analysieren Ihre Situation und finden gemeinsam die optimale Lösung für Ihr Zuhause.\n\nBei Fragen oder zur Terminverschiebung erreichen Sie uns jederzeit.\n\nWir freuen uns sehr auf das Gespräch mit Ihnen.\n\nMit freundlichen Grüßen',
      phone: '+49 692 009 400 90',
      email: 'kontakt@waermetechnikdeutschland.com',
      web: 'https://www.waermetechnikdeutschland.com',
      signature: 'WärmeTechnik Deutschland',
      header_image: 'https://static.wixstatic.com/media/b703ca_fe44d8296873474b9e46130f3533dde2~mv2.png',
      footer_image: 'https://static.wixstatic.com/media/b703ca_8b1190e53a2742528c7499a1854dd1bd~mv2.png',
      from_name: 'WärmeTechnik Deutschland',
      from_email: 'kontakt@waermetechnikdeutschland.com',
    };
  }
  const name = String(firmName || '').trim() || 'Unser Team';
  return {
    subject: 'Ihre Terminbestätigung',
    headline: 'Ihre Terminbestätigung',
    body: 'Guten Tag {ad} {soyad},\n\nvielen Dank für Ihr Interesse. Hiermit bestätigen wir Ihnen gerne unseren gemeinsamen Beratungstermin.\n\nWir werden am {tarih} um {saat} Uhr an folgender Adresse für Sie vor Ort sein:\n\n{adres}\n\nBei Fragen oder zur Terminverschiebung erreichen Sie uns jederzeit.\n\nWir freuen uns sehr auf das Gespräch mit Ihnen.\n\nMit freundlichen Grüßen',
    phone: '',
    email: '',
    web: '',
    signature: name,
    header_image: '',
    footer_image: '',
    from_name: name,
    from_email: '',
  };
}

function mailMergeLetter(saved, firmName, firmId) {
  const base = mailDefaultLetter(firmName, firmId);
  const src = saved && typeof saved === 'object' ? saved : {};
  const out = { ...base };
  Object.keys(base).forEach((key) => {
    if (src[key] != null && String(src[key]).trim() !== '') out[key] = String(src[key]);
  });
  return out;
}

function mailFill(text, bag) {
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const hint = de
    ? { ad: 'Vorname', soyad: 'Nachname', tarih: 'Datum', saat: 'Uhrzeit', adres: 'Adresse', firma: 'Firma' }
    : { ad: 'Ad', soyad: 'Soyad', tarih: 'Tarih', saat: 'Saat', adres: 'Adres', firma: 'Firma' };
  return mailEsc(text).replace(/\{(ad|soyad|tarih|saat|adres|firma)\}/g, (_, key) => (
    bag[key]
      ? mailEsc(bag[key])
      : `<span style="background:#fff4d6;color:#8a6d1d;border-radius:4px;padding:0 4px;font-size:.92em;">[${hint[key]}]</span>`
  ));
}

function mailLetterHtml(letter, bag) {
  const head = mailHttps(letter.header_image);
  const foot = mailHttps(letter.footer_image);
  const paras = String(letter.body || '').split(/\n{2,}/).map((part) => `<p style="margin:0 0 12px;">${mailFill(part, bag).replace(/\n/g, '<br>')}</p>`).join('');
  const lines = [];
  const tel = String(letter.phone || '').replace(/[^\d+]/g, '');
  if (letter.phone && tel) lines.push(`Telefon: <a href="tel:${mailEsc(tel)}" style="color:#0b6e4f;">${mailEsc(letter.phone)}</a>`);
  if (letter.email) lines.push(`E-Mail: <a href="mailto:${mailEsc(letter.email)}" style="color:#0b6e4f;">${mailEsc(letter.email)}</a>`);
  const web = mailHttps(letter.web);
  if (web) lines.push(`Web: <a href="${mailEsc(web)}" style="color:#0b6e4f;">${mailEsc(letter.web)}</a>`);
  const contact = lines.length
    ? `<div style="margin:16px 0;padding:14px 16px;background:#f0faf6;border-left:4px solid #00c896;border-radius:0 8px 8px 0;font-size:13px;line-height:1.6;">${lines.join('<br>')}</div>`
    : '';
  return `<div style="max-width:500px;margin:0 auto;background:#fff;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden;font-family:Arial,sans-serif;color:#333;font-size:14px;line-height:1.55;">
${head ? `<img src="${mailEsc(head)}" alt="" style="width:100%;display:block;">` : ''}
<div style="padding:20px 20px 4px;"><h2 style="margin:0;color:#0b6e4f;font-size:18px;line-height:1.35;">${mailFill(letter.headline, bag)}</h2></div>
<div style="padding:10px 20px 24px;">${paras}${contact}<p style="margin:20px 0 0;font-weight:700;color:#0b6e4f;">${mailFill(letter.signature, bag)}</p></div>
${foot ? `<img src="${mailEsc(foot)}" alt="" style="width:100%;display:block;">` : ''}
</div>`;
}

function mailReadForm() {
  const date = document.getElementById('mail-date')?.value || '';
  const parts = date.split('-');
  return {
    ad: document.getElementById('mail-ad')?.value.trim() || '',
    soyad: document.getElementById('mail-soyad')?.value.trim() || '',
    email: document.getElementById('mail-email')?.value.trim() || '',
    tarih: parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : '',
    saat: (document.getElementById('mail-time')?.value || '').slice(0, 5),
    adres: document.getElementById('mail-address')?.value.trim() || '',
    date,
  };
}

function mailBag(form, firmName) {
  return { ad: form.ad, soyad: form.soyad, tarih: form.tarih, saat: form.saat, adres: form.adres, firma: firmName || '' };
}

let _mail = { letter: null, firmName: '', firmId: '', upcoming: [], past: [], sent: [], tab: 'wait', apptId: '', loadError: '' };

function mailSyncSend() {
  const btn = document.getElementById('mail-send-btn');
  if (!btn) return;
  const form = mailReadForm();
  const ok = !!(form.ad && form.email.includes('@') && form.tarih && form.saat && form.adres);
  btn.disabled = !ok;
  btn.title = ok ? '' : mailSay('Ad, e-posta, tarih, saat ve adres gerekli', 'Name, E-Mail, Datum, Uhrzeit und Adresse sind nötig');
}

function mailPreview() {
  mailSyncSend();
  const host = document.getElementById('mail-preview');
  if (!host || !_mail.letter) return;
  host.innerHTML = mailLetterHtml(_mail.letter, mailBag(mailReadForm(), _mail.firmName));
}

function mailSplitName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { ad: '', soyad: '' };
  if (parts.length === 1) return { ad: parts[0], soyad: '' };
  return { ad: parts[0], soyad: parts.slice(1).join(' ') };
}

function mailAddress(row) {
  return [row?.strasse, [row?.plz, row?.ortschaft].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

function mailWhen(iso) {
  const raw = String(iso || '');
  const day = typeof mbBerlinDay === 'function' ? mbBerlinDay(raw) : raw.slice(0, 10);
  const time = typeof mbFormatWall === 'function'
    ? String(mbFormatWall(raw, { hour: '2-digit', minute: '2-digit' }) || '').slice(-5)
    : raw.slice(11, 16);
  return { day: day || raw.slice(0, 10), time: /^\d{2}:\d{2}$/.test(time) ? time : '' };
}

function mailPaintLists() {
  const q = String(document.getElementById('mail-search')?.value || '').toLocaleLowerCase('tr');
  const hit = (row) => !q || String(row.search || '').includes(q);
  const wait = document.getElementById('mail-wait-list');
  const past = document.getElementById('mail-past-list');
  const sent = document.getElementById('mail-sent-list');
  const pastWrap = document.getElementById('mail-past-wrap');
  const sentOn = _mail.tab === 'sent';
  if (wait) wait.hidden = sentOn;
  if (pastWrap) pastWrap.hidden = sentOn;
  if (sent) sent.hidden = !sentOn;
  const item = (row, kind) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'mail-item' + (row.id && row.id === _mail.apptId ? ' is-on' : '');
    el.innerHTML = kind === 'sent'
      ? `<b>${mailEsc(row.name || row.email)}</b><small>${mailEsc(row.email || '')}</small><em>${mailEsc(row.when || '')}</em>`
      : `<b>${mailEsc(row.name || '—')}</b><small>${mailEsc(row.adres || mailSay('Adres yok', 'Keine Adresse'))}</small><em>${mailEsc(row.label || '')}</em>`;
    el.onclick = () => mailPick(row, kind);
    return el;
  };
  if (wait) {
    const rows = _mail.upcoming.filter(hit);
    const empty = _mail.loadError || mailSay('Yaklaşan randevu yok', 'Keine kommenden Termine');
    wait.replaceChildren(...(rows.length ? rows.map((row) => item(row, 'wait')) : [mailEmpty(empty)]));
  }
  if (past) {
    const rows = _mail.past.filter(hit);
    past.replaceChildren(...rows.map((row) => item(row, 'wait')));
  }
  const count = document.getElementById('mail-past-count');
  if (count) count.textContent = `(${_mail.past.length})`;
  if (sent) {
    const rows = _mail.sent.filter(hit);
    sent.replaceChildren(...(rows.length ? rows.map((row) => item(row, 'sent')) : [mailEmpty(mailSay('Gönderilmiş mail yok', 'Keine gesendeten E-Mails'))]));
  }
}

function mailEmpty(text) {
  const el = document.createElement('div');
  el.className = 'mail-empty';
  el.textContent = text;
  return el;
}

function mailRowFromAppt(appt) {
  if (!appt?.id) return null;
  const when = mailWhen(appt.termin_tarih);
  const name = String(appt.nachname || '').trim() || String(appt.vorname || '').trim();
  const adres = mailAddress(appt);
  return {
    id: appt.id,
    name,
    adres,
    day: when.day,
    time: when.time,
    label: `${String(when.day || '').split('-').reverse().join('.')} ${when.time}`.trim(),
    search: `${name} ${adres}`.toLocaleLowerCase('tr'),
  };
}

function openMailForAppt(appt) {
  if (!appt?.id) return;
  window._mailFocusAppt = appt;
  if (typeof closeTakvimOverlay === 'function') closeTakvimOverlay();
  if (typeof closeModal === 'function') closeModal('m-takvim-detail');
  if (typeof navigate === 'function') navigate('mail');
}

function mailApplyFocus(appt) {
  const row = mailRowFromAppt(appt);
  if (!row) return;
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const known = _mail.upcoming.some((item) => item.id === row.id) || _mail.past.some((item) => item.id === row.id);
  if (!known) {
    if (row.day && row.day >= today) _mail.upcoming.unshift(row);
    else _mail.past.unshift(row);
  }
  if (_mail.past.some((item) => item.id === row.id)) {
    const past = document.getElementById('mail-past-wrap');
    if (past) past.open = true;
  }
  mailTab('wait');
  const picked = _mail.upcoming.find((item) => item.id === row.id) || _mail.past.find((item) => item.id === row.id) || row;
  mailPick(picked, 'wait');
  document.querySelector('#page-mail .mail-item.is-on')?.scrollIntoView({ block: 'nearest' });
}

function mailPick(row, kind) {
  if (kind === 'sent') {
    _mail.apptId = '';
    const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value || ''; };
    set('mail-ad', row.ad);
    set('mail-soyad', row.soyad);
    set('mail-email', row.email);
    set('mail-date', '');
    set('mail-time', row.saat);
    set('mail-address', row.adres);
    const dateEl = document.getElementById('mail-date');
    if (dateEl) dateEl.value = row.isoDate || '';
    mailPreview();
    mailPaintLists();
    return;
  }
  _mail.apptId = row.id || '';
  const name = mailSplitName(row.name);
  const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value || ''; };
  set('mail-ad', name.ad);
  set('mail-soyad', name.soyad);
  set('mail-date', row.day);
  set('mail-time', row.time);
  set('mail-address', row.adres);
  mailPreview();
  mailPaintLists();
}

function mailTab(which) {
  _mail.tab = which === 'sent' ? 'sent' : 'wait';
  document.getElementById('mail-tab-wait')?.classList.toggle('is-on', _mail.tab === 'wait');
  document.getElementById('mail-tab-sent')?.classList.toggle('is-on', _mail.tab === 'sent');
  mailPaintLists();
}

function mailToggleEditor() {
  const box = document.getElementById('mail-editor');
  if (!box) return;
  box.hidden = !box.hidden;
}

function mailEditorRead() {
  const val = (id) => document.getElementById(id)?.value.trim() || '';
  return {
    subject: val('mail-f-subject'),
    headline: val('mail-f-headline'),
    body: document.getElementById('mail-f-body')?.value || '',
    phone: val('mail-f-phone'),
    email: val('mail-f-contact-email'),
    web: val('mail-f-web'),
    signature: val('mail-f-signature'),
    header_image: val('mail-f-header'),
    footer_image: val('mail-f-footer'),
    from_name: val('mail-f-from-name'),
    from_email: val('mail-f-from-email'),
  };
}

function mailEditorWrite(letter) {
  const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value || ''; };
  set('mail-f-subject', letter.subject);
  set('mail-f-headline', letter.headline);
  set('mail-f-body', letter.body);
  set('mail-f-phone', letter.phone);
  set('mail-f-contact-email', letter.email);
  set('mail-f-web', letter.web);
  set('mail-f-signature', letter.signature);
  set('mail-f-header', letter.header_image);
  set('mail-f-footer', letter.footer_image);
  set('mail-f-from-name', letter.from_name);
  set('mail-f-from-email', letter.from_email);
}

async function mailSaveLetter() {
  if (!(typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin())) return;
  const fid = _mail.firmId;
  if (!fid) return;
  const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public`).catch(() => []);
  const existing = firms?.[0]?.settings || {};
  const letter = mailEditorRead();
  existing.mail_letter = letter;
  try {
    await sb(`firms?id=eq.${fid}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ settings: existing }) });
    _mail.letter = mailMergeLetter(letter, _mail.firmName, fid);
    mailPreview();
    if (typeof toast === 'function') toast(mailSay('Mektup kaydedildi', 'Brief gespeichert'), 'ok');
  } catch (e) {
    if (typeof toast === 'function') toast(e?.message || mailSay('Kaydedilemedi', 'Nicht gespeichert'), 'err');
  }
}

function mailErr(error) {
  const msg = String(error?.message || '');
  if (!msg || msg === 'Failed to fetch' || msg === 'mail') return mailSay('Sunucuya ulaşılamadı', 'Server nicht erreichbar');
  if (msg === 'mail not configured' || msg === 'key') return mailSay('Anahtar kayıtlı değil', 'Schlüssel fehlt');
  if (msg === 'auth') return mailSay('Oturum geçersiz. Tekrar giriş yap.', 'Sitzung ungültig. Bitte erneut anmelden.');
  if (msg === 'forbidden') return mailSay('Bu işlem için yetkin yok', 'Keine Berechtigung');
  if (msg === 'save') return mailSay('Anahtar kaydedilemedi', 'Schlüssel nicht gespeichert');
  if (msg === 'send failed' || msg === 'send') return mailSay('Posta sağlayıcısı geri çevirdi', 'Der Mailanbieter hat abgelehnt');
  return msg;
}

async function mailSaveKey() {
  if (!(typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin())) return;
  const key = document.getElementById('mail-f-key')?.value.trim() || '';
  if (!key) {
    if (typeof toast === 'function') toast(mailSay('Anahtar boş', 'Schlüssel ist leer'), 'warn');
    return;
  }
  try {
    await mailPost({ action: 'save_key', api_key: key, firm_id: _mail.firmId });
    if (typeof toast === 'function') toast(mailSay('Anahtar kaydedildi', 'Schlüssel gespeichert'), 'ok');
  } catch (e) {
    if (typeof toast === 'function') toast(mailErr(e), 'err');
  }
}

async function mailShowKey() {
  const input = document.getElementById('mail-f-key');
  if (!input || !_mail.firmId) return;
  try {
    const data = await mailPost({ action: 'read_key', firm_id: _mail.firmId });
    if (data?.api_key) input.value = data.api_key;
  } catch (e) {}
}

async function mailPost(body) {
  if (typeof _mbPostJson !== 'function') throw new Error('mail');
  return _mbPostJson('send-mail', body);
}

async function mailSend(event) {
  event?.preventDefault();
  const form = mailReadForm();
  const status = document.getElementById('mail-status');
  if (!form.ad || !form.email.includes('@') || !form.tarih || !form.saat || !form.adres) {
    if (status) status.textContent = mailSay('Ad, e-posta, tarih, saat ve adres gerekli', 'Name, E-Mail, Datum, Uhrzeit und Adresse sind nötig');
    return;
  }
  const btn = document.getElementById('mail-send-btn');
  if (btn) btn.disabled = true;
  try {
    await mailPost({
      action: 'send',
      firm_id: _mail.firmId,
      appointment_id: _mail.apptId || null,
      ad: form.ad,
      soyad: form.soyad,
      email: form.email,
      tarih: form.tarih,
      saat: form.saat,
      adres: form.adres,
    });
    if (status) status.textContent = mailSay('Gönderildi', 'Gesendet');
    await mailLoadSent();
    mailTab('sent');
  } catch (e) {
    if (status) status.textContent = mailSay('Gönderilemedi: ', 'Nicht gesendet: ') + mailErr(e);
  } finally {
    mailSyncSend();
  }
}

async function mailLoadSent() {
  const fid = _mail.firmId;
  if (!fid) { _mail.sent = []; return; }
  const who = (typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin()) ? '' : `&agent_id=eq.${currentUser.id}`;
  const rows = await sb(`mail_logs?firm_id=eq.${fid}&select=id,ad,soyad,to_email,randevu_tarih,randevu_saat,adres,durum,created_at&order=created_at.desc&limit=200${who}`).catch(() => null);
  if (!rows) { _mail.sent = []; return; }
  _mail.sent = rows.filter((row) => row.durum === 'Başarılı').map((row) => ({
    id: row.id,
    ad: row.ad || '',
    soyad: row.soyad || '',
    name: `${row.ad || ''} ${row.soyad || ''}`.trim(),
    email: row.to_email || '',
    adres: row.adres || '',
    saat: row.randevu_saat || '',
    isoDate: '',
    when: row.created_at ? new Date(row.created_at).toLocaleString(currentLang === 'de' ? 'de-DE' : 'tr-TR') : '',
    search: `${row.ad || ''} ${row.soyad || ''} ${row.to_email || ''}`.toLocaleLowerCase('tr'),
  }));
}

async function loadMailPage() {
  const focusAppt = window._mailFocusAppt || null;
  if (typeof renderFirmSelector === 'function') renderFirmSelector('mail-firm-selector', loadMailPage);
  const fid = (typeof getActiveFirmId === 'function' && getActiveFirmId()) || currentUser?.firm_id || '';
  _mail.firmId = fid;
  const edit = document.getElementById('mail-edit-btn');
  const canEdit = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  if (edit) edit.hidden = !canEdit;
  if (!fid) {
    _mail.upcoming = [];
    _mail.past = [];
    _mail.sent = [];
    _mail.loadError = '';
    mailPaintLists();
    return;
  }
  const firms = await sb(`firms?id=eq.${fid}&select=name,settings:settings_public`).catch(() => []);
  _mail.firmName = firms?.[0]?.name || '';
  _mail.letter = mailMergeLetter(firms?.[0]?.settings?.mail_letter, _mail.firmName, fid);
  if (canEdit) {
    mailEditorWrite(_mail.letter);
    mailShowKey();
  }
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const from = typeof mbInstantGte === 'function' ? mbInstantGte(today) : `${today}T00:00:00`;
  const who = canEdit ? '' : `&agent_id=eq.${currentUser.id}`;
  const cols = 'id,nachname,strasse,plz,ortschaft,termin_tarih,agent_id';
  const base = `appointments?select=${cols}&firm_id=eq.${fid}&termin_tarih=not.is.null&durum=not.in.(ai_sales,callback)${who}`;
  let rows = [];
  _mail.loadError = '';
  try {
    const [upcomingRows, pastRows] = await Promise.all([
      sb(`${base}&termin_tarih=gte.${from}&order=termin_tarih.asc&limit=500`),
      sb(`${base}&termin_tarih=lt.${from}&order=termin_tarih.desc&limit=200`),
    ]);
    rows = [...(upcomingRows || []), ...(pastRows || [])];
  } catch (e) {
    _mail.loadError = mailSay('Randevular yüklenemedi', 'Termine konnten nicht geladen werden');
    rows = [];
  }
  const upcoming = [];
  const past = [];
  (rows || []).forEach((row) => {
    const when = mailWhen(row.termin_tarih);
    const name = row.nachname || '';
    const item = {
      id: row.id,
      name,
      adres: mailAddress(row),
      day: when.day,
      time: when.time,
      label: `${when.day.split('-').reverse().join('.')} ${when.time}`.trim(),
      search: `${name} ${mailAddress(row)}`.toLocaleLowerCase('tr'),
    };
    if (when.day && when.day >= today) upcoming.push(item);
    else past.push(item);
  });
  upcoming.sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
  past.sort((a, b) => b.day.localeCompare(a.day));
  _mail.upcoming = upcoming;
  _mail.past = past;
  await mailLoadSent();
  mailPreview();
  mailPaintLists();
  if (focusAppt && window._mailFocusAppt === focusAppt) {
    window._mailFocusAppt = null;
    mailApplyFocus(focusAppt);
  }
  if (typeof applyLang === 'function') applyLang();
}

try { window.loadMailPage = loadMailPage; window.openMailForAppt = openMailForAppt; } catch (e) {}
