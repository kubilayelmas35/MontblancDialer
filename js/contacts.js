// ── Contact manipulation ──────────────────────
let _mbDialRpcOff = 0;

function mbDialSpec(campaignId) {
  const camp = (typeof campaigns !== 'undefined' ? campaigns : []).find((c) => String(c?.id || '') === String(campaignId || ''));
  const s = camp && typeof getCampSettings === 'function' ? getCampSettings(camp) : {};
  const order = ['plz', 'name', 'phone', 'mix'].includes(s?.dial_order) ? s.dial_order : 'plz';
  let dir = ['asc', 'desc', 'mix'].includes(s?.dial_dir) ? s.dial_dir : 'asc';
  if (order === 'mix') dir = 'mix';
  if (order === 'phone' && dir === 'mix') dir = 'asc';
  return { order, dir, campId: String(campaignId || camp?.id || '') };
}

function mbDialOrderParam(spec) {
  const dir = spec?.dir === 'desc' ? 'desc' : 'asc';
  if (!spec || spec.order === 'mix' || spec.dir === 'mix') {
    if (spec?.order === 'name') return 'last_name.asc.nullslast,first_name.asc.nullslast,id.asc';
    if (spec?.order === 'phone') return 'phone.asc.nullslast,id.asc';
    if (spec?.order === 'mix') return 'id.asc';
    return 'plz.asc.nullslast,last_name.asc.nullslast,id.asc';
  }
  if (spec.order === 'name') return `last_name.${dir}.nullslast,first_name.${dir}.nullslast,id.asc`;
  if (spec.order === 'phone') return `phone.${dir}.nullslast,id.asc`;
  return `plz.${dir}.nullslast,last_name.asc.nullslast,first_name.asc.nullslast,id.asc`;
}

function mbDialFilledQuery(spec) {
  if (!spec || spec.order === 'mix' || spec.dir === 'mix') return '';
  if (spec.order === 'plz') return '&plz=gt.';
  if (spec.order === 'phone') return '&phone=gt.';
  return '';
}

