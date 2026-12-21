import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const src = await readFile(new URL('../js/autotest.js', import.meta.url), 'utf8');
const ctx = {
  window: { addEventListener() {} },
  setInterval() { return 0; },
  clearInterval() {},
  setTimeout() { return 0; },
  console,
  Date,
  Math,
  JSON,
};
vm.runInNewContext(`${src}\nthis.MB_AT = MB_AT; this.rec = mbAtRecord; this.sum = mbAtSummary; this.html = mbAtReportHtml; this.payload = mbAtRunPayload; this.waits = mbAtApplyWaits; this.dbLoad = mbAtDbLoad;`, ctx);

const seat = { name: 'Ceylan', ext: '1018', waitSum: 0, waitN: 0, calls: 2, talked: 1, audioOk: 1, audioBad: 0, busy: 1, state: 'ready' };
ctx.MB_AT.seats = [seat];
ctx.MB_AT.calls = [];
ctx.MB_AT.startedAt = Date.now() - 120000;
ctx.MB_AT.firmId = 'f';
ctx.MB_AT.campIds = [];
const now = Date.now();
// Tarayıcı saati 5 sn geri olsa da bekleme sunucu zamanlarından gelir.
ctx.rec(seat, {
  token: 'leg1', inviteAt: now - 9000, answeredAt: now - 8500,
  humanAt: new Date(now - 12000).toISOString(), bridgedAt: new Date(now - 11000).toISOString(),
  dest: '49651', contact: { first_name: 'A', last_name: 'B' },
}, { result: 'ok', talk_sec: 6, in_pk: 300, out_pk: 300, loss_pct: 0.5, jitter_ms: 4, rtt_ms: 40, level_pct: 12 });
ctx.rec(seat, { inviteAt: now }, { result: 'busy', reason: 'on_call' });
ctx.rec(seat, { inviteAt: now, answeredAt: now + 200 }, { result: 'cust_left', talk_sec: 0.1, reason: 'remote Terminated' });
const s = ctx.sum();
const fail = [];
if (s.talked !== 2 || s.busy !== 1 || s.audio_ok !== 1 || s.audio_bad !== 0 || s.cust_left !== 1) fail.push(`summary ${JSON.stringify(s)}`);
if (s.avg_wait_ms !== 1000) fail.push(`wait ${s.avg_wait_ms}`);

const t0 = '2026-12-21T13:31:00.000Z';
const t1 = '2026-12-21T13:37:00.000Z';
const db = ctx.dbLoad({ at: t0, exec_ms: 1000, calls: 100 }, { at: t1, exec_ms: 37000, calls: 6100, conns: 12, max_conns: 90, active: 1 }, [{ db_active: 3, longest_ms: 800 }]);
if (!db || db.busy_pct !== 5 || db.per_min !== 1000 || db.peak_active !== 3 || db.peak_longest_ms !== 800) fail.push(`db ${JSON.stringify(db)}`);

const rep = ctx.payload({
  engine: {
    legs: 76, human: 32, human_not_bridged: 0, avg_human_to_bridge_ms: 1030,
    by_status: { done: 27, stuck: 5, unused: 18, no_answer: 8, voicemail: 18 },
    breakdown: { talked: 29, voicemail: 18, unused: 18, no_answer: 8, after_end: 3 },
    waits: { leg1: 1250 },
    events: {},
    db,
  },
});
ctx.waits(rep);
if (rep.calls[0].wait_ms !== 1250 || rep.seats[0].avg_wait_ms !== 1250) fail.push(`waits ${rep.calls[0].wait_ms} ${rep.seats[0].avg_wait_ms}`);
const html = ctx.html(rep);
for (const want of ['Ceylan', '1.0 sn', '1.3 sn', 'Ses iyi', 'Açılan aramaların dağılımı · 76', 'Telesekreter', 'Numara kullanılmıyor', 'Test bitince açtı', 'Veritabanı rahat', '%5']) {
  if (!html.includes(want)) fail.push(`html missing ${want}`);
}
const sumParts = [29, 18, 18, 8, 3].reduce((a, b) => a + b, 0);
if (sumParts !== 76) fail.push('breakdown sum');
if (fail.length) { console.error(fail.join('\n')); process.exit(1); }
console.log('OK autotest report', JSON.stringify(s), JSON.stringify(db));
