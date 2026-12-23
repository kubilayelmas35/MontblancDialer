// ─────────────────────────────────────────────
// AGENTS — agent yönetimi, firmalar, kullanıcılar
// ─────────────────────────────────────────────

let _agentUsers = [];
let _agentCamps = [];
let _agentSessById = {};
let _agentCallMap = null;
let _agentApptMap = null;
let _agentsTimer = null;
let _agentsLoadGen = 0;
let _agentsPaintWait = false;
let _agentSearch = '';
let _agentRole = '';
let _agentStatus = '';
let _agentCamp = '';
let _agentActive = '';
let _agentColFilters = {};

function agentsStopPoll() {
  if (_agentsTimer) clearInterval(_agentsTimer);
  _agentsTimer = null;
}

function agentsStartPoll() {
  agentsStopPoll();
  _agentsTimer = setInterval(() => { agentsRefreshLive(); }, 20000);
}

function agentViewMode() {
  try { return localStorage.getItem('mb-agent-view') === 'rows' ? 'rows' : 'cards'; }
  catch (_) { return 'cards'; }
}

function paintAgentViewToggle() {
  const mode = agentViewMode();
  document.getElementById('agent-view-cards')?.classList.toggle('is-on', mode === 'cards');
  document.getElementById('agent-view-rows')?.classList.toggle('is-on', mode === 'rows');
  document.getElementById('agents-grid')?.classList.toggle('agents-grid--rows', mode === 'rows');
}

function setAgentView(mode) {
  try { localStorage.setItem('mb-agent-view', mode === 'rows' ? 'rows' : 'cards'); } catch (_) {}
  paintAgentViewToggle();
  renderAgents();
}

function setAgentSearch(value) {
  _agentSearch = String(value || '').trim();
  renderAgents();
}

function setAgentFacet(key, value) {
  const v = String(value || '');
  if (key === 'role') _agentRole = v;
  else if (key === 'status') _agentStatus = v;
  else if (key === 'camp') _agentCamp = v;
  else if (key === 'active') _agentActive = v;
  renderAgents();
}

function setAgentColFilter(key, value) {
  _agentColFilters[key] = String(value || '');
  if (agentViewMode() === 'rows') {
    const tbody = document.querySelector('#agents-grid .camp-rows tbody');
    if (tbody) {
      tbody.innerHTML = agentRowsBody();
      return;
    }
  }
  renderAgents();
}

function agentsInputBusy() {
  const el = document.activeElement;
  return !!el?.closest?.('#page-agents input, #page-agents select, #page-agents textarea');
}

function agentsBindPaintWait() {
  const page = document.getElementById('page-agents');
  if (!page || page.dataset.paintWait) return;
  page.dataset.paintWait = '1';
  page.addEventListener('focusout', () => {
    if (!_agentsPaintWait) return;
    setTimeout(() => {
      if (agentsInputBusy()) return;
      _agentsPaintWait = false;
      renderAgents();
    }, 0);
  });
}

function agentEsc(value) {
  return typeof escapeHtml === 'function' ? escapeHtml(value ?? '') : String(value ?? '');
}

function agentRoleLabel(role) {
  const map = {
    agent: t('agent.role.agent'),
    qc: 'QC',
    firm_admin: t('agent.role.firm_admin'),
    field_agent: t('agent.role.field'),
    super_admin: t('agent.role.super'),
    admin: 'Admin',
  };
  return map[role] || role || '';
}

function agentStatusLabel(status) {
  const key = {
    ready: 'agent.status.ready',
    on_call: 'agent.status.on_call',
    wrapping: 'agent.status.wrapping',
    break: 'agent.status.break',
    offline: 'agent.status.offline',
  }[status];
  return key ? t(key) : (status || '');
}

function agentStatusColor(status) {
  return ({
    ready: 'var(--green)',
    on_call: 'var(--accent-text)',
    wrapping: 'var(--yellow)',
    break: 'var(--yellow)',
    offline: 'var(--text-3)',
  })[status] || 'var(--text-3)';
}

function agentSeenFresh(sess) {
  const seenMs = typeof OPS_SEEN_MS === 'number' ? OPS_SEEN_MS : 90000;
  const at = new Date(sess?.last_seen || sess?.updated_at || 0).getTime();
  return Number.isFinite(at) && (Date.now() - at) <= seenMs;
}

function agentLiveStatus(sess) {
  if (typeof mbLiveEffectiveStatus === 'function') return mbLiveEffectiveStatus(sess);
  if (!sess || !agentSeenFresh(sess)) return 'offline';
  const st = String(sess.status || '');
  return ['ready', 'on_call', 'wrapping', 'break'].includes(st) ? st : 'offline';
}

function agentSeesCamp(camp, userId) {
  if (typeof mbUserSeesCampaign === 'function') return mbUserSeesCampaign(camp, userId);
  return true;
}

function agentFirmCamps(user) {
  return (_agentCamps || []).filter((c) => !user?.firm_id || !c.firm_id || String(c.firm_id) === String(user.firm_id));
}

function agentCampsFor(user) {
  return agentFirmCamps(user).filter((c) => agentSeesCamp(c, user?.id));
}

function agentCampNames(user) {
  return agentCampsFor(user).map((c) => String(c.name || '').trim()).filter(Boolean);
}

function agentCountText(map, id) {
  if (!map) return '—';
  return String(map[String(id)] || 0);
}

function agentCountMap(rows) {
  if (!Array.isArray(rows)) return null;
  const map = {};
  rows.forEach((r) => {
    const id = String(r?.agent_id || '');
    if (!id) return;
    map[id] = (map[id] || 0) + 1;
  });
  return map;
}

function agentTodayLine(user) {
  const calls = agentCountText(_agentCallMap, user?.id);
  const appts = agentCountText(_agentApptMap, user?.id);
  return `${calls} ${t('agent.today.calls')} · ${appts} ${t('agent.today.appts')}`;
}

function agentGoalRing(user) {
  if (!_agentApptMap || !['agent', 'field_agent'].includes(String(user?.role || 'agent'))) return '';
  const appts = Number(_agentApptMap[String(user.id)] || 0);
  const calls = Number(_agentCallMap?.[String(user.id)] || 0);
  const goal = parseInt(localStorage.getItem('mb_daily_goal') || '5', 10) || 5;
  const pct = Math.min(1, appts / goal);
  const r = 17;
  const c = 2 * Math.PI * r;
  const color = pct >= 1 ? '#16a34a' : pct >= 0.5 ? '#2563eb' : '#f59e0b';
  const conv = calls ? Math.round((appts / calls) * 100) : 0;
  const title = `${t('agent.goal.ring')}: ${appts}/${goal} · ${t('agent.goal.conv')} %${conv}`;
  return `<div class="agent-goal" title="${agentEsc(title)}"><svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="${r}" fill="none" stroke="var(--border)" stroke-width="5"/><circle cx="22" cy="22" r="${r}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(c * pct).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 22 22)"/></svg><b>${appts}<small>/${goal}</small></b><span>%${conv}</span></div>`;
}

function agentRowText(user) {
  const sess = _agentSessById[user?.id];
  const status = agentLiveStatus(sess);
  return {
    name: user?.name || '',
    email: user?.email || '',
    role: agentRoleLabel(user?.role),
    status: agentStatusLabel(status),
    camps: agentCampNames(user).join(', '),
    calls: agentCountText(_agentCallMap, user?.id),
    appts: agentCountText(_agentApptMap, user?.id),
    active: user?.is_active === false ? t('agent.passive') : t('agent.active'),
  };
}

function agentMatch(text, query) {
  if (typeof campMatch === 'function') return campMatch(text, query);
  const q = String(query || '').trim().toLocaleLowerCase('tr-TR');
  if (!q) return true;
  return String(text || '').toLocaleLowerCase('tr-TR').includes(q);
}

function agentVisibleList() {
  const q = _agentSearch.toLocaleLowerCase('tr-TR');
  const rows = (_agentUsers || []).filter((u) => {
    if (q) {
      const blob = `${u.name || ''} ${u.email || ''}`.toLocaleLowerCase('tr-TR');
      if (!blob.includes(q)) return false;
    }
    if (_agentRole && u.role !== _agentRole) return false;
    if (_agentActive === 'true' && u.is_active === false) return false;
    if (_agentActive === 'false' && u.is_active !== false) return false;
    const status = agentLiveStatus(_agentSessById[u.id]);
    if (_agentStatus && status !== _agentStatus) return false;
    if (_agentCamp && !agentCampsFor(u).some((c) => String(c.id) === String(_agentCamp))) return false;
    const text = agentRowText(u);
    return Object.entries(_agentColFilters).every(([key, raw]) => !key || agentMatch(text[key] || '', raw));
  });
  rows.sort((a, b) => (a.is_active === false) - (b.is_active === false));
  return rows;
}

function agentFacetSelect(id, label, value, options) {
  const opts = options.map(([v, text]) => `<option value="${agentEsc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${agentEsc(v === '' ? `${label}: ${text}` : text)}</option>`).join('');
  return `<select class="form-input" id="${id}" aria-label="${agentEsc(label)}" onchange="setAgentFacet(this.dataset.facet, this.value)" data-facet="${id.replace('agents-f-', '')}">${opts}</select>`;
}

function paintAgentFacets() {
  const host = document.getElementById('agents-filters');
  if (!host) return;
  const all = t('agent.filter.all');
  const roles = [['', all], ['agent', t('agent.role.agent')], ['qc', 'QC'], ['firm_admin', t('agent.role.firm_admin')], ['field_agent', t('agent.role.field')], ['super_admin', t('agent.role.super')]];
  const statuses = [['', all], ['ready', t('agent.status.ready')], ['on_call', t('agent.status.on_call')], ['wrapping', t('agent.status.wrapping')], ['break', t('agent.status.break')], ['offline', t('agent.status.offline')]];
  const camps = [['', all]].concat((_agentCamps || []).map((c) => [c.id, c.name || c.id]));
  const active = [['', all], ['true', t('agent.active')], ['false', t('agent.passive')]];
  host.innerHTML = [
    agentFacetSelect('agents-f-role', t('agent.filter.role'), _agentRole, roles),
    agentFacetSelect('agents-f-status', t('agent.filter.status'), _agentStatus, statuses),
    agentFacetSelect('agents-f-camp', t('agent.filter.camp'), _agentCamp, camps),
    agentFacetSelect('agents-f-active', t('agent.filter.active'), _agentActive, active),
  ].join('');
}

function agentColDefs() {
  return [
    { key: 'name', label: t('agent.col.name') },
    { key: 'email', label: t('agent.col.email') },
    { key: 'role', label: t('agent.col.role') },
    { key: 'status', label: t('agent.col.status') },
    { key: 'camps', label: t('agent.col.camps') },
    { key: 'calls', label: t('agent.col.calls'), num: true },
    { key: 'appts', label: t('agent.col.appts'), num: true },
    { key: 'active', label: t('agent.col.active') },
    { key: '', label: '' },
  ];
}

const AGENT_AV_COLORS = ['#7c3aed', '#2563eb', '#0d9488', '#d97706', '#db2777', '#4f46e5', '#059669', '#0891b2'];
function agentAvatarColor(user) {
  const s = String(user?.id || user?.name || '');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AGENT_AV_COLORS[h % AGENT_AV_COLORS.length];
}

function agentCardMarkup(user) {
  const text = agentRowText(user);
  const status = agentLiveStatus(_agentSessById[user.id]);
  const color = agentStatusColor(status);
  const camps = text.camps || t('agent.no_campaign');
  const initial = String(user.name || '?').charAt(0);
  return `<div class="agent-card-item${user.is_active === false ? ' is-off' : ''}" style="position:relative;cursor:pointer;" onclick="if (event.target.closest('button')) return; openEditAgentModal('${user.id}')">
<div class="agent-av-lg" style="background:${user.is_active === false ? 'var(--text-3)' : agentAvatarColor(user)};">${agentEsc(initial)}</div>
<div class="agent-info-lg" style="flex:1;">
<div class="name">${agentEsc(user.name || '')}</div>
<div style="font-size:11px;color:var(--text-3);">${agentEsc(user.email || '')}${user.sip_extension ? ` · ${agentEsc(t('agent.ext'))} ${agentEsc(user.sip_extension)}` : ''}</div>
<button type="button" class="agent-camps-hit" title="${agentEsc(t('agent.camp.title'))}" onclick="event.stopPropagation();openAgentCampaigns('${user.id}')">${agentEsc(camps)}</button>
<div class="agent-today" title="${agentEsc(t('agent.today.hint'))}">${agentEsc(agentTodayLine(user))}</div>
<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;"><button type="button" class="btn btn-ghost btn-sm" onclick="event.stopPropagation();openAgentCampaigns('${user.id}')">${agentEsc(t('agent.campaigns'))}</button>${typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin() ? `<button type="button" class="btn btn-ghost btn-sm" onclick="event.stopPropagation();openPayCategoryMonths('${user.id}')">${agentEsc(t('muh.cat.col'))}</button>` : ''}</div>
${user.role === 'qc' ? `<div class="agent-qc-scope">${agentEsc(t('qc.scope.short'))}: ${agentEsc(typeof qcAgentScopeLabel === 'function' ? qcAgentScopeLabel(user) : '')}</div>` : ''}
</div>
<div class="agent-card-side">
${agentGoalRing(user)}
<span style="font-size:10px;padding:2px 7px;border-radius:10px;background:var(--accent-soft);color:var(--accent-text);font-weight:700;">${agentEsc(text.role)}</span>
${typeof agentPayCatName === 'function' && agentPayCatName(user) ? `<div style="font-size:10px;color:var(--text-3);">${agentEsc(t('muh.cat.col'))}: ${agentEsc(agentPayCatName(user))}</div>` : ''}
<div style="display:flex;align-items:center;gap:4px;font-size:11px;color:${color};">
<div style="width:7px;height:7px;border-radius:50%;background:${color};"></div>
${agentEsc(text.status)}
</div>
</div>
</div>`;
}

