// ─────────────────────────────────────────────
// APPOINTMENTS — takvim ve randevu yönetimi
// ─────────────────────────────────────────────

// ── Takvim yardımcı fonksiyonlar ─────────────
function takvimFmtD(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function takvimBerlinDate() {
  const day = typeof mbBusinessToday === 'function' ? mbBusinessToday() : '';
  const m = String(day).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setHours(0, 0, 0, 0);
  return d;
}

function takvimIsBerlinToday(dt) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : takvimFmtD(new Date());
  return takvimFmtD(dt) === today;
}

function takvimIsoWeekday(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return -1;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
}

function takvimDateFromIso(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return takvimBerlinDate();
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setHours(0, 0, 0, 0);
  return d;
}

function takvimSaturdayOpen() {
  try {
    const days = (typeof getCampaignTakvimSettings === 'function' ? getCampaignTakvimSettings().active_days : []) || [];
    return days.includes('cmt');
  } catch (_) {
    return false;
  }
}

let _takvimHoldWeek = false;

function takvimDateForOpenWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  if (_takvimHoldWeek) return d;
  if ((typeof takvimView === 'undefined' ? 'week' : takvimView) !== 'week') return d;
  if (takvimIsoWeekday(takvimFmtD(d)) !== 5) return d;
  if (takvimSaturdayOpen()) return d;
  d.setDate(d.getDate() + 3);
  return d;
}

function takvimApplyFridayRoll() {
  if (_takvimHoldWeek) return;
  if ((typeof takvimView === 'undefined' ? 'week' : takvimView) !== 'week') return;
  if (takvimSaturdayOpen()) return;
  const todayIso = typeof mbBusinessToday === 'function' ? mbBusinessToday() : takvimFmtD(new Date());
  if (takvimIsoWeekday(todayIso) !== 5) return;
  const today = takvimDateFromIso(todayIso);
  if (takvimFmtD(takvimGetMonday(takvimDate)) !== takvimFmtD(takvimGetMonday(today))) return;
  const next = new Date(today);
  next.setDate(next.getDate() + 3);
  next.setHours(0, 0, 0, 0);
  takvimDate = next;
}

function takvimGetMonday(d) {
  const dt = new Date(d);
  const day = dt.getDay() || 7;
  if (day !== 1) dt.setDate(dt.getDate() - (day-1));
  dt.setHours(0,0,0,0);
  return dt;
}

function takvimAddHours(timeStr, hours) {
  const [h,m] = timeStr.split(':').map(Number);
  const total = h*60 + m + hours*60;
  return String(Math.floor(total/60)).padStart(2,'0') + ':' + String(total%60).padStart(2,'0');
}

const TAKVIM_DAY_KEYS = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];

function takvimDayKeyFromDate(dt) {
  return TAKVIM_DAY_KEYS[(dt.getDay() + 6) % 7];
}

function takvimWeekdayName(dt, style) {
  const civil = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()));
  const loc = typeof mbLocale === 'function' ? mbLocale() : 'tr-TR';
  return new Intl.DateTimeFormat(loc, { weekday: style || 'short', timeZone: 'UTC' }).format(civil);
}

function takvimCivilStamp(dt) {
  const iso = `${takvimFmtD(dt)}T12:00:00`;
  if (typeof mbFormatWall === 'function') return mbFormatWall(iso, { day: '2-digit', month: '2-digit', year: 'numeric' });
  return takvimFmtD(dt);
}

function _parseTakvimHour(timeStr, fallback) {
  const t = String(timeStr || '').trim();
  if (!t) return fallback;
  const h = parseInt(t.split(':')[0], 10);
  return Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : fallback;
}

function _parseTakvimMinute(timeStr) {
  const m = String(timeStr || '').trim().match(/^\d{1,2}:(\d{2})/);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? Math.min(59, Math.max(0, n)) : 0;
}

function takvimShiftChoices() {
  return [5, 10, 15, 20, 30, 60, 90, 120];
}

function takvimShiftMin(raw) {
  const n = parseInt(raw, 10);
  return takvimShiftChoices().includes(n) ? n : 30;
}

function mergeTakvimSettings(raw) {
  const tk = raw && typeof raw === 'object' ? raw : {};
  let active = Array.isArray(tk.active_days) ? tk.active_days.map((d) => String(d).toLowerCase()) : [];
  active = active.filter((d) => TAKVIM_DAY_KEYS.includes(d));
  if (!active.length) active = ['pzt', 'sal', 'car', 'per', 'cum'];
  let startH = _parseTakvimHour(tk.start_hour, 8);
  let endH = _parseTakvimHour(tk.end_hour, 20);
  let startM = _parseTakvimMinute(tk.start_hour);
  let endM = _parseTakvimMinute(tk.end_hour);
  if (endH < startH || (endH === startH && endM < startM)) {
    endH = Math.min(23, startH);
    endM = 0;
    if (endH === startH) endH = Math.min(23, startH + 1);
  }
  const slot_dur = Math.min(4, Math.max(1, parseInt(tk.slot_dur, 10) || 2));
  const max_slots = Math.min(40, Math.max(1, parseInt(tk.max_slots, 10) || 5));
  const bos_color = String(tk.bos_color || '').trim() || '#3b82f6';
  const bos_color_from = /^#[0-9A-Fa-f]{6}$/.test(String(tk.bos_color_from || '').trim()) ? String(tk.bos_color_from).trim() : '';
  const confirm_new_slot = tk.confirm_new_slot !== false;
  const distHex = (value, fallback) => (/^#[0-9a-fA-F]{6}$/.test(String(value || '').trim()) ? String(value).trim() : fallback);
  const dist_green_to = Math.min(240, Math.max(1, parseInt(tk.dist_green_to, 10) || 30));
  let dist_orange_to = Math.min(300, Math.max(dist_green_to + 1, parseInt(tk.dist_orange_to, 10) || 45));
  return {
    active_days: active,
    start_hour: `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`,
    end_hour: `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`,
    startH,
    endH,
    startM,
    endM,
    shift_min: takvimShiftMin(tk.shift_min),
    slot_dur,
    max_slots,
    bos_color,
    bos_color_from,
    confirm_new_slot,
    dist_green_to,
    dist_orange_to,
    dist_green: distHex(tk.dist_green, '#16a34a'),
    dist_orange: distHex(tk.dist_orange, '#ea580c'),
    dist_red: distHex(tk.dist_red, '#dc2626'),
    show_lock_name: tk.show_lock_name === true,
    empty_slot_clear: mbEmptySlotClearMode(tk.empty_slot_clear),
  };
}

function mbEmptySlotClearMode(raw) {
  const key = String(raw || 'off');
  return ['off', 'same_day', 'after_day', 'after_time', 'after_3', 'after_7'].includes(key) ? key : 'off';
}

function mbBerlinClock(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now).map((part) => [part.type, part.value]));
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
  };
}

