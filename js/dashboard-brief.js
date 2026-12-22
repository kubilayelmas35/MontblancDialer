// Özetin rol bazlı üst blokları: hedef, kampanya, sıra, sonuç, sıradaki iş.
function mbDashRole() {
  const role = currentUser?.role || '';
  if (role === 'super_admin') return 'super';
  if (role === 'admin' || role === 'firm_admin') return 'firm';
  if (role === 'qc') return 'qc';
  if (role === 'field_agent') return 'field';
  return 'agent';
}

function mbDashTr(tr, de) {
  return (typeof currentLang !== 'undefined' && currentLang === 'de') ? de : tr;
}

function mbDashEsc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function mbDashCard(title, body, extra, bodyId, key) {
  const id = bodyId ? ` id="${bodyId}"` : '';
  const safeKey = /^[a-z0-9-]{1,24}$/.test(String(key || '')) ? String(key) : '';
  const wide = !!(extra && String(extra).includes('dash-span'));
  const attr = `${safeKey ? ` data-dash-card="${safeKey}"` : ''}${wide ? ' data-dash-wide="1"' : ''}`;
  const handle = safeKey
    ? `<button type="button" class="dash-card-handle" draggable="true" title="${mbDashEsc(mbDashTr('Kutuyu taşı', 'Karte verschieben'))}" aria-label="${mbDashEsc(mbDashTr('Kutuyu taşı', 'Karte verschieben'))}"><i class="ph ph-dots-six-vertical" aria-hidden="true"></i></button>`
    : '';
  return `<div class="card dash-brief-card${extra ? ` ${extra}` : ''}"${attr}><div class="card-title">${handle}<span>${title}</span></div><div class="dash-brief-body"${id}>${body}</div></div>`;
}

function mbDashClip(value, max) {
  const text = String(value || '—');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

async function mbDashCount(path) {
  try {
    const headers = typeof mbAuthHeaders === 'function' ? mbAuthHeaders({ Prefer: 'count=exact', Range: '0-0' }) : {};
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) return null;
    try { await res.text(); } catch (e) {}
    const n = Number((res.headers.get('content-range') || '').split('/')[1]);
    return Number.isFinite(n) ? n : null;
  } catch (e) {
    return null;
  }
}

function mbDashOutcomeKey(log) {
  if (log?.amd_result === 'machine' || log?.outcome === 'voicemail') return 'machine';
  if (log?.outcome === 'appointment' || log?.outcome === 'appointment_done') return 'appointment';
  if (log?.outcome === 'callback' || log?.outcome === 'callback_requested') return 'callback';
  if (log?.outcome === 'negative') return 'negative';
  if (log?.outcome === 'no_answer') return 'no_answer';
  return 'other';
}

function mbDashGoalNums() {
  const daily = parseInt(localStorage.getItem('mb_daily_goal') || '5', 10) || 5;
  const weekly = parseInt(localStorage.getItem('mb_weekly_goal') || '25', 10) || 25;
  const monthly = parseInt(localStorage.getItem('mb_monthly_goal') || '100', 10) || 100;
  return { daily, weekly, monthly };
}

function mbDashPrevBounds(from, to) {
  if (typeof mbShiftDate !== 'function') return null;
  const days = typeof _eachDayInRange === 'function' ? _eachDayInRange(from, to).length : 0;
  if (!days || days > 120) return null;
  const prevTo = mbShiftDate(from, -1);
  const prevFrom = mbShiftDate(prevTo, -(days - 1));
  return { from: prevFrom, to: prevTo };
}

function mbDashPaintDelta(id, now, prev, unit) {
  const el = document.getElementById(id);
  if (!el) return;
  if (prev == null) {
    el.textContent = '';
    el.className = 'stat-delta';
    return;
  }
  const diff = Math.round(now - prev);
  el.className = 'stat-delta ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat');
  const sign = diff > 0 ? '+' : '';
  el.textContent = `${sign}${diff}${unit || ''} ${mbDashTr('önceki döneme göre', 'zur Vorperiode')}`;
}

function mbDashScopeLine(role) {
  if (role === 'super') {
    const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
    if (!fid) return mbDashTr('Tüm firmalar', 'Alle Firmen');
    const firm = (typeof _allFirms !== 'undefined' ? _allFirms : []).find((f) => f.id === fid);
    return firm?.name || mbDashTr('Seçili firma', 'Gewählte Firma');
  }
  if (role === 'firm') return mbDashTr('Kendi firman', 'Eigene Firma');
  if (role === 'qc') return mbDashTr('Firmanın kalite kontrol kuyruğu', 'QC-Warteschlange der Firma');
  if (role === 'field') return mbDashTr('Sana atanan saha görevleri', 'Ihnen zugewiesene Außentermine');
  return mbDashTr('Kendi aramaların', 'Eigene Anrufe');
}

function mbDashRing(label, value, target, color) {
  const pct = target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return `<div class="dash-ring" style="--p:${pct};--c:${color}"><div class="dash-ring-face"><span><b>${pct}%</b><small>${value} / ${target}</small></span></div><em>${label}</em></div>`;
}

function mbDashOutcomeHtml(logs) {
  const keys = [
    ['appointment', mbDashTr('Randevu', 'Termin'), '#34d399'],
    ['negative', mbDashTr('Olumsuz', 'Negativ'), '#f87171'],
    ['no_answer', mbDashTr('Cevap yok', 'Keine Antwort'), '#94a3b8'],
    ['callback', mbDashTr('Geri ara', 'Rückruf'), '#38bdf8'],
  ];
  if (mbDashRole() !== 'agent') keys.push(['machine', mbDashTr('Telesekreter', 'Mailbox'), '#fbbf24']);
  const pack = window._dashCallPack;
  const counts = {};
  if (pack && pack.n != null) {
    counts.appointment = Number(pack.termin) || 0;
    counts.negative = Number(pack.negative) || 0;
    counts.no_answer = Number(pack.no_answer) || 0;
    counts.callback = Number(pack.callback) || 0;
    counts.machine = Number(pack.machine) || 0;
  } else {
    (logs || []).forEach((log) => {
      const key = mbDashOutcomeKey(log);
      counts[key] = (counts[key] || 0) + (log && log.n != null ? Number(log.n) || 0 : 1);
    });
  }
  const parts = keys.map(([key, label, color]) => ({ label, color, n: counts[key] || 0 }));
  const total = parts.reduce((sum, part) => sum + part.n, 0);
  let cursor = 0;
  const stops = total
    ? parts.filter((part) => part.n).map((part) => {
      const start = cursor;
      cursor += (part.n / total) * 100;
      return `${part.color} ${start.toFixed(2)}% ${cursor.toFixed(2)}%`;
    }).join(',')
    : '#e2e8f0 0% 100%';
  const legend = parts.map((part) => `<li><i style="background:${part.color}"></i><span>${part.label}</span><b>${part.n}</b></li>`).join('');
  return `<div class="dash-donut-wrap"><div class="dash-donut" style="background:conic-gradient(${stops})"><span>${total}</span></div><ul class="dash-legend">${legend}</ul></div>`;
}