function agentRowsBody() {
  const defs = agentColDefs();
  const visible = agentVisibleList();
  if (!visible.length) {
    const msg = _agentUsers.length ? t('agent.filter.empty') : t('agent.empty');
    return `<tr class="camp-filter-empty"><td colspan="${defs.length}">${agentEsc(msg)}</td></tr>`;
  }
  return visible.map((u) => {
    const text = agentRowText(u);
    const status = agentLiveStatus(_agentSessById[u.id]);
    const color = agentStatusColor(status);
    const camps = text.camps || t('agent.no_campaign');
    const cells = {
      name: `<td><span class="camp-row-name" title="${agentEsc(u.name || '')}">${agentEsc(u.name || '')}</span>${u.role === 'qc' ? `<div class="agent-qc-scope">${agentEsc(t('qc.scope.short'))}: ${agentEsc(typeof qcAgentScopeLabel === 'function' ? qcAgentScopeLabel(u) : '')}</div>` : ''}</td>`,
      email: `<td>${agentEsc(u.email || '')}</td>`,
      role: `<td>${agentEsc(text.role)}${typeof agentPayCatName === 'function' && agentPayCatName(u) ? `<div style="font-size:10px;color:var(--text-3);">${agentEsc(t('muh.cat.col'))}: ${agentEsc(agentPayCatName(u))}</div>` : ''}</td>`,
      status: `<td style="color:${color};">${agentEsc(text.status)}</td>`,
      camps: `<td class="agent-camps-cell" title="${agentEsc(t('agent.camp.title'))}" onclick="event.stopPropagation();openAgentCampaigns('${u.id}')">${agentEsc(camps)}</td>`,
      calls: `<td class="num" title="${agentEsc(t('agent.today.hint'))}">${agentEsc(text.calls)}</td>`,
      appts: `<td class="num" title="${agentEsc(t('agent.today.hint'))}">${agentEsc(text.appts)}</td>`,
      active: `<td>${agentEsc(text.active)}</td>`,
      '': `<td onclick="event.stopPropagation()"><div class="agent-row-actions">
<button type="button" class="btn btn-ghost btn-sm" onclick="openAgentCampaigns('${u.id}')">${agentEsc(t('agent.campaigns'))}</button>
${typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin() ? `<button type="button" class="btn btn-ghost btn-sm" onclick="openPayCategoryMonths('${u.id}')">${agentEsc(t('muh.cat.col'))}</button>` : ''}
</div></td>`,
    };
    return `<tr class="camp-row${u.is_active === false ? ' is-off' : ''}" onclick="if (event.target.closest('button, .agent-camps-cell')) return; openEditAgentModal('${u.id}')">${defs.map((col) => cells[col.key] || '').join('')}</tr>`;
  }).join('');
}

function renderAgentRows() {
  const defs = agentColDefs();
  const head = defs.map((col) => {
    const filter = col.key
      ? `<input class="camp-col-filter" value="${agentEsc(_agentColFilters[col.key] || '')}" oninput="setAgentColFilter('${col.key}', this.value)" onclick="event.stopPropagation()" onkeydown="event.stopPropagation()">`
      : '';
    return `<th class="${col.num ? 'num' : ''}">${agentEsc(col.label)}${filter}</th>`;
  }).join('');
  return `<div class="camp-rows-wrap"><table class="camp-rows"><thead><tr>${head}</tr></thead><tbody>${agentRowsBody()}</tbody></table></div>`;
}

function renderAgents() {
  const grid = document.getElementById('agents-grid');
  if (!grid) return;
  paintAgentViewToggle();
  if (!_agentUsers.length) {
    grid.innerHTML = `<div style="color:var(--text-3);padding:32px;font-size:13px;">${agentEsc(t('agent.empty'))}</div>`;
    return;
  }
  if (agentViewMode() === 'rows') {
    grid.innerHTML = renderAgentRows();
    return;
  }
  const visible = agentVisibleList();
  if (!visible.length) {
    grid.innerHTML = `<div style="color:var(--text-3);padding:32px;font-size:13px;">${agentEsc(t('agent.filter.empty'))}</div>`;
    return;
  }
  grid.innerHTML = visible.map(agentCardMarkup).join('');
}

async function agentFetchCounts(ff) {
  const day = typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().slice(0, 10);
  if (typeof sb !== 'function' || typeof mbUnpackCallPack !== 'function') return null;
  const gte = typeof mbInstantGte === 'function' ? mbInstantGte(day) : `${day}T00:00:00`;
  const lte = typeof mbInstantLte === 'function' ? mbInstantLte(day) : `${day}T23:59:59`;
  let firm = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  if (!firm) {
    const hit = String(ff || '').match(/firm_id=eq\.([0-9a-f-]{36})/i);
    if (hit) firm = hit[1];
  }
  let pack = null;
  try {
    const raw = await sb('rpc/mb_dash_call_pack', {
      method: 'POST',
      timeoutMs: 4000,
      body: JSON.stringify({
        p_from: gte,
        p_to: lte,
        p_firm: firm || null,
        p_agent: null,
        p_grain: 'hour',
        p_termin_only: false,
        p_ai: false,
        p_detail: true,
      }),
    });
    pack = mbUnpackCallPack(raw);
  } catch (_) {
    return null;
  }
  if (!pack) return null;
  const calls = {};
  const appts = {};
  (pack.agents || []).forEach((row) => {
    const id = String(row?.id || '');
    if (!id) return;
    calls[id] = Number(row.n) || 0;
    appts[id] = Number(row.termin) || 0;
  });
  return { calls, appts };
}

function agentStoreSessions(rows) {
  _agentSessById = {};
  (rows || []).forEach((s) => { if (s?.agent_id) _agentSessById[s.agent_id] = s; });
}

async function agentsRefreshLive() {
  const page = document.getElementById('page-agents');
  if (!page?.classList.contains('active')) {
    agentsStopPoll();
    return;
  }
  if (typeof mbSbCongested === 'function' && mbSbCongested()) return;
  const gen = _agentsLoadGen;
  const ff = typeof getFirmFilter === 'function' ? getFirmFilter('&') : '';
  try {
    const soft = { timeoutMs: 4000, optional: true };
    const [sessions, counts] = await Promise.all([
      sb(`agent_sessions?select=agent_id,status,campaign_id,last_seen,updated_at${ff}`, soft).catch(() => null),
      agentFetchCounts(ff),
    ]);
    if (gen !== _agentsLoadGen) return;
    if (Array.isArray(sessions) && !(typeof mbIsBusyEmpty === 'function' && mbIsBusyEmpty(sessions))) {
      agentStoreSessions(sessions);
    }
    if (counts) {
      _agentCallMap = counts.calls;
      _agentApptMap = counts.appts;
    }
  } catch (e) {}
  if (gen !== _agentsLoadGen) return;
  if (agentsInputBusy()) {
    _agentsPaintWait = true;
    return;
  }
  renderAgents();
}

async function loadAgents() {
  const gen = ++_agentsLoadGen;
  agentsBindPaintWait();
  renderFirmSelector('agents-firm-selector', loadAgents);
  paintAgentViewToggle();
  const grid = document.getElementById('agents-grid');
  try {
    const ff = getFirmFilter('&');
    const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
    const quick = { timeoutMs: 4000 };
    const [users, camps, sessions, scopeFirms, scopeCustomers, sipRows] = await Promise.all([
      sb(`users?select=id,name,email,role,is_active,firm_id,payroll_category_id${ff}&role=in.(agent,qc,firm_admin,field_agent,super_admin)&order=name.asc`, quick),
      sb(`campaigns?select=id,name,firm_id,personnel_off:settings->personnel_off${ff}&order=name.asc`, quick),
      sb(`agent_sessions?select=agent_id,status,campaign_id,last_seen,updated_at${ff}`, quick),
      sb(fid ? `firms?id=eq.${fid}&select=id,settings:settings_public` : 'firms?select=id,settings:settings_public', quick).catch(() => []),
      sb(fid
        ? `customers?firm_id=eq.${fid}&is_active=eq.true&select=id,name,code,firm_id&order=name.asc`
        : 'customers?is_active=eq.true&select=id,name,code,firm_id&order=name.asc&limit=400', quick).catch(() => []),
      sb(`user_sip?select=user_id,extension${ff}`, quick).catch(() => []),
    ]);
    if (gen !== _agentsLoadGen) return;
    window._agentCustomers = scopeCustomers || [];
    window._agentQcScopeByFirm = {};
    window._agentQcJobSeeByFirm = {};
    window._agentPayCatByFirm = {};
    window._agentPayCatsByFirm = {};
    (scopeFirms || []).forEach((firm) => {
      const raw = firm.settings?.payroll?.salary_categories || [];
      const list = typeof _mEffectiveCategories === 'function'
        ? _mEffectiveCategories({ salary_categories: raw }, firm.id)
        : raw;
      const map = {};
      list.forEach((c) => {
        if (c?.id) map[c.id] = c.name || c.id;
      });
      window._agentPayCatByFirm[firm.id] = map;
      window._agentPayCatsByFirm[firm.id] = list;
      window._agentQcScopeByFirm[firm.id] = firm.settings?.qc_customer_scope || {};
      window._agentQcJobSeeByFirm[firm.id] = firm.settings?.qc_job_see || {};
    });
    const extById = {};
    (sipRows || []).forEach((row) => { if (row?.user_id) extById[row.user_id] = row.extension || ''; });
    _agentUsers = (users || []).map((user) => ({ ...user, sip_extension: extById[user.id] || '' }));
    _agentCamps = (camps || []).map((camp) => ({
      ...camp,
      settings: { personnel_off: camp.personnel_off || camp.settings?.personnel_off || [] },
    })).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'tr'));
    agentStoreSessions(sessions || []);
    const search = document.getElementById('agents-search');
    if (search && search.value !== _agentSearch) search.value = _agentSearch;
    paintAgentFacets();
    renderAgents();
    if (document.getElementById('page-agents')?.classList.contains('active')) agentsStartPoll();
    const counts = await agentFetchCounts(ff);
    if (gen !== _agentsLoadGen || !counts) return;
    _agentCallMap = counts.calls;
    _agentApptMap = counts.appts;
    renderAgents();
  } catch (e) {
    console.error(e);
    if (gen !== _agentsLoadGen || !grid) return;
    if (_agentUsers.length) {
      if (typeof toast === 'function') toast(e?.message || t('agx.list.refreshFail'), 'err');
      renderAgents();
      return;
    }
    grid.innerHTML = `<div style="color:var(--red);padding:24px;">${t('ui.error_prefix')}${agentEsc(e?.message || t('ui.unknown_error'))}</div>`;
  }
}

function paintAgentCampaignList(userId) {
  const box = document.querySelector('#m-agent-camps #agent-page-camp-list');
  const user = (_agentUsers || []).find((u) => String(u.id) === String(userId));
  if (!box || !user) return;
  const camps = agentFirmCamps(user);
  if (!camps.length) {
    box.innerHTML = `<div style="color:var(--text-3);font-size:12px;">${agentEsc(t('agent.camp.empty'))}</div>`;
    return;
  }
  box.innerHTML = camps.map((c) => {
    const on = agentSeesCamp(c, user.id);
    return `<label style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:var(--bg-3);border-radius:8px;cursor:pointer;">
<input type="checkbox" ${on ? 'checked' : ''} onchange="agentCampaignToggle('${user.id}','${c.id}', this.checked)" style="width:16px;height:16px;">
<span style="font-size:13px;font-weight:700;">${agentEsc(c.name || '')}</span>
</label>`;
  }).join('');
}

function openAgentCampaigns(userId) {
  const user = (_agentUsers || []).find((u) => String(u.id) === String(userId));
  if (!user) {
    if (typeof toast === 'function') toast(t('agent.camp.empty'), 'err');
    return;
  }
  document.getElementById('m-agent-camps')?.remove();
  const modal = document.createElement('div');
  modal.id = 'm-agent-camps';
  modal.className = 'modal-overlay open';
  modal.style.zIndex = '1400';
  modal.innerHTML = `<div class="modal" style="max-width:460px;">
<div class="modal-hdr">
<div class="modal-title"><i class="ph ph-megaphone"></i> ${agentEsc(t('agent.camp.title'))}</div>
<button class="modal-close" onclick="this.closest('.modal-overlay').remove()">✕</button>
</div>
<div style="padding:16px 20px;display:flex;flex-direction:column;gap:10px;">
<div style="font-size:13px;font-weight:700;">${agentEsc(user.name || '')}</div>
<div id="agent-page-camp-list" style="display:flex;flex-direction:column;gap:6px;max-height:360px;overflow:auto;"></div>
</div>
</div>`;
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
  paintAgentCampaignList(userId);
}

