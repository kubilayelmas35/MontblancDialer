import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-mb-session, x-mb-user-id, x-mb-firm-id, x-mb-role, x-mb-seat',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(data: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
const EOL = CR + LF;

function clean(value: unknown, max = 80) {
  return String(value || '').split(CR).join('').split(LF).join('').trim().slice(0, max);
}

function onlyDigits(value: string) {
  return value.split('').filter((ch) => ch >= '0' && ch <= '9').join('');
}

function phoneText(value: string) {
  return value.split('').filter((ch) => (ch >= '0' && ch <= '9') || ch === '+').join('');
}

function amiPacket(text: string) {
  const out: Record<string, string> = {};
  String(text || '').split(LF).forEach((line) => {
    const row = line.split(CR).join('');
    const i = row.indexOf(':');
    if (i < 1) return;
    out[row.slice(0, i).trim().toLowerCase()] = row.slice(i + 1).trim();
  });
  return out;
}

type Ami = { host: string; port: number; user: string; secret: string; trunk: string; tls: boolean };

// firms.settings personelce yazılabilir; bağlantı bilgisi yalnız servis rolünün okuduğu tablodan gelir.
async function loadAmi(admin: ReturnType<typeof createClient>, firmId: string): Promise<Ami | null> {
  const { data } = await admin.from('firm_ami').select('host,port,username,secret,trunk,tls').eq('firm_id', firmId).maybeSingle();
  if (!data) return null;
  const trunk = clean(data.trunk, 40);
  const cfg: Ami = {
    host: clean(data.host, 120),
    port: Number(data.port) || 5039,
    user: clean(data.username, 40),
    secret: clean(data.secret, 80),
    trunk: /^[A-Za-z0-9_.-]{1,40}$/.test(trunk) ? trunk : '',
    tls: data.tls !== false,
  };
  return cfg.host && cfg.user && cfg.secret && cfg.trunk ? cfg : null;
}

async function amiSend(cfg: Ami, lines: string[], waitMs = 8000) {
  const [res] = await amiMany(cfg, [lines], waitMs);
  if (String(res?.response || '').toLowerCase() === 'error') throw new Error(res.message || 'ami');
  return res || { channel: '' };
}

function amiOpen(cfg: Ami, ms = 4000) {
  const connect = cfg.tls
    ? Deno.connectTls({ hostname: cfg.host, port: cfg.port })
    : Deno.connect({ hostname: cfg.host, port: cfg.port });
  return new Promise<Deno.Conn>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('ami-timeout')), ms);
    connect.then((conn) => { clearTimeout(timer); resolve(conn); }, (err) => { clearTimeout(timer); reject(err); });
  });
}

async function amiCommand(cfg: Ami, command: string) {
  const { user, secret } = cfg;
  const conn = await amiOpen(cfg);
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const reader = conn.readable.getReader();
  let buf = '';
  let closed = false;
  const wake: Array<() => void> = [];
  const pump = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value);
        wake.splice(0).forEach((fn) => fn());
      }
    } catch { /* closed */ }
    closed = true;
    wake.splice(0).forEach((fn) => fn());
  })();
  const readUntil = async (marker: string, ms: number) => {
    const deadline = Date.now() + ms;
    while (!buf.includes(marker) && !closed && Date.now() < deadline) {
      const left = Math.max(20, deadline - Date.now());
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        wake.push(() => { clearTimeout(timer); resolve(); });
      });
    }
    const at = buf.indexOf(marker);
    if (at < 0) return '';
    const packet = buf.slice(0, at + marker.length);
    buf = buf.slice(at + marker.length);
    return packet;
  };
  const frame = (rows: string[]) => enc.encode(rows.join(EOL) + EOL + EOL);
  try {
    await readUntil(LF, 4000);
    buf = '';
    await conn.write(frame(['Action: Login', `Username: ${user}`, `Secret: ${secret}`, 'Events: off']));
    const login = amiPacket(await readUntil(EOL + EOL, 8000));
    if (String(login.response || '').toLowerCase() !== 'success') throw new Error(login.message || 'ami-login');
    await conn.write(frame(['Action: Command', `Command: ${command}`]));
    const dump = await readUntil('--END COMMAND--', 8000);
    return dump || buf;
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
    try { conn.close(); } catch { /* ignore */ }
    await pump.catch(() => undefined);
  }
}

async function amiMany(cfg: Ami, batches: string[][], waitMs = 8000) {
  const { user, secret } = cfg;
  const conn = await amiOpen(cfg);
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const reader = conn.readable.getReader();
  let buf = '';
  let closed = false;
  const wake: Array<() => void> = [];
  const pump = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value);
        const pending = wake.splice(0);
        pending.forEach((fn) => fn());
      }
    } catch { /* closed */ }
    closed = true;
    wake.splice(0).forEach((fn) => fn());
  })();
  const readUntil = async (marker: string, ms: number) => {
    const deadline = Date.now() + ms;
    while (!buf.includes(marker) && !closed && Date.now() < deadline) {
      const left = Math.max(20, deadline - Date.now());
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        wake.push(() => { clearTimeout(timer); resolve(); });
      });
    }
    const at = buf.indexOf(marker);
    if (at < 0) return '';
    const packet = buf.slice(0, at + marker.length);
    buf = buf.slice(at + marker.length);
    return packet;
  };
  const frame = (rows: string[]) => enc.encode(rows.join(EOL) + EOL + EOL);
  // Olay paketi cevap sanılırsa çıkan arama başarısız yazılır ve havuz durmadan yeni numara çevirir.
  const readResponse = async (ms: number) => {
    const until = Date.now() + ms;
    while (Date.now() < until && !closed) {
      const pkt = amiPacket(await readUntil(EOL + EOL, Math.max(50, until - Date.now())));
      if (pkt.response) return pkt;
    }
    return {} as Record<string, string>;
  };
  const out: Record<string, string>[] = [];
  try {
    await readUntil(LF, 4000);
    buf = '';
    await conn.write(frame(['Action: Login', `Username: ${user}`, `Secret: ${secret}`, 'Events: off']));
    const login = await readResponse(8000);
    if (String(login.response || '').toLowerCase() !== 'success') {
      throw new Error(login.message || 'ami-login');
    }
    for (const lines of batches) {
      try {
        await conn.write(frame(lines));
        const res = await readResponse(waitMs);
        out.push({ ...res, channel: '' });
      } catch (e) {
        out.push({ response: 'Error', message: String((e as Error)?.message || 'ami') });
      }
    }
    return out;
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
    try { conn.close(); } catch { /* ignore */ }
    await pump.catch(() => undefined);
  }
}

function aiCampIds(row: Record<string, any>) {
  const focus = Array.isArray(row?.focus_ids) ? row.focus_ids.map((id: unknown) => String(id || '')).filter((id: string) => uuidRe.test(id)) : [];
  if (focus.length) return focus.slice(0, 80);
  const many = Array.isArray(row?.campaign_ids) ? row.campaign_ids.map((id: unknown) => String(id || '')).filter((id: string) => uuidRe.test(id)) : [];
  if (many.length) return many.slice(0, 80);
  const one = String(row?.campaign_id || '');
  return uuidRe.test(one) ? [one] : [];
}

function aiWithinHours(row: Record<string, any>) {
  const from = String(row?.call_from || '').slice(0, 5);
  const until = String(row?.call_until || '').slice(0, 5);
  if (!from || !until) return true;
  const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  return hhmm >= from && hhmm <= until;
}

const AI_ALIVE_GRACE_MS = 5 * 60000;

function aiAliveMin(row: Record<string, any>) {
  const n = Number(row?.alive_min);
  return [30, 60, 90, 120].includes(n) ? n : 30;
}

async function patchAiStaff(admin: ReturnType<typeof createClient>, firmId: string, patches: Map<string, Record<string, unknown>>) {
  if (!patches.size) return;
  const { data: fresh } = await admin.from('firms').select('settings').eq('id', firmId).maybeSingle();
  const current = (fresh?.settings || {}) as Record<string, any>;
  const list = Array.isArray(current.ai_staff) ? current.ai_staff : [];
  current.ai_staff = list.map((row: any) => {
    const patch = patches.get(String(row?.id || ''));
    if (!patch || row?.running !== true) return row;
    if (patch.running === false && Date.parse(String(row?.alive_at || '')) > Number(patch._seen || 0)) return row;
    const { _seen, ...rest } = patch;
    return { ...row, ...rest };
  });
  await admin.from('firms').update({ settings: current }).eq('id', firmId);
}