function mbDialHash(text) {
  let h = 2166136261;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mbDialGroupKey(c, spec) {
  if (spec.order === 'mix') return String(c?.id || '');
  if (spec.order === 'name') {
    const raw = String(c?.last_name || c?.first_name || '').trim();
    return raw ? raw.charAt(0).toLocaleUpperCase('tr-TR') : '';
  }
  if (spec.order === 'phone') return String(c?.phone || '').replace(/\D/g, '');
  return String(c?.plz || '').trim();
}

function mbDialValueKey(c, spec) {
  if (spec.order === 'name') {
    const key = `${String(c?.last_name || '').trim()} ${String(c?.first_name || '').trim()}`.trim().toLocaleLowerCase('tr-TR');
    return key || null;
  }
  if (spec.order === 'phone') {
    const key = String(c?.phone || '').replace(/\D/g, '');
    return key || null;
  }
  if (spec.order === 'mix') return null;
  const raw = String(c?.plz || '').trim();
  return raw ? raw.padStart(10, '0') : null;
}

function mbCompareDial(a, b) {
  const left = mbDialSpec(a?.campaign_id);
  const right = mbDialSpec(b?.campaign_id);
  if (left.order !== right.order || left.dir !== right.dir || left.campId !== right.campId) {
    return (Date.parse(a?.last_called_at || '') || 0) - (Date.parse(b?.last_called_at || '') || 0);
  }
  const spec = left;
  if (spec.dir === 'mix' || spec.order === 'mix') {
    const ga = mbDialGroupKey(a, spec) || '#';
    const gb = mbDialGroupKey(b, spec) || '#';
    const ha = mbDialHash(`${spec.campId}|${ga}`);
    const hb = mbDialHash(`${spec.campId}|${gb}`);
    if (ha !== hb) return ha < hb ? -1 : 1;
  } else {
    const ka = mbDialValueKey(a, spec);
    const kb = mbDialValueKey(b, spec);
    if (ka == null || kb == null) {
      if (!(ka == null && kb == null)) return ka == null ? 1 : -1;
    } else if (ka !== kb) {
      const cmp = String(ka).localeCompare(String(kb), 'tr');
      if (cmp) return spec.dir === 'desc' ? -cmp : cmp;
    }
  }
  const na = `${a?.last_name || ''} ${a?.first_name || ''}`.trim();
  const nb = `${b?.last_name || ''} ${b?.first_name || ''}`.trim();
  const nameCmp = na.localeCompare(nb, 'tr');
  if (nameCmp) return nameCmp;
  return String(a?.id || '').localeCompare(String(b?.id || ''));
}

async function mbRpcDialRows(campaignId, limit, queueId, onlyDue) {
  if (_mbDialRpcOff > Date.now() || typeof sb !== 'function') return null;
  try {
    const rows = await sb('rpc/mb_dial_ranked', {
      method: 'POST',
      body: JSON.stringify({
        p_campaign: campaignId || null,
        p_queue: queueId || null,
        p_limit: limit || 50,
        p_only_due: !!onlyDue,
      }),
    });
    _mbDialRpcOff = 0;
    return Array.isArray(rows) ? rows : [];
  } catch (e) {
    _mbDialRpcOff = Date.now() + 10 * 60 * 1000;
    return null;
  }
}

async function getNextContact(campaignIds = null) {
  // Aktif kampanya listesini kullan (yoksa selectedCampId ile fallback)
  let ids = Array.isArray(campaignIds)
    ? campaignIds
    : (typeof _activeCampIds !== 'undefined' && _activeCampIds.length)
      ? _activeCampIds
      : [];
  if (!ids.length && typeof selectedCampId !== 'undefined' && selectedCampId) {
    ids = [selectedCampId];
  }
  // Agent tarafında aktif/seçili kampanya boşsa atandığı kampanyalardan otomatik çıkar.
  if (!ids.length && currentUser?.id) {
    try {
      const acRows =
        (await sb(`agent_campaigns?agent_id=eq.${currentUser.id}&select=campaign_id&limit=200`).catch(() => [])) || [];
      const fromAc = acRows.map((r) => String(r.campaign_id || '')).filter(Boolean);
      if (fromAc.length) ids = fromAc;
    } catch (e) {}
  }
  if (!ids.length) {
    // Agent tarafında bazen kampanya listesi/selection henüz oluşmadan test arama tetiklenebiliyor.
    // Test modunda bu durumda erişilebilir herhangi bir gerçek kişiyi döndür.
    if (typeof _testMode !== 'undefined' && _testMode) {
      try {
        const rows =
          (await sb(`contacts?order=last_called_at.asc.nullsfirst&limit=120&select=${typeof MB_CONTACT_CARD_SELECT === 'string' ? MB_CONTACT_CARD_SELECT : '*'}`).catch(() => [])) || [];
        const pick = rows.find((c) => {
          if (!c) return false;
          if (!String(c.phone || '').trim()) return false;
          if (c.is_adhoc === true) return false;
          if (String(c.id || '').startsWith('adhoc-')) return false;
          const fn = String(c.first_name || '').trim().toLowerCase();
          const ln = String(c.last_name || '').trim().toLowerCase();
          if ((fn === 'yeni' || fn === 'neu') && (ln === 'çağrı' || ln === 'cagri' || ln === 'anruf')) return false;
          return true;
        });
        if (pick) return pick;
      } catch (e) {}
    }
    return null;
  }
  try {
    const isUsableRealContact = (c) => {
      if (!c) return false;
      if (!String(c.phone || '').trim()) return false;
      if (c.is_adhoc === true) return false;
      if (String(c.id || '').startsWith('adhoc-')) return false;
      const fn = String(c.first_name || '').trim().toLowerCase();
      const ln = String(c.last_name || '').trim().toLowerCase();
      if ((fn === 'yeni' || fn === 'neu') && (ln === 'çağrı' || ln === 'cagri' || ln === 'anruf')) return false;
      return true;
    };
    const idList = ids.map((x) => String(x)).filter(Boolean);
    // Eski/karma veride contact.campaign_id boş, sadece queue_id dolu olabilir.
    let queueIds = [];
    const pausedQueueIds = new Set();
    const manualQueueIds = new Set();
    let queueRows = [];
    try {
      for (let i = 0; i < idList.length; i++) {
        const cid = idList[i];
        const rows =
          (await sb(
            `queues?campaign_id=eq.${cid}&select=id,status,campaign_id,name&limit=500`
          ).catch(() => [])) || [];
        if (rows.length) queueRows = queueRows.concat(rows);
      }
      const seenQ = new Set();
      queueRows.forEach((q) => {
        const k = String(q?.id || '');
        if (!k || seenQ.has(k)) return;
        seenQ.add(k);
        if (q.status && q.status !== 'active') pausedQueueIds.add(k);
      });
      queueRows.forEach((q) => {
        if (typeof mbIsManualQueue === 'function' && mbIsManualQueue(q)) manualQueueIds.add(String(q.id || ''));
      });
      const testRelaxEarly = typeof _testMode !== 'undefined' && _testMode;
      queueIds = queueRows
        .map((q) => String(q?.id || ''))
        .filter((id, idx, arr) => id && arr.indexOf(id) === idx && (testRelaxEarly || !pausedQueueIds.has(id)) && (testRelaxEarly || !manualQueueIds.has(id)));
    } catch (e) {}
    const fetchScopedContacts = async (extraFilters = '', limit = 80) => {
      let out = [];
      const pull = async (path) => (await sb(path).catch(() => [])) || [];
      const pullOrdered = async (base, spec) => {
        const dialOrder = mbDialOrderParam(spec);
        const wide = (spec.order === 'mix' || spec.dir === 'mix') ? Math.max(limit, 200) : limit;
        const filled = mbDialFilledQuery(spec);
        const cols = typeof MB_CONTACT_CARD_SELECT === 'string' ? MB_CONTACT_CARD_SELECT : '*';
        let rows = await pull(`${base}${extraFilters}${filled}&order=${dialOrder}&limit=${wide}&select=${cols}`);
        if (!rows.length && filled) rows = await pull(`${base}${extraFilters}&order=${dialOrder}&limit=${wide}&select=${cols}`);
        return rows;
      };
      for (let i = 0; i < idList.length; i++) {
        const cid = idList[i];
        const byCamp = await pullOrdered(`contacts?campaign_id=eq.${cid}`, mbDialSpec(cid));
        if (byCamp.length) out = out.concat(byCamp);
      }
      for (let i = 0; i < queueIds.length; i++) {
        const qid = queueIds[i];
        const qRow = queueRows.find((q) => String(q?.id || '') === String(qid));
        const byQueue = await pullOrdered(`contacts?queue_id=eq.${qid}`, mbDialSpec(qRow?.campaign_id));
        if (byQueue.length) out = out.concat(byQueue);
      }
      const seen = new Set();
      return out.filter((r) => {
        const k = String(r?.id || `${r?.campaign_id || ''}:${r?.queue_id || ''}:${r?.phone || ''}`);
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    };
    const nowIso = new Date().toISOString();

    // Test modunda önce kampanyadaki gerçek kişileri doğrudan dene
    if (typeof _testMode !== 'undefined' && _testMode) {
      const allInCamp = await fetchScopedContacts('', 120);
      if (allInCamp.length) {
        const preferred = allInCamp.find((c) =>
          isUsableRealContact(c) && ['pending', 'no_answer', 'callback'].includes(String(c.status || '').toLowerCase())
        );
        if (preferred) return preferred;
        const anyReal = allInCamp.find((c) => isUsableRealContact(c));
        if (anyReal) return anyReal;
      }
    }

    // Normal akış: kampanya arama sırası. Veritabanı fonksiyonu yoksa tarayıcı sırası.
    let fromRpc = false;
    let contacts = [];
    if (_mbDialRpcOff < Date.now() && !(typeof _testMode !== 'undefined' && _testMode)) {
      const parts = [];
      let rpcOk = true;
      for (let i = 0; i < idList.length; i++) {
        const part = await mbRpcDialRows(idList[i], 80, null, true);
        if (part == null) { rpcOk = false; break; }
        if (part.length) parts.push(...part);
      }
      if (rpcOk) {
        contacts = parts;
        fromRpc = true;
      }
    }
    if (!fromRpc) {
      contacts = await fetchScopedContacts(
        `&status=in.(pending,callback)&or=(callback_at.is.null,callback_at.lte.${nowIso})`,
        50
      ) || [];
      if (!(typeof _testMode !== 'undefined' && _testMode) && typeof campRecyclePolicy === 'function') {
        for (let i = 0; i < idList.length; i++) {
          const pol = campRecyclePolicy(idList[i]);
          if (!pol?.on) continue;
          const extraSt = pol.statuses.filter((st) => st !== 'pending' && st !== 'callback' && /^[a-z0-9_]+$/i.test(st));
          if (!extraSt.length) continue;
          const camp = (campaigns || []).find((row) => String(row.id) === String(idList[i]));
          const qids = typeof mbRecycleQueueIds === 'function' ? mbRecycleQueueIds(idList[i]) : [];
          if (!camp || !qids.length) continue;
          const recycleOrder = mbDialOrderParam(mbDialSpec(idList[i]));
          for (let q = 0; q < qids.length; q++) {
            const cols = typeof MB_CONTACT_CARD_SELECT === 'string' ? MB_CONTACT_CARD_SELECT : '*';
            const rows = (await sb(
              `contacts?queue_id=eq.${qids[q]}&status=in.(${extraSt.join(',')})&order=${recycleOrder}&limit=40&select=${cols}`
            ).catch(() => [])) || [];
            if (rows.length) contacts = contacts.concat(rows);
          }
        }
      }
    }
    if (!contacts?.length) {
      if (typeof _testMode !== 'undefined' && _testMode && ids.length) {
        // Test modunda: uygun statüde kayıt yoksa kampanyadaki gerçek kayıttan devam et.
        const fallback = await fetchScopedContacts('', 120);
        if (fallback?.length) {
          for (let i = 0; i < fallback.length; i++) {
            const c = fallback[i];
            if (isUsableRealContact(c)) return c;
          }
          const any = fallback.find((x) => isUsableRealContact(x));
          if (any) return any;
        }
        // Hala bulunamadıysa firmadaki herhangi bir gerçek kişiyle test et.
        const fid = typeof currentUser !== 'undefined' ? currentUser?.firm_id : null;
        if (fid) {
          const cols = typeof MB_CONTACT_CARD_SELECT === 'string' ? MB_CONTACT_CARD_SELECT : '*';
          const firmWide = await sb(
            `contacts?firm_id=eq.${fid}` +
            `&order=last_called_at.asc.nullsfirst` +
            `&limit=30&select=${cols}`
          ).catch(() => []);
          if (firmWide?.length) {
            const byCamp = firmWide.find((x) => ids.includes(x?.campaign_id) && isUsableRealContact(x));
            if (byCamp) return byCamp;
            const anyFirm = firmWide.find((x) => isUsableRealContact(x));
            if (anyFirm) return anyFirm;
          }
        }
        // Son çare: filtreyi tamamen bırak, erişebildiğimiz gerçek kaydı kullan.
        const cols = typeof MB_CONTACT_CARD_SELECT === 'string' ? MB_CONTACT_CARD_SELECT : '*';
        const absoluteFallback =
          (await sb(
            `contacts?order=last_called_at.asc.nullsfirst&limit=120&select=${cols}`
          ).catch(() => [])) || [];
        const anyAbsolute = absoluteFallback.find((x) => isUsableRealContact(x));
        if (anyAbsolute) return anyAbsolute;
        // Test modunda sentetik kişi üretme: veri yoksa boş kuyruk dön.
        return null;
      }
      return null;
    }
    const testRelax = typeof _testMode !== 'undefined' && _testMode;
    const seenPick = new Set();
    const usable = [];
    let dncSet = null;
    if (typeof mbLoadFirmDncSet === 'function' && currentUser?.firm_id && !testRelax) {
      dncSet = await mbLoadFirmDncSet(currentUser.firm_id).catch(() => null);
    }
    for (let i = 0; i < contacts.length; i++) {
      const c = contacts[i];
      const key = String(c?.id || '');
      if (key && seenPick.has(key)) continue;
      if (key) seenPick.add(key);
      if (!isUsableRealContact(c)) continue;
      if (String(c.status || '') === 'dnc') continue;
      if (dncSet && dncSet.size) {
        const ph = typeof mbNormalizeDialPhone === 'function' ? mbNormalizeDialPhone(c.phone) : String(c.phone || '');
        const ph2 = typeof mbNormalizeDialPhone === 'function' ? mbNormalizeDialPhone(c.phone2) : String(c.phone2 || '');
        if ((ph && dncSet.has(ph)) || (ph2 && dncSet.has(ph2))) continue;
      }
      const qid = String(c.queue_id || '');
      if (qid && manualQueueIds.has(qid) && !testRelax) continue;
      if (qid && pausedQueueIds.has(qid) && !testRelax) continue;
      const prefs = typeof queueDialPrefs === 'function' ? queueDialPrefs(c.campaign_id, c.queue_id) : { priority: 0, maxAttempts: 0 };
      if (!testRelax && prefs.maxAttempts > 0 && (Number(c.attempt_count) || 0) >= prefs.maxAttempts) continue;
      if (typeof contactEligibleForRecycle === 'function' && !contactEligibleForRecycle(c, testRelax)) continue;
      usable.push(c);
    }
    if (fromRpc) {
      const heads = [];
      const seenCamp = new Set();
      for (let i = 0; i < usable.length; i++) {
        const cid = String(usable[i].campaign_id || '');
        if (seenCamp.has(cid)) continue;
        seenCamp.add(cid);
        heads.push(usable[i]);
      }
      if (heads.length > 1) {
        heads.sort((a, b) => (Date.parse(a.last_called_at || '') || 0) - (Date.parse(b.last_called_at || '') || 0));
      }
      return heads[0] || null;
    }
    usable.sort((a, b) => mbCompareDial(a, b));
    return usable[0] || null;
  } catch(e) { console.error(e); return null; }
}

function mbPaintAttemptWarn(c) {
  const el = document.getElementById('cust-attempt-warn');
  if (!el) return;
  const cap = typeof mbAttemptCap === 'function' ? mbAttemptCap(c) : 0;
  const n = Number(c?.attempt_count) || 0;
  if (!cap || n < cap) {
    el.style.display = 'none';
    el.textContent = '';
    return;
  }
  const msg = (typeof t === 'function' ? t('dial.attempt_cap') : 'Bu numara {n} kez denendi').replace('{n}', String(n));
  el.style.display = '';
  el.textContent = msg;
  if (window._mbAttemptWarnFor !== c.id) {
    window._mbAttemptWarnFor = c.id;
    if (typeof toast === 'function') toast(msg, 'warn', 4200);
  }
}

function showCustomerCard(c) {
  if (c) window._mbLastContact = c;
  if (typeof hideOutboundWait === 'function') hideOutboundWait({ openingCard: true });
  if (typeof stopCustEmptyCoach === 'function') stopCustEmptyCoach();
  document.getElementById('customer-card')?.classList.remove('customer-card--empty', 'customer-card--wait');
  document.getElementById('cust-empty').style.display='none';
  const waitPanel = document.getElementById('cust-empty-outbound-wait');
  if (waitPanel) {
    waitPanel.style.display = 'none';
    waitPanel.setAttribute('aria-hidden', 'true');
  }
  document.getElementById('cust-data').style.display='';
  showPrevCallInfo(c);
  showCampScript(c);
  const camp = campaigns.find(x=>x.id===c.campaign_id);
  const fc = typeof mbParseFieldConfig === 'function' ? mbParseFieldConfig(camp) : {};
  const show = (key, def=true) => (typeof mbFieldShown === 'function' ? mbFieldShown(fc, key, def) : def);
  const layout = typeof mbDialerLayoutFields === 'function' ? mbDialerLayoutFields(fc) : [];
  const head = layout.slice(0, 2);
  const headText = (field) => (field && typeof mbContactFieldText === 'function' ? (mbContactFieldText(c, field.key) || '—') : '');
  const titleText = headText(head[0]) || c.phone || '—';
  const subText = head[1] ? headText(head[1]) : '';
  const avEl = document.getElementById('cust-av');
  const avLetter = String(titleText || c.phone || '?').trim().charAt(0).toUpperCase();
  const avInner = avEl?.querySelector('.cust-av-inner');
  if (avInner) avInner.textContent = avLetter;
  else if (avEl) avEl.textContent = avLetter;
  document.getElementById('cust-name').textContent  = titleText;
  if (typeof mbSyncInboundStrip === 'function') mbSyncInboundStrip();
  document.getElementById('cust-phone').textContent = subText;
  document.getElementById('cust-attempt-badge').style.display = show('attempt') ? '' : 'none';
  document.getElementById('cust-attempt-badge').textContent = uqSay('dial.attempt', '{n}. arama', { n: c.attempt_count || 1 });
  mbPaintAttemptWarn(c);
  document.getElementById('cust-camp-badge').textContent  = camp?.name||'—';
  document.getElementById('cust-queue-badge').textContent = c.queues?.name||c.queue_name||'—';
  if (typeof mbPaintCardSource === 'function') mbPaintCardSource(c);
  const labelOf = (key, fallback) => (typeof mbFieldLabel === 'function' ? mbFieldLabel(fc, key, fallback) : fallback);
  const textOf = (key) => (typeof mbContactFieldText === 'function' ? mbContactFieldText(c, key) : '');
  const rosterText = typeof mbAddrRosterDisplay === 'function' ? mbAddrRosterDisplay(c.notes || '') : '';
  const visibleFields = layout.slice(2).map((field) => {
    let value = textOf(field.key);
    if (field.key === 'notes' && rosterText && typeof mbAddrStripRoster === 'function') value = mbAddrStripRoster(value);
    return {
      key: field.key,
      l: labelOf(field.key, field.label || field.key),
      v: value,
      mono: field.key === 'plz' || field.key === 'phone' || field.key === 'phone2',
    };
  });
  if (typeof mbMergedPhoneFields === 'function') {
    mbMergedPhoneFields(c, new Set(layout.map((field) => field.key))).forEach((field) => visibleFields.push(field));
  }
  const terminFields = dialerTerminFields(camp, c);
  const dialHint = typeof mbDialLine === 'function' ? mbDialLine(c) : '';
  const hintHtml = dialHint
    ? `<div class="cust-dial-next" style="grid-column:1/-1;font-size:12px;font-weight:700;color:var(--text);background:var(--bg-3);border:1px solid var(--border);border-radius:8px;padding:8px 10px;">${typeof _escHtml === 'function' ? _escHtml(dialHint) : dialHint}</div>`
    : '';
  const rosterHtml = rosterText
    ? `<div id="cust-addr-roster" class="cust-addr-roster">${_escHtml(rosterText)}</div>`
    : '';
  document.getElementById('cust-fields').innerHTML = rosterHtml + hintHtml + visibleFields.map(f=>{
    const canEditFields = typeof mbAgentCanEditFields !== 'function' || mbAgentCanEditFields(camp);
    const dialKey = (f.key === 'phone2' || f.call) && String(f.v || '').trim() ? f.key : '';
    const callTitle = dialKey === 'phone2'
      ? uqSay('dial.call2', '2. numarayı ara')
      : uqSay('dial.call3', '3. numarayı ara');
    const quickCallBtn = dialKey
      ? `<button type="button" onclick="callStoredPhone('${dialKey}')"
style="flex-shrink:0;background:var(--accent-soft);border:1px solid var(--accent);cursor:pointer;color:var(--accent-text);padding:4px 7px;border-radius:6px;transition:.15s;font-size:11px;font-weight:700;"
title="${typeof _escHtml === 'function' ? _escHtml(callTitle) : callTitle}"
onmouseover="this.style.background='var(--accent)';this.style.color='#fff'"
onmouseout="this.style.background='var(--accent-soft)';this.style.color='var(--accent-text)'">
<i class="ph ph-phone-call" style="font-size:12px;vertical-align:-1px;"></i>
</button>`
      : '';
    return `
<div class="cust-field" style="position:relative;background:var(--bg-3);border:1px solid var(--border);border-radius:8px;padding:8px 10px;">
<div class="cust-field-lbl" data-field-key="${_escHtml(f.key)}" style="font-size:10px;font-weight:700;color:var(--text-3);text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px;">${_escHtml(f.l)}</div>
<div style="display:flex;align-items:center;gap:6px;">
<div class="cust-field-val${f.mono?' mono':''}" id="cval-${f.key}"
style="flex:1;font-size:14px;font-weight:600;cursor:pointer;min-height:20px;"
onclick="copyToClipboard('${(f.v||'').replace(/'/g,"\\'")}','${tReplace('ctx.copied', { label: f.l }).replace(/'/g,"\\'")}')"
title="${_escHtml(t('ctx.copy.hint'))}">${f.v||'—'}</div>
${quickCallBtn}
${canEditFields ? `<button onclick="startFieldEdit('${f.key}','${f.l}',this)"
style="flex-shrink:0;background:transparent;border:none;cursor:pointer;color:var(--text-3);padding:2px;border-radius:4px;opacity:.6;transition:.15s;"
title="${_escHtml(t('cal.detail.edit'))}"
onmouseover="this.style.opacity='1';this.style.color='var(--accent-text)'"
onmouseout="this.style.opacity='.6';this.style.color='var(--text-3)'">
<i class="ph ph-pencil-simple" style="font-size:14px;"></i>
</button>` : ''}
</div>
</div>`;
  }).join('');
  const terminContainer = document.getElementById('termin-fields-section') || (() => {
    const el = document.createElement('div');
    el.id = 'termin-fields-section';
    el.style.cssText = 'margin-top:12px;padding-top:12px;border-top:2px dashed var(--accent);display:none;';
    document.getElementById('cust-fields')?.after(el);
    return el;
  })();
  // Default hidden — only show when slot selected
  if (!window._selectedBookingSlot) terminContainer.style.display = 'none';
  terminContainer.innerHTML = `
<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
<div style="font-size:10px;font-weight:800;color:var(--accent-text);text-transform:uppercase;letter-spacing:1px;display:flex;align-items:center;gap:5px;" class="termin-slot-hdr">
<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg> <span id="termin-slot-title">${_escHtml(typeof t === 'function' ? t('dial.termin_info') : 'Randevu Bilgileri')}</span>
</div>
<span id="termin-slot-badge" style="font-size:9px;color:var(--text-3);background:var(--bg-3);border:1px solid var(--border);border-radius:4px;padding:2px 6px;">${_escHtml(typeof t === 'function' ? t('dial.slot_none') : 'Slot seçilmedi')}</span>
</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
${terminFields.map(f => `
<div data-tf-key="${_escHtml(f.key)}" data-required="${f.required ? '1' : '0'}" style="background:var(--bg-3);border:1px solid ${f.required?'rgba(37,99,235,.3)':'var(--border)'};border-radius:8px;padding:7px 10px;">
<div style="font-size:10px;font-weight:700;color:${f.required?'var(--accent-text)':'var(--text-3)'};text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px;">
${_escHtml(f.l)}${f.required?'<span style="color:var(--red);margin-left:2px;">*</span>':''}
</div>
${f.type==='select'
? `<select id="tf2-${f.key}" class="form-input" style="font-size:12px;padding:2px 6px;height:26px;" onchange="updateTerminField('${f.key}',this.value)">
${(f.opts||['']).map(o=>{
  const value = o && typeof o === 'object' ? String(o.value ?? '') : String(o ?? '');
  const label = o && typeof o === 'object' ? String(o.label || o.value || '') : String(o ?? '');
  const alt = o && typeof o === 'object' ? String(o.alt || '') : '';
  const stored = String(f.v ?? '');
  const on = value === stored || label === stored || (alt && alt === stored);
  return `<option value="${_escHtml(value)}" ${on?'selected':''}>${_escHtml(label||f.placeholder||'…')}</option>`;
}).join('')}
</select>`
: f.type==='boolean'
? `<select id="tf2-${f.key}" class="form-input" style="font-size:12px;padding:2px 6px;height:26px;" onchange="updateTerminField('${f.key}',this.value)">
<option value="" ${!f.v?'selected':''}>…</option>
<option value="true" ${String(f.v)==='true'?'selected':''}>${typeof currentLang!=='undefined'&&currentLang==='de'?'Ja':'Evet'}</option>
<option value="false" ${String(f.v)==='false'?'selected':''}>${typeof currentLang!=='undefined'&&currentLang==='de'?'Nein':'Hayır'}</option>
</select>`
: `<input id="tf2-${f.key}" class="form-input" style="font-size:12px;padding:2px 6px;height:26px;" type="${f.type==='number'?'number':'text'}"
value="${_escHtml(f.v||'')}" placeholder="${_escHtml(f.placeholder||'')}"${f.type==='number'?` data-tf-min="${_escHtml(f.min??'')}" data-tf-max="${_escHtml(f.max??'')}"`:''}
oninput="updateTerminField('${f.key}',this.value);mbMarkTerminRange(this)">
${f.type==='number'?`<div data-tf-warn style="display:none;font-size:10px;color:var(--red);margin-top:3px;font-weight:700;"></div>`:''}`
}
</div>`).join('')}
</div>
<div id="tf2-customer-wrap" style="margin-top:8px;" hidden></div>
<div id="tf-note-row" style="margin-top:8px;">
<label id="tf-note-label" style="font-size:10px;font-weight:700;color:var(--text-3);text-transform:uppercase;letter-spacing:.4px;">${_escHtml(typeof t === 'function' ? t('dial.note_lbl') : 'Not')}</label>
<textarea id="tf2-note" class="form-input" rows="2" style="font-size:12px;resize:vertical;margin-top:3px;" placeholder="${_escHtml(typeof t === 'function' ? t('dial.note_ph') : 'Temsilci notu...')}" oninput="onDialerNoteInput(this.value,'tf2')">${_escHtml(c.notes || '')}</textarea>
</div>
<button id="termin-save-btn" onclick="saveTerminFromSection()" style="margin-top:8px;width:100%;padding:8px;background:linear-gradient(135deg,var(--accent),var(--accent-2,var(--accent)));color:#fff;border:none;border-radius:6px;font-size:12px;font-weight:800;cursor:pointer;">
${_escHtml(typeof t === 'function' ? t('dial.termin_save') : 'Randevuyu Kaydet')}
</button>`;
  if (typeof renderInlineTerminCustomerField === 'function') {
    renderInlineTerminCustomerField();
  }
  terminContainer.querySelectorAll('input[data-tf-min], input[data-tf-max]').forEach((el) => mbMarkTerminRange(el));
  const nameEl = document.getElementById('cust-name');
  if (nameEl) {
    const headKey = head[0]?.key;
    const canEditFields = typeof mbAgentCanEditFields !== 'function' || mbAgentCanEditFields(camp);
    if (headKey === 'name' && canEditFields) {
      nameEl.innerHTML = `<span>${_escHtml(titleText || '—')}</span><button onclick="startCustomerNameEdit(this)" style="margin-left:6px;background:transparent;border:none;cursor:pointer;color:var(--text-3);vertical-align:middle;" title="${_escHtml(t('ctx.name.edit'))}"><i class="ph ph-pencil-simple"></i></button>`;
    } else {
      nameEl.textContent = titleText || '—';
    }
    nameEl.dataset.headKey = headKey || '';
    const nameLabel = head[0] ? labelOf(head[0].key, head[0].label || t('ctx.f.name')) : t('ctx.f.name');
    nameEl.style.cursor = 'pointer';
    nameEl.title = t('ctx.copy');
    nameEl.onclick = (ev) => {
      if (ev.target.closest('button, input')) return;
      const text = (nameEl.querySelector('span')?.textContent || (nameEl.querySelector('input') ? '' : nameEl.textContent) || '').trim();
      if (!text || text === '—') return;
      copyToClipboard(text, tReplace('ctx.copied', { label: nameLabel }));
    };
  }
  const phoneEl = document.getElementById('cust-phone');
  if (phoneEl) {
    phoneEl.dataset.headKey = head[1]?.key || '';
    const subLabel = head[1] ? labelOf(head[1].key, head[1].label || '') : '';
    phoneEl.style.cursor = subText ? 'pointer' : 'default';
    phoneEl.title = subText ? t('ctx.copy') : '';
    phoneEl.onclick = subText ? () => copyToClipboard(phoneEl.textContent, tReplace('ctx.copied', { label: subLabel })) : null;
  }
  if (typeof dialerStatus === 'undefined' || dialerStatus !== 'wrapping') {
    if (typeof switchContactTab === 'function') switchContactTab('info');
  }
  if (window._qcReviewApptId && typeof mountQcReviewForm === 'function') mountQcReviewForm();
  else document.getElementById('qc-review-form')?.remove();
  if (typeof syncDialerBottomChrome === 'function') syncDialerBottomChrome();
  syncDialerNotes(c.notes || '', 'load');
  bindDialerNoteSync();
}

function mbRepaintCustLabels() {
  const c = (typeof currentContact !== 'undefined' && currentContact) || window._mbLastContact || null;
  if (!c) return;
  const camp = (typeof campaigns !== 'undefined' ? campaigns : []).find((x) => x.id === c.campaign_id);
  const fc = typeof mbParseFieldConfig === 'function' ? mbParseFieldConfig(camp) : {};
  document.querySelectorAll('#cust-fields .cust-field-lbl[data-field-key]').forEach((el) => {
    const key = el.getAttribute('data-field-key') || '';
    el.textContent = typeof mbFieldLabel === 'function' ? mbFieldLabel(fc, key, key) : key;
  });
  const rosterText = typeof mbAddrRosterDisplay === 'function' ? mbAddrRosterDisplay(c.notes || '') : '';
  let roster = document.getElementById('cust-addr-roster');
  const host = document.getElementById('cust-fields');
  if (rosterText && host) {
    if (!roster) {
      roster = document.createElement('div');
      roster.id = 'cust-addr-roster';
      roster.className = 'cust-addr-roster';
      host.prepend(roster);
    }
    roster.textContent = rosterText;
  } else if (roster) {
    roster.remove();
  }
  const say = (id, key, fallback) => {
    const el = document.getElementById(id);
    if (el && typeof t === 'function') el.textContent = t(key) || fallback;
  };
  say('termin-slot-title', 'dial.termin_info', 'Randevu Bilgileri');
  if (!window._selectedBookingSlot) say('termin-slot-badge', 'dial.slot_none', 'Slot seçilmedi');
  say('tf-note-label', 'dial.note_lbl', 'Not');
  say('termin-save-btn', 'dial.termin_save', 'Randevuyu Kaydet');
  const note = document.getElementById('tf2-note');
  if (note && typeof t === 'function') note.placeholder = t('dial.note_ph') || 'Temsilci notu...';
}

function mbTerminBound(raw) {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function mbMarkTerminRange(input) {
  if (!input) return;
  const min = mbTerminBound(input.getAttribute('data-tf-min'));
  const max = mbTerminBound(input.getAttribute('data-tf-max'));
  const warn = input.parentElement?.querySelector('[data-tf-warn]');
  const raw = String(input.value || '').trim().replace(',', '.');
  const n = raw === '' ? null : Number(raw);
  const bad = n != null && Number.isFinite(n) && ((min != null && n < min) || (max != null && n > max));
  input.style.borderColor = bad ? 'var(--red)' : '';
  input.style.boxShadow = bad ? '0 0 0 2px rgba(220,38,38,.15)' : '';
  if (!warn) return;
  if (!bad) {
    warn.style.display = 'none';
    warn.textContent = '';
    return;
  }
  let msg = '';
  if (min != null && max != null) msg = typeof tReplace === 'function' ? tReplace('camp.tf.range.both', { min, max }) : `${min}–${max} dışında`;
  else if (min != null) msg = typeof tReplace === 'function' ? tReplace('camp.tf.range.min', { n: min }) : `En az ${min}`;
  else msg = typeof tReplace === 'function' ? tReplace('camp.tf.range.max', { n: max }) : `En fazla ${max}`;
  warn.textContent = msg;
  warn.style.display = '';
}

function dialerTerminFields(camp, contact) {
  const defaults = [
    { key:'hausart', l:'Ev Tipi', type:'select', opts:['','Einfamilienhaus','Zweifamilienhaus','Reihenhaus','Doppelhaus','Mehrfamilienhaus'], required:true, enabled:true, placeholder:'' },
    { key:'baujahr', l:'Yapım Yılı', required:true, enabled:true, placeholder:'1998' },
    { key:'qm', l:'m²', type:'number', required:true, enabled:true, placeholder:'140' },
    { key:'heizung', l:'Isıtma', type:'select', opts:['','Gas','Öl','Pellet','WP','Fernwärme'], required:true, enabled:true, placeholder:'' },
    { key:'alter_der_heizung', l:'Isıtma Yaşı', required:true, enabled:true, placeholder:'15' },
    { key:'verbrauch_pro_jahr', l:'Tüketim/Yıl', enabled:true, required:true, placeholder:'18000' },
    { key:'personen', l:'Kişi Sayısı', type:'number', enabled:true, required:true, placeholder:'4' },
    { key:'interesse_an_pv', l:'PV İlgisi', type:'boolean', enabled:true, required:true, placeholder:'' },
  ];
  const saved = (typeof getCampSettings === 'function' ? getCampSettings(camp) : {}).termin_form || {};
  const source = Array.isArray(saved.fields) && saved.fields.length
    ? saved.fields
    : defaults.map((f) => ({ ...f, ...(saved[f.key] || {}), label: saved[f.key]?.label || f.l }));
  return source.map((f) => {
    const base = defaults.find((d) => d.key === f.key) || {};
    if (f.enabled === false) return null;
    const next = {
      key: f.key,
      l: typeof terminLangLabel === 'function' ? terminLangLabel({ ...base, ...f, label: f.label || f.l || base.l }) : (f.label || f.l || base.l || f.key),
      v: contact?.[f.key] || '',
      type: f.type || base.type || 'text',
      required: !!(f.required ?? base.required),
      placeholder: typeof terminShownPlaceholder === 'function' ? terminShownPlaceholder({ ...base, ...f }) : (f.placeholder ?? base.placeholder ?? ''),
      min: f.min ?? base.min ?? '',
      max: f.max ?? base.max ?? '',
    };
    if (next.type === 'select') {
      const raw = f.opts || (Array.isArray(base.opts) ? base.opts.slice(1).join(',') : '');
      const items = typeof terminOptItems === 'function' ? terminOptItems(raw, f.opts_de || '') : String(raw || '').split(',').map((s) => s.trim()).filter(Boolean).map((value) => ({ value, label: value }));
      next.opts = [{ value: '', label: '' }].concat(items);
    }
    return next;
  }).filter(Boolean);
}

let _noteSyncLock = false;
let _noteSaveTimer = 0;

function syncDialerNotes(note, source) {
  const text = String(note ?? '');
  if (_noteSyncLock) return;
  _noteSyncLock = true;
  try {
    const out = document.getElementById('outcome-note');
    const tf = document.getElementById('tf2-note');
    const top = document.getElementById('cval-notes');
    const editing = document.getElementById('cedit-notes');
    if (!window._qcReviewApptId && source !== 'outcome' && out && out.value !== text) out.value = text;
    if (source !== 'tf2' && tf && tf.value !== text) tf.value = text;
    if (source !== 'top' && editing && editing.value !== text) editing.value = text;
    if (source !== 'top' && top && top.style.display !== 'none') top.textContent = text.trim() ? text : '—';
    if (typeof currentContact !== 'undefined' && currentContact) currentContact.notes = text;
  } finally {
    _noteSyncLock = false;
  }
}

function onDialerNoteInput(value, source) {
  if (window._qcReviewApptId) return;
  if (String(value || '').trim()) {
    window._mbEmptyNoteOk = false;
    const hint = document.getElementById('outcome-note-hint');
    if (hint?.dataset.noteWarn === '1') {
      delete hint.dataset.noteWarn;
      hint.classList.remove('is-warn');
      const de = typeof currentLang !== 'undefined' && currentLang === 'de';
      hint.textContent = de ? (hint.getAttribute('data-de') || hint.textContent) : (hint.getAttribute('data-tr') || hint.textContent);
    }
  }
  syncDialerNotes(value, source);
  queueContactNoteSave(value);
}

function bindDialerNoteSync() {
  const out = document.getElementById('outcome-note');
  if (out && out.dataset.noteSync !== '1') {
    out.dataset.noteSync = '1';
    out.addEventListener('input', () => onDialerNoteInput(out.value, 'outcome'));
  }
}

function queueContactNoteSave(text) {
  const id = currentContact?.id;
  if (!id || typeof isValidUUID !== 'function' || !isValidUUID(id)) return;
  clearTimeout(_noteSaveTimer);
  _noteSaveTimer = setTimeout(() => {
    if (currentContact?.id !== id) return;
    sb(`contacts?id=eq.${id}`, {
      method: 'PATCH', prefer: 'return=minimal',
      body: JSON.stringify({ notes: text })
    }).catch(() => {});
  }, 400);
}

function markContactDirty() {
  const saveBtn = document.getElementById('cust-save-btn');
  if (saveBtn) saveBtn.style.display = '';
}

async function saveContactEdits() {
  if (!currentContact?.id) return;
  const updates = {};
  const fieldMap = {plz:'plz',city:'city',address:'address',phone2:'phone2',notes:'notes'};
  Object.entries(fieldMap).forEach(([key]) => {
    const el = document.getElementById('cedit-'+key);
    if (el) updates[key] = el.value.trim();
  });
  try {
    await sb(`contacts?id=eq.${currentContact.id}`,{
      method:'PATCH', prefer:'return=minimal',
      body: JSON.stringify(updates)
    });
    Object.assign(currentContact, updates);
    const saveBtn = document.getElementById('cust-save-btn');
    if (saveBtn) saveBtn.style.display = 'none';
    toast(t('ctx.saved') + ' ✓','ok');
  } catch(e) { toast(t('ui.error_prefix')+e.message,'err'); }
}

function clearCustomerCard() {
  if (typeof dialerStatus !== 'undefined' && dialerStatus === 'calling' && typeof mbManualRingingNow === 'function' && mbManualRingingNow()) {
    if (typeof showOutboundWait === 'function') showOutboundWait();
    return;
  }
  if (typeof dialerStatus !== 'undefined' && dialerStatus === 'wrapping' && !window._mbAllowClearWrap) return;
  window._mbAllowClearWrap = false;
  if (typeof hideOutboundWait === 'function') hideOutboundWait();
  document.getElementById('customer-card')?.classList.add('customer-card--empty');
  document.getElementById('customer-card')?.classList.remove('customer-card--has-bar');
  document.getElementById('cust-empty').style.display='';
  document.getElementById('cust-data').style.display='none';
  const dock = document.getElementById('outcome-dock');
  if (dock) dock.hidden = true;
  // Boş hubda currentContact kalırsa Ara / Sıraya al yanlışlıkla açılıyordu
  if (typeof dialerStatus !== 'undefined' && (dialerStatus === 'offline' || dialerStatus === 'ready' || dialerStatus === 'break' || dialerStatus === 'calling')) {
    if (typeof currentContact !== 'undefined') currentContact = null;
  }
  if (typeof showPrevCallInfo === 'function') showPrevCallInfo(null);
  if (typeof syncDialerBottomChrome === 'function') syncDialerBottomChrome();
  if (typeof mbPaintCardSource === 'function') mbPaintCardSource(null);
  if (typeof startCustEmptyCoach === 'function') startCustEmptyCoach();
}

function switchContactTab(tab) {
  ['info','map','history','file','outcome'].forEach(t => {
    const btn   = document.getElementById('ctab-'+t);
    const panel = document.getElementById('ctab-'+t+'-panel');
    if (btn) { btn.style.background=t===tab?'var(--text)':'transparent'; btn.style.color=t===tab?'var(--bg-2)':'var(--text-2)'; }
    if (panel) panel.style.display=t===tab?'':'none';
  });
  const dock = document.getElementById('outcome-dock');
  if (dock) dock.hidden = tab !== 'outcome';
  if (tab !== 'history') {
    document.querySelectorAll('#prev-call-info audio').forEach((aud) => { try { aud.pause(); } catch (e) {} });
    document.querySelectorAll('#prev-call-info .mb-rec-btn').forEach((btn) => { btn.textContent = '▶'; });
  }
  if (tab==='map' && currentContact) {
    showContactMap(currentContact.address, currentContact.plz, currentContact.city);
    if (typeof mbFitContactMap === 'function') mbFitContactMap();
  }
  if (tab==='history' && currentContact) loadContactHistory(currentContact.id);
  if (tab==='file' && currentContact) updateContactFileHint();
  if (tab==='outcome' && typeof paintDialerOutcomes === 'function') paintDialerOutcomes();
}

function _escHtml(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function startCustomerNameEdit(btnEl) {
  if (!currentContact?.id) return;
  const camp = (campaigns || []).find((c) => c.id === currentContact.campaign_id);
  if (typeof mbAgentCanEditFields === 'function' && !mbAgentCanEditFields(camp)) {
    toast(typeof t === 'function' ? t('camp.arama.edit.locked') : 'Bu kampanyada alanlar kilitli', 'warn');
    return;
  }
  const nameEl = document.getElementById('cust-name');
  if (!nameEl) return;
  const curFirst = currentContact.first_name || '';
  const curLast = currentContact.last_name || '';
  nameEl.innerHTML = `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
    <input id="cust-edit-first" class="form-input" style="max-width:140px;height:28px;padding:4px 8px;font-size:12px;" value="${_escHtml(curFirst)}" placeholder="${_escHtml(t('uq.field.first'))}">
    <input id="cust-edit-last" class="form-input" style="max-width:160px;height:28px;padding:4px 8px;font-size:12px;" value="${_escHtml(curLast)}" placeholder="${_escHtml(t('uq.field.last'))}">
    <button onclick="saveCustomerNameEdit()" style="background:transparent;border:none;color:var(--green);cursor:pointer;" title="${_escHtml(t('camp.fields.save'))}"><i class="ph ph-check"></i></button>
    <button onclick="showCustomerCard(currentContact)" style="background:transparent;border:none;color:var(--text-3);cursor:pointer;" title="${_escHtml(t('camp.queue.cancel'))}"><i class="ph ph-x"></i></button>
  </div>`;
  const pushName = () => {
    if (typeof qcSyncTwin !== 'function') return;
    const full = `${document.getElementById('cust-edit-first')?.value || ''} ${document.getElementById('cust-edit-last')?.value || ''}`.trim();
    qcSyncTwin('name', full, 'top', { domOnly: true });
  };
  nameEl.querySelector('#cust-edit-first')?.addEventListener('input', pushName);
  nameEl.querySelector('#cust-edit-last')?.addEventListener('input', pushName);
}

async function saveCustomerNameEdit() {
  if (!currentContact?.id) return;
  const first = document.getElementById('cust-edit-first')?.value?.trim() || '';
  const last = document.getElementById('cust-edit-last')?.value?.trim() || '';
  try {
    await sb(`contacts?id=eq.${currentContact.id}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ first_name: first, last_name: last })
    });
    currentContact.first_name = first;
    currentContact.last_name = last;
    if (typeof qcSyncTwin === 'function') qcSyncTwin('name', `${first} ${last}`.trim(), 'top');
    showCustomerCard(currentContact);
    toast(t('ctx.name.saved'), 'ok');
  } catch (e) {
    toast(t('ctx.name.err') + e.message, 'err');
  }
}

async function _getLatestAppointmentForContact(contactId) {
  if (!contactId) return null;
  try {
    const rows = await sb(`appointments?contact_id=eq.${contactId}&select=*&order=kayit_tarihi.desc&limit=1`);
    return rows?.[0] || null;
  } catch (e) {
    return null;
  }
}

async function updateContactFileHint() {
  const hint = document.getElementById('contact-file-hint');
  if (!hint || !currentContact?.id) return;
  const appt = await _getLatestAppointmentForContact(currentContact.id);
  if (!appt) {
    hint.textContent = t('ctx.file.none');
    return;
  }
  const bookedAt = appt.kayit_tarihi || appt.termin_tarih;
  hint.textContent = tReplace('ctx.file.last', { when: bookedAt ? new Date(bookedAt).toLocaleString('tr-TR') : '—', status: appt.durum || '—' });
}

function _apptWallDate(raw) {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('tr-TR');
}

function _apptWallTime(raw) {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}

async function _buildContactExportRows() {
  if (!currentContact) return [];
  const appt = await _getLatestAppointmentForContact(currentContact.id);
  return [{
    ad_soyad: `${currentContact.first_name || ''} ${currentContact.last_name || ''}`.trim() || '—',
    telefon: currentContact.phone || '—',
    plz: currentContact.plz || '—',
    sehir: currentContact.city || '—',
    adres: currentContact.address || '—',
    kampanya: campaigns.find((x) => x.id === currentContact.campaign_id)?.name || currentContact.campaign_id || '—',
    randevu_durum: appt?.durum || '—',
    randevu_tarih: _apptWallDate(appt?.termin_tarih),
    randevu_saat: _apptWallTime(appt?.termin_tarih),
    not: appt?.agent_notu || currentContact.notes || '—'
  }];
}

async function downloadContactAppointmentExcel() {
  const rows = await _buildContactExportRows();
  if (!rows.length || typeof XLSX === 'undefined') {
    toast(t('ctx.export.no_excel'), 'err');
    return;
  }
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Randevu');
  const slug = (rows[0].ad_soyad || 'musteri').replace(/[^\w]+/g, '_');
  XLSX.writeFile(wb, `randevu_${slug}.xlsx`);
}

async function downloadContactAppointmentPdf() {
  const rows = await _buildContactExportRows();
  if (!rows.length || !window.jspdf?.jsPDF) {
    toast(t('ctx.export.no_pdf'), 'err');
    return;
  }
  const r = rows[0];
  const doc = new window.jspdf.jsPDF();
  doc.setFontSize(14);
  doc.text(t('dial.termin_info'), 14, 16);
  doc.setFontSize(10);
  let y = 28;
  Object.entries(r).forEach(([k, v]) => {
    doc.text(`${k}: ${String(v || '—')}`, 14, y);
    y += 8;
  });
  const slug = (r.ad_soyad || 'musteri').replace(/[^\w]+/g, '_');
  doc.save(`randevu_${slug}.pdf`);
}

async function loadContactHistory(contactId) {
  if (!contactId) return;
  const el = document.getElementById('contact-history-list');
  if (!el) return;
  try {
    const logs = await sb(`call_logs?contact_id=eq.${contactId}&select=*&order=started_at.desc&limit=10`);
    if (!logs?.length) { el.innerHTML=`<div style="color:var(--text-3);padding:12px;text-align:center;">${_escHtml(t('ctx.hist.none'))}</div>`; return; }
    if (typeof mbWarmCampShown === 'function') await mbWarmCampShown((logs || []).map((l) => l.campaign_id));
    const outcomeLabel = (key, campId) => {
      if (typeof mbOutcomeShown === 'function') {
        const named = mbOutcomeShown(key, null, campId);
        if (named) return named;
      }
      if (typeof chOutcomeText === 'function') {
        const text = chOutcomeText(key);
        if (text && text !== '—') return text;
      }
      return key || '—';
    };
    el.innerHTML = logs.map(l=>`
<div style="padding:6px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
<div>
<div style="font-weight:700;font-size:11px;">${new Date(l.started_at).toLocaleString('tr-TR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</div>
${(() => { const nt = _stripSimCallMarker(l.notes); return nt ? '<div style="font-size:11px;color:var(--text-3);">' + _escHtml(nt) + '</div>' : ''; })()}
${_isFakeRecordingRow(l) ? _fakeRecordingMarkup(l, 'history') : ''}
</div>
<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:8px;background:var(--bg-3);">${_escHtml(outcomeLabel(l.outcome, l.campaign_id))}</span>
</div>`).join('');
  } catch(e) { el.innerHTML=`<div style="color:var(--text-3);padding:12px;text-align:center;">${_escHtml(t('ctx.hist.err'))}</div>`; }
}

function _logDurationSec(log) {
  return Math.max(0, Number(log?.duration_sec ?? log?.duration_seconds ?? 0) || 0);
}

const _SIM_CALL_MARKER = '__test_sim__';

function _stripSimCallMarker(notes) {
  return String(notes || '')
    .replace(new RegExp(`(?:^|\\n)\\s*${_SIM_CALL_MARKER}\\s*$`, 'i'), '')
    .trim();
}

function _isFakeRecordingRow(log) {
  const noRealRecording = !String(log?.recording_url || '').trim();
  if (!noRealRecording) return false;
  const notesRaw = String(log?.notes || '');
  const explicitTest =
    log?.is_test === true ||
    log?.is_inbound_test === true ||
    notesRaw.includes(_SIM_CALL_MARKER);
  if (explicitTest) return true;
  // Eski kayıtlar (işaretsiz): yalnızca test oturumunda, Telnyx kaydı yoksa
  if (typeof _testMode !== 'undefined' && _testMode) {
    const dur = _logDurationSec(log);
    const hasTelnyx = String(log?.telnyx_call_id || '').trim();
    if (dur >= 1 && dur <= 900 && !hasTelnyx) return true;
  }
  return false;
}

function _formatMMSS(totalSec) {
  const n = Math.max(0, Number(totalSec) || 0);
  const mm = Math.floor(n / 60);
  const ss = Math.floor(n % 60);
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

let _simRecTimer = null;
let _simRecState = { key: '', sec: 0, dur: 0 };

function _stopSimRec() {
  if (_simRecTimer) clearInterval(_simRecTimer);
  _simRecTimer = null;
  _simRecState = { key: '', sec: 0, dur: 0 };
  const all = document.querySelectorAll('.sim-rec-wrap');
  all.forEach((wrap) => {
    const btn = wrap.querySelector('.sim-rec-btn');
    const fill = wrap.querySelector('.sim-rec-fill');
    const time = wrap.querySelector('.sim-rec-time');
    const dur = Number(wrap.getAttribute('data-dur') || 0);
    if (btn) btn.textContent = '▶';
    if (fill) fill.style.width = '0%';
    if (time) time.textContent = `00:00 / ${_formatMMSS(dur)}`;
  });
}

function toggleFakeRecording(key, durSec) {
  const wrap = document.querySelector(`.sim-rec-wrap[data-key="${String(key).replace(/"/g, '\\"')}"]`);
  if (!wrap) return;
  const btn = wrap.querySelector('.sim-rec-btn');
  const fill = wrap.querySelector('.sim-rec-fill');
  const time = wrap.querySelector('.sim-rec-time');
  const dur = Math.max(1, Number(durSec) || 1);
  if (_simRecState.key === key && _simRecTimer) {
    _stopSimRec();
    return;
  }
  _stopSimRec();
  _simRecState = { key, sec: 0, dur };
  if (btn) btn.textContent = '⏸';
  _simRecTimer = setInterval(() => {
    _simRecState.sec += 1;
    const pct = Math.min(100, (_simRecState.sec / dur) * 100);
    if (fill) fill.style.width = `${pct}%`;
    if (time) time.textContent = `${_formatMMSS(_simRecState.sec)} / ${_formatMMSS(dur)}`;
    if (_simRecState.sec >= dur) _stopSimRec();
  }, 1000);
}

function mbDownloadTestTone(seconds) {
  const sr = 8000;
  const n = Math.max(1, Math.min(3, Number(seconds) || 1)) * sr;
  const data = n * 2;
  const buf = new ArrayBuffer(44 + data);
  const view = new DataView(buf);
  const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  write(0, 'RIFF');
  view.setUint32(4, 36 + data, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, data, true);
  for (let i = 0; i < n; i++) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.18;
    view.setInt16(44 + i * 2, sample * 32767, true);
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  link.download = 'test-kayit.wav';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

function mbRecMeta(log, contact) {
  const nested = contact || log?.contacts || {};
  const person = Array.isArray(nested) ? (nested[0] || {}) : nested;
  const name = `${person.first_name || ''} ${person.last_name || ''}`.trim()
    || `${person.vorname || ''} ${person.nachname || ''}`.trim()
    || String(log?.name || '').trim();
  const phone = log?.phone || person.phone || person.telefonnummer || '';
  return { name, phone, at: log?.started_at || '' };
}

function mbRecFileStamp(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const pick = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${pick('day')}${pick('month')}${pick('year')}${pick('hour')}${pick('minute')}`;
}

function mbRecFileName(meta, ext) {
  const name = String(meta?.name || '').replace(/[\s\u0000-\u001f\\/:*?"<>|]+/g, '');
  const phone = String(meta?.phone || '').replace(/\D/g, '');
  const stamp = meta?.at ? mbRecFileStamp(meta.at) : '';
  const base = `${name}${phone}${stamp}` || 'kayit';
  const kind = ext === 'webm' ? 'webm' : 'mp3';
  return `${base}.${kind}`;
}

let _mbRecSeq = 0;

function mbRecSay(key, fallback) {
  const msg = typeof t === 'function' ? t(key) : fallback;
  return !msg || msg === key ? fallback : msg;
}

function mbRecSides(wrap) {
  const on = (side) => !!wrap?.querySelector(`.mb-rec-side[data-side="${side}"]`)?.classList.contains('is-on');
  return { caller: on('caller'), answer: on('answer') };
}

function mbRecPcmWav(samples, sampleRate) {
  const n = samples.length;
  const data = n * 2;
  const buf = new ArrayBuffer(44 + data);
  const view = new DataView(buf);
  const write = (offset, text) => { for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i)); };
  write(0, 'RIFF');
  view.setUint32(4, 36 + data, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, data, true);
  for (let i = 0; i < n; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

function mbRecKindFromBuffer(buf) {
  if (!buf || buf.numberOfChannels < 2) return 'mono';
  const a = buf.getChannelData(0);
  const b = buf.getChannelData(1);
  const step = Math.max(1, Math.floor(a.length / 6000));
  let dot = 0;
  let ea = 0;
  let eb = 0;
  for (let i = 0; i < a.length; i += step) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    ea += x * x;
    eb += y * y;
  }
  if (ea < 1e-8 || eb < 1e-8) return 'split';
  const corr = dot / Math.sqrt(ea * eb);
  return corr > 0.92 ? 'mixed' : 'split';
}

async function mbRecInspect(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || !blob) return 'mono';
  const ctx = window._mbRecCtx || new Ctx();
  window._mbRecCtx = ctx;
  try {
    const copy = (await blob.arrayBuffer()).slice(0);
    const buf = await ctx.decodeAudioData(copy);
    return mbRecKindFromBuffer(buf);
  } catch (e) {
    return 'mono';
  }
}

async function mbRecSoloWav(blob, side) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || !blob) return null;
  const ctx = window._mbRecCtx || new Ctx();
  window._mbRecCtx = ctx;
  const copy = (await blob.arrayBuffer()).slice(0);
  const buf = await ctx.decodeAudioData(copy);
  const ch = side === 'answer' ? 1 : 0;
  if (buf.numberOfChannels <= ch) return null;
  return mbRecPcmWav(buf.getChannelData(ch), buf.sampleRate || 8000);
}

function mbApplyRecSides(aud) {
  const graph = aud?.__mbGraph;
  if (!graph) return;
  const sides = mbRecSides(aud.closest('.mb-rec'));
  graph.caller.gain.value = sides.caller ? 1 : 0;
  graph.answer.gain.value = sides.answer ? 1 : 0;
}

function mbWireRecGraph(aud) {
  if (aud.__mbGraph) return aud.__mbGraph;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ctx = window._mbRecCtx || new Ctx();
  window._mbRecCtx = ctx;
  const source = ctx.createMediaElementSource(aud);
  const split = ctx.createChannelSplitter(2);
  const caller = ctx.createGain();
  const answer = ctx.createGain();
  source.connect(split);
  split.connect(caller, 0);
  split.connect(answer, 1);
  caller.connect(ctx.destination);
  answer.connect(ctx.destination);
  aud.__mbGraph = { ctx, caller, answer };
  mbApplyRecSides(aud);
  return aud.__mbGraph;
}

async function mbRecLocalUrl(aud) {
  if (aud.__mbLocalUrl) return aud.__mbLocalUrl;
  const wrap = aud.closest('.mb-rec');
  let href = aud.getAttribute('src') || '';
  if (!href || mbRecUrlStale(href)) {
    const fresh = await mbRefreshRecUrl(wrap?.getAttribute('data-log') || '');
    if (fresh) {
      href = fresh;
      mbApplyRecUrl(aud, fresh);
    }
  }
  let blob = null;
  if (href) {
    try {
      const res = await fetch(href);
      if (res.ok) {
        const got = await res.blob();
        if (got.size > 400) blob = got;
      }
    } catch (e) {}
  }
  if (!blob) blob = await mbGrabRecBlob(wrap?.getAttribute('data-log') || '');
  if (!blob) return '';
  aud.__mbBlob = blob;
  aud.__mbLocalUrl = URL.createObjectURL(blob);
  aud.src = aud.__mbLocalUrl;
  try { aud.load(); } catch (e) {}
  return aud.__mbLocalUrl;
}

async function mbPrepareRec(aud) {
  if (aud.__mbReady) return true;
  if (aud.__mbPreparing) return aud.__mbPreparing;
  const job = mbPrepareRecJob(aud);
  aud.__mbPreparing = job;
  try { return await job; } finally { aud.__mbPreparing = null; }
}

async function mbPrepareRecJob(aud) {
  await mbRecLocalUrl(aud);
  aud.__mbKind = aud.__mbBlob ? await mbRecInspect(aud.__mbBlob) : 'mono';
  const wrap = aud.closest('.mb-rec');
  if (aud.__mbKind === 'split') {
    try { mbWireRecGraph(aud); } catch (e) { aud.__mbKind = 'mono'; }
  }
  if (aud.__mbKind !== 'split') {
    wrap?.querySelectorAll('.mb-rec-side').forEach((btn) => btn.classList.add('is-on'));
  } else {
    mbApplyRecSides(aud);
  }
  aud.__mbReady = true;
  return !!(aud.__mbLocalUrl || aud.src);
}

function mbToggleRecSide(btn) {
  const wrap = btn?.closest?.('.mb-rec');
  const aud = wrap?.querySelector('audio');
  if (!wrap || !aud) return;
  if (aud.__mbKind && aud.__mbKind !== 'split') {
    if (typeof toast === 'function') toast(mbRecSay('ch.rec.mixed', 'Bu kayıtta sesler ayrı değil'), 'warn');
    return;
  }
  btn.classList.toggle('is-on');
  mbApplyRecSides(aud);
}

function mbRecPlayerHtml(id, url, durSec, meta) {
  const safeId = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const uid = `r${++_mbRecSeq}`;
  const raw = String(url || '');
  const src = typeof statsEsc === 'function' ? statsEsc(raw) : raw.replace(/"/g, '&quot;');
  const dl = mbRecSay('ch.rec.download', 'Kaydı indir');
  const caller = mbRecSay('ch.rec.caller', 'Arayan');
  const answer = mbRecSay('ch.rec.answer', 'Cevaplayan');
  const esc = typeof statsEsc === 'function' ? statsEsc : (v) => String(v ?? '').replace(/"/g, '&quot;');
  const dur = Math.max(0, Number(durSec) || 0);
  const ext = /\.webm(\?|$)/i.test(raw) ? 'webm' : 'mp3';
  const file = mbRecFileName(meta || {}, ext);
  const fileAttr = esc(file);
  mbScheduleRecWarm();
  return `<span class="mb-rec" data-log="${safeId}" data-file="${fileAttr}" data-dur="${dur}" onclick="event.stopPropagation();"><span class="mb-rec-top"><audio id="aud-${uid}" src="${src}" preload="metadata"></audio><button type="button" class="mb-rec-btn" onclick="event.stopPropagation();mbToggleRec(this)">▶</button><button type="button" class="mb-rec-side is-on" data-side="caller" onclick="event.stopPropagation();mbToggleRecSide(this)">${esc(caller)}</button><button type="button" class="mb-rec-side is-on" data-side="answer" onclick="event.stopPropagation();mbToggleRecSide(this)">${esc(answer)}</button><span class="mb-rec-time">00:00 / ${_formatMMSS(dur)}</span><a class="ch-rec-dl" href="${src}" download="${fileAttr}" target="_blank" rel="noopener" onclick="mbOpenRec(event,this)"><i class="ph ph-download-simple"></i>${esc(dl)}</a></span><span class="mb-rec-bar" role="slider" aria-valuemin="0" aria-valuemax="${dur}" onpointerdown="mbSeekRec(event)"><span class="mb-rec-fill"></span></span></span>`;
}

function mbRecBox(el) {
  const wrap = el?.closest?.('.mb-rec');
  return {
    wrap,
    aud: wrap?.querySelector('audio') || null,
    btn: wrap?.querySelector('.mb-rec-btn') || null,
    logId: wrap?.getAttribute('data-log') || '',
    file: wrap?.getAttribute('data-file') || '',
  };
}

function mbRecUrlStale(src) {
  try {
    const u = new URL(String(src || ''), window.location.href);
    const signed = u.searchParams.has('X-Amz-Signature') || /amazonaws\.com$/i.test(u.hostname);
    if (!signed) return false;
    const exp = Number(u.searchParams.get('X-Amz-Expires') || 0);
    const stamp = String(u.searchParams.get('X-Amz-Date') || '');
    const m = stamp.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    if (!m || !exp) return true;
    const start = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    return Date.now() > start + Math.max(0, exp - 20) * 1000;
  } catch (e) {
    return false;
  }
}

const _mbRecFresh = new Map();

async function mbRefreshRecUrl(id) {
  const logId = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!logId || typeof sb !== 'function' || typeof mbTelnyxRecord !== 'function') return '';
  if (_mbRecFresh.has(logId)) return _mbRecFresh.get(logId);
  const job = (async () => {
    const rows = await sb(`call_logs?id=eq.${logId}&select=id,phone,started_at,recording_url`).catch(() => []);
    const row = rows?.[0];
    const phone = String(row?.phone || '').replace(/\D/g, '');
    if (phone.length < 6) return '';
    const body = await mbTelnyxRecord('recent', { phone, since: row.started_at || '' });
    const url = String(body?.url || '');
    if (!/^https:\/\//i.test(url)) return '';
    if (url !== String(row.recording_url || '')) {
      await sb(`call_logs?id=eq.${logId}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ recording_url: url }),
      }).catch(() => {});
    }
    return url;
  })();
  _mbRecFresh.set(logId, job);
  try { return await job; } finally { _mbRecFresh.delete(logId); }
}

function mbApplyRecUrl(aud, url) {
  if (!aud || !url) return;
  const link = aud.closest('.mb-rec')?.querySelector('a.ch-rec-dl');
  if (link) link.href = url;
  if ((aud.currentSrc || aud.src) !== url) aud.src = url;
}

function mbScheduleRecWarm() {
  clearTimeout(window._mbRecWarmTimer);
  window._mbRecWarmTimer = setTimeout(() => { void mbWarmVisibleRecs(); }, 40);
}

async function mbWarmVisibleRecs() {
  const audios = [...document.querySelectorAll('.mb-rec audio')];
  for (const aud of audios) {
    const src = aud.getAttribute('src') || '';
    if (!mbRecUrlStale(src)) continue;
    const fresh = await mbRefreshRecUrl(aud.closest('.mb-rec')?.getAttribute('data-log') || '');
    if (fresh && aud.paused) mbApplyRecUrl(aud, fresh);
  }
}

function mbSaveBlob(blob, filename) {
  const link = document.createElement('a');
  const href = URL.createObjectURL(blob);
  link.href = href;
  link.download = filename || 'kayit.mp3';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

async function mbGrabRecBlob(logId) {
  if (!logId || typeof SB_URL !== 'string' || !SB_URL || typeof mbAuthHeaders !== 'function') return null;
  try {
    const res = await fetch(`${SB_URL}/functions/v1/telnyx-record`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ action: 'grab', log_id: logId }),
    });
    if (!res.ok) return null;
    const type = String(res.headers.get('content-type') || '');
    if (type.includes('json') || type.includes('xml') || type.includes('html')) return null;
    const blob = await res.blob();
    return blob && blob.size > 400 ? blob : null;
  } catch (e) {
    return null;
  }
}