async function agentCampaignToggle(userId, campId, on) {
  const camp = (_agentCamps || []).find((c) => String(c.id) === String(campId));
  if (!camp || !userId) return;
  const off = new Set(typeof mbPersonnelOff === 'function' ? mbPersonnelOff(camp) : []);
  if (on) off.delete(String(userId));
  else off.add(String(userId));
  const existing = typeof getCampSettings === 'function' ? getCampSettings(camp) : (camp.settings && typeof camp.settings === 'object' ? camp.settings : {});
  const merged = { ...existing, personnel_off: [...off] };
  try {
    await sb(`campaigns?id=eq.${campId}`, {
      method: 'PATCH', prefer: 'return=minimal',
      body: JSON.stringify({ settings: merged }),
    });
    camp.settings = merged;
    if (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) {
      const live = campaigns.find((c) => String(c.id) === String(campId));
      if (live) live.settings = merged;
    }
    if (on) {
      await sb('agent_campaigns', {
        method: 'POST', prefer: 'return=minimal',
        body: JSON.stringify({ agent_id: userId, campaign_id: campId, firm_id: camp.firm_id || currentUser?.firm_id }),
      }).catch(() => {});
    } else {
      await sb(`agent_campaigns?agent_id=eq.${userId}&campaign_id=eq.${campId}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
    }
    if (typeof toast === 'function') toast(t('agent.camp.saved'), 'ok');
    renderAgents();
    paintAgentCampaignList(userId);
  } catch (e) {
    if (typeof toast === 'function') toast(e?.message || t('camp.err'), 'err');
    paintAgentCampaignList(userId);
  }
}

async function canManageFieldAgents(targetFirmId) {
  if (mbIsSuperAdmin() || currentUser?.role === 'admin') return true;
  if (currentUser?.role !== 'firm_admin') return false;
  const fid = targetFirmId || currentUser?.firm_id;
  if (!fid) return false;
  try {
    const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    return !!firms?.[0]?.settings?.fieldService?.can_manage_agents;
  } catch (e) {
    return false;
  }
}

function _safeErrorText(e) {
  const t = String(e?.message || e || '');
  if (t.includes('duplicate key') || t.includes('already exists') || t.includes('users_email_key')) {
    return (typeof window.t === 'function' ? window.t('agent.err.dup_user') : null) || 'Bu kullanıcı adı zaten kayıtlı.';
  }
  if (t.includes('users_role_check')) {
    return window.t('agx.err.roleCheck');
  }
  if (t.includes('Password') || t.includes('password')) {
    return window.t('agx.err.passInvalid');
  }
  return t || window.t('ui.unknown_error');
}

function _validateUserPassword(pass, isNew) {
  const p = String(pass || '');
  if (isNew && !p) return t('agx.err.passRequired');
  if (p && p.length < 6) return t('agx.err.passMin');
  return '';
}

async function syncFieldAgentRoleOption(prefillRole, targetFirmId, selectId = 'am-role') {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const can = await canManageFieldAgents(targetFirmId);
  const has = [...sel.options].some((o) => o.value === 'field_agent');
  if (can && !has) {
    const o = document.createElement('option');
    o.value = 'field_agent';
    o.textContent = typeof firmRoleLabel === 'function' ? firmRoleLabel('field_agent') : t('agent.role.field');
    sel.appendChild(o);
    if (prefillRole === 'field_agent') sel.value = 'field_agent';
  }
  if (!can && has) {
    if (sel.value === 'field_agent') sel.value = 'agent';
    [...sel.options].forEach((o) => {
      if (o.value === 'field_agent') o.remove();
    });
  }
}

function _agentModal(userId, prefill) {
  const isEdit = !!userId;
  document.getElementById('m-agent-mgr')?.remove();
  const modal = document.createElement('div');
  modal.id = 'm-agent-mgr'; modal.className = 'modal-overlay open';
  const showFieldOpt = mbIsSuperAdmin() || currentUser?.role === 'admin';
  const canAssignSuper = mbIsSuperAdmin();
  modal.innerHTML = `
<div class="modal" style="max-width:460px;">
<div class="modal-hdr">
<div class="modal-title"><i class="ph ph-user-circle"></i> ${isEdit ? t('agent.edit.title') : t('agent.new.title')}</div>
<button class="modal-close" onclick="this.closest('.modal-overlay').remove()">✕</button>
</div>
<div style="padding:16px 20px;display:flex;flex-direction:column;gap:12px;">
<div class="form-grid">
<div class="form-row"><label class="form-label">${t('agx.f.fullName')} *</label>
<input class="form-input" id="am-name" value="${prefill?.name||''}" placeholder="Kürşat Şahan"></div>
<div class="form-row"><label class="form-label">${t('agent.col.email')} *</label>
<input class="form-input" id="am-email" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" value="${prefill?.email||''}" placeholder="kursat" ${isEdit?'readonly style="opacity:.6;"':''}></div>
</div>
${!isEdit ? `<div class="form-row"><label class="form-label">${t('login.password')} *</label>
<input class="form-input" id="am-pass" type="password" placeholder="${t('agx.f.passMinPh')}"></div>` : `
<div class="form-row"><label class="form-label">${t('agx.f.newPass')} <span style="color:var(--text-3)">${t('agx.f.passKeep')}</span></label>
<input class="form-input" id="am-pass" type="password" placeholder="••••••••"></div>`}
<div class="form-grid">
<div class="form-row"><label class="form-label">${t('agent.col.role')}</label>
<select class="form-input" id="am-role">
<option value="agent" ${prefill?.role==='agent'?'selected':''}>${t('agent.role.agent')}</option>
<option value="qc" ${prefill?.role==='qc'?'selected':''}>QC</option>
<option value="firm_admin" ${prefill?.role==='firm_admin'?'selected':''}>${t('agent.role.firm_admin')}</option>
${showFieldOpt ? `<option value="field_agent" ${prefill?.role==='field_agent'?'selected':''}>${t('agent.role.field')}</option>` : ''}
${canAssignSuper ? `<option value="super_admin" ${prefill?.role==='super_admin'?'selected':''}>${t('agent.role.super')}</option>` : ''}
</select></div>
<div class="form-row"><label class="form-label">${t('agent.col.status')}</label>
<select class="form-input" id="am-active">
<option value="true" ${prefill?.is_active!==false?'selected':''}>${t('agent.active')}</option>
<option value="false" ${prefill?.is_active===false?'selected':''}>${t('agent.passive')}</option>
</select></div>
</div>
${!isEdit ? `<div class="form-row"><label class="form-label">${t('mesai.plan.firm')}</label>
<select class="form-input" id="am-firm">
${(_allFirms||[]).map(f=>`<option value="${f.id}">${f.name}</option>`).join('')}
${!(_allFirms||[]).length ? `<option value="${currentUser.firm_id}">${escapeHtml(currentUser.firm_name || t('mesai.plan.firm'))}</option>` : ''}
</select></div>` : ''}
<div id="am-paycat-wrap"></div>
${isEdit ? `<div id="am-qc-scope" ${prefill?.role === 'qc' ? '' : 'hidden'}></div>` : ''}
</div>
<div class="modal-footer">
${isEdit ? `<button class="btn btn-ghost" style="margin-right:auto;color:var(--red);" onclick="confirmDeleteAgent('${userId}')"><i class="ph ph-trash"></i> ${t('muh.del')}</button>` : ''}
<button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">${t('muh.adj.cancel')}</button>
<button class="btn btn-primary" onclick="${isEdit?`saveAgentEdit('${userId}')`:'saveNewAgent()'}">${t('muh.adj.save')}</button>
</div>
</div>`;
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
  const targetFirmId = document.getElementById('am-firm')?.value || prefill?.firm_id || currentUser?.firm_id;
  syncFieldAgentRoleOption(prefill?.role, targetFirmId);
  const firmSel = document.getElementById('am-firm');
  if (firmSel) {
    firmSel.onchange = () => {
      syncFieldAgentRoleOption(prefill?.role, firmSel.value);
      if (typeof muhFillPayCategorySelect === 'function') muhFillPayCategorySelect(prefill);
    };
  }
  if (typeof muhFillPayCategorySelect === 'function') muhFillPayCategorySelect(prefill);
  const roleSel = document.getElementById('am-role');
  const showQcScope = () => {
    const host = document.getElementById('am-qc-scope');
    if (!host) return;
    const on = roleSel?.value === 'qc';
    host.hidden = !on;
    if (on && host.dataset.loaded !== '1' && typeof qcFillAgentScope === 'function') {
      qcFillAgentScope(userId, prefill?.firm_id || currentUser?.firm_id);
    }
  };
  if (roleSel) roleSel.addEventListener('change', showQcScope);
  if (isEdit && prefill?.role === 'qc') showQcScope();
}

function openAddAgentModal() { _agentModal(null, null); }

async function openEditAgentModal(userId) {
  try {
    const users = await sb(`users?id=eq.${userId}&select=id,firm_id,email,name,role,is_active,payroll_category_id,payroll_category_months`).catch(()=>[]);
    const u = users?.[0]; if (!u) return;
    _agentModal(userId, u);
  } catch(e) { toast('Kullanıcı yüklenemedi','err'); }
}

async function saveNewAgent() {
  const name  = document.getElementById('am-name')?.value.trim();
  const email = document.getElementById('am-email')?.value.trim().toLowerCase();
  const pass  = document.getElementById('am-pass')?.value;
  const role  = document.getElementById('am-role')?.value || 'agent';
  const firmId = document.getElementById('am-firm')?.value || currentUser.firm_id;
  if (!name||!email||!pass) { toast(t('agent.err.required') || 'Ad, kullanıcı adı ve şifre zorunlu','err'); return; }
  const pwdErr = _validateUserPassword(pass, true);
  if (pwdErr) { toast(pwdErr, 'err'); return; }
  if (role === 'field_agent' && !(await canManageFieldAgents(firmId))) {
    toast('Saha elemanı ekleme yetkiniz yok','err');
    return;
  }
  if (mbIsSuperAdmin(role) && !mbIsSuperAdmin()) {
    toast('Süper Admin rolünü sadece Süper Admin verebilir','err');
    return;
  }
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/create_user_with_password`,{
      method:'POST',
      headers: mbAuthHeaders(),
      body:JSON.stringify({p_firm_id:firmId,p_email:email,p_password:pass,p_name:name,p_role:role})
    });
    if (!res.ok) throw new Error(await res.text());
    if (typeof logAuditEvent === 'function') await logAuditEvent('user_created', 'user', email, { role, firm_id: firmId });
    const paycat = document.getElementById('am-paycat')?.value || '';
    if (paycat) {
      const found = await sb(`users?email=eq.${encodeURIComponent(email)}&select=id`).catch(() => []);
      if (found?.[0]?.id) {
        await sb(`users?id=eq.${found[0].id}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ payroll_category_id: paycat }) });
      }
    }
    document.getElementById('m-agent-mgr')?.remove();
    await loadAgents();
    toast('Kullanıcı oluşturuldu ✓','ok');
  } catch(e) { toast('Hata: '+_safeErrorText(e),'err'); }
}

async function saveAgentEdit(userId) {
  const name   = document.getElementById('am-name')?.value.trim();
  const pass   = document.getElementById('am-pass')?.value;
  const role   = document.getElementById('am-role')?.value;
  const active = document.getElementById('am-active')?.value === 'true';
  if (!name) { toast(t('agx.err.nameRequired'),'err'); return; }
  const pwdErr = _validateUserPassword(pass, false);
  if (pwdErr) { toast(pwdErr, 'err'); return; }
  if (role === 'field_agent' && !(await canManageFieldAgents(currentUser?.firm_id))) {
    toast('Saha elemanı rolü için yetkiniz yok','err');
    return;
  }
  if (mbIsSuperAdmin(role) && !mbIsSuperAdmin()) {
    toast('Süper Admin rolünü sadece Süper Admin verebilir','err');
    return;
  }
  try {
    const patch = { name, role, is_active: active };
    const paycat = document.getElementById('am-paycat');
    if (paycat) patch.payroll_category_id = paycat.value || null;
    await sb(`users?id=eq.${userId}`,{method:'PATCH',prefer:'return=minimal',
      body:JSON.stringify(patch)});
    if (pass) {
      const r = await fetch(`${SB_URL}/rest/v1/rpc/reset_user_password`,{
        method:'POST',
        headers: mbAuthHeaders(),
        body:JSON.stringify({p_user_id:userId,p_new_password:pass})
      });
      if (!r.ok) throw new Error(await r.text());
      if (typeof logAuditEvent === 'function') await logAuditEvent('user_password_reset', 'user', userId, {});
    }
    if (typeof logAuditEvent === 'function') await logAuditEvent('user_updated', 'user', userId, { role, active });
    const scopeHost = document.getElementById('am-qc-scope');
    if (scopeHost?.dataset.loaded === '1' && typeof qcCommitUserScope === 'function') {
      const next = role === 'qc' ? qcReadScopeEditor(scopeHost, userId) : null;
      await qcCommitUserScope(scopeHost.dataset.firm, userId, next);
    }
    document.getElementById('m-agent-mgr')?.remove();
    await loadAgents();
    toast('Güncellendi ✓','ok');
  } catch(e) { toast('Hata: '+_safeErrorText(e),'err'); }
}

async function confirmDeleteAgent(userId) {
  if (!(await mbConfirm('Bu kullanıcıyı silmek istediğinize emin misiniz?', t('agx.user.deleteTitle')))) return;
  try {
    await sb(`users?id=eq.${userId}`,{method:'DELETE',prefer:'return=minimal'});
    if (typeof logAuditEvent === 'function') await logAuditEvent('user_deleted', 'user', userId, {});
    document.getElementById('m-agent-mgr')?.remove();
    await loadAgents();
    toast('Kullanıcı silindi','ok');
  } catch(e) { toast(t('agx.err.deleteFail')+e.message,'err'); }
}

async function openAssignModal() {
  if (!currentCampId) return;
  const ff = getFirmFilter('&');
  try {
    const users = await sb(`users?select=id,name,email,role${ff}&role=eq.agent&is_active=eq.true&order=name.asc`) || [];
    const sel = document.getElementById('assign-sel');
    if (sel) {
      sel.innerHTML = `<option value="">${t('agent.assign.pick_one')}</option>` +
        users.map(u=>`<option value="${u.id}">${u.name} (${u.email})</option>`).join('');
    }
  } catch(e) {}
  openModal('m-assign');
}

async function assignAgent() {
  const id = document.getElementById('assign-sel').value;
  if (!id||!currentCampId) { toast(t('agent.assign.pick'),'err'); return; }
  const camp = campaigns.find(c=>c.id===currentCampId);
  try {
    await sb('agent_campaigns',{method:'POST',prefer:'return=minimal',
      body:JSON.stringify({
        agent_id:id, campaign_id:currentCampId,
        firm_id: camp?.firm_id || currentUser.firm_id
      })
    });
    closeModal('m-assign');
    toast(t('agent.assign.added'),'ok');
    await loadCampaigns({ force: true });
    openCampDetail(currentCampId, { keepTab: true });
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

async function removeAgent(agentId, campId) {
  try {
    await sb(`agent_campaigns?agent_id=eq.${agentId}&campaign_id=eq.${campId}`,{method:'DELETE',prefer:'return=minimal'});
    toast(t('agent.assign.removed'),'ok');
    await loadCampaigns({ force: true });
    openCampDetail(campId, { keepTab: true });
  } catch(e) {}
}

// ── Firma Yönetimi (super_admin) ──────────────
function firmRoleLabel(role) {
  const key = {
    agent: 'firm.role.agent',
    qc: 'firm.role.qc',
    field_agent: 'firm.role.field',
    firm_admin: 'firm.role.firm_admin',
    admin: 'firm.role.admin',
    super_admin: 'firm.role.super',
    ai: 'firm.role.ai',
  }[role];
  return key && typeof t === 'function' ? t(key) : (role || '');
}

function firmPlanLabel(plan) {
  const key = { basic: 'firm.plan.basic', pro: 'firm.plan.pro', enterprise: 'firm.plan.enterprise' }[plan];
  return key && typeof t === 'function' ? t(key) : (plan || '');
}

function firmMoney(amount, cur) {
  if (typeof formatMoney === 'function') return formatMoney(amount, cur);
  const sym = { EUR: '€', USD: '$', TRY: '₺' }[cur] || '';
  return `${sym}${Number(amount || 0).toFixed(2)}`;
}

function firmCurrentPayCat(firm, user) {
  const raw = firm?.settings?.payroll?.salary_categories || [];
  const list = typeof _mEffectiveCategories === 'function'
    ? _mEffectiveCategories({ salary_categories: raw }, firm?.id)
    : raw;
  if (typeof _mCatForMonth === 'function') {
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return _mCatForMonth(user, ym, list)?.name || '';
  }
  return firmPayCatName(firm, user?.payroll_category_id);
}

function agentRememberPayMonths(userId, map, categoryId) {
  const patch = (u) => {
    if (!u || String(u.id) !== String(userId)) return;
    u.payroll_category_months = map;
    u.payroll_category_id = categoryId || null;
  };
  (_agentUsers || []).forEach(patch);
  (window._firmsPageData?.users || []).forEach(patch);
  if (document.getElementById('page-agents')?.classList.contains('active')) renderAgents();
  if (document.getElementById('page-firms')?.classList.contains('active')) renderFirmsList();
}

function firmPayCatName(firm, catId) {
  if (!catId) return '';
  const cats = firm?.settings?.payroll?.salary_categories;
  if (!Array.isArray(cats)) return '';
  const hit = cats.find((c) => c && c.id === catId);
  return hit?.name || '';
}

function firmBalanceLog(firm) {
  const log = firm?.settings?.balance_log;
  return Array.isArray(log) ? log : [];
}

function firmById(id) {
  return (window._firmsPageData?.firms || []).find((f) => f.id === id) || null;
}

function firmLogWhen(ts) {
  try {
    return new Date(ts).toLocaleString('tr-TR', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return '';
  }
}

function labelUserRoleSelect(selectId) {
  const sel = document.getElementById(selectId);
  if (!sel || typeof t !== 'function') return;
  const map = {
    agent: t('firm.role.agent'),
    qc: t('firm.role.qc'),
    field_agent: t('firm.role.field'),
    firm_admin: t('firm.role.firm_admin'),
    admin: t('firm.role.admin'),
    super_admin: t('firm.role.super'),
  };
  [...sel.options].forEach((o) => { if (map[o.value]) o.textContent = map[o.value]; });
}

function applyFirmPlanLabels() {
  const sel = document.getElementById('firm-plan');
  if (!sel) return;
  [...sel.options].forEach((o) => {
    const label = firmPlanLabel(o.value);
    if (label) o.textContent = label;
  });
}

function bindFirmsList() {
  const el = document.getElementById('firms-list');
  if (!el || el.dataset.bound === '1') return;
  el.dataset.bound = '1';
  el.addEventListener('click', onFirmsListClick);
}

function onFirmsListClick(e) {
  const btn = e.target.closest('[data-firm-act]');
  if (btn) {
    const act = btn.dataset.firmAct;
    if (act === 'balance') openBalanceModal(btn.dataset.firmId);
    else if (act === 'ledger') openFirmLedger(btn.dataset.firmId);
    else if (act === 'billing') openFirmBilling(btn.dataset.firmId);
    else if (act === 'user') openUserModal(btn.dataset.firmId);
    else if (act === 'edit') editFirm(btn.dataset.firmId);
    else if (act === 'edit-user') openEditUserModal(btn.dataset.userId);
    else if (act === 'toggle') toggleUserActive(btn.dataset.userId, btn.dataset.active === '1');
    else if (act === 'pass') resetUserPass(btn.dataset.userId, btn.dataset.email || '');
    else if (act === 'paycat' && typeof openPayCategoryMonths === 'function') openPayCategoryMonths(btn.dataset.userId);
    else if (act === 'fold') firmToggleOpen(btn.dataset.firmId);
    else if (act === 'save-fees') void firmSaveFees(btn.dataset.firmId, btn.dataset.kind);
    else if (act === 'invoice') openFirmInvoice(btn.dataset.firmId, btn.dataset.ym, btn.dataset.kind);
    return;
  }
  const row = e.target.closest('[data-user-id]');
  if (row) openEditUserModal(row.dataset.userId);
}

async function loadFirmsPage() {
  const el = document.getElementById('firms-list');
  if (!el) return;
  bindFirmsList();
  const q = document.getElementById('firms-q');
  if (q && typeof t === 'function') q.placeholder = t('firm.search');
  el.innerHTML = `<div class="firm-none">${escapeHtml(t('firm.loading'))}</div>`;
  try {
    const [firms, users] = await Promise.all([
      sb('firms?select=id,name,slug,plan,is_active,created_at,balance,currency,reserved_balance,settings:settings_public&order=created_at.asc'),
      sb('users?select=id,firm_id,name,email,role,is_active,payroll_category_id,payroll_category_months&order=name.asc'),
    ]);
    window._firmsPageData = { firms: firms || [], users: users || [] };
    renderFirmsList();
  } catch (e) {
    el.innerHTML = `<div style="color:var(--red);padding:24px;">${escapeHtml(t('firm.load_fail'))} ${escapeHtml(e.message)}</div>`;
  }
}

const _firmOpen = new Set();

function firmSay(key, fb) {
  const text = typeof t === 'function' ? t(key) : '';
  return !text || text === key ? fb : text;
}

function firmTodayParts() {
  if (typeof mbBillToday === 'function') return mbBillToday();
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  return { y, m, d: now.getDate() };
}

function firmStartParts(firm) {
  const iso = String(firm?.created_at || '');
  const hit = iso.match(/^(\d{4})-(\d{2})/);
  if (!hit) return firmTodayParts();
  return { y: Number(hit[1]), m: Number(hit[2]) };
}

function firmMonthKeys(firm) {
  const start = firmStartParts(firm);
  const now = firmTodayParts();
  const out = [];
  let y = start.y;
  let m = start.m;
  let guard = 0;
  while ((y < now.y || (y === now.y && m <= now.m)) && guard < 120) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    guard += 1;
  }
  if (!out.length) out.push(`${now.y}-${String(now.m).padStart(2, '0')}`);
  return out.reverse();
}

function firmFeeWhen(iso) {
  const date = new Date(iso || 0);
  if (Number.isNaN(date.getTime())) return '';
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  return new Intl.DateTimeFormat(de ? 'de-DE' : 'tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

function firmMonthFace(ym) {
  const hit = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!hit) return ym;
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const date = new Date(Date.UTC(Number(hit[1]), Number(hit[2]) - 1, 1));
  return new Intl.DateTimeFormat(de ? 'de-DE' : 'tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function firmFeeMap(firm, kind) {
  const billing = firm?.settings?.billing;
  const raw = kind === 'number' ? billing?.number_fees : billing?.month_fees;
  return raw && typeof raw === 'object' ? raw : {};
}

function firmFeeAmount(firm, kind, ym) {
  const map = firmFeeMap(firm, kind);
  if (Object.prototype.hasOwnProperty.call(map, ym) && map[ym] !== '' && map[ym] != null) {
    return { amount: Math.max(0, Number(map[ym]) || 0), custom: true };
  }
  const bill = firmBilling(firm);
  return { amount: kind === 'number' ? bill.number_fee : bill.monthly_fee, custom: false };
}

function firmInvoices(firm, kind, ym) {
  const list = firm?.settings?.billing?.invoices;
  if (!Array.isArray(list)) return [];
  return list.filter((row) => row && row.kind === kind && row.ym === ym);
}

function firmFeeLogs(firm, kind) {
  const list = firm?.settings?.billing?.fee_log;
  if (!Array.isArray(list)) return [];
  return list.filter((row) => row && row.kind === kind).slice(-6).reverse();
}

function firmToggleOpen(id) {
  const key = String(id || '');
  if (!key) return;
  if (_firmOpen.has(key)) _firmOpen.delete(key);
  else _firmOpen.add(key);
  renderFirmsList();
}

function firmFeeBlock(firm, kind) {
  const title = kind === 'number' ? firmSay('firm.num.title', 'Numara ücreti') : firmSay('firm.fee.title', 'Aylık ödeme');
  const hint = kind === 'number'
    ? firmSay('firm.num.hint', 'Başladığı aydan bugüne. Bir ay 20, sonraki ay 10 olabilir.')
    : firmSay('firm.fee.hint', 'Başladığı aydan bugüne. Bir ay 100, sonraki ay 50 olabilir.');
  const rows = firmMonthKeys(firm).map((ym) => {
    const fee = firmFeeAmount(firm, kind, ym);
    const invoices = firmInvoices(firm, kind, ym);
    const files = invoices.map((row) => `<a href="${escapeHtml(row.url || '#')}" target="_blank" rel="noopener">${escapeHtml(row.no || row.name || firmSay('firm.fee.invoice', 'Fatura'))}</a>`).join(' ');
    return `<div class="firm-fee-row">
<span class="firm-fee-month">${escapeHtml(firmMonthFace(ym))}</span>
<input class="form-input firm-fee-amt" data-fee-kind="${kind}" data-ym="${escapeHtml(ym)}" type="number" min="0" step="0.01" value="${fee.amount}">
<span class="firm-fee-tag">${fee.custom ? '' : escapeHtml(firmSay('firm.fee.default', 'varsayılan'))}</span>
<button type="button" class="btn btn-ghost btn-sm" data-firm-act="invoice" data-firm-id="${escapeHtml(firm.id)}" data-ym="${escapeHtml(ym)}" data-kind="${kind}">${escapeHtml(firmSay('firm.fee.invoice', 'Fatura'))}${invoices.length ? ` ${invoices.length}` : ''}</button>
${files ? `<span class="firm-fee-files">${files}</span>` : ''}
</div>`;
  }).join('');
  const logs = firmFeeLogs(firm, kind).map((row) => {
    const when = firmFeeWhen(row.at);
    return `<div>${escapeHtml(when)} · ${escapeHtml(firmMonthFace(row.ym))} · ${escapeHtml(String(row.from ?? '—'))} → ${escapeHtml(String(row.to ?? '—'))}</div>`;
  }).join('');
  return `<section class="firm-fee">
<div class="firm-fee-h"><b>${escapeHtml(title)}</b><span>${escapeHtml(hint)}</span></div>
<div class="firm-fee-list">${rows}</div>
<button type="button" class="btn btn-primary btn-sm" data-firm-act="save-fees" data-firm-id="${escapeHtml(firm.id)}" data-kind="${kind}">${escapeHtml(firmSay('firm.fee.save', 'Kaydet'))}</button>
${logs ? `<div class="firm-fee-log"><b>${escapeHtml(firmSay('firm.fee.log', 'Kayıt'))}</b>${logs}</div>` : ''}
</section>`;
}

async function firmPatchBilling(firmId, patch, logRows) {
  const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`);
  const settings = firms?.[0]?.settings && typeof firms[0].settings === 'object' ? firms[0].settings : {};
  const prev = settings.billing && typeof settings.billing === 'object' ? settings.billing : {};
  const fee_log = Array.isArray(prev.fee_log) ? prev.fee_log.slice(-80) : [];
  (logRows || []).forEach((row) => fee_log.push(row));
  const billing = { ...prev, ...patch, fee_log };
  await sb(`firms?id=eq.${firmId}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ settings: { ...settings, billing } }),
  });
  const local = firmById(firmId);
  if (local) {
    local.settings = { ...(local.settings || {}), billing };
  }
}

async function firmSaveFees(firmId, kind) {
  if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) return;
  const firm = firmById(firmId);
  if (!firm) return;
  const card = document.querySelector(`.firm-card[data-firm-id="${CSS.escape(firmId)}"]`);
  const inputs = [...(card?.querySelectorAll(`.firm-fee-amt[data-fee-kind="${kind}"]`) || [])];
  const prevMap = { ...firmFeeMap(firm, kind) };
  const next = {};
  const logs = [];
  const now = new Date().toISOString();
  inputs.forEach((input) => {
    const ym = input.dataset.ym;
    const amount = Math.max(0, Number(input.value) || 0);
    next[ym] = amount;
    const before = Object.prototype.hasOwnProperty.call(prevMap, ym) ? Number(prevMap[ym]) : null;
    if (before == null || before !== amount) {
      logs.push({ at: now, ym, kind, from: before, to: amount, by: currentUser?.name || '' });
    }
  });
  const patch = kind === 'number' ? { number_fees: next } : { month_fees: next };
  try {
    await firmPatchBilling(firmId, patch, logs);
    toast(firmSay('firm.fee.saved', 'Kaydedildi'), 'ok');
    renderFirmsList();
  } catch (e) {
    toast(firmSay('firm.bill.fail', 'Kaydedilemedi') + ' ' + (e.message || ''), 'err');
  }
}

async function firmUploadInvoice(firmId, file) {
  if (!file || typeof SB_URL !== 'string' || typeof SB_KEY !== 'string') return '';
  const safe = String(file.name || 'fatura').replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${firmId}/${Date.now()}_${safe}`;
  const res = await fetch(`${SB_URL}/storage/v1/object/firm-invoices/${path}`, {
    method: 'POST',
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': file.type || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: file,
  });
  if (!res.ok) throw new Error(await res.text());
  return `${SB_URL}/storage/v1/object/public/firm-invoices/${path}`;
}

function openFirmInvoice(firmId, ym, kind) {
  if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) return;
  const firm = firmById(firmId);
  if (!firm) return;
  document.getElementById('m-firm-invoice')?.remove();
  const rows = firmInvoices(firm, kind, ym).map((row) => `<div class="firm-inv-row"><b>${escapeHtml(row.no || '—')}</b><span>${escapeHtml(firmMoney(row.amount, firm.currency || 'EUR'))}</span>${row.url ? `<a href="${escapeHtml(row.url)}" target="_blank" rel="noopener">${escapeHtml(row.name || firmSay('firm.fee.invoice', 'Fatura'))}</a>` : ''}<small>${escapeHtml(row.note || '')}</small></div>`).join('');
  const modal = document.createElement('div');
  modal.id = 'm-firm-invoice';
  modal.className = 'modal-overlay open';
  modal.style.zIndex = '3002';
  modal.innerHTML = `<div class="modal" style="max-width:480px;">
<div class="modal-hdr"><div class="modal-title">${escapeHtml(firmSay('firm.inv.title', 'Fatura'))} · ${escapeHtml(firmMonthFace(ym))}</div><button class="modal-close" type="button" data-inv-close>✕</button></div>
<div style="padding:16px 20px;display:flex;flex-direction:column;gap:8px;">
${rows || `<div class="firm-none">${escapeHtml(firmSay('firm.inv.empty', 'Fatura yok'))}</div>`}
<label class="form-label">${escapeHtml(firmSay('firm.inv.no', 'Fatura no'))}</label>
<input class="form-input" data-inv="no">
<label class="form-label">${escapeHtml(firmSay('firm.inv.note', 'Not'))}</label>
<input class="form-input" data-inv="note">
<label class="form-label">${escapeHtml(firmSay('firm.inv.file', 'Dosya'))}</label>
<input class="form-input" data-inv="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp">
<button type="button" class="btn btn-primary" data-inv-add>${escapeHtml(firmSay('firm.inv.add', 'Ekle'))}</button>
</div></div>`;
  modal.addEventListener('click', async (ev) => {
    if (ev.target === modal || ev.target.closest('[data-inv-close]')) modal.remove();
    if (!ev.target.closest('[data-inv-add]')) return;
    const no = String(modal.querySelector('[data-inv="no"]')?.value || '').trim();
    const note = String(modal.querySelector('[data-inv="note"]')?.value || '').trim();
    const file = modal.querySelector('[data-inv="file"]')?.files?.[0] || null;
    if (!no && !file) return;
    const fee = firmFeeAmount(firm, kind, ym);
    let url = '';
    if (file) {
      try { url = await firmUploadInvoice(firmId, file); }
      catch (e) { toast(firmSay('firm.inv.filefail', 'Dosya yüklenemedi, kayıt yine de tutuldu'), 'err'); }
    }
    try {
      const invoices = Array.isArray(firm.settings?.billing?.invoices) ? firm.settings.billing.invoices.slice(-200) : [];
      invoices.push({
        id: `${Date.now()}`,
        ym,
        kind,
        no,
        note,
        amount: fee.amount,
        name: file?.name || '',
        url,
        at: new Date().toISOString(),
      });
      await firmPatchBilling(firmId, { invoices }, []);
      modal.remove();
      renderFirmsList();
      toast(firmSay('firm.fee.saved', 'Kaydedildi'), 'ok');
    } catch (e) {
      toast(firmSay('firm.bill.fail', 'Kaydedilemedi') + ' ' + (e.message || ''), 'err');
    }
  });
  document.body.appendChild(modal);
}

function renderFirmsList() {
  bindFirmsList();
  const el = document.getElementById('firms-list');
  const data = window._firmsPageData;
  if (!el || !data) return;
  const q = String(document.getElementById('firms-q')?.value || '').trim().toLocaleLowerCase('tr');
  const firms = data.firms || [];
  if (!firms.length) {
    el.innerHTML = `<div class="firm-none">${escapeHtml(t('firm.empty'))}</div>`;
    return;
  }
  const html = firms.map((f) => {
    const all = (data.users || []).filter((u) => u.firm_id === f.id);
    const firmHit = !q || [f.name, f.slug, firmPlanLabel(f.plan)].some((v) => String(v || '').toLocaleLowerCase('tr').includes(q));
    const users = firmHit
      ? all
      : all.filter((u) => [u.name, u.email, firmRoleLabel(u.role), firmCurrentPayCat(f, u)].some((v) => String(v || '').toLocaleLowerCase('tr').includes(q)));
    if (q && !firmHit && !users.length) return '';
    const cur = typeof normalizeCurrency === 'function' ? normalizeCurrency(f.currency) : (f.currency || 'EUR');
    const bal = Number(f.balance || 0);
    const reserved = Number(f.reserved_balance || 0);
    const bill = firmBilling(f);
    const available = Math.max(bal - reserved + bill.overdraft, 0);
    const last = firmBalanceLog(f).slice(-1)[0];
    const limitBits = [];
    if (reserved > 0) limitBits.push(`${t('firm.reserved')} ${firmMoney(reserved, cur)}`);
    if (bill.overdraft > 0) limitBits.push(`${t('firm.bill.overdraft')} ${firmMoney(bill.overdraft, cur)}`);
    if (limitBits.length) limitBits.push(`${t('firm.available')} ${firmMoney(available, cur)}`);
    const reservedLine = limitBits.length
      ? `<div class="firm-bal-note">${limitBits.map((bit) => escapeHtml(bit)).join(' · ')}</div>`
      : '';
    const warnLine = bill.warn_amount > 0 && bal < bill.warn_amount
      ? `<div class="firm-bal-note">${escapeHtml(t('firm.bill.warn'))}</div>`
      : '';
    const capLine = bill.agent_cap > 0 && all.length > bill.agent_cap
      ? `<div class="firm-bal-note">${escapeHtml(tReplace('firm.bill.over_cap', { n: all.length, cap: bill.agent_cap }))}</div>`
      : '';
    const lastNote = last?.note ? `<div class="firm-bal-note">${escapeHtml(last.note)}</div>` : '';
    const userRows = users.map((u) => {
      const cat = firmCurrentPayCat(f, u);
      const initial = escapeHtml(String(u.name || '?').charAt(0));
      return `<div class="firm-user" data-user-id="${escapeHtml(u.id)}">
<div class="firm-user-main">
<div class="firm-avatar">${initial}</div>
<div>
<div class="firm-user-name">${escapeHtml(u.name || '')}</div>
<div class="firm-user-mail">${escapeHtml(u.email || '')}</div>
</div>
</div>
<div class="firm-user-actions">
<span class="firm-role">${escapeHtml(firmRoleLabel(u.role))}</span>
${cat ? `<span class="firm-cat">${escapeHtml(cat)}</span>` : ''}
<button type="button" class="btn btn-ghost btn-sm firm-mini" data-firm-act="paycat" data-user-id="${escapeHtml(u.id)}">${escapeHtml(t('muh.cat.col'))}</button>
<button type="button" class="btn btn-ghost btn-sm firm-mini${u.is_active ? '' : ' is-off'}" data-firm-act="toggle" data-user-id="${escapeHtml(u.id)}" data-active="${u.is_active ? '1' : '0'}">${escapeHtml(u.is_active ? t('firm.active') : t('firm.passive'))}</button>
<button type="button" class="btn btn-ghost btn-sm firm-mini" data-firm-act="pass" data-user-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email || '')}" title="${escapeHtml(t('firm.reset_pass'))}"><i class="ph ph-key"></i></button>
<button type="button" class="btn btn-ghost btn-sm firm-mini" data-firm-act="edit-user" data-user-id="${escapeHtml(u.id)}"><i class="ph ph-pencil-simple"></i></button>
</div>
</div>`;
    }).join('');
    const emptyUsers = users.length ? '' : `<div class="firm-none">${escapeHtml(q ? t('firm.no_match_user') : t('firm.no_user'))}</div>`;
    const open = _firmOpen.has(f.id) || !!q;
    const overLimit = bal < 0 && bal < -bill.overdraft;
    const balChip = `<span class="firm-bal-chip${bal < 0 ? ' is-neg' : ''}">${escapeHtml(t('firm.balance'))} ${escapeHtml(firmMoney(bal, cur))}${bal < 0 ? ` · ${escapeHtml(t(overLimit ? 'firm.bal.over' : 'firm.bal.neg'))}` : ''}</span>`;
    const nowKey = firmMonthKeys(f)[0];
    const monthNow = firmFeeAmount(f, 'fee', nowKey);
    const numNow = firmFeeAmount(f, 'number', nowKey);
    return `<div class="card firm-card${open ? ' is-open' : ''}" data-firm-id="${escapeHtml(f.id)}">
<button type="button" class="firm-fold" data-firm-act="fold" data-firm-id="${escapeHtml(f.id)}">
<span class="firm-fold-chev" aria-hidden="true">›</span>
<span class="firm-fold-main">
<span class="firm-name">${escapeHtml(f.name || '')}</span>
<span class="firm-meta">${escapeHtml(f.slug || '')} · ${escapeHtml(firmPlanLabel(f.plan))} · ${all.length} ${escapeHtml(t('firm.users'))} · ${escapeHtml(firmSay('firm.fee.title', 'Aylık ödeme'))} ${escapeHtml(firmMoney(monthNow.amount, cur))} · ${escapeHtml(firmSay('firm.num.title', 'Numara'))} ${escapeHtml(firmMoney(numNow.amount, cur))}</span>
${balChip}
</span>
</button>
<div class="firm-body"${open ? '' : ' hidden'}>
<div class="firm-head">
<button type="button" class="firm-bal" data-firm-act="balance" data-firm-id="${escapeHtml(f.id)}" title="${escapeHtml(t('firm.bal.title'))}">
<span class="firm-bal-lbl">${escapeHtml(t('firm.balance'))}</span>
<span class="firm-bal-val">${escapeHtml(firmMoney(bal, cur))}</span>
${reservedLine}${warnLine}${capLine}${lastNote}
</button>
<div class="firm-actions">
<button type="button" class="btn btn-ghost btn-sm" data-firm-act="billing" data-firm-id="${escapeHtml(f.id)}">${escapeHtml(t('firm.bill.open'))}</button>
<button type="button" class="btn btn-ghost btn-sm" data-firm-act="ledger" data-firm-id="${escapeHtml(f.id)}">${escapeHtml(t('firm.led.open'))}</button>
<button type="button" class="btn btn-ghost btn-sm" data-firm-act="balance" data-firm-id="${escapeHtml(f.id)}">${escapeHtml(t('firm.topup'))}</button>
<button type="button" class="btn btn-ghost btn-sm" data-firm-act="user" data-firm-id="${escapeHtml(f.id)}">${escapeHtml(t('firm.add_user'))}</button>
<button type="button" class="btn btn-ghost btn-sm" data-firm-act="edit" data-firm-id="${escapeHtml(f.id)}">${escapeHtml(t('firm.edit'))}</button>
</div>
</div>
<div class="firm-users">${userRows}${emptyUsers}</div>
${firmFeeBlock(f, 'fee')}
${firmFeeBlock(f, 'number')}
</div>
</div>`;
  }).join('');
  el.innerHTML = html || `<div class="firm-none">${escapeHtml(t('firm.no_match'))}</div>`;
}

function firmLedgerNote(note) {
  const n = String(note || '').trim();
  const known = {
    'Job charge': 'firm.led.note_charge',
    'Job reward': 'firm.led.note_reward',
    'Job reserve': 'firm.led.note_reserve',
  };
  return known[n] ? t(known[n]) : n;
}

function firmLedgerLabel(row) {
  if (row.kind === 'topup') return t('firm.led.topup');
  const key = {
    charge: 'firm.led.charge',
    reward: 'firm.led.reward',
    refund: 'firm.led.refund',
    reserve: 'firm.led.reserve',
    release: 'firm.led.release',
    adjustment: 'firm.led.adjust',
  }[row.entry_type];
  return key ? t(key) : (row.entry_type || '');
}

function firmLedgerBucket(row) {
  if (row.kind === 'topup') return 'load';
  if (row.entry_type === 'charge') return 'spend';
  if (row.entry_type === 'reward' || row.entry_type === 'refund') return 'in';
  if (row.entry_type === 'reserve' || row.entry_type === 'release') return 'hold';
  return 'other';
}

function firmLedgerSign(row) {
  const bucket = firmLedgerBucket(row);
  if (bucket === 'load' || bucket === 'in') return '+';
  if (bucket === 'spend') return '−';
  return '';
}

function paintFirmLedger(firmId, filter) {
  const box = document.getElementById('firm-led-list');
  const pack = window._firmLedgerCache?.[firmId];
  if (!box || !pack) return;
  const rows = (pack.rows || []).filter((row) => filter === 'all' || firmLedgerBucket(row) === filter);
  document.querySelectorAll('#m-firm-ledger [data-led-filter]').forEach((btn) => {
    btn.classList.toggle('is-on', btn.dataset.ledFilter === filter);
  });
  if (!rows.length) {
    box.innerHTML = `<div class="firm-none">${escapeHtml(filter === 'all' ? t('firm.led.empty') : t('firm.led.none'))}</div>`;
    return;
  }
  box.innerHTML = rows.map((row) => {
    const sign = firmLedgerSign(row);
    const cls = sign === '+' ? 'is-plus' : (sign === '−' ? 'is-minus' : '');
    const note = firmLedgerNote(row.note);
    return `<div class="firm-led-row">
<div>
<div class="firm-led-kind">${escapeHtml(firmLedgerLabel(row))}</div>
<div class="firm-led-meta">${escapeHtml(firmLogWhen(row.ts))}${note ? ` · ${escapeHtml(note)}` : ''}</div>
</div>
<div class="firm-led-amt ${cls}">${sign}${escapeHtml(firmMoney(row.amount, row.currency))}</div>
</div>`;
  }).join('');
}

async function openFirmLedger(firmId, filter) {
  const f = firmById(firmId) || {};
  const cur = typeof normalizeCurrency === 'function' ? normalizeCurrency(f.currency) : (f.currency || 'EUR');
  const bal = Number(f.balance || 0);
  const reserved = Number(f.reserved_balance || 0);
  const available = Math.max(bal - reserved + firmBilling(f).overdraft, 0);
  document.getElementById('m-firm-ledger')?.remove();
  const modal = document.createElement('div');
  modal.id = 'm-firm-ledger';
  modal.className = 'modal-overlay open';
  modal.style.zIndex = '3001';
  const filters = [
    ['all', t('firm.led.all')],
    ['load', t('firm.led.loads')],
    ['spend', t('firm.led.spends')],
    ['in', t('firm.led.income')],
    ['hold', t('firm.led.hold')],
  ];
  modal.innerHTML = `
<div class="modal" style="max-width:520px;">
<div class="modal-hdr">
<div class="modal-title">${escapeHtml(t('firm.led.title'))} — ${escapeHtml(f.name || '')}</div>
<button class="modal-close" onclick="document.getElementById('m-firm-ledger').remove()">✕</button>
</div>
<div style="padding:16px 20px;display:flex;flex-direction:column;gap:10px;">
<div class="firm-led-sum">
<span>${escapeHtml(t('firm.balance'))} ${escapeHtml(firmMoney(bal, cur))}</span>
<span>${escapeHtml(t('firm.reserved'))} ${escapeHtml(firmMoney(reserved, cur))}</span>
<span>${escapeHtml(t('firm.available'))} ${escapeHtml(firmMoney(available, cur))}</span>
</div>
<div class="firm-led-filters">${filters.map(([id, label]) => `<button type="button" class="btn btn-ghost btn-sm" data-led-filter="${id}">${escapeHtml(label)}</button>`).join('')}</div>
<div id="firm-led-cap" class="firm-led-meta"></div>
<div id="firm-led-list"><div class="firm-none">${escapeHtml(t('firm.loading'))}</div></div>
</div>
</div>`;
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
    const btn = e.target.closest('[data-led-filter]');
    if (btn) paintFirmLedger(firmId, btn.dataset.ledFilter || 'all');
  });
  document.body.appendChild(modal);
  try {
    const ledger = await sb(`wallet_ledger?firm_id=eq.${firmId}&select=entry_type,amount,currency,note,created_at&order=created_at.desc&limit=80`);
    const loads = firmBalanceLog(f).map((row) => ({
      kind: 'topup',
      ts: row.ts,
      amount: Number(row.amount || 0),
      currency: row.currency || cur,
      note: row.note || '',
    }));
    const moves = (ledger || []).map((row) => ({
      kind: 'ledger',
      entry_type: row.entry_type,
      ts: row.created_at,
      amount: Number(row.amount || 0),
      currency: row.currency || cur,
      note: row.note || '',
    }));
    const rows = loads.concat(moves).sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
    window._firmLedgerCache = window._firmLedgerCache || {};
    window._firmLedgerCache[firmId] = { rows };
    const cap = document.getElementById('firm-led-cap');
    if (cap && (ledger || []).length >= 80) cap.textContent = tReplace('firm.led.cap', { n: 80 });
    paintFirmLedger(firmId, filter || 'all');
  } catch (e) {
    const box = document.getElementById('firm-led-list');
    if (box) box.innerHTML = `<div class="firm-none" style="color:var(--red);">${escapeHtml(t('firm.led.fail'))}</div>`;
  }
}

function firmBilling(firm) {
  if (typeof mbBillPlan === 'function') return mbBillPlan(firm?.settings?.billing);
  const b = firm?.settings?.billing && typeof firm.settings.billing === 'object' ? firm.settings.billing : {};
  const rates = Array.isArray(b.rates) ? b.rates.filter((r) => r && String(r.prefix || '').trim()) : [];
  return {
    overdraft: Math.max(0, Number(b.overdraft) || 0),
    warn_amount: Number(b.warn_amount) || 0,
    agent_cap: Math.max(0, parseInt(b.agent_cap, 10) || 0),
    monthly_fee: b.monthly_fee == null ? 100 : Number(b.monthly_fee) || 0,
    number_fee: Math.max(0, Number(b.number_fee) || 0),
    bill_day: Math.min(28, Math.max(1, parseInt(b.bill_day, 10) || 1)),
    grace_days: Math.max(0, parseInt(b.grace_days, 10) || 3),
    rates,
  };
}

function firmRateRow(rate) {
  const init = Math.max(1, parseInt(rate?.initblock, 10) || 1);
  const block = Math.max(1, parseInt(rate?.billingblock, 10) || 1);
  return `<div class="firm-rate-row" data-init="${init}" data-block="${block}">
<input class="form-input" data-rate="prefix" value="${escapeHtml(rate?.prefix || '')}" placeholder="49">
<input class="form-input" data-rate="name" value="${escapeHtml(rate?.name || '')}" placeholder="${escapeHtml(t('firm.bill.dest'))}">
<input class="form-input" data-rate="price" value="${rate?.price != null && rate.price !== '' ? escapeHtml(rate.price) : ''}" inputmode="decimal" placeholder="0.025">
<button type="button" class="btn btn-ghost btn-sm" data-rate-del>✕</button>
</div>`;
}

function openFirmBilling(firmId) {
  if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) return;
  const f = firmById(firmId) || {};
  const bill = firmBilling(f);
  const cur = typeof normalizeCurrency === 'function' ? normalizeCurrency(f.currency) : (f.currency || 'EUR');
  document.getElementById('m-firm-billing')?.remove();
  const modal = document.createElement('div');
  modal.id = 'm-firm-billing';
  modal.className = 'modal-overlay open';
  modal.style.zIndex = '3001';
  const rates = bill.rates.length ? bill.rates : [{ prefix: '', name: '', price: '' }];
  modal.innerHTML = `
<div class="modal" style="max-width:560px;">
<div class="modal-hdr">
<div class="modal-title">${escapeHtml(t('firm.bill.title'))} — ${escapeHtml(f.name || '')}</div>
<button class="modal-close" onclick="document.getElementById('m-firm-billing').remove()">✕</button>
</div>
<div style="padding:16px 20px;display:flex;flex-direction:column;gap:10px;">
<div style="font-size:12px;color:var(--text-3);">${escapeHtml(t('firm.bill.hint'))}</div>
<label class="form-label">${escapeHtml(t('firm.bill.overdraft'))} (${escapeHtml(cur)})</label>
<input class="form-input" data-bill="overdraft" type="number" min="0" step="0.01" value="${bill.overdraft}">
<label class="form-label">${escapeHtml(t('firm.bill.warn_at'))} (${escapeHtml(cur)})</label>
<input class="form-input" data-bill="warn" type="number" step="0.01" value="${bill.warn_amount}">
<label class="form-label">${escapeHtml(t('firm.bill.cap'))}</label>
<input class="form-input" data-bill="cap" type="number" min="0" step="1" value="${bill.agent_cap}">
<label class="form-label">${escapeHtml(t('firm.bill.month'))} (${escapeHtml(cur)})</label>
<input class="form-input" data-bill="month" type="number" min="0" step="0.01" value="${bill.monthly_fee}">
<label class="form-label">${escapeHtml(t('firm.bill.number'))} (${escapeHtml(cur)})</label>
<input class="form-input" data-bill="number" type="number" min="0" step="0.01" value="${bill.number_fee}">
<label class="form-label">${escapeHtml(t('firm.bill.day'))}</label>
<input class="form-input" data-bill="day" type="number" min="1" max="28" step="1" value="${bill.bill_day}">
<label class="form-label">${escapeHtml(t('firm.bill.grace'))}</label>
<input class="form-input" data-bill="grace" type="number" min="0" step="1" value="${bill.grace_days}">
<label class="form-label">${escapeHtml(t('firm.bill.ai'))}</label>
<div style="font-size:11px;color:var(--text-3);">${escapeHtml(t('firm.bill.ai_hint'))}</div>
<input class="form-input" data-bill="ai" inputmode="decimal" placeholder="0.20" value="${Number(f.settings?.ai?.rate) > 0 ? escapeHtml(String(f.settings.ai.rate)) : ''}">
<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
<div class="form-label" style="margin:0;">${escapeHtml(t('firm.bill.rates'))}</div>
<div style="display:flex;gap:6px;">
<button type="button" class="btn btn-ghost btn-sm" data-rate-sample>${escapeHtml(t('firm.bill.sample'))}</button>
<button type="button" class="btn btn-ghost btn-sm" data-rate-add>${escapeHtml(t('firm.bill.add_rate'))}</button>
</div>
</div>
<div id="firm-rate-list">${rates.map((r) => firmRateRow(r)).join('')}</div>
<div style="font-size:11px;color:var(--text-3);">${escapeHtml(t('firm.bill.rate_hint'))}</div>
<button type="button" class="btn btn-primary" data-bill-save>${escapeHtml(t('firm.bill.save'))}</button>
</div>
</div>`;
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
    if (e.target.closest('[data-rate-del]')) e.target.closest('.firm-rate-row')?.remove();
    if (e.target.closest('[data-rate-add]')) document.getElementById('firm-rate-list')?.insertAdjacentHTML('beforeend', firmRateRow({}));
    if (e.target.closest('[data-rate-sample]')) {
      const box = document.getElementById('firm-rate-list');
      if (box) box.innerHTML = firmRateRow({ prefix: '49', name: t('firm.bill.sample_land'), price: '0.025' }) + firmRateRow({ prefix: '491', name: t('firm.bill.sample_mob'), price: '0.055' });
    }
    if (e.target.closest('[data-bill-save]')) saveFirmBilling(firmId);
  });
  document.body.appendChild(modal);
}