function mbDashWhen(value) {
  if (!value) return '—';
  if (typeof mbFormatWall === 'function') {
    return mbFormatWall(value, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  return '—';
}

async function mbDashGoalsData(ff, agentQ, role) {
  const goals = mbDashGoalNums();
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const weekFrom = typeof mbShiftDate === 'function' ? mbShiftDate(today, -6) : today;
  const monthFrom = `${today.slice(0, 8)}01`;
  const countAppt = async (from, to) => {
    const gte = typeof mbInstantGte === 'function' ? mbInstantGte(from) : `${from}T00:00:00`;
    const lte = typeof mbInstantLte === 'function' ? mbInstantLte(to) : `${to}T23:59:59`;
    const shell = `&durum=not.in.(ai_sales,callback)${ff}${agentQ}`;
    const [booked, visits] = await Promise.all([
      mbDashCount(`appointments?select=id&kayit_tarihi=gte.${gte}&kayit_tarihi=lte.${lte}${shell}`),
      mbDashCount(`appointments?select=id&termin_tarih=gte.${gte}&termin_tarih=lte.${lte}${shell}`),
    ]);
    return Math.max(booked || 0, visits || 0);
  };
  const [peopleN, dayN, weekN, monthN] = await Promise.all([
    (role === 'super' || role === 'firm') ? mbDashCount(`users?select=id&role=eq.agent&is_active=eq.true${ff}`) : Promise.resolve(1),
    countAppt(today, today),
    countAppt(weekFrom, today),
    countAppt(monthFrom, today),
  ]);
  return { goals, people: Math.max(1, peopleN || 1), dayN: dayN || 0, weekN: weekN || 0, monthN: monthN || 0 };
}

function mbDashGoalsHtml(data) {
  const people = data?.people || 1;
  const goals = data?.goals || mbDashGoalNums();
  const who = people > 1 ? ` · ${people} ${mbDashTr('temsilci', 'Mitarbeiter')}` : '';
  return mbDashCard(
    mbDashTr('Randevu hedefi', 'Terminziel') + who,
    `<div class="dash-rings">${[
      mbDashRing(mbDashTr('Bugün', 'Heute'), data?.dayN || 0, goals.daily * people, '#38bdf8'),
      mbDashRing(mbDashTr('Bu hafta', 'Diese Woche'), data?.weekN || 0, goals.weekly * people, '#fb923c'),
      mbDashRing(mbDashTr('Bu ay', 'Dieser Monat'), data?.monthN || 0, goals.monthly * people, '#34d399'),
    ].join('')}</div>`,
    '',
    '',
    'goals'
  );
}

function mbDashOpenCamp(id) {
  window._mbOpenCampId = id;
  if (typeof navigate === 'function') navigate('campaigns');
}

function mbDashOpenAgent(id) {
  window._mbPerfAgent = id;
  if (typeof navigate === 'function') navigate('performance');
}

function mbDashOpenPage(page) {
  if (typeof navigate === 'function') navigate(page);
}

let _mbCampCountAt = 0;
let _mbCampCountFirm = '';
let _mbCampCount = null;
let _mbCampCountFlight = null;

async function mbCampCounts(firmId) {
  const selected = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  const fid = firmId || selected || currentUser?.firm_id || '';
  if (!fid) return null;
  const now = Date.now();
  if (_mbCampCount && _mbCampCountFirm === String(fid) && now - _mbCampCountAt < 90000) return _mbCampCount;
  if (_mbCampCountFlight && _mbCampCountFirm === String(fid)) return _mbCampCountFlight;
  _mbCampCountFirm = String(fid);
  _mbCampCountFlight = (async () => {
    try {
      const pull = () => sb('rpc/mb_camp_counts', {
        method: 'POST',
        body: JSON.stringify({ p_firm: fid }),
        timeoutMs: 6000,
      });
      let raw = await pull();
      let pack = raw && raw.camps ? raw : (Array.isArray(raw) ? raw[0] : null);
      if ((!pack || !Array.isArray(pack.camps)) && !_mbCampCount) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        raw = await pull();
        pack = raw && raw.camps ? raw : (Array.isArray(raw) ? raw[0] : null);
      }
      if (!pack || !Array.isArray(pack.camps)) return _mbCampCount;
      const data = { camps: pack.camps || [], queues: pack.queues || [] };
      _mbCampCount = data;
      _mbCampCountAt = Date.now();
      return data;
    } catch (e) {
      return _mbCampCount;
    } finally {
      _mbCampCountFlight = null;
    }
  })();
  return _mbCampCountFlight;
}

async function mbDashRemainMap(ids) {
  const map = {};
  if (!ids.length) return { map, ok: true };
  const pack = await mbCampCounts();
  if (!pack?.camps) return { map, ok: false };
  const byId = {};
  pack.camps.forEach((row) => { if (row?.id) byId[row.id] = Number(row.left) || 0; });
  ids.forEach((id) => { map[id] = byId[id] || 0; });
  return { map, ok: true };
}

function mbDashPaceSpeedMap(camps) {
  const speedOf = {};
  const add = (id, speed) => {
    const key = String(id || '');
    if (!/^[0-9a-f-]{36}$/i.test(key)) return;
    speedOf[key] = typeof mbClampDialSpeed === 'function' ? mbClampDialSpeed(speed) : Math.min(10, Math.max(1, parseInt(speed, 10) || 1));
  };
  (camps || []).forEach((camp) => add(camp?.id, camp?.dial_speed));
  if (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) {
    campaigns.forEach((camp) => {
      if (camp?.status && camp.status !== 'active') return;
      if (speedOf[camp.id] == null) add(camp.id, camp.dial_speed);
    });
  }
  try {
    document.querySelectorAll('select[data-dash-speed]').forEach((sel) => {
      const id = sel.getAttribute('data-dash-speed');
      if (id && document.activeElement !== sel) add(id, sel.value);
      else if (id && speedOf[id] == null) add(id, sel.value);
    });
  } catch (_) {}
  return speedOf;
}

function mbDashPaceTarget(camps, seats) {
  const speedOf = mbDashPaceSpeedMap(camps);
  const speeds = Object.values(speedOf);
  const fallback = speeds.length ? Math.max(...speeds.map((n) => Number(n) || 1)) : 1;
  let target = 0;
  (Array.isArray(seats) ? seats : []).forEach((seat) => {
    if (seat?.status !== 'ready' && seat?.status !== 'calling') return;
    const speed = speedOf[seat.campaign_id] || fallback;
    target += speed;
  });
  return target;
}

async function mbDashRefreshLines() {
  const ops = window._dashBriefSnap?.ops;
  if (!ops) return;
  const rows = window._dashLiveCache || window._tbLiveRows || [];
  const live = typeof mbWithLiveStatus === 'function' ? mbWithLiveStatus(rows) : rows;
  ops.liveSeats = live;
  ops.ready = live.filter((row) => row.status === 'ready').length;
  ops.onCall = live.filter((row) => row.status === 'on_call').length;
  // Hedef hat / hazır / hatta: canlı liste ile aynı tick — REST beklemeden boya.
  mbDashPaintPills(ops);
  const pack = window._mbLiveFloorPack;
  const fresh = window._mbLiveFloorAt && Date.now() - window._mbLiveFloorAt < 20000;
  let changed = false;
  if (fresh && pack && pack.ringing != null) {
    const next = Number(pack.ringing) || 0;
    if (ops.ringing !== next) { ops.ringing = next; changed = true; }
  } else if (ops.ids?.length) {
    const ringing = await mbDashLinesOut(ops.ids);
    if (ringing != null && ops.ringing !== ringing) { ops.ringing = ringing; changed = true; }
  }
  // Pool: cache varsa kullan; yoksa bir kez çek (sıkışık olsa bile pill boş kalmasın).
  const needPool = ops.pool == null || ops.pool === '';
  if (typeof mbCampCounts === 'function' && (needPool || !(typeof mbSbCongested === 'function' && mbSbCongested()))) {
    try {
      const counts = await mbCampCounts(ops.firmId || (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '') || currentUser?.firm_id);
      const text = typeof mbDashPoolText === 'function'
        ? mbDashPoolText(counts?.camps, ops)
        : null;
      if (text != null && ops.pool !== text) { ops.pool = text; changed = true; }
    } catch (_) {}
  }
  if (changed) mbDashPaintPills(ops);
}

async function mbDashWindowCount(path) {
  try {
    const rows = await sb(`${path}&limit=40`, { timeoutMs: 4000 });
    return Array.isArray(rows) ? rows.length : null;
  } catch (e) {
    return null;
  }
}

async function mbDashLinesOut(ids) {
  if (!ids.length || typeof sb !== 'function') return null;
  const camp = ids.map((id) => encodeURIComponent(id)).join(',');
  const sinceCall = encodeURIComponent(new Date(Date.now() - 45 * 1000).toISOString());
  return mbDashWindowCount(`contacts?select=id&status=eq.calling&campaign_id=in.(${camp})&last_called_at=gte.${sinceCall}`);
}

function mbDashActiveCampsFallback(ff) {
  const firm = String(ff || '').match(/firm_id=eq\.([0-9a-f-]{36})/i)?.[1] || '';
  const mem = (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) ? campaigns : [];
  return mem
    .filter((c) => c && c.status === 'active' && (!firm || String(c.firm_id) === firm))
    .map((c) => ({ id: c.id, name: c.name, dial_speed: c.dial_speed, firm_id: c.firm_id }))
    .filter((c) => c.id);
}

async function mbDashOps(ff) {
  const campQ = `campaigns?select=id,name,dial_speed,firm_id&status=eq.active${ff}&order=name.asc&limit=40`;
  let camps = await sb(campQ, { timeoutMs: 10000, urgent: true }).catch(() => null);
  if (!Array.isArray(camps) || (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(camps)) || !camps.length) {
    await new Promise((r) => setTimeout(r, 400));
    camps = await sb(campQ, { timeoutMs: 12000, urgent: true }).catch(() => null);
  }
  if (!Array.isArray(camps) || (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(camps)) || !camps.length) {
    camps = mbDashActiveCampsFallback(ff);
  }
  const [seatRows, firms] = await Promise.all([
    sb(`agent_sessions?select=agent_id,firm_id,status,campaign_id,last_seen,updated_at&status=in.(ready,calling,on_call)${ff}&limit=300`, { timeoutMs: 8000 }).catch(() => []),
    sb(`firms?select=id,name&limit=100`, { timeoutMs: 8000, optional: true }).catch(() => []),
  ]);
  const seats = (typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(seatRows)) ? [] : (seatRows || []);
  const list = Array.isArray(camps) ? camps : [];
  const liveCache = (typeof mbWithLiveStatus === 'function' ? mbWithLiveStatus(window._dashLiveCache || []) : (window._dashLiveCache || []));
  const liveSeats = seats.length
    ? (typeof mbWithLiveStatus === 'function' ? mbWithLiveStatus(seats) : seats)
    : liveCache.filter((row) => ['ready', 'calling', 'on_call'].includes(String(row?.status || '')));
  const readyLive = liveSeats.filter((row) => row.status === 'ready');
  const seatsByFirm = {};
  liveSeats.filter((row) => row.status === 'ready' || row.status === 'calling').forEach((row) => {
    const key = row.firm_id || '_';
    seatsByFirm[key] = (seatsByFirm[key] || 0) + 1;
  });
  const onCall = liveSeats.filter((row) => row.status === 'on_call').length;
  const ids = list.map((camp) => camp.id).filter(Boolean);
  const ringing = ids.length ? await mbDashLinesOut(ids) : 0;
  const shown = list.slice(0, 8);
  const firmName = {};
  (Array.isArray(firms) && !(typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(firms)) ? firms : []).forEach((firm) => {
    firmName[firm.id] = firm.name || '';
  });
  return {
    camps: shown.map((camp) => ({ ...camp, left: null })),
    ids,
    ready: readyLive.length,
    open: list.length,
    paceCamps: list,
    seatsByFirm,
    onCall,
    liveSeats,
    target: mbDashPaceTarget(list, liveSeats),
    ringing: ringing == null ? 0 : ringing,
    pool: null,
    abandon: null,
    firmName,
    ff,
    firmId: (typeof getActiveFirmId === 'function' ? getActiveFirmId() : '') || currentUser?.firm_id || '',
  };
}

function mbDashCampNameMap(ops) {
  const nameById = {};
  const add = (camp) => {
    if (!camp?.id) return;
    const nm = String(camp.name || '').trim();
    if (nm) nameById[camp.id] = nm;
  };
  (ops?.paceCamps || []).forEach(add);
  (ops?.camps || []).forEach(add);
  if (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) campaigns.forEach(add);
  if (window._dashLiveCamps && typeof window._dashLiveCamps === 'object') {
    Object.keys(window._dashLiveCamps).forEach((id) => {
      const nm = String(window._dashLiveCamps[id] || '').trim();
      if (nm && !nameById[id]) nameById[id] = nm;
    });
  }
  return nameById;
}

/** Açık kampanya kalanları: "56: 120  68: 40" — UUID/paused yok. */
function mbDashPoolText(countRows, ops) {
  const nameById = mbDashCampNameMap(ops);
  const allow = new Set((ops?.ids || []).map((id) => String(id)));
  const byLeft = {};
  (Array.isArray(countRows) ? countRows : []).forEach((row) => {
    if (!row?.id) return;
    byLeft[String(row.id)] = Number(row.left) || 0;
  });
  const ids = allow.size
    ? [...allow]
    : Object.keys(byLeft);
  const bits = [];
  ids.forEach((id) => {
    const n = Number(byLeft[id]) || 0;
    if (n <= 0) return;
    const label = nameById[id] || nameById[String(id)] || '';
    if (!label || /^[0-9a-f]{8}$/i.test(label)) return;
    bits.push({ label, n });
  });
  bits.sort((a, b) => a.label.localeCompare(b.label, 'tr', { numeric: true }));
  if (!bits.length) return allow.size ? '0' : null;
  return bits.map((row) => `${/^\d+$/.test(row.label) ? '#' : ''}${row.label} → ${row.n}`).join(' · ');
}

async function mbDashOpsSlow(ops) {
  if (!ops) return ops;
  if (!ops.ids?.length) {
    ops.pool = ops.pool || '0';
    ops.abandon = ops.abandon == null ? 0 : ops.abandon;
    return ops;
  }
  const remain = await mbDashRemainMap(ops.ids);
  (ops.camps || []).forEach((camp) => { camp.left = remain.map[camp.id] == null ? null : remain.map[camp.id]; });
  if (!remain.ok) {
    // Eski pool varsa koru; yoksa 0 yaz ki "—" kalmasın.
    if (ops.pool == null || ops.pool === '') ops.pool = '0';
  } else {
    const rows = (ops.ids || []).map((id) => ({ id, left: remain.map[id] }));
    ops.pool = mbDashPoolText(rows, ops) || '0';
  }
  const day = mbDashAlertDay();
  const from = encodeURIComponent(typeof mbInstantGte === 'function' ? mbInstantGte(day) : `${day}T00:00:00`);
  const to = encodeURIComponent(typeof mbInstantLte === 'function' ? mbInstantLte(day) : `${day}T23:59:59`);
  const firmQ = ops.ff || '';
  const abandon = await mbDashCount(
    `call_logs?select=id&outcome=eq.stuck&started_at=gte.${from}&started_at=lte.${to}${firmQ}`,
  );
  ops.abandon = abandon == null ? (ops.abandon == null ? 0 : ops.abandon) : abandon;
  return ops;
}

function mbDashFillRemain(ops) {
  const camps = ops?.camps || [];
  const maxLeft = Math.max(1, ...camps.map((camp) => Number(camp.left) || 0));
  document.querySelectorAll('#dash-camp-body .dash-camp').forEach((row, index) => {
    const camp = camps[index];
    if (!camp) return;
    const num = row.querySelector('b');
    if (num) num.textContent = camp.left == null ? '—' : String(camp.left);
    const bar = row.querySelector('.dash-meter i');
    if (bar) bar.style.width = `${camp.left == null ? 0 : Math.round((Number(camp.left) || 0) / maxLeft * 100)}%`;
  });
}

function mbDashPaintPills(ops) {
  const host = document.getElementById('dash-live-pace');
  if (!host || !ops) return;
  const seats = ops.liveSeats || window._dashLiveCache || window._tbLiveRows || [];
  const camps = ops.paceCamps || ops.camps || [];
  if (seats && camps) {
    ops.liveSeats = seats;
    ops.target = mbDashPaceTarget(camps, seats);
    ops.ready = (Array.isArray(seats) ? seats : []).filter((row) => row.status === 'ready').length;
    ops.onCall = (Array.isArray(seats) ? seats : []).filter((row) => row.status === 'on_call').length;
  }
  const shown = (value) => (value == null || value === '' ? '—' : value);
  const pill = (cls, label, value) => `<span class="dash-live-pill dash-live-pill--${cls}">${label}: <b>${shown(value)}</b></span>`;
  host.innerHTML = [
    pill('open', mbDashTr('Açık kampanya', 'Offene Kampagne'), ops.open),
    pill('ring', mbDashTr('Çalıyor', 'Klingelt'), ops.ringing),
    pill('target', mbDashTr('Hedef hat', 'Ziel-Leitungen'), ops.target),
    pill('wait', mbDashTr('Hatta', 'Im Gespräch'), ops.onCall),
    pill('pool', mbDashTr('Kalan numara', 'Offene Nummern'), ops.pool),
    pill('abandon', mbDashTr('Bağlanamadan kapanan', 'Ohne Verbindung beendet'), ops.abandon),
  ].join('');
  mbDashPaintLiveSpeeds(ops);
}

function mbDashAlertDay() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
}