async function mbOpenRec(ev, el) {
  if (ev) { ev.preventDefault(); ev.stopPropagation(); }
  const box = mbRecBox(el);
  const aud = box.aud;
  let href = aud?.getAttribute('src') || aud?.src || '';
  if (!href || mbRecUrlStale(href)) {
    const fresh = await mbRefreshRecUrl(box.logId);
    if (fresh) {
      href = fresh;
      mbApplyRecUrl(aud, fresh);
    }
  }
  let name = box.file || 'kayit.mp3';
  const sides = mbRecSides(box.wrap);
  if (!sides.caller && !sides.answer) return;
  const save = (blob) => {
    const kind = String(blob?.type || '');
    if (kind.includes('webm')) name = name.replace(/\.\w+$/, '') + '.webm';
    else if (kind.includes('wav')) name = name.replace(/\.\w+$/, '') + '.wav';
    else if (kind.includes('mpeg') || kind.includes('mp3')) name = name.replace(/\.\w+$/, '') + '.mp3';
    mbSaveBlob(blob, name);
    if (typeof logAuditEvent === 'function') {
      void logAuditEvent('recording_download', 'call_log', box.logId || null, { file: name, sides });
    }
  };
  const saveSolo = async (blob) => {
    const solo = sides.caller !== sides.answer;
    if (!solo) { save(blob); return; }
    const kind = aud.__mbKind || await mbRecInspect(blob);
    aud.__mbKind = kind;
    if (kind !== 'split') {
      if (typeof toast === 'function') toast(mbRecSay('ch.rec.mixed', 'Bu kayıtta sesler ayrı değil'), 'warn');
      save(blob);
      return;
    }
    const wav = await mbRecSoloWav(blob, sides.caller ? 'caller' : 'answer');
    if (!wav) { save(blob); return; }
    const de = document.documentElement.lang === 'de';
    const tag = sides.caller ? (de ? 'anrufer' : 'arayan') : (de ? 'angerufener' : 'cevaplayan');
    name = name.replace(/\.\w+$/, '') + `-${tag}.wav`;
    mbSaveBlob(wav, name);
  };
  if (aud?.__mbBlob) { await saveSolo(aud.__mbBlob); return; }
  try {
    const res = await fetch(href);
    if (!res.ok) throw new Error('http');
    const blob = await res.blob();
    if (blob.size > 400) { await saveSolo(blob); return; }
  } catch (e) {}
  const grabbed = await mbGrabRecBlob(box.logId);
  if (grabbed) { await saveSolo(grabbed); return; }
  if (href) window.open(href, '_blank', 'noopener');
}