async function saveFirmBilling(firmId) {
  if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) return;
  const modal = document.getElementById('m-firm-billing');
  if (!modal) return;
  const overdraft = Math.max(0, Number(modal.querySelector('[data-bill="overdraft"]')?.value) || 0);
  const warn_amount = Number(modal.querySelector('[data-bill="warn"]')?.value) || 0;
  const agent_cap = Math.max(0, parseInt(modal.querySelector('[data-bill="cap"]')?.value, 10) || 0);
  const monthly_fee = Math.max(0, Number(modal.querySelector('[data-bill="month"]')?.value) || 0);
  const number_fee = Math.max(0, Number(modal.querySelector('[data-bill="number"]')?.value) || 0);
  const bill_day = Math.min(28, Math.max(1, parseInt(modal.querySelector('[data-bill="day"]')?.value, 10) || 1));
  const grace_days = Math.max(0, parseInt(modal.querySelector('[data-bill="grace"]')?.value, 10) || 0);
  const aiRaw = String(modal.querySelector('[data-bill="ai"]')?.value || '').trim().replace(',', '.');
  let aiRate = null;
  if (aiRaw) {
    aiRate = typeof mbAiRateInput === 'function' ? mbAiRateInput(aiRaw) : Number(aiRaw);
    if (aiRate == null || !(aiRate > 0)) {
      toast(t('line.ai.rate_bad'), 'err');
      return;
    }
  }
  const rates = [...modal.querySelectorAll('.firm-rate-row')].map((row) => ({
    prefix: String(row.querySelector('[data-rate="prefix"]')?.value || '').replace(/\D/g, ''),
    name: String(row.querySelector('[data-rate="name"]')?.value || '').trim(),
    price: Number(String(row.querySelector('[data-rate="price"]')?.value || '').replace(',', '.')) || 0,
    initblock: Math.max(1, parseInt(row.dataset.init, 10) || 1),
    billingblock: Math.max(1, parseInt(row.dataset.block, 10) || 1),
  })).filter((r) => r.prefix);
  try {
    const firms = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`);
    const settings = firms?.[0]?.settings && typeof firms[0].settings === 'object' ? firms[0].settings : {};
    const prev = settings.billing && typeof settings.billing === 'object' ? settings.billing : {};
    const ai = { ...(settings.ai || {}) };
    if (aiRate > 0) ai.rate = aiRate;
    await sb(`firms?id=eq.${firmId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({
        settings: {
          ...settings,
          ai,
          billing: { ...prev, overdraft, warn_amount, agent_cap, rates, monthly_fee, number_fee, bill_day, grace_days, rates_set: true },
        },
      }),
    });
    if (typeof mbSettleUnbilled === 'function') void mbSettleUnbilled(firmId);
    modal.remove();
    await loadFirmsPage();
    toast(t('firm.bill.saved'), 'ok');
  } catch (e) {
    toast(t('firm.bill.fail') + ' ' + (e.message || ''), 'err');
  }
}

