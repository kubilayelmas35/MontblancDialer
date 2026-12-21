async function loadJobMarketQcQueue() {
  const list = document.getElementById('qc-job-market-queue');
  if (!list) return;
  const card = document.getElementById('qc-job-queue-card');
  const canQc = ['qc', 'admin', 'firm_admin', 'super_admin'].includes(currentUser?.role || '');
  if (!canQc) {
    if (card) card.style.display = 'none';
    return;
  }
  if (String(currentUser?.role || '') === 'qc' && currentUser?.firm_id) {
    const firms = await sb(`firms?id=eq.${currentUser.firm_id}&select=settings:settings_public`).catch(() => []);
    const see = firms?.[0]?.settings?.qc_job_see || {};
    if (see[currentUser.id] === false) {
      if (card) card.style.display = 'none';
      return;
    }
  }
  if (card) card.style.display = '';
  const fid = getActiveFirmId() || currentUser?.firm_id;
  const rows = await sb(`job_submissions?status=in.(qc_pending,submitted)&select=id,job_post_id,worker_firm_id,worker_user_id,submission_type,payload,created_at,job_posts(id,title,requester_firm_id,budget,unit_price,quantity,currency)&order=created_at.asc&limit=120`).catch(() => []);
  const filtered = (rows || []).filter((r) => !fid || r?.job_posts?.requester_firm_id === fid || mbIsSuperAdmin());
  if (!filtered.length) {
    list.innerHTML = `<div style="font-size:12px;color:var(--text-3);padding:8px;">${t('jm.qc.empty')}</div>`;
    return;
  }
  list.innerHTML = filtered.map((r) => `<div style="padding:10px;background:var(--bg-3);border-radius:8px;">
<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
<div>
<div style="font-size:12px;font-weight:800;">${typeof _jmEsc === 'function' ? _jmEsc(r.job_posts?.title || t('jm.qc.job')) : (r.job_posts?.title || t('jm.qc.job'))}</div>
<div style="font-size:11px;color:var(--text-3);margin-top:2px;">${tReplace('jm.qc.meta', {
  type: typeof jmTypeLabel === 'function' ? jmTypeLabel(r.submission_type || 'custom') : (r.submission_type || 'custom'),
  at: new Date(r.created_at).toLocaleString(typeof mbLocale === 'function' ? mbLocale() : 'tr-TR'),
  price: typeof formatMoney === 'function' ? formatMoney(Number(r.job_posts?.unit_price || r.job_posts?.budget || 0), r.job_posts?.currency || 'EUR') : '',
  qty: Number(r.job_posts?.quantity || 1),
})}</div>
<div style="font-size:11px;color:var(--text-2);margin-top:4px;">${_jmEsc(r.payload?.note || (r.payload && Object.keys(r.payload).length ? JSON.stringify(r.payload).slice(0, 180) : t('jm.qc.no_note')))}</div>
</div>
<div style="display:flex;gap:6px;align-items:center;">
<button class="btn btn-ghost btn-sm" onclick="qcReviewJobSubmission('${r.id}', false)">${t('jm.qc.reject')}</button>
<button class="btn btn-primary btn-sm" onclick="qcReviewJobSubmission('${r.id}', true)">${t('jm.qc.approve')}</button>
</div>
</div>
</div>`).join('');
}

async function qcReviewJobSubmission(submissionId, approve) {
  if (typeof getJobPermissions === 'function') {
    const perms = await getJobPermissions();
    if (!perms.can_qc_job) { toast(t('jm.qc.no_perm'), 'err'); return; }
  }
  const answer = await mbPrompt(approve ? t('jm.qc.approve_note') : t('jm.qc.reject_note'), '');
  if (answer === null) return;
  const note = String(answer).trim();
  try {
    const res = await fetch(`${SB_URL}/rest/v1/rpc/approve_job_submission`, {
      method: 'POST',
      headers: mbAuthHeaders(),
      body: JSON.stringify({ p_submission_id: submissionId, p_approve: !!approve, p_qc_note: note || null })
    });
    if (!res.ok) throw new Error(await res.text());
    toast(approve ? t('jm.qc.approved') : t('jm.qc.rejected'), 'ok');
    if (typeof logAuditEvent === 'function') await logAuditEvent(approve ? 'job_submission_approved' : 'job_submission_rejected', 'job_submission', submissionId, { note });
    await loadJobMarketQcQueue();
    if (typeof loadJobPosts === 'function') await loadJobPosts();
    if (typeof refreshWalletInfo === 'function') await refreshWalletInfo();
  } catch (e) {
    toast('QC işlemi başarısız: ' + (e.message || ''), 'err');
  }
}