let _mbRecAudio = null;

function mbRecTotal(aud, wrap) {
  const known = Number(wrap?.getAttribute('data-dur') || 0);
  if (aud && Number.isFinite(aud.duration) && aud.duration > 0 && aud.duration !== Infinity) return aud.duration;
  return known;
}

function mbPaintRec(aud) {
  const wrap = aud?.closest?.('.mb-rec');
  if (!wrap) return;
  const time = wrap.querySelector('.mb-rec-time');
  const fill = wrap.querySelector('.mb-rec-fill');
  const total = mbRecTotal(aud, wrap);
  const cur = Math.max(0, Number(aud.currentTime) || 0);
  if (time) time.textContent = `${_formatMMSS(cur)} / ${_formatMMSS(total)}`;
  if (fill) fill.style.width = total > 0 ? `${Math.min(100, (cur / total) * 100)}%` : '0%';
}

document.addEventListener('loadedmetadata', (ev) => {
  const aud = ev.target;
  if (!aud || aud.tagName !== 'AUDIO' || !aud.closest?.('.mb-rec')) return;
  if (aud.currentTime > 0.2) return;
  mbPaintRec(aud);
}, true);

function mbSeekRec(ev) {
  if (ev) { ev.preventDefault(); ev.stopPropagation(); }
  const bar = ev?.currentTarget;
  const box = mbRecBox(bar);
  const aud = box.aud;
  const wrap = box.wrap;
  if (!aud || !bar) return;
  const place = (clientX) => {
    const total = mbRecTotal(aud, wrap);
    if (!(total > 0)) return;
    const rect = bar.getBoundingClientRect();
    const width = rect.width || 1;
    const pct = Math.min(1, Math.max(0, (clientX - rect.left) / width));
    try { aud.currentTime = pct * total; } catch (e) {}
    mbPaintRec(aud);
  };
  place(ev.clientX);
  const move = (e) => place(e.clientX);
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function mbToggleRec(el) {
  const box = mbRecBox(el);
  const aud = box.aud;
  const btn = box.btn;
  if (!aud) return;
  const paint = () => mbPaintRec(aud);
  if (_mbRecAudio && _mbRecAudio !== aud) {
    _mbRecAudio.pause();
    const otherBtn = _mbRecAudio.closest('.mb-rec')?.querySelector('.mb-rec-btn');
    if (otherBtn) otherBtn.textContent = '▶';
    try { _mbRecAudio.currentTime = 0; } catch (e) {}
    mbPaintRec(_mbRecAudio);
  }
  const arm = () => {
    if (btn) btn.textContent = '⏸';
    _mbRecAudio = aud;
    aud.ontimeupdate = paint;
    aud.onloadedmetadata = paint;
    aud.onended = () => {
      if (btn) btn.textContent = '▶';
      try { aud.currentTime = 0; } catch (e) {}
      paint();
      if (_mbRecAudio === aud) _mbRecAudio = null;
    };
  };
  const start = () => {
    arm();
    const played = aud.play();
    if (played && typeof played.catch === 'function') {
      played.catch(() => {
        if (btn) btn.textContent = '▶';
        if (_mbRecAudio === aud) _mbRecAudio = null;
      });
    }
  };
  const open = async () => {
    if (btn) btn.textContent = '…';
    const ok = await mbPrepareRec(aud);
    if (!ok) {
      if (btn) btn.textContent = '▶';
      return;
    }
    const graph = aud.__mbGraph;
    if (graph?.ctx?.state === 'suspended') {
      try { await graph.ctx.resume(); } catch (e) {}
    }
    if (aud.__mbKind && aud.__mbKind !== 'split') {
      const sides = mbRecSides(aud.closest('.mb-rec'));
      if (!sides.caller || !sides.answer) {
        if (typeof toast === 'function') toast(mbRecSay('ch.rec.mixed', 'Bu kayıtta sesler ayrı değil'), 'warn');
      }
    }
    start();
  };
  if (aud.paused) {
    void open();
    return;
  }
  aud.pause();
  if (btn) btn.textContent = '▶';
  if (_mbRecAudio === aud) _mbRecAudio = null;
}

function _fakeRecordingMarkup(log, scopeKey) {
  const dur = Math.max(8, _logDurationSec(log));
  const key = `${scopeKey}-${log?.id || log?.started_at || Math.random().toString(16).slice(2)}`;
  const dl = typeof t === 'function' ? t('ch.rec.download') : 'Kaydı indir';
  return `<div class="sim-rec-wrap" data-key="${_escHtml(key)}" data-dur="${dur}" style="margin-top:6px;">
<div style="display:flex;align-items:center;gap:6px;">
  <button type="button" class="sim-rec-btn" onclick="toggleFakeRecording('${key}',${dur})"
    style="border:1px solid var(--border);background:var(--bg-3);border-radius:6px;padding:2px 8px;cursor:pointer;">▶</button>
  <span class="sim-rec-time" style="font-size:11px;color:var(--text-2);font-family:var(--mono);">00:00 / ${_formatMMSS(dur)}</span>
  <button type="button" class="ch-rec-dl" onclick="event.stopPropagation();mbDownloadTestTone(${dur})">${_escHtml(dl)}</button>
  <span style="font-size:10px;color:var(--yellow);font-weight:700;">${typeof t === 'function' ? t('ch.test_rec') : 'TEST KAYIT'}</span>
</div>
<div style="height:4px;background:var(--bg-3);border-radius:999px;overflow:hidden;margin-top:4px;">
  <div class="sim-rec-fill" style="height:100%;width:0%;background:linear-gradient(90deg,var(--accent),var(--accent-2,var(--accent)));"></div>
</div>
</div>`;
}

function toggleAudio(logId) {
  const aud = document.getElementById('aud-'+logId) || document.getElementById('ch-aud-'+logId);
  const btn = document.querySelector(`button[onclick*="toggleAudio('${logId}')"]`);
  if (!aud) return;
  if (_currentAudio && _currentAudio !== aud) {
    _currentAudio.pause(); _currentAudio.currentTime = 0;
    if (_currentAudioBtn) _currentAudioBtn.textContent = '▶';
  }
  if (aud.paused) {
    aud.play();
    if (btn) btn.textContent = '⏸';
    _currentAudio = aud; _currentAudioBtn = btn;
    aud.ontimeupdate = () => {
      const pct = aud.duration ? (aud.currentTime/aud.duration*100).toFixed(0) : 0;
      if (btn) btn.title = `${pct}%`;
    };
    aud.onended = () => { if (btn) btn.textContent = '▶'; _currentAudio = null; };
  } else {
    aud.pause(); if (btn) btn.textContent = '▶'; _currentAudio = null;
  }
}

async function addToDnc(phone, contactId) {
  if (!phone) return;
  try {
    await sb(`contacts?phone=eq.${encodeURIComponent(phone)}`, {
      method: 'PATCH', prefer: 'return=minimal',
      body: JSON.stringify({status: 'dnc', locked_by: null})
    });
    if (typeof mbAddFirmDnc === 'function') {
      await mbAddFirmDnc(phone, {
        firmId: currentUser?.firm_id,
        source: 'outcome',
        note: '',
      });
    }
    await sb('call_logs', {method:'POST', prefer:'return=minimal',
      body: JSON.stringify({
        contact_id: contactId, agent_id: currentUser.id,
        campaign_id: selectedCampId, firm_id: currentUser.firm_id,
        phone, outcome: 'dnc',
        started_at: new Date().toISOString(), ended_at: new Date().toISOString()
      })
    });
    toast('🚫 ' + t('bl.dnc.added'), 'ok');
  } catch(e) { console.error('DNC error:', e); }
}

async function mbFindExistingPhonePlaces(phones, mode, campaignId) {
  const places = new Map();
  if (mode !== 'campaign' && mode !== 'system') return places;
  const unique = [...new Set((phones || []).map((p) => mbNormalizeDialPhone(p)).filter(Boolean))];
  const chunkSize = 40;
  const scope = mode === 'campaign' && campaignId ? `&campaign_id=eq.${campaignId}` : '';
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const list = chunk.map((p) => encodeURIComponent(p)).join(',');
    let rows = [];
    try {
      rows = await sb(`contacts?select=phone,campaign_id,campaigns(name)&phone=in.(${list})${scope}`) || [];
    } catch (e) {
      try { rows = await sb(`contacts?select=phone,campaign_id&phone=in.(${list})${scope}`) || []; } catch (_) { rows = []; }
    }
    rows.forEach((row) => {
      const n = mbNormalizeDialPhone(row.phone);
      if (!n) return;
      const embedded = row.campaigns && (row.campaigns.name || row.campaigns[0]?.name);
      const mem = (typeof campaigns !== 'undefined' ? campaigns : []).find((c) => String(c.id) === String(row.campaign_id));
      const place = { id: row.campaign_id || '', name: String(embedded || mem?.name || '').trim() };
      const prev = places.get(n);
      if (!prev) { places.set(n, place); return; }
      if (campaignId && String(place.id) === String(campaignId) && String(prev.id) !== String(campaignId)) places.set(n, place);
    });
  }
  return places;
}