async function openEditUserModal(userId) {
  const users = await sb(`users?id=eq.${userId}&select=id,firm_id,email,name,role,is_active,payroll_category_id,payroll_category_months`).catch(()=>[]);
  const u = users?.[0]; if (!u) return;
  document.getElementById('m-edit-user')?.remove();
  const modal = document.createElement('div');
  modal.id = 'm-edit-user'; modal.className = 'modal-overlay open'; modal.style.zIndex='3001';
  modal.dataset.firmId = u.firm_id || '';
  const canAssignSuper = mbIsSuperAdmin();
  const showAdmin = canAssignSuper || u.role === 'admin';
  modal.innerHTML = `
<div class="modal" style="max-width:440px;">
<div class="modal-hdr">
<div class="modal-title"><i class="ph ph-pencil-simple"></i> ${escapeHtml(t('agx.user.editTitle'))}</div>
<button class="modal-close" onclick="document.getElementById('m-edit-user').remove()">✕</button>
</div>
<div style="padding:16px 20px;display:flex;flex-direction:column;gap:10px;">
<div class="form-row"><label class="form-label">${escapeHtml(t('agx.f.fullName'))} *</label>
<input class="form-input" id="eu-name" value="${escapeHtml(u.name || '')}"></div>
<div class="form-row"><label class="form-label">${escapeHtml(t('agent.col.email'))} *</label>
<input class="form-input" id="eu-email" value="${escapeHtml(u.email || '')}" type="text" autocomplete="username" autocapitalize="none" spellcheck="false"></div>
<div class="form-row"><label class="form-label">${escapeHtml(t('agx.f.newPass'))} ${escapeHtml(t('agx.f.passKeep'))}</label>
<input class="form-input" id="eu-pass" type="password" placeholder="••••••••"></div>
<div class="form-row"><label class="form-label">${escapeHtml(t('agent.col.role'))}</label>
<select class="form-input" id="eu-role">
<option value="agent" ${u.role==='agent'?'selected':''}>${escapeHtml(firmRoleLabel('agent'))}</option>
<option value="qc" ${u.role==='qc'?'selected':''}>${escapeHtml(firmRoleLabel('qc'))}</option>
<option value="field_agent" ${u.role==='field_agent'?'selected':''}>${escapeHtml(firmRoleLabel('field_agent'))}</option>
<option value="firm_admin" ${u.role==='firm_admin'?'selected':''}>${escapeHtml(firmRoleLabel('firm_admin'))}</option>
${showAdmin ? `<option value="admin" ${u.role==='admin'?'selected':''}>${escapeHtml(firmRoleLabel('admin'))}</option>` : ''}
${canAssignSuper ? `<option value="super_admin" ${u.role==='super_admin'?'selected':''}>${escapeHtml(firmRoleLabel('super_admin'))}</option>` : ''}
</select></div>
<div id="eu-paycat-wrap"></div>
<div class="form-row"><label class="form-label">${escapeHtml(t('agent.col.status'))}</label>
<select class="form-input" id="eu-active">
<option value="true" ${u.is_active?'selected':''}>${escapeHtml(t('agent.active'))}</option>
<option value="false" ${!u.is_active?'selected':''}>${escapeHtml(t('agent.passive'))}</option>
</select></div>
</div>
<div class="modal-footer">
<button class="btn btn-ghost" onclick="document.getElementById('m-edit-user').remove()">${escapeHtml(t('muh.adj.cancel'))}</button>
<button class="btn btn-primary" onclick="saveEditUser('${userId}')">${escapeHtml(t('muh.adj.save'))}</button>
</div>
</div>`;
  modal.addEventListener('click', e=>{if(e.target===modal)modal.remove();});
  document.body.appendChild(modal);
  if (typeof muhFillPayCategorySelect === 'function') muhFillPayCategorySelect(u, 'eu-paycat');
  const euRole = document.getElementById('eu-role');
  canManageFieldAgents(u.firm_id).then((can) => {
    if (!euRole) return;
    const opt = [...euRole.options].find((o) => o.value === 'field_agent');
    if (!can && opt) {
      if (euRole.value === 'field_agent') euRole.value = 'agent';
      opt.remove();
    }
  });
}

