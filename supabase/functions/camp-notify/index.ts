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

function publicHttps(raw: string) {
  let u: URL;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname.toLowerCase();
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === '0.0.0.0' || h === '::1' || h.startsWith('[')) return null;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127)) return null;
  }
  return u.toString();
}

// Firma ve kampanya gövdeden alınırsa herkes başka firmanın hesabından mesaj atar; firma oturumdan gelir.
async function sessionUser(admin: ReturnType<typeof createClient>, req: Request) {
  const token = String(req.headers.get('x-mb-session') || '').trim();
  if (token.length < 32) return null;
  const { data: sess } = await admin.from('app_sessions').select('user_id, expires_at').eq('token', token).maybeSingle();
  if (!sess?.user_id || new Date(sess.expires_at).getTime() <= Date.now()) return null;
  const { data: user } = await admin.from('users').select('id, firm_id, role, is_active').eq('id', sess.user_id).maybeSingle();
  if (!user || user.is_active === false) return null;
  return user as { id: string; firm_id: string | null; role: string | null };
}

function isManager(role: string | null) {
  return role === 'admin' || role === 'firm_admin' || role === 'super_admin';
}

function clip(value: unknown, max: number) {
  return String(value ?? '').slice(0, max);
}

function appointmentPayload(raw: unknown) {
  const src = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const contact = src.contact && typeof src.contact === 'object' ? src.contact as Record<string, unknown> : {};
  const slot = src.slot && typeof src.slot === 'object' ? src.slot as Record<string, unknown> : null;
  const id = String(src.appointment_id || '');
  return {
    appointment_id: uuidRe.test(id) ? id : null,
    contact: {
      name: clip(contact.name, 200),
      phone: clip(contact.phone, 40),
      phone2: clip(contact.phone2, 40),
      address: clip(contact.address, 300),
      plz: clip(contact.plz, 16),
      city: clip(contact.city, 80),
    },
    slot: slot ? { date: clip(slot.date, 20), time: clip(slot.time, 12) } : null,
    notes: clip(src.notes, 2000),
    agent_name: clip(src.agent_name, 120),
  };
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
    const action = String(body?.action || '');
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const user = await sessionUser(admin, req);
    if (!user) return json({ error: 'auth' }, 401);
    const isSuper = String(user.role || '') === 'super_admin';
    const ownFirm = String(user.firm_id || '');

    if (action === 'webhook') {
      const campaignId = String(body.campaign_id || '');
      if (!uuidRe.test(campaignId)) return json({ error: 'campaign_id required' }, 400);
      const { data: camp } = await admin.from('campaigns').select('id,name,firm_id,settings').eq('id', campaignId).maybeSingle();
      if (!camp || (!isSuper && String(camp.firm_id) !== ownFirm)) return json({ error: 'campaign not found' }, 404);
      const url = publicHttps(String(camp.settings?.webhook_url || ''));
      if (!url) return json({ skipped: true, reason: 'no https webhook' });
      const payload = appointmentPayload(body.payload);
      const phone = payload.contact.phone || payload.contact.phone2;
      if (!isManager(user.role) && !(await firmHasPhone(admin, String(camp.firm_id), phone))) {
        return json({ error: 'phone' }, 403);
      }
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'appointment',
          ...payload,
          campaign_id: camp.id,
          campaign_name: camp.name,
          firm_id: camp.firm_id,
        }),
        redirect: 'error',
      });
      await resp.arrayBuffer().catch(() => null);
      return json({ ok: resp.ok, status: resp.status }, resp.ok ? 200 : 502);
    }

    if (action === 'whatsapp') {
      const toPhone = String(body.to_phone || '').replace(/[^0-9+]/g, '');
      const message = String(body.message || '');
      const asked = String(body.firm_id || '');
      const firmId = isSuper && uuidRe.test(asked) ? asked : ownFirm;
      if (toPhone.replace(/\D/g, '').length < 8 || !message.trim() || !uuidRe.test(firmId)) {
        return json({ error: 'to_phone and message are required' }, 400);
      }
      if (!isManager(user.role) && !(await firmHasPhone(admin, firmId, toPhone))) {
        return json({ error: 'phone' }, 403);
      }
      const [{ data: firm }, { data: secret }] = await Promise.all([
        admin.from('firms').select('settings').eq('id', firmId).maybeSingle(),
        admin.from('firm_secrets').select('data').eq('firm_id', firmId).maybeSingle(),
      ]);
      if (!firm) return json({ error: 'Firm not found' }, 404);
      const sms = firm.settings?.sms_reminder || {};
      const apiKey = String(secret?.data?.telnyx_api_key || firm.settings?.integrations?.telnyx_api_key || sms.telnyx_api_key || '').trim();
      if (!apiKey || !sms.from_number) return json({ error: 'SMS not configured for this firm' }, 400);
      const telnyxResp = await fetch('https://api.telnyx.com/v2/messages/whatsapp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: sms.from_number,
          to: toPhone,
          type: 'WHATSAPP',
          whatsapp_message: { type: 'text', text: { body: message.slice(0, 4096) } },
        }),
      });
      const telnyxData = await telnyxResp.json().catch(() => ({}));
      if (!telnyxResp.ok) return json({ error: 'WhatsApp send failed' }, 502);
      return json({ success: true, message_id: telnyxData?.data?.id });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (err) {
    console.error('camp-notify error:', err);
    return json({ error: 'camp-notify' }, 500);
  }
});