async function mbFindExistingPhones(phones, mode, campaignId) {
  const places = await mbFindExistingPhonePlaces(phones, mode, campaignId);
  return new Set(places.keys());
}

async function mbFindPhonesWithStatuses(phones, statuses) {
  const found = new Map();
  const allowed = (statuses || []).filter((key) => UQ_OUTCOME_SKIP.some((row) => row.key === key));
  if (!allowed.length) return found;
  const unique = [...new Set((phones || []).map((p) => mbNormalizeDialPhone(p)).filter(Boolean))];
  const statusList = allowed.join(',');
  const chunkSize = 40;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const list = chunk.map((p) => encodeURIComponent(p)).join(',');
    const rows = await sb(`contacts?select=phone,status&phone=in.(${list})&status=in.(${statusList})`) || [];
    rows.forEach((row) => {
      const n = mbNormalizeDialPhone(row.phone);
      if (!n || found.has(n) || !allowed.includes(row.status)) return;
      found.set(n, row.status);
    });
  }
  return found;
}

async function deduplicateContacts(contacts, mode, campaignId) {
  const classified = mbClassifyLeadRows(contacts);
  const existing = await mbFindExistingPhones(classified.accepted.map((c) => c.phone), mode, campaignId);
  const filtered = classified.accepted.filter((c) => !existing.has(c.phone));
  return { filtered, dupCount: contacts.length - filtered.length, existingPhones: existing };
}