function mbShiftIsoDate(iso, days) {
  const [year, month, day] = String(iso || '').split('-').map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function mbEmptySlotClearDue(mode, tarih, bitis, now) {
  const key = mbEmptySlotClearMode(mode);
  if (key === 'off') return false;
  const clock = mbBerlinClock(now || new Date());
  const day = String(tarih || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  if (key === 'same_day') return day <= clock.day;
  if (key === 'after_day') return day < clock.day;
  if (key === 'after_time') {
    const end = String(bitis || '23:59:59').slice(0, 8);
    return day < clock.day || (day === clock.day && end <= clock.time);
  }
  const lag = key === 'after_3' ? 3 : 7;
  return day <= mbShiftIsoDate(clock.day, -lag);
}

function mbShowLockName(campaignId) {
  const list = typeof campaigns !== 'undefined' && Array.isArray(campaigns) ? campaigns : [];
  const camp = campaignId
    ? list.find((c) => String(c.id) === String(campaignId))
    : list.find((c) => c.id === (typeof takvimCampId !== 'undefined' ? takvimCampId : ''));
  const campTk = camp?.settings?.takvim;
  if (campTk && typeof campTk === 'object' && Object.prototype.hasOwnProperty.call(campTk, 'show_lock_name')) {
    return campTk.show_lock_name === true;
  }
  const fid = camp?.firm_id || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '') || currentUser?.firm_id || '';
  const firmTk = fid && window._firmDefaultTakvimByFirm ? window._firmDefaultTakvimByFirm[fid] : null;
  return !!(firmTk && firmTk.show_lock_name === true);
}

function mbLockerName(id) {
  const key = String(id || '');
  if (!key) return '';
  return String(window._takvimAgentNameById?.[key] || '').trim();
}

function takvimDistBand(min) {
  const tk = typeof getCampaignTakvimSettings === 'function' ? getCampaignTakvimSettings() : {};
  const n = Math.max(0, Number(min) || 0);
  const greenTo = tk.dist_green_to || 30;
  const orangeTo = tk.dist_orange_to || 45;
  const bg = n <= greenTo ? (tk.dist_green || '#16a34a') : n <= orangeTo ? (tk.dist_orange || '#ea580c') : (tk.dist_red || '#dc2626');
  const fg = typeof takvimInk === 'function' ? takvimInk(bg) : '#ffffff';
  return { bg, fg };
}

function takvimDistHtml(km, min) {
  const band = takvimDistBand(min);
  return `<span class="tk-dist" style="background:${band.bg};color:${band.fg}">${km} km · ${min} dk</span>`;
}

window._firmDefaultTakvimByFirm = window._firmDefaultTakvimByFirm || {};
let _takvimDefaultsFidLoaded = null;

async function ensureFirmTakvimDefaultsLoaded(fid) {
  if (!fid) {
    _takvimDefaultsFidLoaded = null;
    return;
  }
  if (_takvimDefaultsFidLoaded === fid && window._firmDefaultTakvimByFirm[fid] !== undefined) return;
  try {
    const rows = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    const s = rows?.[0]?.settings || {};
    const dt = s.default_takvim && typeof s.default_takvim === 'object' ? s.default_takvim : {};
    window._firmDefaultTakvimByFirm[fid] = { ...dt };
    _takvimDefaultsFidLoaded = fid;
  } catch (_) {
    window._firmDefaultTakvimByFirm[fid] = {};
    _takvimDefaultsFidLoaded = fid;
  }
}

function getCampaignTakvimSettings() {
  const c = typeof campaigns !== 'undefined' && Array.isArray(campaigns) ? campaigns.find((x) => x.id === takvimCampId) : null;
  const fid = c?.firm_id || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
  const firmTk = fid && window._firmDefaultTakvimByFirm[fid] ? window._firmDefaultTakvimByFirm[fid] : {};
  const campTk = c?.settings?.takvim && typeof c.settings.takvim === 'object' ? c.settings.takvim : {};
  const merged = mergeTakvimSettings({ ...firmTk, ...campTk });
  if (firmTk.bos_color) {
    merged.bos_color = String(firmTk.bos_color).trim() || merged.bos_color;
    merged.bos_color_from = /^#[0-9A-Fa-f]{6}$/.test(String(firmTk.bos_color_from || '').trim()) ? String(firmTk.bos_color_from).trim() : '';
  }
  return merged;
}

function mbReloadFirmTakvimDefaults(fid) {
  _takvimDefaultsFidLoaded = null;
  return ensureFirmTakvimDefaultsLoaded(fid);
}

function mbRememberFirmTakvim(fid, tk) {
  if (!fid) return;
  window._firmDefaultTakvimByFirm[fid] = { ...(tk || {}) };
  _takvimDefaultsFidLoaded = fid;
}

function _takvimHexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function _takvimAdjustHex(hex, amt) {
  const rgb = _takvimHexToRgb(hex);
  if (!rgb) return '#1e40af';
  const out = rgb.map((v) => {
    const n = Math.round(v + (amt < 0 ? v * amt * 2.2 : (255 - v) * amt * 2.2));
    return Math.min(255, Math.max(0, n));
  });
  return `#${out.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

function takvimLum(hex) {
  const rgb = _takvimHexToRgb(hex);
  if (!rgb) return 0;
  const lin = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function takvimInk(hex) {
  const white = 1.05 / (takvimLum(hex) + 0.05);
  return white < 3.1 ? '#111827' : '#ffffff';
}

function takvimDeepen(hex) {
  const rgb = _takvimHexToRgb(hex);
  if (!rgb) return '#111827';
  return `#${rgb.map((v) => Math.round(v * 0.42).toString(16).padStart(2, '0')).join('')}`;
}

function takvimGradientFromAccent(hex) {
  const raw = String(hex || '').trim();
  const base = /^#?[a-f\d]{6}$/i.test(raw) ? (raw.startsWith('#') ? raw : `#${raw}`).toLowerCase() : '#3b82f6';
  const amt = takvimLum(base) > 0.55 ? -0.12 : -0.38;
  const dark = _takvimAdjustHex(base, amt);
  return { gradient: `linear-gradient(135deg,${dark},${base})`, from: dark, to: base };
}

function takvimResultGradient(color, colorFrom) {
  const end = String(color || '').trim();
  const base = /^#?[a-f\d]{6}$/i.test(end) ? (end.startsWith('#') ? end : `#${end}`).toLowerCase() : '#64748b';
  const rawFrom = String(colorFrom || '').trim();
  const from = /^#[a-f\d]{6}$/i.test(rawFrom) ? rawFrom.toLowerCase() : takvimGradientFromAccent(base).from;
  return `linear-gradient(135deg,${from},${base})`;
}

function takvimResolveFirmId(slot, appt) {
  const fromAppt = appt?.firm_id;
  const fromSlot = slot?.firm_id;
  const fromCamp =
    (typeof campaigns !== 'undefined' && Array.isArray(campaigns)
      ? campaigns.find((c) => c.id === takvimCampId)?.firm_id
      : null);
  return fromAppt || fromSlot || fromCamp || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id || null;
}

function takvimPaint(color, colorFrom) {
  const endRaw = String(color || '').trim();
  const end = /^#?[a-f\d]{6}$/i.test(endRaw) ? (endRaw.startsWith('#') ? endRaw : `#${endRaw}`).toLowerCase() : '#64748b';
  const rawFrom = String(colorFrom || '').trim();
  const from = /^#[a-f\d]{6}$/i.test(rawFrom) ? rawFrom.toLowerCase() : takvimGradientFromAccent(end).from;
  const lighter = takvimLum(from) >= takvimLum(end) ? from : end;
  return { background: `linear-gradient(135deg,${from},${end})`, color: takvimInk(lighter) };
}

function getSlotGradientAndText(slot, appt) {
  if (slot.durum === 'kilitli' && !appt) {
    return { background: '#dbeafe', color: '#1e40af' };
  }
  // appointment_id varken durum yanlışlıkla bos kaldıysa boş boyama.
  if (slot.durum === 'bos' && !appt) {
    const tk = getCampaignTakvimSettings();
    return takvimPaint(tk.bos_color, tk.bos_color_from);
  }
  const fid = takvimResolveFirmId(slot, appt);
  const rows = (fid && window._apptResultsByFirm?.[fid]) || (typeof defaultAppointmentResults === 'function' ? defaultAppointmentResults() : []);
  const key = appt ? _normResultKey(appt.durum) : '';
  const cfg = Array.isArray(rows) ? rows.find((r) => _normResultKey(r.key) === key) : null;
  if (cfg?.color) return takvimPaint(cfg.color, cfg.color_from);
  const d = (appt?.durum || '').toLowerCase();
  if (d === 'basarili') return takvimPaint('#16a34a', '#15803d');
  if (d.includes('basarisiz') || d.includes('iptal')) return takvimPaint('#b91c1c', '#991b1b');
  if (d === 'beklemede') return takvimPaint('#f97316', '#c2410c');
  if (d === 'ulasilamadi') return takvimPaint('#ca8a04', '#a16207');
  return takvimPaint('#2563eb', '#1e3a8a');
}

function takvimSlotDurHours() {
  const d = getCampaignTakvimSettings().slot_dur;
  if (Number.isFinite(d) && d > 0) return d;
  return typeof SLOT_HOURS !== 'undefined' ? SLOT_HOURS : 2;
}

let _takvimDistAllOriginId = null;
const _takvimPlzRouteCache = {};
/** Üst araç çubuğundan girilen PLZ → tüm terminlere uzaklık */
let _takvimMeasureFromPlz = null;
let _takvimMeasureCache = {};

function takvimTimeToMinutes(t) {
  const p = String(t || '0:0').split(':');
  const h = parseInt(p[0], 10) || 0;
  const m = parseInt(p[1], 10) || 0;
  return h * 60 + m;
}

function takvimMinutesToHHMM(total) {
  const t = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

function takvimVisibleDateRange() {
  if (takvimView === 'day') {
    const d = takvimFmtD(takvimDate);
    return [d, d];
  }
  if (takvimView === 'week') {
    const mon = takvimGetMonday(takvimDate);
    const tset = getCampaignTakvimSettings();
    const needSat = tset.active_days.includes('cmt');
    const needSun = tset.active_days.includes('paz');
    const extra = needSun ? 6 : needSat ? 5 : 4;
    const last = new Date(mon);
    last.setDate(last.getDate() + extra);
    return [takvimFmtD(mon), takvimFmtD(last)];
  }
  const y = takvimDate.getFullYear();
  const m = takvimDate.getMonth();
  const startD = `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const endD = `${y}-${String(m + 1).padStart(2, '0')}-${new Date(y, m + 1, 0).getDate()}`;
  return [startD, endD];
}

function takvimEachDayInRange(startD, endD, fn) {
  const cur = new Date(startD + 'T12:00:00');
  const end = new Date(endD + 'T12:00:00');
  while (cur <= end) {
    fn(takvimFmtD(cur));
    cur.setDate(cur.getDate() + 1);
  }
}

async function _loadPayrollRulesFromFirmSettings(fid) {
  try {
    const rows = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    return rows?.[0]?.settings?.payroll || null;
  } catch (e) {
    return null;
  }
}

async function _getCustomerCtx(selectedId) {
  const fid = getActiveFirmId?.() || currentUser?.firm_id;
  const role = currentUser?.role || '';
  const elevated = ['admin', 'super_admin', 'firm_admin', 'qc'].includes(role);
  let rules = null;
  if (typeof loadFirmPayrollRules === 'function') rules = await loadFirmPayrollRules(fid).catch(() => null);
  if (!rules) rules = await _loadPayrollRulesFromFirmSettings(fid);
  rules = rules || {};
  let customers = [];
  if (typeof loadFirmCustomers === 'function') customers = await loadFirmCustomers(fid, true).catch(() => []);
  if (!customers.length) {
    customers = await sb(`customers?firm_id=eq.${fid}&is_active=eq.true&select=id,name,code&order=name.asc`).catch(() => []);
  }
  const agentCanSelect = !!rules.appointment_customer_select_by_agent;
  const canSelect = elevated || agentCanSelect;
  return { fid, customers: customers || [], canSelect, mustSelect: canSelect && (customers || []).length > 0, selectedId: selectedId || '' };
}

function _renderCustomerField(ctx, selectId) {
  const opts = (ctx.customers || []).map(c =>
    `<option value="${c.id}" ${String(ctx.selectedId || '') === String(c.id) ? 'selected' : ''}>${(c.code ? c.code + ' · ' : '') + c.name}</option>`
  ).join('');
  if (!ctx.customers?.length || !ctx.canSelect) return '';
  return `<div class="form-row" style="grid-column:1/-1;">
    <label class="form-label">${t('cal.detail.customer')} *</label>
    <select class="form-input" id="${selectId}"><option value="">${t('field.pick')}...</option>${opts}</select>
  </div>`;
}

function mbCampRecord(campOrId) {
  if (campOrId && typeof campOrId === 'object') return campOrId;
  const id = String(campOrId || '');
  if (!id || typeof campaigns === 'undefined') return null;
  return (campaigns || []).find((c) => String(c.id) === id) || null;
}

function mbWeekKeyFromDate(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(d.getTime())) return '';
  return takvimFmtD(takvimGetMonday(d));
}

function mbFocusedWeekKey() {
  const day = typeof takvimDate !== 'undefined' && takvimDate ? takvimFmtD(takvimDate) : '';
  return mbWeekKeyFromDate(day);
}

function mbWeekRangeLabel(dateStr) {
  const key = mbWeekKeyFromDate(dateStr) || mbFocusedWeekKey();
  const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const mon = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const sun = new Date(mon);
  sun.setDate(sun.getDate() + 6);
  const loc = typeof mbLocale === 'function' ? mbLocale() : 'tr-TR';
  const fmt = (d) => d.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
  return `${fmt(mon)} – ${fmt(sun)}`;
}

function mbCampWeekCustomerMap(camp) {
  const raw = (typeof getCampSettings === 'function' ? getCampSettings(camp || {}) : camp?.settings)?.week_customers;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function mbCampCustomerForDate(campOrId, dateStr) {
  const camp = mbCampRecord(campOrId);
  const key = mbWeekKeyFromDate(dateStr);
  const map = mbCampWeekCustomerMap(camp);
  if (key && Object.prototype.hasOwnProperty.call(map, key)) {
    const id = String(map[key] || '').trim();
    if (!id || id === 'qc') return null;
    return id;
  }
  return typeof mbCampDefaultCustomerId === 'function' ? mbCampDefaultCustomerId(camp) : null;
}

function _selectedCustomerId(selectId) {
  return String(document.getElementById(selectId)?.value || '').trim() || null;
}

function mbResolveApptCustomerId(selectId, campaignId, dateStr) {
  const picked = _selectedCustomerId(selectId);
  if (picked) return picked;
  const id = campaignId
    || (typeof currentContact !== 'undefined' ? currentContact?.campaign_id : null)
    || (typeof selectedCampId !== 'undefined' ? selectedCampId : null)
    || (typeof takvimCampId !== 'undefined' ? takvimCampId : null);
  const day = dateStr
    || (typeof _bookingSlot !== 'undefined' ? _bookingSlot?.tarih : '')
    || window._selectedBookingSlot?.tarih
    || '';
  if (typeof mbCampCustomerForDate === 'function') return mbCampCustomerForDate(id, day);
  return typeof mbCampDefaultCustomerId === 'function' ? mbCampDefaultCustomerId(id) : null;
}

function _validateCustomerSelection(ctx, selectId, campaignId) {
  if (!ctx.mustSelect) return true;
  if (mbResolveApptCustomerId(selectId, campaignId)) return true;
  toast('Müşteri seçin', 'err');
  return false;
}

async function _createAppointmentWithCustomerFallback(data) {
  try {
    return await sb('appointments',{method:'POST',prefer:'return=representation',body:JSON.stringify(data)});
  } catch (e) {
    const msg = String(e.message || '');
    if (msg.includes('customer_id') || msg.includes('form_ek')) {
      const clone = { ...data };
      if (msg.includes('customer_id')) {
        delete clone.customer_id;
        toast('Not: customer_id migration bekliyor, müşteri bilgisi geçici kaydedilemedi.', 'warn');
      }
      if (msg.includes('form_ek')) delete clone.form_ek;
      return await sb('appointments',{method:'POST',prefer:'return=representation',body:JSON.stringify(clone)});
    }
    throw e;
  }
}

async function renderInlineTerminCustomerField(selectedId) {
  const wrap = document.getElementById('tf2-customer-wrap');
  if (!wrap) return;
  const campId = (typeof currentContact !== 'undefined' && currentContact?.campaign_id)
    || (typeof selectedCampId !== 'undefined' ? selectedCampId : null)
    || (typeof takvimCampId !== 'undefined' ? takvimCampId : null);
  const day = (typeof _bookingSlot !== 'undefined' && _bookingSlot?.tarih) || window._selectedBookingSlot?.tarih || '';
  const preset = selectedId || (typeof mbCampCustomerForDate === 'function' ? mbCampCustomerForDate(campId, day) : null);
  const ctx = await _getCustomerCtx(preset || null);
  const html = _renderCustomerField(ctx, 'tf2-customer');
  wrap.innerHTML = html;
  wrap.hidden = !String(html || '').trim();
}

function takvimClearMovePickMode() {
  window._takvimMovePick = null;
  document.body.classList.remove('takvim-move-pick');
}

function takvimMergeCamps(rows) {
  if (typeof campaigns === 'undefined' || !Array.isArray(campaigns)) return;
  (rows || []).forEach((row) => {
    if (!row?.id) return;
    const i = campaigns.findIndex((c) => c.id === row.id);
    if (i >= 0) campaigns[i] = { ...campaigns[i], ...row };
    else campaigns.push(row);
  });
}

const TAKVIM_ALL = '__all__';

function takvimAllView() {
  return String(takvimCampId || '') === TAKVIM_ALL;
}

function takvimReadOnlyStop() {
  if (!takvimAllView()) return false;
  const msg = typeof t === 'function' ? t('cal.all.readonly') : 'Tümü görünümünde işlem yapılmaz. Bir kampanya seçin.';
  if (typeof toast === 'function') toast(msg, 'warn');
  return true;
}

function takvimFreezeDetail() {
  if (!takvimAllView()) return;
  const footer = document.getElementById('takvim-detail-footer');
  const close = typeof t === 'function' ? t('cal.detail.close') : 'Kapat';
  if (footer) footer.innerHTML = `<button class="btn btn-ghost" onclick="closeModal('m-takvim-detail')">${close}</button>`;
  document.querySelectorAll('#m-takvim-detail textarea, #m-takvim-detail select, #m-takvim-detail input, #m-takvim-detail button').forEach((el) => {
    if (el.closest('#takvim-detail-footer')) return;
    if (el.closest('.modal-hdr')) return;
    el.disabled = true;
  });
}

function takvimCampListed(c) {
  return c?.status === 'active';
}

async function takvimCampChoices(fid) {
  const firm = fid ? `&firm_id=eq.${fid}` : '';
  const cols = 'id,name,status,settings,firm_id';
  const active = ((await sb(`campaigns?status=eq.active${firm}&select=${cols}&order=name.asc`).catch(() => [])) || []).filter((c) => c?.status === 'active');
  let paused = [];
  if (window._takvimShowPaused) {
    paused = ((await sb(`campaigns?status=eq.paused${firm}&select=${cols}&order=name.asc`).catch(() => [])) || []).filter((c) => c?.status === 'paused');
  }
  takvimMergeCamps(active.concat(paused));
  return { active, paused };
}

async function takvimAgentCamps(firmId) {
  if (!firmId) return [];
  const rows = (await sb(`campaigns?select=id,name,status,settings,firm_id&status=eq.active&firm_id=eq.${firmId}&order=name.asc`).catch(() => [])) || [];
  const uid = currentUser?.id;
  const visible = rows.filter((c) => c.status === 'active');
  takvimMergeCamps(visible);
  return visible.filter((c) => typeof mbUserSeesCampaign !== 'function' || mbUserSeesCampaign(c, uid));
}

function takvimCampShort(id) {
  const c = typeof campaigns !== 'undefined' && Array.isArray(campaigns) ? campaigns.find((x) => x.id === id) : null;
  return String(c?.name || '').trim();
}

let _takvimWeekCustRows = null;
let _takvimWeekCustFirm = '';

async function paintTakvimWeekCustomer() {
  const hosts = [
    ['takvim-week-customer-host', 'takvim-week-customer'],
    ['takvim-week-customer-host-ov', 'takvim-week-customer-ov'],
  ];
  const isAdmin = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  const show = isAdmin && !!takvimCampId && !takvimAllView();
  hosts.forEach(([hostId]) => {
    const host = document.getElementById(hostId);
    if (host) host.hidden = !show;
  });
  if (!show) return;
  const camp = typeof campaigns !== 'undefined' && Array.isArray(campaigns) ? campaigns.find((c) => c.id === takvimCampId) : null;
  const fid = camp?.firm_id || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
  if (_takvimWeekCustFirm !== String(fid || '')) {
    _takvimWeekCustFirm = String(fid || '');
    _takvimWeekCustRows = null;
  }
  if (!_takvimWeekCustRows && fid) {
    try {
      if (typeof loadFirmCustomers === 'function') _takvimWeekCustRows = await loadFirmCustomers(fid, true);
      else if (typeof sb === 'function') _takvimWeekCustRows = await sb(`customers?firm_id=eq.${fid}&is_active=eq.true&select=id,name,code&order=name.asc`);
    } catch (_) {
      _takvimWeekCustRows = [];
    }
  }
  const rows = (_takvimWeekCustRows || []).filter((c) => c?.id);
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (s) => String(s ?? '');
  const key = typeof mbFocusedWeekKey === 'function' ? mbFocusedWeekKey() : '';
  const map = typeof mbCampWeekCustomerMap === 'function' ? mbCampWeekCustomerMap(camp) : {};
  const stored = key && Object.prototype.hasOwnProperty.call(map, key) ? String(map[key] || '').trim() : '';
  const fallback = typeof mbCampDefaultCustomerId === 'function' ? (mbCampDefaultCustomerId(camp) || '') : '';
  let selected = stored === 'qc' ? 'qc' : (stored || fallback || 'qc');
  if (selected !== 'qc' && !rows.some((c) => String(c.id) === String(selected))) {
    selected = fallback && rows.some((c) => String(c.id) === String(fallback)) ? String(fallback) : 'qc';
  }
  const qcLabel = typeof t === 'function' ? t('camp.customer.qc') : 'Tümü — Kalite kontrol seçer';
  const opts = [`<option value="qc"${selected === 'qc' ? ' selected' : ''}>${esc(qcLabel && qcLabel !== 'camp.customer.qc' ? qcLabel : 'Tümü — Kalite kontrol seçer')}</option>`]
    .concat(rows.map((c) => {
      const label = `${c.code ? c.code + ' · ' : ''}${c.name || ''}`.trim() || String(c.id);
      return `<option value="${esc(c.id)}"${String(c.id) === String(selected) ? ' selected' : ''}>${esc(label)}</option>`;
    }));
  const html = rows.length
    ? opts.join('')
    : `<option value="qc">${esc(typeof t === 'function' ? t('cal.week.empty') : 'Bu firmada müşteri yok')}</option>`;
  hosts.forEach(([, selId]) => {
    const sel = document.getElementById(selId);
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = html;
    if ([...sel.options].some((o) => o.value === selected)) sel.value = selected;
    else if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
    sel.disabled = !rows.length;
    sel.title = sel.options[sel.selectedIndex]?.text || '';
  });
}

async function takvimWeekCustomerChange(value) {
  if (takvimReadOnlyStop()) return;
  if (!takvimCampId) return;
  const pick = String(value || '').trim() || 'qc';
  const key = typeof mbFocusedWeekKey === 'function' ? mbFocusedWeekKey() : '';
  if (!key) return;
  ['takvim-week-customer', 'takvim-week-customer-ov'].forEach((id) => {
    const sel = document.getElementById(id);
    if (sel && [...sel.options].some((o) => o.value === pick)) sel.value = pick;
    if (sel) sel.title = sel.options[sel.selectedIndex]?.text || '';
  });
  try {
    const rows = await sb(`campaigns?id=eq.${takvimCampId}&select=settings`);
    const base = rows?.[0]?.settings && typeof rows[0].settings === 'object' ? rows[0].settings : {};
    const map = { ...(base.week_customers && typeof base.week_customers === 'object' && !Array.isArray(base.week_customers) ? base.week_customers : {}) };
    map[key] = pick === 'qc' ? 'qc' : pick;
    const settings = { ...base, week_customers: map };
    await sb(`campaigns?id=eq.${takvimCampId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ settings }),
    });
    const idx = typeof campaigns !== 'undefined' && Array.isArray(campaigns) ? campaigns.findIndex((c) => c.id === takvimCampId) : -1;
    if (idx >= 0) campaigns[idx].settings = { ...(campaigns[idx].settings || {}), ...settings };
    if (typeof toast === 'function') toast(typeof t === 'function' ? t('cal.week.saved') : 'Bu haftanın müşterisi kaydedildi', 'ok');
  } catch (e) {
    if (typeof toast === 'function') toast('Hata: ' + (e?.message || e), 'err');
  }
}