function mbDashAlertOffKey() {
  const id = (typeof currentUser !== 'undefined' && currentUser?.id) ? currentUser.id : 'local';
  return `mb_dash_alert_off_${id}_${mbDashAlertDay()}`;
}

function mbDashAlertHidden() {
  try {
    const raw = JSON.parse(localStorage.getItem(mbDashAlertOffKey()) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch (e) {
    return new Set();
  }
}

function mbDashDismissAlert(key, el) {
  const safe = String(key || '');
  if (!/^[a-z0-9:-]{1,80}$/i.test(safe)) return;
  const hidden = mbDashAlertHidden();
  hidden.add(safe);
  try { localStorage.setItem(mbDashAlertOffKey(), JSON.stringify([...hidden])); } catch (e) {}
  const row = el?.closest?.('.dash-alert');
  const box = row?.parentElement;
  row?.remove();
  if (box && !box.querySelector('.dash-alert')) box.remove();
}

function mbDashAlertRow(key, html, click) {
  if (!/^[a-z0-9:-]{1,80}$/i.test(String(key || ''))) return '';
  if (mbDashAlertHidden().has(key)) return '';
  const go = click
    ? `<button type="button" class="dash-alert-go" onclick="${click}">${html}</button>`
    : `<div class="dash-alert-go">${html}</div>`;
  const label = mbDashEsc(mbDashTr('Kapat', 'Schließen'));
  return `<div class="dash-alert">${go}<button type="button" class="dash-alert-x" aria-label="${label}" title="${label}" onclick="mbDashDismissAlert('${key}', this)"><i class="ph ph-x" aria-hidden="true"></i></button></div>`;
}

function mbDashAlertBox(items) {
  const rows = (items || []).filter(Boolean);
  if (!rows.length) return '';
  return `<div class="dash-alerts">${rows.join('')}</div>`;
}

function mbDashBehindAlert(done, daily) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  if (!(hour >= 14 && daily > 0 && done < daily * 0.4)) return '';
  return mbDashAlertRow('behind', `${mbDashTr('Gün hedefinin gerisinde', 'Hinter dem Tagesziel')} · ${done} / ${daily}`);
}

function mbDashAlertHtml(ops, goals, todayAppts) {
  const items = [];
  const empty = (ops?.camps || []).filter((camp) => camp.left === 0);
  if (empty.length === 1) {
    const camp = empty[0];
    const firm = ops.firmName[camp.firm_id] ? ` · ${ops.firmName[camp.firm_id]}` : '';
    const text = `${mbDashEsc(mbDashClip(camp.name, 42))}${mbDashEsc(firm)}: ${mbDashTr('aranacak kalmadı', 'keine Kontakte mehr')}`;
    items.push(mbDashAlertRow(`empty:${camp.id}`, text, `mbDashOpenCamp('${camp.id}')`));
  } else if (empty.length > 1) {
    const names = empty.slice(0, 3).map((camp) => mbDashEsc(mbDashClip(camp.name, 24))).join(', ');
    const more = empty.length > 3 ? ` +${empty.length - 3}` : '';
    items.push(mbDashAlertRow('empty-more', `${empty.length} ${mbDashTr('kampanyada aranacak kalmadı', 'Kampagnen ohne Kontakte')}: ${names}${more}`, `mbDashOpenPage('campaigns')`));
  }
  if (ops.ready > 0 && ops.target === 0) {
    items.push(mbDashAlertRow('pace', mbDashTr('Hazır temsilci var, hedef hat 0', 'Mitarbeiter bereit, Ziel-Leitungen 0'), `mbDashOpenPage('campaigns')`));
  }
  items.push(mbDashBehindAlert(todayAppts, goals?.daily));
  return mbDashAlertBox(items);
}

function mbDashSpeedOptions(speed) {
  const current = mbClampDialSpeed(speed);
  return Array.from({ length: 10 }, (_, i) => {
    const n = i + 1;
    return `<option value="${n}"${n === current ? ' selected' : ''}>${n}</option>`;
  }).join('');
}

function mbDashSpeedSelect(id, speed) {
  return `<label class="dash-speed">${mbDashTr('hız', 'Tempo')}<select data-dash-speed="${id}" aria-label="${mbDashTr('Kampanya hızı', 'Kampagnentempo')}" onchange="mbDashSetSpeed('${id}', this.value)">${mbDashSpeedOptions(speed)}</select></label>`;
}

function mbDashPaintLiveSpeeds(ops) {
  const host = document.getElementById('dash-live-speeds');
  if (!host) return;
  const admin = typeof mbIsFirmAdmin === 'function' ? mbIsFirmAdmin() : (mbDashRole() === 'super' || mbDashRole() === 'firm');
  const camps = (ops?.paceCamps || ops?.camps || []).filter((camp) => /^[0-9a-f-]{36}$/i.test(String(camp?.id || '')));
  if (!admin || !camps.length) {
    host.hidden = true;
    host.innerHTML = '';
    delete host.dataset.sig;
    return;
  }
  if (host.contains(document.activeElement)) return;
  const sig = camps.map((camp) => `${camp.id}:${mbClampDialSpeed(camp.dial_speed)}`).join('|');
  if (host.dataset.sig === sig) return;
  host.dataset.sig = sig;
  host.hidden = false;
  const word = mbDashEsc(mbDashTr('Hız', 'Tempo'));
  const rows = camps.map((camp) => {
    const id = String(camp.id);
    const name = mbDashEsc(mbDashClip(camp.name || '—', 22));
    return `<label class="dash-live-speed">${name}<select data-dash-speed="${id}" aria-label="${name} ${word}" onchange="mbDashSetSpeed('${id}', this.value)">${mbDashSpeedOptions(camp.dial_speed)}</select></label>`;
  }).join('');
  host.innerHTML = `<span class="dash-live-speed-label">${word}</span>${rows}`;
}

async function mbDashSetSpeed(id, value) {
  const speed = mbClampDialSpeed(value);
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return;
  document.querySelectorAll(`select[data-dash-speed="${id}"]`).forEach((sel) => { sel.value = String(speed); });
  try {
    await sb(`campaigns?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ dial_speed: speed }) });
    if (typeof mbApplyDialSpeed === 'function') mbApplyDialSpeed(id, speed);
    else {
      const camp = (window._dashBriefSnap?.ops?.camps || []).find((row) => row.id === id);
      if (camp) camp.dial_speed = speed;
      if (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) {
        const row = campaigns.find((item) => item.id === id);
        if (row) row.dial_speed = speed;
      }
    }
    if (typeof mbDashPaintPills === 'function' && window._dashBriefSnap?.ops) {
      const ops = window._dashBriefSnap.ops;
      const camp = (ops.camps || []).find((row) => row.id === id);
      if (camp) camp.dial_speed = speed;
      const pace = (ops.paceCamps || []).find((row) => row.id === id);
      if (pace) pace.dial_speed = speed;
      mbDashPaintPills(ops);
    }
    if (typeof toast === 'function') toast(mbDashTr('Hız kaydedildi', 'Tempo gespeichert'), 'ok');
  } catch (e) {
    const camp = (window._dashBriefSnap?.ops?.camps || []).find((row) => row.id === id);
    const back = String(mbClampDialSpeed(camp?.dial_speed));
    document.querySelectorAll(`select[data-dash-speed="${id}"]`).forEach((sel) => { sel.value = back; });
    if (typeof toast === 'function') toast(e?.message || mbDashTr('Hız kaydedilemedi', 'Tempo nicht gespeichert'), 'err');
  }
}

function mbDashCampInner(logs, ops) {
  const camps = ops?.camps || [];
  if (!camps.length) return `<div class="dash-mini-row">${mbDashTr('Açık kampanya yok', 'Keine offene Kampagne')}</div>`;
  const showFirm = mbDashRole() === 'super' && !(typeof getActiveFirmId === 'function' && getActiveFirmId());
  const byCamp = {};
  const campPack = window._dashCallPack;
  if (campPack && Array.isArray(campPack.camps)) {
    campPack.camps.forEach((row) => {
      if (!row?.id) return;
      byCamp[row.id] = { total: Number(row.n) || 0, hit: Number(row.hit) || 0 };
    });
  } else {
    (logs || []).forEach((log) => {
      const id = log.campaign_id;
      if (!id) return;
      if (!byCamp[id]) byCamp[id] = { total: 0, hit: 0 };
      const add = log && log.n != null ? Number(log.n) || 0 : 1;
      byCamp[id].total += add;
      const key = mbDashOutcomeKey(log);
      if (key !== 'no_answer' && key !== 'machine') byCamp[id].hit += log && log.hit != null ? Number(log.hit) || 0 : add;
    });
  }
  const maxLeft = Math.max(1, ...camps.map((camp) => Number(camp.left) || 0));
  const colors = ['#38bdf8', '#fb923c', '#34d399', '#a78bfa', '#f87171', '#facc15', '#22d3ee', '#fb7185'];
  const rows = camps.map((camp, index) => {
    const stat = byCamp[camp.id] || { total: 0, hit: 0 };
    const rate = stat.total ? Math.round((stat.hit / stat.total) * 100) : 0;
    const remain = camp.left == null ? '—' : camp.left;
    const width = camp.left == null ? 0 : Math.round((Number(camp.left) || 0) / maxLeft * 100);
    const firm = showFirm && ops.firmName[camp.firm_id] ? ` · ${mbDashClip(ops.firmName[camp.firm_id], 18)}` : '';
    return `<div class="dash-camp"><button type="button" class="dash-camp-name" title="${mbDashEsc(camp.name || '')}" onclick="mbDashOpenCamp('${camp.id}')">${mbDashEsc(mbDashClip(camp.name, 32))}${mbDashEsc(firm)}</button><b>${remain}</b><span class="dash-meter"><i style="width:${width}%;background:${colors[index % colors.length]}"></i></span><span class="dash-camp-meta"><small>${mbDashTr('kalan', 'offen')} · %${rate}</small>${mbDashSpeedSelect(camp.id, camp.dial_speed)}</span></div>`;
  }).join('');
  const scroll = camps.length > 3 ? ' dash-camps-scroll' : '';
  return `<div class="dash-camps${scroll}">${rows}</div>`;
}

function mbFitRowScroll(box) {
  if (!box) return;
  const rows = [...box.children].filter((el) => el.classList.contains('dash-camp'));
  if (rows.length <= 3) {
    box.style.maxHeight = '';
    return;
  }
  const gap = parseFloat(getComputedStyle(box).rowGap) || 10;
  const height = rows.slice(0, 3).reduce((sum, el) => sum + el.offsetHeight, 0) + gap * 2;
  box.style.maxHeight = `${Math.ceil(height)}px`;
}

function mbFitCampScroll() {
  mbFitRowScroll(document.querySelector('#dash-camp-body .dash-camps-scroll'));
}

function mbFitRankScroll() {
  mbFitRowScroll(document.querySelector('#dash-rank-body .dash-camps-scroll'));
  mbSyncRankTitle();
}

async function mbDashRankInner(logs, ff, usersReady, from, to) {
  const users = usersReady || await sb(`users?select=id,name&is_active=eq.true${ff}&limit=300`).catch(() => []) || [];
  const names = {};
  users.forEach((user) => { names[user.id] = user.name || user.id; });
  const bag = {};
  const rankPack = window._dashCallPack;
  if (rankPack && Array.isArray(rankPack.agents)) {
    rankPack.agents.forEach((row) => {
      if (!row?.id) return;
      bag[row.id] = { calls: Number(row.n) || 0, appt: Number(row.termin) || 0, talk: Number(row.talk) || 0 };
    });
  } else {
    (logs || []).forEach((log) => {
      const id = log.agent_id;
      if (!id) return;
      if (!bag[id]) bag[id] = { calls: 0, appt: 0, talk: 0 };
      bag[id].calls += log && log.n != null ? Number(log.n) || 0 : 1;
      bag[id].talk += Number(log.duration_sec) || 0;
    });
  }
  const rows = Object.keys(bag).map((id) => ({ id, ...bag[id] }))
    .sort((a, b) => b.appt - a.appt || b.calls - a.calls);
  if (!rows.length) {
    return `<div class="dash-mini-row">${mbDashTr('Bu aralıkta arama yok', 'Keine Anrufe in diesem Zeitraum')}</div>`;
  }
  const maxCalls = Math.max(1, ...rows.map((row) => row.calls));
  const body = rows.map((row) => {
    const rate = row.calls ? Math.round((row.appt / row.calls) * 100) : 0;
    const min = Math.floor(row.talk / 60);
    const width = Math.round((row.calls / maxCalls) * 100);
    return `<button type="button" class="dash-camp" onclick="mbDashOpenAgent('${row.id}')"><span class="dash-camp-name">${mbDashEsc(names[row.id] || row.id.slice(0, 8))}</span><b>${row.appt}</b><span class="dash-meter"><i style="width:${width}%;background:#34d399"></i></span><small>${row.calls} ${mbDashTr('arama', 'Anrufe')} · ${min}${mbDashTr('dk', ' Min')} · %${rate}</small></button>`;
  }).join('');
  const scroll = rows.length > 3 ? ' dash-camps-scroll' : '';
  return `<div class="dash-camps${scroll}">${body}</div>`;
}

function mbSyncRankTitle() {
  const body = document.getElementById('dash-rank-body');
  const title = body?.closest('.dash-brief-card')?.querySelector('.card-title > span');
  if (!title) return;
  const n = body.querySelectorAll('.dash-camp').length;
  const base = mbDashTr('Temsilci sırası', 'Mitarbeiter-Rangliste');
  title.textContent = n > 3 ? `${base} · ${n}` : base;
}

async function mbDashNextBlock(ff, agentQ) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const [callbacks, appts] = await Promise.all([
    sb(`wiedervorlage?select=id,nachname,telefon,termin_zaman&durum=eq.bekliyor&order=termin_zaman.asc&limit=5${ff}${agentQ}`).catch(() => []),
    sb(`appointments?select=id,nachname,telefonnummer,termin_tarih&termin_tarih=gte.${today}T00:00:00&order=termin_tarih.asc&limit=5${ff}${agentQ}`).catch(() => []),
  ]);
  const cbRows = (callbacks || []).map((row) => `<div class="dash-mini-row is-link" onclick="mbDashOpenPage('wiedervorlage')"><span>${mbDashEsc(row.nachname || row.telefon || '—')}</span><b>${mbDashWhen(row.termin_zaman)}</b></div>`).join('')
    || `<div class="dash-mini-row">${mbDashTr('Bekleyen geri arama yok', 'Keine offenen Rückrufe')}</div>`;
  const apRows = (appts || []).map((row) => `<div class="dash-mini-row is-link" onclick="mbDashOpenPage('takvim')"><span>${mbDashEsc(row.nachname || row.telefonnummer || '—')}</span><b>${mbDashWhen(row.termin_tarih)}</b></div>`).join('')
    || `<div class="dash-mini-row">${mbDashTr('Yaklaşan randevu yok', 'Keine anstehenden Termine')}</div>`;
  return mbDashCard(
    mbDashTr('Sıradaki iş', 'Als Nächstes'),
    `<div class="dash-next-split"><div><div class="dash-goal-line"><span>${mbDashTr('Geri aramalar', 'Rückrufe')}</span></div>${cbRows}</div><div><div class="dash-goal-line"><span>${mbDashTr('Randevular', 'Termine')}</span></div>${apRows}</div></div>`,
    'dash-span',
    '',
    'next'
  );
}

async function mbDashMyRank(ff) {
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const board = typeof mbFetchAgentBoardCounts === 'function' ? await mbFetchAgentBoardCounts(today, today, ff) : [];
  const bag = {};
  (board || []).forEach((row) => {
    if (!row?.agent_id) return;
    bag[row.agent_id] = (bag[row.agent_id] || 0) + (row.n != null ? Number(row.n) || 0 : 1);
  });
  const mine = bag[currentUser?.id] || 0;
  if (!mine) {
    return mbDashCard(mbDashTr('Senin sıran', 'Ihr Platz'), `<div class="dash-mini-row">${mbDashTr('Bugün henüz randevun yok', 'Heute noch kein Termin')}</div>`, '', '', 'mine');
  }
  const higher = Object.values(bag).filter((n) => n > mine).length;
  const place = higher + 1;
  return mbDashCard(mbDashTr('Senin sıran', 'Ihr Platz'), `<div class="dash-mini-row"><span>${mbDashTr('Bugün randevuda', 'Heute bei Terminen')}</span><b>${place}. ${mbDashTr('sıradasın', 'Platz')}</b></div>`, '', '', 'mine');
}

async function mbDashQcBlock(ff) {
  const mine = currentUser?.id ? `&qc_by=eq.${currentUser.id}` : '';
  const [pending, waiting, closed] = await Promise.all([
    mbDashCount(`appointments?select=id&durum=eq.qc_bekleniyor${ff}`),
    sb(`appointments?select=id,nachname,telefonnummer,termin_tarih&durum=eq.qc_bekleniyor&order=termin_tarih.desc&limit=5${ff}`).catch(() => []),
    sb(`call_logs?select=id,phone,qc_at,qc_result&qc_at=not.is.null${mine}&order=qc_at.desc&limit=5${ff}`).catch(() => []),
  ]);
  const waitRows = (waiting || []).map((row) => `<div class="dash-mini-row is-link" onclick="mbDashOpenPage('qc')"><span>${mbDashEsc(row.nachname || row.telefonnummer || '—')}</span><b>${mbDashWhen(row.termin_tarih)}</b></div>`).join('')
    || `<div class="dash-mini-row">${mbDashTr('Bekleyen kalite kontrol yok', 'Keine offene QC')}</div>`;
  const doneRows = (closed || []).map((row) => `<div class="dash-mini-row is-link" onclick="mbDashOpenPage('qc')"><span>${mbDashEsc(row.phone || '—')}</span><b>${mbDashEsc(row.qc_result || '—')} · ${mbDashWhen(row.qc_at)}</b></div>`).join('')
    || `<div class="dash-mini-row">${mbDashTr('Henüz kapattığın kalite kontrol yok', 'Noch keine abgeschlossene QC')}</div>`;
  return mbDashCard(`${mbDashTr('Bekleyen kalite kontrol', 'Offene QC')} · ${pending == null ? '—' : pending}`, waitRows, '', '', 'qc-wait')
    + mbDashCard(mbDashTr('Senin kapattıkların', 'Von Ihnen abgeschlossen'), doneRows, '', '', 'qc-done');
}

function mbDashLabel(valueId, text) {
  const card = document.getElementById(valueId)?.closest('.stat-card');
  const lbl = valueId === 'd-calls' ? document.getElementById('stat-lbl-calls') : card?.querySelector('.stat-lbl');
  if (lbl) lbl.textContent = text;
}

async function mbPaintFieldDash(from, to) {
  mbDashLabel('d-calls', t('dash.field.open'));
  mbDashLabel('d-appt', t('dash.field.done'));
  mbDashLabel('d-cb', t('dash.field.sales'));
  mbDashLabel('d-vm', t('dash.field.missing'));
  let tasks = [];
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/list_field_tasks_for_user`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_actor_user_id: currentUser.id, p_firm_id: (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser.firm_id || null }),
    });
    if (res.ok) tasks = (await res.json().catch(() => [])) || [];
  } catch (e) {}
  const inRange = (iso) => {
    const day = iso && typeof mbBerlinDay === 'function' ? mbBerlinDay(iso) : String(iso || '').slice(0, 10);
    if (!day) return false;
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  };
  const open = tasks.filter((task) => task.status === 'assigned' || task.status === 'in_progress').length;
  const done = tasks.filter((task) => task.status === 'completed' && inRange(task.completed_at || task.updated_at)).length;
  const sales = tasks.filter((task) => (typeof fieldIsSale === 'function' ? fieldIsSale(task.result_key) : String(task.result_key || '') === 'satis') && inRange(task.completed_at || task.updated_at)).length;
  let missing = 0;
  try {
    const fid = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id || null;
    const fs = fid && typeof getFirmFieldSettings === 'function' ? await getFirmFieldSettings(fid) : null;
    const ids = tasks.map((task) => task.id).filter(Boolean);
    const files = ids.length ? ((await sb(`field_task_files?task_id=in.(${ids.join(',')})&select=task_id,file_name`).catch(() => [])) || []) : [];
    missing = tasks.filter((task) => typeof fieldTaskMissingDocs === 'function' && fieldTaskMissingDocs(task, files, fs?.document_requirements)).length;
  } catch (e) {}
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
  set('d-calls', open);
  set('d-appt', done);
  set('d-cb', sales);
  set('d-vm', missing);
  const callsMeta = document.getElementById('d-calls-m');
  if (callsMeta) callsMeta.textContent = t('dash.field.open');
  const apptMeta = document.getElementById('d-appt-m');
  if (apptMeta) apptMeta.textContent = t('dash.field.done');
  const cbCard = document.getElementById('d-cb')?.closest('.stat-card');
  const cbMeta = cbCard?.querySelector('.stat-meta');
  if (cbMeta) cbMeta.textContent = t('dash.field.sales');
  ['d-calls-delta', 'd-appt-delta', 'd-cb-delta', 'd-vm-delta', 'd-talk-delta'].forEach((id) => mbDashPaintDelta(id, 0, null));
}