let _personTimer = 0;
let _personSeq = 0;
let _personWait = false;

function mbPersonSay(key, fallback) {
  const msg = typeof t === 'function' ? t(key) : fallback;
  return msg && msg !== key ? msg : fallback;
}

function mbPersonOwnOnly() {
  return String(currentUser?.role || '') === 'agent';
}

function mbPersonFirmId() {
  const fid = typeof getActiveFirmId === 'function' ? getActiveFirmId() : '';
  if (/^[0-9a-f-]{36}$/i.test(String(fid || ''))) return String(fid);
  if (typeof mbIsSuperAdmin === 'function' && mbIsSuperAdmin()) return '*';
  return '';
}

function mbPersonClose() {
  clearTimeout(_personTimer);
  _personWait = false;
  _personSeq += 1;
  const pop = document.getElementById('sb-person-pop');
  if (!pop) return;
  pop.hidden = true;
  pop.innerHTML = '';
  if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
}

function mbPersonPlace() {
  const input = document.getElementById('sb-nav-search');
  const pop = document.getElementById('sb-person-pop');
  const sb = document.getElementById('sidebar');
  if (!input || !pop || pop.hidden) return;
  if (sb?.classList.contains('collapsed') || input.offsetParent === null) {
    pop.hidden = true;
    return;
  }
  const r = input.getBoundingClientRect();
  const width = Math.max(160, Math.round(r.width));
  const left = Math.max(8, Math.min(Math.round(r.left), window.innerWidth - width - 8));
  pop.style.width = `${width}px`;
  pop.style.left = `${Math.round(left)}px`;
  const height = pop.offsetHeight || 160;
  const above = r.top - 6 - height;
  pop.style.top = `${Math.round(above >= 8 ? above : r.bottom + 6)}px`;
}