function takvimCampLabel(c) {
  const name = String(c?.name || '');
  if (c?.status === 'paused') {
    const tag = typeof t === 'function' ? t('cal.paused') : 'duraklatıldı';
    return `${name} (${tag})`;
  }
  return name;
}

function takvimFillCampSelect(sel, camps, selectedId) {
  if (!sel) return TAKVIM_ALL;
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (s) => String(s ?? '');
  const pack = Array.isArray(camps) ? { active: camps, paused: [] } : (camps || { active: [], paused: [] });
  const active = (pack.active || []).filter((c) => !c?.status || c.status === 'active');
  const paused = window._takvimShowPaused ? (pack.paused || []).filter((c) => c?.status === 'paused') : [];
  const allLabel = typeof t === 'function' ? t('cal.all') : 'Tümü';
  const opt = (c) => `<option value="${esc(c.id)}">${esc(takvimCampLabel(c))}</option>`;
  sel.innerHTML = `<option value="${TAKVIM_ALL}">${esc(allLabel)}</option>${active.map(opt).join('')}${paused.map(opt).join('')}`;
  const want = selectedId && [...sel.options].some((o) => o.value === String(selectedId)) ? String(selectedId) : TAKVIM_ALL;
  sel.value = want;
  return want;
}

function takvimMarkPausedButtons() {
  const on = !!window._takvimShowPaused;
  ['takvim-paused-btn', 'takvim-paused-btn-ov'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

async function takvimTogglePaused() {
  window._takvimShowPaused = !window._takvimShowPaused;
  takvimMarkPausedButtons();
  const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : null;
  const pack = await takvimCampChoices(fid);
  let chosen = takvimCampId || TAKVIM_ALL;
  ['takvim-camp-select', 'takvim-camp-select-ov'].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    chosen = takvimFillCampSelect(sel, pack, chosen);
  });
  takvimCampId = chosen || TAKVIM_ALL;
  takvimSlots = [];
  takvimAppts = [];
  renderTakvimGrid();
  await loadTakvimSlots();
}

/** Süper admin takvim sayfasında firma değişince kampanya listesini yenile (tarih sıfırlanmaz) */
async function takvimPageFirmChanged() {
  const isAdmin = mbIsFirmAdmin();
  if (!isAdmin) return;
  const fid = getActiveFirmId();
  const camps = await takvimCampChoices(fid);
  const sel = document.getElementById('takvim-camp-select');
  const prev = takvimCampId || TAKVIM_ALL;
  takvimCampId = takvimFillCampSelect(sel, camps, prev);
  const ov = document.getElementById('takvim-camp-select-ov');
  if (ov) takvimFillCampSelect(ov, camps, takvimCampId);
  takvimSlots = [];
  takvimAppts = [];
  renderTakvimGrid();
  await loadTakvimSlots();
}

async function loadTakvimPage() {
  if (typeof takvimArmDialerPlz === 'function') takvimArmDialerPlz();
  takvimClearMovePickMode();
  const isAdmin = mbIsFirmAdmin();
  const ovOpen = document.getElementById('takvim-popup-overlay')?.classList.contains('open');
  if (!ovOpen) {
    delete window._takvimFailedSecId;
    delete window._takvimFailedGridId;
  }
  const tools = document.getElementById('takvim-admin-tools');
  const campWrap = document.getElementById('takvim-camp-select-wrap');
  const pageCampLbl = document.getElementById('takvim-camp-label');
  const firmHost = document.getElementById('takvim-page-firm-selector');
  if (tools) tools.style.display = isAdmin ? 'flex' : 'none';
  if (campWrap) campWrap.style.display = isAdmin ? '' : 'none';
  if (pageCampLbl) pageCampLbl.style.display = isAdmin ? 'none' : '';
  if (firmHost) {
    if (mbIsSuperAdmin() && typeof renderFirmSelector === 'function') {
      firmHost.style.display = '';
      renderFirmSelector('takvim-page-firm-selector', takvimPageFirmChanged);
    } else {
      firmHost.style.display = 'none';
      firmHost.innerHTML = '';
    }
  }
  if (isAdmin) {
    const fid = getActiveFirmId();
    const camps = await takvimCampChoices(fid);
    const sel = document.getElementById('takvim-camp-select');
    takvimCampId = takvimFillCampSelect(sel, camps, takvimCampId || TAKVIM_ALL);
    takvimMarkPausedButtons();
  } else {
    const firmId = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
    const agentCamps = await takvimAgentCamps(firmId);
    const lbl = document.getElementById('takvim-camp-label');
    const esc = typeof escapeHtml === 'function' ? escapeHtml : (s) => String(s ?? '');
    if (!takvimCampId || !agentCamps.some((c) => c.id === takvimCampId)) {
      takvimCampId = agentCamps[0]?.id || null;
    }
    if (lbl) {
      lbl.style.display = '';
      if (agentCamps.length > 1) {
        lbl.innerHTML = `<select class="form-input" id="takvim-camp-select-agent" style="font-size:12px;padding:5px 10px;max-width:220px;" onchange="onTakvimCampChange(this.value)">${agentCamps.map((c) => `<option value="${esc(c.id)}"${c.id === takvimCampId ? ' selected' : ''}>${esc(c.name || '')}</option>`).join('')}</select>`;
      } else {
        lbl.textContent = agentCamps[0]?.name || t('dial.health.need.camp');
      }
    }
  }
  const rollFirm = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
  await ensureFirmTakvimDefaultsLoaded(rollFirm);
  _takvimHoldWeek = false;
  takvimDate = takvimDateForOpenWeek(takvimBerlinDate());
  const jump = window._mbTakvimJump;
  window._mbTakvimJump = null;
  if (jump) {
    const sel = document.getElementById('takvim-camp-select');
    if (isAdmin && jump.camp && sel && [...sel.options].some((o) => o.value === String(jump.camp))) {
      takvimCampId = jump.camp;
      sel.value = jump.camp;
    }
    const day = jump.date ? new Date(`${jump.date}T12:00:00`) : null;
    if (day && !Number.isNaN(day.getTime())) {
      takvimDate = day;
      _takvimHoldWeek = true;
      takvimView = 'day';
    }
  }
  renderTakvimGrid();
  syncTakvimViewButtonStyles();
  if (takvimCampId) loadTakvimSlots();
  else if (isAdmin) {
    takvimCampId = TAKVIM_ALL;
    loadTakvimSlots();
  }
  if (!isAdmin) {
    if (!window._campNotifTimer) window._campNotifTimer = setInterval(checkActiveCampaignNotif, 30000);
    checkActiveCampaignNotif();
  }
}

