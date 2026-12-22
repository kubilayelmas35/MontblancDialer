// Hat, API anahtarları ve SMS — firma satırı açılınca

let _lineRows = [];
let _lineOpenId = null;
let _lineLoadGen = 0;
let _lineSaving = false;
let _campDidGen = 0;
let _newDidGen = 0;

function mbLineT(key, fallback) {
  const msg = typeof t === 'function' ? t(key) : fallback;
  return !msg || msg === key ? fallback : msg;
}

function mbLineEsc(value) {
  return typeof escapeHtml === 'function' ? escapeHtml(value) : String(value ?? '');
}

function mbNormDid(value) {
  const s = String(value || '').replace(/[\s()-]/g, '');
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : '';
}

const MB_CALLING_CODES = ['1','7','20','27','30','31','32','33','34','36','39','40','41','43','44','45','46','47','48','49','51','52','53','54','55','56','57','58','60','61','62','63','64','65','66','81','82','84','86','90','91','92','93','94','95','98','211','212','213','216','218','220','221','222','223','224','225','226','227','228','229','230','231','232','233','234','235','236','237','238','239','240','241','242','243','244','245','246','248','249','250','251','252','253','254','255','256','257','258','260','261','262','263','264','265','266','267','268','269','290','291','297','298','299','350','351','352','353','354','355','356','357','358','359','370','371','372','373','374','375','376','377','378','380','381','382','383','385','386','387','389','420','421','423','500','501','502','503','504','505','506','507','508','509','590','591','592','593','594','595','596','597','598','599','670','672','673','674','675','676','677','678','679','680','681','682','683','685','686','687','688','689','690','691','692','850','852','853','855','856','880','886','960','961','962','963','964','965','966','967','968','970','971','972','973','974','975','976','977','992','993','994','995','996','998'];
let _mbCallingCodes = null;

function mbCallingCode(e164) {
  const digits = String(e164 || '').replace(/\D/g, '');
  if (!digits) return '';
  if (!_mbCallingCodes) _mbCallingCodes = MB_CALLING_CODES.slice().sort((a, b) => b.length - a.length);
  return _mbCallingCodes.find((code) => digits.startsWith(code)) || '';
}

function mbDestinationCallingCode(callerDid, raw) {
  const callerCc = mbCallingCode(callerDid);
  let dest = String(raw || '').replace(/[^\d+]/g, '');
  if (dest.startsWith('00')) dest = '+' + dest.slice(2);
  if (!dest.startsWith('+')) return callerCc;
  return mbCallingCode(dest);
}

function mbIntlMismatch(callerDid, destination) {
  const callerCc = mbCallingCode(callerDid);
  if (!callerCc) return false;
  const destCc = mbDestinationCallingCode(callerDid, destination);
  return !destCc || destCc !== callerCc;
}

function mbLineLocalNumbers(settings) {
  const raw = Array.isArray(settings?.line_local) ? settings.line_local : [];
  const out = [];
  raw.forEach((item) => {
    const n = mbNormDid(typeof item === 'string' ? item : item?.number);
    if (n && !out.includes(n)) out.push(n);
  });
  return out;
}

const _lineRuleCache = new Map();

async function mbLineRules(firmId) {
  const id = String(firmId || '');
  if (!id) return { local: new Set() };
  if (_lineRuleCache.has(id)) return _lineRuleCache.get(id);
  const rows = typeof sb === 'function' ? await sb(`firms?id=eq.${id}&select=settings:settings_public`).catch(() => []) : [];
  const pack = { local: new Set(mbLineLocalNumbers(rows?.[0]?.settings)) };
  _lineRuleCache.set(id, pack);
  return pack;
}

async function mbLineCallBlocked(firmId, caller, destination) {
  const did = mbNormDid(caller);
  if (!did || !firmId) return false;
  const rules = await mbLineRules(firmId);
  if (!rules.local.has(did)) return false;
  return mbIntlMismatch(did, destination);
}

function mbLineCallBlockedSync(caller, destination) {
  const did = mbNormDid(caller);
  if (!did) return false;
  let local = false;
  _lineRuleCache.forEach((pack) => { if (pack.local.has(did)) local = true; });
  if (!local) return false;
  return mbIntlMismatch(did, destination);
}

function mbNoteIntlBlocked(contact) {
  const now = Date.now();
  if (!window._mbIntlToastAt || now - window._mbIntlToastAt > 8000) {
    window._mbIntlToastAt = now;
    if (typeof toast === 'function') toast(mbLineT('line.intl_blocked', 'Bu hat yalnızca kendi ülkesini arar'), 'warn');
  }
  if (contact?.id && typeof _hopperSkip !== 'undefined') _hopperSkip.set(String(contact.id), now + 10 * 60 * 1000);
  if (contact?.id && typeof mbReleaseUnanswered === 'function') mbReleaseUnanswered(contact, 'pending');
}

function mbLineNumbersFromSettings(settings) {
  const raw = settings?.line_numbers;
  const source = Array.isArray(raw) ? raw : [settings?.dialer?.outbound_did, settings?.sms_reminder?.from_number];
  const out = [];
  source.forEach((item) => {
    const n = mbNormDid(typeof item === 'string' ? item : item?.number);
    if (!n || out.includes(n)) return;
    out.push(n);
  });
  return out;
}

function mbLineDefaultFromSettings(settings) {
  const numbers = mbLineNumbersFromSettings(settings);
  if (!numbers.length) return '';
  if (numbers.length === 1) return numbers[0];
  const want = mbNormDid(settings?.line_default);
  return numbers.includes(want) ? want : numbers[0];
}

function mbCampaignsNeedingDid(rows, numbers, def) {
  const list = (numbers || []).map(mbNormDid).filter(Boolean);
  const target = mbNormDid(def);
  if (!list.length || !target) return [];
  if (list.length === 1) {
    return (rows || []).filter((row) => mbNormDid(row?.telnyx_did) !== list[0]).map((row) => row.id).filter(Boolean);
  }
  const allowed = new Set(list);
  return (rows || []).filter((row) => !allowed.has(mbNormDid(row?.telnyx_did))).map((row) => row.id).filter(Boolean);
}

