// ─────────────────────────────────────────────
// Görüşme uyarı sesleri (bağlandı, bitti, beklet/sessiz). Temsilci her grup için
// sesi ve seviyeyi seçer ya da kapatır. Klasik + %100 = eski davranış.
// ─────────────────────────────────────────────
const MB_CUE_KEY = 'mb_cue_prefs';
const MB_CUE_GROUPS = ['connect', 'hangup', 'toggle'];
const MB_CUE_GROUP_OF = { connect: 'connect', hangup: 'hangup', hold: 'toggle', resume: 'toggle', mute: 'toggle', unmute: 'toggle' };
const MB_CUE_TONES = {
  connect: ['classic', 'chime', 'beep', 'double', 'soft', 'bell'],
  hangup: ['classic', 'chime', 'beep', 'double', 'soft', 'bell'],
  toggle: ['classic', 'beep', 'click'],
};
const MB_CUE_DEFAULT = { tone: 'classic', vol: 100 };

// notes: [frekans, başlangıç sn, süre sn]. decay: çan gibi sönerek biter.
const MB_CUE_SPECS = {
  connect: {
    classic: { peak: 0.36, notes: [[660, 0, 0.18], [880, 0.22, 0.26]] },
    chime: { peak: 0.3, notes: [[523, 0, 0.12], [659, 0.14, 0.12], [784, 0.28, 0.24]] },
    beep: { peak: 0.3, notes: [[1000, 0, 0.16]] },
    double: { peak: 0.3, notes: [[880, 0, 0.1], [880, 0.16, 0.1]] },
    soft: { peak: 0.22, notes: [[440, 0, 0.25], [554, 0.27, 0.35]] },
    bell: { peak: 0.32, decay: true, notes: [[988, 0, 0.8]] },
  },
  hangup: {
    classic: { peak: 0.1, notes: [[494, 0, 0.07], [330, 0.09, 0.13]] },
    chime: { peak: 0.12, notes: [[784, 0, 0.1], [659, 0.12, 0.1], [523, 0.24, 0.18]] },
    beep: { peak: 0.12, notes: [[440, 0, 0.14]] },
    double: { peak: 0.12, notes: [[400, 0, 0.09], [400, 0.14, 0.09]] },
    soft: { peak: 0.1, notes: [[392, 0, 0.2], [262, 0.22, 0.3]] },
    bell: { peak: 0.14, decay: true, notes: [[659, 0, 0.7]] },
  },
  hold: {
    classic: { peak: 0.08, notes: [[392, 0, 0.05], [392, 0.1, 0.05]] },
    beep: { peak: 0.09, notes: [[440, 0, 0.08]] },
    click: { peak: 0.1, notes: [[900, 0, 0.03]] },
  },
  resume: {
    classic: { peak: 0.08, notes: [[523, 0, 0.06], [698, 0.08, 0.09]] },
    beep: { peak: 0.09, notes: [[880, 0, 0.08]] },
    click: { peak: 0.1, notes: [[1400, 0, 0.03]] },
  },
  mute: {
    classic: { peak: 0.08, notes: [[247, 0, 0.11]] },
    beep: { peak: 0.09, notes: [[440, 0, 0.08]] },
    click: { peak: 0.1, notes: [[900, 0, 0.03]] },
  },
  unmute: {
    classic: { peak: 0.08, notes: [[698, 0, 0.08]] },
    beep: { peak: 0.09, notes: [[880, 0, 0.08]] },
    click: { peak: 0.1, notes: [[1400, 0, 0.03]] },
  },
};

function mbCueCleanEntry(group, raw) {
  const tones = MB_CUE_TONES[group] || [];
  const tone = raw && (raw.tone === 'off' || tones.includes(raw.tone)) ? raw.tone : MB_CUE_DEFAULT.tone;
  const vol = Math.round(Number(raw?.vol));
  return { tone, vol: Number.isFinite(vol) ? Math.max(0, Math.min(200, vol)) : MB_CUE_DEFAULT.vol };
}