function onTakvimCampChange(campId) {
  takvimClearMovePickMode();
  takvimCampId = campId || TAKVIM_ALL;
  ['takvim-camp-select','takvim-camp-select-ov','takvim-camp-select-agent','takvim-camp-select-agent-ov'].forEach(id => {
    const sel = document.getElementById(id);
    if (sel && [...sel.options].some((o) => o.value === String(takvimCampId))) sel.value = takvimCampId;
  });
  const lbl = document.getElementById('takvim-camp-label');
  const selRef = document.getElementById('takvim-camp-select') || document.getElementById('takvim-camp-select-ov');
  if (lbl && selRef && !document.getElementById('takvim-camp-select-agent')) lbl.textContent = selRef.options[selRef.selectedIndex]?.text || takvimCampId;
  loadTakvimSlots();
}

/** Ana sayfa + popup overlay Gün/Hafta/Ay butonlarını mevcut takvimView ile eşitler */
function syncTakvimViewButtonStyles() {
  const v = takvimView || 'week';
  ['day', 'week', 'month'].forEach((x) => {
    const b = document.getElementById(`tv-${x}-btn`);
    if (b) {
      b.style.background = x === v ? 'var(--text)' : 'transparent';
      b.style.color = x === v ? 'var(--bg-2)' : 'var(--text-2)';
    }
    const bo = document.getElementById(`tvo-${x}`);
    if (bo) {
      bo.style.background = x === v ? 'var(--text)' : 'transparent';
      bo.style.color = x === v ? 'var(--bg-2)' : 'var(--text-2)';
    }
  });
}

function setTakvimView(v) {
  takvimView = v;
  syncTakvimViewButtonStyles();
  if (takvimCampId) loadTakvimSlots();
}

function takvimPrev() {
  _takvimHoldWeek = true;
  if (takvimView==='day') takvimDate.setDate(takvimDate.getDate()-1);
  else if (takvimView==='week') takvimDate.setDate(takvimDate.getDate()-7);
  else takvimDate.setMonth(takvimDate.getMonth()-1);
  if (takvimCampId) loadTakvimSlots();
}

function takvimNext() {
  _takvimHoldWeek = true;
  if (takvimView==='day') takvimDate.setDate(takvimDate.getDate()+1);
  else if (takvimView==='week') takvimDate.setDate(takvimDate.getDate()+7);
  else takvimDate.setMonth(takvimDate.getMonth()+1);
  if (takvimCampId) loadTakvimSlots();
}

function takvimGoToday() {
  _takvimHoldWeek = false;
  takvimDate = takvimDateForOpenWeek(takvimBerlinDate());
  if (takvimCampId) loadTakvimSlots();
}

let _takvimLoadBusy = null;
let _takvimLoadAgain = false;
const _takvimClearAt = {};

const TAKVIM_SLOT_SELECT = 'id,firm_id,campaign_id,tarih,baslangic_saat,bitis_saat,durum,appointment_id,gun_kapali,alta_tasindi,kilitli_agent_id,kilitli_at,wix_id,job_offer';
const TAKVIM_APPT_SELECT = 'id,firm_id,campaign_id,agent_id,customer_id,contact_id,slot_id,durum,nachname,telefonnummer,telefon2,strasse,plz,ortschaft,hausart,baujahr,qm,heizung,alter_der_heizung,verbrauch_pro_jahr,personen,interesse_an_pv,termin_tarih,agent_notu,qc_notu,form_ek,kunde,wix_id';

async function takvimReadRange(path) {
  const opts = { timeoutMs: 15000 };
  const withSelect = path.includes('select=') ? path : `${path}${path.includes('?') ? '&' : '?'}select=${TAKVIM_SLOT_SELECT}`;
  const first = await sb(`${withSelect}&limit=1000`, opts);
  if (!Array.isArray(first)) throw new Error('slots');
  if (first.length < 1000) return first;
  const rest = await sb(`${withSelect}&limit=1000&offset=1000`, opts);
  if (!Array.isArray(rest)) return first;
  return first.concat(rest);
}

async function loadTakvimSlots() {
  if (_takvimLoadBusy) {
    _takvimLoadAgain = true;
    try { await _takvimLoadBusy; } catch (_) {}
    if (_takvimLoadAgain && !_takvimLoadBusy) return loadTakvimSlots();
    return;
  }
  let finish = () => {};
  _takvimLoadAgain = false;
  _takvimLoadBusy = new Promise((resolve) => { finish = resolve; });
  try {
    await loadTakvimSlotsNow();
  } finally {
    _takvimLoadBusy = null;
    finish();
  }
}

async function loadTakvimSlotsNow() {
  if (!takvimCampId) return;
  let startD, endD;
  if (takvimView==='day') {
    startD = endD = takvimFmtD(takvimDate);
  } else if (takvimView==='week') {
    const mon = takvimGetMonday(takvimDate);
    const tset = getCampaignTakvimSettings();
    const needSat = tset.active_days.includes('cmt');
    const needSun = tset.active_days.includes('paz');
    const extra = needSun ? 6 : needSat ? 5 : 4;
    const last = new Date(mon);
    last.setDate(last.getDate() + extra);
    startD = takvimFmtD(mon);
    endD = takvimFmtD(last);
  } else {
    const y = takvimDate.getFullYear(), m = takvimDate.getMonth();
    startD = `${y}-${String(m+1).padStart(2,'0')}-01`;
    endD = `${y}-${String(m+1).padStart(2,'0')}-${new Date(y,m+1,0).getDate()}`;
  }
  try {
    const all = takvimAllView();
    if (!all && typeof SB_URL !== 'undefined' && typeof mbAuthHeaders === 'function') {
      const now = Date.now();
      if (now - (_takvimClearAt[takvimCampId] || 0) > 600000) {
        _takvimClearAt[takvimCampId] = now;
        fetch(`${SB_URL}/rest/v1/rpc/mb_clear_empty_slots`, {
          method: 'POST',
          headers: mbAuthHeaders(),
          body: JSON.stringify({ p_campaign: takvimCampId }),
        }).catch(() => {});
      }
    }
    // Kilit temizliği takvim okumayı bekletmesin — arka planda.
    if (!all && typeof mbSweepSlotHolds === 'function') void mbSweepSlotHolds();
    const campRow = !all && typeof campaigns !== 'undefined' && campaigns ? campaigns.find((x) => x.id === takvimCampId) : null;
    const firmId = campRow?.firm_id || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
    await Promise.all([
      ensureFirmTakvimDefaultsLoaded(firmId),
      firmId ? loadFirmAppointmentResults(firmId, false).catch(() => {}) : Promise.resolve(),
    ]);
    let slots = [];
    if (all) {
      const pack = firmId ? await takvimCampChoices(firmId) : { active: [], paused: [] };
      const allow = new Set([...(pack.active || []), ...(window._takvimShowPaused ? (pack.paused || []) : [])].map((c) => c.id));
      const rows = firmId
        ? await takvimReadRange(`takvim_slots?firm_id=eq.${firmId}&tarih=gte.${startD}&tarih=lte.${endD}&appointment_id=not.is.null&order=tarih.asc,baslangic_saat.asc,id.asc`)
        : [];
      slots = (rows || []).filter((s) => allow.has(s.campaign_id));
    } else {
      slots = await takvimReadRange(`takvim_slots?campaign_id=eq.${takvimCampId}&tarih=gte.${startD}&tarih=lte.${endD}&order=tarih.asc,baslangic_saat.asc,id.asc`);
    }
    if (_takvimLoadAgain) return;
    if (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(slots)) {
      if (typeof renderTakvimGrid === 'function' && takvimSlots.length) renderTakvimGrid();
      return;
    }
    const ids = (slots || []).filter(s=>s.appointment_id).map(s=>s.appointment_id);
    const appts = [];
    const apptOpts = { timeoutMs: 12000 };
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const part = await sb(`appointments?id=in.(${chunk.join(',')})&select=${TAKVIM_APPT_SELECT}`, apptOpts);
      if (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(part)) {
        if (typeof renderTakvimGrid === 'function' && takvimSlots.length) renderTakvimGrid();
        return;
      }
      if (!Array.isArray(part)) throw new Error('appointments');
      appts.push(...part);
    }
    if (_takvimLoadAgain) return;
    takvimSlots = slots || [];
    takvimAppts = appts;
    const agentIds = [...new Set(takvimAppts.map((a) => a.agent_id).concat(takvimSlots.map((s) => s.kilitli_agent_id)).filter(Boolean))];
    window._takvimAgentNameById = window._takvimAgentNameById || {};
    const sideJobs = [];
    if (typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin()) sideJobs.push(takvimLoadCustomerNames(takvimAppts));
    if (agentIds.length) {
      sideJobs.push(sb(`users?id=in.(${agentIds.join(',')})&select=id,name`, { timeoutMs: 8000 }).then((urows) => {
        (urows || []).forEach((u) => {
          if (u?.id) window._takvimAgentNameById[u.id] = u.name;
        });
      }).catch(() => {}));
    }
    if (sideJobs.length) await Promise.all(sideJobs);
    takvimClosedDays = {};
    takvimSlots.filter(s=>s.gun_kapali).forEach(s=>{ takvimClosedDays[s.tarih]=true; });
    renderTakvimGrid();
    takvimPaintEmptyHint(all);
    renderTakvimFailed();
    requestAnimationFrame(() => {
      takvimApplyWeekRowHeights();
      requestAnimationFrame(takvimApplyWeekRowHeights);
    });
    if (typeof takvimContinuePlzMeasure === 'function') takvimContinuePlzMeasure();
    if (typeof jmRestylePickedSlots === 'function') jmRestylePickedSlots();
    if (typeof jmPaintJobCalBar === 'function' && typeof jmJobPickOn === 'function' && jmJobPickOn()) jmPaintJobCalBar();
    if (!all && typeof mbAiTouchCampHealth === 'function') mbAiTouchCampHealth(takvimCampId);
  } catch(e) { toast('Takvim hatası: '+e.message,'err'); }
}

function takvimPaintEmptyHint(all) {
  const host = takvimGridEl()?.parentElement;
  if (!host) return;
  let hint = host.querySelector(':scope > .takvim-empty-hint');
  const empty = !(takvimSlots || []).some((s) => !s.gun_kapali);
  if (!empty) {
    hint?.remove();
    return;
  }
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'takvim-empty-hint';
    hint.setAttribute('role', 'status');
    host.appendChild(hint);
  }
  const key = all ? 'cal.empty.all' : (mbIsFirmAdmin() ? 'cal.empty.admin' : 'cal.empty.agent');
  hint.textContent = t(key);
}

function takvimApplyWeekRowHeights() {
  if (takvimView === 'month') return;
  ['takvim-grid', 'takvim-grid-ov'].forEach((gid) => {
    const grid = document.getElementById(gid);
    const inner = grid?.querySelector('.takvim-week-grid-inner');
    if (!inner) return;
    const numHrs = parseInt(inner.dataset.takvimHrs || '0', 10);
    if (!numHrs) return;
    const header = parseInt(inner.dataset.takvimHdr || '40', 10);
    inner.style.height = '100%';
    inner.style.minHeight = '0';
    inner.style.gridTemplateRows = `${header}px repeat(${numHrs}, minmax(0, 1fr))`;
  });
}