function mbLineConnected(settings) {
  const line = typeof mbNormalizeFirmIntegrations === 'function'
    ? mbNormalizeFirmIntegrations(settings?.integrations)
    : (settings?.integrations || {});
  if (String(line.voice_provider || 'telnyx') === 'sip') {
    return !!(String(line.sip_host || '').trim()
      && String(line.sip_ext_user || '').trim()
      && String(line.sip_ext_pass || '').trim()
      && String(line.sip_wss || '').trim());
  }
  return !!(String(line.sip_username || '').trim() && String(line.sip_password || '').trim());
}

async function mbFillAmiForm(firmId) {
  const cfg = await sb('rpc/mb_get_firm_ami', { method: 'POST', body: JSON.stringify({ p_firm: firmId }) }).catch(() => null);
  if (!cfg || String(_lineOpenId) !== String(firmId)) return;
  const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value == null ? '' : String(value); };
  set('line-amd-host', cfg.host);
  set('line-amd-port', cfg.port || 5039);
  set('line-amd-user', cfg.username);
  set('line-amd-trunk', cfg.trunk);
  const tls = document.getElementById('line-amd-tls');
  if (tls) tls.checked = cfg.tls !== false;
  const pass = document.getElementById('line-amd-secret');
  if (pass) pass.placeholder = cfg.has_secret ? mbLineT('line.amd.secret_set', 'Kayıtlı — değiştirmek için yaz') : '';
}

function mbLineSecretAttrs(value) {
  if (value === '__mb_saved__') return `value="" placeholder="${mbLineEsc(mbLineT('line.secret_saved', '•••••• kayıtlı — değiştirmek için yazın'))}"`;
  return `value="${mbLineEsc(value || '')}"`;
}

function mbLinePassField(id, value, reveal) {
  const input = `<input type="password" class="form-input" id="${id}" autocomplete="new-password" ${mbLineSecretAttrs(value)}>`;
  if (!reveal || value === '__mb_saved__') return input;
  const label = mbLineT('line.sip.show', 'Şifreyi göster');
  return `<div class="pass-reveal">${input}<button type="button" class="pass-reveal__btn" onclick="mbTogglePassReveal('${id}', this)" aria-label="${mbLineEsc(label)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div>`;
}

function mbTogglePassReveal(id, btn) {
  if (typeof mbIsSuperAdmin === 'function' && !mbIsSuperAdmin()) return;
  const inp = document.getElementById(id);
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  if (!btn) return;
  const open = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const shut = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/></svg>';
  btn.innerHTML = show ? shut : open;
  btn.setAttribute('aria-label', mbLineT(show ? 'line.sip.hide' : 'line.sip.show', show ? 'Şifreyi gizle' : 'Şifreyi göster'));
}

function mbToggleVoiceProviderFields() {
  const sel = document.getElementById('line-voice-provider') || document.getElementById('s-voice-provider');
  const provider = String(sel?.value || 'telnyx') === 'sip' ? 'sip' : 'telnyx';
  document.querySelectorAll('[data-voice-panel]').forEach((el) => {
    el.hidden = el.getAttribute('data-voice-panel') !== provider;
  });
  const rec = document.getElementById('line-rec-source');
  if (rec && provider === 'sip') {
    rec.value = 'supabase';
    rec.disabled = true;
  } else if (rec) {
    rec.disabled = false;
  }
}

async function mbLoadLineFirms() {
  const box = document.getElementById('line-firms-list');
  if (!box || typeof sb !== 'function') return;
  const superView = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin();
  const firmAdmin = typeof mbIsFirmAdmin === 'function' && mbIsFirmAdmin();
  if (!superView && !firmAdmin) return;
  const gen = ++_lineLoadGen;
  box.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:8px;">${mbLineEsc(mbLineT('line.loading', 'Yükleniyor…'))}</div>`;
  let rows = await sb('firms?select=id,name,slug,settings:settings_public&order=name.asc').catch(() => []) || [];
  if (gen !== _lineLoadGen) return;
  if (!superView) {
    const mine = String(currentUser?.firm_id || '');
    rows = rows.filter((row) => String(row.id) === mine);
  }
  _lineRows = rows;
  if (_lineOpenId && !_lineRows.some((row) => String(row.id) === String(_lineOpenId))) _lineOpenId = null;
  mbPaintLineList();
  if (superView) void mbLoadBuyTariff();
  if (!superView && _lineRows.length === 1 && !_lineOpenId) mbToggleLineFirm(_lineRows[0].id);
}

function mbPaintLineList() {
  const box = document.getElementById('line-firms-list');
  if (!box) return;
  if (!_lineRows.length) {
    box.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:8px;">${mbLineEsc(mbLineT('line.empty', 'Firma yok'))}</div>`;
    return;
  }
  const globalHold = typeof mbHoldGlobalBlock === 'function' ? mbHoldGlobalBlock() : '';
  box.innerHTML = globalHold + _lineRows.map((firm) => {
    const open = String(_lineOpenId) === String(firm.id);
    const on = mbLineConnected(firm.settings);
    const count = mbLineNumbersFromSettings(firm.settings).length;
    const state = on ? mbLineT('line.on', 'Bağlı') : mbLineT('line.off', 'Kopuk');
    return `<div class="line-firm${open ? ' is-open' : ''}">
      <button type="button" class="line-firm-head" onclick="mbToggleLineFirm('${String(firm.id)}')">
        <span class="line-dot ${on ? 'is-on' : 'is-off'}"></span>
        <span class="line-firm-name">${mbLineEsc(firm.name || '')}</span>
        <span class="line-firm-meta">${mbLineEsc(state)}${count ? ` · ${count}` : ''}</span>
        <i class="ph ph-caret-${open ? 'up' : 'down'}"></i>
      </button>
      ${open ? `<div class="line-firm-body">${mbLineFirmBody(firm)}</div>` : ''}
    </div>`;
  }).join('');
  if (_lineOpenId && typeof mbFillFxForm === 'function' && typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) {
    mbFillFxForm(_lineOpenId);
  }
  if (_lineOpenId && typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) void mbFillAmiForm(_lineOpenId);
  const noiseBox = document.getElementById('line-noise-agents');
  if (noiseBox && !noiseBox.hidden && _lineOpenId) void mbFillNoiseAgents(_lineOpenId);
  if (_lineOpenId && typeof mbToggleVoiceProviderFields === 'function') mbToggleVoiceProviderFields();
}