function mbPersonPaint(html) {
  const pop = document.getElementById('sb-person-pop');
  if (!pop) return;
  pop.hidden = false;
  pop.innerHTML = html;
  mbPersonMarkFirst();
  mbPersonPlace();
  if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
}

function mbPersonBusy() {
  const live = typeof _callLineIsLive === 'function' && _callLineIsLive();
  const hopper = typeof _hopper !== 'undefined' && _hopper.some((r) => r && (r.phase === 'dialing' || r.phase === 'ringing'));
  return live
    || dialerStatus === 'on_call'
    || dialerStatus === 'calling'
    || dialerStatus === 'wrapping'
    || !!_outboundDialPending
    || !!_telnyxCall
    || !!_fakeCallActive
    || hopper;
}

function mbPersonSearchInput(raw) {
  clearTimeout(_personTimer);
  _personWait = false;
  const q = String(raw || '').trim();
  if (!q) {
    if (document.activeElement?.id === 'sb-nav-search') mbPersonRecent();
    else {
      const pop = document.getElementById('sb-person-pop');
      if (pop) { pop.hidden = true; pop.innerHTML = ''; }
      _personSeq += 1;
    }
    if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
    return;
  }
  if (q.length < 2) {
    const pop = document.getElementById('sb-person-pop');
    if (pop) { pop.hidden = true; pop.innerHTML = ''; }
    _personSeq += 1;
    if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
    return;
  }
  if (mbPersonPageHit()) {
    document.querySelectorAll('#sb-person-pop .sb-person-row.is-on').forEach((row) => row.classList.remove('is-on'));
  }
  _personWait = true;
  _personTimer = setTimeout(() => { mbPersonRun(q); }, 280);
  if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
}

