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

function clean(value: unknown, max = 80) {
  return String(value || '').replace(/[\r\n]/g, '').trim().slice(0, max);
}

function amiPacket(text: string) {
  const out: Record<string, string> = {};
  String(text || '').split(/\r?\n/).forEach((line) => {
    const i = line.indexOf(':');
    if (i < 1) return;
    out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  });
  return out;
}

async function amiSend(host: string, port: number, user: string, secret: string, lines: string[]) {
  const conn = await Deno.connect({ hostname: host, port });
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const readPacket = async (ms = 8000) => {
    let buf = '';
    const tmp = new Uint8Array(4096);
    const deadline = Date.now() + ms;
    while (!buf.includes('\r\n\r\n') && Date.now() < deadline) {
      const left = Math.max(50, deadline - Date.now());
      const n = await Promise.race([
        conn.read(tmp),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), left)),
      ]);
      if (n === null) break;
      buf += dec.decode(tmp.subarray(0, n));
    }
    return buf;
  };
  try {
    await readPacket();
    await conn.write(enc.encode(`Action: Login\r\nUsername: ${user}\r\nSecret: ${secret}\r\nEvents: on\r\n\r\n`));
    const login = amiPacket(await readPacket());
    if (String(login.response || '').toLowerCase() !== 'success') {
      throw new Error(login.message || 'ami-login');
    }
    await conn.write(enc.encode(`${lines.join('\r\n')}\r\n\r\n`));
    const res = amiPacket(await readPacket());
    if (String(res.response || '').toLowerCase() === 'error') {
      throw new Error(res.message || 'ami');
    }
    let channel = '';
    if (lines.some((line) => line.startsWith('Action: Originate'))) {
      const until = Date.now() + 2500;
      while (Date.now() < until) {
        const extra = amiPacket(await readPacket(400));
        const name = extra.channel || '';
        if (name) channel = name;
        if (String(extra.event || '').toLowerCase() === 'originateresponse') break;
        if (!extra.event && !extra.response && !extra.channel) break;
      }
    }
    return { ...res, channel };
  } finally {
    try { conn.close(); } catch { /* ignore */ }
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

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { body = {}; }
  const action = clean(body.action, 20);

  if (action === 'result') {
    const token = clean(body.token, 80);
    if (!/^[a-f0-9]{24,64}$/i.test(token)) return json({ error: 'token' }, 400);
    const { data: row } = await admin.from('amd_legs').select('id,status').eq('token', token).maybeSingle();
    if (!row?.id) return json({ ok: false }, 200);
    const incoming = clean(body.status, 20).toLowerCase();
    const allowed = new Set(['human', 'voicemail', 'phone_off', 'busy', 'no_answer', 'unused', 'gone', 'stuck']);
    if (!allowed.has(incoming)) return json({ ok: false }, 200);
    if (incoming === 'gone') return json({ ok: true, status: String(row.status || 'ringing') });
    const current = String(row.status || 'ringing');
    if (current === 'bridged' || current === 'done') return json({ ok: true, status: current });
    const terminal = new Set(['voicemail', 'phone_off', 'busy', 'no_answer', 'unused', 'stuck', 'gone', 'done']);
    if (terminal.has(current) && incoming !== 'gone') return json({ ok: true, status: current });
    let next = incoming;
    if (current === 'human' && (incoming === 'gone' || incoming === 'no_answer')) next = 'stuck';
    const patch: Record<string, string> = { status: next };
    const channel = clean(body.channel, 160);
    if (channel && (next === 'human' || current === 'ringing')) patch.asterisk_channel = channel;
    await admin.from('amd_legs').update(patch).eq('id', row.id);
    return json({ ok: true, status: next });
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
    const dest = clean(body.dest, 20).replace(/\D/g, '');
    if (dest.length < 8 || dest.length > 16) return json({ error: 'dest' }, 400);
    const caller = clean(body.caller, 20).replace(/[^\d+]/g, '');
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
        `Variable: __MB_TOKEN=${legToken},__MB_HOOK=${hook},__MB_KEY=${key},__MB_TRUNK=${trunk},__MB_CALLER=${caller.replace(/^\+/, '')},__MB_DEST=${dest}`,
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
    const { data: leg } = await admin.from('amd_legs').select('id,status,asterisk_channel,agent_id').eq('id', id).maybeSingle();
    if (!leg || String(leg.agent_id) !== String(user.id)) return json({ error: 'leg' }, 404);
    if (action === 'ack') {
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
    if (!agentExt) return json({ error: 'ext' }, 400);
    if (String(leg.status) !== 'human') return json({ error: 'status' }, 409);
    try {
      await amiSend(amiHost, amiPort, amiUser, amiSecret, [
        'Action: Redirect',
        `Channel: ${channel}`,
        'Context: mb-deliver',
        `Exten: ${agentExt}`,
        'Priority: 1',
      ]);
    } catch (e) {
      return json({ error: String((e as Error)?.message || 'ami') }, 502);
    }
    await admin.from('amd_legs').update({ status: 'bridged' }).eq('id', id);
    return json({ ok: true });
  }

  return json({ error: 'action' }, 400);
});
