import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const fail = [];

// sim-embed: çerçeve ana sekmenin depolamasını ezmemeli, pasif açılmalı.
const embed = await readFile(new URL('../js/sim-embed.js', import.meta.url), 'utf8');
const parentStore = new Map([['mb_session', '{"id":"super"}'], ['mb_lang', 'de'], ['mb_last_page', 'reports']]);
const parentLs = {
  get length() { return parentStore.size; },
  key: (i) => Array.from(parentStore.keys())[i],
  getItem: (k) => parentStore.get(k) ?? null,
  setItem: (k, v) => parentStore.set(k, v),
};
const agent = '11111111-2222-3333-4444-555555555555';
const parent = {
  localStorage: parentLs,
  MB_AT: {
    simBoot: (id) => (id === agent ? {
      user: { id: agent, name: 'Ceylan', email: 'sim-11111111@callin.local', role: 'agent', firm_id: '00000000-0000-0000-0000-000000000001' },
      base: { id: 'super', role: 'super_admin', session_token: 'x'.repeat(40) },
    } : null),
  },
};
const doc = { dispatchEvent() {} };
const counted = [];
parent.MB_AT.simCount = (ms, ok) => counted.push(ok);
const fakeFetch = (url) => Promise.resolve({ status: String(url).includes('boom') ? 503 : 200 });
const win = { location: { search: `?mb_sim=${agent}` }, parent, document: doc, setInterval, setTimeout, fetch: fakeFetch };
win.window = win;
const ctx = vm.createContext({ window: win, document: doc, location: win.location, URLSearchParams, Event: class { constructor(t) { this.type = t; } }, Date, JSON, Object, Map, Array, String, Number, Math, performance: { now: () => 0 } });
vm.runInContext(embed, ctx);
await win.fetch('https://x.supabase.co/rest/v1/contacts?select=id');
await win.fetch('https://x.supabase.co/functions/v1/boom');
await win.fetch('/css/styles.css');
if (counted.join(',') !== 'true,false') fail.push(`frame fetch count ${counted.join(',')}`);
if (!win.MB_PASSIVE_VIEW) fail.push('passive flag');
const ls = win.localStorage;
if (!ls || ls === parentLs) fail.push('storage not isolated');
else {
  const sess = JSON.parse(ls.getItem('mb_session') || '{}');
  if (sess.id !== agent || sess.session_token?.length !== 40) fail.push(`session ${JSON.stringify(sess)}`);
  if (ls.getItem('mb_lang') !== 'de') fail.push('seed copy');
  if (ls.getItem('mb_last_page') !== 'dialer') fail.push('last page');
  ls.setItem('mb_session', 'clobber');
  if (parentStore.get('mb_session') !== '{"id":"super"}') fail.push('parent clobbered');
}
if (doc.visibilityState !== 'visible') fail.push('visibility default');
win.__mbSimSetHidden(true);
if (doc.visibilityState !== 'hidden' || doc.hidden !== true) fail.push('visibility hidden');

// Çerçeve değilse (normal sayfa) hiçbir şey değişmez.
const plain = { location: { search: '' }, document: {}, setInterval, setTimeout };
plain.parent = plain;
plain.window = plain;
vm.runInContext(embed, vm.createContext({ window: plain, document: plain.document, location: plain.location, URLSearchParams, Object, JSON }));
if (plain.MB_PASSIVE_VIEW) fail.push('plain page went passive');

// Rapor: simülasyon bölümü.
const src = await readFile(new URL('../js/autotest.js', import.meta.url), 'utf8');
const sim = await readFile(new URL('../js/autotest-sim.js', import.meta.url), 'utf8');
const ctx2 = { window: { addEventListener() {} }, setInterval() { return 0; }, clearInterval() {}, setTimeout() { return 0; }, console, Date, Math, JSON, performance: { now: () => 0 } };
vm.runInNewContext(`${src}\n${sim}\nthis.MB_AT = MB_AT; this.html = mbAtReportHtml; this.payload = mbAtRunPayload;`, ctx2);
ctx2.MB_AT.seats = [];
ctx2.MB_AT.calls = [];
ctx2.MB_AT.startedAt = Date.now() - 60000;
ctx2.MB_AT.campIds = [];
ctx2.MB_AT.opts.load = 'profile';
ctx2.MB_AT.opts.tab = 'mid';
ctx2.MB_AT.sim = { n: 600, fail: 3, ms: [50, 80, 120, 900], max: 900, slow: 0, tab: { hide: 2, reload: 1, wifi: 0, sleep: 0 }, missed: 0, frames: 0 };
const rep = ctx2.payload({ engine: { legs: 0 } });
const html = ctx2.html(rep);
for (const want of ['Ekran yükü ve sekme simülasyonu', 'Trafik profili', 'Sayfa yenilendi', 'Ekran istekleri sorunsuz']) if (!html.includes(want)) fail.push(`report missing ${want}`);
if (rep.summary.sim.requests !== 600 || rep.summary.sim.tab.reload !== 1) fail.push(`sim summary ${JSON.stringify(rep.summary.sim)}`);

if (fail.length) { console.error(fail.join('\n')); process.exit(1); }
console.log('OK autotest sim', JSON.stringify(rep.summary.sim));