function _ensureTakvimWeekResizeListener() {
  if (window._takvimWeekResizeBound) return;
  window._takvimWeekResizeBound = true;
  window.addEventListener('resize', () => {
    if (takvimView === 'month') return;
    const pg = document.getElementById('page-takvim');
    const ov = document.getElementById('takvim-popup-overlay');
    if (!pg?.classList.contains('active') && !ov?.classList.contains('open')) return;
    clearTimeout(window._takvimWeekResizeTimer);
    window._takvimWeekResizeTimer = setTimeout(takvimApplyWeekRowHeights, 120);
  });
}

function takvimGridEl() {
  return document.getElementById(window._takvimGridId || 'takvim-grid');
}

function takvimGridToken() {
  return String(window._takvimGridId || 'takvim-grid').replace(/[^a-z0-9_-]/gi, '');
}

/** Saat hücresi yalnızca açık olan ızgarada aranır. İki takvim aynı id'yi taşıyınca getElementById ilkini (gizli sayfa) döndürür. */
function takvimHourCell(dateStr, hour) {
  const grid = takvimGridEl();
  if (!grid || !dateStr) return null;
  const hh = String(hour == null ? '' : hour).padStart(2, '0');
  return grid.querySelector(`[data-tk-date="${dateStr}"][data-tk-hour="${hh}"]`);
}

function takvimMonthSlotHost(dateStr) {
  const grid = takvimGridEl();
  if (!grid || !dateStr) return null;
  return grid.querySelector(`[data-tk-month-slots="${dateStr}"]`);
}

function takvimHourCells() {
  const grid = takvimGridEl();
  return grid ? grid.querySelectorAll('[data-tk-hour]') : [];
}

function takvimSlotIsPainted(tarih, bas) {
  if (takvimView === 'month') return !!takvimMonthSlotHost(tarih);
  const hour = String(bas || '09:00').split(':')[0];
  return !!takvimHourCell(tarih, hour);
}