async function saveEditUser(userId) {
  const name   = document.getElementById('eu-name')?.value.trim();
  const email  = document.getElementById('eu-email')?.value.trim().toLowerCase();
  const pass   = document.getElementById('eu-pass')?.value;
  const role   = document.getElementById('eu-role')?.value;
  const active = document.getElementById('eu-active')?.value === 'true';
  if (!name||!email) { toast(t('agent.err.name_user') || 'Ad ve kullanıcı adı zorunlu','err'); return; }
  const pwdErr = _validateUserPassword(pass, false);
  if (pwdErr) { toast(pwdErr, 'err'); return; }
  const editFirmId = document.getElementById('m-edit-user')?.dataset.firmId || '';
  if (role === 'field_agent' && !(await canManageFieldAgents(editFirmId))) {
    toast('Saha elemanı rolü için yetkiniz yok','err');
    return;
  }
  if (mbIsSuperAdmin(role) && !mbIsSuperAdmin()) {
    toast('Süper Admin rolünü sadece Süper Admin verebilir','err');
    return;
  }
  try {
    const patch = { name, email, role, is_active: active };
    const paycat = document.getElementById('eu-paycat');
    if (paycat) patch.payroll_category_id = paycat.value || null;
    await sb(`users?id=eq.${userId}`,{method:'PATCH',prefer:'return=minimal',
      body:JSON.stringify(patch)});
    if (pass) {
      const r = await fetch(`${SB_URL}/rest/v1/rpc/reset_user_password`,{
        method:'POST',
        headers: mbAuthHeaders(),
        body:JSON.stringify({p_user_id:userId,p_new_password:pass})
      });
      if (!r.ok) throw new Error(await r.text());
    }
    document.getElementById('m-edit-user')?.remove();
    await loadFirmsPage();
    toast(t('firm.user_saved'),'ok');
  } catch(e) { toast('Hata: '+_safeErrorText(e),'err'); }
}

