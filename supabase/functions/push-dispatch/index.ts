import { createClient } from 'npm:@supabase/supabase-js@2';

type Token = { token: string; platform: 'android' | 'ios'; lang: 'tr' | 'de' };
type Item = { key: string; kind: 'wv' | 'ops'; data: Record<string, unknown>; tokens: Token[] };
type Note = { title: string; body: string; page: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (text: string) => b64url(new TextEncoder().encode(text));

function pemBytes(pem: string) {
  const raw = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
}

async function signJwt(header: Record<string, unknown>, claims: Record<string, unknown>, pem: string, alg: 'RS256' | 'ES256') {
  const input = `${b64urlText(JSON.stringify(header))}.${b64urlText(JSON.stringify(claims))}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemBytes(pem),
    alg === 'RS256' ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } : { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    alg === 'RS256' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(input),
  );
  return `${input}.${b64url(new Uint8Array(sig))}`;
}

let lastError = '';
let fcmCache: { token: string; until: number; project: string } | null = null;

async function fcmAccess() {
  if (fcmCache && fcmCache.until > Date.now() + 60_000) return fcmCache;
  const raw = Deno.env.get('FCM_SERVICE_ACCOUNT');
  if (!raw) return null;
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signJwt(
    { alg: 'RS256', typ: 'JWT' },
    { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 },
    sa.private_key,
    'RS256',
  );
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`fcm auth ${res.status}`);
  fcmCache = { token: body.access_token, until: Date.now() + Number(body.expires_in || 3600) * 1000, project: sa.project_id };
  return fcmCache;
}

let apnsCache: { jwt: string; until: number } | null = null;

async function apnsJwt() {
  const key = Deno.env.get('APNS_KEY');
  const kid = Deno.env.get('APNS_KEY_ID');
  const team = Deno.env.get('APNS_TEAM_ID');
  if (!key || !kid || !team) return null;
  if (apnsCache && apnsCache.until > Date.now()) return apnsCache.jwt;
  const jwt = await signJwt({ alg: 'ES256', kid }, { iss: team, iat: Math.floor(Date.now() / 1000) }, key, 'ES256');
  apnsCache = { jwt, until: Date.now() + 40 * 60_000 };
  return jwt;
}

function minutesUntil(at: unknown) {
  const t = Date.parse(String(at || ''));
  return Number.isFinite(t) ? Math.round((t - Date.now()) / 60_000) : 0;
}

const opsTitle: Record<string, [string, string]> = {
  dial_idle: ['Hazır var, arama yok', 'Bereit, aber kein Anruf'],
  db_slow: ['Veritabanı yoğun', 'Datenbank ausgelastet'],
  pool_db: ['Veritabanı yoğun', 'Datenbank ausgelastet'],
  pool_fail: ['Havuz düştü', 'Pool abgebrochen'],
  line_down: ['Hat koptu', 'Leitung weg'],
};

function compose(item: Item, lang: 'tr' | 'de'): Note {
  const de = lang === 'de';
  const d = item.data;
  if (item.kind === 'wv') {
    const mins = minutesUntil(d.at);
    const when = mins <= 0 ? (de ? 'jetzt' : 'şimdi') : de ? `in ${mins} Min.` : `${mins} dk sonra`;
    const name = String(d.name || '').trim();
    const note = String(d.note || '').trim();
    return {
      title: de ? `Rückruf ${when}` : `Arama hatırlatması · ${when}`,
      body: [name, note].filter(Boolean).join(' · ') || (de ? 'Wiedervorlage fällig' : 'Aranacak kişi zamanı geldi'),
      page: 'wiedervorlage',
    };
  }
  const pair = opsTitle[String(d.op || '')] || ['Sistem uyarısı', 'Systemhinweis'];
  const count = Number(d.count || 1);
  const extra = count > 1 ? (de ? `${count}× in 3 Min.` : `3 dk'da ${count} kez`) : '';
  return {
    title: pair[de ? 1 : 0],
    body: [String(d.detail || '').trim(), extra].filter(Boolean).join(' · ') || (de ? 'Systemzustand prüfen' : 'Sistem sağlığını kontrol et'),
    page: 'stall',
  };
}

async function sendAndroid(t: Token, item: Item, note: Note) {
  const auth = await fcmAccess();
  if (!auth) return 'skip';
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${auth.project}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token: t.token,
        data: { kind: item.kind, key: item.key, title: note.title, body: note.body, page: note.page, ids: String(item.data.ids || '') },
        android: { priority: 'high', ttl: '600s' },
      },
    }),
  });
  if (res.ok) return 'ok';
  const text = await res.text();
  if (res.status === 404 || /UNREGISTERED/.test(text)) return 'gone';
  lastError = `fcm ${res.status} ${text.slice(0, 200)}`;
  console.log('[push]', lastError);
  return 'fail';
}

async function sendIos(t: Token, item: Item, note: Note) {
  const jwt = await apnsJwt();
  if (!jwt) return 'skip';
  const host = Deno.env.get('APNS_HOST') || 'api.push.apple.com';
  const res = await fetch(`https://${host}/3/device/${t.token}`, {
    method: 'POST',
    headers: {
      authorization: `bearer ${jwt}`,
      'apns-topic': 'one.callin.dialer',
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 600),
      'apns-collapse-id': item.key.slice(0, 64),
    },
    body: JSON.stringify({
      aps: { alert: { title: note.title, body: note.body }, sound: 'default', 'thread-id': item.kind, 'interruption-level': item.kind === 'wv' ? 'time-sensitive' : 'active' },
      page: note.page,
      kind: item.kind,
    }),
  });
  if (res.ok) return 'ok';
  const text = await res.text();
  if (res.status === 410 || /BadDeviceToken|Unregistered/.test(text)) return 'gone';
  lastError = `apns ${res.status} ${text.slice(0, 200)}`;
  console.log('[push]', lastError);
  return 'fail';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const got = String(req.headers.get('x-mb-sync') || '');
  const { data: auth } = await admin.from('sip_sync_auth').select('token').eq('id', 1).maybeSingle();
  if (!auth?.token || got !== String(auth.token)) return json({ error: 'auth' }, 401);

  const body = await req.json().catch(() => ({}));
  let items: Item[];
  if (body?.test && typeof body.test === 'object') {
    const { data: rows } = await admin.from('push_tokens').select('token,platform,lang').eq('user_id', String(body.test.user_id || ''));
    items = [{ key: `test:${Date.now()}`, kind: body.test.kind === 'ops' ? 'ops' : 'wv', data: body.test.data || {}, tokens: (rows || []) as Token[] }];
  } else {
    const { data, error } = await admin.rpc('mb_push_due');
    if (error) return json({ error: 'db', detail: error.message }, 500);
    items = (data || []) as Item[];
  }

  const tally = { ok: 0, fail: 0, gone: 0, skip: 0 };
  const dead: string[] = [];
  for (const item of items) {
    for (const t of item.tokens || []) {
      const note = compose(item, t.lang === 'de' ? 'de' : 'tr');
      const r = await (t.platform === 'ios' ? sendIos(t, item, note) : sendAndroid(t, item, note)).catch((err) => {
        lastError = String((err as Error)?.message || err);
        console.log('[push]', lastError);
        return 'fail';
      });
      tally[r as keyof typeof tally]++;
      if (r === 'gone') dead.push(t.token);
    }
  }
  if (dead.length) await admin.from('push_tokens').delete().in('token', dead);
  return json({ items: items.length, sent: tally.ok, fail: tally.fail, gone: tally.gone, skip: tally.skip, ...(body?.test ? { lastError } : {}) });
});
