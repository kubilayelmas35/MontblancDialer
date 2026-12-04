import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-mb-session, x-mb-user-id, x-mb-firm-id, x-mb-role',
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

async function amiSend(host: string, port: number, user: string, secret: string, lines: string[]) {
  const conn = await Deno.connect({ hostname: host, port });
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
  try {
    await readUntil(LF, 4000);
    buf = '';
    await conn.write(frame(['Action: Login', `Username: ${user}`, `Secret: ${secret}`, 'Events: off']));
    const login = await readResponse(8000);
    if (String(login.response || '').toLowerCase() !== 'success') {
      throw new Error(login.message || 'ami-login');
    }
    await conn.write(frame(lines));
    const res = await readResponse(8000);
    if (String(res.response || '').toLowerCase() === 'error') {
      throw new Error(res.message || 'ami');
    }
    return { ...res, channel: '' };
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
    try { conn.close(); } catch { /* ignore */ }
    await pump.catch(() => undefined);
  }
}

async function amiMany(host: string, port: number, user: string, secret: string, batches: string[][]) {
  const conn = await Deno.connect({ hostname: host, port });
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
        const res = await readResponse(8000);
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
    const { data: row } = await admin.from('amd_legs').select('id,status,pool,logged,firm_id,campaign_id,contact_id,dest,created_at').eq('token', token).maybeSingle();
    if (!row?.id) return json({ ok: false }, 200);
    const incoming = (clean(body.status, 20) || q('status', 20)).toLowerCase();
    const allowed = new Set(['human', 'voicemail', 'phone_off', 'busy', 'no_answer', 'unused', 'gone', 'stuck', 'ended']);
    if (!allowed.has(incoming)) return json({ ok: false }, 200);
    if (incoming === 'gone') return json({ ok: true, status: String(row.status || 'ringing') });
    const current = String(row.status || 'ringing');
    // Müşteri kanalı personelle konuştuktan sonra kapandı; sonucu personel yazar.
    if (incoming === 'ended') {
      if (current !== 'human' && current !== 'bridged') return json({ ok: true, status: current });
      await admin.from('amd_legs').update({ status: 'done' }).eq('id', row.id).in('status', ['human', 'bridged']);
      return json({ ok: true, status: 'done' });
    }
    const humanWins = incoming === 'human' && ['queued', 'ringing', 'no_answer', 'unused'].includes(current);
    const leftBeforeTalk = incoming === 'stuck' && current === 'bridged';
    if ((current === 'bridged' || current === 'done') && !humanWins && !leftBeforeTalk) return json({ ok: true, status: current });
    const terminal = new Set(['voicemail', 'phone_off', 'busy', 'no_answer', 'unused', 'stuck', 'gone', 'done']);
    if (terminal.has(current) && incoming !== 'gone' && !humanWins) return json({ ok: true, status: current });
    let next = incoming;
    if (current === 'human' && (incoming === 'gone' || incoming === 'no_answer')) next = 'stuck';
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
      const { data: firmRow } = await admin.from('firms').select('settings').eq('id', firm).maybeSingle();
      const integ = ((firmRow?.settings as { integrations?: Record<string, string> } | null)?.integrations || {}) as Record<string, string>;
      const amiHost = clean(integ.amd_ami_host, 120);
      const amiPort = Number(integ.amd_ami_port || 5038) || 5038;
      const amiUser = clean(integ.amd_ami_user, 40);
      const amiSecret = clean(integ.amd_ami_secret, 80);
      if (!amiHost || !amiUser || !amiSecret) continue;
      try {
        await amiMany(amiHost, amiPort, amiUser, amiSecret, channels.map((channel) => ['Action: Hangup', `Channel: ${channel}`]));
        hung += channels.length;
      } catch { /* campaign row is already written */ }
    }
    return json({ ok: true, stuck: plan.stuck || 0, miss: plan.miss || 0, hung });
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

  const token = String(req.headers.get('x-mb-session') || '').trim();
  if (token.length < 32) return json({ error: 'auth' }, 401);
  const { data: sess } = await admin.from('app_sessions').select('user_id, expires_at').eq('token', token).maybeSingle();
  if (!sess?.user_id || new Date(sess.expires_at).getTime() <= Date.now()) return json({ error: 'auth' }, 401);
  const { data: user } = await admin.from('users').select('id, firm_id, role, is_active').eq('id', sess.user_id).maybeSingle();
  if (!user || user.is_active === false) return json({ error: 'auth' }, 401);

  let firmId = String(user.firm_id || '');
  if (String(user.role || '') === 'super_admin') {
    const asked = String(req.headers.get('x-mb-firm-id') || '').trim();
    if (uuidRe.test(asked)) firmId = asked;
  }
  if (!uuidRe.test(firmId)) return json({ error: 'firm' }, 400);
  const { data: firm } = await admin.from('firms').select('settings').eq('id', firmId).maybeSingle();
  const integ = (firm?.settings?.integrations || {}) as Record<string, string>;
  const amiHost = clean(integ.amd_ami_host, 120);
  const amiPort = Number(integ.amd_ami_port || 5038) || 5038;
  const amiUser = clean(integ.amd_ami_user, 40);
  const amiSecret = clean(integ.amd_ami_secret, 80);
  const trunk = clean(integ.amd_trunk, 40);
  const agentExt = clean(integ.sip_ext_user, 40);
  if (!amiHost || !amiUser || !amiSecret || !trunk) return json({ error: 'ami' }, 400);

  if (action === 'ping') {
    try {
      await amiSend(amiHost, amiPort, amiUser, amiSecret, ['Action: Ping']);
      return json({ ok: true });
    } catch (e) {
      return json({ ok: false, error: String((e as Error)?.message || 'ami') }, 200);
    }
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
    try {
      originated = await amiSend(amiHost, amiPort, amiUser, amiSecret, [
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
      await admin.from('amd_legs').update({ status: 'no_answer' }).eq('id', leg.id);
      return json({ error: String((e as Error)?.message || 'ami') }, 502);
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
    const { data: leg } = await admin.from('amd_legs').select('id,status,asterisk_channel,agent_id,pool').eq('id', id).maybeSingle();
    if (!leg || String(leg.agent_id) !== String(user.id)) return json({ error: 'leg' }, 404);
    if (action === 'ack') {
      // Havuzda kaçan çağrı kampanyaya yazılmış olur; "done" bu kaydı ezmemeli.
      if (leg.pool && !['human', 'bridged'].includes(String(leg.status))) return json({ ok: true });
      await admin.from('amd_legs').update({ status: 'done' }).eq('id', id);
      return json({ ok: true });
    }
    const channel = clean(leg.asterisk_channel, 160);
    if (!channel) return json({ error: 'channel' }, 409);
    if (action === 'drop') {
      try {
        await amiSend(amiHost, amiPort, amiUser, amiSecret, ['Action: Hangup', `Channel: ${channel}`]);
      } catch { /* kanal zaten inmiş olabilir */ }
      await admin.from('amd_legs').update({ status: 'done' }).eq('id', id);
      return json({ ok: true });
    }
    const { data: ownSip } = await admin.from('user_sip').select('extension').eq('user_id', user.id).maybeSingle();
    const deliverExt = clean(ownSip?.extension, 20) || agentExt;
    if (!deliverExt) return json({ error: 'ext' }, 400);
    if (String(leg.status) !== 'human') return json({ error: 'status' }, 409);
    try {
      await amiSend(amiHost, amiPort, amiUser, amiSecret, [
        'Action: Redirect',
        `Channel: ${channel}`,
        'Context: mb-deliver',
        `Exten: ${deliverExt}`,
        'Priority: 1',
      ]);
    } catch (e) {
      return json({ error: String((e as Error)?.message || 'ami') }, 502);
    }
    await admin.from('amd_legs').update({ status: 'bridged', bridged_at: new Date().toISOString() }).eq('id', id);
    return json({ ok: true });
  }

  if (action === 'note') {
    console.log('[pool-note]', JSON.stringify({
      agent: String(user.id).slice(0, 8),
      ev: clean(body.ev, 40),
      tok: clean(body.token, 80).slice(0, 6),
      info: clean(body.info, 200),
    }));
    return json({ ok: true });
  }

  if (action === 'claim') {
    const legToken = clean(body.token, 80);
    if (!/^[a-f0-9]{24,64}$/i.test(legToken)) return json({ ok: false });
    const { data: leg } = await admin.from('amd_legs').select('id,token,dest,campaign_id,status,agent_id,contact_id,pool').eq('token', legToken).maybeSingle();
    if (!leg?.pool || String(leg.agent_id) !== String(user.id)) return json({ ok: false });
    if (!['human', 'bridged'].includes(String(leg.status))) return json({ ok: false });
    const { data: contact } = leg.contact_id
      ? await admin.from('contacts').select('*').eq('id', leg.contact_id).maybeSingle()
      : { data: null };
    return json({ ok: true, id: leg.id, token: leg.token, dest: leg.dest, campaign_id: leg.campaign_id, contact });
  }

  if (action === 'pool') {
    const status = clean(body.status, 20).toLowerCase();
    const camps = Array.isArray(body.campaigns)
      ? body.campaigns.map((id) => String(id || '')).filter((id) => uuidRe.test(id))
      : [];
    const { data: plan, error } = await admin.rpc('mb_pool_plan', {
      p_firm: firmId,
      p_agent: user.id,
      p_status: status || 'offline',
      p_campaigns: camps,
    });
    if (error || !plan) return json({ error: 'db' }, 500);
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
      batches.push(['Action: Redirect', `Channel: ${clean(row.channel, 160)}`, 'Context: mb-deliver', `Exten: ${onlyDigits(String(row.extension || ''))}`, 'Priority: 1']);
    });
    hangup.forEach((row) => {
      batches.push(['Action: Hangup', `Channel: ${clean(row.channel, 160)}`]);
    });
    let results: Record<string, string>[] = [];
    if (batches.length) {
      try {
        results = await amiMany(amiHost, amiPort, amiUser, amiSecret, batches);
      } catch (e) {
        return json({ ok: false, error: String((e as Error)?.message || 'ami'), offer: plan.offer || null, waiting: plan.waiting || 0, ringing: plan.ringing || 0 });
      }
    }
    for (let i = 0; i < dial.length; i++) {
      const row = dial[i];
      const res = results[i] || {};
      const failed = String(res.response || '').toLowerCase() === 'error';
      if (failed) {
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
    // Beklenmeden dönülürse kayıt yazılmaz, planlayıcı her turda yeniden yönlendirir ve zil sürekli baştan başlar.
    await Promise.all(deliver.map((row, index) => {
      const res = results[dial.length + index] || {};
      if (String(res.response || '').toLowerCase() !== 'success') return null;
      return admin.from('amd_legs').update({
        status: 'bridged',
        bridged_at: new Date().toISOString(),
      }).eq('id', row.id).eq('status', 'human');
    }));
    return json({
      ok: true,
      offer: plan.offer || null,
      waiting: plan.waiting || 0,
      ringing: plan.ringing || 0,
    });
  }

  return json({ error: 'action' }, 400);
});
