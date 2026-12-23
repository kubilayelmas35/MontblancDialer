// ─────────────────────────────────────────────
// Agent / QC — Maaşım (bordro + kademeler) ve Performansım (termin & aramalar)
// ─────────────────────────────────────────────

let _aspCharts = {};
let _aspLoadGen = 0;

function _aspCountResults(rows) {
  const bag = { basarili: 0, beklemede: 0, qc_bekleniyor: 0, ulasilamadi: 0, basarisiz: 0, iptal: 0, other: 0 };
  (rows || []).forEach((row) => {
    const key = typeof _perfDurKey === 'function'
      ? _perfDurKey(row?.durum)
      : (typeof _normResultKey === 'function' ? _normResultKey(String(row?.durum || '')) : String(row?.durum || ''));
    if (Object.prototype.hasOwnProperty.call(bag, key)) bag[key] += 1;
    else bag.other += 1;
  });
  return bag;
}

function _aspSummaryHtml(counts, total, de, extra) {
  const pct = (n) => (total > 0 ? `%${Math.round((n / total) * 100)}` : '—');
  const more = extra || {};
  const cards = [
    { cls: 'is-total', k: de ? 'Termine' : 'Randevu', n: total, s: de ? 'Dieser Monat' : 'Bu ay' },
    { cls: 'is-ok', k: de ? 'Erfolgreich' : 'Başarılı', n: counts.basarili, s: pct(counts.basarili) },
  ];
  if (counts.beklemede) cards.push({ cls: 'is-pend', k: de ? 'Wartend' : 'Beklemede', n: counts.beklemede, s: pct(counts.beklemede) });
  if (counts.qc_bekleniyor) cards.push({ cls: 'is-qc', k: de ? 'QC wartet' : 'QC bekleniyor', n: counts.qc_bekleniyor, s: pct(counts.qc_bekleniyor) });
  if (counts.ulasilamadi) cards.push({ cls: 'is-miss', k: de ? 'Nicht erreicht' : 'Ulaşılamadı', n: counts.ulasilamadi, s: pct(counts.ulasilamadi) });
  if (counts.basarisiz) cards.push({ cls: 'is-fail', k: de ? 'Fehlgeschlagen' : 'Başarısız', n: counts.basarisiz, s: pct(counts.basarisiz) });
  if (counts.iptal) cards.push({ cls: 'is-cancel', k: de ? 'Storniert' : 'İptal', n: counts.iptal, s: pct(counts.iptal) });
  if (counts.other) cards.push({ cls: 'is-other', k: de ? 'Sonstiges' : 'Diğer', n: counts.other, s: pct(counts.other) });
  cards.push({ cls: 'is-calls', k: de ? 'Anrufe' : 'Aramalar', n: more.calls || 0, s: more.delta || (de ? 'Dieser Monat' : 'Bu ay') });
  cards.push({ cls: 'is-conv', k: de ? 'Quote' : 'Dönüşüm', n: `${more.conv || 0}%`, s: de ? 'Termin / Anruf' : 'randevu / arama' });
  cards.push({ cls: 'is-talk', k: de ? 'Ø Gespräch' : 'Ort. görüşme', n: more.avg || '0:00', s: de ? 'pro Anruf' : 'çağrı başına' });
  const title = de ? 'Leistungsübersicht' : 'Performans özeti';
  return `<div class="asp-sum-wrap">
<div class="asp-sum-title"><i class="ph ph-chart-bar"></i> ${title}</div>
<div class="asp-sum is-wide">${cards.map((card) => `<div class="asp-sum-card ${card.cls}"><div class="asp-sum-k">${card.k}</div><div class="asp-sum-n">${card.n}</div><div class="asp-sum-s">${card.s}</div></div>`).join('')}</div>
</div>`;
}

