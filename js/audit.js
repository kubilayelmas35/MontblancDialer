async function logAuditEvent(eventType, entityType, entityId, payload) {
  try {
    if (!currentUser?.id) return;
    const firmId = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser.firm_id || null;
    await sb('audit_events', {
      method: 'POST',
      prefer: 'return=minimal',
      body: JSON.stringify({
        firm_id: firmId,
        actor_id: currentUser.id,
        actor_role: currentUser.role || null,
        event_type: eventType,
        entity_type: entityType,
        entity_id: entityId || null,
        payload: payload || {}
      })
    });
  } catch (e) {
    console.warn('audit event yazılamadı', e?.message || e);
  }
}

const AUDIT_EVENT_LABELS = {
  user_created: ['Kullanıcı oluşturuldu', 'Benutzer erstellt'],
  user_updated: ['Kullanıcı güncellendi', 'Benutzer aktualisiert'],
  user_deleted: ['Kullanıcı silindi', 'Benutzer gelöscht'],
  user_password_reset: ['Şifre sıfırlandı', 'Passwort zurückgesetzt'],
  job_post_created: ['İş ilanı oluşturuldu', 'Jobangebot erstellt'],
  job_permissions_updated: ['İş pazarı izinleri güncellendi', 'Jobmarkt-Rechte aktualisiert'],
  field_settings_updated: ['Saha ayarları güncellendi', 'Außendienst-Einstellungen aktualisiert'],
  feature_flags_updated: ['Özellik ayarları güncellendi', 'Funktionen aktualisiert'],
  recording_download: ['Kayıt indirildi', 'Aufnahme heruntergeladen'],
  radius_tour_notify: ['Tur bildirimi gönderildi', 'Tour-Benachrichtigung gesendet'],
  radius_tour_nearby: ['Yakındakiler kuyruğa alındı', 'Umgebung in Warteschlange'],
  radius_tour_revert: ['Tur kuyruğu geri alındı', 'Tour-Warteschlange zurückgesetzt'],
};

function auditEventLabel(type) {
  const pair = AUDIT_EVENT_LABELS[type];
  if (!pair) return String(type || '—');
  return (typeof currentLang !== 'undefined' && currentLang === 'de') ? pair[1] : pair[0];
}

async function loadAuditEventsPage() {
  const card = document.getElementById('audit-log-card');
  const list = document.getElementById('audit-log-list');
  if (!card || !list) return;
  const canView = mbIsFirmAdmin();
  card.style.display = canView ? '' : 'none';
  if (!canView) return;
  const fid = (typeof getActiveFirmId === 'function' ? getActiveFirmId() : null) || currentUser?.firm_id || '';
  const filter = String(document.getElementById('audit-log-filter')?.value || '').trim();
  let query = `audit_events?order=created_at.desc&limit=60`;
  if (!mbIsSuperAdmin() && fid) query += `&firm_id=eq.${fid}`;
  if (filter) query += `&event_type=ilike.*${encodeURIComponent(filter)}*`;
  const rows = await sb(query).catch(() => []);
  if (!rows?.length) {
    list.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:8px;">${t('ui.no_records')}</div>`;
    return;
  }
  list.innerHTML = rows.map((r) => `<div style="padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--bg-3);">
<div style="display:flex;justify-content:space-between;gap:8px;">
<div style="font-size:12px;font-weight:700;" title="${_uiEsc(r.event_type || '')}">${_uiEsc(auditEventLabel(r.event_type))}</div>
<div style="font-size:10px;color:var(--text-3);">${new Date(r.created_at).toLocaleString(typeof mbLocale === 'function' ? mbLocale() : 'tr-TR')}</div>
</div>
<div style="font-size:11px;color:var(--text-2);margin-top:3px;">${_uiEsc(r.entity_type || '-')} · ${_uiEsc(r.entity_id || '-')}</div>
</div>`).join('');
}