async function ensureAiSeatUser(admin: ReturnType<typeof createClient>, firmId: string, settings: Record<string, any>, staff: Record<string, any>) {
  const have = String(staff?.user_id || '');
  if (uuidRe.test(have)) return have;
  const slug = String(staff?.id || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  if (!slug) return '';
  const email = `ai.${slug}.${firmId.replace(/-/g, '').slice(0, 12)}@callin.internal`;
  const { data: found } = await admin.from('users').select('id').eq('email', email).maybeSingle();
  let userId = found?.id ? String(found.id) : '';
  if (!userId) {
    const { data: made } = await admin.from('users').insert({
      firm_id: firmId,
      email,
      name: String(staff?.name || slug).slice(0, 40),
      role: 'ai',
      is_active: true,
      password_hash: `!ai!${crypto.randomUUID()}`,
    }).select('id').maybeSingle();
    userId = made?.id ? String(made.id) : '';
  }
  if (!userId) return '';
  staff.user_id = userId;
  const list = Array.isArray(settings.ai_staff) ? settings.ai_staff : [];
  settings.ai_staff = list.map((row: any) => String(row?.id || '') === String(staff.id) ? { ...row, user_id: userId } : row);
  await admin.from('firms').update({ settings }).eq('id', firmId);
  return userId;
}

async function queueQcLegs(admin: ReturnType<typeof createClient>, firmId: string, userId: string, staff: Record<string, any>) {
  const camps = aiCampIds(staff);
  if (!camps.length) return;
  const statuses = Array.isArray(staff.call_statuses) && staff.call_statuses.length ? staff.call_statuses.map((key: unknown) => String(key || '')).filter(Boolean).slice(0, 12) : ['qc_bekleniyor'];
  const parallel = Math.max(1, Math.min(3, Number(staff.parallel) || 1));
  const { count } = await admin.from('amd_legs').select('id', { count: 'exact', head: true }).eq('agent_id', userId).in('status', ['queued', 'ringing', 'human', 'bridged']);
  const room = parallel - Number(count || 0);
  if (room <= 0) return;
  const { data: rows } = await admin.from('appointments').select('id,telefonnummer,campaign_id,contact_id').eq('firm_id', firmId).in('campaign_id', camps).in('durum', statuses).order('termin_tarih', { ascending: true }).limit(room);
  for (const appt of rows || []) {
    const dest = onlyDigits(String(appt.telefonnummer || ''));
    if (dest.length < 8) continue;
    const { data: open } = await admin.from('amd_legs').select('id').eq('firm_id', firmId).eq('dest', dest).in('status', ['queued', 'ringing', 'human', 'bridged']).limit(1);
    if (open?.length) continue;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const token = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    await admin.from('amd_legs').insert({
      id: crypto.randomUUID(),
      firm_id: firmId,
      campaign_id: appt.campaign_id,
      contact_id: appt.contact_id,
      dest,
      token,
      status: 'queued',
      pool: true,
      logged: false,
      agent_id: userId,
    });
  }
}

async function noteStall(
  admin: ReturnType<typeof createClient>,
  firmId: string,
  agentId: string | null,
  kind: string,
  ms: number | null,
  detail: string,
) {
  await admin.rpc('mb_ops_stall', {
    p_firm: firmId,
    p_agent: agentId,
    p_kind: kind,
    p_ms: ms == null ? null : Math.round(ms),
    p_detail: detail.slice(0, 180),
  }).then(() => {}, () => {});
}

async function drivePool(admin: ReturnType<typeof createClient>, ami: Ami, trunk: string, firmId: string, plan: Record<string, any>) {
  const dial = Array.isArray(plan.dial) ? plan.dial as Record<string, string>[] : [];
  const deliver = (Array.isArray(plan.deliver) ? plan.deliver as Record<string, string>[] : []).filter((row) => clean(row.channel, 160) && onlyDigits(String(row.extension || '')));
  const hangup = (Array.isArray(plan.hangup) ? plan.hangup as Record<string, string>[] : []).filter((row) => clean(row.channel, 160));
  const hook = `${Deno.env.get('SUPABASE_URL') || ''}/functions/v1/sip-amd`;
  const key = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const batches: string[][] = [];
  dial.forEach((row) => {
    const dest = onlyDigits(String(row.dest || ''));
    const caller = phoneText(String(row.caller || ''));
    const legToken = clean(row.token, 80);
    batches.push([
      'Action: Originate',
      `Channel: Local/${dest}@mb-screen`,
      'Context: mb-wait',
      'Exten: s',
      'Priority: 1',
      'Async: true',
      'Timeout: 45000',
      caller ? `CallerID: ${caller}` : 'CallerID: Montblanc',
      `Variable: __MB_TOKEN=${legToken},__MB_HOOK=${hook},__MB_KEY=${key},__MB_TRUNK=${trunk},__MB_CALLER=${onlyDigits(caller)},__MB_DEST=${dest}`,
      `ActionID: ${clean(row.id, 40)}`,
    ]);
  });
  deliver.forEach((row) => {
    const ext = onlyDigits(String(row.extension || ''));
    const channel = clean(row.channel, 160);
    const context = /^8\d{3}$/.test(ext) ? 'mb-ai' : 'mb-deliver';
    batches.push(['Action: Redirect', `Channel: ${channel}`, `Context: ${context}`, `Exten: ${ext}`, 'Priority: 1']);
  });
  hangup.forEach((row) => {
    batches.push(['Action: Hangup', `Channel: ${clean(row.channel, 160)}`]);
  });
  let results: Record<string, string>[] = [];
  let amiMs = 0;
  if (batches.length) {
    const t0 = Date.now();
    try {
      results = await amiMany(ami, batches);
      amiMs = Date.now() - t0;
    } catch (e) {
      amiMs = Date.now() - t0;
      await noteStall(admin, firmId, null, 'pbx_down', amiMs, String((e as Error)?.message || 'ami'));
      return { ok: false, error: String((e as Error)?.message || 'ami'), offer: plan.offer || null, waiting: plan.waiting || 0, ringing: plan.ringing || 0 };
    }
    if (amiMs >= 1000) await noteStall(admin, firmId, null, 'pbx_slow', amiMs, `hetzner ${batches.length}`);
  }
  let notedFail = false;
  const noteFail = async (detail: string) => {
    if (notedFail) return;
    notedFail = true;
    await noteStall(admin, firmId, null, 'pbx_down', amiMs, detail);
  };
  for (let i = 0; i < dial.length; i++) {
    const row = dial[i];
    const res = results[i] || {};
    const failed = String(res.response || '').toLowerCase() === 'error';
    if (failed) {
      await noteFail(String(res.message || 'originate'));
      const { data: killed } = await admin.from('amd_legs').update({ status: 'no_answer', logged: true }).eq('id', row.id).eq('status', 'queued').select('id');
      if (killed?.length) {
        await admin.rpc('mb_pool_release', {
          p_contact: row.contact_id,
          p_status: 'no_answer',
          p_firm: firmId,
          p_campaign: row.campaign_id,
          p_phone: row.dest,
          p_started: new Date().toISOString(),
        });
      }
      continue;
    }
    const patch: Record<string, string> = { status: 'ringing' };
    if (res.channel) patch.asterisk_channel = clean(res.channel, 160);
    await admin.from('amd_legs').update(patch).eq('id', row.id).eq('status', 'queued');
  }
  let deliverFail = '';
  await Promise.all(deliver.map((row, index) => {
    const res = results[dial.length + index] || {};
    if (String(res.response || '').toLowerCase() !== 'success') {
      if (!deliverFail) deliverFail = String(res.message || 'redirect');
      return null;
    }
    return admin.from('amd_legs').update({
      status: 'bridged',
      bridged_at: new Date().toISOString(),
    }).eq('id', row.id).eq('status', 'human');
  }));
  if (deliverFail) await noteFail(deliverFail);
  return { ok: true, offer: plan.offer || null, waiting: plan.waiting || 0, ringing: plan.ringing || 0 };
}

const poolJobs: Array<() => Promise<void>> = [];
let poolPump: Promise<void> | null = null;

function pumpPoolDrive() {
  if (poolPump) return;
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  const keep = (async () => {
    while (poolJobs.length) {
      const job = poolJobs.shift();
      if (job) await job();
    }
  })().finally(() => {
    poolPump = null;
    if (poolJobs.length) pumpPoolDrive();
  });
  poolPump = keep;
  if (runtime?.waitUntil) runtime.waitUntil(keep);
}

function enqueuePoolDrive(
  admin: ReturnType<typeof createClient>,
  ami: Ami,
  trunk: string,
  firmId: string,
  plan: Record<string, any>,
) {
  const dial = Array.isArray(plan.dial) ? plan.dial : [];
  const deliver = Array.isArray(plan.deliver) ? plan.deliver : [];
  const hangup = Array.isArray(plan.hangup) ? plan.hangup : [];
  if (!dial.length && !deliver.length && !hangup.length) return;
  poolJobs.push(() => drivePool(admin, ami, trunk, firmId, plan).then(() => undefined, (err) => {
    console.log('[pool-drive]', String((err as Error)?.message || err));
  }));
  pumpPoolDrive();
}

// İnsan açtığında 8 sn'lik taramayı beklemeden boş koltuğa verir. Planlayıcı firma kilidiyle çalışır.
async function deliverNow(admin: ReturnType<typeof createClient>, firmId: string) {
  if (!uuidRe.test(firmId)) return;
  const fresh = new Date(Date.now() - 12000).toISOString();
  const { data: ready } = await admin.from('pool_seats').select('agent_id,campaigns,status').eq('firm_id', firmId).eq('status', 'ready').gt('last_seen', fresh).order('ready_since', { ascending: true }).limit(1);
  let seat = ready?.[0];
  if (!seat?.agent_id) {
    const { data: calling } = await admin.from('pool_seats').select('agent_id,campaigns,status').eq('firm_id', firmId).eq('status', 'calling').gt('last_seen', fresh).limit(1);
    seat = calling?.[0];
  }
  if (!seat?.agent_id) return;
  const ami = await loadAmi(admin, firmId);
  if (!ami) return;
  const seatStatus = seat.status === 'calling' ? 'calling' : 'ready';
  const { data: plan, error } = await admin.rpc('mb_pool_plan', {
    p_firm: firmId,
    p_agent: seat.agent_id,
    p_status: seatStatus,
    p_campaigns: Array.isArray(seat.campaigns) ? seat.campaigns : [],
  });
  if (error || !plan) return;
  await drivePool(admin, ami, ami.trunk, firmId, plan as Record<string, any>);
}

function aiSalutation(first: string, last: string) {
  const f = String(first || '').trim();
  const l = String(last || '').trim();
  if (!l) return f;
  const couple = /(^|\s)(u\.|und)(\s|$)|[&,+/]/i.test(f);
  const initials = !f || /^([A-Za-zÄÖÜäöü]\.\s*)+$/.test(f) || f.replace(/[^A-Za-zÄÖÜäöüß]/g, '').length <= 1;
  return couple || initials ? `Familie ${l}` : `${f} ${l}`;
}

function packLine(value: string, max: number) {
  return String(value || '').replace(/[\r\n^~,()"\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function berlinWhen(raw: string) {
  const ms = Date.parse(String(raw || ''));
  if (!Number.isFinite(ms)) return { day: '', clock: '' };
  const parts = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const bit = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return { day: `${bit('day')}.${bit('month')}.`, clock: `${bit('hour')}:${bit('minute')}` };
}

const mailboxRe = /anrufbeantworter|mailbox|sprachbox|voicemail|signalton|piepton|nach dem ton|nachricht hinterlassen|hinterlassen sie|vielen dank f(ü|u)r ihren anruf|danke f(ü|u)r ihren anruf|nicht erreichbar|nicht zu erreichen|kein anschluss|der teilnehmer|the person you|not available/i;

// Sonucu yalnız personel sonuc_yaz ile yazar; yazmadıysa konuşma olmamış sayılır.
function aiLogOutcome(appt: Record<string, any>, userText: string, ended: string) {
  const durum = String(appt?.durum || '').toLowerCase();
  if (durum === 'qc_bekleniyor' || durum === 'appointment') return 'appointment';
  if (['negative', 'callback', 'no_answer', 'voicemail', 'dnc', 'busy', 'phone_off', 'basarili', 'basarisiz', 'beklemede', 'ulasilamadi', 'iptal'].includes(durum)) return durum;
  if (/voicemail/i.test(ended) || mailboxRe.test(userText)) return 'voicemail';
  return 'no_answer';
}

async function closeAiContact(admin: ReturnType<typeof createClient>, contactId: string, outcome: string) {
  if (!uuidRe.test(contactId)) return;
  const status = ['appointment', 'basarili', 'qc_bekleniyor'].includes(outcome) ? 'appointment'
    : ['negative', 'basarisiz', 'dnc', 'iptal'].includes(outcome) ? 'negative'
    : ['callback', 'beklemede'].includes(outcome) ? 'callback'
    : outcome === 'voicemail' ? 'voicemail'
    : 'no_answer';
  const { data: row } = await admin.from('contacts').select('attempt_count').eq('id', contactId).eq('status', 'calling').maybeSingle();
  if (!row) return;
  await admin.from('contacts').update({
    status,
    locked_by: null,
    locked_at: null,
    attempt_count: (Number(row.attempt_count) || 0) + 1,
    last_called_at: new Date().toISOString(),
  }).eq('id', contactId).eq('status', 'calling');
}

// Havuzdan ElevenLabs'e düşen konuşmanın sesi. Telesekreter ve açılmayan aramada süre yok, onlar yazılmaz.
async function pullAiRecordings(admin: ReturnType<typeof createClient>, firmId: string, settings: Record<string, any>) {
  const key = String(settings?.integrations?.elevenlabs_api_key || '').slice(0, 300);
  const hasAi = Array.isArray(settings?.ai_staff) && settings.ai_staff.length > 0;
  if (!key || !hasAi) return;
  const listed = await elJson(key, 'GET', '/v1/convai/conversations?page_size=20');
  const rows = Array.isArray(listed.data?.conversations) ? listed.data.conversations : [];
  const fresh = Math.floor(Date.now() / 1000) - 45 * 60;
  let saved = 0;
  let looked = 0;
  for (const row of rows) {
    if (saved >= 2 || looked >= 4) break;
    const conv = String(row?.conversation_id || '');
    if (!conv || String(row?.status || '').toLowerCase() !== 'done') continue;
    const start = Number(row?.start_time_unix_secs || 0);
    if (start && start < fresh) continue;
    if (row?.call_duration_secs === 0) continue;
    const tag = `el:${conv}`;
    const { data: dup } = await admin.from('call_logs').select('id,recording_url,ai_cost_settled').eq('telnyx_call_id', tag).maybeSingle();
    if (dup?.recording_url && dup?.ai_cost_settled) continue;
    looked += 1;
    const detail = await elJson(key, 'GET', `/v1/convai/conversations/${encodeURIComponent(conv)}`);
    if (!detail.ok) continue;
    const meta = detail.data?.metadata || {};
    const rawSecs = meta.call_duration_secs ?? meta.duration_secs ?? detail.data?.call_duration_secs ?? row?.call_duration_secs;
    if (rawSecs == null || rawSecs === '') continue;
    const secs = Math.round(Number(rawSecs));
    if (!(secs > 0)) continue;
    const dyn = detail.data?.conversation_initiation_client_data?.dynamic_variables || {};
    const token = String(dyn.sip_callin_token || dyn.callin_token || dyn.sip_x_callin_token || '').trim();
    if (!/^[a-f0-9]{32}$/i.test(token)) continue;
    const { data: appt } = await admin.from('appointments').select('id,firm_id,campaign_id,contact_id,telefonnummer,durum,form_ek').eq('firm_id', firmId).filter('form_ek->>callin_token', 'eq', token).maybeSingle();
    if (!appt?.id) continue;
    const rawCost = Number(meta.cost_fiat ?? row?.cost_fiat);
    const rawOk = Number.isFinite(rawCost) && rawCost > 0;
    let url = String(dup?.recording_url || '');
    if (!url) {
      const audioRes = await fetch(`https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(conv)}/audio`, { headers: { 'xi-api-key': key } });
      if (audioRes.ok) {
        const bytes = new Uint8Array(await audioRes.arrayBuffer());
        if (bytes.byteLength >= 500) {
          const path = `${firmId}/el-${conv}.mp3`;
          const up = await admin.storage.from('call-recordings').upload(path, bytes, { contentType: audioRes.headers.get('content-type') || 'audio/mpeg', upsert: true });
          if (!up.error) url = admin.storage.from('call-recordings').getPublicUrl(path).data.publicUrl || '';
        }
      }
    }
    if (!url && !rawOk && !dup?.id) continue;
    const turns = Array.isArray(detail.data?.transcript) ? detail.data.transcript : [];
    const transcript = turns.filter((line: any) => line?.message).map((line: any) => `${line.role === 'agent' ? 'YZ' : 'Kisi'}: ${String(line.message).slice(0, 400)}`).join('\n').slice(0, 2800);
    const userText = turns.filter((line: any) => line?.role === 'user' && line?.message).map((line: any) => String(line.message)).join(' ').slice(0, 1200);
    const ended = String(meta.termination_reason || detail.data?.termination_reason || '');
    const calls = turns.flatMap((line: any) => Array.isArray(line?.tool_calls) ? line.tool_calls : []);
    const vmTool = calls.some((call: any) => String(call?.tool_name || call?.name || '') === 'voicemail_detection');
    const summary = String(detail.data?.analysis?.transcript_summary || '').slice(0, 600);
    const ek = appt.form_ek && typeof appt.form_ek === 'object' ? appt.form_ek : {};
    const staffId = String(ek.callin_staff_id || '').slice(0, 40);
    const opName = String(ek.callin_staff_name || staffId || 'YZ').slice(0, 80);
    const by = String(ek.callin_user_id || '');
    const kind = ek.callin_kind === 'qc' ? 'ai_qc' : 'ai_sales';
    const notes = [summary, transcript].filter(Boolean).join('\n\n').slice(0, 3500);
    const started = Number(meta.start_time_unix_secs) > 0 ? new Date(Number(meta.start_time_unix_secs) * 1000).toISOString() : new Date(Date.now() - secs * 1000).toISOString();
    const log = {
      contact_id: appt.contact_id || null,
      campaign_id: appt.campaign_id || null,
      firm_id: firmId,
      agent_id: uuidRe.test(by) ? by : null,
      operator_name: opName,
      ai_staff_id: staffId || null,
      phone: String(appt.telefonnummer || '').slice(0, 40) || null,
      outcome: aiLogOutcome(appt, userText, vmTool ? `voicemail ${ended}` : ended),
      duration_sec: secs,
      notes,
      telnyx_call_id: tag,
      started_at: started,
      ended_at: new Date().toISOString(),
      recording_url: url || null,
      work_type: kind,
    };
    let logId = String(dup?.id || '');
    if (logId) {
      const patch: Record<string, unknown> = { notes, duration_sec: secs, outcome: log.outcome, operator_name: opName, ai_staff_id: staffId || null, work_type: kind };
      if (url) patch.recording_url = url;
      await admin.from('call_logs').update(patch).eq('id', logId);
    } else {
      const { data: made, error } = await admin.from('call_logs').insert(log).select('id').maybeSingle();
      if (error) console.error('ai recording log', error.message);
      logId = String(made?.id || '');
    }
    if (logId && (ek.callin_state !== 'done' || ek.callin_log !== logId)) {
      await admin.from('appointments').update({ form_ek: { ...ek, callin_conv: conv, callin_log: logId, callin_sec: secs, callin_state: 'done' } }).eq('id', appt.id);
    }
    await closeAiContact(admin, String(appt.contact_id || ''), log.outcome);
    if (ek.callin_leg) await admin.from('amd_legs').update({ logged: true }).eq('token', String(ek.callin_leg)).eq('status', 'done');
    if (logId && rawOk && !dup?.ai_cost_settled) {
      const charged = await admin.rpc('mb_ai_charge', { p_log: logId, p_raw: rawCost });
      if (charged.error) console.error('ai charge', charged.error.message);
    }
    if (url) saved += 1;
  }
}

// ElevenLabs kaydı gelmeyen (hemen kapanan) YZ görüşmesinde kişi "aranıyor"da kalmasın.
async function closeQuietAiLegs(admin: ReturnType<typeof createClient>, firmId: string, staffList: Record<string, any>[]) {
  const ids = staffList.map((row) => String(row?.user_id || '')).filter((id) => uuidRe.test(id));
  if (!ids.length) return;
  const { data: legs } = await admin.from('amd_legs').select('id,token,contact_id')
    .eq('firm_id', firmId).eq('pool', true).eq('status', 'done').eq('logged', false).in('agent_id', ids)
    .lt('created_at', new Date(Date.now() - 20 * 60000).toISOString()).limit(20);
  for (const leg of legs || []) {
    await closeAiContact(admin, String(leg.contact_id || ''), 'no_answer');
    const { data: appt } = await admin.from('appointments').select('id,form_ek').eq('firm_id', firmId).filter('form_ek->>callin_leg', 'eq', String(leg.token || '')).maybeSingle();
    if (appt?.id && appt.form_ek?.callin_state === 'dialing') {
      await admin.from('appointments').update({ form_ek: { ...appt.form_ek, callin_state: 'done' } }).eq('id', appt.id);
    }
    await admin.from('amd_legs').update({ logged: true }).eq('id', leg.id);
  }
}

async function elJson(key: string, method: string, path: string, payload?: unknown) {
  const res = await fetch(`https://api.elevenlabs.io${path}`, {
    method,
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  let data: any = null;
  try { data = await res.json(); } catch { data = null; }
  return { ok: res.ok, status: res.status, data };
}

async function saveEleven(admin: ReturnType<typeof createClient>, firmId: string, patch: Record<string, unknown>) {
  const { data: fresh } = await admin.from('firms').select('settings').eq('id', firmId).maybeSingle();
  const current = (fresh?.settings || {}) as Record<string, any>;
  const ai = current.ai && typeof current.ai === 'object' ? current.ai : {};
  const eleven = { ...(ai.eleven && typeof ai.eleven === 'object' ? ai.eleven : {}), ...patch };
  await admin.from('firms').update({ settings: { ...current, ai: { ...ai, eleven } } }).eq('id', firmId);
}

async function ensureAiLine(admin: ReturnType<typeof createClient>, firmId: string, settings: Record<string, any>, ext: string, staff: Record<string, any>) {
  try {
    const key = String(settings?.integrations?.elevenlabs_api_key || '').slice(0, 300);
    const pass = String(settings?.integrations?.sip_ai_pass || '');
    const user = String(settings?.integrations?.sip_ai_user || 'eleven').slice(0, 80);
    if (!key || !pass || !/^8\d{3}$/.test(ext)) return;
    const eleven = settings?.ai?.eleven && typeof settings.ai.eleven === 'object' ? settings.ai.eleven : {};
    const inbound = { ...(eleven.inbound || {}) } as Record<string, string>;
    if (inbound[ext]) return;
    const tried = Date.parse(String(eleven.inbound_try || '')) || 0;
    if (Date.now() - tried < 30 * 60 * 1000) return;
    const agents = eleven.agents && typeof eleven.agents === 'object' ? eleven.agents : {};
    const voice = String(staff?.voice_id || '').replace(/[^A-Za-z0-9]/g, '');
    const hit = Object.entries(agents).find(([name, row]) => voice && name.includes(voice) && (row as any)?.id)
      || Object.entries(agents).find(([, row]) => (row as any)?.id);
    const own = String(staff?.el_agent || '');
    const agentId = /^agent_[a-z0-9]{10,60}$/i.test(own) ? own : String((hit?.[1] as any)?.id || '');
    if (!agentId) return;
    const number = `ai${ext}`;
    const trunk = {
      media_encryption: 'disabled',
      allowed_addresses: ['2.31.196.149/32'],
      credentials: { username: user, password: pass },
    };
    let made = await elJson(key, 'POST', '/v1/convai/phone-numbers', {
      provider: 'sip_trunk',
      label: number,
      phone_number: number,
      agent_id: agentId,
      inbound_trunk_config: trunk,
    });
    if (!made.ok) {
      made = await elJson(key, 'POST', '/v1/convai/phone-numbers', {
        provider: 'sip_trunk',
        label: number,
        phone_number: number,
        inbound_trunk_config: trunk,
      });
    }
    let phoneId = String(made.data?.phone_number_id || '');
    if (!phoneId) {
      const list = await elJson(key, 'GET', '/v1/convai/phone-numbers');
      const rows = Array.isArray(list.data) ? list.data : (Array.isArray(list.data?.phone_numbers) ? list.data.phone_numbers : []);
      const hit = rows.find((item: any) => String(item?.phone_number || '') === number);
      phoneId = String(hit?.phone_number_id || '');
    }
    if (!phoneId) {
      await saveEleven(admin, firmId, { inbound_try: new Date().toISOString() });
      eleven.inbound_try = new Date().toISOString();
      return;
    }
    if (!String(made.data?.agent_id || made.data?.assigned_agent?.agent_id || '')) {
      await elJson(key, 'PATCH', `/v1/convai/phone-numbers/${encodeURIComponent(phoneId)}`, { agent_id: agentId });
    }
    inbound[ext] = phoneId;
    settings.ai = { ...(settings.ai || {}), eleven: { ...eleven, inbound } };
    await saveEleven(admin, firmId, { inbound });
  } catch { /* hat yine de havuza oturur */ }
}

async function bumpAiAgents(admin: ReturnType<typeof createClient>, firmId: string, settings: Record<string, any>) {
  try {
    const key = String(settings?.integrations?.elevenlabs_api_key || '').slice(0, 300);
    if (!key) return;
    const eleven = settings?.ai?.eleven && typeof settings.ai.eleven === 'object' ? settings.ai.eleven : {};
    if (String(eleven.prompt_rev || '') === 'v11' && String(eleven.tool_rev || '') === 'sip2') return;
    const tools = { ...(eleven.tools && typeof eleven.tools === 'object' ? eleven.tools : {}) } as Record<string, string>;
    for (const name of ['takvim_bak', 'sonuc_yaz']) {
      const id = String(tools[name] || '');
      if (!id) continue;
      const got = await elJson(key, 'GET', `/v1/convai/tools/${encodeURIComponent(id)}`);
      const cfg = got.data?.tool_config;
      const callin = cfg?.api_schema?.query_params_schema?.properties?.callin;
      if (!got.ok || !callin) return;
      callin.dynamic_variable = 'sip_callin_token';
      const patched = await elJson(key, 'PATCH', `/v1/convai/tools/${encodeURIComponent(id)}`, { tool_config: cfg });
      if (!patched.ok) return;
    }
    const sampleId = String(tools.takvim_bak || tools.sonuc_yaz || '');
    const sample = sampleId ? await elJson(key, 'GET', `/v1/convai/tools/${encodeURIComponent(sampleId)}`) : { ok: false, data: null };
    const sampleUrl = String(sample.data?.tool_config?.api_schema?.url || '');
    if (!tools.insana_aktar && !sampleUrl) return;
    if (!tools.insana_aktar && sampleUrl) {
      const made = await elJson(key, 'POST', '/v1/convai/tools', {
        tool_config: {
          type: 'webhook',
          name: 'insana_aktar',
          description: 'Hand the live call to a ready human on this campaign. transferred: a colleague takes the line. no_agent: nobody is free.',
          response_timeout_secs: 20,
          api_schema: {
            url: sampleUrl,
            method: 'POST',
            query_params_schema: {
              properties: {
                callin: { type: 'string', dynamic_variable: 'sip_callin_token' },
                tool: { type: 'string', constant_value: 'insana_aktar' },
              },
            },
            request_body_schema: {
              type: 'object',
              properties: { why: { type: 'string', description: 'One short reason, optional' } },
            },
          },
        },
      });
      const newId = String(made.data?.id || '');
      if (!made.ok || !newId) return;
      tools.insana_aktar = newId;
      await saveEleven(admin, firmId, { tools });
      eleven.tools = tools;
    }
    const agents = eleven.agents && typeof eleven.agents === 'object' ? eleven.agents : {};
    const ids = [...new Set(Object.values(agents).map((row: any) => String(row?.id || '')).filter(Boolean))];
    for (const id of ids) {
      const got = await elJson(key, 'GET', `/v1/convai/agents/${encodeURIComponent(id)}`);
      const cfg = got.data?.conversation_config;
      if (!got.ok || !cfg?.agent) return;
      cfg.agent.first_message = '{{sip_greeting}}';
      const have = Array.isArray(cfg.agent.prompt?.tool_ids) ? cfg.agent.prompt.tool_ids.map((id: unknown) => String(id || '')) : [];
      const handId = String(tools.insana_aktar || '');
      const toolIds = handId && !have.includes(handId) ? [...have, handId] : have;
      cfg.agent.prompt = {
        ...(cfg.agent.prompt || {}),
        prompt: '{{sip_brief}}\n\nIf the caller asks for a person or you cannot continue, call insana_aktar once. transferred: one short sentence that a colleague is taking the call, then stay silent. no_agent: nobody is free. Save a callback result with sonuc_yaz only if the person asked for a later call, then end the call.',
        tool_ids: toolIds,
      };
      // ElevenLabs boş yer tutucuyu eksik sayar ve ilk mesajda çağrıyı düşürür.
      const placeholders = {
        ...(cfg.agent.dynamic_variables?.dynamic_variable_placeholders || {}),
        sip_brief: 'No context.',
        sip_greeting: 'Hallo, guten Tag.',
        sip_callin_token: 'none',
      };
      cfg.agent.dynamic_variables = { ...(cfg.agent.dynamic_variables || {}), dynamic_variable_placeholders: placeholders };
      const pushed = await elJson(key, 'PATCH', `/v1/convai/agents/${encodeURIComponent(id)}`, { conversation_config: cfg });
      if (!pushed.ok) return;
    }
    await saveEleven(admin, firmId, { prompt_rev: 'v11', tool_rev: 'sip2', tools });
    eleven.prompt_rev = 'v11';
    eleven.tool_rev = 'sip2';
  } catch { /* sonraki tur dener */ }
}

async function handoffToHuman(admin: ReturnType<typeof createClient>, legToken: string, why: string) {
  const { data: leg } = await admin.from('amd_legs').select('id,firm_id,campaign_id,token,status,asterisk_channel,agent_id,pool,dest,contact_id').eq('token', legToken).maybeSingle();
  if (!leg?.pool || !uuidRe.test(String(leg.campaign_id || ''))) return { result: 'no_call' };
  if (!['human', 'bridged'].includes(String(leg.status || ''))) return { result: 'no_call' };
  const channel = clean(leg.asterisk_channel, 160);
  if (!channel) return { result: 'no_call' };
  const since = new Date(Date.now() - 12000).toISOString();
  const { data: seats } = await admin.from('pool_seats').select('agent_id,ready_since').eq('firm_id', leg.firm_id).eq('status', 'ready').gt('last_seen', since).contains('campaigns', [leg.campaign_id]);
  const ids = (seats || []).map((row) => String(row.agent_id || '')).filter((id) => uuidRe.test(id) && id !== String(leg.agent_id || ''));
  if (!ids.length) return { result: 'no_agent' };
  const { data: sips } = await admin.from('user_sip').select('user_id,extension').in('user_id', ids);
  const extOf = new Map((sips || []).map((row) => [String(row.user_id), String(row.extension || '')]));
  const now = new Date().toISOString();
  const { data: waiting } = await admin.from('wiedervorlage').select('agent_id').eq('firm_id', leg.firm_id).eq('durum', 'bekliyor').lte('termin_zaman', now).in('agent_id', ids);
  const held = new Set((waiting || []).map((row) => String(row.agent_id || '')));
  const recent = new Date(Date.now() - 40000).toISOString();
  const { data: busyLegs } = await admin.from('amd_legs').select('agent_id').eq('firm_id', leg.firm_id).eq('pool', true).eq('status', 'bridged').gt('bridged_at', recent).in('agent_id', ids);
  const busy = new Set((busyLegs || []).map((row) => String(row.agent_id || '')));
  const order = new Map((seats || []).map((row) => [String(row.agent_id), String(row.ready_since || '')]));
  const pick = ids
    .map((id) => ({ id, ext: extOf.get(id) || '', since: order.get(id) || '' }))
    .filter((row) => /^[0-9]{3,6}$/.test(row.ext) && !row.ext.startsWith('8') && !held.has(row.id) && !busy.has(row.id))
    .sort((a, b) => (a.since < b.since ? -1 : 1))[0];
  if (!pick) return { result: 'no_agent' };
  const note = clean(why, 180) || 'YZ görüşmeyi hazır temsilciye aktardı';
  const { data: appt } = await admin.from('appointments').select('id,form_ek').eq('firm_id', leg.firm_id).filter('form_ek->>callin_leg', 'eq', leg.token).maybeSingle();
  if (appt?.id) {
    const ek = { ...(appt.form_ek && typeof appt.form_ek === 'object' ? appt.form_ek : {}), callin_handoff: note };
    await admin.from('appointments').update({ form_ek: ek }).eq('id', appt.id);
  }
  const { data: locked } = await admin.from('amd_legs').update({
    agent_id: pick.id,
    status: 'bridged',
    bridged_at: new Date().toISOString(),
  }).eq('id', leg.id).eq('agent_id', leg.agent_id).in('status', ['human', 'bridged']).select('id');
  if (!locked?.length) return { result: 'no_agent' };
  const ami = await loadAmi(admin, String(leg.firm_id));
  if (!ami) {
    await admin.from('amd_legs').update({ agent_id: leg.agent_id, status: 'bridged' }).eq('id', leg.id);
    return { result: 'no_agent' };
  }
  try {
    await amiSend(ami, [
      'Action: Redirect',
      `Channel: ${channel}`,
      'Context: mb-deliver',
      `Exten: ${pick.ext}`,
      'Priority: 1',
    ]);
  } catch (e) {
    const why = String((e as Error)?.message || 'ami');
    // Müşteri tam aktarma anında kapattıysa santral sağlam; arıza kaydı düşme.
    if (!/not up|no such channel/i.test(why)) await noteStall(admin, String(leg.firm_id), pick.id, 'pbx_down', null, why);
    await admin.from('amd_legs').update({ agent_id: leg.agent_id, status: 'bridged', bridged_at: new Date().toISOString() }).eq('id', leg.id);
    return { result: 'no_agent' };
  }
  return { result: 'transferred' };
}

async function runPoolClock(admin: ReturnType<typeof createClient>) {
  const { data: claimed } = await admin.rpc('mb_pool_clock_claim');
  if (claimed !== true) return;
  const end = Date.now() + 52000;
  while (Date.now() < end) {
    const since = new Date(Date.now() - 60000).toISOString();
    const { data: seats } = await admin.from('pool_seats').select('firm_id,agent_id,status,campaigns,last_seen').gt('last_seen', since).in('status', ['ready', 'calling']);
    const firms = new Map<string, { agent_id: string; status: string; campaigns: string[] }>();
    for (const seat of seats || []) {
      const firmId = String(seat.firm_id || '');
      if (!uuidRe.test(firmId) || firms.has(firmId)) continue;
      firms.set(firmId, {
        agent_id: String(seat.agent_id || ''),
        status: String(seat.status || 'calling'),
        campaigns: Array.isArray(seat.campaigns) ? seat.campaigns.map((id: string) => String(id)) : [],
      });
    }
    for (const [firmId, seat] of firms) {
      try {
        const ami = await loadAmi(admin, firmId);
        if (!ami || !uuidRe.test(seat.agent_id)) continue;
        const { data: plan, error } = await admin.rpc('mb_pool_plan', {
          p_firm: firmId,
          p_agent: seat.agent_id,
          p_status: seat.status === 'calling' ? 'calling' : 'ready',
          p_campaigns: seat.campaigns,
          p_keep_seat: true,
        });
        if (error || !plan) continue;
        await drivePool(admin, ami, ami.trunk, firmId, plan as Record<string, any>);
      } catch (err) {
        console.log('[pool-clock]', firmId, String((err as Error)?.message || err));
      }
    }
    const left = end - Date.now();
    if (left <= 0) break;
    await new Promise((done) => setTimeout(done, Math.min(2500, left)));
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  );

  const url = new URL(req.url);
  const q = (name: string, max: number) => clean(url.searchParams.get(name) || '', max);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { body = {}; }
  const action = clean(body.action, 20) || (q('status', 20) ? 'result' : '');

  if (action === 'result') {
    const token = clean(body.token, 80) || q('token', 80);
    if (!/^[a-f0-9]{24,64}$/i.test(token)) return json({ error: 'token' }, 400);
    const { data: row } = await admin.from('amd_legs').select('id,status,pool,logged,firm_id,campaign_id,contact_id,dest,created_at,agent_id').eq('token', token).maybeSingle();
    if (!row?.id) return json({ ok: false }, 200);
    const incoming = (clean(body.status, 20) || q('status', 20)).toLowerCase();
    const allowed = new Set(['human', 'voicemail', 'phone_off', 'busy', 'no_answer', 'unused', 'gone', 'stuck', 'ended', 'requeue']);
    if (!allowed.has(incoming)) return json({ ok: false }, 200);
    if (incoming === 'gone') return json({ ok: true, status: String(row.status || 'ringing') });
    const current = String(row.status || 'ringing');
    // Personel hattı açılmadı; müşteri beklemede kalır ve planlayıcı başka personele verir.
    if (incoming === 'requeue') {
      if (current !== 'bridged') return json({ ok: true, status: current });
      const back: Record<string, string | null> = { status: 'human', agent_id: null, bridged_at: null, deliver_at: null };
      const ch = (clean(body.channel, 160) || q('channel', 160)).split('~').join('/');
      if (ch) back.asterisk_channel = ch;
      await admin.from('amd_legs').update(back).eq('id', row.id).eq('status', 'bridged');
      if (row.agent_id) {
        await admin.from('pool_seats').update({ snooze_until: new Date(Date.now() + 30000).toISOString() }).eq('agent_id', row.agent_id);
      }
      return json({ ok: true, status: 'human' });
    }
    // Müşteri kanalı personelle konuştuktan sonra kapandı; sonucu personel yazar.
    if (incoming === 'ended') {
      if (current === 'done') return json({ ok: true, status: 'done' });
      // Erken "gone/stuck" yarışı konuşmayı ezmesin; temsilci açtıysa done yaz.
      if (!['human', 'bridged', 'stuck'].includes(current)) return json({ ok: true, status: current });
      await admin.from('amd_legs').update({ status: 'done' }).eq('id', row.id).in('status', ['human', 'bridged', 'stuck']);
      return json({ ok: true, status: 'done' });
    }
    // Bekleme müziğinde "gone" yönlendirme yarışında geliyor; stuck yazma.
    // Gerçek terk: mb-cust-end stuck veya 90 sn / 4 dk süpürücü.
    if (incoming === 'gone') return json({ ok: true, status: current });
    const humanWins = incoming === 'human' && ['queued', 'ringing', 'no_answer', 'unused'].includes(current);
    let leftBeforeTalk = incoming === 'stuck' && current === 'bridged';
    // Temsilci sonucu yazdıysa konuşma olmuştur; geç gelen stuck kişiyi kampanyaya geri atmasın.
    if (leftBeforeTalk && row.agent_id && row.contact_id) {
      const { data: wrote } = await admin.from('call_logs').select('id')
        .eq('contact_id', row.contact_id).eq('agent_id', row.agent_id)
        .gte('ended_at', String(row.created_at || new Date(0).toISOString())).limit(1);
      if (wrote?.length) {
        await admin.from('amd_legs').update({ status: 'done' }).eq('id', row.id).eq('status', 'bridged');
        return json({ ok: true, status: 'done' });
      }
    }
    if ((current === 'bridged' || current === 'done') && !humanWins && !leftBeforeTalk) return json({ ok: true, status: current });
    const terminal = new Set(['voicemail', 'phone_off', 'busy', 'no_answer', 'unused', 'stuck', 'gone', 'done']);
    if (terminal.has(current) && incoming !== 'gone' && !humanWins) return json({ ok: true, status: current });
    let next = incoming;
    if (current === 'human' && incoming === 'no_answer') next = 'stuck';
    const patch: Record<string, string | boolean | null> = { status: next };
    const channel = (clean(body.channel, 160) || q('channel', 160)).split('~').join('/');
    if (channel && (next === 'human' || current === 'ringing')) patch.asterisk_channel = channel;
    if (next === 'human' && current !== 'human') patch.human_at = new Date().toISOString();
    const miss = new Set(['voicemail', 'phone_off', 'busy', 'no_answer', 'unused', 'stuck']);
    if (row.pool && !row.logged && miss.has(next)) {
      await admin.rpc('mb_pool_release', {
        p_contact: row.contact_id,
        p_status: next,
        p_firm: row.firm_id,
        p_campaign: row.campaign_id,
        p_phone: row.dest,
        p_started: row.created_at,
      });
      patch.logged = true;
      if (next === 'stuck') patch.agent_id = null;
    }
    await admin.from('amd_legs').update(patch).eq('id', row.id);
    if (next === 'human' && current !== 'human' && row.pool) {
      // Asterisk müşteri kanalını bu yanıttan sonra bekleme köprüsüne alır; yönlendirme ondan sonra yapılmalı.
      const job = (async () => {
        await new Promise((done) => setTimeout(done, 900));
        await deliverNow(admin, String(row.firm_id));
      })().catch(() => undefined);
      const rt = (globalThis as any).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(job);
      else await job;
    }
    return json({ ok: true, status: next });
  }

  if (action === 'abandon') {
    const got = String(req.headers.get('x-mb-sync') || '');
    const { data: auth } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
    if (!auth?.token || got !== String(auth.token)) return json({ error: 'auth' }, 401);
    const { data: plan, error } = await admin.rpc('mb_pool_abandon');
    if (error || !plan) return json({ error: 'db' }, 500);
    const hangup = Array.isArray(plan.hangup) ? plan.hangup as Record<string, string>[] : [];
    const byFirm = new Map<string, string[]>();
    hangup.forEach((row) => {
      const firm = String(row.firm_id || '');
      const channel = clean(row.channel, 160);
      if (!uuidRe.test(firm) || !channel) return;
      const list = byFirm.get(firm) || [];
      list.push(channel);
      byFirm.set(firm, list);
    });
    let hung = 0;
    for (const [firm, channels] of byFirm) {
      const cfg = await loadAmi(admin, firm);
      if (!cfg) continue;
      try {
        await amiMany(cfg, channels.map((channel) => ['Action: Hangup', `Channel: ${channel}`]));
        hung += channels.length;
      } catch { /* campaign row is already written */ }
    }
    return json({ ok: true, stuck: plan.stuck || 0, miss: plan.miss || 0, hung });
  }

  if (action === 'amicheck') {
    const got = String(req.headers.get('x-mb-sync') || '');
    const { data: auth } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
    if (!auth?.token || got !== String(auth.token)) return json({ error: 'auth' }, 401);
    const { data: rows } = await admin.from('firm_ami').select('firm_id');
    const out: Record<string, unknown>[] = [];
    for (const row of rows || []) {
      const cfg = await loadAmi(admin, String(row.firm_id));
      if (!cfg) { out.push({ firm: row.firm_id, ok: false, error: 'config' }); continue; }
      try {
        await amiSend(cfg, ['Action: Ping']);
        out.push({ firm: row.firm_id, ok: true, port: cfg.port, tls: cfg.tls });
      } catch (e) {
        out.push({ firm: row.firm_id, ok: false, port: cfg.port, tls: cfg.tls, error: String((e as Error)?.message || 'ami').slice(0, 160) });
      }
    }
    return json({ ok: true, items: out });
  }

  if (action === 'cdr') {
    const got = String(req.headers.get('x-mb-sync') || '');
    const { data: auth } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
    if (!auth?.token || got !== String(auth.token)) return json({ error: 'auth' }, 401);
    const { data: amis } = await admin.from('firm_ami').select('trunk');
    const trunks = (amis || []).map((row) => clean(row.trunk, 40)).filter((t) => /^[A-Za-z0-9_.-]{1,40}$/.test(t));
    const list = Array.isArray(body.rows) ? (body.rows as Record<string, unknown>[]).slice(0, 500) : [];
    const rows = list
      .filter((row) => trunks.some((t) => clean(row.dstchannel, 160).startsWith(`PJSIP/${t}-`)))
      .map((row) => ({
        uniqueid: clean(row.uniqueid, 80),
        dest: onlyDigits(clean(row.dest, 30)),
        billsec: Math.max(0, Math.floor(Number(row.billsec) || 0)),
        started: clean(row.started, 40),
        token: clean(row.token, 80),
        ext: clean(row.ext, 40),
      }))
      .filter((row) => row.uniqueid);
    if (!rows.length) return json({ ok: true, charged: 0, skipped: list.length, dup: 0 });
    const { data, error } = await admin.rpc('mb_charge_cdr', { p_rows: rows });
    if (error) return json({ error: 'db' }, 500);
    return json({ ok: true, ...(data as Record<string, unknown>), ignored: list.length - rows.length });
  }

  // Magnus kaydını santral sunucusu panelden okuyup gönderir; eşleştirme ve fark düzeltmesi burada.
  if (action === 'magnus') {
    const got = String(req.headers.get('x-mb-sync') || '');
    const { data: auth } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
    if (!auth?.token || got !== String(auth.token)) return json({ error: 'auth' }, 401);
    const problem = clean(body.error, 200);
    if (problem) {
      await admin.from('magnus_auth').update({ last_error: problem }).eq('id', 1);
      return json({ ok: true });
    }
    const credit = Number(body.credit);
    if (body.credit != null && body.credit !== '' && Number.isFinite(credit)) {
      const saved = await admin.from('magnus_auth').update({
        credit: Math.round(credit * 10000) / 10000,
        credit_at: new Date().toISOString(),
      }).eq('id', 1);
      if (saved.error) console.error('magnus credit', saved.error.message);
    }
    const list = Array.isArray(body.rows) ? (body.rows as Record<string, unknown>[]).slice(0, 2000) : [];
    const rows = list.map((row) => ({
      id: Number(row.id) || 0,
      starttime: clean(row.starttime, 20),
      sessiontime: Number(row.sessiontime) || 0,
      calledstation: onlyDigits(clean(row.calledstation, 30)),
      sessionbill: Number(row.sessionbill) || 0,
      uniqueid: clean(row.uniqueid, 80),
    })).filter((row) => row.id > 0);
    const total: Record<string, number> = {};
    const chunks = rows.length ? Math.ceil(rows.length / 500) : 1;
    for (let i = 0; i < chunks; i++) {
      const { data, error } = await admin.rpc('mb_magnus_sync', { p_rows: rows.slice(i * 500, i * 500 + 500) });
      if (error) return json({ error: 'db' }, 500);
      Object.entries((data || {}) as Record<string, number>).forEach(([k, v]) => { total[k] = (total[k] || 0) + Number(v || 0); });
    }
    const { data: top } = await admin.from('magnus_cdr').select('id').order('id', { ascending: false }).limit(1);
    return json({ ok: true, mark: Number(top?.[0]?.id || 0), ...total });
  }

  if (action === 'extensions') {
    const got = String(req.headers.get('x-mb-sync') || '');
    const { data: auth } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
    if (!auth?.token || got !== String(auth.token)) return json({ error: 'auth' }, 401);
    const { data: rows } = await admin
      .from('user_sip')
      .select('extension,secret,users!inner(is_active,role)')
      .eq('users.is_active', true);
    const items = (rows || [])
      .filter((row) => {
        const linked = Array.isArray(row.users) ? row.users[0] : row.users;
        return ['agent', 'qc', 'firm_admin', 'admin', 'super_admin'].includes(String(linked?.role || ''));
      })
      .map((row) => ({ extension: String(row.extension || ''), secret: String(row.secret || '') }))
      .filter((row) => row.extension && row.secret);
    return json({ ok: true, items });
  }

  if (action === 'ai-pack') {
    const legToken = q('token', 80);
    if (!/^[a-f0-9]{24,64}$/i.test(legToken)) return new Response('^^', { status: 200 });
    const { data: leg } = await admin.from('amd_legs').select('id,firm_id,campaign_id,contact_id,dest,agent_id').eq('token', legToken).maybeSingle();
    if (!leg?.firm_id) return new Response('^^', { status: 200 });
    const { data: firm } = await admin.from('firms').select('settings').eq('id', leg.firm_id).maybeSingle();
    const settings = (firm?.settings || {}) as Record<string, any>;
    const staffList = Array.isArray(settings.ai_staff) ? settings.ai_staff : [];
    const staff = staffList.find((row: any) => String(row?.user_id || '') === String(leg.agent_id || '')) || staffList.find((row: any) => row?.running === true) || {};
    const { data: contact } = leg.contact_id
      ? await admin.from('contacts').select('first_name,last_name,phone,plz,city,address').eq('id', leg.contact_id).maybeSingle()
      : { data: null };
    const qc = String(staff?.kind || '') === 'qc';
    const apptCols = 'id,nachname,telefonnummer,strasse,plz,ortschaft,termin_tarih,form_ek,contact_id,hausart,baujahr,qm,heizung,alter_der_heizung,verbrauch_pro_jahr,personen,interesse_an_pv';
    const { data: have } = await admin.from('appointments').select(apptCols).eq('firm_id', leg.firm_id).filter('form_ek->>callin_leg', 'eq', legToken).maybeSingle();
    let appt = have || null;
    if (qc && !appt) {
      const statuses = Array.isArray(staff?.call_statuses) && staff.call_statuses.length
        ? staff.call_statuses.map((key: unknown) => String(key || '')).filter(Boolean).slice(0, 12)
        : ['qc_bekleniyor'];
      let lookup = admin.from('appointments').select(apptCols).eq('firm_id', leg.firm_id).in('durum', statuses).order('termin_tarih', { ascending: true }).limit(8);
      if (leg.campaign_id) lookup = lookup.eq('campaign_id', leg.campaign_id);
      const { data: cands } = await lookup;
      const dest = onlyDigits(String(leg.dest || ''));
      const fresh = (cands || []).filter((row) => {
        const ek = row.form_ek || {};
        const at = Date.parse(String(ek.callin_at || ''));
        return !(ek.callin_state === 'dialing' && ek.callin_leg && ek.callin_leg !== legToken && at && Date.now() - at < 120000);
      });
      appt = fresh.find((row) => leg.contact_id && String(row.contact_id || '') === String(leg.contact_id))
        || fresh.find((row) => dest && onlyDigits(String(row.telefonnummer || '')) === dest)
        || null;
    }
    const sameLeg = String(appt?.form_ek?.callin_leg || '') === legToken;
    let callin = sameLeg ? String(appt?.form_ek?.callin_token || '') : '';
    if (!/^[a-f0-9]{32}$/.test(callin)) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      callin = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    const ek = {
      ...(appt?.form_ek || {}),
      callin_leg: legToken,
      callin_token: callin,
      callin_engine: 'eleven',
      callin_staff_id: String(staff?.id || ''),
      callin_staff_name: String(staff?.name || ''),
      callin_user_id: String(leg.agent_id || ''),
      callin_kind: qc ? 'qc' : 'sales',
      callin_state: 'dialing',
      callin_at: new Date().toISOString(),
    };
    if (appt?.id) {
      if (!sameLeg) await admin.from('appointments').update({ form_ek: ek }).eq('id', appt.id);
    } else if (!qc) {
      const name = [contact?.first_name, contact?.last_name].map((part) => String(part || '').trim()).filter(Boolean).join(' ') || '—';
      await admin.from('appointments').insert({
        firm_id: leg.firm_id,
        campaign_id: leg.campaign_id,
        contact_id: leg.contact_id,
        nachname: name.slice(0, 80),
        telefonnummer: String(contact?.phone || leg.dest || '').slice(0, 40),
        plz: String(contact?.plz || '').slice(0, 20),
        ortschaft: String(contact?.city || '').slice(0, 80),
        strasse: String(contact?.address || '').slice(0, 180),
        durum: 'ai_sales',
        form_ek: ek,
      });
    }
    const who = [contact?.first_name, contact?.last_name].map((part) => String(part || '').trim()).filter(Boolean).join(' ')
      || String(appt?.nachname || '').trim();
    const phone = String(contact?.phone || appt?.telefonnummer || leg.dest || '');
    if (uuidRe.test(String(leg.agent_id || ''))) {
      const now = new Date().toISOString();
      await admin.from('agent_sessions').update({
        status: 'on_call',
        campaign_id: leg.campaign_id || null,
        current_contact_id: leg.contact_id || null,
        current_contact_name: (who || phone).slice(0, 120),
        current_contact_phone: phone.slice(0, 40),
        call_started_at: now,
        call_start: now,
        last_seen: now,
      }).eq('agent_id', leg.agent_id);
    }
    const spoken = aiSalutation(String(contact?.first_name || ''), String(contact?.last_name || appt?.nachname || '')) || who;
    const when = berlinWhen(String(appt?.termin_tarih || ''));
    const street = String(appt?.strasse || contact?.address || '').trim();
    const plz = String(appt?.plz || contact?.plz || '').trim();
    const city = String(appt?.ortschaft || contact?.city || '').trim();
    const fields: Record<string, string> = {
      ad: spoken, isim: spoken, name: spoken, anrede: spoken,
      vorname: String(contact?.first_name || '').trim(),
      nachname: String(contact?.last_name || appt?.nachname || '').trim(),
      soyad: String(contact?.last_name || appt?.nachname || '').trim(),
      telefon: phone, phone,
      plz, sehir: city, city, ort: city,
      adres: street, address: street, strasse: street,
      saat: when.clock, tarih: when.day,
      heizung: String(appt?.heizung || '').trim(),
      alter_der_heizung: String(appt?.alter_der_heizung || '').trim(),
      hausart: String(appt?.hausart || '').trim(),
      baujahr: String(appt?.baujahr || '').trim(),
      qm: String(appt?.qm || '').trim(),
      personen: String(appt?.personen || '').trim(),
      verbrauch_pro_jahr: String(appt?.verbrauch_pro_jahr || '').trim(),
    };
    const fill = (text: string) => text
      .replace(/\{\{?\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}?\}/g, (_all, key) => fields[String(key).toLowerCase()] || '')
      .replace(/\s+([?.!,])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const greet = packLine(fill(String(staff?.greeting || 'Guten Tag.')), 160);
    const addr = [street, [plz, city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const houseBit = (label: string, value: unknown) => {
      const text = String(value || '').replace(/\s+/g, ' ').trim();
      return text ? `${label} ${text}` : '';
    };
    const house = [
      houseBit('Heizung', appt?.heizung),
      houseBit('Alter', appt?.alter_der_heizung),
      houseBit('Haus', appt?.hausart),
      houseBit('Baujahr', appt?.baujahr),
      houseBit('qm', appt?.qm),
      houseBit('Personen', appt?.personen),
      houseBit('Verbrauch', appt?.verbrauch_pro_jahr),
      appt?.interesse_an_pv === true ? 'PV ja' : '',
    ].filter(Boolean).join('. ');
    const facts = qc
      ? `Nur bestätigen. Kein neuer Termin kein Verkauf. Frag: Sind zum Termin alle Eigentümer zu Hause? Ist ein Nießbrauch eingetragen ja oder nein? Beides in die Notiz und fields_json eigentuemer_zuhause niessbrauch. Stimmt: sonuc_yaz basarili. Feld falsch: fields_json. Zeit falsch: takvim_bak eine freie Zeit slot_id. Absage: basarisiz. Später: beklemede. Termin ${when.day} ${when.clock}. Adresse: ${addr || 'keine'}. ${house}. Name: ${spoken || who || 'unbekannt'}. `
      : `Contact: ${who || 'unknown'}. Phone: ${phone}. Answering machine or announcement: call voicemail_detection at once. Real talk: always save the result with sonuc_yaz before end_call. `;
    const brief = packLine(`${facts}${fill(String(staff?.prompt || ''))}`, qc ? 900 : 480);
    return new Response(`${callin}^${greet}^${brief}`, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }

  if (action === 'handoff') {
    const got = String(req.headers.get('x-mb-sync') || '');
    const { data: authRow } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
    if (!authRow?.token || got !== String(authRow.token)) return json({ error: 'auth' }, 401);
    const legToken = clean(body.token, 80);
    if (!/^[a-f0-9]{24,64}$/i.test(legToken)) return json({ result: 'no_call' });
    return json(await handoffToHuman(admin, legToken, clean(body.why, 180)));
  }

  if (action === 'ai') {
    const got = String(req.headers.get('x-mb-sync') || '');
    const { data: authRow } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
    if (!authRow?.token || got !== String(authRow.token)) return json({ error: 'auth' }, 401);
    const { data: firms } = await admin.from('firms').select('id,settings');
    let seated = 0;
    for (const firm of firms || []) {
      const settings = (firm.settings || {}) as Record<string, any>;
      const staffList = Array.isArray(settings.ai_staff) ? settings.ai_staff : [];
      const ready: { id: string; camps: string[] }[] = [];
      const alivePatch = new Map<string, Record<string, unknown>>();
      for (const row of staffList) {
        if (row?.running === true) {
          const aliveAt = Date.parse(String(row?.alive_at || ''));
          if (!Number.isFinite(aliveAt)) {
            alivePatch.set(String(row.id), { alive_at: new Date().toISOString() });
          } else if (Date.now() > aliveAt + aiAliveMin(row) * 60000 + AI_ALIVE_GRACE_MS) {
            row.running = false;
            alivePatch.set(String(row.id), { running: false, alive_at: '', _seen: aliveAt });
          }
        }
      }
      if (alivePatch.size) await patchAiStaff(admin, String(firm.id), alivePatch);
      for (const row of staffList) {
        const userId = await ensureAiSeatUser(admin, String(firm.id), settings, row);
        if (!userId) continue;
        const on = row?.running === true && aiWithinHours(row);
        if (!on) {
          const { data: seat } = await admin.from('pool_seats').select('status').eq('agent_id', userId).maybeSingle();
          if (String(seat?.status || '') !== 'offline') {
            await admin.from('pool_seats').update({ status: 'offline' }).eq('agent_id', userId);
          }
          const { data: face } = await admin.from('agent_sessions').select('status').eq('agent_id', userId).maybeSingle();
          if (String(face?.status || '') !== 'offline') {
            await admin.from('agent_sessions').update({
              status: 'offline',
              campaign_id: null,
              current_contact_id: null,
              current_contact_name: null,
              current_contact_phone: null,
              call_started_at: null,
              call_start: null,
              last_seen: new Date().toISOString(),
            }).eq('agent_id', userId);
          }
          continue;
        }
        const { data: ext } = await admin.rpc('mb_ai_extension', { p_user: userId, p_firm: firm.id });
        if (!ext) continue;
        const camps = String(row?.kind || '') === 'qc' ? [] : aiCampIds(row);
        const { data: seat } = await admin.from('pool_seats').select('status').eq('agent_id', userId).maybeSingle();
        const now = new Date().toISOString();
        const patch: Record<string, unknown> = {
          agent_id: userId,
          firm_id: firm.id,
          status: 'ready',
          campaigns: camps,
          last_seen: now,
        };
        if (String(seat?.status || '') !== 'ready') patch.ready_since = now;
        await admin.from('pool_seats').upsert(patch, { onConflict: 'agent_id' });
        const { data: talk } = await admin.from('amd_legs').select('contact_id,campaign_id,dest,bridged_at').eq('agent_id', userId).eq('pool', true).eq('status', 'bridged').gt('bridged_at', new Date(Date.now() - 15 * 60000).toISOString()).order('bridged_at', { ascending: false }).limit(1);
        const line = talk?.[0];
        const facePatch: Record<string, unknown> = {
          firm_id: firm.id,
          campaign_id: line?.campaign_id || camps[0] || null,
          last_seen: now,
          agent_name: String(row?.name || 'YZ').slice(0, 40),
          status: line ? 'on_call' : 'ready',
        };
        if (line) {
          const { data: face } = await admin.from('agent_sessions').select('current_contact_id').eq('agent_id', userId).maybeSingle();
          if (String(face?.current_contact_id || '') !== String(line.contact_id || '')) {
            const { data: person } = line.contact_id
              ? await admin.from('contacts').select('first_name,last_name,phone').eq('id', line.contact_id).maybeSingle()
              : { data: null };
            const phone = String(person?.phone || line.dest || '');
            const name = [person?.first_name, person?.last_name].map((part) => String(part || '').trim()).filter(Boolean).join(' ');
            Object.assign(facePatch, {
              current_contact_id: line.contact_id || null,
              current_contact_name: (name || phone).slice(0, 120),
              current_contact_phone: phone.slice(0, 40),
              call_started_at: line.bridged_at || now,
              call_start: line.bridged_at || now,
            });
          }
        } else {
          Object.assign(facePatch, {
            current_contact_id: null,
            current_contact_name: null,
            current_contact_phone: null,
            call_started_at: null,
          });
        }
        await admin.from('agent_sessions').update(facePatch).eq('agent_id', userId);
        ready.push({ id: userId, camps });
        seated += 1;
        if (String(row?.kind || '') === 'qc') await queueQcLegs(admin, String(firm.id), userId, row);
        await ensureAiLine(admin, String(firm.id), settings, String(ext || ''), row);
      }
      await bumpAiAgents(admin, String(firm.id), settings);
      if (ready.length) {
        const ami = await loadAmi(admin, String(firm.id));
        if (ami) {
          const leader = ready[0];
          const { data: plan, error } = await admin.rpc('mb_pool_plan', {
            p_firm: firm.id,
            p_agent: leader.id,
            p_status: 'ready',
            p_campaigns: leader.camps,
          });
          if (!error && plan) {
            const extra = await admin.from('amd_legs').select('id,token,dest,campaign_id,contact_id').eq('firm_id', firm.id).eq('status', 'queued').is('asterisk_channel', null).in('agent_id', ready.map((row) => row.id));
            const queued = (extra.data || []).map((row) => ({
              id: String(row.id),
              token: String(row.token || ''),
              dest: String(row.dest || ''),
              caller: '',
              campaign_id: String(row.campaign_id || ''),
              contact_id: String(row.contact_id || ''),
            }));
            const merged = { ...(plan as Record<string, unknown>), dial: [...(Array.isArray((plan as any).dial) ? (plan as any).dial : []), ...queued] };
            await drivePool(admin, ami, ami.trunk, String(firm.id), merged);
          }
        }
      }
      await pullAiRecordings(admin, String(firm.id), settings).catch(() => undefined);
      await closeQuietAiLegs(admin, String(firm.id), staffList).catch(() => undefined);
    }
    return json({ ok: true, seated });
  }

  if (action === 'clock') {
    const got = String(req.headers.get('x-mb-sync') || '');
    const { data: syncAuth } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
    if (!syncAuth?.token || got !== String(syncAuth.token)) return json({ error: 'auth' }, 401);
    const job = runPoolClock(admin).catch((err) => {
      console.log('[pool-clock]', String((err as Error)?.message || err));
    });
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (runtime?.waitUntil) {
      runtime.waitUntil(job);
      return json({ ok: true, started: true });
    }
    await job;
    return json({ ok: true, started: true, inline: true });
  }

  const token = String(req.headers.get('x-mb-session') || '').trim();
  if (token.length < 32) return json({ error: 'auth' }, 401);
  const { data: sess } = await admin.from('app_sessions').select('user_id, expires_at').eq('token', token).maybeSingle();
  if (!sess?.user_id || new Date(sess.expires_at).getTime() <= Date.now()) return json({ error: 'auth' }, 401);
  let { data: user } = await admin.from('users').select('id, firm_id, role, is_active').eq('id', sess.user_id).maybeSingle();
  if (!user || user.is_active === false) return json({ error: 'auth' }, 401);

  // Otomatik test: süper admin tek sekmeden birden çok temsilci hattını sürer.
  const seatId = String(req.headers.get('x-mb-seat') || '').trim();
  let seatMode = false;
  if (seatId && String(user.role || '') === 'super_admin') {
    if (!uuidRe.test(seatId)) return json({ error: 'seat' }, 400);
    const { data: seat } = await admin.from('users').select('id, firm_id, role, is_active').eq('id', seatId).maybeSingle();
    if (!seat || seat.is_active === false || !uuidRe.test(String(seat.firm_id || ''))) return json({ error: 'seat' }, 404);
    user = seat;
    seatMode = true;
  }

  let firmId = String(user.firm_id || '');
  if (!seatMode && String(user.role || '') === 'super_admin') {
    const asked = String(req.headers.get('x-mb-firm-id') || '').trim();
    if (uuidRe.test(asked)) firmId = asked;
  }
  if (!uuidRe.test(firmId)) return json({ error: 'firm' }, 400);
  const { data: firm } = await admin.from('firms').select('settings').eq('id', firmId).maybeSingle();
  const integ = (firm?.settings?.integrations || {}) as Record<string, string>;
  const agentExt = clean(integ.sip_ext_user, 40);

  if (action === 'coach') {
    if (!['qc', 'firm_admin', 'admin', 'super_admin'].includes(String(user.role || ''))) return json({ error: 'role' }, 403);
    const role = String(body.role || '');
    const agentId = String(body.agent_id || '');
    if (!['monitor', 'whisper', 'barge'].includes(role) || !uuidRe.test(agentId) || agentId === user.id) return json({ error: 'input' }, 400);
    const { data: rows } = await admin.from('agent_sessions')
      .select('firm_id, campaign_id, status, telnyx_call_control_id')
      .eq('agent_id', agentId)
      .limit(1);
    const s = rows?.[0];
    if (!s || String(s.firm_id || '') !== firmId) return json({ error: 'session' }, 404);
    const ccid = String(s.telnyx_call_control_id || '');
    if (!ccid || ccid.startsWith('sip:')) return json({ error: 'call' }, 409);
    const apiKey = String(integ.telnyx_api_key || '').trim();
    const connId = String(integ.sip_connection_id || '').trim();
    const sipUser = String(integ.sip_username || '').trim();
    if (!apiKey || !connId || !sipUser) return json({ error: 'line' }, 400);
    let from = '';
    if (s.campaign_id) {
      const { data: camp } = await admin.from('campaigns').select('telnyx_did, firm_id').eq('id', s.campaign_id).maybeSingle();
      if (String(camp?.firm_id || '') === firmId) from = String(camp?.telnyx_did || '').trim();
    }
    if (!from) return json({ error: 'did' }, 400);
    const res = await fetch('https://api.telnyx.com/v2/calls', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connection_id: connId,
        to: `sip:${sipUser}@sip.telnyx.com`,
        from,
        supervise_call_control_id: ccid,
        supervisor_role: role,
        custom_headers: [{ name: 'X-MB-Supervisor', value: String(user.id) }],
      }),
    }).catch(() => null);
    if (!res) return json({ error: 'telnyx' }, 502);
    if (!res.ok) {
      let detail = '';
      try { detail = String((await res.json())?.errors?.[0]?.detail || ''); } catch { detail = ''; }
      return json({ error: 'telnyx', detail: detail.slice(0, 200) }, 200);
    }
    return json({ ok: true });
  }

  const ami = await loadAmi(admin, firmId);
  if (!ami) return json({ error: 'ami' }, 400);
  const trunk = ami.trunk;

  if (action === 'ping') {
    const pingT0 = Date.now();
    try {
      await amiSend(ami, ['Action: Ping']);
      const pingMs = Date.now() - pingT0;
      if (pingMs >= 1000) await noteStall(admin, firmId, user.id, 'pbx_slow', pingMs, 'ping');
      return json({ ok: true });
    } catch (e) {
      const detail = String((e as Error)?.message || 'ami').slice(0, 180);
      await noteStall(admin, firmId, user.id, 'pbx_down', Date.now() - pingT0, detail);
      return json({ ok: false, error: detail }, 200);
    }
  }

  if (action === 'spy') {
    if (!['qc', 'firm_admin', 'admin', 'super_admin'].includes(String(user.role || ''))) return json({ error: 'role' }, 403);
    const role = String(body.role || '');
    const agentId = String(body.agent_id || '');
    if (!['monitor', 'whisper', 'barge'].includes(role) || !uuidRe.test(agentId) || agentId === user.id) return json({ error: 'input' }, 400);
    const { data: target } = await admin.from('users').select('id, firm_id').eq('id', agentId).maybeSingle();
    if (!target || String(target.firm_id || '') !== firmId) return json({ error: 'session' }, 404);
    const { data: sips } = await admin.from('user_sip').select('user_id, extension').in('user_id', [agentId, String(user.id)]);
    const extOf = (id: string) => {
      const raw = clean((sips || []).find((r) => String(r.user_id) === id)?.extension, 40);
      return /^[A-Za-z0-9_.-]{1,40}$/.test(raw) ? raw : '';
    };
    const spied = extOf(agentId);
    const mine = extOf(String(user.id));
    if (!spied) return json({ error: 'agent_ext' }, 400);
    if (!mine) return json({ error: 'my_ext' }, 400);
    if (spied === mine) return json({ error: 'input' }, 400);
    const asked = clean(body.my_ext, 40);
    const dialMine = /^[A-Za-z0-9_.-]{1,40}$/.test(asked) && asked === mine ? asked : mine;
    const opt = role === 'whisper' ? 'w' : role === 'barge' ? 'B' : '';
    let spyTarget = `PJSIP/${spied}-`;
    try {
      const agentDump = await amiCommand(ami, 'core show channels concise');
      const hit = agentDump.split('\n').map((line) => line.split('!')[0].trim()).find((name) => name.startsWith(`PJSIP/${spied}-`));
      if (hit) spyTarget = hit;
    } catch (e) {
      console.log('[spy]', JSON.stringify({ mine: dialMine, spied, step: 'chans', err: String((e as Error)?.message || '').slice(0, 80) }));
    }
    const originateLines = [
      'Action: Originate',
      `Channel: Local/${dialMine}@mb-spy-ring/n`,
      'Context: mb-spy',
      'Exten: s',
      'Priority: 1',
      'Async: false',
      'Timeout: 20000',
      `CallerID: "Dinleme" <${dialMine}>`,
      `Variable: __MB_SPY_ROLE=${role},__MB_SPY_EXT=${spied},__MB_SPY_OPT=${opt},__MB_SPY_CHAN=${spyTarget},__MB_DEST=${dialMine}`,
    ];
    let originated: Record<string, string> = {};
    try {
      originated = await amiSend(ami, originateLines, 24000);
    } catch (e) {
      const detail = String((e as Error)?.message || '').slice(0, 120);
      let note = '';
      try {
        const dump = await amiCommand(ami, `pjsip show endpoint ${dialMine}`);
        const contact = /Contact:\s+\S*sip:/i.test(dump);
        note = contact ? 'contact' : 'nocontact';
        console.log('[spy]', JSON.stringify({
          mine: dialMine,
          spied,
          step: 'originate',
          err: detail,
          note,
          dump: dump.replace(/\s+/g, ' ').slice(0, 180),
        }));
      } catch (err) {
        console.log('[spy]', JSON.stringify({ mine: dialMine, spied, step: 'originate', err: detail }));
      }
      if (note === 'nocontact') return json({ error: 'my_offline' }, 200);
      return json({ error: 'no_answer' }, 200);
    }
    if (String(originated.response || '').toLowerCase() !== 'success') {
      console.log('[spy]', JSON.stringify({ mine: dialMine, spied, step: 'no-answer', msg: originated.message || '' }));
      return json({ error: 'no_answer' }, 200);
    }
    console.log('[spy]', JSON.stringify({ mine: dialMine, spied, step: 'up', target: spyTarget }));
    return json({ ok: true });
  }

  if (action === 'start') {
    const dest = onlyDigits(clean(body.dest, 20));
    if (dest.length < 8 || dest.length > 16) return json({ error: 'dest' }, 400);
    const caller = phoneText(clean(body.caller, 20));
    const contactId = uuidRe.test(String(body.contact_id || '')) ? String(body.contact_id) : null;
    const legToken = crypto.randomUUID().replace(/-/g, '');
    const hook = `${Deno.env.get('SUPABASE_URL') || ''}/functions/v1/sip-amd`;
    const key = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const { data: leg, error } = await admin.from('amd_legs').insert({
      firm_id: firmId,
      agent_id: user.id,
      contact_id: contactId,
      dest,
      token: legToken,
      status: 'ringing',
    }).select('id,token').single();
    if (error || !leg?.id) return json({ error: 'db' }, 500);
    let originated: { channel?: string } = {};
    const originateT0 = Date.now();
    try {
      originated = await amiSend(ami, [
        'Action: Originate',
        `Channel: Local/${dest}@mb-screen`,
        'Context: mb-wait',
        'Exten: s',
        'Priority: 1',
        'Async: true',
        'Timeout: 45000',
        caller ? `CallerID: ${caller}` : 'CallerID: Montblanc',
        `Variable: __MB_TOKEN=${legToken},__MB_HOOK=${hook},__MB_KEY=${key},__MB_TRUNK=${trunk},__MB_CALLER=${onlyDigits(caller)},__MB_DEST=${dest}`,
        `ActionID: ${leg.id}`,
      ]);
    } catch (e) {
      const detail = String((e as Error)?.message || 'ami').slice(0, 180);
      await noteStall(admin, firmId, user.id, 'pbx_down', Date.now() - originateT0, detail);
      await admin.from('amd_legs').update({ status: 'no_answer' }).eq('id', leg.id);
      return json({ error: detail }, 502);
    }
    const channel = clean(originated.channel, 160);
    if (channel) await admin.from('amd_legs').update({ asterisk_channel: channel }).eq('id', leg.id);
    return json({ ok: true, id: leg.id, token: leg.token });
  }

  if (action === 'poll') {
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data: rows } = await admin
      .from('amd_legs')
      .select('id,token,status,dest,contact_id,created_at')
      .eq('agent_id', user.id)
      .gte('created_at', since)
      .neq('status', 'done')
      .order('created_at', { ascending: true })
      .limit(30);
    return json({ ok: true, legs: rows || [] });
  }

  if (action === 'bridge' || action === 'drop' || action === 'ack') {
    const id = String(body.id || '');
    if (!uuidRe.test(id)) return json({ error: 'id' }, 400);
    const { data: leg } = await admin.from('amd_legs').select('id,status,asterisk_channel,agent_id,pool,contact_id,logged').eq('id', id).maybeSingle();
    if (!leg || (leg.agent_id && String(leg.agent_id) !== String(user.id))) return json({ error: 'leg' }, 404);
    if (action === 'ack') {
      const st = String(leg.status || '');
      // Temsilci açtıktan sonra gelen yanlış stuck, done'a çekilir.
      if (leg.pool && !['human', 'bridged', 'stuck'].includes(st)) return json({ ok: true });
      await admin.from('amd_legs').update({ status: 'done', agent_id: user.id }).eq('id', id);
      if (st === 'stuck' && leg.contact_id) {
        await admin.from('contacts').update({ status: 'calling', locked_by: user.id, locked_at: new Date().toISOString() }).eq('id', leg.contact_id).eq('status', 'stuck');
      }
      return json({ ok: true });
    }
    const channel = clean(leg.asterisk_channel, 160);
    if (!channel) return json({ error: 'channel' }, 409);
    if (action === 'drop') {
      try {
        await amiSend(ami, ['Action: Hangup', `Channel: ${channel}`]);
      } catch { /* kanal zaten inmiş olabilir */ }
      await admin.from('amd_legs').update({ status: 'done' }).eq('id', id);
      return json({ ok: true });
    }
    const { data: ownSip } = await admin.from('user_sip').select('extension').eq('user_id', user.id).maybeSingle();
    const deliverExt = clean(ownSip?.extension, 20) || agentExt;
    if (!deliverExt) return json({ error: 'ext' }, 400);
    if (String(leg.status) !== 'human') return json({ error: 'status' }, 409);
    const bridgeT0 = Date.now();
    try {
      await amiSend(ami, [
        'Action: Redirect',
        `Channel: ${channel}`,
        'Context: mb-deliver',
        `Exten: ${deliverExt}`,
        'Priority: 1',
      ]);
    } catch (e) {
      const detail = String((e as Error)?.message || 'ami').slice(0, 180);
      if (!/not up|no such channel/i.test(detail)) await noteStall(admin, firmId, user.id, 'pbx_down', Date.now() - bridgeT0, detail);
      return json({ error: detail }, 502);
    }
    await admin.from('amd_legs').update({ status: 'bridged', bridged_at: new Date().toISOString() }).eq('id', id);
    return json({ ok: true });
  }

  if (action === 'note') {
    const ev = clean(body.ev, 40);
    const info = clean(body.info, 200);
    console.log('[pool-note]', JSON.stringify({
      agent: String(user.id).slice(0, 8),
      ev,
      tok: clean(body.token, 80).slice(0, 6),
      info,
    }));
    if (['pool_slow', 'pool_fail', 'pool_db', 'invite_busy', 'ice_timeout', 'page_gap', 'pbx_down', 'pbx_slow', 'line_down', 'line_fail'].includes(ev)) {
      const ms = Number(body.ms);
      await admin.rpc('mb_ops_stall', {
        p_firm: firmId,
        p_agent: user.id,
        p_kind: ev,
        p_ms: Number.isFinite(ms) ? Math.round(ms) : null,
        p_detail: info,
      }).then(() => {}, () => {});
    }
    return json({ ok: true });
  }

  if (action === 'claim') {
    const legToken = clean(body.token, 80);
    if (!/^[a-f0-9]{24,64}$/i.test(legToken)) return json({ ok: false });
    const { data: leg } = await admin.from('amd_legs').select('id,token,dest,campaign_id,status,agent_id,contact_id,pool,human_at,bridged_at').eq('token', legToken).maybeSingle();
    if (!leg?.pool || String(leg.agent_id) !== String(user.id)) return json({ ok: false });
    if (!['human', 'bridged'].includes(String(leg.status))) return json({ ok: false });
    const { data: contact } = leg.contact_id
      ? await admin.from('contacts').select('*').eq('id', leg.contact_id).maybeSingle()
      : { data: null };
    const card = contact || { phone: leg.dest, campaign_id: leg.campaign_id, last_name: String(leg.dest || '') };
    const { data: appt } = await admin.from('appointments').select('form_ek').eq('firm_id', firmId).filter('form_ek->>callin_leg', 'eq', leg.token).maybeSingle();
    const handoff = clean(appt?.form_ek?.callin_handoff, 180);
    return json({
      ok: true,
      id: leg.id,
      token: leg.token,
      dest: leg.dest,
      campaign_id: leg.campaign_id,
      contact: card,
      handoff,
      human_at: leg.human_at || null,
      bridged_at: leg.bridged_at || null,
    });
  }

  if (action === 'touch') {
    const status = clean(body.status, 20).toLowerCase();
    const camps = Array.isArray(body.campaigns)
      ? body.campaigns.map((id) => String(id || '')).filter((id) => uuidRe.test(id))
      : [];
    const touch = await admin.rpc('mb_pool_touch', {
      p_firm: firmId,
      p_agent: user.id,
      p_status: status || 'offline',
      p_campaigns: camps,
    });
    if (touch.error) return json({ error: 'db', detail: String(touch.error.message || '').slice(0, 180) }, 500);
    return json({ ok: true });
  }

  if (action === 'pool') {
    const status = clean(body.status, 20).toLowerCase();
    const camps = Array.isArray(body.campaigns)
      ? body.campaigns.map((id) => String(id || '')).filter((id) => uuidRe.test(id))
      : [];
    const beatT0 = Date.now();
    const touch = await admin.rpc('mb_pool_touch', {
      p_firm: firmId,
      p_agent: user.id,
      p_status: status || 'offline',
      p_campaigns: camps,
    });
    if (touch.error) {
      const detail = String(touch.error.message || '').slice(0, 180);
      await admin.rpc('mb_ops_stall', {
        p_firm: firmId, p_agent: user.id, p_kind: 'pool_db', p_ms: Date.now() - beatT0, p_detail: detail,
      }).then(() => {}, () => {});
      return json({ error: 'db', detail }, 500);
    }
    const { data: plan, error } = await admin.rpc('mb_pool_plan', {
      p_firm: firmId,
      p_agent: user.id,
      p_status: status || 'offline',
      p_campaigns: camps,
    });
    const beatMs = Date.now() - beatT0;
    if (error || !plan) {
      const detail = String(error?.message || '').slice(0, 180);
      await admin.rpc('mb_ops_stall', {
        p_firm: firmId, p_agent: user.id, p_kind: 'pool_db', p_ms: beatMs, p_detail: detail,
      }).then(() => {}, () => {});
      return json({ error: 'db', detail }, 500);
    }
    if (beatMs >= 1000) {
      await admin.rpc('mb_ops_stall', {
        p_firm: firmId, p_agent: user.id, p_kind: 'pool_slow', p_ms: beatMs, p_detail: 'server',
      }).then(() => {}, () => {});
    }
    const ready = plan as Record<string, any>;
    const reply = { ok: true, offer: ready.offer || null, waiting: ready.waiting || 0, ringing: ready.ringing || 0 };
    enqueuePoolDrive(admin, ami, trunk, firmId, ready);
    return json(reply);
  }

  return json({ error: 'action' }, 400);
});