function _aspPrevYm(ym) {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return '';
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function _aspStatusHtml(raw, de) {
  const k = typeof _perfDurKey === 'function' ? _perfDurKey(raw) : String(raw || '');
  const labels = {
    basarili: de ? 'Erfolgreich' : 'Başarılı',
    basarisiz: de ? 'Nicht erfolgreich' : 'Başarısız',
    beklemede: de ? 'Wartend' : 'Beklemede',
    qc_bekleniyor: de ? 'QC ausstehend' : 'QC bekleniyor',
    ulasilamadi: de ? 'Nicht erreicht' : 'Ulaşılamadı',
    iptal: de ? 'Storniert' : 'İptal',
  };
  let label = labels[k] || '';
  if (!label && typeof mbResultLabel === 'function') {
    const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : currentUser?.firm_id;
    const defs = (fid && window._apptResultsByFirm?.[fid]) || (typeof defaultAppointmentResults === 'function' ? defaultAppointmentResults() : []);
    const row = (defs || []).find((d) => (typeof _normResultKey === 'function' ? _normResultKey(d.key) : d.key) === k);
    if (row) label = mbResultLabel(row.key, row.label, row.label_de);
  }
  const cls = k === 'basarili' ? 'badge-green' : k === 'beklemede' ? 'badge-yellow' : k === 'qc_bekleniyor' ? '' : 'badge-red';
  const stl = k === 'qc_bekleniyor' ? 'background:var(--accent-soft);color:var(--accent-text);' : '';
  return `<span class="badge ${cls}" style="${stl}">${_uiEsc(label || raw || '—')}</span>`;
}

function aspShowList(which) {
  const ap = document.getElementById('asp-list-ap');
  const cl = document.getElementById('asp-list-cl');
  const apBtn = document.getElementById('asp-tab-ap');
  const clBtn = document.getElementById('asp-tab-cl');
  if (ap) ap.hidden = which !== 'ap';
  if (cl) cl.hidden = which !== 'cl';
  if (apBtn) apBtn.classList.toggle('is-on', which === 'ap');
  if (clBtn) clBtn.classList.toggle('is-on', which === 'cl');
}

function _aspApptBucket(durum) {
  if (typeof perfApptBucket === 'function') return perfApptBucket(durum);
  const k = typeof contactStatusToAppointmentResult === 'function'
    ? _normResultKey(contactStatusToAppointmentResult(String(durum || '')))
    : _normResultKey(String(durum || ''));
  if (k === 'basarili') return 'ok';
  if (k === 'beklemede') return 'pend';
  if (k === 'qc_bekleniyor') return 'qc';
  if (k === 'basarisiz' || k === 'iptal' || k === 'ulasilamadi') return 'fail';
  return 'other';
}

function _aspAccentHex() {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    if (/^#[0-9a-fA-F]{6}$/i.test(v)) return v;
  } catch (e) {}
  return '#2563eb';
}

function _aspFmt(n) {
  return Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function _aspNormTiers(arr) {
  return (arr || []).map((t) => ({
    min: Number(t.min || 0),
    max: Number(t.max || 999999),
    amount: Number(t.amount || 0),
    currency: (t.currency || 'EUR').toUpperCase(),
    calc_type: t.calc_type === 'per_appointment' ? 'per_appointment' : 'fixed',
  })).filter((t) => t.max >= t.min && t.amount >= 0)
    .sort((a, b) => a.min - b.min);
}

function _aspConvertCurrency(v, from, to, rate) {
  const n = Number(v || 0);
  const a = (from || '').toUpperCase();
  const b = (to || '').toUpperCase();
  if (a === b) return n;
  if (a === 'EUR' && b === 'TRY') return n * (rate || 1);
  if (a === 'TRY' && b === 'EUR') return n / (rate || 1);
  return n;
}

function _aspTierBonusPortion(success, t, ruleCurrency, targetCurrency, rate) {
  const min = Number(t.min || 0);
  const max = Number(t.max || 999999);
  if (success < min) return { portion: 0, countInTier: 0, active: false };
  const calcType = t.calc_type === 'per_appointment' ? 'per_appointment' : 'fixed';
  const ccy = (t.currency || ruleCurrency || 'EUR').toUpperCase();
  let oneUnit = Number(t.amount || 0);
  if (ccy !== targetCurrency) oneUnit = _aspConvertCurrency(oneUnit, ccy, targetCurrency, rate);
  if (calcType === 'per_appointment') {
    const countInTier = Math.max(0, Math.min(success, max) - min + 1);
    return { portion: oneUnit * countInTier, countInTier, active: countInTier > 0 };
  }
  if (success > max) return { portion: 0, countInTier: 0, active: false };
  return { portion: oneUnit, countInTier: 0, active: true };
}

function _aspMonthBounds(ym) {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return { start: '', end: '' };
  const last = new Date(y, m, 0).getDate();
  return {
    start: `${y}-${String(m).padStart(2, '0')}-01`,
    end: `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`,
  };
}

function _aspCallDur(l) {
  return Number(l.duration_sec ?? l.duration_seconds ?? 0) || 0;
}

function _aspIsApptOutcome(o) {
  return o === 'appointment' || o === 'appointment_done';
}

function aspDestroyCharts() {
  Object.keys(_aspCharts).forEach((k) => {
    try {
      _aspCharts[k].destroy();
    } catch (e) {}
    delete _aspCharts[k];
  });
}

function _aspDaysInMonth(ym) {
  const [y, mo] = String(ym || '').split('-').map(Number);
  if (!y || !mo) return [];
  const last = new Date(y, mo, 0).getDate();
  const out = [];
  for (let d = 1; d <= last; d++) {
    out.push(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return out;
}

function _aspRangeQuery(start, end) {
  const gte = encodeURIComponent(typeof mbInstantGte === 'function' ? mbInstantGte(start) : `${start}T00:00:00`);
  const lte = encodeURIComponent(typeof mbInstantLte === 'function' ? mbInstantLte(end) : `${end}T23:59:59`);
  return { gte, lte };
}

async function _aspFetchAppointments(fid, uid, start, end, mode = 'termin', firmWide = false) {
  if (!firmWide && !uid) return [];
  const { gte, lte } = _aspRangeQuery(start, end);
  const firm = fid ? `&firm_id=eq.${encodeURIComponent(fid)}` : '';
  const who = !firmWide && uid ? `&agent_id=eq.${encodeURIComponent(uid)}` : '';
  const col = mode === 'created' ? 'kayit_tarihi' : 'termin_tarih';
  const rows = (await mbFetchAll(
    `appointments?select=id,durum,termin_tarih,kayit_tarihi,nachname,plz,agent_id,campaign_id${firm}${who}&${col}=gte.${gte}&${col}=lte.${lte}&termin_tarih=not.is.null&durum=not.in.(ai_sales,callback)&order=${col}.asc,id.asc`
  ).catch(() => [])) || [];
  return rows.filter((r) => r && r.termin_tarih && r.durum !== 'ai_sales' && r.durum !== 'callback');
}

async function _aspFetchCalls(fid, uid, start, end, firmWide = false) {
  if (!firmWide && !uid) return [];
  const { gte, lte } = _aspRangeQuery(start, end);
  const firm = fid ? `&firm_id=eq.${encodeURIComponent(fid)}` : '';
  const who = !firmWide && uid ? `&agent_id=eq.${encodeURIComponent(uid)}` : '';
  return (await mbFetchAll(
    `call_logs?select=id,started_at,phone,campaign_id,outcome,duration_sec${firm}${who}&started_at=gte.${gte}&started_at=lte.${lte}&order=started_at.desc,id.desc`
  ).catch(() => [])) || [];
}

function _aspTierProgressHtml(success, norm) {
  const n = Number(success) || 0;
  const next = (norm || []).filter((x) => x.min > n).sort((a, b) => a.min - b.min)[0];
  const cur = (norm || []).find((x) => n >= x.min && n <= x.max);
  if (!next) {
    return `<p style="font-size:11px;color:var(--text-3);margin:8px 0 0;">${_uiEsc(window.t('perfx.tier.top'))}</p>`;
  }
  const base = cur ? cur.min : 0;
  const span = Math.max(1, next.min - base);
  const pct = Math.max(0, Math.min(100, Math.round(((n - base) / span) * 100)));
  const left = next.min - n;
  return `<div style="margin:10px 0 2px;"><div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-2);margin-bottom:4px;"><span>${_uiEsc(tReplace('perfx.tier.next', { n: left }))}</span><b>${n} / ${next.min}</b></div><div style="height:8px;border-radius:999px;background:var(--bg-3);overflow:hidden;"><div style="height:100%;width:${pct}%;background:var(--accent);border-radius:999px;"></div></div></div>`;
}
function _aspRenderSalaryTierTable(success, tiers, rules) {
  const cur = String(rules?.currency || 'EUR').toUpperCase();
  const rate = Number(rules?.exchange_rate || 1);
  const norm = _aspNormTiers(tiers);
  if (!norm.length) {
    return `<p style="font-size:12px;color:var(--text-3);margin:0;">${t('perfx.salary.noTiers')}</p>`;
  }
  const rows = norm.map((t) => {
    const active = success >= t.min && success <= t.max;
    const ccy = (t.currency || cur).toUpperCase();
    let amt = Number(t.amount || 0);
    if (ccy !== cur) amt = _aspConvertCurrency(amt, ccy, cur, rate);
    const rng = `${t.min}–${t.max === 999999 ? '∞' : t.max}`;
    return `<tr style="${active ? 'background:var(--accent-soft);' : ''}"><td class="td-mono">${_uiEsc(rng)}</td><td><strong>${_aspFmt(amt)} ${_uiEsc(cur)}</strong> ${window.t('perfx.salary.netBase')}</td><td>${active ? `<span class="badge badge-green">${window.t('perfx.tier.inRange')}</span>` : '—'}</td></tr>`;
  }).join('');
  return `${_aspTierProgressHtml(success, norm)}<div class="tbl-wrap" style="margin-top:8px;"><table style="font-size:12px;min-width:100%;"><thead><tr><th>${t('perfx.salary.thRange')}</th><th>${t('perfx.salary.thNet')}</th><th>${t('agent.col.status')}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function _aspRenderBonusTierTable(success, tiers, rules) {
  const cur = String(rules?.currency || 'EUR').toUpperCase();
  const rate = Number(rules?.exchange_rate || 1);
  const ruleCcy = cur;
  const norm = _aspNormTiers(tiers);
  if (!norm.length) {
    return `<p style="font-size:12px;color:var(--text-3);margin:0;">${t('perfx.bonus.noTiers')}</p>`;
  }
  const rows = norm.map((t) => {
    const rng = `${t.min}–${t.max === 999999 ? '∞' : t.max}`;
    const tip = t.calc_type === 'per_appointment' ? window.t('perfx.bonus.perAppt') : window.t('perfx.bonus.fixedTier');
    const ccy = (t.currency || ruleCcy).toUpperCase();
    const showAmt = Number(t.amount || 0);
    const inPay = _aspConvertCurrency(showAmt, ccy, cur, rate);
    const disp = ccy !== cur
      ? `${_aspFmt(showAmt)} ${_uiEsc(ccy)} (~ ${_aspFmt(inPay)} ${_uiEsc(cur)})`
      : `${_aspFmt(showAmt)} ${_uiEsc(cur)}`;
    const { portion, countInTier, active } = _aspTierBonusPortion(success, t, ruleCcy, cur, rate);
    let buDonem = '—';
    if (active) {
      if (t.calc_type === 'per_appointment') {
        const unit = countInTier > 0 ? portion / countInTier : inPay;
        buDonem = `${countInTier} ${window.t('agent.today.appts')} × ${_aspFmt(unit)} ${cur} = ${_aspFmt(portion)} ${cur}`;
      } else {
        buDonem = `${window.t('perfx.bonus.fixedLbl')}: ${_aspFmt(portion)} ${cur}`;
      }
    }
    return `<tr style="${active ? 'background:var(--accent-soft);' : ''}"><td class="td-mono">${_uiEsc(rng)}</td><td>${disp}</td><td>${_uiEsc(tip)}</td><td${active ? '' : ` title="${_uiEsc(window.t('perfx.tier.notInRange'))}" style="color:var(--text-3);"`}>${_uiEsc(buDonem)}</td></tr>`;
  }).join('');
  return `${_aspTierProgressHtml(success, norm)}<div class="tbl-wrap" style="margin-top:8px;"><table style="font-size:12px;min-width:100%;"><thead><tr><th>${t('perfx.bonus.thSuccess')}</th><th>${t('perfx.bonus.thAmount')}</th><th>${t('perfx.bonus.thCalc')}</th><th>${t('perfx.bonus.thYours')}</th></tr></thead><tbody>${rows}</tbody></table></div>
<p style="font-size:11px;color:var(--text-3);margin:10px 0 0;line-height:1.45;"><strong>${t('perfx.bonus.perAppt')}:</strong> ${tReplace('perfx.bonus.helpPerAppt', { cur })} <strong>${t('perfx.bonus.fixed')}:</strong> ${t('perfx.bonus.helpFixed')}</p>`;
}

function loadAgentSalaryDash(fid, ym, rules, payrollRow, bonusTiersRaw, salaryTiersRaw) {
  const host = document.getElementById('muh-agent-salary-wrap');
  if (!host) return;
  if (!['agent', 'qc', 'admin', 'firm_admin', 'super_admin', 'field_agent'].includes(currentUser?.role || '')) {
    host.style.display = 'none';
    host.innerHTML = '';
    return;
  }
  host.style.display = '';
  const pr = payrollRow || {};
  const success = Number(pr.success || 0);
  const noTermin = !!pr.noTermin;

  const noteNoTermin = noTermin
    ? `<div class="card" style="padding:12px;margin-bottom:12px;background:var(--bg-3);border:1px solid var(--border);font-size:13px;">${t('perfx.salary.noTerminNote')}</div>`
    : '';

  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  host.innerHTML = `<div class="maa-panel">
<div class="asp-sum-title"><i class="ph ph-stairs"></i> ${de ? 'Stufen' : 'Kademeler'}</div>
<div class="card-sub" style="margin:0 0 12px;">${de ? 'Zeitraum' : 'Dönem'}: <strong>${_uiEsc((typeof _mbMonthFaceText === 'function' && _mbMonthFaceText(ym)) || ym)}</strong> · ${de ? 'Für Sie geltender Tarif' : 'Size uygulanan tarife'} · ${noTermin ? '—' : success} ${de ? 'erfolgreich' : 'başarılı'}</div>
${noteNoTermin}
<div class="form-label" style="margin-bottom:6px;">${de ? 'Prämienstufen' : 'Prim kademeleri'}</div>
${_aspRenderBonusTierTable(noTermin ? 0 : success, bonusTiersRaw, rules)}
<div class="form-label" style="margin-top:16px;margin-bottom:6px;">${de ? 'Grundgehalt nach Terminzahl' : 'Baz maaş kademeleri'}</div>
${_aspRenderSalaryTierTable(noTermin ? 0 : success, salaryTiersRaw, rules)}
</div>`;
  if (typeof applyLang === 'function') applyLang();
}

async function loadFieldSelfPerformance(fid, ym) {
  const host = document.getElementById('muh-agent-perf-wrap');
  if (!host) return;
  host.innerHTML = `<div class="card" style="padding:16px;margin-bottom:14px;">
<div class="card-title" style="margin-bottom:4px;">${_fEscPerf(t('perf.field.title'))}</div>
<div class="card-sub" style="margin-bottom:10px;">${_fEscPerf(t('perf.field.sub'))} · <strong>${_fEscPerf(ym)}</strong></div>
<div id="asp-body" style="color:var(--text-3);font-size:13px;">${_fEscPerf(t('field.loading'))}</div>
</div>`;
  const { start, end } = _aspMonthBounds(ym);
  let tasks = [];
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/list_field_tasks_for_user`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_actor_user_id: currentUser.id, p_firm_id: fid || currentUser.firm_id || null }),
    });
    if (res.ok) tasks = (await res.json().catch(() => [])) || [];
  } catch (e) {}
  const inMonth = (iso) => {
    const day = String(iso || '').slice(0, 10);
    return day && start && end && day >= start && day <= end;
  };
  const monthTasks = tasks.filter((task) => inMonth(task.completed_at || task.created_at));
  const open = tasks.filter((task) => task.status === 'assigned' || task.status === 'in_progress').length;
  const done = monthTasks.filter((task) => task.status === 'completed').length;
  const sales = monthTasks.filter((task) => typeof fieldIsSale === 'function' && fieldIsSale(task.result_key)).length;
  const cancelled = monthTasks.filter((task) => task.status === 'cancelled').length;
  const body = document.getElementById('asp-body');
  if (!body) return;
  body.innerHTML = `<div class="stats-grid" style="margin-bottom:14px;">
<div class="stat-card"><div class="stat-lbl">${_fEscPerf(t('dash.field.open'))}</div><div class="stat-val">${open}</div></div>
<div class="stat-card stat-green"><div class="stat-lbl">${_fEscPerf(t('dash.field.done'))}</div><div class="stat-val">${done}</div></div>
<div class="stat-card stat-blue"><div class="stat-lbl">${_fEscPerf(t('dash.field.sales'))}</div><div class="stat-val">${sales}</div></div>
<div class="stat-card"><div class="stat-lbl">${_fEscPerf(t('field.status.cancel'))}</div><div class="stat-val">${cancelled}</div></div>
</div>`;
}

