// Yük testi: 10 temsilci görüşmede + 2 süper admin geziniyor.
// Süper admin oturumuyla tarayıcı konsolunda çalışır (token tarayıcıdan çıkmaz):
//   await import('/tests/load/call-load.js'); await mbLoad.run({ sec: 120 })
// Okumalar gerçek firmanın temsilcileri adına yapılır (gerçek veri hacmi),
// yazmalar (nabız, havuz touch) yalnız QA firmalarının temsilcilerine gider.
// Görüşmedeki temsilci "on_call" bildirdiği için havuz bu koltuklara arama vermez.

const READ_FIRM = '00000000-0000-0000-0000-000000000001';
const READ_CAMPS = ['5f7cade6-bed7-40a3-b48c-0991ff47b710', '3526e3ad-b563-4c4a-84e7-884dda1129d4'];
const READ_AGENTS = [
  '85e6c48f-f337-4b07-9d37-94b66413dea7', '089340a1-be51-45cc-a4fd-03e4f6c4645e', '1d0eb7f2-38ee-4431-8533-796ebe24f5e3',
  '8ea60ac5-8e43-4ad6-aa2b-ab002d2cac90', 'fda52b6e-32c3-4894-a5cc-e50b9a8a3901', '206ee585-c63b-48a7-a4c8-129c0768e94e',
  '84e7ac1d-5666-406f-aace-0451bbecce2d', 'd699c352-e82f-4155-8744-6a9980529884', '6fd4a3e6-903c-4b01-b2db-e75fd353bc64',
  '39e27007-2b2e-4662-ad64-20d9ccc0b9b2',
];
const WRITE_SEATS = [
  { id: '24dc30b0-5d05-45b2-a569-27c30a327586', firm: '404b3359-6c13-481e-9f50-dcf1bcde64f1', camps: ['a973bf3d-081a-4ba3-bb50-ed23af6b696e'] },
  { id: 'b3f96a1d-c64f-43be-b003-2bcace092fbc', firm: '404b3359-6c13-481e-9f50-dcf1bcde64f1', camps: ['e2bd91d1-41e1-4bf3-82a3-01afa81ab480'] },
  { id: '86df0dee-4096-4f1e-80b8-9383d3e75068', firm: '9a9a8583-c36f-42ea-a596-61da8778498c', camps: ['8cf63ad1-1b51-45c6-b830-7449b4125b60'] },
  { id: '8486f51f-5c9f-4f64-9b9e-cbfe5a576c2a', firm: '9a9a8583-c36f-42ea-a596-61da8778498c', camps: ['226e5a08-92c1-4c1a-98df-104242cc788e'] },
  { id: 'a2685a23-8ea3-4438-bcbd-4a94f246a56d', firm: '9a9a8583-c36f-42ea-a596-61da8778498c', camps: ['a245c43b-380f-44af-8b22-da176d1a0f30'] },
  { id: '3c9a3617-3916-4112-88cf-8722997ad2ef', firm: 'd0e99561-70c8-4403-9648-d4703de3b737', camps: ['14a9cda5-80fa-4866-94b6-ca4c30fa1843'] },
];

const day = (off) => new Date(Date.now() + (off || 0) * 86400000).toISOString().slice(0, 10);
const enc = encodeURIComponent;

function token() {
  const base = typeof _baseUser !== 'undefined' && _baseUser ? _baseUser : null;
  const cur = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
  return String(base?.session_token || cur?.session_token || '');
}

function headers(as) {
  const h = {
    apikey: SB_KEY,
    Authorization: `Bearer ${SB_KEY}`,
    'Content-Type': 'application/json',
    'x-mb-session': token(),
    'x-mb-user-id': as.id,
    'x-mb-firm-id': as.firm,
    'x-mb-role': as.role || 'agent',
  };
  if (as.seat) h['x-mb-seat'] = as.id;
  return h;
}

