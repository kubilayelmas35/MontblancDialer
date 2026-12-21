import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const fail = [];
const src = await readFile(new URL('../js/call-cues.js', import.meta.url), 'utf8');
const store = new Map();
let saved = 0;
const ctx = {
  localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
  document: { readyState: 'complete', getElementById: () => null, addEventListener() {} },
  mbQueueUiPrefSave: () => { saved += 1; },
  setTimeout, Math, JSON, Number, Object,
};
vm.runInNewContext(`${src}\nthis.spec = mbCueSpec; this.save = mbCueSavePrefs; this.prefs = mbCuePrefs; this.adopt = mbAdoptCuePrefs;`, ctx);

// Ayar yokken eski sesler aynen çalar.
const legacy = {
  connect: { peak: 0.36, notes: [[660, 0, 0.18], [880, 0.22, 0.26]] },
  hangup: { peak: 0.1, notes: [[494, 0, 0.07], [330, 0.09, 0.13]] },
  hold: { peak: 0.08, notes: [[392, 0, 0.05], [392, 0.1, 0.05]] },
  resume: { peak: 0.08, notes: [[523, 0, 0.06], [698, 0.08, 0.09]] },
  mute: { peak: 0.08, notes: [[247, 0, 0.11]] },
  unmute: { peak: 0.08, notes: [[698, 0, 0.08]] },
};
for (const [kind, want] of Object.entries(legacy)) {
  const got = ctx.spec(kind);
  if (JSON.stringify({ peak: got?.peak, notes: got?.notes }) !== JSON.stringify(want)) fail.push(`default ${kind} ${JSON.stringify(got)}`);
}
if (ctx.spec('busy') !== null) fail.push('unknown kind should be null');

ctx.save({ connect: { tone: 'bell', vol: 50 }, hangup: { tone: 'off', vol: 100 }, toggle: { tone: 'click', vol: 999 } });
if (saved !== 1) fail.push('account save not queued');
const bell = ctx.spec('connect');
if (!bell?.decay || Math.abs(bell.peak - 0.16) > 1e-9) fail.push(`bell 50% ${JSON.stringify(bell)}`);
if (ctx.spec('hangup') !== null) fail.push('hangup off still plays');
if (ctx.prefs().toggle.vol !== 200) fail.push('volume not clamped');
if (ctx.spec('hold').notes[0][0] !== 900 || ctx.spec('unmute').notes[0][0] !== 1400) fail.push('toggle click pitches');
if (ctx.spec('connect', { tone: 'classic', vol: 0 }) !== null) fail.push('zero volume should be silent');

ctx.adopt({ connect: { tone: 'evil<script>', vol: 'x' } });
const p = ctx.prefs();
if (p.connect.tone !== 'classic' || p.connect.vol !== 100) fail.push(`adopt not cleaned ${JSON.stringify(p.connect)}`);

if (fail.length) { console.error(fail.join('\n')); process.exit(1); }
console.log('OK call cues');
