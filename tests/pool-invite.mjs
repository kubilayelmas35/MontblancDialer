import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

function sliceFn(src, name) {
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf(`// end ${name}`);
  if (start < 0 || end < start) throw new Error(`missing ${name}`);
  return src.slice(start, end);
}

const sip = await readFile(new URL('../js/sip-trunk.js', import.meta.url), 'utf8');
const dialer = await readFile(new URL('../js/dialer-session.js', import.meta.url), 'utf8');
const ctx = {};
vm.runInNewContext(`${sliceFn(sip, 'mbPoolSeatCanTake')}\n${sliceFn(dialer, 'mbPoolBeatGate')}\nthis.can = mbPoolSeatCanTake;\nthis.gate = mbPoolBeatGate;`, ctx);

const cases = [
  ['offline, no stop → take', ctx.can('offline', {}), true],
  ['blank page → take', ctx.can('', {}), true],
  ['Durdur → reject', ctx.can('offline', { stopped: true }), false],
  ['Durdur while still ready → reject', ctx.can('ready', { stopped: true }), false],
  ['break → reject', ctx.can('break', {}), false],
  ['break held → reject', ctx.can('offline', { breakHeld: true }), false],
  ['manual break → reject', ctx.can('ready', { manualBreak: true }), false],
  ['ready → take', ctx.can('ready', {}), true],
  ['ready with live call → reject', ctx.can('ready', { live: true }), false],
  ['calling idle → take', ctx.can('calling', {}), true],
  ['calling with other numbers ringing → take', ctx.can('calling', { hopperUp: true }), true],
  ['calling with live → reject', ctx.can('calling', { live: true }), false],
  ['on_call → reject', ctx.can('on_call', {}), false],
  ['wrapping → reject', ctx.can('wrapping', {}), false],
  ['offline during live → reject', ctx.can('offline', { live: true }), false],
];

let failed = 0;
for (const [label, got, want] of cases) {
  if (got !== want) {
    failed += 1;
    console.error(`FAIL ${label}: got ${got}`);
  } else {
    console.log(`OK   ${label}`);
  }
}

const gates = [
  ['offline during a fresh ready beat still sends', ctx.gate('offline', { n: 1, age: 200, gap: 2500, same: false, held: false }), 'send'],
  ['ready during that same window is dropped', ctx.gate('ready', { n: 1, age: 200, gap: 2500, same: true, held: false }), 'drop'],
  ['offline while two beats are out is queued', ctx.gate('offline', { n: 2, age: 100, gap: 2500, same: false, held: false }), 'queue'],
  ['break ignores the jitter hold', ctx.gate('break', { n: 0, age: 0, gap: 2500, same: false, held: true }), 'send'],
  ['ready waits out the jitter hold', ctx.gate('ready', { n: 0, age: 0, gap: 2500, same: false, held: true }), 'drop'],
  ['same ready key inside 2.5s is dropped', ctx.gate('ready', { n: 0, age: 1000, gap: 2500, same: true, held: false }), 'drop'],
  ['same ready key after 2.5s is sent', ctx.gate('ready', { n: 0, age: 3000, gap: 2500, same: true, held: false }), 'send'],
];

for (const [label, got, want] of gates) {
  if (got !== want) {
    failed += 1;
    console.error(`FAIL ${label}: got ${got}`);
  } else {
    console.log(`OK   ${label}`);
  }
}

if (!sip.includes("mbPoolNote('invite_wake'")) throw new Error('invite does not wake an offline page');
if (!dialer.includes('window._mbPoolStopped = true')) throw new Error('stop does not set the refuse flag');
console.log('OK   invite_wake + stop flag present');

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nPool invite checks passed.');
