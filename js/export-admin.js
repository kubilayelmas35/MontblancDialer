// ─────────────────────────────────────────────
// Dışa aktarım — admin (CSV / Excel)
// ─────────────────────────────────────────────

function isExportAdmin() {
  return mbIsFirmAdmin();
}

function updateCallHistoryExportVisibility() {
  const el = document.getElementById('ch-export-btns');
  const hint = document.getElementById('ch-export-hint');
  const ok = isExportAdmin();
  if (el) el.style.display = ok ? 'flex' : 'none';
  if (hint) hint.style.display = ok ? 'block' : 'none';
}

function _escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function _downloadCsvUtf8(filename, lineStrings) {
  const body = lineStrings.join('\r\n');
  const bom = '\ufeff';
  const blob = new Blob([bom + body], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function _statsTableToAoA() {
  const table = document.querySelector('#page-stats table');
  if (!table) return null;
  const header = [...table.querySelectorAll('thead th')].map((th) => String(th.dataset.label || th.textContent || '').trim());
  const aoa = [header];
  table.querySelectorAll('tbody tr').forEach((tr) => {
    const tds = tr.querySelectorAll('td');
    if (!tds.length) return;
    aoa.push(Array.from(tds).map((td) => td.textContent.trim()));
  });
  return aoa;
}

function exportStatsCsv() {
  const aoa = _statsTableToAoA();
  if (!aoa || aoa.length < 2) {
    toast(t('ui.no_rows_export'), 'warn');
    return;
  }
  const lines = aoa.map((row) => row.map(_escapeCsvCell).join(','));
  _downloadCsvUtf8(`istatistik_${new Date().toISOString().slice(0, 10)}.csv`, lines);
  toast(t('ui.csv_downloaded'), 'ok');
}

function exportStatsXlsx() {
  if (typeof XLSX === 'undefined') {
    toast(t('ui.excel_lib_missing'), 'err');
    return;
  }
  const aoa = _statsTableToAoA();
  if (!aoa || aoa.length < 2) {
    toast(t('ui.no_rows_export'), 'warn');
    return;
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Istatistik');
  XLSX.writeFile(wb, `istatistik_${new Date().toISOString().slice(0, 10)}.xlsx`);
  toast(t('ui.excel_downloaded'), 'ok');
}

function _chOutcomeLabel(o) {
  const tr = {
    appointment: 'Randevu',
    appointment_done: 'Randevu',
    negative: 'Olumsuz',
    callback: 'Geri Ara',
    voicemail: 'Telesekreter',
    no_answer: 'Cevap Yok',
    dnc: 'Kara Liste',
  };
  const de = {
    appointment: 'Termin',
    appointment_done: 'Termin',
    negative: 'Negativ',
    callback: 'Rückruf',
    voicemail: 'Mailbox',
    no_answer: 'Keine Antwort',
    dnc: 'DNC',
  };
  const m = currentLang === 'de' ? de : tr;
  return m[o] || o || '';
}

function _buildCallHistoryQueryForExport() {
  const ff = getFirmFilter('&');
  const search = document.getElementById('ch-search')?.value?.toLowerCase() || '';
  const outcome = document.getElementById('ch-outcome')?.value || '';
  const agentFilter = document.getElementById('ch-agent-f')?.value || '';
  const today = typeof chToday === 'function' ? chToday() : (typeof mbBusinessToday === 'function' ? mbBusinessToday() : new Date().toISOString().split('T')[0]);
  const dateFrom = document.getElementById('ch-date-from')?.value || today;
  const dateTo = document.getElementById('ch-date-to')?.value || today;
  const gte = typeof chDayBound === 'function' ? chDayBound(dateFrom, false) : `${dateFrom}T00:00:00`;
  const lte = typeof chDayBound === 'function' ? chDayBound(dateTo, true) : `${dateTo}T23:59:59`;
  let query = `call_logs?select=*,users(id,name,role),campaigns(name,telnyx_did),contacts(first_name,last_name,phone)${ff}&order=started_at.desc`;
  query += `&started_at=gte.${gte}`;
  query += `&started_at=lte.${lte}`;
  const camp = document.getElementById('ch-camp-f')?.value || '';
  if (outcome) query += outcome === 'appointment' ? `&outcome=in.(appointment,appointment_done)` : `&outcome=eq.${encodeURIComponent(outcome)}`;
  if (agentFilter) query += `&agent_id=eq.${agentFilter}`;
  if (camp) query += `&campaign_id=eq.${camp}`;
  return { query, search };
}

async function _fetchCallHistoryExportRows() {
  const { query, search } = _buildCallHistoryQueryForExport();
  let logs = (await mbFetchAll(query).catch(() => [])) || [];
  const dir = document.getElementById('ch-dir')?.value || '';
  logs = logs.filter((l) => {
    if (dir === 'in' && l.work_type !== 'inbound') return false;
    if (dir === 'out' && l.work_type === 'inbound') return false;
    if (!search) return true;
    const name = `${l.contacts?.first_name || ''} ${l.contacts?.last_name || ''}`.toLowerCase();
    const phone = l.phone || l.contacts?.phone || '';
    const agent = l.users?.name?.toLowerCase() || '';
    const note = String(l.notes || '').toLowerCase();
    return name.includes(search) || String(phone).includes(search) || agent.includes(search) || note.includes(search);
  });
  const map = typeof statsOutcomeLabels === 'function' ? await statsOutcomeLabels(logs.map((l) => l.campaign_id)) : {};
  logs.forEach((l) => {
    l._ocLabel = typeof chOutcomeText === 'function' ? chOutcomeText(l.outcome, map) : _chOutcomeLabel(l.outcome);
  });
  return logs;
}

function _chWall(iso) {
  if (!iso) return '';
  if (typeof mbFormatWall === 'function') {
    return mbFormatWall(iso, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  return new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Berlin' });
}

function _logToExportRow(l) {
  const dt = _chWall(l.started_at);
  const name = `${l.contacts?.first_name || ''} ${l.contacts?.last_name || ''}`.trim() || '—';
  const phone = l.phone || l.contacts?.phone || '—';
  const agent = typeof mbOperatorName === 'function'
    ? mbOperatorName(l)
    : (l.operator_name || l.users?.name || '—');
  const agentOut = (typeof mbIsAiOperator === 'function' && mbIsAiOperator(l)) ? `YZ · ${agent}` : agent;
  const camp = l.campaigns?.name || '—';
  const durSec = l.duration_sec != null ? l.duration_sec : '';
  const durStr =
    l.duration_sec != null ? `${Math.floor(l.duration_sec / 60)}:${String(l.duration_sec % 60).padStart(2, '0')}` : '';
  const oc = l._ocLabel || _chOutcomeLabel(l.outcome);
  const notes = (l.notes || '').replace(/__test_sim__/g, ' ').replace(/\s+/g, ' ').trim();
  const cb = _chWall(l.callback_at);
  const rec = l.recording_url || '';
  const answer = _chWall(l.answered_at || (Number(l.duration_sec) > 0 ? l.started_at : ''));
  const end = _chWall(l.ended_at);
  const caller = l.caller_number || l.campaigns?.telnyx_did || '';
  const work = typeof chWorkText === 'function' ? chWorkText(l.work_type) : (l.work_type || '');
  const who = typeof chWhoText === 'function' ? chWhoText(l.hangup_by) : (l.hangup_by || '');
  const cost = l.cost_usd != null && Number(l.cost_usd) > 0 ? l.cost_usd : '';
  return [dt, answer, end, name, phone, caller, agentOut, camp, work, durStr, durSec, cost, oc, who, notes, cb, rec];
}

async function exportCallHistoryCsv() {
  if (!isExportAdmin()) return;
  try {
    const logs = await _fetchCallHistoryExportRows();
    if (!logs.length) {
      toast(t('ui.no_row_short'), 'warn');
      return;
    }
    const head = [
      'Arama',
      'Cevaplama',
      'Kapatma',
      'Müşteri',
      'Telefon',
      'Arayan',
      'Operatör',
      'Kuyruk',
      'Çalışma tipi',
      'Süre',
      'Süre_sn',
      'Ücret',
      'Sonuç',
      'Sonlandıran',
      'Açıklama',
      'Geri arama',
      'Kayıt URL',
    ];
    const lines = [head.map(_escapeCsvCell).join(',')];
    for (const l of logs) {
      lines.push(_logToExportRow(l).map(_escapeCsvCell).join(','));
    }
    const d0 = document.getElementById('ch-date-from')?.value || '';
    const d1 = document.getElementById('ch-date-to')?.value || '';
    _downloadCsvUtf8(`cagri_gecmisi_${d0}_${d1}.csv`, lines);
    toast(t('ui.csv_downloaded'), 'ok');
  } catch (e) {
    toast('Hata: ' + e.message, 'err');
  }
}

async function exportCallHistoryXlsx() {
  if (!isExportAdmin()) return;
  if (typeof XLSX === 'undefined') {
    toast(t('ui.excel_lib_missing'), 'err');
    return;
  }
  try {
    const logs = await _fetchCallHistoryExportRows();
    if (!logs.length) {
      toast(t('ui.no_row_short'), 'warn');
      return;
    }
    const head = [
      'Arama',
      'Cevaplama',
      'Kapatma',
      'Müşteri',
      'Telefon',
      'Arayan',
      'Operatör',
      'Kuyruk',
      'Çalışma tipi',
      'Süre',
      'Süre_sn',
      'Ücret',
      'Sonuç',
      'Sonlandıran',
      'Açıklama',
      'Geri arama',
      'Kayıt URL',
    ];
    const aoa = [head];
    for (const l of logs) aoa.push(_logToExportRow(l));
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cagrilar');
    const d0 = document.getElementById('ch-date-from')?.value || '';
    const d1 = document.getElementById('ch-date-to')?.value || '';
    XLSX.writeFile(wb, `cagri_gecmisi_${d0}_${d1}.xlsx`);
    toast(t('ui.excel_downloaded'), 'ok');
  } catch (e) {
    toast('Hata: ' + e.message, 'err');
  }
}