function openBalanceModal(firmId) {
  const f = firmById(firmId) || {};
  const cur = typeof normalizeCurrency === 'function' ? normalizeCurrency(f.currency) : (f.currency || 'EUR');
  const log = firmBalanceLog(f).slice(-5).reverse();
  const history = log.length
    ? `<div class="form-row"><label class="form-label">${escapeHtml(t('firm.bal.history'))}</label><div class="firm-log">${log.map((row) => `<div>${escapeHtml(firmLogWhen(row.ts))} · ${escapeHtml(firmMoney(row.amount, row.currency || cur))}${row.note ? ` · ${escapeHtml(row.note)}` : ''}</div>`).join('')}</div></div>`
    : '';
  document.getElementById('m-balance')?.remove();
  const modal = document.createElement('div');
  modal.id='m-balance'; modal.className='modal-overlay open'; modal.style.zIndex='3001';
  modal.innerHTML=`
<div class="modal" style="max-width:400px;">
<div class="modal-hdr">
<div class="modal-title">${escapeHtml(t('firm.bal.title'))} — ${escapeHtml(f.name || '')}</div>
<button class="modal-close" onclick="document.getElementById('m-balance').remove()">✕</button>
</div>
<div style="padding:16px 20px;display:flex;flex-direction:column;gap:10px;">
<div class="form-row"><label class="form-label">${escapeHtml(t('firm.bal.currency'))}</label>
<div class="form-input" style="background:var(--bg-3);">${escapeHtml(firmMoney(f.balance || 0, cur))} · ${escapeHtml(cur)}</div>
<div style="font-size:11px;color:var(--text-3);margin-top:4px;">${escapeHtml(t('firm.bal.currency_hint'))}</div></div>
<div class="form-row"><label class="form-label">${escapeHtml(t('firm.bal.amount'))} *</label>
<input class="form-input" id="bal-amount" type="number" step="0.01" value="${Number(f.balance || 0).toFixed(2)}"></div>
<div class="form-row"><label class="form-label">${escapeHtml(t('firm.bal.note'))}</label>
<input class="form-input" id="bal-note" placeholder=""></div>
${history}
</div>
<div class="modal-footer">
<button class="btn btn-ghost" onclick="document.getElementById('m-balance').remove()">${escapeHtml(t('muh.adj.cancel'))}</button>
<button class="btn btn-primary" onclick="saveBalance('${firmId}')">✓ ${escapeHtml(t('firm.bal.save'))}</button>
</div>
</div>`;
  modal.addEventListener('click',e=>{if(e.target===modal)modal.remove();});
  document.body.appendChild(modal);
}