function mbLineFirmBody(firm) {
  const settings = firm.settings || {};
  const integ = typeof mbNormalizeFirmIntegrations === 'function' ? mbNormalizeFirmIntegrations(settings.integrations) : {};
  const numbers = mbLineNumbersFromSettings(settings);
  const def = mbLineDefaultFromSettings(settings);
  const sms = settings.sms_reminder || {};
  const fxProvider = String(settings.payroll?.fx_api_provider || 'frankfurter');
  const superView = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin();
  const from = numbers.length === 1 ? numbers[0] : (numbers.includes(mbNormDid(sms.from_number)) ? mbNormDid(sms.from_number) : def);
  const smsBlock = `<div class="line-firm-block">
    <div class="form-label">${mbLineEsc(mbLineT('line.sms', 'SMS hatırlatma'))}</div>
    <div style="font-size:11px;color:var(--text-3);">${mbLineEsc(mbLineT('line.sms_hint', 'Anahtar ve numara hat bağlantısından gelir.'))}</div>
    <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
      <input type="checkbox" id="line-sms-on" ${sms.enabled === true ? 'checked' : ''}>
      <span>${mbLineEsc(mbLineT('line.sms_on', 'SMS hatırlatmayı etkinleştir'))}</span>
    </label>
    <div class="form-row">
      <label class="form-label">${mbLineEsc(mbLineT('line.sms_from', 'Gönderen numara'))}</label>
      <div class="line-sms-one" id="line-sms-from-one" ${numbers.length > 1 ? 'hidden' : ''}>${mbLineEsc(numbers[0] || mbLineT('line.no_number', 'Henüz numara yok'))}</div>
      <select class="form-input" id="line-sms-from" ${numbers.length > 1 ? '' : 'hidden'}>
        ${numbers.map((n) => `<option value="${mbLineEsc(n)}"${n === from ? ' selected' : ''}>${mbLineEsc(n)}</option>`).join('')}
      </select>
    </div>
    <div class="form-row">
      <label class="form-label">${mbLineEsc(mbLineT('line.sms_tpl', 'Mesaj şablonu'))}</label>
      <textarea class="form-input" id="line-sms-tpl" rows="4">${mbLineEsc(sms.template || 'Sayin {isim}, randevunuz {tarih} tarihinde saat {saat} icin onaylandi.')}</textarea>
      <div style="font-size:11px;color:var(--text-3);margin-top:3px;">${mbLineEsc(mbLineT('line.vars', 'Değişkenler: {isim} {tarih} {saat}'))}</div>
    </div>
  </div>`;
  const secret = superView ? `<div class="line-firm-block">
      <div class="form-label">${mbLineEsc(mbLineT('line.api', 'API anahtarları'))}</div>
      <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.telnyx', 'Telnyx API Key'))}</label><input type="password" class="form-input" id="line-telnyx" autocomplete="new-password" ${mbLineSecretAttrs(integ.telnyx_api_key)}></div>
      <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.eleven', 'ElevenLabs API Key'))}</label><input type="password" class="form-input" id="line-eleven" autocomplete="new-password" ${mbLineSecretAttrs(integ.elevenlabs_api_key)}></div>
      <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.google', 'Google Maps API Key'))}</label><input class="form-input" id="line-google" autocomplete="off" value="${mbLineEsc(integ.google_key || '')}"></div>
      <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.tomtom', 'TomTom API Key'))}</label><input class="form-input" id="line-tomtom" autocomplete="off" value="${mbLineEsc(integ.tomtom_key || '')}"></div>
      <div class="form-row">
        <label class="form-label">${mbLineEsc(mbLineT('line.fx', 'Kur kaynağı'))}</label>
        <select class="form-input" id="line-fx-provider" onchange="onFxProviderChange()">
          <option value="frankfurter"${fxProvider === 'frankfurter' ? ' selected' : ''}>${mbLineEsc(mbLineT('line.fx.live', 'Canlı kur'))}</option>
          <option value="exchangerate_host"${fxProvider === 'exchangerate_host' ? ' selected' : ''}>exchangerate.host</option>
          <option value="custom"${fxProvider === 'custom' ? ' selected' : ''}>${mbLineEsc(mbLineT('line.fx.custom', 'Özel API'))}</option>
        </select>
      </div>
      <div class="form-row" id="line-fx-url-row" style="display:none;"><label class="form-label">URL</label><input class="form-input" id="line-fx-url" autocomplete="off"></div>
      <div class="form-row" id="line-fx-key-row" style="display:none;"><label class="form-label">Key</label><input type="password" class="form-input" id="line-fx-key" autocomplete="new-password"></div>
    </div>
    <div class="line-firm-block">
      <div class="form-label">${mbLineEsc(mbLineT('line.sip', 'Hat bağlantısı'))}</div>
      <div class="form-row">
        <label class="form-label">${mbLineEsc(mbLineT('line.provider', 'Hat sağlayıcı'))}</label>
        <select class="form-input" id="line-voice-provider" onchange="mbToggleVoiceProviderFields()">
          <option value="telnyx"${integ.voice_provider === 'sip' ? '' : ' selected'}>${mbLineEsc(mbLineT('line.provider.telnyx', 'Telnyx'))}</option>
          <option value="sip"${integ.voice_provider === 'sip' ? ' selected' : ''}>${mbLineEsc(mbLineT('line.provider.sip', 'Harici SIP / WebRTC'))}</option>
        </select>
        <div style="font-size:11px;color:var(--text-3);margin-top:4px;">${mbLineEsc(mbLineT('line.provider.hint', 'Telnyx kalır. Harici SIP ayrı seçenek; ikisi birden aynı anda bağlanmaz.'))}</div>
      </div>
      <div data-voice-panel="telnyx" ${integ.voice_provider === 'sip' ? 'hidden' : ''}>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.conn', 'SIP Connection ID'))}</label><input class="form-input" id="line-conn" autocomplete="off" value="${mbLineEsc(integ.sip_connection_id || '')}"></div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.user', 'SIP Username'))}</label><input class="form-input" id="line-sip-user" autocomplete="off" value="${mbLineEsc(integ.sip_username || '')}"></div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.pass', 'SIP Password'))}</label><input type="password" class="form-input" id="line-sip-pass" autocomplete="new-password" ${mbLineSecretAttrs(integ.sip_password)}></div>
      </div>
      <div data-voice-panel="sip" ${integ.voice_provider === 'sip' ? '' : 'hidden'}>
        <div style="font-size:11px;color:var(--text-3);margin-bottom:8px;">${mbLineEsc(mbLineT('line.sip.hint', 'Bu kullanıcı dialer’ın kendi sunucusuna girişidir. Sağlayıcının SIP hesabı sunucuda kayıtlıdır ve bu forma yazılmaz.'))}</div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.sip.host', 'SIP sunucu (IP/host)'))}</label><input class="form-input" id="line-sip-host" autocomplete="off" placeholder="157.90.32.149" value="${mbLineEsc(integ.sip_host || '')}"></div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.sip.port', 'SIP port'))}</label><input class="form-input" id="line-sip-port" autocomplete="off" placeholder="5060" value="${mbLineEsc(integ.sip_port || '5060')}"></div>
        <div class="form-row">
          <label class="form-label">${mbLineEsc(mbLineT('line.sip.transport', 'Transport'))}</label>
          <select class="form-input" id="line-sip-transport">
            <option value="udp"${integ.sip_transport === 'tcp' || integ.sip_transport === 'tls' ? '' : ' selected'}>UDP</option>
            <option value="tcp"${integ.sip_transport === 'tcp' ? ' selected' : ''}>TCP</option>
            <option value="tls"${integ.sip_transport === 'tls' ? ' selected' : ''}>TLS</option>
          </select>
        </div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.sip.wss', 'WebRTC WSS URL'))}</label><input class="form-input" id="line-sip-wss" autocomplete="off" placeholder="wss://157.90.32.149:8089" value="${mbLineEsc(integ.sip_wss || '')}"></div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.sip.ext_user', 'SIP kullanıcı adı'))}</label><input class="form-input" id="line-sip-ext-user" autocomplete="off" value="${mbLineEsc(integ.sip_ext_user || '')}"></div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.sip.ext_pass', 'SIP şifre'))}</label>${mbLinePassField('line-sip-ext-pass', integ.sip_ext_pass, superView)}</div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin:6px 0 10px;">
          <input type="checkbox" id="line-sip-register" ${integ.sip_register === '1' ? 'checked' : ''}>
          <span>${mbLineEsc(mbLineT('line.sip.register', 'REGISTER zorunlu'))}</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin:6px 0 4px;">
          <input type="checkbox" id="line-amd-on" ${integ.amd_on === '1' ? 'checked' : ''}>
          <span>${mbLineEsc(mbLineT('line.amd.on', 'Sunucuda ele (kapalı hat ve telesekreter)'))}</span>
        </label>
        <div style="font-size:11px;color:var(--text-3);margin-bottom:8px;">${mbLineEsc(mbLineT('line.amd.hint', 'Asterisk müşteriyi açar. Personel hattı yalnız insan kararından sonra çalar. mb-amd.conf yüklü ve AMI TLS 5039 açık olmalı.'))}</div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.amd.host', 'AMI sunucu'))}</label><input class="form-input" id="line-amd-host" autocomplete="off" placeholder="157.90.32.149"></div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.amd.port', 'AMI port'))}</label><input class="form-input" id="line-amd-port" autocomplete="off" placeholder="5039"></div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin:0 0 8px;">
          <input type="checkbox" id="line-amd-tls" checked>
          <span>${mbLineEsc(mbLineT('line.amd.tls', 'AMI TLS ile bağlan'))}</span>
        </label>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.amd.user', 'AMI kullanıcı'))}</label><input class="form-input" id="line-amd-user" autocomplete="off"></div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.amd.secret', 'AMI şifre'))}</label><input type="password" class="form-input" id="line-amd-secret" autocomplete="new-password"></div>
        <div class="form-row"><label class="form-label">${mbLineEsc(mbLineT('line.amd.trunk', 'PJSIP trunk adı'))}</label><input class="form-input" id="line-amd-trunk" autocomplete="off" placeholder="sipgate"></div>
        <button type="button" class="btn btn-ghost btn-sm" style="align-self:flex-start;margin-bottom:8px;" onclick="mbAmdPing()">${mbLineEsc(mbLineT('line.amd.ping', 'AMI dene'))}</button>
      </div>
      <div class="form-row">
        <label class="form-label">${mbLineEsc(mbLineT('line.rec', 'Ses kaydı'))}</label>
        <select class="form-input" id="line-rec-source" ${integ.voice_provider === 'sip' ? 'disabled' : ''}>
          <option value="supabase"${settings.recording_source === 'telnyx' && integ.voice_provider !== 'sip' ? '' : ' selected'}>${mbLineEsc(mbLineT('line.rec.supabase', 'Supabase deposu'))}</option>
          <option value="telnyx"${settings.recording_source === 'telnyx' && integ.voice_provider !== 'sip' ? ' selected' : ''}>${mbLineEsc(mbLineT('line.rec.telnyx', 'Telnyx'))}</option>
        </select>
        <div style="font-size:11px;color:var(--text-3);margin-top:4px;">${mbLineEsc(mbLineT('line.rec.hint', ''))}</div>
      </div>
    </div>
    <div class="line-firm-block">
      <div class="form-label">${mbLineEsc(mbLineT('line.nums', 'Numaralar'))}</div>
      <div style="font-size:11px;color:var(--text-3);">${mbLineEsc(mbLineT('line.num_hint', ''))}</div>
      <div style="font-size:11px;color:var(--text-3);">${mbLineEsc(mbLineT('line.local_hint', ''))}</div>
      <div id="line-numbers" class="${numbers.length > 1 ? 'line-numbers-multi' : ''}">${mbLineNumberRows(numbers.length ? numbers : [''], def, mbLineLocalNumbers(settings))}</div>
      <button type="button" class="btn btn-ghost btn-sm" style="align-self:flex-start;" onclick="mbAddLineNumber()">${mbLineEsc(mbLineT('line.num_add', 'Numara ekle'))}</button>
    </div>
    <div class="line-firm-block">
      <div class="form-label">${mbLineEsc(mbLineT('line.ai.daycap', 'Günlük YZ dakika kotası'))}</div>
      <div style="font-size:11px;color:var(--text-3);">${mbLineEsc(mbLineT('line.ai.daycap_hint', '0 = limitsiz. Firma Personel kur’dan da değiştirebilir.'))}</div>
      <input class="form-input" id="line-ai-daycap" type="number" min="0" max="1440" step="1" value="${Number(settings.ai?.day_min_cap) > 0 ? mbLineEsc(String(settings.ai.day_min_cap)) : ''}" placeholder="0">
    </div>` : '';
  const musicUrl = /^https:\/\//i.test(String(settings.hold_music_url || '')) ? String(settings.hold_music_url) : '';
  const musicOff = settings.hold_music_off === true;
  const musicStatus = musicOff
    ? mbLineT('hold.music.off', 'Müziksiz')
    : (musicUrl ? mbLineT('hold.music.using_own', 'Bu dosya çalıyor') : mbLineT('hold.music.none', 'Müzik yok. Bekleyen sessiz kalır.'));
  const allBox = superView ? `<label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;"><input type="checkbox" id="line-hold-all"> ${mbLineEsc(mbLineT('hold.music.all_check', 'Tüm firmalara yaz'))}</label>` : '';
  const noiseOn = settings.noise_advanced === true;
  const noiseSwitch = superView
    ? `<label class="mic-switch"><span>${mbLineEsc(mbLineT('line.noise', 'Gelişmiş gürültü engelleme'))}</span><input type="checkbox" id="line-noise-on" ${noiseOn ? 'checked' : ''} onchange="mbNoiseGrantToggle('${String(firm.id)}')"></label>`
    : `<div style="font-size:12px;font-weight:700;">${mbLineEsc(noiseOn ? mbLineT('line.noise', 'Gelişmiş gürültü engelleme') : mbLineT('line.noise.off', 'Süper admin henüz açmadı'))}</div>`;
  const noiseBlock = `<div class="line-firm-block" style="display:flex;flex-direction:column;gap:8px;">
    <div class="form-label">${mbLineEsc(mbLineT('line.noise', 'Gelişmiş gürültü engelleme'))}</div>
    <div style="font-size:11px;color:var(--text-3);">${mbLineEsc(mbLineT('line.noise.hint', ''))}</div>
    ${noiseSwitch}
    <div id="line-noise-agents" class="mic-ns-dirs" ${noiseOn ? '' : 'hidden'}></div>
    <div id="line-noise-all" style="font-size:11px;color:var(--text-3);" ${noiseOn ? '' : 'hidden'}>${mbLineEsc(mbLineT('line.noise.all', ''))}</div>
    ${(superView || noiseOn) ? `<button type="button" class="btn btn-primary btn-sm" style="align-self:flex-start;" onclick="mbSaveNoiseGrant('${String(firm.id)}')">${mbLineEsc(mbLineT('line.noise.save', 'Yetkiyi kaydet'))}</button>` : ''}
  </div>`;
  const musicBlock = `<div class="line-firm-block" style="display:flex;flex-direction:column;gap:8px;">
    <div class="form-label">${mbLineEsc(mbLineT('hold.music', 'Bekleme müziği'))}</div>
    <div style="font-size:11px;color:var(--text-3);">${mbLineEsc(mbLineT('hold.music.firm_hint', 'Kampanyanın kendi dosyası yoksa bu çalar. mp3 veya wav, en fazla 8 MB.'))}</div>
    <div class="hold-mode" id="line-hold-mode">
      <button type="button" class="hold-mode-btn${musicUrl && !musicOff ? ' is-on' : ''}" data-mode="file" onclick="mbHoldFirmMode('${String(firm.id)}','file')">${mbLineEsc(mbLineT('hold.music.on', 'Varsayılan müzik'))}</button>
      <button type="button" class="hold-mode-btn${musicOff ? ' is-on' : ''}" data-mode="off" onclick="mbHoldFirmMode('${String(firm.id)}','off')">${mbLineEsc(mbLineT('hold.music.off', 'Müziksiz'))}</button>
    </div>
    <div style="font-size:12px;font-weight:700;">${mbLineEsc(musicStatus)}</div>
    ${allBox}
    <div id="line-hold-file-wrap" class="hold-stack" ${musicOff ? 'hidden' : ''}>
      ${musicUrl ? `<audio controls preload="none" src="${mbLineEsc(musicUrl)}" style="width:100%;max-width:320px;height:32px;"></audio>` : ''}
      ${typeof mbHoldFileField === 'function' ? mbHoldFileField('line-hold-file') : ''}
      <button type="button" class="btn btn-primary btn-sm" style="align-self:flex-start;" onclick="mbSaveFirmHoldMusic('${String(firm.id)}')">${mbLineEsc(mbLineT('hold.music.upload', 'Müziği kaydet'))}</button>
    </div>
  </div>`;
  return `${secret}${smsBlock}${noiseBlock}${musicBlock}<button type="button" class="btn btn-primary" style="align-self:flex-start;" onclick="mbSaveLineFirm('${String(firm.id)}')"><i class="ph ph-floppy-disk"></i> ${mbLineEsc(mbLineT('line.save', 'Kaydet'))}</button>`;
}

