import { readFile } from 'node:fs/promises';

const checks = [
  { file: 'js/i18n.js', includes: ['function t(', 'function tPair(', 'function mbLocale(', 'applyDomI18n', 'function mbEmptyRow('] },
  { file: 'js/auth.js', includes: ['bootApp', 'refreshUserPagePerms'] },
  { file: 'js/ui.js', includes: ['_NAVIGATE_LOADERS', 'runPageEntry', 'function navigate('] },
  { file: 'js/agents.js', includes: ['saveNewAgent', 'saveAgentEdit'] },
  { file: 'js/dialer-session.js', includes: ['refreshDialerHealthPanel'] },
  { file: 'js/dialer-tools.js', includes: ['checkCallAllowed'] },
  { file: 'js/field.js', includes: ['loadFieldPage', 'renderFieldKpi', 'saveFieldTaskUpdate'] },
  { file: 'js/notification-center.js', includes: ['loadNotificationCenter'] },
  { file: 'js/feature-flags.js', includes: ['loadFeatureFlagsPage', 'applyFeatureFlagsOnBoot', 'job_market_enabled'] },
  { file: 'js/job-market.js', includes: ['loadJobMarketPage', 'createJobPost', 'withdrawJobPost', 'submitJobSubmission', 'loadJobMarketKpi', 'loadJobPermissionsSettings', 'undoJobPolygonPoint', 'importJobPolygon', 'exportJobPolygon'] },
  { file: 'js/qc-job-market.js', includes: ['loadJobMarketQcQueue', 'qcReviewJobSubmission'] },
  { file: 'js/wallet.js', includes: ['getFirmWallet', 'refreshWalletInfo'] }
];

let failed = 0;
for (const c of checks) {
  const content = await readFile(c.file, 'utf8');
  for (const token of c.includes) {
    if (!content.includes(token)) {
      console.error(`FAIL ${c.file} missing "${token}"`);
      failed++;
    } else {
      console.log(`OK   ${c.file} has "${token}"`);
    }
  }
}

if (failed > 0) {
  console.error(`\nSmoke failed: ${failed} missing token(s).`);
  process.exit(1);
}

console.log('\nSmoke passed.');
