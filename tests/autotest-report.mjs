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
vm.runInNewContext(`${src}\nthis.MB_AT = MB_AT; this.rec = mbAtRecord; this.sum = mbAtSummary; this.html = mbAtReportHtml; this.payload = mbAtRunPayload;`, ctx);

const seat = { name: 'Ceylan', ext: '1018', waitSum: 0, waitN: 0, calls: 2, talked: 1, audioOk: 1, audioBad: 0, busy: 1, state: 'ready' };
ctx.MB_AT.seats = [seat];
ctx.MB_AT.calls = [];
ctx.MB_AT.startedAt = Date.now() - 120000;
ctx.MB_AT.firmId = 'f';
ctx.MB_AT.campIds = [];
const now = Date.now();
ctx.rec(seat, { inviteAt: now - 9000, answeredAt: now - 8500, humanAt: new Date(now - 12000).toISOString(), dest: '49651', contact: { first_name: 'A', last_name: 'B' } },
  { result: 'ok', talk_sec: 6, in_pk: 300, out_pk: 300, loss_pct: 0.5, jitter_ms: 4, rtt_ms: 40, level_pct: 12 });
ctx.rec(seat, { inviteAt: now }, { result: 'busy', reason: 'on_call' });
const s = ctx.sum();
const fail = [];
if (s.talked !== 1 || s.busy !== 1 || s.audio_ok !== 1) fail.push(`summary ${JSON.stringify(s)}`);
if (!(s.avg_wait_ms >= 3000 && s.avg_wait_ms < 4000)) fail.push(`wait ${s.avg_wait_ms}`);
const rep = ctx.payload({ engine: { legs: 10, human: 3, human_not_bridged: 1, avg_human_to_bridge_ms: 5600, by_status: { voicemail: 2 }, events: { api_slow: 2 } } });
const html = ctx.html(rep);
for (const want of ['Ceylan', '5.6 sn', 'Ses iyi', 'Bağlanmadan']) if (!html.includes(want)) fail.push(`html missing ${want}`);
if (fail.length) { console.error(fail.join('\n')); process.exit(1); }
console.log('OK autotest report', JSON.stringify(s));