function mbNoiseGrantToggle(firmId) {
  const on = !!document.getElementById('line-noise-on')?.checked;
  const box = document.getElementById('line-noise-agents');
  const hint = document.getElementById('line-noise-all');
  if (box) {
    box.hidden = !on;
    if (!on) box.innerHTML = '';
  }
  if (hint) hint.hidden = !on;
  if (on) void mbFillNoiseAgents(firmId);
}

async function mbFillNoiseAgents(firmId) {
  const box = document.getElementById('line-noise-agents');
  const sw = document.getElementById('line-noise-on');
  if (!box || box.hidden || (sw && !sw.checked) || !firmId || typeof sb !== 'function') return;
  const rows = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const list = Array.isArray(rows?.[0]?.settings?.noise_agents) ? rows[0].settings.noise_agents.map(String) : null;
  const users = await sb(`users?firm_id=eq.${firmId}&is_active=eq.true&select=id,name,role&order=name.asc`).catch(() => []);
  if (box.hidden || (document.getElementById('line-noise-on') && !document.getElementById('line-noise-on').checked)) return;
  const people = (users || []).filter((row) => ['agent', 'admin', 'firm_admin'].includes(row.role));
  const esc = typeof mbLineEsc === 'function' ? mbLineEsc : (v) => String(v ?? '');
  box.innerHTML = people.map((row) => {
    const on = list == null || list.includes(String(row.id));
    return `<label class="mic-switch"><span>${esc(row.name || '')}</span><input type="checkbox" data-agent="${esc(row.id)}" ${on ? 'checked' : ''}></label>`;
  }).join('');
}