function mbCuePrefs() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(MB_CUE_KEY) || 'null'); } catch (_) {}
  const out = {};
  MB_CUE_GROUPS.forEach((g) => { out[g] = mbCueCleanEntry(g, raw?.[g]); });
  return out;
}

function mbCueSavePrefs(prefs) {
  const clean = {};
  MB_CUE_GROUPS.forEach((g) => { clean[g] = mbCueCleanEntry(g, prefs?.[g]); });
  try { localStorage.setItem(MB_CUE_KEY, JSON.stringify(clean)); } catch (_) {}
  if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
  return clean;
}

// Hesaptan gelen tercih (ui_prefs.cues). Geçersiz alanlar varsayılana düşer.
function mbAdoptCuePrefs(remote) {
  if (!remote || typeof remote !== 'object') return;
  const clean = {};
  MB_CUE_GROUPS.forEach((g) => { clean[g] = mbCueCleanEntry(g, remote[g]); });
  try { localStorage.setItem(MB_CUE_KEY, JSON.stringify(clean)); } catch (_) {}
  mbCuePaint();
}

function mbCueSpec(kind, pick) {
  const group = MB_CUE_GROUP_OF[kind];
  const table = MB_CUE_SPECS[kind];
  if (!group || !table) return null;
  const pref = pick || mbCuePrefs()[group];
  if (pref.tone === 'off' || pref.vol <= 0) return null;
  const base = table[pref.tone] || table.classic;
  return { ...base, peak: Math.min(0.95, base.peak * (pref.vol / 100)) };
}

function mbPlayCue(kind, pick) {
  const spec = mbCueSpec(kind, pick);
  if (!spec) return;
  try {
    const out = typeof mbCueOut === 'function' ? mbCueOut() : null;
    if (!out) return;
    const now = out.ctx.currentTime;
    spec.notes.forEach(([freq, at, dur]) => {
      const o = out.ctx.createOscillator();
      const g = out.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, now + at);
      g.gain.exponentialRampToValueAtTime(spec.peak, now + at + 0.015);
      if (!spec.decay) g.gain.setValueAtTime(spec.peak * 0.92, now + at + Math.max(0.03, dur - 0.04));
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + dur);
      o.connect(g).connect(out.node);
      o.start(now + at);
      o.stop(now + at + dur + 0.02);
    });
  } catch (_) {}
}

function mbCueReadRow(group) {
  const sel = document.getElementById(`cue-${group}-tone`);
  const vol = document.getElementById(`cue-${group}-vol`);
  return mbCueCleanEntry(group, { tone: sel?.value, vol: vol?.value });
}

function mbCuePreview(group) {
  const pick = mbCueReadRow(group);
  if (group === 'toggle') {
    mbPlayCue('hold', pick);
    setTimeout(() => mbPlayCue('resume', pick), 450);
    return;
  }
  mbPlayCue(group, pick);
}

function mbCueOnChange(group) {
  const prefs = mbCuePrefs();
  prefs[group] = mbCueReadRow(group);
  mbCueSavePrefs(prefs);
  const val = document.getElementById(`cue-${group}-vol-val`);
  if (val) val.textContent = `%${prefs[group].vol}`;
}

function mbCuePaint() {
  const prefs = mbCuePrefs();
  MB_CUE_GROUPS.forEach((g) => {
    const sel = document.getElementById(`cue-${g}-tone`);
    const vol = document.getElementById(`cue-${g}-vol`);
    const val = document.getElementById(`cue-${g}-vol-val`);
    if (sel) sel.value = prefs[g].tone;
    if (vol) vol.value = String(prefs[g].vol);
    if (val) val.textContent = `%${prefs[g].vol}`;
  });
}

function mbCueBind() {
  MB_CUE_GROUPS.forEach((g) => {
    document.getElementById(`cue-${g}-tone`)?.addEventListener('change', () => mbCueOnChange(g));
    document.getElementById(`cue-${g}-vol`)?.addEventListener('input', () => mbCueOnChange(g));
  });
  mbCuePaint();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mbCueBind);
else mbCueBind();