function mbPersonOutcomeLabel(key, camp, id) {
  if (typeof mbOutcomeShown === 'function') return mbOutcomeShown(key, camp, id);
  const raw = String(key || '');
  const k = raw === 'appointment_done' ? 'appointment' : raw;
  if (!k || k === 'pending' || k === 'new') return '';
  if (k === 'calling') return mbPersonSay('find.unfinal', 'Sonuçsuz');
  if (k === 'appointment') return mbPersonSay('camp.ops.appointment', 'Randevu');
  if (['no_answer', 'negative', 'callback', 'dnc', 'voicemail'].includes(k)) {
    return mbPersonSay(`camp.st.${k}`, k);
  }
  return '';
}

function mbPersonHtml(rows, mode) {
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const title = mode === 'recent'
    ? mbPersonSay('find.recent', 'Son görüşülenler')
    : mbPersonSay('find.people', 'Kişiler');
  const note = `<div class="sb-person-note">${esc(mbPersonSay('find.hint', 'Aramaz. Sadece kişinin kartını açar.'))}</div>`;
  const open = esc(mbPersonSay('find.open', 'Aç'));
  const dotLabel = esc(mbPersonSay('find.unfinal', 'Sonuçsuz'));
  const fid = mbPersonFirmId();
  const html = rows.map((r) => {
    const name = [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || '—';
    const campObj = (typeof campaigns !== 'undefined' ? (campaigns || []).find((c) => String(c.id) === String(r.campaign_id)) : null) || r.campaigns || null;
    const campRaw = typeof mbCampShown === 'function' ? mbCampShown(campObj, r.campaign_id) : (r.campaigns?.name || '');
    const camp = campRaw && campRaw !== '—' ? campRaw : '';
    let firm = '';
    if (fid === '*' && typeof _allFirms !== 'undefined') {
      firm = (_allFirms || []).find((f) => String(f.id) === String(r.firm_id))?.name || '';
    }
    const meta = [firm, r.city, r.phone].filter(Boolean).join(' · ');
    const outcomeKey = r._outcome || (r.status === 'calling' ? '' : r.status);
    const outcome = mbPersonOutcomeLabel(outcomeKey, campObj, r.campaign_id);
    const openDot = r._open || r.status === 'calling';
    const campHtml = camp ? `<span class="sb-person-camp">${esc(camp)}</span>` : '';
    const outHtml = outcome ? `<span class="sb-person-out">${esc(outcome)}</span>` : '';
    const dot = openDot ? `<i class="sb-person-dot" title="${dotLabel}" aria-label="${dotLabel}"></i>` : '';
    return `<button type="button" class="sb-person-row" data-person-id="${esc(r.id)}"><span class="sb-person-name">${dot}${esc(name)}</span>${campHtml}${outHtml}<span class="sb-person-meta">${esc(meta)}</span><span class="sb-person-open">${open}</span></button>`;
  }).join('');
  return `<div class="sb-person-label">${esc(title)}</div>${html}${note}`;
}

function mbPersonPageHit() {
  const q = String(document.getElementById('sb-nav-search')?.value || '').trim();
  if (!q) return false;
  return [...document.querySelectorAll('#sidebar .sb-item')].some((btn) => {
    return btn.style.display !== 'none' && !btn.classList.contains('is-nav-miss');
  });
}

function mbPersonMarkFirst() {
  const pop = document.getElementById('sb-person-pop');
  if (!pop) return;
  const rows = [...pop.querySelectorAll('.sb-person-row')];
  rows.forEach((row) => row.classList.remove('is-on'));
  if (!mbPersonPageHit() && rows[0]) rows[0].classList.add('is-on');
}

async function mbPersonRecent() {
  const q = String(document.getElementById('sb-nav-search')?.value || '').trim();
  if (q) return;
  const seq = ++_personSeq;
  _personWait = true;
  const fid = mbPersonFirmId();
  if (!fid) {
    _personWait = false;
    mbPersonClose();
    return;
  }
  const own = mbPersonOwnOnly();
  const uid = String(currentUser?.id || '');
  let path = 'call_logs?select=contact_id,outcome,started_at,contacts(id,first_name,last_name,phone,city,firm_id,campaign_id,status,campaigns(name))&contact_id=not.is.null&order=started_at.desc&limit=30';
  if (own && /^[0-9a-f-]{36}$/i.test(uid)) path += `&agent_id=eq.${uid}`;
  if (fid !== '*') path += `&firm_id=eq.${fid}`;
  let logs = [];
  try {
    const got = await sb(path);
    logs = Array.isArray(got) ? got : [];
  } catch (e) {
    logs = [];
  }
  _personWait = false;
  if (seq !== _personSeq) return;
  if (String(document.getElementById('sb-nav-search')?.value || '').trim()) return;
  const rows = [];
  const seen = new Set();
  logs.forEach((log) => {
    const c = log?.contacts || {};
    const id = c.id || log.contact_id;
    if (!id || seen.has(id)) return;
    seen.add(id);
    rows.push({
      id,
      first_name: c.first_name,
      last_name: c.last_name,
      phone: c.phone,
      city: c.city,
      firm_id: c.firm_id,
      campaign_id: c.campaign_id,
      campaigns: c.campaigns,
      status: c.status,
      _outcome: log.outcome,
      _open: c.status === 'calling',
    });
  });
  if (!rows.length) {
    const pop = document.getElementById('sb-person-pop');
    if (pop) { pop.hidden = true; pop.innerHTML = ''; }
    if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
    return;
  }
  if (typeof mbWarmCampShown === 'function') await mbWarmCampShown(rows.map((row) => row.campaign_id));
  if (seq !== _personSeq) return;
  mbPersonPaint(mbPersonHtml(rows.slice(0, 8), 'recent'));
}

async function mbPersonRun(raw) {
  const q = String(raw || '').trim();
  const inputNow = String(document.getElementById('sb-nav-search')?.value || '').trim();
  if (q.length < 2 || q !== inputNow) {
    _personWait = false;
    if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
    return;
  }
  const seq = ++_personSeq;
  const fid = mbPersonFirmId();
  const own = mbPersonOwnOnly();
  const uid = String(currentUser?.id || '');
  const clean = q.replace(/[%*,()\\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!fid || clean.length < 2) {
    _personWait = false;
    mbPersonClose();
    return;
  }
  const star = `*${encodeURIComponent(clean)}*`;
  const parts = ['first_name', 'last_name', 'phone', 'phone2', 'city'].map((f) => `${f}.ilike.${star}`);
  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 3 && digits !== clean) {
    const dstar = `*${encodeURIComponent(digits)}*`;
    parts.push(`phone.ilike.${dstar}`, `phone2.ilike.${dstar}`);
  }
  const firmQ = fid === '*' ? '' : `firm_id=eq.${fid}&`;
  const ownQ = own && /^[0-9a-f-]{36}$/i.test(uid)
    ? `call_logs.agent_id=eq.${uid}&`
    : '';
  const ownSel = ownQ ? ',call_logs!inner(agent_id)' : '';
  let rows = [];
  try {
    const got = await sb(`contacts?${firmQ}${ownQ}or=(${parts.join(',')})&select=id,first_name,last_name,phone,city,firm_id,campaign_id,status,campaigns(name)${ownSel}&limit=${ownQ ? 24 : 8}`);
    rows = Array.isArray(got) ? got : [];
  } catch (e) {
    rows = [];
  }
  const seenIds = new Set();
  rows = rows.filter((r) => {
    const id = String(r?.id || '');
    if (!id || seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  }).slice(0, 8);
  _personWait = false;
  if (seq !== _personSeq) return;
  if (!rows.length) {
    const pop = document.getElementById('sb-person-pop');
    if (pop) { pop.hidden = true; pop.innerHTML = ''; }
    if (typeof mbNavRefreshEmpty === 'function') mbNavRefreshEmpty();
    return;
  }
  if (typeof mbWarmCampShown === 'function') await mbWarmCampShown(rows.map((row) => row.campaign_id));
  if (seq !== _personSeq) return;
  mbPersonPaint(mbPersonHtml(rows, 'search'));
}

async function mbOpenPerson(id) {
  const pid = String(id || '');
  if (!/^[0-9a-f-]{36}$/i.test(pid)) return;
  if (mbPersonBusy()) {
    toast(mbPersonSay('dial.preview_busy', 'Süren arama var. Önce onu bitir.'), 'err', 2400);
    return;
  }
  mbPersonClose();
  if (mbPersonOwnOnly()) {
    const seen = await sb(`call_logs?agent_id=eq.${currentUser.id}&contact_id=eq.${pid}&select=id&limit=1`).catch(() => []);
    if (!Array.isArray(seen) || !seen.length) {
      toast(mbPersonSay('find.own', 'Bu kişiyle görüşmen yok'), 'warn', 2200);
      return;
    }
  }
  let contact = null;
  try {
    const found = await sb(`contacts?id=eq.${pid}&select=*,queues(name,status)&limit=1`);
    contact = Array.isArray(found) ? found[0] : null;
  } catch (e) {
    contact = null;
  }
  if (!contact) return;
  if (mbPersonBusy()) {
    toast(mbPersonSay('dial.preview_busy', 'Süren arama var. Önce onu bitir.'), 'err', 2400);
    return;
  }
  window._mbDialerPreview = true;
  currentContact = contact;
  const onDialer = document.getElementById('page-dialer')?.classList.contains('active');
  if (!onDialer && typeof navigate === 'function') navigate('dialer');
  if (typeof showCustomerCard === 'function') showCustomerCard(contact);
  if (typeof switchContactTab === 'function') switchContactTab('info');
  if (typeof forceDialerPreCallBar === 'function') forceDialerPreCallBar();
  if (typeof mbClearNavSearch === 'function') mbClearNavSearch();
  toast(mbPersonSay('dial.wv_opened', 'Kişi kartı açıldı. Aramak için Ara’ya bas.'), 'ok', 2400);
}

document.addEventListener('click', (e) => {
  const pop = document.getElementById('sb-person-pop');
  const input = document.getElementById('sb-nav-search');
  if (!pop || pop.hidden) return;
  if (pop.contains(e.target) || input?.contains(e.target)) return;
  mbPersonClose();
});
document.getElementById('sb-person-pop')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-person-id]');
  if (!btn) return;
  e.preventDefault();
  mbOpenPerson(btn.getAttribute('data-person-id'));
});
document.getElementById('sb-person-pop')?.addEventListener('mouseover', (e) => {
  const btn = e.target.closest('.sb-person-row');
  const pop = document.getElementById('sb-person-pop');
  if (!btn || !pop) return;
  pop.querySelectorAll('.sb-person-row').forEach((row) => row.classList.toggle('is-on', row === btn));
});
window.addEventListener('resize', () => { if (typeof mbPersonPlace === 'function') mbPersonPlace(); });