async function mbSaveNoiseGrant(firmId) {
  if (typeof mbCanSetHoldMusic === 'function' && !mbCanSetHoldMusic(firmId)) return;
  try {
    const rows = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`);
    const settings = { ...(rows?.[0]?.settings || {}) };
    if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) {
      settings.noise_advanced = !!document.getElementById('line-noise-on')?.checked;
    }
    if (settings.noise_advanced === true) {
      const boxes = [...document.querySelectorAll('#line-noise-agents input[data-agent]')];
      if (boxes.length) {
        const picked = boxes.filter((box) => box.checked).map((box) => box.getAttribute('data-agent')).filter(Boolean);
        if (picked.length === boxes.length) delete settings.noise_agents;
        else settings.noise_agents = picked;
      }
    }
    await sb(`firms?id=eq.${firmId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ settings }),
    });
    const hit = _lineRows.find((row) => String(row.id) === String(firmId));
    if (hit) hit.settings = settings;
    if (String(firmId) === String(currentUser?.firm_id || '')) window._mbNoisePolicy = null;
    toast(typeof mbLineT === 'function' ? mbLineT('line.noise.saved', 'Gürültü yetkisi kaydedildi') : 'Gürültü yetkisi kaydedildi', 'ok');
  } catch (e) {
    toast(typeof mbLineT === 'function' ? mbLineT('hold.music.fail', 'Kaydedilemedi') : 'Kaydedilemedi', 'err');
  }
}