function _fEscPerf(value) {
  return String(value ?? '').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
}

function aspSetTrend(mode) {
  window._aspTrend = mode === 'week' || mode === 'month' ? mode : 'day';
  if (typeof loadPerformansimPage === 'function') loadPerformansimPage();
}

function _aspTrendSpan(mode) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  if (mode === 'week') {
    const start = typeof mbShiftDate === 'function' ? mbShiftDate(today, -7 * 11) : today;
    return { start, end: today };
  }
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  return {
    start: `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`,
    end: today,
  };
}

function _aspWallDay(raw) {
  const wall = typeof mbIsoToWallInput === 'function' ? mbIsoToWallInput(raw) : '';
  const day = wall ? wall.slice(0, 10) : String(raw || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}/.test(day) ? day.slice(0, 10) : '';
}

function _aspMonday(day) {
  const parts = String(day || '').split('-').map(Number);
  if (parts.length < 3 || !parts[0]) return '';
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function _aspTrendSeries(mode, ym, appts, apptMode, de) {
  const buckets = new Map();
  const bump = (key, kind) => {
    if (!key) return;
    if (!buckets.has(key)) buckets.set(key, { total: 0, ok: 0 });
    buckets.get(key)[kind] += 1;
  };
  const keyOf = (day) => {
    if (!day) return '';
    if (mode === 'month') return day.slice(0, 7);
    if (mode === 'week') return _aspMonday(day);
    return day;
  };
  (appts || []).forEach((row) => {
    const raw = apptMode === 'created' ? (row.kayit_tarihi || row.created_at) : row.termin_tarih;
    const key = keyOf(_aspWallDay(raw));
    bump(key, 'total');
    if (_aspApptBucket(row.durum) === 'ok') bump(key, 'ok');
  });
  let keys = [];
  if (mode === 'day') keys = _aspDaysInMonth(ym);
  else if (mode === 'week') {
    const end = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
    let cur = _aspMonday(typeof mbShiftDate === 'function' ? mbShiftDate(end, -7 * 11) : end);
    for (let i = 0; i < 12 && cur; i += 1) {
      keys.push(cur);
      cur = typeof mbShiftDate === 'function' ? mbShiftDate(cur, 7) : '';
    }
  } else {
    const now = new Date();
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
  }
  const labels = keys.map((key) => {
    if (mode === 'day') return key.slice(8, 10);
    if (mode === 'week') return `${key.slice(8, 10)}.${key.slice(5, 7)}`;
    const dt = new Date(`${key}-01T12:00:00`);
    return dt.toLocaleDateString(de ? 'de-DE' : 'tr-TR', { month: 'short', year: '2-digit' });
  });
  return {
    labels,
    bars: keys.map((key) => buckets.get(key)?.total || 0),
    line: keys.map((key) => buckets.get(key)?.ok || 0),
  };
}

async function loadAgentSelfPerformanceDash(fid, ym, rules) {
  const host = document.getElementById('muh-agent-perf-wrap');
  if (!host) return;
  const gen = ++_aspLoadGen;
  const role = String(currentUser?.role || '').trim().toLowerCase();
  if (!['agent', 'qc', 'admin', 'firm_admin', 'super_admin', 'field_agent'].includes(role)) {
    host.style.display = 'none';
    host.innerHTML = '';
    aspDestroyCharts();
    return;
  }
  if (role === 'field_agent') {
    host.style.display = '';
    const sub = document.getElementById('performansim-sub');
    if (sub) sub.textContent = t('perf.field.sub');
    await loadFieldSelfPerformance(fid, ym);
    return;
  }
  host.style.display = '';
  const uid = currentUser.id;
  const { start, end } = _aspMonthBounds(ym);
  if (!start) return;
  const firmWide = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  if (firmWide && typeof populateDashAgentSelect === 'function') await populateDashAgentSelect();
  if (gen !== _aspLoadGen) return;
  const watchId = firmWide && typeof mbWatchAgentId === 'function' ? mbWatchAgentId() : '';
  const watchName = watchId ? (window._dashAgentNames?.[watchId] || '') : '';

  const apptMode = window._aspApptMode === 'created' ? 'created' : 'termin';
  const scopeLine = watchName
    ? _uiEsc(watchName)
    : firmWide
    ? (de ? 'Ganze Firma' : 'Firma geneli')
    : (de ? 'Nur Ihre Zahlen' : 'Yalnız sizin sayılarınız');
  const createdLbl = de ? 'Erfassungstag' : 'Kayıt günü';
  const terminLbl = de ? 'Termintag' : 'Randevu günü';
  host.innerHTML = `<div class="card asp-shell">
<div class="asp-head">
<div>
<div class="card-title" style="margin:0;"><i class="ph ph-chart-line-up"></i> ${firmWide ? (de ? 'Leistung' : 'Performans') : (de ? 'Meine Leistung' : 'Performansım')}</div>
<div class="card-sub" style="margin-top:4px;">${de ? 'Monat' : 'Seçili ay'}: <strong id="asp-ym-label"></strong> · ${scopeLine}</div>
</div>
<div class="asp-seg" role="group">
<button type="button" class="${apptMode === 'termin' ? 'is-on' : ''}" onclick="window._aspApptMode='termin';loadPerformansimPage()">${terminLbl}</button>
<button type="button" class="${apptMode === 'created' ? 'is-on' : ''}" onclick="window._aspApptMode='created';loadPerformansimPage()">${createdLbl}</button>
</div>
</div>
<div id="asp-body" style="color:var(--text-3);font-size:13px;">${t('ui.loading')}</div>
</div>`;
  document.getElementById('asp-ym-label').textContent = (typeof _mbMonthFaceText === 'function' && _mbMonthFaceText(ym)) || ym;

  const prevYm = _aspPrevYm(ym);
  const prevBounds = _aspMonthBounds(prevYm);
  const seePerson = !firmWide || !!watchId;
  const personId = watchId || uid;
  const [appts, calls, prevAppts, nameRows] = await Promise.all([
    _aspFetchAppointments(fid, personId, start, end, apptMode, firmWide),
    _aspFetchCalls(fid, personId, start, end, firmWide && !watchId),
    seePerson && prevBounds.start ? _aspFetchAppointments(fid, personId, prevBounds.start, prevBounds.end, apptMode, false) : Promise.resolve([]),
    firmWide && fid ? sb(`users?firm_id=eq.${encodeURIComponent(fid)}&select=id,name&limit=400`).catch(() => []) : Promise.resolve([]),
  ]);
  if (gen !== _aspLoadGen) return;
  const allAppts = appts || [];
  const apRows = watchId ? allAppts.filter((row) => String(row?.agent_id || '') === watchId) : allAppts;
  const callRows = calls || [];
  const trend = window._aspTrend === 'week' || window._aspTrend === 'month' ? window._aspTrend : 'day';
  let trendAppts = apRows;
  if (trend !== 'day') {
    const span = _aspTrendSpan(trend);
    const wide = firmWide && !watchId;
    const wideAp = await _aspFetchAppointments(fid, personId, span.start, span.end, apptMode, wide);
    if (gen !== _aspLoadGen) return;
    trendAppts = watchId ? (wideAp || []).filter((row) => String(row?.agent_id || '') === watchId) : (wideAp || []);
  }
  const trendSeries = _aspTrendSeries(trend, ym, trendAppts, apptMode, de);

  const ok = apRows.filter((a) => _aspApptBucket(a.durum) === 'ok').length;
  const pend = apRows.filter((a) => _aspApptBucket(a.durum) === 'pend').length;
  const qcN = apRows.filter((a) => _aspApptBucket(a.durum) === 'qc').length;
  const fail = apRows.filter((a) => _aspApptBucket(a.durum) === 'fail').length;
  const tot = apRows.length;
  const rate = tot > 0 ? Math.round((ok / tot) * 100) : 0;

  const cTot = callRows.length;
  const cAp = apRows.length;
  const cAvg = cTot > 0 ? Math.round(callRows.reduce((s, c) => s + _aspCallDur(c), 0) / cTot) : 0;
  const mm = Math.floor(cAvg / 60);
  const ss = String(cAvg % 60).padStart(2, '0');
  const conv = cTot > 0 ? Math.round((cAp / cTot) * 100) : 0;

  const dayKeys = _aspDaysInMonth(ym);
  const byDay = {};
  dayKeys.forEach((d) => { byDay[d] = { ok: 0, pend: 0, qc: 0, fail: 0, oth: 0 }; });
  apRows.forEach((a) => {
    const raw = apptMode === 'created' ? (a.kayit_tarihi || a.created_at) : a.termin_tarih;
    const wall = typeof mbIsoToWallInput === 'function' ? mbIsoToWallInput(raw) : '';
    const d = wall ? wall.slice(0, 10) : String(raw || '').slice(0, 10);
    if (!byDay[d]) return;
    const b = _aspApptBucket(a.durum);
    if (b === 'ok') byDay[d].ok++;
    else if (b === 'pend') byDay[d].pend++;
    else if (b === 'qc') byDay[d].qc++;
    else if (b === 'fail') byDay[d].fail++;
    else byDay[d].oth++;
  });
  const lbl = dayKeys.map((k) => k.slice(8, 10));

  const body = document.getElementById('asp-body');
  if (!body) return;
  const resultCounts = _aspCountResults(apRows);
  const prevOk = (prevAppts || []).filter((a) => _aspApptBucket(a.durum) === 'ok').length;
  const diff = ok - prevOk;
  const delta = seePerson
    ? (diff > 0 ? `+${diff}` : String(diff)) + (de ? ' zum Vormonat' : ' geçen aya göre')
    : '';
  (nameRows || []).forEach((user) => {
    if (!user?.id) return;
    window._dashAgentNames = window._dashAgentNames || {};
    if (!window._dashAgentNames[user.id]) window._dashAgentNames[user.id] = user.name || '';
  });
  const topHtml = firmWide && typeof mbAgentBoardHtml === 'function' ? mbAgentBoardHtml(allAppts, watchId) : '';
  body.innerHTML = `
${topHtml}
${_aspSummaryHtml(resultCounts, tot, de, { calls: cTot, conv, avg: `${mm}:${ss}`, delta })}
<div class="asp-stage" style="grid-template-columns:1fr;">
<div class="asp-stage-chart">
<div class="asp-trend-head">
<div class="asp-stage-title">${de ? 'Leistungsdiagramm' : 'Performans grafiği'}</div>
<div class="asp-seg" role="group">
<button type="button" class="${trend === 'day' ? 'is-on' : ''}" onclick="aspSetTrend('day')">${de ? 'Tag' : 'Günlük'}</button>
<button type="button" class="${trend === 'week' ? 'is-on' : ''}" onclick="aspSetTrend('week')">${de ? 'Woche' : 'Haftalık'}</button>
<button type="button" class="${trend === 'month' ? 'is-on' : ''}" onclick="aspSetTrend('month')">${de ? 'Monat' : 'Aylık'}</button>
</div>
</div>
<div class="asp-stage-canvas"><canvas id="asp-chart-trend"></canvas></div>
</div>
</div>
<div class="asp-stage">
<div class="asp-stage-chart">
<div class="asp-stage-title">${apptMode === 'created' ? (de ? 'Tage (Erfassung)' : 'Günlük (kayıt tarihi)') : (de ? 'Termine pro Tag' : 'Günlük randevular')}</div>
<div class="asp-stage-canvas"><canvas id="asp-chart-day"></canvas></div>
</div>
<div class="asp-stage-rate">
<b>${rate}%</b>
<span>${de ? 'erfolgreich' : 'başarılı'}</span>
<small>${ok} / ${tot}</small>
${delta ? `<small>${_uiEsc(delta)}</small>` : ''}
</div>
</div>
<div class="asp-tabs" role="tablist">
<button type="button" class="is-on" id="asp-tab-ap" onclick="aspShowList('ap')">${de ? 'Termine' : 'Randevular'}</button>
<button type="button" id="asp-tab-cl" onclick="aspShowList('cl')">${de ? 'Anrufe' : 'Aramalar'}</button>
</div>
<div id="asp-list-ap">
<div class="tbl-wrap asp-list">
<table style="font-size:12px;min-width:520px;"><thead><tr><th>${apptMode === 'created' ? (de ? 'Erfasst · Termin' : 'Kayıt · randevu') : (de ? 'Datum' : 'Tarih')}</th><th>${de ? 'Kunde' : 'Müşteri'}</th><th>${de ? 'Status' : 'Durum'}</th><th>PLZ</th></tr></thead>
<tbody id="asp-tbody-ap"></tbody>
</table>
</div>
</div>
<div id="asp-list-cl" hidden>
<div class="tbl-wrap asp-list">
<table style="font-size:12px;min-width:520px;"><thead><tr><th>${de ? 'Datum' : 'Tarih'}</th><th>${de ? 'Nummer' : 'Numara'}</th><th>${de ? 'Kampagne' : 'Kampanya'}</th><th>${de ? 'Ergebnis' : 'Sonuç'}</th><th>${de ? 'Dauer' : 'Süre'}</th></tr></thead>
<tbody id="asp-tbody-cl"></tbody>
</table>
</div>
</div>`;

  const loc = currentLang === 'de' ? 'de-DE' : 'tr-TR';
  const om = { appointment: t('perfx.out.appt'), appointment_done: t('perfx.out.appt'), negative: t('perfx.out.negative'), callback: t('perfx.out.callback'), voicemail: 'VM', no_answer: t('perfx.out.noAnswer'), dnc: 'DNC' };

  const tbAp = document.getElementById('asp-tbody-ap');
  if (tbAp) {
    const sorted = [...apRows]
      .sort((a, b) => {
        const ka = apptMode === 'created' ? (a.kayit_tarihi || a.created_at) : a.termin_tarih;
        const kb = apptMode === 'created' ? (b.kayit_tarihi || b.created_at) : b.termin_tarih;
        return String(kb || '').localeCompare(String(ka || ''));
      })
      .slice(0, 25);
    tbAp.innerHTML = sorted.length ? sorted.map((a) => {
      const d = new Date(a.termin_tarih);
      const ds = isNaN(d.getTime()) ? '—' : d.toLocaleString(loc, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const bookedRaw = a.kayit_tarihi || a.created_at;
      const dc = bookedRaw ? new Date(bookedRaw) : null;
      const dcs =
        dc && !isNaN(dc.getTime())
          ? dc.toLocaleString(loc, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
          : '—';
      const dateCell =
        apptMode === 'created'
          ? `<div class="td-mono">${dcs}</div><div style="font-size:10px;color:var(--text-3);margin-top:2px;">${t('perfx.out.appt')}: ${_uiEsc(ds)}</div>`
          : `<span class="td-mono">${ds}</span>`;
      return `<tr><td>${dateCell}</td><td>${_uiEsc(a.nachname || '—')}</td><td>${_aspStatusHtml(a.durum, de)}</td><td>${_uiEsc(a.plz || '—')}</td></tr>`;
    }).join('') : `<tr><td colspan="4" style="text-align:center;padding:16px;">—</td></tr>`;
  }

  const tbCl = document.getElementById('asp-tbody-cl');
  if (tbCl) {
    tbCl.innerHTML = callRows.length ? callRows.slice(0, 25).map((c) => {
      const d = new Date(c.started_at);
      const ds = isNaN(d.getTime()) ? '—' : d.toLocaleString(loc, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const dur = _aspCallDur(c);
      const dm = `${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')}`;
      const cid = c.campaign_id || c.campaign?.id || c.campaigns?.id || null;
      const campObj = campaigns?.find?.((x) => String(x.id) === String(cid)) || c.campaigns || null;
      const campName = typeof mbCampShown === 'function' ? mbCampShown(campObj, cid) : (campObj?.name || c.campaigns?.name || '—');
      const outcomeName = typeof mbOutcomeShown === 'function' ? (mbOutcomeShown(c.outcome, campObj, cid) || om[c.outcome] || c.outcome || '—') : (om[c.outcome] || c.outcome || '—');
      return `<tr><td class="td-mono">${ds}</td><td class="td-mono">${_uiEsc(c.phone || '—')}</td><td>${_uiEsc(campName)}</td><td>${_uiEsc(outcomeName)}</td><td class="td-mono">${dm}</td></tr>`;
    }).join('') : `<tr><td colspan="5" style="text-align:center;padding:16px;">—</td></tr>`;
  }

  aspDestroyCharts();
  const ChartCtor = window.Chart;
  if (!ChartCtor) return;

  const trendEl = document.getElementById('asp-chart-trend');
  if (trendEl && trendSeries) {
    _aspCharts.trend = new ChartCtor(trendEl.getContext('2d'), {
      data: {
        labels: trendSeries.labels,
        datasets: [
          {
            type: 'bar',
            label: de ? 'Termine' : 'Randevu',
            data: trendSeries.bars,
            backgroundColor: '#3b82f6',
            borderRadius: 4,
            order: 2,
          },
          {
            type: 'line',
            label: de ? 'Erfolgreich' : 'Başarılı',
            data: trendSeries.line,
            borderColor: '#f97316',
            backgroundColor: 'transparent',
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 3,
            pointBackgroundColor: '#f97316',
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 16, font: { size: 10 } } },
          y: { beginAtZero: true, ticks: { precision: 0 } },
        },
        plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11 } } } },
      },
    });
  }

  const dayEl = document.getElementById('asp-chart-day');
  if (dayEl) {
    _aspCharts.day = new ChartCtor(dayEl.getContext('2d'), {
      type: 'bar',
      data: {
        labels: lbl,
        datasets: [
          { label: de ? 'Erfolgreich' : 'Başarılı', data: dayKeys.map((k) => byDay[k].ok), backgroundColor: '#10b981', stack: 's', borderRadius: 3 },
          { label: de ? 'Wartend' : 'Beklemede', data: dayKeys.map((k) => byDay[k].pend), backgroundColor: '#f59e0b', stack: 's', borderRadius: 3 },
          { label: 'QC', data: dayKeys.map((k) => byDay[k].qc), backgroundColor: '#3b82f6', stack: 's', borderRadius: 3 },
          { label: de ? 'Fehlgeschlagen' : 'Başarısız', data: dayKeys.map((k) => byDay[k].fail), backgroundColor: '#ef4444', stack: 's', borderRadius: 3 },
          { label: de ? 'Sonstige' : 'Diğer', data: dayKeys.map((k) => byDay[k].oth), backgroundColor: '#cbd5e1', stack: 's', borderRadius: 3 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, font: { size: 9 } } },
          y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
        },
        plugins: { legend: { position: 'top', labels: { boxWidth: 8, font: { size: 10 } } } },
      },
    });
  }

  if (typeof applyLang === 'function') applyLang();
}
