import { test, expect } from '@playwright/test';

test('job board shows unit quota and pay mode', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const login = document.getElementById('page-login');
    const app = document.getElementById('app');
    if (login) login.style.display = 'none';
    if (app) app.style.display = 'flex';
    document.querySelectorAll('.page').forEach((el) => el.classList.remove('active'));
    document.getElementById('page-jobmarket')?.classList.add('active');
    (0, eval)(`
      currentUser = { role: 'firm_admin', firm_id: 'firm-a', id: 'user-a', name: 'Ada' };
      _jobListTab = 'active';
      _jobPreset = '';
      _jobPosts = [{
        id: 'job-1',
        requester_firm_id: 'firm-a',
        title: 'Isı pompası keşif',
        job_type: 'appointment',
        city: 'Köln',
        status: 'in_progress',
        unit_price: 40,
        quantity: 4,
        budget: 160,
        currency: 'EUR',
        qc_mode: 'required',
        description: 'Her onaylı keşif bir birimdir.',
        retraction_deadline_at: '2020-01-01T00:00:00Z'
      }];
      _jobPostWorkers = [{ job_post_id: 'job-1', worker_firm_id: 'firm-b', status: 'submitted' }];
      _jobPostSubs = [
        { job_post_id: 'job-1', worker_firm_id: 'firm-b', status: 'approved' },
        { job_post_id: 'job-1', worker_firm_id: 'firm-c', status: 'qc_pending' }
      ];
      _jobPostSlots = [];
      _jobGeoRules = [];
      renderJobPostList();
    `);
  });

  const card = page.locator('.jm-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Isı pompası keşif');
  await expect(card).toContainText('1/4 onaylı');
  await expect(card).toContainText('2 başvuruya açık');
  await expect(card).toContainText('Ödeme onayda');
  await expect(card.getByRole('button', { name: 'İncele' })).toBeVisible();
  await expect(card.locator('.jm-meter-bar')).toHaveAttribute('style', /width:\s*25%/);
  await expect(page.locator('#jm-qc-mode')).toHaveValue('required');
  await expect(page.locator('#jm-qc-mode')).toBeDisabled();
  await expect(page.locator('#jm-polygon')).toHaveCount(0);
  await expect(page.locator('#jm-deadline')).toHaveCount(0);
  await expect(page.locator('#jm-retract-by')).toHaveCount(0);
  await expect(page.locator('#jm-capacity option[value="quota"]')).toHaveCount(0);
  await expect(page.locator('#jm-campaign option').first()).toHaveText(/Kampanya seçin/);
  await expect(page.locator('#jm-share-queue')).toHaveCount(1);
  await page.evaluate(() => {
    (window as unknown as { openJobCompose: () => void }).openJobCompose();
    (0, eval)(`
      const camp = document.getElementById('jm-campaign');
      camp.innerHTML = '<option value="">Kampanya seçin</option><option value="camp-1">QA Heat</option>';
      camp.value = 'camp-1';
      const cal = document.getElementById('jm-camp-cal');
      if (cal) cal.style.display = '';
      _jmPickedSlotIds = new Set(['s1','s2','s3','s4','s5','s6','s7','s8','s9','s10']);
      document.getElementById('jm-unit-price').value = '40';
      jmSyncPickedQuantity();
    `);
  });
  await expect(page.locator('#jm-open-real-cal')).toBeVisible();
  await expect(page.locator('#jm-price-preview')).toContainText('400');
  await expect(page.locator('#jm-price-preview')).toContainText('10 slot');
  await page.locator('#jm-camp-cal').screenshot({ path: '/opt/cursor/artifacts/job-compose-slots.png' });
  await page.locator('#jm-price-preview').screenshot({ path: '/opt/cursor/artifacts/job-max-pay.png' });
  await page.evaluate(() => {
    (window as unknown as { closeJobCompose: () => void }).closeJobCompose();
  });
  await expect(page.locator('#page-jobmarket .page-sub')).toContainText('Başvur');
  await page.locator('#page-jobmarket').screenshot({ path: '/opt/cursor/artifacts/job-board-units.png' });
  await page.evaluate(() => {
    (0, eval)(`currentUser = { role: 'firm_admin', firm_id: 'firm-b', id: 'user-b', name: 'Bea' };`);
    return (window as unknown as { openJobDetail: (id: string) => Promise<void> }).openJobDetail('job-1');
  });
  await expect(page.locator('#jm-detail-modal')).toContainText('Başvuru');
  await expect(page.locator('#jm-apply-staff')).toBeVisible();
  await page.locator('#jm-apply-solo').check();
  await expect(page.locator('#jm-apply-staff-wrap')).toBeHidden();
  await page.evaluate(() => {
    const type = document.getElementById('jm-work-type') as HTMLSelectElement | null;
    if (type) type.value = 'power';
    (window as unknown as { onJobWorkTypeChange: () => void }).onJobWorkTypeChange();
  });
  await expect(page.locator('#jm-brief')).toContainText('Yıllık tüketim');
  await expect(page.locator('#jm-brief')).toContainText('Ev sahibi');
  await expect(page.locator('#jm-brief [data-jm-q="kwh"]')).toBeChecked();
  await expect(page.locator('#jm-brief [data-jm-q="owner"]')).not.toBeChecked();
  await expect(page.locator('#jm-capacity')).toHaveValue('calendar');
  await expect(page.locator('#jm-map').locator('xpath=..')).toBeHidden();
  await page.locator('#jm-detail-modal .jm-detail').screenshot({ path: '/opt/cursor/artifacts/job-apply-dialog.png' });
});