function mbLineNumberRows(numbers, def, localList) {
  const local = new Set((localList || []).map((item) => mbNormDid(item)).filter(Boolean));
  return numbers.map((n, i) => {
    const checked = (n && n === def) || (!n && i === 0) ? 'checked' : '';
    const closed = n && local.has(n) ? 'checked' : '';
    return `<div class="line-num-row">
      <label class="line-num-def"><input type="radio" class="line-num-default" name="line-num-default" ${checked}> ${mbLineEsc(mbLineT('line.default', 'Varsayılan'))}</label>
      <input class="form-input line-num-input" value="${mbLineEsc(n)}" placeholder="+49..." inputmode="tel" autocomplete="off" oninput="mbSyncLineSmsChoices()">
      <label class="line-num-local"><input type="checkbox" class="line-num-local-chk" ${closed}> ${mbLineEsc(mbLineT('line.local', 'Yurt dışı kapalı'))}</label>
      <button type="button" class="icon-btn" onclick="mbRemoveLineNumber(this)" aria-label="×">×</button>
    </div>`;
  }).join('');
}

function mbToggleLineFirm(firmId) {
  _lineOpenId = String(_lineOpenId) === String(firmId) ? null : String(firmId);
  mbPaintLineList();
}

function mbReadLineNumberDraft() {
  const rows = [...document.querySelectorAll('#line-numbers .line-num-row')];
  const numbers = [];
  let picked = '';
  const local = [];
  rows.forEach((row) => {
    const n = mbNormDid(row.querySelector('.line-num-input')?.value);
    if (row.querySelector('.line-num-default')?.checked && n) picked = n;
    if (!n || numbers.includes(n)) return;
    numbers.push(n);
    if (row.querySelector('.line-num-local-chk')?.checked) local.push(n);
  });
  const def = numbers.length <= 1 ? (numbers[0] || '') : (numbers.includes(picked) ? picked : numbers[0]);
  return { numbers, def, local };
}

function mbSyncLineNumberMode() {
  const box = document.getElementById('line-numbers');
  if (!box) return;
  box.classList.toggle('line-numbers-multi', box.querySelectorAll('.line-num-row').length > 1);
}

function mbSyncLineSmsChoices() {
  mbSyncLineNumberMode();
  const draft = mbReadLineNumberDraft();
  const one = document.getElementById('line-sms-from-one');
  const sel = document.getElementById('line-sms-from');
  if (one) {
    one.hidden = draft.numbers.length > 1;
    one.textContent = draft.numbers[0] || mbLineT('line.no_number', 'Henüz numara yok');
  }
  if (!sel) return;
  const prev = sel.value;
  sel.hidden = draft.numbers.length <= 1;
  sel.innerHTML = draft.numbers.map((n) => `<option value="${mbLineEsc(n)}">${mbLineEsc(n)}</option>`).join('');
  if (draft.numbers.includes(prev)) sel.value = prev;
  else if (draft.def) sel.value = draft.def;
}

function mbAddLineNumber() {
  const box = document.getElementById('line-numbers');
  if (!box) return;
  box.insertAdjacentHTML('beforeend', mbLineNumberRows([''], ''));
  mbSyncLineSmsChoices();
}

function mbRemoveLineNumber(btn) {
  const row = btn?.closest?.('.line-num-row');
  const box = document.getElementById('line-numbers');
  if (!row || !box) return;
  row.remove();
  if (!box.querySelector('.line-num-row')) box.insertAdjacentHTML('beforeend', mbLineNumberRows([''], ''));
  mbSyncLineSmsChoices();
}

async function mbAssignFirmCampaignDids(firmId, numbers, def) {
  const rows = await sb(`campaigns?firm_id=eq.${firmId}&select=id,telnyx_did`).catch(() => []) || [];
  const ids = mbCampaignsNeedingDid(rows, numbers, def);
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    await sb(`campaigns?id=in.(${chunk.join(',')})`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ telnyx_did: def }),
    });
  }
  if (typeof campaigns !== 'undefined' && Array.isArray(campaigns)) {
    campaigns.forEach((camp) => {
      if (ids.includes(camp.id)) camp.telnyx_did = def;
    });
  }
  return ids.length;
}

