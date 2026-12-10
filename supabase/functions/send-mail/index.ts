import { createClient } from 'npm:@supabase/supabase-js@2';

const cors: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-mb-session, x-mb-user-id, x-mb-firm-id, x-mb-role',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WT = '00000000-0000-0000-0000-000000000001';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

function isManager(role: string) {
  return role === 'admin' || role === 'firm_admin' || role === 'super_admin';
}

async function sessionActor(admin: ReturnType<typeof createClient>, req: Request, asked: string) {
  const token = String(req.headers.get('x-mb-session') || '').trim();
  if (token.length < 32) return null;
  const { data: sess } = await admin.from('app_sessions').select('user_id, expires_at').eq('token', token).maybeSingle();
  if (!sess?.user_id || new Date(sess.expires_at).getTime() <= Date.now()) return null;
  const { data: user } = await admin.from('users').select('id, firm_id, role, is_active, name').eq('id', sess.user_id).maybeSingle();
  if (!user || user.is_active === false) return null;
  const role = String(user.role || '');
  const firmId = role === 'super_admin' && uuidRe.test(asked)
    ? asked
    : (uuidRe.test(String(user.firm_id || '')) ? String(user.firm_id) : '');
  if (!firmId) return null;
  return { firmId, role, userId: String(user.id), name: String(user.name || '') };
}

function esc(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch));
}