const touchAs = () => ({ id: (typeof currentUser !== 'undefined' && currentUser?.id) || '', firm: READ_FIRM, role: 'super_admin' });

const stats = {};
let running = false;

async function hit(tag, as, path, opts) {
  if (!running) return;
  const o = opts || {};
  const h = headers(as);
  if (o.prefer) h.Prefer = o.prefer;
  const url = path.startsWith('fn:') ? `${SB_URL}/functions/v1/${path.slice(3)}` : `${SB_URL}/rest/v1/${path}`;
  const t0 = performance.now();
  let ok = true;
  try {
    const res = await fetch(url, { method: o.method || 'GET', headers: h, body: o.body });
    ok = res.ok;
    await res.text();
  } catch (e) {
    ok = false;
  }
  const ms = Math.round(performance.now() - t0);
  const s = stats[tag] || (stats[tag] = { n: 0, fail: 0, ms: [] });
  s.n += 1;
  if (!ok) s.fail += 1;
  s.ms.push(ms);
}

const rpc = (tag, as, fn, body) => hit(tag, as, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(body || {}) });

// v2: 18.76 sonrası görüşme davranışı (touch 12 sn, takvim taraması 120 sn).
let profile = 'v2';

function agentTasks(i) {
  const v2 = profile === 'v2';
  const rd = { id: READ_AGENTS[i % READ_AGENTS.length], firm: READ_FIRM };
  const w = WRITE_SEATS[i % WRITE_SEATS.length];
  const wr = { id: w.id, firm: w.firm, seat: true };
  const fid = READ_FIRM;
  const settings = `firms?id=eq.${fid}&select=settings:settings_public`;
  const today = day(0);
  return [
    // QA firmalarında santral ayarı yok; touch süper adminin kendi koltuğuna, kampanyasız gider (aynı maliyet).
    [v2 ? 12 : 3, () => hit('agent.touch', touchAs(), 'fn:sip-amd', { method: 'POST', body: JSON.stringify({ action: 'touch', status: 'on_call', campaigns: [] }) })],
    [5, () => rpc('agent.uzak', rd, 'mb_uzak_inbox', { p_device: `load-${i}` })],
    [8, () => hit('agent.meet', rd, `meet_invites?user_id=eq.${rd.id}&select=room_id,created_at,meet_rooms(title,firm_id)&order=created_at.desc&limit=8`)],
    [20, async () => {
      await hit('agent.presence', rd, `agent_sessions?agent_id=eq.${rd.id}&select=status,last_seen&limit=1`);
      await hit('agent.presence', wr, `agent_sessions?agent_id=eq.${wr.id}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ last_seen: new Date().toISOString() }) });
    }],
    [21, () => hit('agent.stale', rd, `contacts?status=eq.calling&or=(last_called_at.is.null,last_called_at.lt.${enc(new Date(Date.now() - 120000).toISOString())})&campaign_id=in.(${READ_CAMPS.join(',')})&select=id,locked_by&limit=80`)],
    [30, () => hit('agent.ticker', rd, `campaigns?id=in.(${READ_CAMPS.join(',')})&select=id,name,settings`)],
    [30, () => hit('agent.directive', rd, settings)],
    [v2 ? 120 : 40, () => Promise.all([
      hit('agent.floor', rd, `takvim_slots?firm_id=eq.${fid}&gun_kapali=eq.false&tarih=gte.${day(-1)}&tarih=lte.${day(7)}&select=id,durum,kilitli_agent_id,appointment_id,campaign_id,tarih,baslangic_saat&order=tarih.asc,id.asc&limit=1000`),
      hit('agent.floor', rd, `appointments?firm_id=eq.${fid}&termin_tarih=gte.${day(-1)}T00:00:00&termin_tarih=lte.${day(7)}T23:59:59&select=id,nachname,durum,agent_id,campaign_id,termin_tarih,slot_id,contact_id&order=termin_tarih.asc,id.asc&limit=1000`),
    ])],
    [45, () => hit('agent.topbar', rd, `appointments?select=id,nachname,durum,agent_id,contact_id,termin_tarih,kayit_tarihi&kayit_tarihi=gte.${today}T00:00:00&kayit_tarihi=lte.${today}T23:59:59&firm_id=eq.${fid}&agent_id=eq.${rd.id}&order=kayit_tarihi.desc&limit=400`)],
    [45, async () => {
      await hit('agent.notif', rd, `appointments?firm_id=eq.${fid}&agent_id=eq.${rd.id}&durum=eq.qc_bekleniyor&select=id,nachname,son_guncelleme,agent_id&order=son_guncelleme.desc&limit=8`);
      await hit('agent.notif', rd, `meet_invites?user_id=eq.${rd.id}&select=room_id,created_at,meet_rooms(title,firm_id)&order=created_at.desc&limit=8`);
      await hit('agent.notif', rd, `appointments?firm_id=eq.${fid}&agent_id=eq.${rd.id}&termin_tarih=gte.${today}&select=id,nachname,telefonnummer,termin_tarih&order=termin_tarih.asc&limit=5`);
      await hit('agent.notif', rd, `takvim_slots?firm_id=eq.${fid}&durum=eq.kilitli&kilitli_at=gte.${enc(new Date(Date.now() - 36 * 3600000).toISOString())}&select=id,campaign_id,tarih,baslangic_saat,kilitli_agent_id,kilitli_at&order=kilitli_at.desc&limit=12`);
    }],
    [60, () => hit('agent.mesai', rd, settings)],
    // Görüşme geçişi: müşteri kartı + oturum/durum günlüğü okumaları.
    [75, async () => {
      await hit('agent.callswap', rd, `agent_sessions?agent_id=eq.${rd.id}&select=id,status,break_code,campaign_id,firm_id,login_at,call_started_at,break_start,telnyx_call_control_id`);
      await hit('agent.callswap', rd, `agent_status_log?agent_id=eq.${rd.id}&ended_at=is.null&select=id,started_at&order=started_at.desc&limit=1`);
      await hit('agent.callswap', rd, `call_logs?select=outcome&agent_id=eq.${rd.id}&started_at=gte.${today}T00:00:00`);
    }],
  ];
}

function adminTasks(k) {
  const me = { id: (typeof currentUser !== 'undefined' && currentUser?.id) || '', firm: READ_FIRM, role: 'super_admin' };
  const fid = READ_FIRM;
  const today = day(0);
  const monthStart = `${today.slice(0, 8)}01T00:00:00`;
  const nowIso = new Date().toISOString();
  const pages = [
    () => Promise.all([
      rpc('admin.dash', me, 'mb_dash_call_pack', { p_from: `${today}T00:00:00`, p_to: nowIso, p_firm: fid, p_agent: null, p_grain: 'hour', p_termin_only: false, p_ai: false, p_detail: true }),
      rpc('admin.dash', me, 'mb_dash_agent_board', { p_from: `${today}T00:00:00`, p_to: nowIso, p_firm: fid }),
      hit('admin.dash', me, `agent_sessions?select=agent_id,firm_id,status,campaign_id,last_seen,updated_at&status=in.(ready,calling,on_call)&firm_id=eq.${fid}&limit=300`),
      rpc('admin.dash', me, 'mb_camp_counts', { p_firm: fid }),
    ]),
    () => rpc('admin.stats', me, 'mb_stats_pack', { p_from: monthStart, p_to: nowIso, p_firm: fid, p_camp: null, p_agent: null }),
    () => Promise.all([
      hit('admin.callhistory', me, `call_logs?select=id&firm_id=eq.${fid}&started_at=gte.${today}T00:00:00`, { method: 'HEAD', prefer: 'count=exact' }),
      hit('admin.callhistory', me, `call_logs?select=id,started_at,outcome,agent_id,campaign_id,phone,duration_sec,contact_id,campaigns(name)&firm_id=eq.${fid}&order=started_at.desc&limit=25&offset=0`),
    ]),
    () => Promise.all([
      hit('admin.attendance', me, `agent_status_log?select=id,agent_id,status,break_code,campaign_id,started_at,ended_at,duration_sec&firm_id=eq.${fid}&started_at=gte.${today}T00:00:00&order=started_at.asc&limit=1000`),
      hit('admin.attendance', me, `call_logs?select=id,agent_id,started_at,duration_sec,outcome,phone,campaign_id&firm_id=eq.${fid}&started_at=gte.${today}T00:00:00&order=started_at.asc&limit=1000`),
    ]),
  ];
  let p = k;
  return [
    [10, () => rpc('admin.livefloor', me, 'mb_live_floor', { p_firm: fid, p_offline: false })],
    [45, () => Promise.all([
      hit('admin.topbar', me, `agent_sessions?select=agent_id,agent_name,status,break_code,break_start,login_at,campaign_id,current_contact_name,call_started_at,call_start,updated_at,last_seen&status=in.(on_call,calling,ready,wrapping,break,online)&firm_id=eq.${fid}`),
      hit('admin.topbar', me, `campaigns?select=id,name,status&status=eq.active&firm_id=eq.${fid}`),
      hit('admin.topbar', me, `appointments?select=id,nachname,durum,agent_id,contact_id,termin_tarih,kayit_tarihi&kayit_tarihi=gte.${today}T00:00:00&kayit_tarihi=lte.${today}T23:59:59&firm_id=eq.${fid}&order=kayit_tarihi.desc&limit=400`),
    ])],
    [60, () => rpc('admin.topbar', me, 'mb_dash_call_pack', { p_from: monthStart, p_to: new Date().toISOString(), p_firm: null, p_agent: null, p_grain: 'none', p_termin_only: false, p_ai: true, p_detail: false })],
    [15, () => { p = (p + 1) % pages.length; return pages[p](); }],
  ];
}

function pct(arr, q) {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
}

function report(sec) {
  const rows = Object.entries(stats).map(([tag, s]) => ({
    tag, n: s.n, fail: s.fail, p50: pct(s.ms, 0.5), p95: pct(s.ms, 0.95), max: Math.max(...s.ms),
  })).sort((a, b) => b.p95 - a.p95);
  const all = Object.values(stats).flatMap((s) => s.ms);
  return {
    sec, profile, total: all.length, per_sec: +(all.length / sec).toFixed(1),
    fail: Object.values(stats).reduce((a, s) => a + s.fail, 0),
    p50: pct(all, 0.5), p95: pct(all, 0.95), max: all.length ? Math.max(...all) : null,
    slow_over_1s: all.filter((x) => x > 1000).length,
    rows,
  };
}

async function run(opts) {
  const o = opts || {};
  const sec = o.sec || 120;
  const agents = o.agents ?? 10;
  const admins = o.admins ?? 2;
  profile = o.profile || 'v2';
  Object.keys(stats).forEach((k) => delete stats[k]);
  running = true;
  const timers = [];
  const plan = [];
  for (let i = 0; i < agents; i++) agentTasks(i).forEach((t) => plan.push(t));
  for (let k = 0; k < admins; k++) adminTasks(k).forEach((t) => plan.push(t));
  plan.forEach(([every, fn]) => {
    const start = setTimeout(() => {
      void fn();
      timers.push(setInterval(() => void fn(), every * 1000));
    }, Math.random() * every * 1000);
    timers.push(start);
  });
  await new Promise((done) => setTimeout(done, sec * 1000));
  running = false;
  timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
  await fetch(`${SB_URL}/functions/v1/sip-amd`, {
    method: 'POST', headers: headers(touchAs()),
    body: JSON.stringify({ action: 'touch', status: 'offline', campaigns: [] }),
  }).catch(() => {});
  return report(sec);
}

window.mbLoad = { run, stats, report };