async function mbSaveLineFirm(firmId) {
  if (_lineSaving || !firmId || typeof sb !== 'function') return;
  const bad = [...document.querySelectorAll('#line-numbers .line-num-input')].some((el) => String(el.value || '').trim() && !mbNormDid(el.value));
  if (bad) {
    toast(mbLineT('line.num_bad', 'Numara + ile başlamalı, örnek +49301234567'), 'err');
    return;
  }
  _lineSaving = true;
  try {
    const freshRows = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`);
    const settings = { ...(freshRows?.[0]?.settings || {}) };
    const superView = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin();
    const read = (id) => document.getElementById(id)?.value.trim() || '';
    if (superView) {
      if (document.getElementById('line-ai-daycap')) {
        const dayCapRaw = Number(document.getElementById('line-ai-daycap')?.value);
        const day_min_cap = Number.isFinite(dayCapRaw) && dayCapRaw > 0 ? Math.min(1440, Math.round(dayCapRaw)) : 0;
        settings.ai = { ...(settings.ai || {}), day_min_cap };
      }
      const prev = typeof mbNormalizeFirmIntegrations === 'function' ? mbNormalizeFirmIntegrations(settings.integrations) : {};
      const voiceProvider = document.getElementById('line-voice-provider')?.value === 'sip' ? 'sip' : 'telnyx';
      settings.integrations = mbNormalizeFirmIntegrations({
        ...prev,
        google_key: read('line-google') || prev.google_key,
        tomtom_key: read('line-tomtom') || prev.tomtom_key,
        telnyx_api_key: read('line-telnyx') || prev.telnyx_api_key,
        elevenlabs_api_key: read('line-eleven') || prev.elevenlabs_api_key,
        voice_provider: voiceProvider,
        sip_connection_id: read('line-conn') || prev.sip_connection_id,
        sip_username: read('line-sip-user') || prev.sip_username,
        sip_password: read('line-sip-pass') || prev.sip_password,
        sip_host: read('line-sip-host') || prev.sip_host,
        sip_port: read('line-sip-port') || prev.sip_port || '5060',
        sip_transport: document.getElementById('line-sip-transport')?.value || prev.sip_transport || 'udp',
        sip_wss: read('line-sip-wss') || prev.sip_wss,
        sip_ext_user: read('line-sip-ext-user') || prev.sip_ext_user,
        sip_ext_pass: read('line-sip-ext-pass') || prev.sip_ext_pass,
        sip_register: document.getElementById('line-sip-register')?.checked ? '1' : '0',
        amd_on: document.getElementById('line-amd-on')?.checked ? '1' : '0',
      });
      if (document.getElementById('line-amd-host')) {
        const amiPort = Number(read('line-amd-port')) || 5039;
        const ami = await sb('rpc/mb_set_firm_ami', {
          method: 'POST',
          body: JSON.stringify({
            p_firm: firmId,
            p_host: read('line-amd-host'),
            p_port: amiPort,
            p_username: read('line-amd-user'),
            p_secret: read('line-amd-secret'),
            p_trunk: read('line-amd-trunk'),
            p_tls: !!document.getElementById('line-amd-tls')?.checked,
          }),
        });
        settings.integrations.amd_ami_set = ami?.ready ? '1' : '0';
      }
      if (voiceProvider === 'sip') settings.recording_source = 'supabase';
      const draft = mbReadLineNumberDraft();
      settings.line_numbers = draft.numbers;
      settings.line_default = draft.def;
      settings.line_local = draft.local;
      settings.dialer = { ...(settings.dialer || {}), outbound_did: draft.def || '' };
      _lineRuleCache.delete(String(firmId));
    }
    const numbers = mbLineNumbersFromSettings(settings);
    const def = mbLineDefaultFromSettings(settings);
    const smsPrev = settings.sms_reminder || {};
    const sel = document.getElementById('line-sms-from');
    let from = numbers.length === 1 ? numbers[0] : '';
    if (!from && sel && !sel.hidden) from = mbNormDid(sel.value);
    if (!from) from = def || mbNormDid(smsPrev.from_number);
    if (numbers.length && from && !numbers.includes(from)) from = def || numbers[0] || '';
    settings.sms_reminder = {
      ...smsPrev,
      enabled: !!document.getElementById('line-sms-on')?.checked,
      template: read('line-sms-tpl') || smsPrev.template || '',
      from_number: from || '',
      telnyx_api_key: String(settings.integrations?.telnyx_api_key || smsPrev.telnyx_api_key || ''),
    };
    if (superView) {
      const prevSource = settings.recording_source === 'telnyx' ? 'telnyx' : 'supabase';
      const wantTelnyx = document.getElementById('line-rec-source')?.value === 'telnyx';
      settings.recording_source = wantTelnyx ? 'telnyx' : 'supabase';
      await sb(`firms?id=eq.${firmId}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ settings }),
      });
      const armed = typeof mbTelnyxRecord === 'function'
        ? await mbTelnyxRecord('mode', {
          source: settings.recording_source,
          connection_id: settings.integrations?.sip_connection_id || '',
          firm_id: firmId,
        })
        : { ok: !wantTelnyx };
      if (wantTelnyx && !armed?.ok) {
        settings.recording_source = prevSource;
        await sb(`firms?id=eq.${firmId}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: JSON.stringify({ settings }),
        });
        toast(mbLineT('line.rec.telnyx_fail', 'Telnyx kaydı açılamadı'), 'err');
      } else if (!wantTelnyx && armed && armed.ok === false && armed.error === 'profile') {
        toast(mbLineT('line.rec.supabase_warn', 'Telnyx kaydı kapatılamadı'), 'warn');
      }
      if (String(firmId) === String(currentUser?.firm_id || '')) {
        window._mbRecordingSource = settings.recording_source;
        const line = settings.integrations || {};
        window.__mbServerAmd = line.voice_provider === 'sip' && line.amd_on === '1' && line.amd_ami_set === '1';
      }
    } else {
      await sb(`firms?id=eq.${firmId}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ settings }),
      });
    }
    if (superView && typeof saveFirmFxApi === 'function') await saveFirmFxApi(firmId);
    const hit = _lineRows.find((row) => String(row.id) === String(firmId));
    if (hit) hit.settings = settings;
    if (superView && String(firmId) === String(currentUser?.firm_id || '') && typeof mbApplyFirmIntegrationsLocal === 'function') {
      mbApplyFirmIntegrationsLocal(settings.integrations, true);
    }
    if (typeof _smsCachedConfig !== 'undefined') _smsCachedConfig = null;
    let assigned = 0;
    if (superView) assigned = await mbAssignFirmCampaignDids(firmId, settings.line_numbers, settings.line_default);
    toast(mbLineT('line.saved', 'Hat ayarları kaydedildi'), 'ok');
    if (assigned) toast(mbLineT('line.assigned', '{n} kampanyaya numara yazıldı').replace('{n}', String(assigned)), 'ok');
    mbPaintLineList();
  } catch (e) {
    toast((typeof t === 'function' ? t('dial.log_err') : 'Kayıt hatası: ') + (e?.message || ''), 'err');
  } finally {
    _lineSaving = false;
  }
}

async function mbFirmLinePack(firmId) {
  if (!firmId || typeof sb !== 'function') return { numbers: [], def: '' };
  const rows = await sb(`firms?id=eq.${firmId}&select=settings:settings_public`).catch(() => []);
  const settings = rows?.[0]?.settings || {};
  return { numbers: mbLineNumbersFromSettings(settings), def: mbLineDefaultFromSettings(settings) };
}

