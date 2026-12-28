function openStatsReport(view) {
  if ((view || 'overview') === 'stall' && !(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) {
    if (typeof toast === 'function') toast(typeof t === 'function' ? t('nav.no_perm') : 'Bu sayfa için yetkiniz yok', 'warn');
    return;
  }
  window._statsReport = view || 'overview';
  try {
    localStorage.setItem('mb_last_page', 'stats');
    localStorage.setItem('mb_last_report', window._statsReport);
  } catch (e) {}
  const onPage = document.getElementById('page-stats')?.classList.contains('active');
  if (!onPage) navigate('stats');
  else if (typeof loadStats === 'function') loadStats();
  document.querySelectorAll('.sb-item').forEach((btn) => btn.classList.remove('active'));
  const hit = document.querySelector(`.sb-item[data-rep="${window._statsReport}"]`);
  if (hit) {
    hit.classList.add('active');
    hit.closest('.sb-group')?.classList.remove('is-collapsed');
  }
}

const REP_TITLE = {
  overview: 'nav.rep_home',
  operator: 'nav.rep_operator',
  calls: 'nav.rep_calls',
  appt: 'nav.rep_appt',
  result: 'nav.rep_result',
  credit: 'nav.rep_credit',
  perf: 'nav.rep_perf',
  group: 'nav.rep_group',
  rank: 'nav.rep_rank',
  live: 'nav.rep_live',
  stall: 'nav.rep_stall',
};

let _repLiveTimer = null;
function repStopLive() {
  if (_repLiveTimer) {
    clearInterval(_repLiveTimer);
    _repLiveTimer = null;
  }
}

function repArmLive() {
  if (_repLiveTimer) return;
  _repLiveTimer = setInterval(() => {
    const on = window._statsReport === 'live' && document.getElementById('page-stats')?.classList.contains('active');
    if (!on) {
      repStopLive();
      return;
    }
    repPaintLive();
  }, 8000);
}

function mbSyncStatsChrome() {
  const view = window._statsReport || 'overview';
  const titleKey = REP_TITLE[view] || 'nav.rep_home';
  const title = document.getElementById('stats-page-title');
  if (title) {
    const tr = (typeof MB_I18N !== 'undefined' && MB_I18N.tr?.[titleKey]) || t(titleKey);
    const de = (typeof MB_I18N !== 'undefined' && MB_I18N.de?.[titleKey]) || tr;
    title.setAttribute('data-tr', tr);
    title.setAttribute('data-de', de);
    title.textContent = t(titleKey);
  }
  const sub = document.querySelector('#page-stats .page-sub');
  if (sub) sub.style.display = view === 'overview' ? '' : 'none';
  const overview = document.getElementById('stats-overview');
  const extra = document.getElementById('stats-extra');
  if (overview) overview.style.display = view === 'overview' ? '' : 'none';
  if (extra) extra.style.display = view === 'overview' ? 'none' : 'flex';
  const exp = document.getElementById('stats-export-btns');
  if (exp) exp.style.display = view === 'overview' ? '' : 'none';
  const dateSel = document.getElementById('stats-date-f');
  const custom = document.getElementById('stats-custom-range');
  if (dateSel) dateSel.style.display = (view === 'live' || view === 'stall') ? 'none' : '';
  if (view === 'live' || view === 'stall') {
    if (custom) custom.style.display = 'none';
  } else if (typeof toggleCustomDateRange === 'function') {
    toggleCustomDateRange();
  }
  if (typeof repSyncResultFilter === 'function') repSyncResultFilter(false);
  if (typeof repPaintHourTools === 'function') repPaintHourTools();
}

function repSyncResultFilter(show) {
  const sel = document.getElementById('stats-result-f');
  const lbl = document.getElementById('stats-result-lbl');
  if (sel) sel.style.display = show ? '' : 'none';
  if (lbl) {
    lbl.style.display = show ? '' : 'none';
    lbl.textContent = show ? t('rep.durum.label') : '';
  }
}

function repCard(title, body, hint) {
  return `<div class="card"><div class="card-title">${statsEsc(title)}</div>${hint ? `<div class="firm-none" style="margin-bottom:8px;">${statsEsc(hint)}</div>` : ''}${body}</div>`;
}

function repTable(heads, rows) {
  const th = heads.map((h) => `<th>${statsEsc(h)}</th>`).join('');
  const body = rows.length ? rows.join('') : `<tr><td colspan="${heads.length}">${statsEsc(t('stats.none'))}</td></tr>`;
  return `<div class="tbl-wrap"><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
}

const REP_BAR_COLORS = ['#7dd3fc', '#fdba74', '#fb923c', '#4ade80', '#60a5fa', '#f97316', '#38bdf8', '#f87171', '#a78bfa', '#facc15', '#34d399', '#f472b6'];
let _repHourCharts = [];
let _repHourSeq = 0;
let _repHourZone = 'berlin';
const REP_HOUR_FROM = 7;
const REP_HOUR_TO = 21;
const REP_HOUR_DURUM = ['basarili', 'basarisiz', 'beklemede', 'qc_bekleniyor', 'ulasilamadi', 'iptal'];
let _repHourDurum = null;

function repTurkeyHour(iso) {
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return -1;
  if (typeof mbZonedParts === 'function') {
    const h = Number(mbZonedParts(dt, 'Europe/Istanbul').hour);
    return Number.isFinite(h) ? h : -1;
  }
  try {
    const h = dt.toLocaleString('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' });
    return Number(String(h).slice(0, 2));
  } catch (_) {
    return -1;
  }
}

function repHourDurumActive(key) {
  return !_repHourDurum || _repHourDurum.has(key);
}

function repHourCreatedIsos() {
  const rows = (window._repHourSource && window._repHourSource.rows) || [];
  return rows.filter((row) => repHourDurumActive(row.durum)).map((row) => row.iso);
}

function repPaintHourTools() {
  const host = document.getElementById('stats-hour-tools');
  if (!host) return;
  if ((window._statsReport || 'overview') !== 'appt') {
    host.style.display = 'none';
    host.innerHTML = '';
    return;
  }
  host.style.display = 'flex';
  const zone = _repHourZone === 'tr' ? 'tr' : 'berlin';
  const zoneBtns = ['berlin', 'tr'].map((key) => {
    const on = zone === key;
    const label = key === 'tr' ? t('rep.tz.tr') : t('rep.tz.berlin');
    return `<button type="button" class="dash-range-btn${on ? ' active' : ''}" aria-pressed="${on ? 'true' : 'false'}" onclick="repSetHourZone('${key}')">${statsEsc(label)}</button>`;
  }).join('');
  const durumBtns = REP_HOUR_DURUM.map((key) => {
    const on = repHourDurumActive(key);
    return `<button type="button" class="dash-range-btn${on ? ' active' : ''}" aria-pressed="${on ? 'true' : 'false'}" onclick="repToggleHourDurum('${key}')">${statsEsc(repDurumLabel(key))}</button>`;
  }).join('');
  host.innerHTML = `<span style="font-size:12px;font-weight:700;color:var(--text-2);">${statsEsc(t('rep.tz.label'))}</span>${zoneBtns}<span style="width:10px;"></span><span style="font-size:12px;font-weight:700;color:var(--text-2);">${statsEsc(t('rep.durum.label'))}</span>${durumBtns}`;
}

function repRepaintApptHours() {
  const host = document.getElementById('stats-extra');
  if (!host || window._statsReport !== 'appt' || !window._repHourSource) return;
  host.innerHTML = repHourApptHtml();
  if (typeof repMountHourCharts === 'function') repMountHourCharts();
}

function repSetHourZone(zone) {
  _repHourZone = zone === 'tr' ? 'tr' : 'berlin';
  repPaintHourTools();
  repRepaintApptHours();
}

function repToggleHourDurum(key) {
  if (!REP_HOUR_DURUM.includes(key)) return;
  const next = new Set(_repHourDurum || REP_HOUR_DURUM);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  _repHourDurum = next.size === REP_HOUR_DURUM.length ? null : next;
  repPaintHourTools();
  repRepaintApptHours();
}

function repHourApptHtml() {
  const zone = _repHourZone === 'tr' ? 'tr' : 'berlin';
  const src = window._repHourSource || { rows: [], called: [] };
  const created = repHourCreatedIsos();
  const called = src.called || [];
  const sum = (n) => tReplace('rep.hour_sum', { n });
  const picked = _repHourDurum
    ? [..._repHourDurum].map((key) => repDurumLabel(key)).join(', ')
    : t('rep.durum.all');
  const span = { from: REP_HOUR_FROM, to: REP_HOUR_TO };
  return `<div class="firm-none" style="margin:0;">${statsEsc(t('rep.tz.note'))}</div><div class="rep-appt-grid">${[
    repCard(t('rep.create'), repHours(created, 'cool', zone, span), `${t('rep.create_hint')} · ${picked} · ${sum(created.length)}`),
    repCard(t('rep.call'), repHours(called, 'warm', zone, span), `${t('rep.call_hint')} · ${sum(called.length)}`),
  ].join('')}</div>`;
}

function repHourCounts(items, zone) {
  const hours = Array.from({ length: 24 }, () => 0);
  (items || []).forEach((iso) => {
    if (!iso) return;
    const h = zone === 'tr' ? repTurkeyHour(iso) : statsBerlinHour(iso);
    if (h >= 0 && h <= 23) hours[h] += 1;
  });
  return hours;
}

function repHourTable(hours, from, to) {
  const rows = [];
  const span = Number.isFinite(from) && Number.isFinite(to);
  const start = span ? from : 0;
  const end = span ? to : hours.length - 1;
  for (let i = start; i <= end; i += 1) {
    const n = hours[i] || 0;
    if (!span && !n) continue;
    rows.push(`<tr><td>${rows.length + 1}</td><td>${String(i).padStart(2, '0')}:00</td><td>${n}</td></tr>`);
  }
  return repTable(['#', t('rep.hour'), t('rep.qty')], rows);
}

function repHours(items, tone, zone, opts) {
  const hours = repHourCounts(items, zone);
  const from = opts && Number.isFinite(opts.from) ? opts.from : null;
  const to = opts && Number.isFinite(opts.to) ? opts.to : null;
  const span = from != null && to != null;
  const slice = span ? hours.slice(from, to + 1) : hours;
  if (!slice.some((n) => n > 0)) return `<div class="firm-none">${statsEsc(t('stats.none'))}</div>`;
  if (typeof Chart === 'undefined') {
    const max = Math.max(1, ...(span ? slice : hours));
    const html = hours.map((n, i) => {
      if (span ? (i < from || i > to) : !n) return '';
      const w = Math.round((n || 0) / max * 100);
      return `<div class="stats-hour"><span>${String(i).padStart(2, '0')}:00</span><span class="stats-hour-track"><span class="stats-hour-bar" style="width:${w}%"></span></span><span>${n || 0}</span><span></span></div>`;
    }).join('');
    return `<div class="stats-hours">${html}</div>${repHourTable(hours, span ? from : undefined, span ? to : undefined)}`;
  }
  const id = `rep-hour-${++_repHourSeq}`;
  window._repHourPending = window._repHourPending || [];
  window._repHourPending.push({ id, hours, tone: tone || 'cool', from: span ? from : null, to: span ? to : null });
  return `<div class="rep-hour-canvas"><canvas id="${id}"></canvas></div>${repHourTable(hours, span ? from : undefined, span ? to : undefined)}`;
}

function repMountHourCharts() {
  _repHourCharts.forEach((chart) => { try { chart.destroy(); } catch (_) {} });
  _repHourCharts = [];
  const pending = window._repHourPending || [];
  window._repHourPending = [];
  if (typeof Chart === 'undefined') return;
  const text = typeof _dashCssVar === 'function' ? _dashCssVar('--text-2', '#64748b') : '#64748b';
  const grid = typeof _dashCssVar === 'function' ? _dashCssVar('--border', '#e2e8f0') : '#e2e8f0';
  pending.forEach((spec) => {
    const canvas = document.getElementById(spec.id);
    if (!canvas) return;
    const labels = [];
    const data = [];
    const colors = [];
    const start = Number.isFinite(spec.from) ? spec.from : 0;
    const end = Number.isFinite(spec.to) ? spec.to : spec.hours.length - 1;
    const span = Number.isFinite(spec.from) && Number.isFinite(spec.to);
    for (let i = start; i <= end; i += 1) {
      const n = spec.hours[i] || 0;
      if (!span && !n) continue;
      labels.push(`${String(i).padStart(2, '0')}:00`);
      data.push(n);
      colors.push(REP_BAR_COLORS[(spec.tone === 'warm' ? i + 1 : i) % REP_BAR_COLORS.length]);
    }
    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: t('rep.freq'),
          data,
          backgroundColor: colors,
          borderRadius: 8,
          borderSkipped: false,
          maxBarThickness: 46,
          hoverBackgroundColor: colors.map((c) => c),
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 800, easing: 'easeOutQuart' },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0f172a',
            displayColors: false,
            callbacks: {
              label(ctx) { return `${ctx.parsed.y}`; },
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: text, font: { size: 11 } } },
          y: {
            beginAtZero: true,
            title: { display: true, text: t('rep.freq'), color: text, font: { size: 11 } },
            grid: { color: grid },
            ticks: { color: text, precision: 0, font: { size: 11 } },
          },
        },
      },
    });
    _repHourCharts.push(chart);
  });
}

function repOutcomeLabel(key) {
  if (typeof chOutcomeText === 'function') return chOutcomeText(key, window._statsLabelMap);
  return key || '—';
}

function repDurumLabel(key) {
  const known = ['qc_bekleniyor', 'basarili', 'basarisiz', 'beklemede', 'ulasilamadi', 'iptal'];
  const k = String(key || '').trim();
  if (k === 'onaylandi' || k === 'onay') return (typeof currentLang !== 'undefined' && currentLang === 'de') ? 'Bestätigt' : 'Onaylandı';
  if (known.includes(k)) return t(`res.${k}`);
  return k || '—';
}

function repStatusLabel(status) {
  const key = `agent.status.${status || 'offline'}`;
  const label = t(key);
  return label === key ? (status || '—') : label;
}

function repWhen(iso) {
  if (!iso) return '—';
  if (typeof mbFormatWall === 'function') return mbFormatWall(iso, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return String(iso).slice(0, 16);
}

function repRole(role) {
  return typeof firmRoleLabel === 'function' ? firmRoleLabel(role) : (role || '—');
}

async function repFetchHourAppts(range) {
  const agent = range.agent ? `&agent_id=eq.${range.agent}` : '';
  return mbFetchAll(
    `appointments?select=id,kayit_tarihi,durum${range.ff}${agent}&kayit_tarihi=gte.${range.gte}&kayit_tarihi=lte.${range.lte}&order=kayit_tarihi.asc,id.asc`
  ).catch(() => []);
}

async function repFetchRangeAppts(range) {
  return mbFetchAll(
    `appointments?select=id,kayit_tarihi,durum,agent_id,firm_id${range.ff}&kayit_tarihi=gte.${range.gte}&kayit_tarihi=lte.${range.lte}&order=kayit_tarihi.asc,id.asc`
  ).catch(() => []);
}

async function repLoadBundle(range) {
  const [pulled, apptRows] = await Promise.all([
    statsPullLogs(range.ff, range.gte, range.lte, range.camp, range.agent),
    repFetchRangeAppts(range),
  ]);
  const logs = pulled.rows || [];
  const labelMap = typeof statsOutcomeLabels === 'function' ? await statsOutcomeLabels(logs.map((l) => l.campaign_id)) : {};
  window._statsLabelMap = labelMap;
  let appts = apptRows;
  const allAppts = appts;
  if (range.agent) appts = appts.filter((a) => String(a.agent_id) === String(range.agent));
  return { logs, appts, allAppts, capped: pulled.capped };
}

function repOutcomeParts(pack) {
  const bag = {};
  (pack?.rows || []).forEach((row) => {
    const key = (typeof statsOutcomeKey === 'function' ? statsOutcomeKey(row.o) : row.o) || 'other';
    if (!bag[key]) bag[key] = { key, n: 0, sec: 0 };
    bag[key].n += Number(row.n) || 0;
    bag[key].sec += Number(row.sec) || 0;
  });
  const parts = Object.values(bag).sort((a, b) => b.n - a.n);
  return parts.length ? parts : null;
}

async function repLoadPerfPack(range) {
  const [pulled, apptRows] = await Promise.all([
    typeof statsPullPack === 'function'
      ? statsPullPack(range.ff, range.gte, range.lte, range.camp, range.agent)
      : statsPullLogs(range.ff, range.gte, range.lte, range.camp, range.agent).then((got) => ({ pack: statsFoldLogs(got.rows || []), capped: got.capped })),
    repFetchRangeAppts(range),
  ]);
  const logs = (pulled?.pack?.rows || []).map((row) => ({
    agent_id: row.a,
    n: Number(row.n) || 0,
    sec: Number(row.sec) || 0,
    duration_sec: Number(row.sec) || 0,
    outcome: row.o,
    operator_name: row.nm || '',
  }));
  let appts = apptRows;
  const allAppts = appts;
  if (range.agent) appts = appts.filter((a) => String(a.agent_id) === String(range.agent));
  let statusSpan = null;
  try {
    const raw = await sb('rpc/mb_rep_status_span', {
      method: 'POST',
      timeoutMs: 12000,
      body: JSON.stringify({ p_from: range.gte, p_to: range.lte, p_firm: range.fid || null }),
    });
    const pack = Array.isArray(raw) ? raw[0] : raw;
    if (pack && Array.isArray(pack.rows)) statusSpan = pack.rows;
  } catch (e) {}
  return { logs, appts, allAppts, capped: !!pulled?.capped, statusSpan, statusLogs: [] };
}

function repByOutcome(logs) {
  const bag = {};
  logs.forEach((l) => {
    const key = statsOutcomeKey(l.outcome) || 'other';
    if (!bag[key]) bag[key] = { n: 0, sec: 0 };
    bag[key].n += 1;
    bag[key].sec += Number(l.duration_sec) || 0;
  });
  return Object.keys(bag).sort((a, b) => bag[b].n - bag[a].n).map((key) => ({ key, ...bag[key] }));
}

async function loadStatsReport() {
  const host = document.getElementById('stats-extra');
  if (!host) return;
  const view = window._statsReport || 'overview';
  mbSyncStatsChrome();
  if (typeof renderFirmSelector === 'function') renderFirmSelector('stats-firm-selector', loadStats);
  host.innerHTML = `<div class="card"><div class="firm-none">${statsEsc(t('ui.loading'))}</div></div>`;
  if (view === 'live') {
    try {
      await repPaintLive();
      repArmLive();
    } catch (e) {
      host.innerHTML = `<div class="card"><div class="firm-none">${statsEsc(t('ui.error_prefix') + (e?.message || ''))}</div></div>`;
    }
    return;
  }
  if (view === 'stall') {
    try {
      await repPaintStalls();
    } catch (e) {
      host.innerHTML = `<div class="card"><div class="firm-none">${statsEsc(t('ui.error_prefix') + (e?.message || ''))}</div></div>`;
    }
    return;
  }
  repStopLive();
  try {
    const range = statsCurrentRange();
    if (typeof statsFillFilters === 'function') await statsFillFilters(range.fid);
    const fresh = statsCurrentRange();
    if (view === 'calls' && typeof statsPullPack === 'function') {
      const pulled = await statsPullPack(fresh.ff, fresh.gte, fresh.lte, fresh.camp, fresh.agent).catch(() => null);
      const parts = pulled?.pack ? (repOutcomeParts(pulled.pack) || []) : null;
      if (parts) {
        const total = parts.reduce((sum, row) => sum + row.n, 0);
        host.innerHTML = repCard(t('stats.out_title'), repTable(
          [t('stats.col.result'), t('stats.col.count'), t('stats.col.time'), '%'],
          parts.map((row) => {
            const share = total ? Math.round(row.n / total * 100) : 0;
            return `<tr><td>${statsEsc(repOutcomeLabel(row.key))}</td><td>${row.n}</td><td>${statsEsc(statsHms(row.sec))}</td><td>${share}%</td></tr>`;
          })
        ));
        return;
      }
    }
    const pack = (view === 'perf' || view === 'group')
      ? await repLoadPerfPack(fresh)
      : await repLoadBundle(fresh);
    if (view === 'appt') pack.appts = await repFetchHourAppts(fresh);
    const firmQ = fresh.fid ? `&firm_id=eq.${fresh.fid}` : '';
    const users = (await sb(`users?select=id,name,role,firm_id,is_active${firmQ}&order=name.asc&limit=400`).catch(() => [])) || [];
    let sessions = await sb(`agent_sessions?select=agent_id,status,last_seen,break_code,break_start,campaign_id,login_at${firmQ}&order=last_seen.desc.nullslast&limit=400`).catch(() => null);
    if (!sessions) sessions = (await sb(`agent_sessions?select=agent_id,status,last_seen,break_start,campaign_id,login_at${firmQ}&order=last_seen.desc.nullslast&limit=400`).catch(() => [])) || [];
    if (!sessions) sessions = (await sb(`agent_sessions?select=agent_id,status,last_seen,campaign_id${firmQ}&order=last_seen.desc.nullslast&limit=400`).catch(() => [])) || [];
    const userById = {};
    users.forEach((u) => { userById[u.id] = u; });
    const sessById = {};
    sessions.forEach((s) => { sessById[s.agent_id] = s; });
    if (view === 'operator') await repLoadOperatorExtra(pack, fresh);
    if ((view === 'perf' || view === 'group') && !pack.statusSpan) {
      const logQ = fresh.fid ? `&firm_id=eq.${fresh.fid}` : '';
      pack.statusLogs = (await mbFetchAll(`agent_status_log?select=id,agent_id,status,started_at,ended_at,duration_sec${logQ}&started_at=gte.${fresh.gte}&started_at=lte.${fresh.lte}&order=started_at.desc,id.asc`).catch(() => [])) || [];
    }
    host.innerHTML = repPaint(view, pack, fresh, userById, sessById);
    if (view === 'credit') host.innerHTML += await repCreditExtra(pack.logs, fresh);
    repMountHourCharts();
    repMountCreditChart();
    repMountGroupChart();
  } catch (e) {
    host.innerHTML = `<div class="card"><div class="firm-none">${statsEsc(t('ui.error_prefix') + (e?.message || ''))}</div></div>`;
  }
}

function repPaint(view, pack, range, userById, sessById) {
  window._repHourPending = [];
  window._repGroupSpec = null;
  const logs = pack.logs || [];
  const appts = pack.appts || [];
  if (view === 'calls') return repCard(t('stats.out_title'), repTable(
    [t('stats.col.result'), t('stats.col.count'), t('stats.col.time'), '%'],
    repByOutcome(logs).map((row) => {
      const share = logs.length ? Math.round(row.n / logs.length * 100) : 0;
      return `<tr><td>${statsEsc(repOutcomeLabel(row.key))}</td><td>${row.n}</td><td>${statsEsc(statsHms(row.sec))}</td><td>${share}%</td></tr>`;
    })
  ));
  if (view === 'result') return repResult(logs);
  if (view === 'appt') {
    window._repHourSource = {
      rows: appts.filter((a) => a.kayit_tarihi).map((a) => ({
        iso: a.kayit_tarihi,
        durum: typeof _perfDurKey === 'function' ? _perfDurKey(a.durum) : String(a.durum || '').trim(),
      })),
      called: logs.filter((l) => statsOutcomeKey(l.outcome) === 'appointment').map((l) => l.started_at).filter(Boolean),
    };
    return repHourApptHtml();
  }
  if (view === 'operator') return repOperator(logs, pack.allAppts || appts, userById, sessById, pack);
  if (view === 'perf') return repPerf(logs, appts, userById, sessById, pack, range);
  if (view === 'group') return repGroup(logs, appts, userById, sessById, pack, range);
  if (view === 'rank') return repPeople(view, logs, appts, userById);
  return '';
}

function repResult(logs) {
  const sel = document.getElementById('stats-result-f');
  const keys = repByOutcome(logs).map((row) => row.key);
  if (!keys.length) {
    if (sel) sel.innerHTML = '';
    repSyncResultFilter(false);
    return repCard(t('nav.rep_result'), `<div class="firm-none">${statsEsc(t('rep.close.empty'))}</div>`);
  }
  const current = sel?.value || '';
  if (sel) {
    const keep = keys.includes(current) ? current : (keys[0] || '');
    sel.innerHTML = keys.map((key) => `<option value="${statsEsc(key)}">${statsEsc(repOutcomeLabel(key))}</option>`).join('');
    if (keep) sel.value = keep;
  }
  repSyncResultFilter(true);
  const key = sel?.value || keys[0] || '';
  const rows = logs.filter((l) => statsOutcomeKey(l.outcome) === key);
  return repCard(repOutcomeLabel(key), repHours(rows.map((l) => l.started_at)), t('rep.close.hint'));
}

const REP_COLORS = ['#16a34a', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#64748b'];

function repDay(iso) {
  if (!iso) return '';
  if (typeof mbBerlinDay === 'function') return mbBerlinDay(iso);
  return String(iso).slice(0, 10);
}

function repDonut(parts, center) {
  const total = parts.reduce((sum, part) => sum + part.n, 0);
  if (!total) {
    return `<div class="rep-donut" style="background:var(--bg-3)"><div class="rep-donut-hole">—</div></div>`;
  }
  let acc = 0;
  const stops = parts.map((part, i) => {
    const start = acc / total * 100;
    acc += part.n;
    return `${REP_COLORS[i % REP_COLORS.length]} ${start}% ${acc / total * 100}%`;
  }).join(',');
  const legend = parts.map((part, i) => `<div class="rep-legend-row"><i style="background:${REP_COLORS[i % REP_COLORS.length]}"></i><span>${statsEsc(part.label)}</span><b>${statsEsc(part.text)}</b></div>`).join('');
  return `<div class="rep-donut-wrap"><div class="rep-donut" style="background:conic-gradient(${stops})"><div class="rep-donut-hole">${statsEsc(center)}</div></div><div class="rep-legend">${legend}</div></div>`;
}

function repLoggedToday(sess, today) {
  if (!sess) return false;
  if (sess.login_at && repDay(sess.login_at) === today) return true;
  if (sess.status && sess.status !== 'offline' && repDay(sess.last_seen) === today) return true;
  return false;
}

async function repLoadOperatorExtra(pack, range) {
  pack.statusLogs = [];
  pack.campMap = {};
  pack.todayLogs = pack.logs || [];
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : '';
  const firmQ = range.fid ? `&firm_id=eq.${range.fid}` : '';
  const camps = await sb(`campaigns?select=id,name${firmQ}&limit=300`).catch(() => []);
  (camps || []).forEach((camp) => { pack.campMap[camp.id] = camp.name || ''; });
  pack.statusLogs = (await mbFetchAll(`agent_status_log?select=id,agent_id,status,break_code,campaign_id,started_at,ended_at,duration_sec${firmQ}&started_at=gte.${range.gte}&started_at=lte.${range.lte}&order=started_at.desc,id.asc`).catch(() => [])) || [];
  pack.qcResults = await repLoadQcResults(range);
  const sameDay = range.dateFrom === today && range.dateTo === today && !range.agent && !range.camp;
  if (!sameDay && today) {
    const gte = typeof mbInstantGte === 'function' ? mbInstantGte(today) : `${today}T00:00:00`;
    const lte = typeof mbInstantLte === 'function' ? mbInstantLte(today) : `${today}T23:59:59`;
    const pulled = await statsPullLogs(range.ff, gte, lte, '', '');
    pack.todayLogs = pulled.rows || [];
  } else if (range.agent || range.camp) {
    const pulled = await statsPullLogs(range.ff, range.gte, range.lte, '', '');
    pack.todayLogs = range.dateFrom === today ? (pulled.rows || []) : pack.todayLogs;
  }
}

function repOperator(logs, appts, userById, sessById, pack) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : '';
  const agentId = document.getElementById('stats-agent-f')?.value || '';
  const user = userById[agentId] || null;
  const sess = agentId ? sessById[agentId] : null;
  const outcomes = repByOutcome(logs);
  const countParts = outcomes.map((row) => ({ n: row.n, label: repOutcomeLabel(row.key), text: String(row.n) }));
  const timeParts = outcomes.filter((row) => row.sec > 0).map((row) => ({ n: row.sec, label: repOutcomeLabel(row.key), text: statsHms(row.sec) }));
  const totalSec = outcomes.reduce((sum, row) => sum + row.sec, 0);
  const loginAt = sess?.login_at || '';
  const lastAct = (pack.statusLogs || []).find((row) => !agentId || String(row.agent_id) === String(agentId))?.started_at || sess?.last_seen || '';
  const card = `<div class="card rep-person">
<div class="rep-person-name">${user?.role === 'ai' ? `<span class="mb-op is-ai">${typeof mbAiMarkHtml === 'function' ? mbAiMarkHtml('is-blink', user?.id || user?.name) : ''}<span class="mb-op-label">${statsEsc(user?.name || t('rep.pick_person'))}</span></span>` : statsEsc(user?.name || t('rep.pick_person'))}</div>
<div class="firm-none">${statsEsc(user ? repRole(user.role) : t('rep.pick'))}</div>
<div class="rep-person-meta"><span>${statsEsc(t('rep.login'))}</span><b>${statsEsc(loginAt ? repWhen(loginAt) : '—')}</b></div>
<div class="rep-person-meta"><span>${statsEsc(t('rep.last_act'))}</span><b>${statsEsc(lastAct ? repWhen(lastAct) : '—')}</b></div>
<div class="rep-person-meta"><span>${statsEsc(t('rep.now'))}</span><b>${statsEsc(sess ? repStatusLabel(sess.status) : '—')}${sess?.status === 'break' && sess.break_code ? ` · ${statsEsc(sess.break_code)}` : ''}</b></div>
</div>`;
  const rings = `<div class="rep-op-grid">${card}
${repCard(t('rep.count_ring'), repDonut(countParts, String(logs.length)))}
${repCard(t('rep.time_ring'), repDonut(timeParts, statsHms(totalSec)))}
</div>`;
  const staff = Object.values(userById).filter((u) => (u.role === 'agent' || u.role === 'qc' || u.role === 'ai') && u.is_active !== false);
  const absent = staff.filter((u) => !repLoggedToday(sessById[u.id], today));
  const absentTable = absent.length
    ? repTable([t('rep.person'), t('rep.last')], absent.map((u) => {
      const row = sessById[u.id];
      return `<tr><td>${statsEsc(u.name || '')}</td><td>${statsEsc(repWhen(row?.login_at || row?.last_seen))}</td></tr>`;
    }))
    : `<div class="firm-none">${statsEsc(t('rep.absent_none'))}</div>`;
  const history = repStatusTable(agentId, userById, sessById, pack);
  const sales = repSalesTable(appts, userById, pack.qcResults);
  const breaks = repBreakTable(pack.statusLogs || [], userById, sessById);
  const breakLive = Object.values(sessById).some((row) => row.status === 'break') || (pack.statusLogs || []).some((row) => row.status === 'break');
  const queues = repQueueTable(pack.todayLogs || [], pack.campMap || {});
  return [
    rings,
    repCard(t('rep.absent'), absentTable),
    repCard(t('rep.status_log'), history, (pack.statusLogs || []).length ? '' : t('rep.status_empty')),
    repCard(t('rep.sales_rank'), sales),
    repCard(t('rep.breaks'), breaks, breakLive ? '' : t('rep.breaks_empty')),
    repCard(t('rep.queue_today'), queues),
  ].join('');
}

function repStatusTable(agentId, userById, sessById, pack) {
  const campMap = pack.campMap || {};
  const rows = (pack.statusLogs || []).filter((row) => !agentId || String(row.agent_id) === String(agentId));
  const live = agentId ? [sessById[agentId]].filter(Boolean) : Object.values(sessById).filter((row) => row.status && row.status !== 'offline').slice(0, 40);
  const liveRows = live.map((row) => `<tr><td>${statsEsc(userById[row.agent_id]?.name || '—')}</td><td>${statsEsc(campMap[row.campaign_id] || '—')}</td><td>${statsEsc(t('rep.now_row'))} · ${statsEsc(repStatusLabel(row.status))}</td><td>${statsEsc(row.break_code || '—')}</td><td>—</td><td>${statsEsc(repWhen(row.last_seen))}</td></tr>`);
  const histRows = rows.map((row) => {
    const open = !row.ended_at;
    const sec = open ? Math.max(0, Math.round((Date.now() - new Date(row.started_at).getTime()) / 1000)) : (Number(row.duration_sec) || 0);
    return `<tr><td>${statsEsc(userById[row.agent_id]?.name || '—')}</td><td>${statsEsc(campMap[row.campaign_id] || '—')}</td><td>${statsEsc(repStatusLabel(row.status))}</td><td>${statsEsc(row.break_code || '—')}</td><td>${statsEsc(statsHms(sec))}${open ? ' ·' : ''}</td><td>${statsEsc(repWhen(row.started_at))}</td></tr>`;
  });
  return repTable([t('rep.person'), t('rep.queue'), t('rep.status_col'), t('rep.break_col'), t('stats.col.time'), t('rep.last_act')], liveRows.concat(histRows));
}

function repDurumKey(value) {
  if (typeof _normResultKey === 'function') return _normResultKey(value) || '—';
  const key = String(value || '').trim();
  return key || '—';
}

async function repLoadQcResults(range) {
  const pushInto = (columns, seen, key, label) => {
    const norm = repDurumKey(key);
    if (!norm || norm === '—' || seen.has(norm)) return;
    seen.add(norm);
    columns.push({ key: norm, label: String(label || '').trim() || repDurumLabel(norm) });
  };
  if (range.fid && typeof loadFirmAppointmentResults === 'function') {
    const rows = await loadFirmAppointmentResults(range.fid).catch(() => []);
    return rows || [];
  }
  const firms = (await sb('firms?select=id,settings:settings_public&limit=200').catch(() => [])) || [];
  const columns = [];
  const seen = new Set();
  firms.forEach((firm) => {
    const raw = firm?.settings?.appointment_results;
    const list = Array.isArray(raw) && raw.length
      ? raw
      : (typeof defaultAppointmentResults === 'function' ? defaultAppointmentResults() : []);
    list.forEach((row) => pushInto(columns, seen, row?.key, typeof mbResultLabel === 'function' ? mbResultLabel(row?.key, row?.label, row?.label_de) : row?.label));
  });
  if (!columns.length && typeof defaultAppointmentResults === 'function') return defaultAppointmentResults();
  return columns;
}

function repSalesTable(appts, userById, defs) {
  const columns = [];
  const seen = new Set();
  (defs || []).forEach((def) => {
    const key = repDurumKey(def?.key);
    if (!key || key === '—' || seen.has(key)) return;
    seen.add(key);
    columns.push({ key, label: (typeof mbResultLabel === 'function' ? mbResultLabel(def?.key, def?.label, def?.label_de) : String(def?.label || '').trim()) || repDurumLabel(key) });
  });
  (appts || []).forEach((row) => {
    const key = repDurumKey(row.durum);
    if (seen.has(key)) return;
    seen.add(key);
    columns.push({ key, label: repDurumLabel(key) });
  });
  const bag = {};
  (appts || []).forEach((row) => {
    const id = row.agent_id || '—';
    if (!bag[id]) bag[id] = { name: userById[id]?.name || '—', counts: {}, total: 0 };
    const key = repDurumKey(row.durum);
    bag[id].counts[key] = (bag[id].counts[key] || 0) + 1;
    bag[id].total += 1;
  });
  const list = Object.values(bag).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'tr'));
  const sum = { counts: {}, total: 0 };
  list.forEach((row) => {
    sum.total += row.total;
    columns.forEach((col) => { sum.counts[col.key] = (sum.counts[col.key] || 0) + (row.counts[col.key] || 0); });
  });
  const heads = [t('rep.person')].concat(columns.map((col) => col.label), [t('rep.total')]);
  const cells = (row) => `<tr><td>${statsEsc(row.name || t('rep.total'))}</td>${columns.map((col) => `<td>${row.counts[col.key] || 0}</td>`).join('')}<td>${row.total}</td></tr>`;
  const body = list.map(cells);
  if (list.length) body.push(cells({ ...sum, name: t('rep.total') }));
  return repTable(heads, body);
}

function repBreakTable(statusLogs, userById, sessById) {
  const openLogged = new Set((statusLogs || []).filter((row) => row.status === 'break' && !row.ended_at).map((row) => String(row.agent_id)));
  const sessionBreaks = Object.values(sessById || {}).filter((row) => row.status === 'break' && !openLogged.has(String(row.agent_id)));
  const codes = [...new Set([...(typeof DEFAULT_AUX_CODES !== 'undefined' ? DEFAULT_AUX_CODES : []), ...(statusLogs || []).filter((row) => row.status === 'break').map((row) => row.break_code || '—'), ...sessionBreaks.map((row) => row.break_code || '—')])];
  const bag = {};
  const add = (id, code, sec) => {
    if (!bag[id]) bag[id] = { name: userById[id]?.name || '—', sec: {} };
    bag[id].sec[code] = (bag[id].sec[code] || 0) + sec;
  };
  (statusLogs || []).filter((row) => row.status === 'break').forEach((row) => {
    const sec = row.ended_at ? (Number(row.duration_sec) || 0) : Math.max(0, Math.round((Date.now() - new Date(row.started_at).getTime()) / 1000));
    add(row.agent_id || '—', row.break_code || '—', sec);
  });
  sessionBreaks.forEach((row) => {
    const sec = row.break_start ? Math.max(0, Math.round((mbNow() - new Date(row.break_start).getTime()) / 1000)) : 0;
    add(row.agent_id || '—', row.break_code || '—', sec);
  });
  const list = Object.values(bag).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  if (!list.length) {
    return repTable([t('rep.person')].concat(codes, [t('rep.total')]), []);
  }
  const totals = {};
  const rows = list.map((row) => {
    let sum = 0;
    const tds = codes.map((code) => {
      const sec = row.sec[code] || 0;
      sum += sec;
      totals[code] = (totals[code] || 0) + sec;
      return `<td>${statsEsc(statsHms(sec))}</td>`;
    }).join('');
    totals._sum = (totals._sum || 0) + sum;
    return `<tr><td>${statsEsc(row.name)}</td>${tds}<td>${statsEsc(statsHms(sum))}</td></tr>`;
  });
  rows.push(`<tr><td>${statsEsc(t('rep.total'))}</td>${codes.map((code) => `<td>${statsEsc(statsHms(totals[code] || 0))}</td>`).join('')}<td>${statsEsc(statsHms(totals._sum || 0))}</td></tr>`);
  return repTable([t('rep.person')].concat(codes, [t('rep.total')]), rows);
}

function repQueueTable(logs, campMap) {
  const bag = {};
  (logs || []).forEach((log) => {
    const id = log.campaign_id || '—';
    if (!bag[id]) bag[id] = { name: log.campaigns?.name || campMap[id] || '—', ok: 0, miss: 0, drop: 0 };
    const key = statsOutcomeKey(log.outcome);
    const sec = Number(log.duration_sec) || 0;
    if (key === 'no_answer' || key === 'voicemail') bag[id].miss += 1;
    else if (sec > 0) bag[id].ok += 1;
    else bag[id].drop += 1;
  });
  const list = Object.values(bag).sort((a, b) => (b.ok + b.miss + b.drop) - (a.ok + a.miss + a.drop));
  return repTable(
    [t('rep.queue'), t('rep.answered'), t('rep.unreached'), t('rep.dropped')],
    list.map((row) => `<tr><td>${statsEsc(row.name)}</td><td>${row.ok}</td><td>${row.miss}</td><td>${row.drop}</td></tr>`)
  );
}

function repIsOnline(sess) {
  if (!sess || !sess.status || sess.status === 'offline') return false;
  const seen = sess.last_seen ? new Date(sess.last_seen).getTime() : 0;
  return seen > 0 && (Date.now() - seen) < 90000;
}

function repLogSpan(row, sess) {
  if (!row?.started_at) return 0;
  if (row.ended_at) return Math.max(0, Number(row.duration_sec) || 0);
  if (!sess || String(sess.status) !== String(row.status) || !repIsOnline(sess)) return Math.max(0, Number(row.duration_sec) || 0);
  const sec = Math.max(0, Math.round((Date.now() - new Date(row.started_at).getTime()) / 1000));
  return Math.min(sec, 8 * 3600);
}

function repPersonRows(logs, appts, userById, sessById, pack, range) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : '';
  const liveNow = !range || (range.dateFrom <= today && range.dateTo >= today);
  const bag = {};
  const rowOf = (id) => {
    const key = id || '—';
    if (!bag[key]) {
      const user = userById[key] || {};
      bag[key] = { id: key, name: user.name || '—', role: user.role || '', calls: 0, sale: 0, ok: 0, talk: 0, wait: 0, brk: 0 };
    }
    return bag[key];
  };
  Object.values(userById).forEach((user) => {
    if (['agent', 'qc', 'admin', 'firm_admin', 'ai'].includes(user.role)) rowOf(user.id);
  });
  (logs || []).forEach((log) => {
    const row = rowOf(log.agent_id);
    const named = typeof mbOperatorName === 'function' ? mbOperatorName(log) : (log.operator_name || log.users?.name || '');
    if ((!row.name || row.name === '—') && named) row.name = named;
    if (!row.role) row.role = log.users?.role || (log.ai_staff_id || log.work_type?.startsWith?.('ai_') ? 'ai' : '');
    if (row.role === 'ai' && row.name && !/^🤖/.test(row.name)) row.name = `🤖 ${row.name}`;
    const grouped = Number(log.n);
    row.calls += grouped > 0 ? grouped : 1;
    row.talk += grouped > 0 ? (Number(log.sec) || 0) : (Number(log.duration_sec) || 0);
  });
  (appts || []).forEach((appt) => {
    const row = rowOf(appt.agent_id);
    row.sale += 1;
    if (['basarili', 'onaylandi', 'onay'].includes(String(appt.durum || ''))) row.ok += 1;
  });
  if (Array.isArray(pack.statusSpan)) {
    pack.statusSpan.forEach((row) => {
      const person = rowOf(row.a);
      person.wait += Number(row.wait) || 0;
      person.brk += Number(row.brk) || 0;
    });
  } else {
    (pack.statusLogs || []).forEach((row) => {
      const person = rowOf(row.agent_id);
      const sec = repLogSpan(row, sessById[row.agent_id]);
      if (row.status === 'break') person.brk += sec;
      else if (row.status === 'ready' || row.status === 'wrapping') person.wait += sec;
    });
  }
  if (liveNow) {
    Object.values(sessById || {}).forEach((sess) => {
      if (sess.status !== 'break' || !sess.break_start || !repIsOnline(sess)) return;
      const logged = Array.isArray(pack.statusSpan)
        ? pack.statusSpan.some((row) => String(row.a) === String(sess.agent_id) && row.open_break)
        : (pack.statusLogs || []).some((row) => String(row.agent_id) === String(sess.agent_id) && row.status === 'break' && !row.ended_at);
      if (logged) return;
      const person = bag[sess.agent_id];
      if (!person) return;
      const sec = Math.max(0, Math.round((mbNow() - new Date(sess.break_start).getTime()) / 1000));
      if (sec > 8 * 3600) return;
      person.brk += sec;
    });
  }
  return Object.values(bag);
}

function repPerf(logs, appts, userById, sessById, pack, range) {
  const list = repPersonRows(logs, appts, userById, sessById, pack, range).filter((row) => row.name && row.name !== '—').sort((a, b) => {
    const ao = repIsOnline(sessById[a.id]) ? 1 : 0;
    const bo = repIsOnline(sessById[b.id]) ? 1 : 0;
    return (bo - ao) || (b.calls - a.calls) || a.name.localeCompare(b.name, 'tr');
  });
  const mode = window._perfPresence || 'all';
  const rows = list.map((row) => {
    const on = repIsOnline(sessById[row.id]);
    const total = row.talk + row.wait + row.brk;
    return `<tr class="${on ? 'rep-perf-on' : 'rep-perf-off'}" data-on="${on ? '1' : '0'}" data-calls="${row.calls}" data-sale="${row.sale}" data-ok="${row.ok}" data-talk="${row.talk}" data-wait="${row.wait}" data-brk="${row.brk}" ${mode === 'on' && !on ? 'hidden' : ''} ${mode === 'off' && on ? 'hidden' : ''}>
<td><span class="rep-pill ${on ? 'on' : 'off'}">${statsEsc(on ? t('rep.perf_on') : t('rep.perf_off'))}</span> ${statsEsc(row.name)}</td>
<td>${statsEsc(repRole(row.role))}</td>
<td>${row.calls}</td>
<td>${row.sale}</td>
<td>${row.ok}</td>
<td>${statsEsc(statsHms(row.talk))}</td>
<td>${statsEsc(statsHms(row.wait))}</td>
<td>${statsEsc(statsHms(row.brk))}</td>
<td>${statsEsc(statsHms(total))}</td>
</tr>`;
  });
  const addUp = (rows) => rows.reduce((acc, row) => {
    acc.calls += row.calls; acc.sale += row.sale; acc.ok += row.ok; acc.talk += row.talk; acc.wait += row.wait; acc.brk += row.brk;
    return acc;
  }, { calls: 0, sale: 0, ok: 0, talk: 0, wait: 0, brk: 0 });
  const shown = list.filter((row) => {
    const on = repIsOnline(sessById[row.id]);
    if (mode === 'on') return on;
    if (mode === 'off') return !on;
    return true;
  });
  const sum = addUp(shown);
  const allSum = addUp(list);
  rows.push(`<tr class="rep-credit-total" id="rep-perf-total"><td>${statsEsc(t('rep.total'))}</td><td></td><td>${sum.calls}</td><td>${sum.sale}</td><td>${sum.ok}</td><td>${statsEsc(statsHms(sum.talk))}</td><td>${statsEsc(statsHms(sum.wait))}</td><td>${statsEsc(statsHms(sum.brk))}</td><td>${statsEsc(statsHms(sum.talk + sum.wait + sum.brk))}</td></tr>`);
  const online = list.filter((row) => repIsOnline(sessById[row.id])).length;
  const kpis = `<div class="rep-credit-kpis">
<div class="rep-kpi is-c"><span>${statsEsc(t('rep.perf_on'))}</span><b>${online}</b><small>${list.length}</small></div>
<div class="rep-kpi is-b"><span>${statsEsc(t('rep.calls_n'))}</span><b>${allSum.calls}</b></div>
<div class="rep-kpi is-a"><span>${statsEsc(t('rep.sale_n'))}</span><b>${allSum.sale}</b><small>${statsEsc(t('rep.sale_ok_n'))} ${allSum.ok}</small></div>
<div class="rep-kpi is-d"><span>${statsEsc(t('rep.oncall'))}</span><b>${statsEsc(statsHms(allSum.talk))}</b></div>
</div>`;
  const switcher = `<div class="rep-perf-switch">
<button type="button" class="${mode === 'all' ? 'is-on' : ''}" data-perf="all" onclick="repPerfFilter('all')">${statsEsc(t('rep.perf_all'))}</button>
<button type="button" class="${mode === 'on' ? 'is-on' : ''}" data-perf="on" onclick="repPerfFilter('on')">${statsEsc(t('rep.perf_on'))}</button>
<button type="button" class="${mode === 'off' ? 'is-on' : ''}" data-perf="off" onclick="repPerfFilter('off')">${statsEsc(t('rep.perf_off'))}</button>
</div>`;
  const table = repTable(
    [t('rep.person'), t('stats.col.role'), t('rep.calls_n'), t('rep.sale_n'), t('rep.sale_ok_n'), t('rep.oncall'), t('rep.wait'), t('rep.break_col'), t('rep.total_time')],
    rows
  );
  return `${kpis}${repCard(t('nav.rep_perf'), `${switcher}${table}`, t('rep.perf_hint'))}`;
}

function repPerfFilter(mode) {
  window._perfPresence = mode === 'on' || mode === 'off' ? mode : 'all';
  document.querySelectorAll('#stats-extra .rep-perf-switch button').forEach((btn) => {
    btn.classList.toggle('is-on', btn.dataset.perf === window._perfPresence);
  });
  const sum = { calls: 0, sale: 0, ok: 0, talk: 0, wait: 0, brk: 0 };
  document.querySelectorAll('#stats-extra tr[data-on]').forEach((tr) => {
    const on = tr.dataset.on === '1';
    const hide = window._perfPresence === 'on' ? !on : window._perfPresence === 'off' ? on : false;
    tr.hidden = hide;
    if (hide) return;
    sum.calls += Number(tr.dataset.calls) || 0;
    sum.sale += Number(tr.dataset.sale) || 0;
    sum.ok += Number(tr.dataset.ok) || 0;
    sum.talk += Number(tr.dataset.talk) || 0;
    sum.wait += Number(tr.dataset.wait) || 0;
    sum.brk += Number(tr.dataset.brk) || 0;
  });
  const total = document.getElementById('rep-perf-total');
  if (!total) return;
  const cells = total.cells;
  if (!cells || cells.length < 9) return;
  cells[2].textContent = String(sum.calls);
  cells[3].textContent = String(sum.sale);
  cells[4].textContent = String(sum.ok);
  cells[5].textContent = statsHms(sum.talk);
  cells[6].textContent = statsHms(sum.wait);
  cells[7].textContent = statsHms(sum.brk);
  cells[8].textContent = statsHms(sum.talk + sum.wait + sum.brk);
}

function repGroup(logs, appts, userById, sessById, pack, range) {
  const people = repPersonRows(logs, appts, userById, sessById, pack, range);
  const groups = {};
  people.forEach((row) => {
    const key = row.role || '';
    if (!groups[key]) groups[key] = { role: key, people: 0, online: 0, calls: 0, sale: 0, ok: 0, talk: 0, wait: 0, brk: 0 };
    const group = groups[key];
    if (row.name && row.name !== '—') {
      group.people += 1;
      if (repIsOnline(sessById[row.id])) group.online += 1;
    }
    group.calls += row.calls;
    group.sale += row.sale;
    group.ok += row.ok;
    group.talk += row.talk;
    group.wait += row.wait;
    group.brk += row.brk;
  });
  const list = Object.values(groups).filter((row) => row.people || row.calls || row.sale).sort((a, b) => b.calls - a.calls || a.role.localeCompare(b.role, 'tr'));
  const sum = list.reduce((acc, row) => {
    acc.people += row.people; acc.online += row.online; acc.calls += row.calls; acc.sale += row.sale; acc.ok += row.ok;
    acc.talk += row.talk; acc.wait += row.wait; acc.brk += row.brk;
    return acc;
  }, { people: 0, online: 0, calls: 0, sale: 0, ok: 0, talk: 0, wait: 0, brk: 0 });
  window._repGroupSpec = list.length ? {
    labels: list.map((row) => (row.role ? repRole(row.role) : t('rep.unassigned'))),
    data: list.map((row) => row.calls),
    talk: list.map((row) => row.talk),
    sale: list.map((row) => row.sale),
  } : null;
  const rows = list.map((row) => {
    const share = sum.calls ? Math.round(row.calls / sum.calls * 100) : 0;
    const total = row.talk + row.wait + row.brk;
    return `<tr>
<td><div class="rep-group-name">${statsEsc(row.role ? repRole(row.role) : t('rep.unassigned'))}</div>${repCreditShare(share)}</td>
<td>${row.online} / ${row.people}</td>
<td>${row.calls}</td>
<td>${statsEsc(statsHms(row.talk))}</td>
<td>${statsEsc(statsHms(row.wait))}</td>
<td>${statsEsc(statsHms(row.brk))}</td>
<td>${statsEsc(statsHms(total))}</td>
<td>${row.sale}</td>
<td>${row.ok}</td>
</tr>`;
  });
  rows.push(`<tr class="rep-credit-total"><td>${statsEsc(t('rep.total'))}</td><td>${sum.online} / ${sum.people}</td><td>${sum.calls}</td><td>${statsEsc(statsHms(sum.talk))}</td><td>${statsEsc(statsHms(sum.wait))}</td><td>${statsEsc(statsHms(sum.brk))}</td><td>${statsEsc(statsHms(sum.talk + sum.wait + sum.brk))}</td><td>${sum.sale}</td><td>${sum.ok}</td></tr>`);
  const kpis = `<div class="rep-credit-kpis">
<div class="rep-kpi is-c"><span>${statsEsc(t('rep.user_group'))}</span><b>${list.length}</b><small>${sum.online} / ${sum.people}</small></div>
<div class="rep-kpi is-b"><span>${statsEsc(t('rep.calls_n'))}</span><b>${sum.calls}</b></div>
<div class="rep-kpi is-a"><span>${statsEsc(t('rep.sale_n'))}</span><b>${sum.sale}</b><small>${statsEsc(t('rep.sale_ok_n'))} ${sum.ok}</small></div>
<div class="rep-kpi is-d"><span>${statsEsc(t('rep.oncall'))}</span><b>${statsEsc(statsHms(sum.talk))}</b></div>
</div>`;
  const chart = `<div class="rep-group-canvas"><canvas id="rep-group-chart"></canvas></div>`;
  const table = repTable(
    [t('rep.user_group'), t('rep.people_n'), t('rep.calls_n'), t('rep.oncall'), t('rep.wait'), t('rep.break_col'), t('rep.total_time'), t('rep.sale_n'), t('rep.sale_ok_n')],
    rows
  );
  return `${kpis}${repCard(t('rep.group_chart'), chart)}${repCard(t('stats.role_title'), table, t('rep.perf_hint'))}`;
}

function repPeople(view, logs, appts, userById) {
  const bag = {};
  function rowOf(id) {
    const key = id || '—';
    if (!bag[key]) {
      const u = userById[key] || {};
      const sample = logs.find((l) => String(l.agent_id) === String(key));
      bag[key] = {
        name: id ? (u.name || sample?.users?.name || '—') : '—',
        role: u.role || sample?.users?.role || '',
        calls: 0,
        answered: 0,
        sec: 0,
        appt: 0,
        ok: 0,
      };
    }
    return bag[key];
  }
  logs.forEach((l) => {
    const row = rowOf(l.agent_id);
    row.calls += 1;
    const sec = Number(l.duration_sec) || 0;
    row.sec += sec;
    if (sec > 0) row.answered += 1;
  });
  appts.forEach((a) => {
    const row = rowOf(a.agent_id);
    row.appt += 1;
    if (['basarili', 'onaylandi', 'onay'].includes(String(a.durum || ''))) row.ok += 1;
  });
  const list = Object.values(bag);
  if (view === 'rank') {
    const rows = list.slice().sort((a, b) => (b.ok - a.ok) || (b.appt - a.appt) || a.name.localeCompare(b.name, 'tr')).map((row, i) => `<tr><td>${i + 1}</td><td>${statsEsc(row.name)}</td><td>${statsEsc(repRole(row.role))}</td><td>${row.ok}</td><td>${row.appt}</td></tr>`);
    return repCard(t('rep.rank'), repTable([t('rep.rank'), t('rep.person'), t('stats.col.role'), t('rep.ok'), t('stats.appt_short')], rows));
  }
  const rows = list.slice().sort((a, b) => b.calls - a.calls).map((row) => `<tr><td>${statsEsc(row.name)}</td><td>${statsEsc(repRole(row.role))}</td><td>${row.calls}</td><td>${row.answered}</td><td>${statsEsc(statsHms(row.sec))}</td><td>${row.appt}</td><td>${row.ok}</td></tr>`);
  return repCard(t('rep.talk'), repTable([t('rep.person'), t('stats.col.role'), t('stats.col.count'), t('rep.answered'), t('rep.talk'), t('stats.appt_short'), t('rep.ok')], rows), t('rep.gap'));
}

function repMoney(amount, cur) {
  if (typeof formatMoney === 'function') return formatMoney(amount, cur || 'EUR');
  return `${Number(amount || 0).toFixed(2)} ${cur || 'EUR'}`;
}

function repRateText(price, cur) {
  const n = Number(price);
  if (!Number.isFinite(n)) return '—';
  const sym = typeof getCurrencySymbol === 'function' ? getCurrencySymbol(cur || 'EUR') : '€';
  const cents = Math.round(n * 100) / 100;
  const digits = Math.abs(n - cents) < 0.0000001 ? 2 : 3;
  const text = n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: 3 });
  return `${sym}${text}`;
}

function repCallCost(log, rates) {
  const stored = log?.cost_usd;
  if (log?.cost_settled === true) return Number(stored) || 0;
  if (stored != null && stored !== '' && Number(stored) > 0) return Number(stored) || 0;
  const sec = Number(log?.duration_sec) || 0;
  if (!(sec > 0) || typeof mbCallEuros !== 'function') return 0;
  return Number(mbCallEuros(log.phone, sec, rates)) || 0;
}

function repCreditShare(pct) {
  const width = Math.max(0, Math.min(100, Math.round(pct)));
  return `<div class="rep-share" title="${width}%"><span style="width:${width}%"></span></div>`;
}

async function repCreditExtra(logs, range) {
  const firmQ = range.fid ? `id=eq.${range.fid}&` : '';
  const firms = (await sb(`firms?${firmQ}select=id,name,settings:settings_public,currency&limit=200`).catch(() => [])) || [];
  const byFirm = {};
  firms.forEach((firm) => { byFirm[firm.id] = firm; });
  const queues = {};
  const prefixes = {};
  let calls = 0;
  let sec = 0;
  let money = 0;
  let currency = 'EUR';
  const currencies = new Set();
  (logs || []).forEach((log) => {
    const talk = Number(log.duration_sec) || 0;
    calls += 1;
    sec += talk;
    const firm = byFirm[log.firm_id] || {};
    const cur = typeof normalizeCurrency === 'function' ? normalizeCurrency(firm.currency) : (firm.currency || 'EUR');
    currency = cur;
    const rates = firm.settings?.billing?.rates || [];
    const rate = typeof statsMatchRate === 'function' ? statsMatchRate(log.phone, rates) : null;
    const cost = repCallCost(log, rates);
    if (rate) currencies.add(cur);
    money += cost;
    const qid = log.campaign_id || '—';
    if (!queues[qid]) queues[qid] = { name: log.campaigns?.name || '—', calls: 0, sec: 0, money: 0, cur };
    queues[qid].calls += 1;
    queues[qid].sec += talk;
    queues[qid].money += cost;
    if (rate) {
      const pid = `${rate.prefix}|${rate.name || ''}|${rate.price}|${cur}`;
      if (!prefixes[pid]) prefixes[pid] = { prefix: rate.prefix || '—', name: rate.name || rate.prefix || '—', price: Number(rate.price) || 0, calls: 0, sec: 0, money: 0, cur };
      prefixes[pid].calls += 1;
      prefixes[pid].sec += talk;
      prefixes[pid].money += cost;
    }
  });
  const queueList = Object.values(queues).sort((a, b) => b.sec - a.sec || b.calls - a.calls);
  const prefixList = Object.values(prefixes).sort((a, b) => b.money - a.money || b.sec - a.sec);
  const top = queueList[0];
  const maxSec = Math.max(1, ...queueList.map((row) => row.sec));
  const kpis = `<div class="rep-credit-kpis">
<div class="rep-kpi is-a"><span>${statsEsc(t('rep.credit_sum'))}</span><b>${statsEsc(prefixList.length ? repMoney(money, currency) : '—')}</b><small>${statsEsc(t('stats.cost_title'))}</small></div>
<div class="rep-kpi is-b"><span>${statsEsc(t('rep.credit_talk_kpi'))}</span><b>${statsEsc(statsHms(sec))}</b><small>${sec} ${statsEsc(t('rep.credit_sec'))}</small></div>
<div class="rep-kpi is-c"><span>${statsEsc(t('rep.credit_calls'))}</span><b>${calls}</b></div>
<div class="rep-kpi is-d"><span>${statsEsc(t('rep.credit_topq'))}</span><b>${statsEsc(top?.name || '—')}</b><small>${top ? statsEsc(statsHms(top.sec)) : ''}</small></div>
</div>`;
  const chartRows = queueList.slice(0, 12);
  const clipName = (name) => {
    const text = String(name || '—');
    return text.length > 28 ? `${text.slice(0, 26)}…` : text;
  };
  window._repCreditSpec = chartRows.length ? {
    labels: chartRows.map((row) => clipName(row.name)),
    full: chartRows.map((row) => row.name || '—'),
    data: chartRows.map((row) => row.sec),
  } : null;
  const chart = chartRows.length
    ? `<div class="rep-hour-canvas rep-credit-canvas"><canvas id="rep-credit-chart"></canvas></div>`
    : `<div class="firm-none">${statsEsc(t('stats.none'))}</div>`;
  const queueRows = queueList.map((row) => `<tr><td class="rep-clip" title="${statsEsc(row.name)}">${statsEsc(row.name)}</td><td>${row.calls}</td><td>${statsEsc(statsHms(row.sec))}</td><td>${row.sec}</td><td>${repCreditShare(row.sec / maxSec * 100)}${statsEsc(prefixList.length ? repMoney(row.money, row.cur) : '—')}</td></tr>`);
  if (queueList.length) {
    queueRows.push(`<tr class="rep-credit-total"><td>${statsEsc(t('rep.total'))}</td><td>${calls}</td><td>${statsEsc(statsHms(sec))}</td><td>${sec}</td><td>${statsEsc(prefixList.length ? repMoney(money, currency) : '—')}</td></tr>`);
  }
  const prefixRows = prefixList.map((row) => {
    const rate = `${repRateText(row.price, row.cur)}/dk`;
    return `<tr><td>${statsEsc(row.prefix)}</td><td>${statsEsc(row.name)}</td><td>${statsEsc(rate)}</td><td>${row.calls}</td><td>${statsEsc(statsHms(row.sec))}</td><td>${row.sec}</td><td>${statsEsc(repMoney(row.money, row.cur))}</td></tr>`;
  });
  const prefixBody = prefixRows.length
    ? repTable([t('stats.col.prefix'), t('stats.col.dest'), t('rep.credit_rate'), t('rep.credit_calls'), t('stats.col.time'), t('rep.credit_sec'), t('stats.col.cost')], prefixRows)
    : `<div class="firm-none">${statsEsc(t('stats.cost_empty'))}</div>`;
  let ledgerRows = [];
  const ledgerQ = range.fid ? `&firm_id=eq.${range.fid}` : '';
  const ledger = (await mbFetchAll(`wallet_ledger?select=id,entry_type,amount,currency${ledgerQ}&created_at=gte.${range.gte}&created_at=lte.${range.lte}&order=created_at.desc,id.asc`).catch(() => [])) || [];
  const ledgerBag = {};
  ledger.forEach((row) => {
    const key = `${row.entry_type || 'adjustment'}|${row.currency || ''}`;
    if (!ledgerBag[key]) ledgerBag[key] = { key: row.entry_type || 'adjustment', amount: 0, currency: row.currency };
    ledgerBag[key].amount += Number(row.amount) || 0;
  });
  ledgerRows = Object.values(ledgerBag).map((line) => {
    const label = typeof firmLedgerLabel === 'function' ? firmLedgerLabel({ kind: 'ledger', entry_type: line.key }) : line.key;
    return `<tr><td>${statsEsc(label)}</td><td>${statsEsc(repMoney(line.amount, line.currency))}</td></tr>`;
  });
  return [
    kpis,
    repCard(t('rep.credit_by_queue'), `${chart}${repTable([t('rep.queue'), t('rep.credit_calls'), t('stats.col.time'), t('rep.credit_sec'), t('stats.col.cost')], queueRows)}`),
    repCard(t('stats.cost_title'), prefixBody, t('stats.cost_hint')),
    repCard(t('rep.credit_real'), repTable([t('stats.col.result'), t('stats.col.cost')], ledgerRows), t('rep.credit_real_hint')),
  ].join('');
}

function repMountGroupChart() {
  if (window._repGroupChart) {
    try { window._repGroupChart.destroy(); } catch (_) {}
    window._repGroupChart = null;
  }
  const spec = window._repGroupSpec;
  window._repGroupSpec = null;
  const canvas = document.getElementById('rep-group-chart');
  if (!spec || !canvas || typeof Chart === 'undefined') return;
  const text = typeof _dashCssVar === 'function' ? _dashCssVar('--text-2', '#64748b') : '#64748b';
  const grid = typeof _dashCssVar === 'function' ? _dashCssVar('--border', '#e2e8f0') : '#e2e8f0';
  const colors = spec.labels.map((_, i) => REP_BAR_COLORS[i % REP_BAR_COLORS.length]);
  window._repGroupChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: spec.labels,
      datasets: [{
        label: t('rep.calls_n'),
        data: spec.data,
        backgroundColor: colors,
        borderRadius: 8,
        borderSkipped: false,
        maxBarThickness: 28,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 800, easing: 'easeOutQuart' },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0f172a',
          displayColors: false,
          callbacks: {
            label(ctx) {
              const i = ctx.dataIndex;
              return `${ctx.parsed.x || 0} · ${statsHms(spec.talk?.[i] || 0)} · ${t('rep.sale_n')} ${spec.sale?.[i] || 0}`;
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          title: { display: true, text: t('rep.calls_n'), color: text, font: { size: 11 } },
          grid: { color: grid },
          ticks: { color: text, precision: 0 },
        },
        y: { grid: { display: false }, ticks: { color: text, font: { size: 12 } } },
      },
    },
  });
}

function repMountCreditChart() {
  if (window._repCreditChart) {
    try { window._repCreditChart.destroy(); } catch (_) {}
    window._repCreditChart = null;
  }
  const spec = window._repCreditSpec;
  window._repCreditSpec = null;
  const canvas = document.getElementById('rep-credit-chart');
  if (!spec || !canvas || typeof Chart === 'undefined') return;
  const text = typeof _dashCssVar === 'function' ? _dashCssVar('--text-2', '#64748b') : '#64748b';
  const grid = typeof _dashCssVar === 'function' ? _dashCssVar('--border', '#e2e8f0') : '#e2e8f0';
  const colors = spec.labels.map((_, i) => REP_BAR_COLORS[i % REP_BAR_COLORS.length]);
  window._repCreditChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: spec.labels,
      datasets: [{
        label: t('rep.credit_sec'),
        data: spec.data,
        backgroundColor: colors,
        borderRadius: 8,
        borderSkipped: false,
        maxBarThickness: 28,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 800, easing: 'easeOutQuart' },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0f172a',
          displayColors: false,
          callbacks: {
            title(items) { return spec.full?.[items?.[0]?.dataIndex] || items?.[0]?.label || ''; },
            label(ctx) { return statsHms(ctx.parsed.x || 0); },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          title: { display: true, text: t('rep.credit_sec'), color: text, font: { size: 11 } },
          grid: { color: grid },
          ticks: { color: text, precision: 0 },
        },
        y: {
          grid: { display: false },
          ticks: {
            color: text,
            font: { size: 11 },
            callback(value) { return this.getLabelForValue(value); },
          },
        },
      },
    },
  });
}

function repLiveClock(iso) {
  const at = new Date(iso || '').getTime();
  if (!Number.isFinite(at)) return '—';
  const sec = Math.max(0, Math.floor((Date.now() - at) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function repLiveCard(row, camp) {
  const st = String(row.status);
  const ringing = st === 'calling';
  const wrap = st === 'wrapping';
  const tone = ringing
    ? 'background:#fef3c7;color:#92400e;border-color:#f59e0b'
    : wrap
      ? 'background:#e0f7fa;color:#0e7490;border-color:#00bcd4'
      : 'background:#dcfce7;color:#166534;border-color:#16a34a';
  const toneClass = ringing ? 'is-ring' : wrap ? 'is-wrap' : 'is-open';
  const state = ringing ? t('rep.live.ring') : wrap ? t('rep.live.wrap') : t('rep.live.open');
  const who = statsEsc(row.agent_name || '—');
  const phone = statsEsc(row.current_contact_phone || '—');
  const name = statsEsc(row.current_contact_name || '—');
  const campName = statsEsc(camp || '—');
  const dur = statsEsc(repLiveClock(row.call_started_at || row.call_start || row.updated_at));
  return `<article class="rep-live-card ${toneClass}" style="display:grid;grid-template-columns:1.1fr .8fr 1fr 1fr .6fr;gap:8px;align-items:center;padding:10px 12px;border-radius:10px;border:1px solid;${tone}">
<div style="font-weight:800;">${who}</div>
<div style="font-weight:800;">${statsEsc(state)}</div>
<div style="font-family:var(--font);font-weight:800;letter-spacing:.02em;">${phone}</div>
<div>${name}</div>
<div style="display:flex;justify-content:space-between;gap:8px;"><span>${campName}</span><span>${dur}</span></div>
</article>`;
}

function repStallWhen(iso) {
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return '';
  try {
    return dt.toLocaleString('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch (e) {
    return dt.toISOString().slice(0, 16);
  }
}

function repStallKind(kind) {
  const key = `rep.stall.kind.${kind}`;
  const label = typeof t === 'function' ? t(key) : key;
  return label === key ? String(kind || '') : label;
}

const REP_STALL_GROUPS = {
  dial: ['dial_idle', 'pool_slow', 'pool_fail', 'pool_db'],
  db: ['db_slow', 'db_busy', 'cron_fail', 'api_slow', 'api_fail'],
  pbx: ['pbx_down', 'pbx_slow'],
  page: ['page_gap', 'page_crash'],
  line: ['line_down', 'line_fail', 'ice_timeout', 'invite_busy'],
};

function repStallGroup(kind) {
  return Object.keys(REP_STALL_GROUPS).find((key) => REP_STALL_GROUPS[key].includes(kind)) || 'db';
}

function repStallLocalInput(ms) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

function repStallPreset(key) {
  const now = Date.now();
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const presets = {
    h1: [now - 3600000, now],
    h6: [now - 6 * 3600000, now],
    today: [day.getTime(), now],
    yesterday: [day.getTime() - 86400000, day.getTime()],
    d7: [now - 7 * 86400000, now],
  };
  const [from, to] = presets[key] || presets.today;
  window._repStall = { ...(window._repStall || {}), preset: key, from, to };
  repPaintStalls();
}

function repStallApply() {
  const from = Date.parse(document.getElementById('rep-stall-from')?.value || '');
  const to = Date.parse(document.getElementById('rep-stall-to')?.value || '');
  const group = document.getElementById('rep-stall-group')?.value || '';
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    if (typeof toast === 'function') toast(t('rep.stall.bad_range'), 'warn');
    return;
  }
  window._repStall = { ...(window._repStall || {}), preset: '', from, to, group };
  repPaintStalls();
}

function repStallTick(iso, bucket) {
  const dt = new Date(iso);
  const opts = bucket >= 3600
    ? { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' };
  try { return dt.toLocaleString('tr-TR', opts); } catch (e) { return iso.slice(11, 16); }
}

function repMountStallChart(pack, events) {
  if (window._repStallChart) {
    try { window._repStallChart.destroy(); } catch (_) {}
    window._repStallChart = null;
  }
  const canvas = document.getElementById('rep-stall-chart');
  if (!canvas) return;
  if (typeof Chart === 'undefined') {
    setTimeout(() => { if (document.getElementById('rep-stall-chart') === canvas) repMountStallChart(pack, events); }, 600);
    return;
  }
  const series = Array.isArray(pack?.series) ? pack.series : [];
  const bucket = Number(pack?.bucket) || 60;
  const evCount = new Map();
  events.forEach((ev) => {
    const at = Math.floor(Date.parse(ev.t) / 1000 / bucket) * bucket * 1000;
    evCount.set(at, (evCount.get(at) || 0) + 1);
  });
  const labels = series.map((row) => repStallTick(row.t, bucket));
  const keyOf = (row) => Math.floor(Date.parse(row.t) / 1000 / bucket) * bucket * 1000;
  const text = typeof _dashCssVar === 'function' ? _dashCssVar('--text-2', '#64748b') : '#64748b';
  const grid = typeof _dashCssVar === 'function' ? _dashCssVar('--border', '#e2e8f0') : '#e2e8f0';
  const line = (label, color, data, extra) => ({
    type: 'line', label, data, borderColor: color, backgroundColor: color,
    borderWidth: 2, pointRadius: 0, tension: 0.25, spanGaps: false, yAxisID: 'y', ...(extra || {}),
  });
  window._repStallChart = new Chart(canvas, {
    data: {
      labels,
      datasets: [
        line(t('rep.stall.s_legs'), '#16a34a', series.map((row) => row.legs)),
        line(t('rep.stall.s_talks'), '#7c3aed', series.map((row) => row.talks)),
        line(t('rep.stall.s_ready'), '#2563eb', series.map((row) => (row.ready == null ? null : row.ready)), { borderDash: [5, 4] }),
        {
          type: 'bar', label: t('rep.stall.s_events'), yAxisID: 'y1',
          data: series.map((row) => evCount.get(keyOf(row)) || 0),
          backgroundColor: 'rgba(220,38,38,.55)', borderRadius: 3, maxBarThickness: 14,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: text, boxWidth: 12, font: { size: 11 } } },
        tooltip: { backgroundColor: '#0f172a' },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: text, maxTicksLimit: 14, autoSkip: true, font: { size: 11 } } },
        y: { beginAtZero: true, grid: { color: grid }, ticks: { color: text, precision: 0 } },
        y1: { beginAtZero: true, position: 'right', grid: { display: false }, ticks: { color: '#dc2626', precision: 0 } },
      },
    },
  });
}

async function repPaintStalls() {
  const host = document.getElementById('stats-extra');
  if (!host || window._statsReport !== 'stall') return;
  if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) {
    host.innerHTML = `<div class="card"><div class="firm-none">${statsEsc(t('nav.no_perm'))}</div></div>`;
    return;
  }
  if (!window._repStall) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    window._repStall = { preset: 'today', from: day.getTime(), to: Date.now(), group: '' };
  }
  const state = window._repStall;
  if (state.preset && state.preset !== 'yesterday') state.to = Date.now();
  const firmId = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '') || null;
  const pack = await sb('rpc/mb_ops_timeline', {
    method: 'POST',
    timeoutMs: 20000,
    body: JSON.stringify({
      p_from: new Date(state.from).toISOString(),
      p_to: new Date(state.to).toISOString(),
      p_firm: firmId,
    }),
  }).catch((e) => ({ error: e?.message || 'error' }));
  if (window._statsReport !== 'stall') return;
  const allEvents = Array.isArray(pack?.events) ? pack.events : [];
  const events = state.group ? allEvents.filter((ev) => repStallGroup(ev.kind) === state.group) : allEvents;
  const counts = {};
  allEvents.forEach((ev) => { const g = repStallGroup(ev.kind); counts[g] = (counts[g] || 0) + 1; });
  const presetBtn = (key) => `<button type="button" class="btn btn-sm${state.preset === key ? ' btn-primary' : ''}" onclick="repStallPreset('${key}')">${statsEsc(t(`rep.stall.p_${key}`))}</button>`;
  const groupOpt = (key) => `<option value="${key}"${state.group === key ? ' selected' : ''}>${statsEsc(t(`rep.stall.g_${key}`))}${counts[key] ? ` (${counts[key]})` : ''}</option>`;
  const filters = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;">
    ${['h1', 'h6', 'today', 'yesterday', 'd7'].map(presetBtn).join('')}
    <span style="flex:0 0 8px;"></span>
    <input type="datetime-local" class="form-input" id="rep-stall-from" style="width:auto;" value="${repStallLocalInput(state.from)}">
    <span style="color:var(--text-3);">–</span>
    <input type="datetime-local" class="form-input" id="rep-stall-to" style="width:auto;" value="${repStallLocalInput(state.to)}">
    <select class="form-input" id="rep-stall-group" style="width:auto;">
      <option value="">${statsEsc(t('rep.stall.g_all'))} (${allEvents.length})</option>
      ${Object.keys(REP_STALL_GROUPS).map(groupOpt).join('')}
    </select>
    <button type="button" class="btn btn-sm btn-primary" onclick="repStallApply()">${statsEsc(t('rep.stall.apply'))}</button>
  </div>`;
  const head = `<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:10px;flex-wrap:wrap;"><div class="card-title" style="margin:0;">${statsEsc(t('nav.rep_stall'))}</div><div style="font-size:12px;color:var(--text-3);">${statsEsc(t('rep.stall.hint'))}</div></div>`;
  if (pack?.error) {
    host.innerHTML = `<div id="mb-autotest-host"></div><div class="card">${head}${filters}<div class="firm-none">${statsEsc(t('ui.error_prefix') + pack.error)}</div></div>`;
    if (typeof mbAutoTestMount === 'function') void mbAutoTestMount();
    return;
  }
  const tableHead = `<tr><th>${statsEsc(t('rep.stall.when'))}</th><th>${statsEsc(t('rep.stall.who'))}</th><th>${statsEsc(t('rep.stall.kind'))}</th><th>${statsEsc(t('rep.stall.ms'))}</th><th>${statsEsc(t('rep.stall.detail'))}</th></tr>`;
  const body = events.length
    ? events.map((row) => {
      const who = [row.who, row.firm].filter(Boolean).join(' · ') || '—';
      const ms = Number.isFinite(Number(row.ms)) && row.ms != null
        ? (Number(row.ms) >= 60000 ? `${Math.round(Number(row.ms) / 60000)} dk` : `${row.ms} ms`)
        : '—';
      return `<tr><td>${statsEsc(repStallWhen(row.t))}</td><td>${statsEsc(who)}</td><td>${statsEsc(repStallKind(row.kind))}</td><td>${statsEsc(ms)}</td><td>${statsEsc(row.detail || '')}</td></tr>`;
    }).join('')
    : `<tr><td colspan="5">${statsEsc(t('rep.stall.empty'))}</td></tr>`;
  host.innerHTML = `<div id="mb-autotest-host"></div><div class="card">${head}${filters}
    <div style="position:relative;height:300px;margin-bottom:14px;"><canvas id="rep-stall-chart"></canvas></div>
    <div style="font-size:12px;color:var(--text-3);margin-bottom:8px;">${statsEsc(t('rep.stall.chart_hint'))}</div>
    <div class="tbl-wrap"><table><thead>${tableHead}</thead><tbody>${body}</tbody></table></div>
  </div>`;
  repMountStallChart(pack, events);
  if (typeof mbAutoTestMount === 'function') void mbAutoTestMount();
}

try {
  window.repStallPreset = repStallPreset;
  window.repStallApply = repStallApply;
} catch (_) {}

async function repPaintLive() {
  const host = document.getElementById('stats-extra');
  if (!host || window._statsReport !== 'live') return;
  const range = typeof statsCurrentRange === 'function' ? statsCurrentRange() : {};
  const firmQ = range.fid ? `&firm_id=eq.${range.fid}` : ((typeof getFirmFilter === 'function' ? getFirmFilter('&') : '') || '');
  const since = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  const [rows, camps, ringing] = await Promise.all([
    sb(`agent_sessions?select=agent_id,agent_name,status,campaign_id,queue_id,current_contact_name,current_contact_phone,call_started_at,call_start,last_seen,updated_at,login_at&status=in.(calling,on_call,wrapping)&order=agent_name.asc${firmQ}&limit=200`).catch(() => []),
    sb(`campaigns?select=id,name${firmQ}&limit=200`).catch(() => []),
    sb(`contacts?select=id,first_name,last_name,phone,campaign_id,locked_by,last_called_at&status=eq.calling&last_called_at=gte.${encodeURIComponent(since)}${firmQ}&order=last_called_at.desc&limit=200`).catch(() => []),
  ]);
  const maxAge = typeof mbLiveSeenMs === 'function' ? mbLiveSeenMs() : 90000;
  const names = {};
  (camps || []).forEach((c) => { if (c?.id) names[c.id] = c.name || ''; });
  const agents = {};
  (rows || []).forEach((row) => { if (row?.agent_id) agents[row.agent_id] = row.agent_name || ''; });
  const missing = [...new Set((ringing || []).map((c) => c.locked_by).filter((id) => id && !agents[id]))];
  if (missing.length) {
    const people = await sb(`users?select=id,name&id=in.(${missing.join(',')})`).catch(() => []);
    (people || []).forEach((u) => { if (u?.id) agents[u.id] = u.name || ''; });
  }
  const openPhones = new Set((rows || []).filter((row) => row.status === 'on_call').map((row) => String(row.current_contact_phone || '').replace(/\D/g, '')).filter(Boolean));
  const dialing = (ringing || []).map((c) => {
    const phone = String(c.phone || '');
    const digits = phone.replace(/\D/g, '');
    const open = digits && openPhones.has(digits);
    return {
      status: open ? 'on_call' : 'calling',
      agent_name: agents[c.locked_by] || '—',
      current_contact_phone: phone,
      current_contact_name: [c.first_name, c.last_name].filter(Boolean).join(' '),
      campaign_id: c.campaign_id,
      last_called_at: c.last_called_at,
    };
  });
  const seen = new Set(dialing.map((row) => String(row.current_contact_phone || '').replace(/\D/g, '')).filter(Boolean));
  const sessions = (rows || []).filter((row) => {
    const st = String(row?.status || '');
    if (st !== 'on_call' && st !== 'wrapping') return false;
    const at = new Date(row.last_seen || row.updated_at || 0).getTime();
    if (!Number.isFinite(at) || Date.now() - at > maxAge) return false;
    const digits = String(row.current_contact_phone || '').replace(/\D/g, '');
    return !digits || !seen.has(digits);
  }).map((row) => ({ ...row, last_called_at: row.call_started_at || row.call_start }));
  const live = dialing.concat(sessions).sort((a, b) => {
    const rank = (status) => (status === 'calling' ? 0 : status === 'on_call' ? 1 : 2);
    if (a.status !== b.status) return rank(a.status) - rank(b.status);
    return String(a.agent_name || '').localeCompare(String(b.agent_name || ''), 'tr');
  });
  const head = `<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:10px;"><div class="card-title" style="margin:0;">${statsEsc(t('nav.rep_live'))}</div><div style="font-size:12px;color:var(--text-3);">${statsEsc(t('rep.live.hint'))}</div></div>`
    + `<div style="display:grid;grid-template-columns:1.1fr .8fr 1fr 1fr .6fr;gap:8px;padding:0 12px 6px;font-size:11px;color:var(--text-3);font-weight:700;"><span>${statsEsc(t('rep.live.who'))}</span><span>${statsEsc(t('rep.live.state'))}</span><span>${statsEsc(t('rep.live.phone'))}</span><span>${statsEsc(t('rep.live.customer'))}</span><span>${statsEsc(t('rep.live.camp'))}</span></div>`;
  const body = live.length
    ? live.map((row) => repLiveCard({ ...row, call_started_at: row.last_called_at || row.call_started_at }, names[row.campaign_id])).join('')
    : `<div class="firm-none">${statsEsc(t('rep.live.empty'))}</div>`;
  host.innerHTML = `<div class="card">${head}<div style="display:flex;flex-direction:column;gap:8px;">${body}</div></div>`;
}