async function saveBalance(firmId) {
  const raw = String(document.getElementById('bal-amount')?.value || '').trim().replace(',', '.');
  const newBal = Math.round(Number(raw) * 100) / 100;
  const note = document.getElementById('bal-note')?.value.trim() || '';
  if (!Number.isFinite(newBal)) { toast(t('firm.bal.need'), 'err'); return; }
  try {
    const firms = await sb(`firms?id=eq.${firmId}&select=balance,currency,settings:settings_public`);
    const row = firms?.[0] || {};
    const currency = typeof normalizeCurrency === 'function' ? normalizeCurrency(row.currency) : (row.currency || 'EUR');
    const oldBal = Math.round(Number(row.balance || 0) * 100) / 100;
    const delta = Math.round((newBal - oldBal) * 100) / 100;
    const settings = row.settings && typeof row.settings === 'object' ? row.settings : {};
    const log = Array.isArray(settings.balance_log) ? settings.balance_log.slice(-19) : [];
    if (delta !== 0 || note) log.push({ ts: new Date().toISOString(), amount: delta, balance: newBal, note, currency, by: currentUser?.name || '' });
    await sb(`firms?id=eq.${firmId}`,{method:'PATCH',prefer:'return=minimal',
      body:JSON.stringify({ balance: newBal, settings: { ...settings, balance_log: log } })});
    document.getElementById('m-balance')?.remove();
    await loadFirmsPage();
    const activeId = typeof getActiveFirmId === 'function' ? (getActiveFirmId() || currentUser?.firm_id) : currentUser?.firm_id;
    if (String(activeId || '') === String(firmId) && typeof getFirmWallet === 'function' && typeof mbPaintBalChip === 'function') {
      const wallet = await getFirmWallet(firmId);
      window._tbBalWallet = wallet;
      mbPaintBalChip(Number(wallet?.balance || 0), currency);
    }
    toast(`${t('firm.balance')} ${firmMoney(newBal, currency)} ${t('firm.bal.saved')}`,'ok');
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

function openFirmModal() {
  firmEditId = null;
  document.getElementById('firm-modal-title').textContent = t('agx.firm.addTitle');
  document.getElementById('firm-name').value = '';
  document.getElementById('firm-slug').value = '';
  document.getElementById('firm-plan').value = 'enterprise';
  document.getElementById('firm-currency').value = 'EUR';
  const incRow = document.getElementById('firm-incoming-super-row');
  const incChk = document.getElementById('firm-incoming-super');
  const didRow = document.getElementById('firm-did-row');
  const didEl = document.getElementById('firm-outbound-did');
  if (incRow) incRow.style.display = mbIsSuperAdmin() ? '' : 'none';
  if (incChk) incChk.checked = false;
  if (didRow) didRow.style.display = mbIsSuperAdmin() ? '' : 'none';
  if (didEl) didEl.value = '';
  applyFirmPlanLabels();
  openModal('m-firm');
}

async function editFirm(id) {
  firmEditId = id;
  try {
    const rows = await sb(`firms?id=eq.${id}&select=name,slug,plan,currency,settings:settings_public`);
    const f = rows?.[0] || {};
    document.getElementById('firm-modal-title').textContent = t('agx.firm.editTitle');
    document.getElementById('firm-name').value = f.name || '';
    document.getElementById('firm-slug').value = f.slug || '';
    document.getElementById('firm-plan').value = f.plan || 'enterprise';
    const cur = String(f.currency || f.settings?.currency || 'EUR').toUpperCase();
    document.getElementById('firm-currency').value = ['EUR','USD','TRY'].includes(cur) ? cur : 'EUR';
    const incRow = document.getElementById('firm-incoming-super-row');
    const incChk = document.getElementById('firm-incoming-super');
    if (incRow) incRow.style.display = mbIsSuperAdmin() ? '' : 'none';
    if (incChk) incChk.checked = !!(f.settings?.dialer?.incoming_super_enabled);
    const didRow = document.getElementById('firm-did-row');
    const didEl = document.getElementById('firm-outbound-did');
    if (didRow) didRow.style.display = mbIsSuperAdmin() ? '' : 'none';
    if (didEl) didEl.value = f.settings?.dialer?.outbound_did || '';
  } catch (e) {}
  applyFirmPlanLabels();
  openModal('m-firm');
}

async function saveFirm() {
  const name = document.getElementById('firm-name').value.trim();
  const slug = document.getElementById('firm-slug').value.trim().toLowerCase().replace(/[^a-z0-9-]/g,'');
  const plan = document.getElementById('firm-plan').value;
  const currency = String(document.getElementById('firm-currency')?.value || 'EUR').toUpperCase();
  if (!name||!slug) { toast(t('agx.firm.needNameSlug'),'err'); return; }
  try {
    if (firmEditId) {
      const rows = await sb(`firms?id=eq.${firmEditId}&select=settings:settings_public`).catch(() => []);
      const oldSettings = rows?.[0]?.settings || {};
      const oldDialer = oldSettings.dialer || {};
      const incomingSuper = document.getElementById('firm-incoming-super')?.checked;
      const didRaw = String(document.getElementById('firm-outbound-did')?.value || '').replace(/[\s()-]/g, '');
      if (mbIsSuperAdmin() && didRaw && (typeof mbIsE164 !== 'function' || !mbIsE164(didRaw))) {
        toast('Firma hattı + ile başlamalı, örnek +49301234567', 'err');
        return;
      }
      const dialer = {
        ...oldDialer,
        ...(mbIsSuperAdmin()
          ? { incoming_super_enabled: !!incomingSuper, outbound_did: didRaw }
          : {}),
      };
      await sb(`firms?id=eq.${firmEditId}`,{
        method:'PATCH',
        prefer:'return=minimal',
        body:JSON.stringify({name,slug,plan,currency,settings:{...oldSettings,currency,dialer}})
      });
      if (mbIsSuperAdmin() && dialer.outbound_did) {
        await sb(`campaigns?firm_id=eq.${firmEditId}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: JSON.stringify({ telnyx_did: dialer.outbound_did }),
        }).catch(() => {});
      }
    } else {
      const incomingSuperNew = document.getElementById('firm-incoming-super')?.checked;
      const didNew = mbIsSuperAdmin() ? String(document.getElementById('firm-outbound-did')?.value || '').replace(/[\s()-]/g, '') : '';
      if (didNew && (typeof mbIsE164 !== 'function' || !mbIsE164(didNew))) {
        toast('Firma hattı + ile başlamalı, örnek +49301234567', 'err');
        return;
      }
      const dialerNew = { incoming_super_enabled: mbIsSuperAdmin() ? !!incomingSuperNew : false, outbound_did: didNew };
      await sb('firms',{method:'POST',prefer:'return=minimal',body:JSON.stringify({name,slug,plan,currency,settings:{currency,dialer:dialerNew}})});
    }
    closeModal('m-firm');
    await loadFirmsPage();
    toast(t('agx.firm.saved'),'ok');
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

async function openUserModal(firmId, firmName) {
  userEditId = null;
  const known = firmById(firmId);
  document.getElementById('user-modal-title').textContent = `${t('firm.add_user')} — ${firmName || known?.name || ''}`;
  document.getElementById('user-firm-id').value = firmId;
  ['user-name','user-email','user-pass'].forEach(id => document.getElementById(id).value='');
  const roleSel = document.getElementById('user-role');
  if (roleSel) {
    const canAssignSuper = mbIsSuperAdmin();
    [...roleSel.options].forEach((o) => {
      if ((o.value === 'super_admin' || o.value === 'admin') && !canAssignSuper) o.remove();
    });
    if (canAssignSuper && ![...roleSel.options].some((o) => o.value === 'admin')) {
      const o = document.createElement('option');
      o.value = 'admin';
      o.textContent = t('firm.role.admin');
      roleSel.appendChild(o);
    }
    if (canAssignSuper && ![...roleSel.options].some((o) => o.value === 'super_admin')) {
      const o = document.createElement('option');
      o.value = 'super_admin';
      o.textContent = t('firm.role.super');
      roleSel.appendChild(o);
    }
    labelUserRoleSelect('user-role');
    roleSel.value = 'agent';
  }
  await syncFieldAgentRoleOption('agent', firmId, 'user-role');
  if (typeof muhFillPayCategorySelect === 'function') await muhFillPayCategorySelect({ firm_id: firmId }, 'user-paycat');
  openModal('m-user');
}

async function saveUser() {
  const name   = document.getElementById('user-name').value.trim();
  const email  = document.getElementById('user-email').value.trim().toLowerCase();
  const pass   = document.getElementById('user-pass').value;
  const role   = document.getElementById('user-role').value;
  const firmId = document.getElementById('user-firm-id').value;
  if (!name||!email||!pass) { toast(t('agent.err.required') || 'Ad, kullanıcı adı ve şifre zorunlu','err'); return; }
  const pwdErr = _validateUserPassword(pass, true);
  if (pwdErr) { toast(pwdErr, 'err'); return; }
  if (role === 'field_agent' && !(await canManageFieldAgents(firmId))) {
    toast('Saha elemanı ekleme yetkiniz yok','err');
    return;
  }
  if ((role === 'admin' || mbIsSuperAdmin(role)) && !mbIsSuperAdmin()) {
    toast('Bu rolü sadece Süper Admin verebilir','err');
    return;
  }
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/create_user_with_password`,{
      method:'POST',
      headers: mbAuthHeaders(),
      body:JSON.stringify({p_firm_id:firmId,p_email:email,p_password:pass,p_name:name,p_role:role})
    });
    if (!res.ok) throw new Error(await res.text());
    if (typeof logAuditEvent === 'function') await logAuditEvent('user_created', 'user', email, { role, firm_id: firmId });
    const paycat = document.getElementById('user-paycat')?.value || '';
    if (paycat) {
      const found = await sb(`users?email=eq.${encodeURIComponent(email)}&select=id`).catch(() => []);
      if (found?.[0]?.id) {
        await sb(`users?id=eq.${found[0].id}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ payroll_category_id: paycat }) });
      }
    }
    closeModal('m-user');
    await loadFirmsPage();
    toast(t('firm.user_added'),'ok');
  } catch(e) { toast('Hata: '+_safeErrorText(e),'err'); }
}

async function toggleUserActive(userId, cur) {
  try {
    await sb(`users?id=eq.${userId}`,{method:'PATCH',prefer:'return=minimal',body:JSON.stringify({is_active:!cur})});
    await loadFirmsPage();
  } catch (e) {
    toast(t('firm.toggle_fail'), 'err');
  }
}

async function resetUserPass(userId, email) {
  const p = await mbPrompt(tReplace('agx.pass.promptFor', { email }), '', t('firm.reset_pass'));
  if (!p) return;
  const pwdErr = _validateUserPassword(p, true);
  if (pwdErr) { toast(pwdErr, 'err'); return; }
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/reset_user_password`,{
      method:'POST',
      headers: mbAuthHeaders(),
      body:JSON.stringify({p_user_id:userId,p_new_password:p})
    });
    if (!r.ok) throw new Error(await r.text());
    toast(t('firm.pass_saved'),'ok');
  } catch(e) { toast('Hata: '+_safeErrorText(e),'err'); }
}

// ── Roller & İzinler ──────────────────────────
// BUILTIN_ROLES ve ALL_PAGES js/access.js içinden gelir.

async function loadRolesPage() {
  const card = document.getElementById('roles-card');
  const el   = document.getElementById('roles-list');
  const addBtn = card?.querySelector('button[onclick="openAddRoleModal()"]');
  if (!card || !el) return;
  const canManage = mbIsFirmAdmin();
  if (!canManage) { card.style.display='none'; return; }
  card.style.display = '';
  let targetFirmId = getActiveFirmId() || currentUser.firm_id;
  if (addBtn) addBtn.style.display = isSuperAdmin() ? '' : 'none';
  let firmOptions = '';
  try {
    const titleRow = card.querySelector('.roles-firm-row');
    if (titleRow) titleRow.remove();
    if (isSuperAdmin()) {
      const firmsAll = await sb('firms?select=id,name&order=name.asc');
      if (firmsAll?.length) {
        firmOptions = firmsAll.map(f => `<option value="${f.id}" ${String(targetFirmId)===String(f.id)?'selected':''}>${f.name||f.id}</option>`).join('');
        const row = document.createElement('div');
        row.className = 'roles-firm-row';
        row.style.cssText = 'margin-bottom:12px;';
        row.innerHTML = `<label class="form-label" style="font-size:11px;">${t('mesai.plan.firm')}</label><select class="form-input" id="roles-firm-select" onchange="loadRolesPage()">${firmOptions}</select>`;
        card.insertBefore(row, el);
        targetFirmId = document.getElementById('roles-firm-select')?.value || targetFirmId;
      }
    }
  } catch(e) {}
  let customRoles = [];
  let rolePermOverrides = {};
  let rolePermSettings = {};
  try {
    const firms = await sb(`firms?id=eq.${targetFirmId}&select=settings:settings_public`);
    customRoles = firms?.[0]?.settings?.custom_roles || [];
    rolePermOverrides = firms?.[0]?.settings?.role_permissions || {};
    rolePermSettings = firms?.[0]?.settings || {};
  } catch(e) {}
  const allRoles = [
    ...BUILTIN_ROLES.map(r => ({
      ...r,
      perms: Array.isArray(rolePermOverrides?.[r.key])
        ? mbMergeStoredPerms(rolePermOverrides[r.key], r.key, rolePermSettings)
        : r.perms,
    })),
    ...customRoles.map(r=>({...r,builtin:false}))
  ].filter(role => {
    if (isSuperAdmin()) return true;
    return ['agent', 'qc'].includes(role.key);
  });
  el.innerHTML = allRoles.map(role => `
<div style="border:1px solid var(--border);border-radius:8px;overflow:hidden;">
<div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:var(--bg-3);">
<span style="width:10px;height:10px;border-radius:50%;background:${role.color||'var(--text-3)'};flex-shrink:0;"></span>
<span style="font-size:13px;font-weight:700;flex:1;">${role.builtin && typeof mbRoleLabel === 'function' ? mbRoleLabel(role.key) : role.label}</span>
<span style="font-size:11px;color:var(--text-3);font-family:var(--mono);">${role.key}</span>
<button class="btn btn-ghost btn-sm" type="button" onclick="openRolePermModal('${role.key}')"><i class="ph ph-pencil-simple"></i> ${t('firm.edit')}</button>
${(!role.builtin && isSuperAdmin()) ?
  `<button class="icon-btn" style="border-color:var(--red);color:var(--red);" onclick="deleteCustomRole('${role.key}')"><i class="ph ph-trash"></i></button>` :
  (role.builtin ? `<span class="badge badge-gray" style="font-size:10px;">${t('agx.role.builtin')}</span>` : '')}
</div>
<div style="padding:10px 14px;display:flex;flex-wrap:wrap;gap:6px;">
${ALL_PAGES.map(p=>`
<label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;background:${role.perms.includes(p.key)?'var(--accent-soft)':'var(--bg-4)'};color:${role.perms.includes(p.key)?'var(--accent)':'var(--text-3)'};padding:3px 9px;border-radius:12px;border:1px solid ${role.perms.includes(p.key)?'var(--accent)':'var(--border)'};">
${p.label}</label>`).join('')}
</div>
</div>`).join('');
}

function _canEditRoleForCurrentUser(roleKey) {
  if (isSuperAdmin()) return true;
  const role = currentUser?.role || '';
  if (role === 'admin' || role === 'firm_admin') return ['agent', 'qc'].includes(roleKey);
  return false;
}

async function openAddRoleModal() {
  if (!isSuperAdmin()) { toast('Sadece süper admin yeni rol ekleyebilir', 'warn'); return; }
  const name = await mbPrompt('Yeni rol adı (örn: muhasebeci):','', t('agx.role.newTitle'));
  if (!name) return;
  const key   = name.toLowerCase().replace(/[^a-z0-9_]/g,'_');
  const label = name.charAt(0).toUpperCase() + name.slice(1);
  try {
    const fid = document.getElementById('roles-firm-select')?.value || getActiveFirmId() || currentUser.firm_id;
    const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    const existing = firms?.[0]?.settings || {};
    const roles = existing.custom_roles || [];
    if (roles.find(r=>r.key===key)||BUILTIN_ROLES.find(r=>r.key===key)) { toast('Bu rol adı zaten var','warn'); return; }
    roles.push({key,label,color:'var(--text-2)',perms:[]});
    await sb(`firms?id=eq.${fid}`,{method:'PATCH',prefer:'return=minimal',
      body:JSON.stringify({settings:{...existing,custom_roles:roles}})});
    await loadRolesPage();
    toast('Rol oluşturuldu ✓','ok');
  } catch(e) { toast('Hata: '+e.message,'err'); }
}

async function toggleRolePerm(roleKey, pageKey, enabled) {
  if (!_canEditRoleForCurrentUser(roleKey)) { toast('Bu rolü düzenleyemezsiniz', 'warn'); return; }
  try {
    const fid = document.getElementById('roles-firm-select')?.value || getActiveFirmId() || currentUser.firm_id;
    const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    const existing = firms?.[0]?.settings || {};
    const roles = existing.custom_roles || [];
    const role = roles.find(r=>r.key===roleKey);
    if (role) {
      if (enabled) { if (!role.perms.includes(pageKey)) role.perms.push(pageKey); }
      else role.perms = role.perms.filter(p=>p!==pageKey);
    } else {
      const builtin = BUILTIN_ROLES.find(r => r.key === roleKey);
      if (!builtin) return;
      const overrides = { ...(existing.role_permissions || {}) };
      const perms = Array.isArray(overrides[roleKey])
        ? mbMergeStoredPerms([...overrides[roleKey]], roleKey, existing)
        : [...builtin.perms];
      if (enabled) { if (!perms.includes(pageKey)) perms.push(pageKey); }
      else {
        const minPerm = roleKey === 'agent' ? 'dialer' : 'qc';
        if (pageKey === minPerm) { toast('Temel izin kaldırılamaz', 'warn'); return; }
        const idx = perms.indexOf(pageKey);
        if (idx >= 0) perms.splice(idx, 1);
      }
      overrides[roleKey] = perms;
      existing.role_permissions = overrides;
      existing.role_permissions_rev = MB_PERM_REV;
    }
    await sb(`firms?id=eq.${fid}`,{method:'PATCH',prefer:'return=minimal',
      body:JSON.stringify({settings:{...existing,custom_roles:roles}})});
    toast('İzin güncellendi ✓','ok',1200);
  } catch(e) { toast(t('camp.err'),'err'); }
}

async function deleteCustomRole(roleKey) {
  if (!isSuperAdmin()) { toast('Sadece süper admin rol silebilir', 'warn'); return; }
  if (!(await mbConfirm('Bu rolü silmek istediğinize emin misiniz?', t('agx.role.deleteTitle')))) return;
  try {
    const fid = document.getElementById('roles-firm-select')?.value || getActiveFirmId() || currentUser.firm_id;
    const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    const existing = firms?.[0]?.settings || {};
    const roles = (existing.custom_roles||[]).filter(r=>r.key!==roleKey);
    await sb(`firms?id=eq.${fid}`,{method:'PATCH',prefer:'return=minimal',
      body:JSON.stringify({settings:{...existing,custom_roles:roles}})});
    await loadRolesPage();
    toast(t('agx.role.deleted'),'ok');
  } catch(e) { toast(t('camp.err'),'err'); }
}

async function openRolePermModal(roleKey) {
  if (!_canEditRoleForCurrentUser(roleKey)) { toast('Bu rolü düzenleyemezsiniz', 'warn'); return; }
  const fid = document.getElementById('roles-firm-select')?.value || getActiveFirmId() || currentUser.firm_id;
  if (!fid) { toast('Önce firma seçin', 'warn'); return; }
  try {
    const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    const settings = firms?.[0]?.settings || {};
    const roleOverrides = settings.role_permissions || {};
    const customRoles = settings.custom_roles || [];
    const builtin = BUILTIN_ROLES.find(r => r.key === roleKey);
    const custom = customRoles.find(r => r.key === roleKey);
    const stored = roleOverrides[roleKey];
    const base = custom || (builtin ? {
      ...builtin,
      perms: Array.isArray(stored) ? mbMergeStoredPerms(stored, roleKey, settings) : builtin.perms,
      builtin: true,
    } : null);
    if (!base) return;
    const currentPerms = new Set(base.perms || []);
    const title = tReplace('agx.role.permsTitle', { role: base.label });
    const html = `
      <div id="role-perm-modal" class="modal-overlay open">
        <div class="modal" style="max-width:620px;">
          <div class="modal-hdr">
            <div class="modal-title"><i class="ph ph-shield-check"></i> ${title}</div>
            <button class="modal-close" onclick="document.getElementById('role-perm-modal')?.remove()">✕</button>
          </div>
          <div style="padding:16px 20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;max-height:60vh;overflow:auto;">
            ${ALL_PAGES.map(p => `
              <label style="display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--border);border-radius:8px;">
                <input type="checkbox" id="rpm-${p.key}" ${currentPerms.has(p.key) ? 'checked' : ''}>
                <span style="font-size:12px;">${p.label}</span>
              </label>
            `).join('')}
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" onclick="document.getElementById('role-perm-modal')?.remove()">${t('muh.adj.cancel')}</button>
            <button class="btn btn-primary" onclick="saveRolePermModal('${roleKey}', '${fid}')">${t('muh.adj.save')}</button>
          </div>
        </div>
      </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
  } catch (e) {
    toast('İzinler açılamadı: ' + e.message, 'err');
  }
}

async function saveRolePermModal(roleKey, fid) {
  if (!_canEditRoleForCurrentUser(roleKey)) { toast('Bu rolü düzenleyemezsiniz', 'warn'); return; }
  const selected = ALL_PAGES.filter(p => document.getElementById(`rpm-${p.key}`)?.checked).map(p => p.key);
  if (!selected.length) { toast('En az bir izin seçin', 'warn'); return; }
  try {
    const firms = await sb(`firms?id=eq.${fid}&select=settings:settings_public`);
    const settings = firms?.[0]?.settings || {};
    const roles = settings.custom_roles || [];
    const custom = roles.find(r => r.key === roleKey);
    if (custom) {
      custom.perms = selected;
    } else {
      const overrides = { ...(settings.role_permissions || {}) };
      overrides[roleKey] = selected;
      settings.role_permissions = overrides;
      settings.role_permissions_rev = MB_PERM_REV;
    }
    await sb(`firms?id=eq.${fid}`, {
      method:'PATCH',
      prefer:'return=minimal',
      body: JSON.stringify({ settings: { ...settings, custom_roles: roles } })
    });
    document.getElementById('role-perm-modal')?.remove();
    await loadRolesPage();
    if (typeof refreshUserPagePerms === 'function') refreshUserPagePerms().catch(() => {});
    toast('İzinler güncellendi ✓', 'ok');
  } catch (e) {
    toast('Kaydetme hatası: ' + e.message, 'err');
  }
}

function userHasPagePerm(key) {
  if (key === 'settings' && currentUser?.role === 'agent') return true;
  if (window._userPagePermsLoaded !== true) {
    const b = BUILTIN_ROLES.find(r => r.key === currentUser?.role);
    if (!b) return true;
    const arr = b.perms || [];
    if (arr.includes(key)) return true;
    if ((key === 'maasim' || key === 'performansim') && arr.includes('muhasebe')) return true;
    return false;
  }
  const p = window._userPagePerms;
  if (p && p.has(key)) return true;
  if (p && (key === 'maasim' || key === 'performansim') && p.has('muhasebe')) return true;
  return false;
}

function _bounceIfPageForbidden() {
  const active = document.querySelector('.page.active');
  const page = active?.id?.startsWith('page-') ? active.id.slice(5) : '';
  if (!page || !ALL_PAGES.some((p) => p.key === page) || userHasPagePerm(page)) return;
  const fallback = [...(window._userPagePerms || [])].find((k) => ALL_PAGES.some((p) => p.key === k));
  if (fallback && fallback !== page) navigate(fallback);
}

async function refreshUserPagePerms() {
  const role = currentUser?.role;
  const builtin = BUILTIN_ROLES.find(r => r.key === role);
  let list = [...(builtin?.perms || [])];
  window._userPagePerms = new Set(list);
  window._userPagePermsLoaded = !!builtin;
  applySidebarPermVisibility();
  try {
    if (!currentUser?.firm_id) return;
    const firms = await sb(`firms?id=eq.${currentUser.firm_id}&select=settings:settings_public`);
    const st = firms?.[0]?.settings || {};
    const ov = st.role_permissions?.[role];
    if (Array.isArray(ov)) list = mbMergeStoredPerms([...ov], role, st);
    else if (!builtin) {
      const cr = (st.custom_roles || []).find(r => r.key === role);
      if (cr?.perms) list = [...cr.perms];
    }
    window._userPagePerms = new Set(list);
    window._userPagePermsLoaded = true;
    applySidebarPermVisibility();
    _bounceIfPageForbidden();
  } catch (e) {}
}

function applySidebarPermVisibility() {
  if (typeof mbApplyNavAccess === 'function') mbApplyNavAccess();
}