async function mbDashFieldBlock(rangeKey, from, to) {
  const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : currentUser?.firm_id;
  let tasks = [];
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/list_field_tasks_for_user`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_actor_user_id: currentUser.id, p_firm_id: fid || null }),
    });
    if (res.ok) tasks = (await res.json().catch(() => [])) || [];
  } catch (e) {}
  const count = (status) => tasks.filter((task) => task.status === status).length;
  const doneInRange = tasks.filter((task) => {
    if (task.status !== 'completed' || !task.completed_at) return false;
    const day = typeof mbBerlinDay === 'function' ? mbBerlinDay(task.completed_at) : String(task.completed_at).slice(0, 10);
    return day >= from && day <= to;
  }).length;
  const open = tasks.filter((task) => task.status === 'assigned' || task.status === 'in_progress').slice(0, 5);
  const ids = open.map((task) => task.appointment_id).filter(Boolean);
  const appts = ids.length
    ? await sb(`appointments?id=in.(${ids.join(',')})&select=id,nachname,ortschaft`).catch(() => [])
    : [];
  const names = {};
  (appts || []).forEach((row) => { names[row.id] = [row.nachname, row.ortschaft].filter(Boolean).join(' · '); });
  const list = open.map((task) => `<div class="dash-mini-row"><span>${mbDashEsc(names[task.appointment_id] || mbDashTr('Görev', 'Auftrag'))}</span><b>${task.status === 'in_progress' ? mbDashTr('Sahada', 'Vor Ort') : mbDashTr('Atandı', 'Zugewiesen')}</b></div>`).join('')
    || `<div class="dash-mini-row">${mbDashTr('Açık saha görevi yok', 'Keine offenen Außentermine')}</div>`;
  const summary = `<div class="dash-pace" style="margin-bottom:10px;">
    <span>${mbDashTr('Atandı', 'Zugewiesen')} ${count('assigned')}</span>
    <span>${mbDashTr('Sahada', 'Vor Ort')} ${count('in_progress')}</span>
    <span>${mbDashTr('Bu aralıkta bitti', 'Im Zeitraum erledigt')} ${doneInRange}</span>
  </div>`;
  return mbDashCard(mbDashTr('Saha görevlerin', 'Ihre Außentermine'), summary + list, '', '', 'field');
}

async function mbDashDeltas(logs, ff, agentQ, rangeKey, from, to) {
  const prev = rangeKey === 'all' ? null : mbDashPrevBounds(from, to);
  if (!prev) {
    ['d-calls-delta', 'd-appt-delta', 'd-cb-delta', 'd-vm-delta', 'd-talk-delta'].forEach((id) => mbDashPaintDelta(id, 0, null));
    return;
  }
  const gte = typeof mbInstantGte === 'function' ? mbInstantGte(prev.from) : `${prev.from}T00:00:00`;
  const lte = typeof mbInstantLte === 'function' ? mbInstantLte(prev.to) : `${prev.to}T23:59:59`;
  const packNow = window._dashCallPack;
  const packOf = (pack) => ({
    calls: Number(pack?.n) || 0,
    appt: Number(pack?.termin) || 0,
    cb: Number(pack?.callback) || 0,
    vm: Number(pack?.machine) || 0,
    talk: Math.floor((Number(pack?.talk) || 0) / 60),
  });
  const now = packNow && packNow.n != null ? packOf(packNow) : packOf(null);
  const prevPack = typeof mbFetchDashCallPack === 'function'
    ? await mbFetchDashCallPack(prev.from, prev.to, ff, agentQ, rangeKey, mbDashRole() === 'qc', { detail: false })
    : null;
  const before = packOf(prevPack);
  const bookedNow = await mbDashCount(`appointments?select=id&kayit_tarihi=gte.${typeof mbInstantGte === 'function' ? mbInstantGte(from) : `${from}T00:00:00`}&kayit_tarihi=lte.${typeof mbInstantLte === 'function' ? mbInstantLte(to) : `${to}T23:59:59`}&durum=not.in.(ai_sales,callback)${ff}${agentQ}`);
  const bookedPrev = await mbDashCount(`appointments?select=id&kayit_tarihi=gte.${gte}&kayit_tarihi=lte.${lte}&durum=not.in.(ai_sales,callback)${ff}${agentQ}`);
  mbDashPaintDelta('d-calls-delta', now.calls, before.calls);
  mbDashPaintDelta('d-appt-delta', bookedNow || 0, bookedPrev || 0);
  mbDashPaintDelta('d-cb-delta', now.cb, before.cb);
  if (mbDashRole() === 'agent' || window._mbDashLens) mbDashPaintDelta('d-vm-delta', 0, null);
  else mbDashPaintDelta('d-vm-delta', now.vm, before.vm);
  mbDashPaintDelta('d-talk-delta', now.talk, before.talk, mbDashTr(' dk', ' Min'));
}

let _dashBriefGen = 0;

async function mbDashRunDeltas(snap, logs, rangeKey, from, to) {
  if (!snap || snap.deltas) return;
  snap.deltas = true;
  await mbDashDeltas(logs, snap.ff, snap.agentQ, rangeKey, from, to);
}

async function mbDashApplyLogs(ctx) {
  const logs = ctx?.logs || [];
  window._dashPendingLogs = logs;
  window._dashLogsReady = true;
  const snap = window._dashBriefSnap;
  if (!snap || snap.gen !== _dashBriefGen || snap.usedLogs) {
    if (snap && snap.gen === _dashBriefGen && snap.usedLogs) await mbDashRunDeltas(snap, logs, ctx?.rangeKey, ctx?.from, ctx?.to);
    return;
  }
  snap.usedLogs = true;
  const users = snap.usersP ? await snap.usersP : null;
  const out = document.getElementById('dash-out-body');
  if (out) out.innerHTML = mbDashOutcomeHtml(logs);
  const camp = document.getElementById('dash-camp-body');
  if (camp && snap.ops) {
    camp.innerHTML = mbDashCampInner(logs, snap.ops);
    requestAnimationFrame(() => mbFitCampScroll());
  }
  const rank = document.getElementById('dash-rank-body');
  if (rank) {
    rank.innerHTML = await mbDashRankInner(logs, snap.ff, users, ctx?.from, ctx?.to);
    requestAnimationFrame(() => mbFitRankScroll());
  }
  await mbDashRunDeltas(snap, logs, ctx?.rangeKey, ctx?.from, ctx?.to);
}

let _agentDaySeq = 0;

function mbAgentDaySay(key, fallback) {
  return typeof t === 'function' ? t(key) : fallback;
}

function mbAgentDayCard(title, rowsHtml, empty, hint, page) {
  const body = rowsHtml || `<div class="dash-day-empty">${mbDashEsc(empty)}</div>`;
  return `<section class="card dash-day-card"><div class="card-title"><span>${mbDashEsc(title)}</span></div><div class="dash-day-list">${body}</div><div class="dash-day-foot"><span class="dash-day-note">${mbDashEsc(hint)}</span><button type="button" class="dash-day-more" onclick="mbDashOpenPage('${page}')">${mbDashEsc(mbAgentDaySay('dash.day.list', 'Liste'))}</button></div></section>`;
}

async function mbAgentDayOpen(kind, id) {
  const pid = String(id || '');
  if (!/^[0-9a-f-]{36}$/i.test(pid)) return;
  if (kind === 'cb' && typeof openUpcomingCallback === 'function') {
    openUpcomingCallback(pid);
    return;
  }
  if (kind === 'open' && typeof openUnfinalizedCall === 'function') {
    openUnfinalizedCall(pid);
    return;
  }
  if (kind !== 'ap') return;
  let contactId = '';
  try {
    const rows = await sb(`appointments?id=eq.${pid}&select=contact_id&limit=1`);
    contactId = String(rows?.[0]?.contact_id || '');
  } catch (e) {
    contactId = '';
  }
  if (/^[0-9a-f-]{36}$/i.test(contactId) && typeof mbOpenPerson === 'function') {
    mbOpenPerson(contactId);
    return;
  }
  if (typeof navigate === 'function') navigate('takvim');
}

async function mbAgentDay() {
  const host = document.getElementById('dash-agent-day');
  if (!host) return;
  const watch = window._mbDashLens ? String(window._mbWatchAgent || '') : '';
  const uid = watch || String(currentUser?.id || '');
  if ((currentUser?.role !== 'agent' && !watch) || !/^[0-9a-f-]{36}$/i.test(uid)) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  const seq = ++_agentDaySeq;
  const today = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  const gte = typeof mbInstantGte === 'function' ? mbInstantGte(today) : `${today}T00:00:00`;
  const lte = typeof mbInstantLte === 'function' ? mbInstantLte(today) : `${today}T23:59:59`;
  const nowIso = new Date().toISOString();
  const [callbacks, appts, openLogs] = await Promise.all([
    sb(`wiedervorlage?select=id,nachname,telefon,termin_zaman&agent_id=eq.${uid}&durum=eq.bekliyor&termin_zaman=lte.${nowIso}&order=termin_zaman.asc&limit=6`).catch(() => []),
    sb(`appointments?select=id,nachname,telefonnummer,termin_tarih,durum&agent_id=eq.${uid}&termin_tarih=gte.${gte}&termin_tarih=lte.${lte}&order=termin_tarih.asc&limit=8`).catch(() => []),
    sb(`call_logs?select=contact_id,started_at,contacts!inner(id,first_name,last_name,phone,status)&agent_id=eq.${uid}&contacts.status=eq.calling&order=started_at.asc&limit=20`).catch(() => []),
  ]);
  if (seq !== _agentDaySeq) return;
  const safeId = (id) => (/^[0-9a-f-]{36}$/i.test(String(id || '')) ? String(id) : '');
  const cbRows = (Array.isArray(callbacks) ? callbacks : []).map((row) => {
    const id = safeId(row.id);
    if (!id) return '';
    const name = row.nachname || row.telefon || '—';
    return `<button type="button" class="dash-day-row" onclick="mbAgentDayOpen('cb','${id}')"><span class="dash-day-name">${mbDashEsc(name)}</span><b>${mbDashEsc(mbDashWhen(row.termin_zaman))}</b></button>`;
  }).join('');
  const apRows = (Array.isArray(appts) ? appts : []).filter((row) => row.durum !== 'iptal').slice(0, 6).map((row) => {
    const id = safeId(row.id);
    if (!id) return '';
    const name = row.nachname || row.telefonnummer || '—';
    return `<button type="button" class="dash-day-row" onclick="mbAgentDayOpen('ap','${id}')"><span class="dash-day-name">${mbDashEsc(name)}</span><b>${mbDashEsc(mbDashWhen(row.termin_tarih))}</b></button>`;
  }).join('');
  const seen = new Set();
  const openRows = [];
  (Array.isArray(openLogs) ? openLogs : []).forEach((log) => {
    const c = log?.contacts || {};
    const id = c.id || log.contact_id;
    if (!id || seen.has(id)) return;
    seen.add(id);
    const safe = safeId(id);
    if (!safe) return;
    openRows.push({ id: safe, name: [c.first_name, c.last_name].filter(Boolean).join(' ').trim() || c.phone || '—', at: log.started_at });
  });
  const openHtml = openRows.slice(0, 6).map((row) => `<button type="button" class="dash-day-row" onclick="mbAgentDayOpen('open','${row.id}')"><span class="dash-day-name"><i class="dash-day-dot" aria-hidden="true"></i>${mbDashEsc(row.name)}</span><b>${mbDashEsc(mbDashWhen(row.at))}</b></button>`).join('');
  const n = (html) => (html ? html.split('dash-day-row').length - 1 : 0);
  host.innerHTML = [
    mbAgentDayCard(`${mbAgentDaySay('dash.day.cb', 'Vakti gelen geri aramalar')} · ${n(cbRows)}`, cbRows, mbAgentDaySay('dash.day.empty_cb', 'Vakti gelen geri arama yok'), mbAgentDaySay('dash.day.hint', 'Aramaz. Kartı açar.'), 'wiedervorlage'),
    mbAgentDayCard(`${mbAgentDaySay('dash.day.ap', 'Bugünkü randevular')} · ${n(apRows)}`, apRows, mbAgentDaySay('dash.day.empty_ap', 'Bugün randevu yok'), mbAgentDaySay('dash.day.hint', 'Aramaz. Kartı açar.'), 'takvim'),
    mbAgentDayCard(`${mbAgentDaySay('dash.day.open', 'Sonuçsuz çağrılar')} · ${n(openHtml)}`, openHtml, mbAgentDaySay('dash.day.empty_open', 'Sonuçsuz çağrı yok'), mbAgentDaySay('dash.day.hint_open', 'Aramaz. Sonucu yazmak için açar.'), 'dialer'),
  ].join('');
  host.hidden = false;
}

function mbDashBriefSig(role, rangeKey, from, to, ff, agentQ, logs) {
  let n = 0;
  let ap = 0;
  let cb = 0;
  let vm = 0;
  const list = logs || [];
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    n++;
    const outcome = row?.outcome;
    if (outcome === 'appointment' || outcome === 'appointment_done') ap++;
    else if (outcome === 'callback') cb++;
    if (row?.amd_result === 'machine') vm++;
  }
  return `${role}|${rangeKey}|${from}|${to}|${ff}|${agentQ}|${n}|${ap}|${cb}|${vm}`;
}

async function loadDashBrief(ctx) {
  void mbAgentDay();
  const host = document.getElementById('dash-brief');
  if (!host || !currentUser) return;
  const realRole = mbDashRole();
  const lens = !!(window._mbDashLens && (realRole === 'firm' || realRole === 'super'));
  const role = lens ? 'agent' : realRole;
  const scopeText = lens
    ? (window._dashAgentNames?.[window._mbWatchAgent] || mbDashTr('Seçili temsilci', 'Gewählter Mitarbeiter'))
    : mbDashScopeLine(role);
  const logs = ctx?.logs || [];
  const ff = ctx?.ff || '';
  const agentQ = ctx?.agentQ || '';
  const rangeKey = ctx?.rangeKey || 'today';
  const from = ctx?.from;
  const to = ctx?.to;
  const briefSig = mbDashBriefSig(role, rangeKey, from, to, ff, agentQ, logs);
  if (briefSig === host.dataset.briefSig && host.querySelector('.dash-brief-grid')) return;
  if (role === 'qc') {
    const calls = document.getElementById('stat-lbl-calls');
    if (calls) calls.textContent = mbDashTr('Kalite kontrol kayıtları', 'QC-Einträge');
    const apptLbl = document.getElementById('d-appt')?.closest('.stat-card')?.querySelector('.stat-lbl');
    if (apptLbl) apptLbl.textContent = mbDashTr('Kapanan kalite kontrol', 'Abgeschlossene QC');
  }
  if (!host.querySelector('.dash-brief')) {
    host.innerHTML = `<div class="dash-brief-scope">${mbDashEsc(scopeText)}</div><div class="mb-empty-hint">${mbDashTr('Yükleniyor...', 'Laden...')}</div>`;
  }
  if (role === 'field') {
    const fieldHtml = await mbDashFieldBlock(rangeKey, from, to);
    host.innerHTML = `<div class="dash-brief"><div class="dash-brief-scope">${mbDashEsc(mbDashScopeLine(role))}</div><div class="dash-brief-grid">${fieldHtml}</div></div>`;
    mbPackBrief(host);
    mbInitBriefDrag();
    ['d-calls-delta', 'd-appt-delta', 'd-cb-delta', 'd-vm-delta', 'd-talk-delta'].forEach((id) => mbDashPaintDelta(id, 0, null));
    return;
  }
  const gen = ++_dashBriefGen;
  const wantOps = !lens && (role === 'super' || role === 'firm');
  const wantGoals = wantOps || role === 'agent';
  const opsP = lens ? Promise.resolve(null) : (ctx?.seed ? (ctx.seed.opsP || Promise.resolve(null)) : (wantOps ? mbDashOps(ff) : Promise.resolve(null)));
  const goalsP = ctx?.seed ? (ctx.seed.goalsP || Promise.resolve(null)) : (wantGoals ? mbDashGoalsData(ff, agentQ, role) : Promise.resolve(null));
  const usersP = ctx?.seed?.usersP || (wantOps ? sb(`users?select=id,name&is_active=eq.true${ff}&limit=300`).catch(() => []) : Promise.resolve([]));
  const [ops, goals, nextHtml, myRank, qcHtml] = await Promise.all([
    opsP,
    goalsP,
    role === 'qc' ? Promise.resolve('') : mbDashNextBlock(ff, agentQ),
    realRole === 'agent' ? mbDashMyRank(ff) : Promise.resolve(''),
    role === 'qc' ? mbDashQcBlock(ff) : Promise.resolve(''),
  ]);
  if (gen !== _dashBriefGen) return;
  if (ops) {
    mbDashPaintPills(ops);
  } else {
    const pace = document.getElementById('dash-live-pace');
    if (pace) pace.innerHTML = '';
  }
  const parts = [];
  let alerts = '';
  const goalsHost = document.getElementById('dash-agent-goals');
  if (goals && role === 'agent' && goalsHost) {
    goalsHost.hidden = false;
    goalsHost.innerHTML = mbDashGoalsHtml(goals);
  } else if (goalsHost) {
    goalsHost.hidden = true;
    goalsHost.innerHTML = '';
  }
  if (goals) {
    const target = goals.goals.daily * goals.people;
    if (ops) alerts = mbDashAlertHtml(ops, { daily: target }, goals.dayN);
    else if (role === 'agent') alerts = mbDashAlertBox([mbDashBehindAlert(goals.dayN, goals.goals.daily)]);
    if (role !== 'agent') parts.push(mbDashGoalsHtml(goals));
  }
  if (myRank) parts.push(myRank);
  const ready = window._dashLogsReady === true;
  const liveLogs = ready ? (window._dashPendingLogs || []) : logs;
  if (ops) {
    const campN = (ops.camps || []).length;
    const campTitle = campN > 3
      ? `${mbDashTr('Açık kampanyalar', 'Offene Kampagnen')} · ${campN}`
      : mbDashTr('Açık kampanyalar', 'Offene Kampagnen');
    parts.push(mbDashCard(campTitle, mbDashCampInner(liveLogs, ops), '', 'dash-camp-body', 'camps'));
    const rankInner = ready ? await mbDashRankInner(liveLogs, ff, await usersP, from, to) : `<div class="dash-mini-row">${mbDashTr('Yükleniyor...', 'Laden...')}</div>`;
    parts.push(mbDashCard(mbDashTr('Temsilci sırası', 'Mitarbeiter-Rangliste'), rankInner, '', 'dash-rank-body', 'rank'));
  }
  if (qcHtml) parts.push(qcHtml);
  if (role !== 'agent') parts.push(mbDashCard(role === 'qc' ? mbDashTr('Kalite kontrol sonuçları', 'QC-Ergebnisse') : mbDashTr('Arama sonuçları', 'Anrufergebnisse'), mbDashOutcomeHtml(liveLogs), '', 'dash-out-body', 'out'));
  if (nextHtml) parts.push(nextHtml);
  if (gen !== _dashBriefGen) return;
  const snap = { gen, ops, ff, agentQ, usersP, usedLogs: ready, deltas: false };
  window._dashBriefSnap = snap;
  host.dataset.briefSig = briefSig;
  host.innerHTML = `<div class="dash-brief"><div class="dash-brief-scope">${mbDashEsc(scopeText)}</div>${alerts}<div class="dash-brief-grid">${parts.join('')}</div></div>`;
  mbPackBrief(host);
  mbInitBriefDrag();
  requestAnimationFrame(() => { mbFitCampScroll(); mbFitRankScroll(); });
  if (ready) await mbDashRunDeltas(snap, liveLogs, rangeKey, from, to);
  if (ops) {
    void mbDashOpsSlow(ops).then(() => {
      if (gen !== _dashBriefGen) return;
      mbDashFillRemain(ops);
      mbDashPaintPills(ops);
      if (goals) {
        const box = document.querySelector('#dash-brief .dash-alerts');
        const html = mbDashAlertHtml(ops, { daily: goals.goals.daily * goals.people }, goals.dayN);
        if (box) box.outerHTML = html || '';
        else if (html) document.querySelector('#dash-brief .dash-brief-scope')?.insertAdjacentHTML('afterend', html);
      }
    }).catch(() => {});
  }
}

function mbBriefCardKey() {
  const id = (typeof currentUser !== 'undefined' && currentUser?.id) ? currentUser.id : 'local';
  return `mb_dash_cards_${id}`;
}

function mbBriefOrderOk(raw) {
  const okList = (list) => Array.isArray(list) && list.every((key) => /^[a-z0-9-]{1,24}$/.test(String(key || '')));
  return !!raw && typeof raw === 'object' && okList(raw.left) && okList(raw.right) && okList(raw.wide || []);
}

function mbReadBriefOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(mbBriefCardKey()) || 'null');
    return mbBriefOrderOk(raw) ? raw : null;
  } catch (e) {
    return null;
  }
}

function mbSaveBriefOrder() {
  const read = (sel) => [...document.querySelectorAll(sel)].map((el) => el.dataset.dashCard).filter((key) => /^[a-z0-9-]{1,24}$/.test(key || ''));
  const data = {
    left: read('.dash-brief-col[data-brief-col="left"] > .dash-brief-card'),
    right: read('.dash-brief-col[data-brief-col="right"] > .dash-brief-card'),
    wide: read('.dash-brief-wide > .dash-brief-card'),
  };
  try { localStorage.setItem(mbBriefCardKey(), JSON.stringify(data)); } catch (e) {}
  if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
}

function mbPackBrief(host) {
  const root = host || document.getElementById('dash-brief');
  const grid = root?.querySelector('.dash-brief-grid');
  if (!grid) return;
  const cards = [...root.querySelectorAll('.dash-brief-card')];
  const saved = mbReadBriefOrder();
  const left = document.createElement('div');
  left.className = 'dash-brief-col';
  left.dataset.briefCol = 'left';
  const right = document.createElement('div');
  right.className = 'dash-brief-col';
  right.dataset.briefCol = 'right';
  let wide = root.querySelector('.dash-brief-wide');
  if (!wide) wide = document.createElement('div');
  wide.className = 'dash-brief-wide';
  wide.replaceChildren();
  const byKey = new Map();
  cards.forEach((el) => { if (el.dataset.dashCard) byKey.set(el.dataset.dashCard, el); });
  const used = new Set();
  const put = (key, parent) => {
    const el = byKey.get(key);
    if (!el || used.has(key)) return;
    used.add(key);
    el.classList.toggle('dash-span', parent === wide);
    parent.appendChild(el);
  };
  if (saved) {
    (saved.left || []).forEach((key) => put(key, left));
    (saved.right || []).forEach((key) => put(key, right));
    (saved.wide || []).forEach((key) => put(key, wide));
  }
  const prefer = {
    goals: left, mine: left, rank: left, 'qc-wait': left, 'qc-done': left, field: left,
    camps: right, out: right, next: wide,
  };
  cards.forEach((el) => {
    const key = el.dataset.dashCard;
    if (!key || used.has(key)) return;
    const target = prefer[key] || (el.dataset.dashWide === '1' ? wide : (left.childElementCount <= right.childElementCount ? left : right));
    put(key, target);
  });
  grid.replaceChildren(left, right);
  if (wide.childElementCount) grid.after(wide);
  else wide.remove();
  mbSyncBriefRows(grid);
}

function mbSyncBriefRows(grid) {
  const root = grid || document.querySelector('#dash-brief .dash-brief-grid');
  if (!root) return;
  const cols = [...root.querySelectorAll(':scope > .dash-brief-col')];
  const n = Math.max(1, ...cols.map((col) => col.childElementCount));
  cols.forEach((col) => { col.style.gridRow = `span ${n}`; });
}

let _briefDrag = '';

function mbInitBriefDrag() {
  const page = document.getElementById('page-dashboard');
  if (!page || page.dataset.briefDrag === '1') return;
  page.dataset.briefDrag = '1';
  const clearMarks = () => {
    page.querySelectorAll('.dash-brief-card.is-drop, .dash-brief-col.is-drop, .dash-brief-wide.is-drop').forEach((el) => {
      el.classList.remove('is-drop', 'is-drop-before');
    });
  };
  page.addEventListener('dragstart', (e) => {
    if (!page.classList.contains('is-arranging')) return;
    const handle = e.target.closest?.('.dash-card-handle');
    if (!handle || !page.contains(handle)) return;
    const card = handle.closest('.dash-brief-card');
    if (!card) return;
    _briefDrag = card.dataset.dashCard || '';
    card.classList.add('is-dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', _briefDrag);
    }
  });
  page.addEventListener('dragend', () => {
    _briefDrag = '';
    page.querySelectorAll('.dash-brief-card.is-dragging').forEach((el) => el.classList.remove('is-dragging'));
    clearMarks();
  });
  page.addEventListener('dragover', (e) => {
    if (!_briefDrag) return;
    const zone = e.target.closest?.('.dash-brief-col, .dash-brief-wide');
    if (!zone || !page.contains(zone)) return;
    e.preventDefault();
    clearMarks();
    const card = e.target.closest?.('.dash-brief-card');
    if (card && card.dataset.dashCard !== _briefDrag && zone.contains(card)) {
      const rect = card.getBoundingClientRect();
      card.classList.add('is-drop');
      card.classList.toggle('is-drop-before', e.clientY < rect.top + rect.height / 2);
    } else zone.classList.add('is-drop');
  });
  page.addEventListener('drop', (e) => {
    if (!_briefDrag) return;
    const from = page.querySelector(`.dash-brief-card[data-dash-card="${_briefDrag}"]`);
    const zone = e.target.closest?.('.dash-brief-col, .dash-brief-wide');
    if (!from || !zone || !page.contains(zone)) return;
    e.preventDefault();
    const card = e.target.closest?.('.dash-brief-card');
    from.classList.toggle('dash-span', zone.classList.contains('dash-brief-wide'));
    if (card && card !== from && zone.contains(card)) {
      const rect = card.getBoundingClientRect();
      if (e.clientY > rect.top + rect.height / 2) card.after(from);
      else card.before(from);
    } else zone.appendChild(from);
    clearMarks();
    from.classList.remove('is-dragging');
    _briefDrag = '';
    mbSaveBriefOrder();
    mbSyncBriefRows();
  });
}