function mbApplyDidChoice(pick, input, pack, current) {
  const numbers = pack?.numbers || [];
  const cur = mbNormDid(current);
  const superView = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin();
  if (numbers.length && pick) {
    if (input) input.hidden = true;
    pick.hidden = false;
    pick.disabled = numbers.length === 1;
    pick.innerHTML = numbers.map((n) => `<option value="${mbLineEsc(n)}">${mbLineEsc(n)}</option>`).join('');
    pick.value = numbers.includes(cur) ? cur : (pack.def || numbers[0]);
    return;
  }
  if (pick) pick.hidden = true;
  if (input) {
    input.hidden = !superView;
    if (superView) input.value = String(current || '');
  }
}

async function mbBindCampDid(firmId, current) {
  const gen = ++_campDidGen;
  const row = document.getElementById('cd-did-row');
  const input = document.getElementById('cd-edit-did');
  const pick = document.getElementById('cd-edit-did-pick');
  const can = typeof mbCanEditDid === 'function' && mbCanEditDid();
  if (!can) {
    if (row) row.style.display = 'none';
    return;
  }
  if (row) row.style.display = '';
  const pack = await mbFirmLinePack(firmId);
  if (gen !== _campDidGen) return;
  mbApplyDidChoice(pick, input, pack, current);
}

async function mbBindNewCampDid(firmId) {
  const gen = ++_newDidGen;
  const row = document.getElementById('nc-did-row');
  const input = document.getElementById('nc-did');
  const pick = document.getElementById('nc-did-pick');
  if (!row) return;
  if (!(typeof mbCanEditDid === 'function' && mbCanEditDid())) {
    row.style.display = 'none';
    return;
  }
  const pack = await mbFirmLinePack(firmId);
  if (gen !== _newDidGen) return;
  const superView = typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin();
  if (!pack.numbers.length && !superView) {
    row.style.display = 'none';
    if (pick) pick.hidden = true;
    if (input) input.hidden = true;
    return;
  }
  row.style.display = '';
  mbApplyDidChoice(pick, input, pack, pack.def || '');
}

function mbBuyRateRow(rate) {
  const esc = typeof mbLineEsc === 'function' ? mbLineEsc : (v) => String(v ?? '');
  return `<div class="buy-rate-row">
<input class="form-input" data-buy="prefix" value="${esc(rate?.prefix || '')}" placeholder="49">
<input class="form-input" data-buy="name" value="${esc(rate?.name || '')}" placeholder="${esc(mbLineT('firm.bill.dest', 'Hedef'))}">
<input class="form-input" data-buy="price" value="${rate?.price != null && rate.price !== '' ? esc(rate.price) : ''}" inputmode="decimal" placeholder="0.025">
<button type="button" class="btn btn-ghost btn-sm" onclick="this.closest('.buy-rate-row')?.remove()">✕</button>
</div>`;
}

function mbAddBuyRate() {
  document.getElementById('buy-rate-list')?.insertAdjacentHTML('beforeend', mbBuyRateRow({}));
}

function mbMontblancBuyRates() {
  const firm = (_lineRows || []).find((row) => {
    const name = String(row?.name || '').toLowerCase();
    const slug = String(row?.slug || '').toLowerCase();
    return slug === 'montblanc' || name.includes('montblanc');
  });
  const rates = firm?.settings?.billing?.rates;
  return Array.isArray(rates) ? rates.map((rate) => ({
    prefix: String(rate?.prefix || '').replace(/\D/g, ''),
    name: String(rate?.name || ''),
    price: rate?.price,
  })).filter((rate) => rate.prefix) : [];
}

async function mbLoadBuyTariff() {
  const box = document.getElementById('buy-rate-list');
  if (!box || typeof sb !== 'function') return;
  const rows = await sb('buy_tariff?id=eq.1&select=rates,ai_per_min').catch(() => null);
  const stored = Array.isArray(rows) && rows[0] && Array.isArray(rows[0].rates) ? rows[0].rates : [];
  const rates = stored.length ? stored : mbMontblancBuyRates();
  const ai = document.getElementById('buy-ai-min');
  const buy = typeof MB_AI_BUY_MIN === 'number' ? MB_AI_BUY_MIN : 0.087;
  const storedAi = Number(rows?.[0]?.ai_per_min);
  if (ai) ai.value = storedAi > 0 ? String(storedAi) : String(buy);
  if (Array.isArray(rows) && rows[0] && !(storedAi > 0) && typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) {
    sb('buy_tariff?id=eq.1', {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ ai_per_min: buy, updated_at: new Date().toISOString() }),
    }).catch(() => null);
  }
  box.innerHTML = rates.map((rate) => mbBuyRateRow(rate)).join('');
}

async function mbSaveBuyTariff() {
  if (!(typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin())) return;
  const aiRaw = String(document.getElementById('buy-ai-min')?.value || '').trim().replace(',', '.');
  let ai_per_min = null;
  if (aiRaw) {
    if (typeof mbAiRateInput === 'function') {
      const parsed = mbAiRateInput(aiRaw);
      if (parsed == null || !(parsed > 0)) {
        toast(mbLineT('line.ai.rate_bad', 'Dakika fiyatı sayı olsun, örnek 0.08'), 'err');
        return;
      }
      ai_per_min = parsed;
    } else {
      ai_per_min = Number(aiRaw);
      if (!(ai_per_min > 0)) return;
    }
  }
  const rates = [...document.querySelectorAll('#buy-rate-list .buy-rate-row')].map((row) => ({
    prefix: String(row.querySelector('[data-buy="prefix"]')?.value || '').replace(/\D/g, ''),
    name: String(row.querySelector('[data-buy="name"]')?.value || '').trim(),
    price: Number(String(row.querySelector('[data-buy="price"]')?.value || '').replace(',', '.')) || 0,
  })).filter((rate) => rate.prefix);
  try {
    await sb('buy_tariff?id=eq.1', {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ rates, ai_per_min, updated_at: new Date().toISOString() }),
    });
    toast(mbLineT('buy.tariff.saved', 'Alış ücretleri kaydedildi'), 'ok');
  } catch (e) {
    toast(mbLineT('buy.tariff.fail', 'Alış ücretleri kaydedilemedi') + ' ' + (e?.message || ''), 'err');
  }
}