/** Kayıt görünür aralığın dışındaysa o güne kaydır; hafta sonu kapalıysa gün görünümüne geç. */
async function takvimShowCreatedSlot(tarih, bas) {
  if (takvimSlotIsPainted(tarih, bas)) return true;
  const d = new Date(`${tarih}T12:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  takvimDate = d;
  takvimDate.setHours(0, 0, 0, 0);
  const tset = getCampaignTakvimSettings();
  const hour = parseInt(String(bas || '09:00').split(':')[0], 10);
  const hourOk = Number.isFinite(hour) && hour >= tset.startH && hour <= tset.endH;
  const dayOk = tset.active_days.includes(takvimDayKeyFromDate(d));
  if (hourOk && !dayOk && takvimView !== 'day') {
    takvimView = 'day';
    syncTakvimViewButtonStyles();
  }
  await loadTakvimSlots();
  return takvimSlotIsPainted(tarih, bas);
}

/** Bugünün sütununda, şu anki saati gösteren ince çizgi (Berlin saati). */
function takvimPaintNowLine() {
  const grid = takvimGridEl();
  if (!grid || takvimView === 'month') return;
  grid.querySelectorAll('.tk-now').forEach((el) => el.remove());
  const clock = mbBerlinClock(new Date());
  const hh = clock.time.slice(0, 2);
  const mm = Number(clock.time.slice(3, 5));
  const cell = takvimHourCell(clock.day, hh);
  if (!cell) return;
  const line = document.createElement('div');
  line.className = 'tk-now';
  line.style.top = `${Math.round((mm / 60) * 100)}%`;
  line.title = clock.time.slice(0, 5);
  cell.appendChild(line);
  if (!window._takvimNowTimer) {
    window._takvimNowTimer = setInterval(() => {
      if (document.getElementById('page-takvim')?.classList.contains('active')) takvimPaintNowLine();
    }, 60000);
  }
}

function renderTakvimGrid() {
  const grid = takvimGridEl();
  if (!grid) return;
  if (takvimView === 'week') takvimApplyFridayRoll();
  if (takvimView==='month') { renderTakvimMonthGrid(grid); void paintTakvimWeekCustomer(); return; }
  const isDay = takvimView==='day';
  const tset = getCampaignTakvimSettings();
  const activeSet = new Set(tset.active_days);
  const startDt = isDay ? new Date(takvimDate) : takvimGetMonday(takvimDate);
  if (isDay) startDt.setHours(0, 0, 0, 0);
  const needSat = activeSet.has('cmt');
  const needSun = activeSet.has('paz');
  const daysCount = isDay ? 1 : needSun ? 7 : needSat ? 6 : 5;
  const endDt = new Date(startDt);
  endDt.setDate(endDt.getDate() + (daysCount - 1));
  const lbl = document.getElementById(window._takvimWeekLabelId||'takvim-week-label');
  if (lbl) {
    if (isDay) lbl.textContent = `${takvimWeekdayName(startDt, 'long')} ${takvimCivilStamp(startDt)}`;
    else lbl.textContent = `${takvimCivilStamp(startDt)} – ${takvimCivilStamp(endDt)}`;
  }
  const shH = tset.startH;
  const endH = tset.endH;
  const numHrs = Math.max(1, endH - shH + 1);
  const isAdmin = mbIsFirmAdmin();
  const headerRowPx = 40;
  let h = `<div class="takvim-week-grid-inner" data-takvim-hrs="${numHrs}" data-takvim-hdr="${headerRowPx}" style="display:grid;width:100%;height:100%;min-height:0;box-sizing:border-box;grid-template-columns:56px repeat(${daysCount},minmax(0,1fr));grid-template-rows:${headerRowPx}px repeat(${numHrs},minmax(0,1fr));">`;
  h += '<div class="tk-gutter tk-gutter--corner"></div>';
  for (let d=0; d<daysCount; d++) {
    const dt = new Date(startDt); dt.setDate(dt.getDate()+d);
    const ds = takvimFmtD(dt);
    const isToday = takvimIsBerlinToday(dt);
    const isClosed = takvimClosedDays[ds];
    const headClick = isAdmin && !takvimAllView() ? `onclick="takvimHeaderClick('${ds}')"` : '';
    const click = headClick;
    const wdShort = takvimWeekdayName(dt, 'short');
    const cls = `tk-head${isToday ? ' tk-head--today' : ''}${isClosed ? ' tk-head--closed' : ''}${headClick ? ' tk-head--click' : ''}`;
    h += `<div class="${cls}" ${click}><span class="tk-head-wd">${wdShort}</span><span class="tk-head-d">${dt.getDate()}</span></div>`;
  }
  for (let hr = shH; hr <= endH; hr++) {
    const hh = String(hr).padStart(2,'0');
    h += `<div class="tk-hour">${hh}:00</div>`;
    for (let d=0; d<daysCount; d++) {
      const dt = new Date(startDt); dt.setDate(dt.getDate()+d);
      const ds = takvimFmtD(dt);
      const isClosed = takvimClosedDays[ds];
      const isToday = takvimIsBerlinToday(dt);
      const dayKey = takvimDayKeyFromDate(dt);
      const colActive = activeSet.has(dayKey);
      const canClick = isAdmin && !takvimAllView() && !isClosed && colActive;
      const click = canClick ? `onclick="takvimCellClick('${ds}','${hh}',event)"` : '';
      const cls = `tk-cell${isClosed ? ' tk-cell--closed' : ''}${!colActive && !isClosed ? ' tk-cell--off' : ''}${isToday ? ' tk-cell--today' : ''}${canClick ? ' tk-cell--click' : ''}`;
      h += `<div id="tc_${takvimGridToken()}_${ds}_${hh}" data-tk-date="${ds}" data-tk-hour="${hh}" class="${cls}" ${click}></div>`;
    }
  }
  h += '</div>'; grid.innerHTML = h;
  renderTakvimSlots();
  renderTakvimFilterBar();
  takvimPaintNowLine();
  void paintTakvimWeekCustomer();
  _ensureTakvimWeekResizeListener();
  requestAnimationFrame(() => {
    takvimApplyWeekRowHeights();
    requestAnimationFrame(takvimApplyWeekRowHeights);
  });
}

function renderTakvimMonthGrid(grid) {
  const y=takvimDate.getFullYear(), m=takvimDate.getMonth(), locale=typeof mbLocale === 'function' ? mbLocale() : (currentLang==='de'?'de-DE':'tr-TR');
  const tset = getCampaignTakvimSettings();
  const showWeekend = tset.active_days.includes('cmt') || tset.active_days.includes('paz');
  const dNamesStr = typeof t === 'function' ? t(showWeekend ? 'cal.dow_short_full' : 'cal.dow_short_week') : '';
  const dNames = dNamesStr ? dNamesStr.split(',') : (showWeekend
    ? (currentLang==='de' ? ['Mo','Di','Mi','Do','Fr','Sa','So'] : ['Pzt','Sal','Çar','Per','Cum','Cmt','Paz'])
    : (currentLang==='de' ? ['Mo','Di','Mi','Do','Fr'] : ['Pzt','Sal','Çar','Per','Cum']));
  const cols = showWeekend ? 7 : 5;
  let h = `<div class="tk-month-grid" style="display:grid;grid-template-columns:repeat(${cols},1fr);">`;
  dNames.forEach(d => h += `<div class="tk-month-head">${d}</div>`);
  const first = new Date(y, m, 1);
  let cur = takvimGetMonday(first);
  const last = new Date(y, m + 1, 0);
  let end = new Date(last);
  const edLast = end.getDay() || 7;
  end.setDate(end.getDate() + (7 - edLast));
  while (cur <= end) {
    const wd = cur.getDay();
    if (showWeekend || (wd !== 0 && wd !== 6)) {
      const ds = takvimFmtD(cur);
      const other = cur.getMonth() !== m;
      const today = takvimIsBerlinToday(cur);
      h += `<div id="mc_${takvimGridToken()}_${ds}" data-tk-month="${ds}" class="tk-month${other ? ' tk-month--other' : ''}${today ? ' tk-month--today' : ''}"><div class="tk-month-d">${cur.getDate()}</div><div data-tk-month-slots="${ds}" class="tk-month-slots"></div></div>`;
    }
    cur.setDate(cur.getDate() + 1);
  }
  h += '</div>'; grid.innerHTML = h;
  renderTakvimSlots();
  renderTakvimFilterBar();
}

function renderTakvimSlots() {
  if (takvimView === 'month') {
    renderTakvimSlotsMonth();
    return;
  }
  const isAdmin = mbIsFirmAdmin();
  const visible = takvimSlots.filter((s) => takvimSlotListed(s) && takvimSlotPasses(s, takvimApptOf(s)));
  const byDate = {};
  visible.forEach((s) => {
    const d = s.tarih;
    if (!byDate[d]) byDate[d] = [];
    byDate[d].push(s);
  });
  Object.keys(byDate).forEach((dateStr) => {
    const daySlots = byDate[dateStr].slice().sort((a, b) => takvimTimeToMinutes(a.baslangic_saat) - takvimTimeToMinutes(b.baslangic_saat));
    const ranges = daySlots.map((sl) => {
      const shRaw = sl.baslangic_saat || '09:00';
      const ehRaw = sl.bitis_saat || takvimAddHours(shRaw.slice(0, 5), takvimSlotDurHours());
      return { sl, s: takvimTimeToMinutes(shRaw), e: takvimTimeToMinutes(ehRaw) };
    });
    const n = ranges.length;
    const parent = ranges.map((_, i) => i);
    function find(i) {
      return parent[i] === i ? i : (parent[i] = find(parent[i]));
    }
    function union(i, j) {
      parent[find(i)] = find(j);
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (ranges[i].s < ranges[j].e && ranges[j].s < ranges[i].e) union(i, j);
      }
    }
    const groupMap = {};
    ranges.forEach((r, i) => {
      const root = find(i);
      if (!groupMap[root]) groupMap[root] = [];
      groupMap[root].push(r);
    });
    Object.values(groupMap).forEach((group) => {
      const count = group.length;
      const colEnd = new Array(count).fill(0);
      group.sort((a, b) => a.s - b.s);
      let maxCol = 0;
      group.forEach((r) => {
        let col = 0;
        for (let c = 0; c < count; c++) {
          if (colEnd[c] <= r.s) {
            col = c;
            break;
          }
        }
        colEnd[col] = r.e;
        r.col = col;
        if (col > maxCol) maxCol = col;
      });
      const numCols = maxCol + 1;
      group.forEach((r) => {
        let colspan = 1;
        for (let c = r.col + 1; c < numCols; c++) {
          const blocked = group.some((other) => other.col === c && other.s < r.e && other.e > r.s);
          if (!blocked) colspan++;
          else break;
        }
        const sl = r.sl;
        const appt = takvimAppts.find((a) => a.id === sl.appointment_id);
        const hour = String(sl.baslangic_saat || '09:00').split(':')[0].padStart(2, '0');
        const cell = takvimHourCell(dateStr, hour);
        if (!cell) return;
        const el = makeTakvimSlotEl(sl, appt, isAdmin, numCols);
        const [sh, sm] = sl.baslangic_saat.split(':').map(Number);
        const ehStr = sl.bitis_saat || takvimAddHours(`${String(sh).padStart(2, '0')}:${String(sm || 0).padStart(2, '0')}`, takvimSlotDurHours());
        const [eh, em] = ehStr.split(':').map(Number);
        const durHours = eh + em / 60 - (sh + (sm || 0) / 60);
        const topPct = ((sm || 0) / 60) * 100;
        const hPct = durHours * 100;
        const hExtra = Math.max(0, durHours - 1);
        el.style.cssText += `;position:absolute;top:calc(${topPct}%);height:calc(${hPct}% + ${hExtra}px);left:calc(${(100 / numCols) * r.col}% + 2px);width:calc(${(100 / numCols) * colspan}% - 4px);z-index:10;box-sizing:border-box;`;
        cell.appendChild(el);
      });
    });
  });
  setTimeout(setupDropZones, 50);
}

function renderTakvimSlotsMonth() {
  takvimSlots.filter((s) => takvimSlotListed(s) && takvimSlotPasses(s, takvimApptOf(s))).forEach(s=>{
    const el = takvimMonthSlotHost(s.tarih);
    if (!el) return;
    const appt = takvimAppts.find(a=>a.id===s.appointment_id);
    const div = document.createElement('div');
    const vis = getSlotGradientAndText(s, appt);
    div.style.cssText = `font-size:9px;padding:2px 4px;border-radius:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;font-weight:700;background:${vis.background};color:${vis.color};`;
    const own = !appt || takvimOwnsAppt(appt);
    if (appt) {
      const nm = own ? _takvimApptCardName(appt) : '***';
      const badge = own ? takvimPlzBadge(appt) : '';
      const campBit = takvimAllView() ? `${takvimCampShort(s.campaign_id)} ` : '';
      div.textContent = `${s.baslangic_saat.slice(0, 5)} ${campBit}${nm}`;
      if (badge) {
        div.style.position = 'relative';
        div.insertAdjacentHTML('afterbegin', badge);
      }
    } else {
      div.textContent = `${s.baslangic_saat.slice(0, 5)} ${t('cal.filter.empty')}`;
    }
    if (!own) {
      div.style.cursor = 'default';
      div.onclick = (e) => e.stopPropagation();
      div.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); takvimHideTip(); };
    } else {
      div.onclick = () => openTakvimSlotDetail(s, appt);
      div.oncontextmenu = (e) => { e.preventDefault(); takvimHideTip(); showSlotContextMenu(e, s, appt); };
    }
    if (appt && own) {
      div.addEventListener('mouseenter', () => {
        clearTimeout(window._takvimTipTimer);
        window._takvimTipTimer = setTimeout(() => takvimShowTip(div, appt), 280);
      });
      div.addEventListener('mouseleave', () => takvimHideTip());
    }
    el.appendChild(div);
  });
}

function takvimSlotMoveMarkup(slotId, reserveBottom = false) {
  const bottomPx = reserveBottom ? 30 : 2;
  const step = typeof takvimShiftMin === 'function' ? takvimShiftMin(getCampaignTakvimSettings().shift_min) : 30;
  const back = typeof tReplace === 'function' ? tReplace('cal.shift.back', { n: step }) : `-${step} dk`;
  const fwd = typeof tReplace === 'function' ? tReplace('cal.shift.fwd', { n: step }) : `+${step} dk`;
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  return `<div class="tak-slot-move" onmousedown="event.stopPropagation()" style="position:absolute;left:2px;bottom:${bottomPx}px;width:28px;z-index:22;display:flex;flex-direction:column;gap:2px;align-items:stretch;justify-content:flex-end;box-sizing:border-box;">
<button type="button" class="btn-tak-shift" title="${esc(back)}" onclick="event.stopPropagation();nudgeTakvimSlot('${slotId}',-${step})">▲</button>
<button type="button" class="btn-tak-shift" title="${esc(fwd)}" onclick="event.stopPropagation();nudgeTakvimSlot('${slotId}',${step})">▼</button>
</div>`;
}

function takvimSlotQuickAddMarkup(slotId) {
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  return `<button type="button" class="btn-tak-slot-add" title="${esc(t('appt.slot.addSame'))}" onmousedown="event.stopPropagation()" onclick="event.stopPropagation();addAdjacentEmptySlot('${slotId}')"><i class="ph ph-plus" style="font-size:13px;font-weight:800;"></i></button>`;
}

function _takvimApptCardName(appt) {
  const v = String(appt?.vorname || '').trim();
  const n = String(appt?.nachname || '').trim();
  if (v && n) return `${v} ${n}`;
  return n || v || '—';
}

function _takvimApptCardAddr(appt) {
  const parts = [String(appt?.strasse || '').trim(), String(appt?.ortschaft || '').trim()].filter(Boolean);
  const tail = parts.length ? parts.join(', ') : '—';
  return `${appt?.plz || '—'} – ${tail}`;
}

function takvimSlotCustomerMarkup(appt) {
  const name = String(window._takvimCustomerNameById?.[appt?.customer_id] || '').trim();
  if (!name) return '';
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  return `<div class="tak-slot-cust" title="${esc(name)}">${esc(name)}</div>`;
}

function takvimSlotCallMarkup(slot, appt) {
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const id = String(appt?.contact_id || '').trim();
  const aid = String(appt?.id || '').trim();
  const phone = String(appt?.telefonnummer || '').replace(/\D/g, '');
  const canCall = aid && (phone.length >= 6 || (id && (typeof isValidUUID !== 'function' || isValidUUID(id))));
  if (aid) {
    window._takvimCallAppt = window._takvimCallAppt || {};
    window._takvimCallAppt[aid] = appt;
  }
  const call = canCall
    ? `<button type="button" class="btn-tak-dist" title="${esc(t('field.call'))}" onclick="event.stopPropagation();openDialerForContact('${esc(id)}', window._takvimCallAppt['${esc(aid)}'])"><i class="ph ph-phone" style="font-size:12px;"></i></button>`
    : '';
  const mail = aid
    ? `<button type="button" class="btn-tak-dist" title="Mail" onclick="event.stopPropagation();openMailForAppt(window._takvimCallAppt['${esc(aid)}'])"><i class="ph ph-envelope" style="font-size:12px;"></i></button>`
    : '';
  const dist = `<button type="button" class="btn-tak-dist" title="${esc(t('appt.dist.all'))}" onclick="event.stopPropagation();toggleTakvimDistAll('${esc(slot?.id || '')}')"><i class="ph ph-path" style="font-size:12px;"></i></button>`;
  return `<div class="tak-slot-dist" onmousedown="event.stopPropagation()" style="position:absolute;bottom:2px;right:2px;z-index:22;display:flex;gap:4px;align-items:center;">
${call}${mail}${dist}
</div>`;
}

function takvimOwnsAppt(appt) {
  if (!appt) return false;
  if (typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin()) return true;
  if ((currentUser?.role || '') === 'qc') return true;
  const mine = String(currentUser?.id || '');
  return !!mine && String(appt.agent_id || '') === mine;
}

function makeTakvimSlotEl(slot, appt, isAdmin, colCount) {
  const el = document.createElement('div');
  el.classList.add('takvim-slot-el');
  const dense = colCount && colCount > 2;
  if (dense) el.classList.add('takvim-slot-many');
  el.dataset.slotId = slot.id;
  const vis = getSlotGradientAndText(slot, appt);
  const fzBase = dense ? 10 : 12;
  const fzSm = dense ? 9 : 11;
  const canShift = isAdmin && !takvimAllView() && slot.durum !== 'kilitli' && !slot.gun_kapali;
  const canQuickAdd = canShift;
  const pr = 30;
  const pl = dense ? 4 : 6;
  const pt = dense ? 4 : 6;
  const filled = !!(appt || (slot.appointment_id && slot.durum !== 'bos' && slot.durum !== 'kilitli'));
  const empty = !filled && slot.durum === 'bos';
  const custChip = filled && appt && isAdmin ? takvimSlotCustomerMarkup(appt) : '';
  const callBtn = filled && appt && (isAdmin || appt.agent_id === currentUser?.id) ? takvimSlotCallMarkup(slot, appt) : '';
  const pb =
    custChip ? 18 : canShift ? 6 : dense ? 4 : 6;
  el.style.cssText = `border-radius:4px;padding:${pt}px ${pr}px ${pb}px ${pl}px;font-size:${fzBase}px;cursor:pointer;overflow:hidden;box-shadow:none;background:${vis.background};color:${vis.color};text-align:left;`;
  if (empty) {
    const emptyWord = typeof t === 'function' ? t('cal.filter.empty') : 'Boş';
    el.innerHTML = `${canShift ? takvimSlotMoveMarkup(slot.id, false) : ''}<div style="font-weight:700;opacity:.95;font-size:${fzSm}px;text-align:left;">${emptyWord} ${slot.baslangic_saat.slice(0,5)}</div>${canQuickAdd ? `<div class="tak-slot-add-wrap" onmousedown="event.stopPropagation()">${takvimSlotQuickAddMarkup(slot.id)}</div>` : ''}`;
    el.onclick = async (ev) => {
      ev.stopPropagation();
      if (typeof jmJobPickOn === 'function' && jmJobPickOn() && String(slot.campaign_id || takvimCampId) === String(window._jmCalPick.campaignId)) {
        jmTogglePickedSlot(slot);
        jmPaintJobCalBar();
        return;
      }
      const pick = window._takvimMovePick;
      if (
        pick &&
        String(slot.campaign_id || '') === String(pick.campaignId || '') &&
        slot.id !== pick.fromSlotId &&
        slot.durum === 'bos' &&
        !slot.gun_kapali &&
        !slot.alta_tasindi
      ) {
        if (!(await mbConfirm('Randevuyu bu slota taşımak istiyor musunuz?', 'Randevuyu taşı'))) return;
        const ok = await takvimExecuteMoveAppointment(pick.fromSlotId, slot.id, pick.apptId);
        if (!ok) return;
        takvimClearMovePickMode();
        await loadTakvimSlots();
        toast('Randevu taşındı ✓', 'ok');
        return;
      }
      if (pick && slot.id !== pick.fromSlotId) {
        toast(t('cal.move.samecamp'), 'warn');
        return;
      }
      if (isAdmin) openTakvimSlotDetail(slot, null);
      else lockAndBookSlot(slot);
    };
  } else if (slot.durum==='kilitli' && !appt) {
    const lockedWord = typeof t === 'function' ? t('cal.filter.locked') : 'Kilitli';
    const showName = !!isAdmin || (typeof mbShowLockName === 'function' && mbShowLockName(slot.campaign_id));
    const who = showName ? String(window._takvimAgentNameById?.[slot.kilitli_agent_id] || '').trim() : '';
    const escH = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
    const nameLine = who ? `<div style="font-weight:800;font-size:${fzSm}px;">${escH(who)}</div>` : '';
    el.innerHTML = `<div style="font-weight:650;">${lockedWord} ${slot.baslangic_saat.slice(0,5)}</div>${nameLine}`;
    el.style.color = '#1e40af';
    el.onclick = (ev) => ev.stopPropagation();
  } else if (appt) {
    const show = takvimOwnsAppt(appt);
    const plzLine = show ? takvimPlzBadge(appt) : '';
    let distAllHtml = '';
    if (show && !plzLine && _takvimDistAllOriginId && _takvimDistAllOriginId !== slot.id && slot.durum === 'dolu') {
      const origin = takvimSlots.find((x) => x.id === _takvimDistAllOriginId);
      const oa = takvimAppts.find((a) => a.id === origin?.appointment_id);
      if (oa?.plz && appt?.plz) {
        const r = typeof takvimCachedRoute === 'function' ? takvimCachedRoute(oa.plz, appt.plz) : _takvimPlzRouteCache[`${oa.plz}_${appt.plz}`];
        if (r) distAllHtml = `<div class="tk-slot-meta">${takvimDistHtml(r.km, r.min)}</div>`;
      }
    }
    const tEnd = (slot.bitis_saat || takvimAddHours(slot.baslangic_saat.slice(0, 5), takvimSlotDurHours())).slice(0, 5);
    const timeLn = `${slot.baslangic_saat.slice(0, 5)}–${tEnd}`;
    const nm = show ? _takvimApptCardName(appt) : '***';
    const adr = show ? _takvimApptCardAddr(appt) : '***';
    const agRaw =
      show
        ? String(appt.agent_name || '').trim() ||
          String(window._takvimAgentNameById?.[appt.agent_id] || '').trim() ||
          ''
        : '';
    const ag = show ? agRaw || '—' : '—';
    const fzName = dense ? 10 : 13;
    const fzLine = dense ? 8 : 11;
    const fzAg = fzLine;
    const escH = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
    const campLine = takvimAllView()
      ? `<div style="font-size:${fzAg}px;font-weight:800;letter-spacing:.02em;">${escH(takvimCampShort(slot.campaign_id))}</div>`
      : '';
    const nmWrap = dense ? 'tak-slot-card-name tak-slot-card-name--dense' : 'tak-slot-card-name';
    const addrWrap = dense ? 'tak-slot-card-addr tak-slot-card-addr--dense' : 'tak-slot-card-addr';
    el.innerHTML = `${plzLine}${canShift ? takvimSlotMoveMarkup(slot.id, true) : ''}<div class="takvim-slot-card" style="display:flex;flex-direction:column;gap:2px;line-height:1.2;max-width:100%;align-items:flex-start;text-align:left;">
${campLine}<div class="${nmWrap}" style="font-weight:800;font-size:${fzName}px;">${nm}</div>
<div class="${addrWrap}" style="font-size:${fzLine}px;font-weight:600;opacity:.93;">${adr}</div>
<div class="${addrWrap}" style="font-size:${fzLine}px;font-weight:600;opacity:.93;">${timeLn}</div>
<div class="${addrWrap}" style="font-size:${fzLine}px;font-weight:600;opacity:.93;">Agent: ${ag}</div></div>${distAllHtml}${custChip}${callBtn}${canQuickAdd ? `<div class="tak-slot-add-wrap" onmousedown="event.stopPropagation()">${takvimSlotQuickAddMarkup(slot.id)}</div>` : ''}`;
    if (show) {
      el.onclick = (ev) => {
        ev.stopPropagation();
        openTakvimSlotDetail(slot, appt);
      };
    } else {
      el.style.cursor = 'default';
      el.onclick = (ev) => ev.stopPropagation();
    }
  } else {
    el.innerHTML = `${canShift ? takvimSlotMoveMarkup(slot.id, false) : ''}<div style="font-size:${fzSm}px;font-weight:700;text-align:left;">${slot.baslangic_saat.slice(0,5)}</div>${canQuickAdd ? `<div class="tak-slot-add-wrap" onmousedown="event.stopPropagation()">${takvimSlotQuickAddMarkup(slot.id)}</div>` : ''}`;
    el.onclick = (ev) => {
      ev.stopPropagation();
      openTakvimSlotDetail(slot, null);
    };
  }
  const foreignAppt = slot.durum === 'dolu' && appt && !takvimOwnsAppt(appt);
  el.oncontextmenu = (e) => {
    e.preventDefault();
    if (typeof takvimHideTip === 'function') takvimHideTip();
    if (foreignAppt) return;
    showSlotContextMenu(e, slot, appt);
  };
  if (slot.durum === 'dolu' && appt && takvimOwnsAppt(appt)) {
    el.addEventListener('mouseenter', () => {
      clearTimeout(window._takvimTipTimer);
      window._takvimTipTimer = setTimeout(() => takvimShowTip(el, appt), 280);
    });
    el.addEventListener('mouseleave', () => takvimHideTip());
  }
  if (!takvimAllView() && (slot.durum === 'bos' || (slot.durum === 'dolu' && appt))) initSlotDrag(el, slot, appt);
  if (typeof jmJobPickOn === 'function' && jmJobPickOn() && window._jmCalPick.ids.has(slot.id)) el.classList.add('jm-slot-picked');
  return el;
}

let _takvimStatusOn = new Set();
let _takvimStatusSeen = new Set();
let _takvimCustomerOn = new Set();
let _takvimCustomerSeen = new Set();
let _takvimFiltersReady = false;
let _takvimSearch = '';
let _takvimChipTimer = 0;

function takvimSlotListed(slot) {
  return !!(slot && !slot.gun_kapali && !slot.alta_tasindi);
}

function takvimApptOf(slot) {
  if (!slot?.appointment_id) return null;
  return (takvimAppts || []).find((a) => a.id === slot.appointment_id) || null;
}

function takvimSlotStatusKey(slot, appt) {
  if (appt) return (typeof _normResultKey === 'function' ? _normResultKey(appt.durum) : String(appt.durum || '')) || 'dolu';
  if (slot?.durum === 'bos') return 'bos';
  if (slot?.durum === 'kilitli') return 'kilitli';
  return 'dolu';
}

function takvimSlotCustomerKey(appt) {
  return String(appt?.customer_id || '') || '__none__';
}

function takvimResultRows() {
  const camp = typeof campaigns !== 'undefined' && Array.isArray(campaigns) ? campaigns.find((c) => c.id === takvimCampId) : null;
  const fid = camp?.firm_id || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id;
  const rows = (fid && window._apptResultsByFirm?.[fid]) || (typeof defaultAppointmentResults === 'function' ? defaultAppointmentResults() : []);
  return Array.isArray(rows) ? rows : [];
}

function takvimStatusMeta(key) {
  const say = typeof t === 'function' ? t : (k) => k;
  if (key === 'bos') return { label: say('cal.filter.empty'), color: getCampaignTakvimSettings().bos_color || '#3b82f6' };
  if (key === 'kilitli') return { label: say('cal.filter.locked'), color: '#1d4ed8' };
  const cfg = takvimResultRows().find((r) => (typeof _normResultKey === 'function' ? _normResultKey(r.key) : r.key) === key);
  if (cfg) {
    const label = typeof mbResultLabel === 'function' ? mbResultLabel(cfg.key, cfg.label, cfg.label_de) : (cfg.label || key);
    return { label, color: cfg.color || '#64748b' };
  }
  return { label: key, color: '#64748b' };
}

function takvimCustomerChipLabel(key) {
  if (key === '__none__') return typeof t === 'function' ? t('cal.filter.nocust') : 'Müşterisiz';
  return window._takvimCustomerNameById?.[key] || t('cal.detail.customer');
}

async function takvimLoadCustomerNames(appts) {
  window._takvimCustomerNameById = window._takvimCustomerNameById || {};
  const ids = [...new Set((appts || []).map((a) => a.customer_id).filter(Boolean))].filter((id) => !window._takvimCustomerNameById[id]);
  if (!ids.length) return;
  const rows = await sb(`customers?id=in.(${ids.join(',')})&select=id,name,code`).catch(() => []);
  (rows || []).forEach((c) => {
    if (!c?.id) return;
    const name = String(c.name || '').trim();
    window._takvimCustomerNameById[c.id] = c.code ? `${c.code} · ${name}` : (name || t('cal.detail.customer'));
  });
}

function takvimOrderedStatusKeys(statusCount) {
  const keys = [];
  ['bos', 'kilitli'].forEach((k) => { if (statusCount[k]) keys.push(k); });
  takvimResultRows().forEach((r) => {
    const k = typeof _normResultKey === 'function' ? _normResultKey(r.key) : String(r.key || '');
    if (k && statusCount[k] && !keys.includes(k)) keys.push(k);
  });
  Object.keys(statusCount).forEach((k) => { if (!keys.includes(k)) keys.push(k); });
  return keys;
}

function takvimSyncFilters(statusKeys, customerKeys) {
  if (!_takvimFiltersReady && (statusKeys.length || customerKeys.length)) _takvimFiltersReady = true;
  statusKeys.forEach((k) => {
    if (!_takvimStatusSeen.has(k)) {
      _takvimStatusSeen.add(k);
      _takvimStatusOn.add(k);
    }
  });
  customerKeys.forEach((k) => {
    if (!_takvimCustomerSeen.has(k)) {
      _takvimCustomerSeen.add(k);
      _takvimCustomerOn.add(k);
    }
  });
}

function takvimSlotPasses(slot, appt) {
  const sk = takvimSlotStatusKey(slot, appt);
  if (_takvimStatusSeen.has(sk) && !_takvimStatusOn.has(sk)) return false;
  const seeCustomer = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  if (seeCustomer && appt) {
    const ck = takvimSlotCustomerKey(appt);
    if (_takvimCustomerSeen.has(ck) && !_takvimCustomerOn.has(ck)) return false;
  } else if (seeCustomer && _takvimCustomerSeen.size > 1 && _takvimCustomerOn.size === 1) {
    return false;
  }
  const q = String(_takvimSearch || '').trim().toLocaleLowerCase('tr-TR');
  if (!q) return true;
  if (!appt) return false;
  const show = mbIsFirmAdmin() || appt.agent_id === currentUser?.id;
  if (!show) return false;
  const blob = [appt.nachname, appt.vorname, appt.telefonnummer, appt.telefon2, appt.plz, appt.ortschaft, appt.strasse]
    .join(' ')
    .toLocaleLowerCase('tr-TR');
  if (blob.includes(q)) return true;
  const digits = q.replace(/\D/g, '');
  if (digits.length >= 3) {
    const phones = `${appt.telefonnummer || ''}${appt.telefon2 || ''}`.replace(/\D/g, '');
    if (phones.includes(digits)) return true;
  }
  return false;
}

function takvimFilterCatalog() {
  const statusCount = {};
  const customerCount = {};
  takvimListedSlots().forEach((slot) => {
    const appt = takvimApptOf(slot);
    const sk = takvimSlotStatusKey(slot, appt);
    statusCount[sk] = (statusCount[sk] || 0) + 1;
    if (appt) {
      const ck = takvimSlotCustomerKey(appt);
      customerCount[ck] = (customerCount[ck] || 0) + 1;
    }
  });
  return { statusCount, customerCount };
}

function takvimListedSlots() {
  return (takvimSlots || []).filter(takvimSlotListed);
}

function takvimRepaintSlots() {
  takvimHideTip();
  const grid = takvimGridEl();
  if (grid) {
    grid.querySelectorAll('.takvim-slot-el').forEach((el) => el.remove());
    grid.querySelectorAll('[data-tk-month-slots]').forEach((el) => { el.innerHTML = ''; });
    renderTakvimSlots();
  }
  renderTakvimFilterBar();
}

function takvimFilterShowAll() {
  clearTimeout(_takvimChipTimer);
  _takvimStatusSeen.forEach((k) => _takvimStatusOn.add(k));
  _takvimCustomerSeen.forEach((k) => _takvimCustomerOn.add(k));
  takvimRepaintSlots();
}

function takvimChipAct(kind, key, mode) {
  clearTimeout(_takvimChipTimer);
  const set = kind === 'status' ? _takvimStatusOn : _takvimCustomerOn;
  if (mode === 'dbl') {
    set.clear();
    set.add(key);
    takvimRepaintSlots();
    return;
  }
  _takvimChipTimer = setTimeout(() => {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    takvimRepaintSlots();
  }, 220);
}

function takvimPaintChipRow(host, kind, keys, counts) {
  if (!host) return;
  host.replaceChildren();
  if (!keys.length) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  const say = typeof t === 'function' ? t : (k) => k;
  if (kind === 'status') {
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'takvim-chip takvim-chip-all';
    all.textContent = say('cal.filter.all');
    all.addEventListener('click', () => takvimFilterShowAll());
    host.appendChild(all);
  }
  const onSet = kind === 'status' ? _takvimStatusOn : _takvimCustomerOn;
  keys.forEach((key) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'takvim-chip' + (onSet.has(key) ? '' : ' is-off');
    btn.title = say('cal.filter.hint');
    if (kind === 'status') {
      const meta = takvimStatusMeta(key);
      const dot = document.createElement('span');
      dot.className = 'takvim-chip-dot';
      dot.style.background = meta.color;
      const label = document.createElement('span');
      label.textContent = `${meta.label} (${counts[key] || 0})`;
      btn.append(dot, label);
    } else {
      btn.textContent = `${takvimCustomerChipLabel(key)} (${counts[key] || 0})`;
    }
    btn.addEventListener('click', () => takvimChipAct(kind, key, 'click'));
    btn.addEventListener('dblclick', (ev) => {
      ev.preventDefault();
      takvimChipAct(kind, key, 'dbl');
    });
    host.appendChild(btn);
  });
}

function takvimPlzBadge(appt) {
  if (!_takvimMeasureFromPlz || !appt?.plz) return '';
  const from = typeof takvimNormalizePlz === 'function' ? takvimNormalizePlz(_takvimMeasureFromPlz) : String(_takvimMeasureFromPlz || '');
  const dest = typeof takvimNormalizePlz === 'function' ? takvimNormalizePlz(appt.plz) : String(appt.plz || '');
  const row = _takvimMeasureCache[`${from}_${dest}`] || _takvimMeasureCache[`${_takvimMeasureFromPlz}_${dest}`] || _takvimMeasureCache[`${_takvimMeasureFromPlz}_${appt.plz}`];
  if (!row) return '';
  return `<div class="tk-plz-badge">${takvimDistHtml(row.km, row.min)}</div>`;
}

function renderTakvimFilterBar() {
  const { statusCount, customerCount } = takvimFilterCatalog();
  const statusKeys = takvimOrderedStatusKeys(statusCount);
  const customerKeys = Object.keys(customerCount).sort((a, b) => takvimCustomerChipLabel(a).localeCompare(takvimCustomerChipLabel(b), 'tr'));
  takvimSyncFilters(statusKeys, customerKeys);
  takvimPaintChipRow(document.getElementById('takvim-status-chips'), 'status', statusKeys, statusCount);
  takvimPaintChipRow(document.getElementById('takvim-status-chips-ov'), 'status', statusKeys, statusCount);
  const seeCustomer = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  takvimPaintChipRow(document.getElementById('takvim-customer-chips'), 'customer', seeCustomer ? customerKeys : [], seeCustomer ? customerCount : {});
  takvimPaintChipRow(document.getElementById('takvim-customer-chips-ov'), 'customer', seeCustomer ? customerKeys : [], seeCustomer ? customerCount : {});
}

function takvimSetSearch(value) {
  _takvimSearch = String(value || '');
  ['takvim-search', 'takvim-search-ov'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el && el.value !== _takvimSearch) el.value = _takvimSearch;
  });
  clearTimeout(window._takvimSearchTimer);
  window._takvimSearchTimer = setTimeout(takvimRepaintSlots, 80);
}

function takvimHideTip() {
  clearTimeout(window._takvimTipTimer);
  document.getElementById('takvim-tip')?.remove();
}

function takvimTipRow(label, value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const row = document.createElement('div');
  row.className = 'takvim-tip-row';
  const k = document.createElement('span');
  k.textContent = label;
  const v = document.createElement('div');
  v.textContent = text;
  row.append(k, v);
  return row;
}

function takvimShowTip(anchor, appt) {
  if (!anchor || !appt) return;
  if (!(mbIsFirmAdmin() || appt.agent_id === currentUser?.id)) return;
  takvimHideTip();
  const say = typeof t === 'function' ? t : (k) => k;
  const tip = document.createElement('div');
  tip.id = 'takvim-tip';
  tip.className = 'takvim-tip';
  const title = document.createElement('b');
  title.textContent = _takvimApptCardName(appt);
  tip.appendChild(title);
  const phone = [appt.telefonnummer, appt.telefon2].map((x) => String(x || '').trim()).filter(Boolean).join(' · ');
  [takvimTipRow(say('cal.tip.phone'), phone), takvimTipRow(say('cal.tip.address'), _takvimApptCardAddr(appt))].forEach((row) => {
    if (row) tip.appendChild(row);
  });
  const note = String(appt.agent_notu || '').trim();
  if (note) {
    const block = document.createElement('div');
    block.className = 'takvim-tip-note';
    block.textContent = note;
    tip.appendChild(block);
  }
  document.body.appendChild(tip);
  const rect = anchor.getBoundingClientRect();
  let left = rect.left;
  let top = rect.bottom + 8;
  if (left + tip.offsetWidth > window.innerWidth - 8) left = window.innerWidth - tip.offsetWidth - 8;
  if (top + tip.offsetHeight > window.innerHeight - 8) top = rect.top - tip.offsetHeight - 8;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
}

function _ensureTakvimTipScroll() {
  if (window._takvimTipScrollBound) return;
  window._takvimTipScrollBound = true;
  document.addEventListener('scroll', () => takvimHideTip(), true);
}
_ensureTakvimTipScroll();

function takvimCellClickNeedsConfirm() {
  if (localStorage.getItem('mb_takvim_skip_new_slot_confirm') === '1') return false;
  return getCampaignTakvimSettings().confirm_new_slot !== false;
}

async function createTakvimSlotDirect(tarih, bas, bit) {
  if (takvimReadOnlyStop()) return false;
  if (!takvimCampId) { toast('Önce kampanya seçin','err'); return false; }
  if (!currentUser?.firm_id) { toast('Firma bilgisi eksik','err'); return false; }
  try {
    const job = typeof jmJobPickOn === 'function' && jmJobPickOn();
    const rows = await sb('takvim_slots', {
      method: 'POST',
      prefer: 'return=representation',
      body: JSON.stringify({
        campaign_id: takvimCampId,
        firm_id: currentUser.firm_id,
        tarih,
        baslangic_saat: bas,
        bitis_saat: bit,
        durum: 'bos',
        gun_kapali: false,
        job_offer: !!job
      })
    });
    const created = Array.isArray(rows) ? rows[0] : rows;
    if (job && created?.id && typeof jmNoteJobSlot === 'function') jmNoteJobSlot(created.id);
    await loadTakvimSlots();
    const seen = await takvimShowCreatedSlot(tarih, bas);
    toast(seen ? t('cal.slot.created') : t('cal.slot.hidden'), seen ? 'ok' : 'warn');
    return true;
  } catch (e) {
    toast('Hata: ' + e.message, 'err');
    return false;
  }
}

/** Taşıma / tek adım akışları için yeni slot id döndürür (ara reload yok) */
async function createTakvimSlotAndReturnId(tarih, bas, bit) {
  if (takvimReadOnlyStop()) return null;
  if (!takvimCampId) {
    toast('Önce kampanya seçin', 'err');
    return null;
  }
  if (!currentUser?.firm_id) {
    toast('Firma bilgisi eksik', 'err');
    return null;
  }
  try {
    const rows = await sb('takvim_slots', {
      method: 'POST',
      prefer: 'return=representation',
      body: JSON.stringify({
        campaign_id: takvimCampId,
        firm_id: currentUser.firm_id,
        tarih,
        baslangic_saat: bas,
        bitis_saat: bit,
        durum: 'bos',
        gun_kapali: false
      })
    });
    const row = Array.isArray(rows) ? rows[0] : rows;
    return row?.id || null;
  } catch (e) {
    toast('Slot oluşturulamadı: ' + e.message, 'err');
    return null;
  }
}

async function takvimCellClickMovePick(ds, hh) {
  const pick = window._takvimMovePick;
  if (!pick || String(pick.campaignId || '') !== String(takvimCampId || '')) return;
  if (!mbIsFirmAdmin()) return;
  if (takvimClosedDays[ds]) {
    toast('Bu gün kapalı', 'warn');
    return;
  }
  const start = `${String(hh).padStart(2, '0')}:00`;
  const end = takvimAddHours(start, takvimSlotDurHours());
  if (
    !(await mbConfirm(
      tReplace('appt.move.newSlotAsk', { when: `${ds} · ${start}–${String(end).slice(0, 5)}` }),
      t('cal.move.title')
    ))
  )
    return;
  const newId = await createTakvimSlotAndReturnId(ds, start, end);
  if (!newId) return;
  const ok = await takvimExecuteMoveAppointment(pick.fromSlotId, newId, pick.apptId);
  if (!ok) {
    await loadTakvimSlots();
    return;
  }
  takvimClearMovePickMode();
  await loadTakvimSlots();
  toast('Slot oluşturuldu ve randevu taşındı ✓', 'ok');
}

function takvimCellClick(ds, hh, e) {
  if (e?.target?.closest?.('.takvim-slot-el')) return;
  if (takvimReadOnlyStop()) return;
  const pick = window._takvimMovePick;
  if (pick && String(pick.campaignId || '') === String(takvimCampId || '')) {
    void takvimCellClickMovePick(ds, hh);
    return;
  }
  if (pick) {
    toast(t('cal.move.samecamp'), 'warn');
    return;
  }
  if (!takvimCampId) { toast('Önce kampanya seçin','err'); return; }
  const start = `${hh}:00`;
  const end = takvimAddHours(start, takvimSlotDurHours());
  if (!takvimCellClickNeedsConfirm()) {
    void createTakvimSlotDirect(ds, start, end);
    return;
  }
  openTakvimNewSlotModal(ds, start, end);
}

async function takvimHeaderClick(ds) {
  if (takvimReadOnlyStop()) return;
  const isClosed = takvimClosedDays[ds];
  if (!(await mbConfirm(isClosed ? (typeof t === 'function' ? t('cal.day.open') : 'Günü açmak istiyor musunuz?') : (typeof t === 'function' ? t('cal.day.close') : 'Günü kapatmak istiyor musunuz?'), typeof t === 'function' ? t('cal.day.title') : 'Gün Durumu'))) return;
  if (isClosed) {
    takvimClosedDays[ds] = false;
    sb(`takvim_slots?campaign_id=eq.${takvimCampId}&tarih=eq.${ds}&gun_kapali=eq.true`,{method:'DELETE',prefer:'return=minimal'}).then(()=>loadTakvimSlots());
  } else {
    takvimClosedDays[ds] = true;
    sb('takvim_slots',{method:'POST',prefer:'return=minimal',body:JSON.stringify({campaign_id:takvimCampId,firm_id:currentUser.firm_id,tarih:ds,baslangic_saat:'00:00',bitis_saat:'00:00',durum:'bos',gun_kapali:true})}).then(()=>loadTakvimSlots());
  }
}

function openTakvimNewSlotModal(ds, start, end) {
  openModal('m-takvim-detail');
  document.getElementById('takvim-detail-title').textContent = (typeof currentLang !== 'undefined' && currentLang === 'de') ? 'Neuer Slot' : 'Yeni slot';
  document.getElementById('takvim-detail-body').innerHTML = `
<div style="display:flex;flex-direction:column;gap:10px;">
<div class="form-row"><label class="form-label">${typeof t === 'function' ? t('cal.when.day') : 'Tarih'}</label><input type="date" class="form-input" id="ns-date" value="${ds}"></div>
<div class="form-row"><label class="form-label">${typeof t === 'function' ? t('cal.when.start') : 'Başlangıç'}</label><input type="time" class="form-input" id="ns-start" step="60" value="${start}"></div>
<div class="form-row"><label class="form-label">${typeof t === 'function' ? t('cal.when.end') : 'Bitiş'}</label><input type="time" class="form-input" id="ns-end" step="60" value="${end}"></div>
<label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;margin-top:4px;">
<input type="checkbox" id="ns-skip-confirm"> ${typeof t === 'function' ? t('cal.new.skip') : 'Bir daha gösterme (hızlı slot)'}
</label>
</div>`;
  document.getElementById('takvim-detail-footer').innerHTML = `<button class="btn btn-ghost" onclick="closeModal('m-takvim-detail')">${typeof t === 'function' ? t('cal.move.cancel') : 'İptal'}</button><button class="btn btn-primary" onclick="saveTakvimSlot('${ds}')">${typeof t === 'function' ? t('cal.new.create') : 'Slot Oluştur'}</button>`;
}

async function saveTakvimSlot(od) {
  if (takvimReadOnlyStop()) return;
  if (document.getElementById('ns-skip-confirm')?.checked) {
    localStorage.setItem('mb_takvim_skip_new_slot_confirm', '1');
  }
  const tarih = document.getElementById('ns-date')?.value||od;
  const bas = document.getElementById('ns-start')?.value||'10:00';
  const bit = document.getElementById('ns-end')?.value||'12:00';
  if (!takvimCampId) { toast('Önce kampanya seçin','err'); return; }
  if (!currentUser?.firm_id) { toast('Firma bilgisi eksik','err'); return; }
  try {
    const job = typeof jmJobPickOn === 'function' && jmJobPickOn();
    const rows = await sb('takvim_slots',{method:'POST',prefer:'return=representation',body:JSON.stringify({
      campaign_id:takvimCampId, firm_id:currentUser.firm_id,
      tarih, baslangic_saat:bas, bitis_saat:bit, durum:'bos', gun_kapali:false, job_offer: !!job
    })});
    const created = Array.isArray(rows) ? rows[0] : rows;
    if (job && created?.id && typeof jmNoteJobSlot === 'function') jmNoteJobSlot(created.id);
    closeModal('m-takvim-detail');
    await loadTakvimSlots();
    const seen = await takvimShowCreatedSlot(tarih, bas);
    toast(seen ? t('cal.slot.created') : t('cal.slot.hidden'), seen ? 'ok' : 'warn');
  } catch(e) { toast('Hata: '+e.message,'err'); }
}
