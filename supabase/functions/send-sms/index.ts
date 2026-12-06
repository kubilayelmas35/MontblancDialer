import { createClient } from 'npm:@supabase/supabase-js@2';

const cors: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-mb-session, x-mb-user-id, x-mb-firm-id, x-mb-role',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

// Firma kimliği gövdeden alınırsa herkes başka firmanın Telnyx hesabından SMS atar; firma oturumdan gelir.
function isManager(role: string) {
  return role === 'admin' || role === 'firm_admin' || role === 'super_admin';
}

async function sessionActor(admin: ReturnType<typeof createClient>, req: Request, asked: string) {
  const token = String(req.headers.get('x-mb-session') || '').trim();
  if (token.length < 32) return null;
  const { data: sess } = await admin.from('app_sessions').select('user_id, expires_at').eq('token', token).maybeSingle();
  if (!sess?.user_id || new Date(sess.expires_at).getTime() <= Date.now()) return null;
  const { data: user } = await admin.from('users').select('id, firm_id, role, is_active').eq('id', sess.user_id).maybeSingle();
  if (!user || user.is_active === false) return null;
  const role = String(user.role || '');
  const firmId = role === 'super_admin' && uuidRe.test(asked)
    ? asked
    : (uuidRe.test(String(user.firm_id || '')) ? String(user.firm_id) : '');
  if (!firmId) return null;
  return { firmId, role };
}

async function firmHasPhone(admin: ReturnType<typeof createClient>, firmId: string, phone: string) {
  const { data, error } = await admin.rpc('mb_firm_has_phone', { p_firm: firmId, p_phone: phone });
  if (!error && typeof data === 'boolean') return data;
  const tail = phone.replace(/\D/g, '').slice(-10);
  if (tail.length < 8) return false;
  const [{ data: contacts }, { data: appts }] = await Promise.all([
    admin.from('contacts').select('id').eq('firm_id', firmId).or(`phone.ilike.%${tail},phone2.ilike.%${tail}`).limit(1),
    admin.from('appointments').select('id').eq('firm_id', firmId).or(`telefonnummer.ilike.%${tail},telefon2.ilike.%${tail}`).limit(1),
  ]);
  return !!contacts?.length || !!appts?.length;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const toPhone = String(body?.to_phone || '').replace(/[^0-9+]/g, '');
    const message = String(body?.message || '').slice(0, 1600);
    if (toPhone.replace(/\D/g, '').length < 8 || !message.trim()) {
      return json({ error: 'to_phone and message are required' }, 400);
    }

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const actor = await sessionActor(admin, req, String(body?.firm_id || ''));
    if (!actor) return json({ error: 'auth' }, 401);
    const firmId = actor.firmId;
    if (!isManager(actor.role) && !(await firmHasPhone(admin, firmId, toPhone))) {
      return json({ error: 'phone' }, 403);
    }

    const [{ data: firm }, { data: secret }] = await Promise.all([
      admin.from('firms').select('settings').eq('id', firmId).maybeSingle(),
      admin.from('firm_secrets').select('data').eq('firm_id', firmId).maybeSingle(),
    ]);
    if (!firm) return json({ error: 'Firm not found' }, 404);
    const sms = firm.settings?.sms_reminder || {};
    const apiKey = String(secret?.data?.telnyx_api_key || firm.settings?.integrations?.telnyx_api_key || sms.telnyx_api_key || '').trim();
    const fromNumber = String(sms.from_number || '').trim();
    if (!apiKey || !fromNumber) return json({ error: 'SMS not configured for this firm' }, 400);

    const telnyxResp = await fetch('https://api.telnyx.com/v2/messages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromNumber, to: toPhone, text: message }),
    });
    const telnyxData = await telnyxResp.json().catch(() => ({}));
    if (!telnyxResp.ok) {
      console.error('Telnyx error:', telnyxData);
      return json({ error: 'SMS send failed' }, 502);
    }
    return json({ success: true, message_id: telnyxData?.data?.id });
  } catch (err) {
    console.error('send-sms error:', err);
    return json({ error: 'send-sms' }, 500);
  }
});