function httpsUrl(raw: unknown) {
  try {
    const url = new URL(String(raw || '').trim());
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function clip(value: unknown, max: number) {
  return String(value ?? '').trim().slice(0, max);
}

function defaultLetter(firmName: string, firmId: string) {
  if (firmId === WT) {
    return {
      subject: 'Ihre Terminbestätigung: Beratung zur modernen Wärmepumpe',
      headline: 'Ihre Terminbestätigung: Beratung zur modernen Wärmepumpe',
      body: 'Guten Tag {ad} {soyad},\n\nvielen Dank für Ihr Interesse an einer zukunftssicheren und energieeffizienten Heizlösung. Hiermit bestätigen wir Ihnen gerne unseren gemeinsamen Beratungstermin.\n\nWir werden am {tarih} um {saat} Uhr an folgender Adresse für Sie vor Ort sein:\n\n{adres}\n\nIm Gespräch zeigen wir Ihnen, wie Sie mit einer modernen Wärmepumpe Ihre Heizkosten langfristig senken und einen Beitrag zum Umweltschutz leisten können.\n\nBei Fragen oder zur Terminverschiebung erreichen Sie uns jederzeit.\n\nWir freuen uns sehr auf das Gespräch mit Ihnen.\n\nMit freundlichen Grüßen',
      phone: '+49 692 009 400 90',
      email: 'kontakt@waermetechnikdeutschland.com',
      web: 'https://www.waermetechnikdeutschland.com',
      signature: 'WärmeTechnik Deutschland',
      header_image: 'https://static.wixstatic.com/media/b703ca_fe44d8296873474b9e46130f3533dde2~mv2.png',
      footer_image: 'https://static.wixstatic.com/media/b703ca_8b1190e53a2742528c7499a1854dd1bd~mv2.png',
      from_name: 'WärmeTechnik Deutschland',
      from_email: 'kontakt@waermetechnikdeutschland.com',
    };
  }
  const name = firmName || 'Unser Team';
  return {
    subject: 'Ihre Terminbestätigung',
    headline: 'Ihre Terminbestätigung',
    body: 'Guten Tag {ad} {soyad},\n\nvielen Dank für Ihr Interesse. Hiermit bestätigen wir Ihnen gerne unseren gemeinsamen Beratungstermin.\n\nWir werden am {tarih} um {saat} Uhr an folgender Adresse für Sie vor Ort sein:\n\n{adres}\n\nBei Fragen oder zur Terminverschiebung erreichen Sie uns jederzeit.\n\nWir freuen uns sehr auf das Gespräch mit Ihnen.\n\nMit freundlichen Grüßen',
    phone: '', email: '', web: '', signature: name, header_image: '', footer_image: '', from_name: name, from_email: '',
  };
}

function letterOf(saved: unknown, firmName: string, firmId: string) {
  const base = defaultLetter(firmName, firmId);
  const src = saved && typeof saved === 'object' ? saved as Record<string, unknown> : {};
  const out: Record<string, string> = { ...base };
  Object.keys(base).forEach((key) => {
    const value = src[key];
    if (value != null && String(value).trim()) out[key] = String(value);
  });
  return out;
}

function fill(text: string, bag: Record<string, string>) {
  return esc(text).replace(/\{(ad|soyad|tarih|saat|adres|firma)\}/g, (_, key) => esc(bag[key] || ''));
}

function plain(text: string, bag: Record<string, string>) {
  return String(text || '').replace(/\{(ad|soyad|tarih|saat|adres|firma)\}/g, (_, key) => bag[key] || '');
}

function letterText(letter: Record<string, string>, bag: Record<string, string>) {
  const lines = [plain(letter.headline, bag), '', plain(letter.body, bag), ''];
  if (letter.phone) lines.push(`Telefon: ${letter.phone}`);
  if (letter.email) lines.push(`E-Mail: ${letter.email}`);
  if (letter.web) lines.push(`Web: ${letter.web}`);
  lines.push('', plain(letter.signature, bag));
  return lines.join('\n').slice(0, 8000);
}

function letterHtml(letter: Record<string, string>, bag: Record<string, string>) {
  const head = httpsUrl(letter.header_image);
  const foot = httpsUrl(letter.footer_image);
  const paras = String(letter.body || '').split(/\n{2,}/).map((part) => `<p style="margin:0 0 12px;">${fill(part, bag).replace(/\n/g, '<br>')}</p>`).join('');
  const lines: string[] = [];
  if (letter.phone) lines.push(`Telefon: ${esc(letter.phone)}`);
  if (letter.email) lines.push(`E-Mail: ${esc(letter.email)}`);
  const web = httpsUrl(letter.web);
  if (web) lines.push(`Web: <a href="${esc(web)}">${esc(letter.web)}</a>`);
  const contact = lines.length ? `<div style="margin:16px 0;padding:14px 16px;background:#f0faf6;border-left:4px solid #00c896;">${lines.join('<br>')}</div>` : '';
  return `<div style="max-width:500px;margin:0 auto;background:#fff;border:1px solid #e0e0e0;font-family:Arial,sans-serif;color:#333;font-size:14px;line-height:1.55;">
${head ? `<img src="${esc(head)}" alt="" style="width:100%;display:block;">` : ''}
<div style="padding:20px 20px 4px;"><h2 style="margin:0;color:#0b6e4f;font-size:18px;">${fill(letter.headline, bag)}</h2></div>
<div style="padding:10px 20px 24px;">${paras}${contact}<p style="margin:20px 0 0;font-weight:700;color:#0b6e4f;">${fill(letter.signature, bag)}</p></div>
${foot ? `<img src="${esc(foot)}" alt="" style="width:100%;display:block;">` : ''}
</div>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const actor = await sessionActor(admin, req, String(body?.firm_id || ''));
    if (!actor) return json({ error: 'auth' }, 401);

    if (action === 'save_key') {
      if (!isManager(actor.role)) return json({ error: 'forbidden' }, 403);
      const apiKey = clip(body?.api_key, 200);
      if (apiKey.length < 8) return json({ error: 'key' }, 400);
      const { data: prev } = await admin.from('firm_secrets').select('data').eq('firm_id', actor.firmId).maybeSingle();
      const data = { ...(prev?.data || {}), resend_api_key: apiKey };
      const { error } = await admin.from('firm_secrets').upsert({ firm_id: actor.firmId, data, updated_at: new Date().toISOString() });
      if (error) return json({ error: 'save' }, 500);
      return json({ ok: true, api_key: apiKey });
    }

    if (action === 'read_key') {
      if (!isManager(actor.role)) return json({ error: 'forbidden' }, 403);
      const { data: secret } = await admin.from('firm_secrets').select('data').eq('firm_id', actor.firmId).maybeSingle();
      return json({ api_key: String(secret?.data?.resend_api_key || '') });
    }

    if (action !== 'send') return json({ error: 'unknown action' }, 400);
    const email = clip(body?.email, 180);
    const ad = clip(body?.ad, 80);
    const soyad = clip(body?.soyad, 80);
    const tarih = clip(body?.tarih, 20);
    const saat = clip(body?.saat, 8);
    const adres = clip(body?.adres, 300);
    const appt = String(body?.appointment_id || '');
    if (!email.includes('@') || email.includes(' ') || !ad || !tarih || !saat || !adres) return json({ error: 'fields' }, 400);
    if (!isManager(actor.role) && uuidRe.test(appt)) {
      const { data: row } = await admin.from('appointments').select('id').eq('id', appt).eq('firm_id', actor.firmId).eq('agent_id', actor.userId).maybeSingle();
      if (!row) return json({ error: 'appointment' }, 403);
    }

    const [{ data: firm }, { data: secret }] = await Promise.all([
      admin.from('firms').select('name, settings').eq('id', actor.firmId).maybeSingle(),
      admin.from('firm_secrets').select('data').eq('firm_id', actor.firmId).maybeSingle(),
    ]);
    if (!firm) return json({ error: 'firm' }, 404);
    const letter = letterOf(firm.settings?.mail_letter, String(firm.name || ''), actor.firmId);
    const fromEmail = clip(letter.from_email, 180);
    const apiKey = String(secret?.data?.resend_api_key || '').trim();
    const bag = { ad, soyad, tarih, saat, adres, firma: String(firm.name || '') };
    const html = letterHtml(letter, bag);
    const text = letterText(letter, bag);
    const reply = clip(letter.email, 180);
    const subject = String(letter.subject || 'Terminbestätigung').replace(/\{(ad|soyad|tarih|saat|adres|firma)\}/g, (_, key) => bag[key] || '');
    const fromName = clip(letter.from_name, 80).replace(/[\r\n<>"]/g, '') || 'Termin';
    let durum = 'Hatalı';
    let fail = '';
    if (!apiKey || !fromEmail.includes('@')) {
      fail = 'mail not configured';
    } else {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `${fromName} <${fromEmail}>`,
          to: [email],
          subject: subject.slice(0, 180),
          html,
          text,
          ...(reply.includes('@') ? { reply_to: reply } : {}),
        }),
      });
      if (resp.ok) durum = 'Başarılı';
      else {
        const payload = await resp.json().catch(() => ({}));
        fail = String(payload?.message || 'send failed').replace(/[\r\n]/g, ' ').slice(0, 180);
      }
    }
    await admin.from('mail_logs').insert({
      firm_id: actor.firmId,
      agent_id: actor.userId,
      appointment_id: uuidRe.test(appt) ? appt : null,
      to_email: email,
      ad, soyad, randevu_tarih: tarih, randevu_saat: saat, adres,
      durum,
    });
    if (durum !== 'Başarılı') return json({ error: fail || 'send' }, 400);
    return json({ ok: true });
  } catch (err) {
    console.error('send-mail', err);
    return json({ error: 'send-mail' }, 500);
  }
});
