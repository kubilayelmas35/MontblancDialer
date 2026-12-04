// Maskot — dialer.js ile aynı global kapsam
// ── Maskot tema (isim, ana renk, gradient) — localStorage ─────────
const MASCOT_VARIANT_OFFSETS = {
  aurora: [0, 24, 50, 78],
  sunset: [0, 14, 28, 42],
  ocean: [0, -12, -26, 16],
  forest: [0, 12, 26, 40],
  candy: [0, 16, 32, 48],
  midnight: [0, -10, 14, 28],
  ember: [0, 12, 24, 40],
  gold: [0, 10, 18, 28],
  rose: [0, 12, 24, 36],
  sky: [0, -10, -22, 12],
  lavender: [0, 14, 28, 42],
  mint: [0, 12, 24, 36],
  sand: [0, 8, 16, 24],
  ink: [0, 0, 0, 0],
  snow: [0, 0, 0, 0],
  custom: [0, 0, 0, 0],
};
const MASCOT_VARIANT_ANCHOR = {
  sunset: 16,
  ocean: 204,
  forest: 128,
  candy: 326,
  midnight: 236,
  ember: 8,
  gold: 44,
  rose: 346,
  sky: 200,
  lavender: 274,
  mint: 158,
  sand: 38,
};
const MASCOT_GLOSS_TONE = { s: [88, 82, 78, 74], l: [94, 72, 58, 48] };
const MASCOT_VARIANT_TONE = {
  gold: { s: [62, 74, 82, 78], l: [86, 64, 48, 38] },
  sand: { s: [22, 26, 30, 34], l: [96, 86, 74, 62] },
  midnight: { s: [42, 48, 52, 46], l: [28, 18, 12, 8] },
};
const MASCOT_VARIANT_STOPS = {
  ink: ['#2c2c32', '#16161a', '#0a0a0c', '#000000'],
  snow: ['#ffffff', '#f6f6f8', '#e8e8ee', '#d8d8e2'],
};
const MASCOT_CUSTOM_GRAD_DEFAULT = ['#f5d0fe', '#c084fc', '#7c3aed', '#4c1d95'];
let _mascotVariantRandResolved = '';

function resolveMascotVariantKeyFromPref() {
  const raw = String(getMascotPref('mb_mascot_variant', 'aurora') || 'aurora').toLowerCase();
  if (raw !== 'random') {
    _mascotVariantRandResolved = '';
    return MASCOT_VARIANT_OFFSETS[raw] ? raw : 'aurora';
  }
  if (!_mascotVariantRandResolved) _mascotVariantRandResolved = _mascotRandomVariantKey();
  return _mascotVariantRandResolved;
}

function resolveMascotVariantKeyFromFormValue(val) {
  const raw = String(val || 'aurora').toLowerCase();
  if (raw !== 'random') {
    _mascotVariantRandResolved = '';
    return MASCOT_VARIANT_OFFSETS[raw] ? raw : 'aurora';
  }
  if (!_mascotVariantRandResolved) _mascotVariantRandResolved = _mascotRandomVariantKey();
  return _mascotVariantRandResolved;
}

function _mascotRandomVariantKey() {
  const keys = Object.keys(MASCOT_VARIANT_OFFSETS).filter((k) => k !== 'custom');
  return keys[Math.floor(Math.random() * keys.length)] || 'aurora';
}

function _mascotNormalizeHex(hex, fallback) {
  const s = String(hex || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}

function getMascotCustomStops() {
  return MASCOT_CUSTOM_GRAD_DEFAULT.map((fb, i) =>
    _mascotNormalizeHex(getMascotPref(`mb_mascot_grad_${i}`, fb), fb)
  );
}

function _mascotCustomStopsFromForm() {
  return MASCOT_CUSTOM_GRAD_DEFAULT.map((fb, i) => {
    const el = document.getElementById(`s-mascot-grad-${i}`);
    return _mascotNormalizeHex(el?.value, fb);
  });
}

function _mascotBodyStops(variantKey, baseHue, customStops) {
  if (variantKey === 'custom') {
    const src = customStops && customStops.length === 4 ? customStops : getMascotCustomStops();
    return src.map((c, i) => _mascotNormalizeHex(c, MASCOT_CUSTOM_GRAD_DEFAULT[i]));
  }
  if (MASCOT_VARIANT_STOPS[variantKey]) return MASCOT_VARIANT_STOPS[variantKey].slice();
  const anchor = MASCOT_VARIANT_ANCHOR[variantKey];
  const hue = anchor == null ? baseHue : anchor;
  const offs = MASCOT_VARIANT_OFFSETS[variantKey] || MASCOT_VARIANT_OFFSETS.aurora;
  const tone = MASCOT_VARIANT_TONE[variantKey] || MASCOT_GLOSS_TONE;
  return offs.map((o, i) => _mascotHslToHex(_mascotWrapHue(hue + o), tone.s[i], tone.l[i]));
}

function _paintMascotCustomGradPreview() {
  const bar = document.getElementById('s-mascot-grad-preview');
  if (!bar) return;
  const stops = _mascotCustomStopsFromForm();
  bar.style.background = `linear-gradient(90deg, ${stops[0]} 0%, ${stops[1]} 34%, ${stops[2]} 66%, ${stops[3]} 100%)`;
}

function _syncMascotCustomGradPanel() {
  const v = document.getElementById('s-mascot-variant');
  const box = document.getElementById('s-mascot-custom-grad');
  if (!box || !v) return;
  box.style.display = v.value === 'custom' ? '' : 'none';
  if (v.value === 'custom') _paintMascotCustomGradPreview();
}

const MASCOT_STYLE_KEY = 'mb_mascot_grad_book';
const MASCOT_STYLE_MAX = 8;

function isMascotMoodColorOn() {
  return getMascotPref('mb_mascot_mood_color', '1') !== '0';
}

function isMascotCallHeatOn() {
  return getMascotPref('mb_mascot_call_heat', '1') !== '0';
}

function _applyMascotCallHeatFlag(enabled) {
  const on = enabled == null ? isMascotCallHeatOn() : !!enabled;
  document.querySelectorAll('.mascot-theme-root:not([data-mascot-fixed]), #cust-empty').forEach((el) => {
    if (on) el.removeAttribute('data-call-heat');
    else el.setAttribute('data-call-heat', 'off');
  });
}

function _applyMascotMoodColorFlag(enabled) {
  const on = enabled == null ? isMascotMoodColorOn() : !!enabled;
  const nodes = document.querySelectorAll('.mascot-theme-root:not([data-mascot-fixed]), #cust-empty');
  nodes.forEach((el) => {
    if (on) el.removeAttribute('data-mood-color');
    else el.setAttribute('data-mood-color', 'off');
  });
}

function _syncMascotMoodColorControls() {
  const box = document.getElementById('s-mascot-mood-color');
  const on = box ? !!box.checked : isMascotMoodColorOn();
  ['s-mascot-break-wrap', 's-mascot-angry-wrap'].forEach((id) => {
    const wrap = document.getElementById(id);
    if (!wrap) return;
    wrap.style.opacity = on ? '' : '0.45';
    wrap.querySelectorAll('input').forEach((el) => {
      el.disabled = !on;
    });
  });
  _applyMascotMoodColorFlag(on);
}

function mbMascotCosValue(part, val) {
  const v = String(val || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!v) return '';
  if (v === 'none' || v === 'random') return v;
  const pool = MASCOT_COS_RANDOM_POOLS[part] || [];
  return pool.includes(v) ? v : '';
}

function mbMascotLookFromForm() {
  const cos = {};
  const col = {};
  MASCOT_COS_KEYS.forEach((part) => {
    const el = document.getElementById(`s-mascot-cos-${part}`);
    cos[part] = mbMascotCosValue(part, el ? el.value : getMascotCosmeticPref(part)) || 'none';
    const cel = document.getElementById(`s-mascot-ccol-${part}`);
    col[part] = cel?.dataset?.cosInherit === '1' ? '' : _mascotNormalizeHex(cel?.value, '');
  });
  return {
    shape: mascotShapeFromString(document.getElementById('s-mascot-shape')?.value || getMascotShape()),
    cos,
    col,
  };
}

function mbMascotStyleOk(row) {
  if (!row || typeof row !== 'object') return null;
  const name = String(row.name || '').trim().slice(0, 24);
  const id = String(row.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 12);
  if (!name || !id) return null;
  const variantRaw = String(row.variant || 'custom').toLowerCase();
  const variant = variantRaw === 'random' || MASCOT_VARIANT_OFFSETS[variantRaw] ? variantRaw : '';
  if (!variant) return null;
  const stopsIn = Array.isArray(row.stops) ? row.stops : [];
  const out = {
    id,
    name,
    variant,
    color: _mascotNormalizeHex(row.color, '#a855f7'),
    stops: MASCOT_CUSTOM_GRAD_DEFAULT.map((fb, i) => _mascotNormalizeHex(stopsIn[i], fb)),
  };
  if (row.shape) out.shape = mascotShapeFromString(row.shape);
  if (row.cos && typeof row.cos === 'object') {
    const cos = {};
    MASCOT_COS_KEYS.forEach((part) => {
      const v = mbMascotCosValue(part, row.cos[part]);
      if (v) cos[part] = v;
    });
    if (Object.keys(cos).length) out.cos = cos;
  }
  if (row.col && typeof row.col === 'object') {
    const col = {};
    MASCOT_COS_COLOR_PARTS.forEach((part) => {
      if (!Object.prototype.hasOwnProperty.call(row.col, part)) return;
      col[part] = _mascotNormalizeHex(row.col[part], '');
    });
    if (Object.keys(col).length) out.col = col;
  }
  return out;
}

function mbMascotStyleBook() {
  try {
    const raw = JSON.parse(getMascotPref(MASCOT_STYLE_KEY, '[]') || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.map(mbMascotStyleOk).filter(Boolean).slice(0, MASCOT_STYLE_MAX);
  } catch (e) {
    return [];
  }
}

function mbWriteMascotStyleBook(rows) {
  const clean = (Array.isArray(rows) ? rows : []).map(mbMascotStyleOk).filter(Boolean).slice(0, MASCOT_STYLE_MAX);
  setMascotPref(MASCOT_STYLE_KEY, JSON.stringify(clean));
}

function mbMascotStyleSwatch(row) {
  const stops = row.variant === 'custom'
    ? row.stops
    : _mascotBodyStops(row.variant === 'random' ? 'aurora' : row.variant, _mascotHexToHue(row.color), row.stops);
  return `linear-gradient(90deg, ${stops[0]}, ${stops[1]}, ${stops[2]}, ${stops[3]})`;
}

function mbPaintMascotStyleBook() {
  const list = document.getElementById('s-mascot-style-list');
  if (!list) return;
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v) => String(v ?? '');
  const de = typeof currentLang !== 'undefined' && currentLang === 'de';
  const book = mbMascotStyleBook();
  if (!book.length) {
    const empty = de ? 'Noch kein gespeicherter Stil.' : 'Henüz kayıtlı stil yok.';
    list.innerHTML = `<span style="font-size:10px;color:var(--text-3);" data-tr="Henüz kayıtlı stil yok." data-de="Noch kein gespeicherter Stil.">${empty}</span>`;
    return;
  }
  const delLabel = de ? 'Löschen' : 'Sil';
  list.innerHTML = book.map((row) => `<span class="mascot-style-item"><button type="button" class="mascot-style-chip" data-style-id="${esc(row.id)}"><span class="mascot-style-swatch" style="background:${mbMascotStyleSwatch(row)}"></span><span>${esc(row.name)}</span></button><button type="button" class="mascot-style-del" data-style-del="${esc(row.id)}" aria-label="${esc(delLabel)}"><span data-tr="Sil" data-de="Löschen">${delLabel}</span></button></span>`).join('');
}

function mbSaveMascotStyle() {
  const input = document.getElementById('s-mascot-style-name');
  const name = String(input?.value || '').trim().slice(0, 24);
  const say = (key, fallback) => (typeof t === 'function' ? t(key) : fallback);
  if (!name) {
    toast(say('dial.mascot_style_need', 'Stil adı yaz'), 'warn');
    return;
  }
  const vRaw = String(document.getElementById('s-mascot-variant')?.value || 'aurora').toLowerCase();
  const variant = vRaw === 'random' || MASCOT_VARIANT_OFFSETS[vRaw] ? vRaw : 'aurora';
  const color = _mascotNormalizeHex(document.getElementById('s-mascot-color')?.value, '#a855f7');
  const stops = _mascotCustomStopsFromForm();
  const book = mbMascotStyleBook();
  const key = name.toLocaleLowerCase('tr');
  const hit = book.find((row) => row.name.toLocaleLowerCase('tr') === key);
  if (!hit && book.length >= MASCOT_STYLE_MAX) {
    toast(say('dial.mascot_style_full', 'En fazla 8 stil'), 'warn');
    return;
  }
  const id = hit?.id || Math.random().toString(36).slice(2, 10);
  const next = mbMascotStyleOk({ id, name, variant, color, stops, ...mbMascotLookFromForm() });
  if (!next) return;
  const rest = book.filter((row) => row.id !== next.id && row.name.toLocaleLowerCase('tr') !== key);
  setMascotPref('mb_mascot_variant', variant);
  setMascotPref('mb_mascot_color', color);
  stops.forEach((hexStop, i) => setMascotPref(`mb_mascot_grad_${i}`, hexStop));
  if (next.shape) setMascotPref('mb_mascot_shape', next.shape);
  if (next.cos) {
    MASCOT_COS_KEYS.forEach((part) => {
      if (next.cos[part]) setMascotPref(`mb_mascot_cos_${part}`, next.cos[part]);
    });
  }
  if (next.col) {
    MASCOT_COS_COLOR_PARTS.forEach((part) => {
      if (Object.prototype.hasOwnProperty.call(next.col, part)) {
        setMascotPref(`mb_mascot_cos_${part}_color`, next.col[part] || '');
      }
    });
  }
  if (variant === 'random') _mascotVariantRandResolved = '';
  mbWriteMascotStyleBook([next, ...rest]);
  if (input) input.value = '';
  mbPaintMascotStyleBook();
  applyMascotTheme();
  toast(say('dial.mascot_style_saved', 'Stil kaydedildi'), 'ok');
}

function mbApplyMascotStyle(id) {
  const row = mbMascotStyleBook().find((item) => item.id === String(id || ''));
  if (!row) return;
  setMascotPref('mb_mascot_variant', row.variant);
  setMascotPref('mb_mascot_color', row.color);
  row.stops.forEach((hexStop, i) => setMascotPref(`mb_mascot_grad_${i}`, hexStop));
  if (row.shape) setMascotPref('mb_mascot_shape', row.shape);
  if (row.cos) {
    MASCOT_COS_KEYS.forEach((part) => {
      if (row.cos[part]) setMascotPref(`mb_mascot_cos_${part}`, row.cos[part]);
    });
    _mascotCosRandCache = {};
  }
  if (row.col) {
    MASCOT_COS_COLOR_PARTS.forEach((part) => {
      if (Object.prototype.hasOwnProperty.call(row.col, part)) {
        setMascotPref(`mb_mascot_cos_${part}_color`, row.col[part] || '');
      }
    });
  }
  if (row.variant === 'random') _mascotVariantRandResolved = '';
  loadMascotSettingsForm();
  toast(typeof t === 'function' ? t('dial.mascot_style_on') : 'Stil uygulandı', 'ok');
}

function mbDeleteMascotStyle(id) {
  mbWriteMascotStyleBook(mbMascotStyleBook().filter((row) => row.id !== String(id || '')));
  mbPaintMascotStyleBook();
}

function mbFlattenMascotColor() {
  const color = _mascotNormalizeHex(document.getElementById('s-mascot-color')?.value, '#a855f7');
  const v = document.getElementById('s-mascot-variant');
  if (v) v.value = 'custom';
  for (let i = 0; i < 4; i += 1) {
    const el = document.getElementById(`s-mascot-grad-${i}`);
    if (el) el.value = color;
  }
  setMascotPref('mb_mascot_variant', 'custom');
  setMascotPref('mb_mascot_color', color);
  for (let i = 0; i < 4; i += 1) setMascotPref(`mb_mascot_grad_${i}`, color);
  _syncMascotCustomGradPanel();
  applyMascotTheme();
  toast(typeof t === 'function' ? t('dial.mascot_style_flat') : 'Ana renk düz uygulandı', 'ok');
}

function mbWireMascotStyleBook() {
  const list = document.getElementById('s-mascot-style-list');
  if (!list || list.dataset.wired) return;
  list.dataset.wired = '1';
  list.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target : e.target?.parentElement;
    const del = el?.closest?.('[data-style-del]');
    if (del) {
      mbDeleteMascotStyle(del.getAttribute('data-style-del'));
      return;
    }
    const chip = el?.closest?.('[data-style-id]');
    if (chip) mbApplyMascotStyle(chip.getAttribute('data-style-id'));
  });
}

const MASCOT_SHAPES = new Set([
  'blob',
  'circle',
  'squircle',
  'square',
  'pill',
  'hex',
  'diamond',
  'star',
  'heart',
  'droplet',
  'ring',
  /* dinamik / canlı */
  'pulse',
  'wave',
  'ripple',
  'morph',
  /* ek statik */
  'cloud',
  'egg',
  'pebble',
  'clover',
  'leaf',
  'moon',
  'sun',
  'bolt',
  'gem',
  'shield',
  'flower',
  'ticket',
  'bow',
]);

function mascotShapeFromString(val) {
  const s = String(val || 'blob').toLowerCase();
  return MASCOT_SHAPES.has(s) ? s : 'blob';
}

function _mascotHexToRgb(hex) {
  const s = String(hex || '')
    .replace('#', '')
    .trim();
  if (s.length === 3) {
    return {
      r: parseInt(s[0] + s[0], 16),
      g: parseInt(s[1] + s[1], 16),
      b: parseInt(s[2] + s[2], 16),
    };
  }
  if (s.length !== 6) return { r: 168, g: 85, b: 247 };
  return {
    r: parseInt(s.slice(0, 2), 16),
    g: parseInt(s.slice(2, 4), 16),
    b: parseInt(s.slice(4, 6), 16),
  };
}

function _mascotRgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

function _mascotHexToHue(hex) {
  const { r, g, b } = _mascotHexToRgb(hex);
  return Math.round(_mascotRgbToHsl(r, g, b).h);
}

function _mascotWrapHue(x) {
  let n = Math.round(x) % 360;
  if (n < 0) n += 360;
  return n;
}

/** Ayar formu / rastgele görünüş için HSL → #rrggbb */
function _mascotHslToHex(h, s, l) {
  let hh = ((Number(h) % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, Number(s))) / 100;
  const ll = Math.max(0, Math.min(100, Number(l))) / 100;
  hh /= 360;
  let r;
  let g;
  let b;
  if (ss === 0) {
    r = g = b = ll;
  } else {
    const hue2rgb = (p, q, t) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
    const p = 2 * ll - q;
    r = hue2rgb(p, q, hh + 1 / 3);
    g = hue2rgb(p, q, hh);
    b = hue2rgb(p, q, hh - 1 / 3);
  }
  const toHex = (x) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function _mascotPickRandomSelectValue(selectId) {
  const el = document.getElementById(selectId);
  if (!el?.options?.length) return '';
  const vals = Array.from(el.options)
    .map((o) => String(o.value || ''))
    .filter((v) => v && v !== 'random');
  if (!vals.length) return '';
  return vals[Math.floor(Math.random() * vals.length)];
}

/** Ayarlardaki tüm renk + kozmetik seçeneklerini rastgele doldurur (gezinme ayarlarına dokunmaz). */
function randomizeMascotAppearance() {
  const mainHue = Math.floor(Math.random() * 360);
  const hex = _mascotHslToHex(mainHue, 58 + Math.floor(Math.random() * 32), 44 + Math.floor(Math.random() * 20));
  const breakHue = _mascotWrapHue(mainHue + 35 + Math.floor(Math.random() * 90));
  const breakHex = _mascotHslToHex(breakHue, 52 + Math.floor(Math.random() * 36), 48 + Math.floor(Math.random() * 16));
  const angryHue = _mascotWrapHue(mainHue - 40 + Math.floor(Math.random() * 80));
  const angryHex = _mascotHslToHex(angryHue, 62 + Math.floor(Math.random() * 30), 44 + Math.floor(Math.random() * 18));

  _mascotVariantRandResolved = '';
  const variant =
    Math.random() < 0.34 ? 'random' : _mascotPickRandomSelectValue('s-mascot-variant') || 'aurora';
  const shapeRaw = _mascotPickRandomSelectValue('s-mascot-shape') || 'blob';
  const shape = mascotShapeFromString(shapeRaw);

  setMascotPref('mb_mascot_color', hex);
  setMascotPref('mb_mascot_break_color', breakHex);
  setMascotPref('mb_mascot_angry_color', angryHex);
  setMascotPref('mb_mascot_variant', variant);
  setMascotPref('mb_mascot_shape', shape);
  setMascotPref('mb_mascot_cos_eye', _mascotPickRandomSelectValue('s-mascot-cos-eye') || 'none');
  setMascotPref('mb_mascot_cos_brow', _mascotPickRandomSelectValue('s-mascot-cos-brow') || 'none');
  setMascotPref('mb_mascot_cos_stache', _mascotPickRandomSelectValue('s-mascot-cos-stache') || 'none');
  setMascotPref('mb_mascot_cos_mouth', _mascotPickRandomSelectValue('s-mascot-cos-mouth') || 'none');
  setMascotPref('mb_mascot_cos_nose', _mascotPickRandomSelectValue('s-mascot-cos-nose') || 'none');
  setMascotPref('mb_mascot_cos_hat', _mascotPickRandomSelectValue('s-mascot-cos-hat') || 'none');
  setMascotPref('mb_mascot_cos_outfit', _mascotPickRandomSelectValue('s-mascot-cos-outfit') || 'none');
  setMascotPref('mb_mascot_cos_earring', _mascotPickRandomSelectValue('s-mascot-cos-earring') || 'none');
  setMascotPref('mb_mascot_cos_makeup', _mascotPickRandomSelectValue('s-mascot-cos-makeup') || 'none');
  setMascotPref('mb_mascot_cos_hair', _mascotPickRandomSelectValue('s-mascot-cos-hair') || 'none');
  for (const part of MASCOT_COS_COLOR_PARTS) {
    const hx = _mascotHslToHex(
      Math.floor(Math.random() * 360),
      38 + Math.floor(Math.random() * 48),
      32 + Math.floor(Math.random() * 38),
    );
    setMascotPref(`mb_mascot_cos_${part}_color`, hx);
  }
  MASCOT_COS_KEYS.forEach((part) => setMascotPref(`mb_mascot_cos_pin_${part}`, ''));

  try {
    loadMascotSettingsForm();
  } catch (e) {}
  applyMascotTheme();
  if (typeof syncGlobalMascotDock === 'function') syncGlobalMascotDock();
}

function _mascotUserScope() {
  return String(currentUser?.id || 'anon');
}

function _mascotLsKey(base) {
  return `${base}_${_mascotUserScope()}`;
}

function getMascotPref(base, fallback = '') {
  const key = _mascotLsKey(base);
  const scoped = localStorage.getItem(key);
  if (scoped !== null && scoped !== undefined && scoped !== '') return scoped;
  const legacy = localStorage.getItem(base);
  if (legacy !== null && legacy !== undefined && legacy !== '') {
    localStorage.setItem(key, legacy);
    return legacy;
  }
  return fallback;
}

function setMascotPref(base, value) {
  localStorage.setItem(_mascotLsKey(base), String(value ?? ''));
  if (typeof mbQueueUiPrefSave === 'function') mbQueueUiPrefSave();
}

function getMascotAgeCoeff() {
  const fromFirm = Number(window._firmDialerSettings?.mascot_age_coeff || 10);
  if (Number.isFinite(fromFirm) && fromFirm > 0) return fromFirm;
  return 10;
}

function getMascotWanderPct() {
  const n = Number(getMascotPref('mb_mascot_wander_pct', '35'));
  if (!Number.isFinite(n)) return 35;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Varsayılan kapalı. Açıkken mesafe ve hız kaydırıcıları geçerli olur. */
function isMascotWanderEnabled() {
  return getMascotPref('mb_mascot_wander_on', '0') === '1';
}

function _syncMascotWanderControls() {
  const on = document.getElementById('s-mascot-wander-on');
  const box = document.getElementById('s-mascot-wander-sliders');
  if (!box) return;
  const enabled = !!(on && on.checked);
  box.style.opacity = enabled ? '' : '0.45';
  box.querySelectorAll('input').forEach((el) => {
    el.disabled = !enabled;
  });
}

/** Ayarlardan maskot boyutu: 50–150 → 0.5–1.5 (performans büyümesi ile çarpılır) */
function getMascotUserScalePct() {
  const n = Number(getMascotPref('mb_mascot_user_scale', '100'));
  if (!Number.isFinite(n)) return 100;
  return Math.max(50, Math.min(150, Math.round(n)));
}

function getMascotUserScaleMul() {
  return getMascotUserScalePct() / 100;
}

const MASCOT_COS_KEYS = ['eye', 'brow', 'stache', 'mouth', 'nose', 'hat', 'outfit', 'earring', 'makeup', 'hair'];

const MASCOT_COS_COLOR_PARTS = ['eye', 'brow', 'stache', 'mouth', 'nose', 'hat', 'outfit', 'earring', 'makeup', 'hair'];

const MASCOT_CCOL_PLACEHOLDER = '#64748b';

/** Eski kayıtlı değerler → yeni bıyık / ağız anahtarları */
const MASCOT_COS_LEGACY = {
  stache: {
    shadow: 'silk',
    pencil: 'gentle',
    chevron: 'twirl',
    horseshoe: 'crescent',
    handlebar: 'dapper',
    walrus: 'velvet',
    toothbrush: 'painter',
    zapata: 'film',
  },
  mouth: {
    smile: 'beam',
    grin: 'laugh',
    smirk: 'playful',
    flat: 'cool',
    ooh: 'tiny',
    tongue: 'playful',
    line: 'cool',
    kiss: 'smitten',
  },
};

/** Rastgele seçenek: sayfa yükünde bir kez çözülür (yenilemede yeniden). */
const MASCOT_COS_RANDOM_POOLS = {
  eye: ['none', 'logo', 'sparkle', 'anime', 'sleepy', 'wink', 'shy', 'big', 'star', 'glow', 'retro', 'softsquare'],
  brow: ['none', 'thin', 'soft', 'arch', 'thick', 'wispy', 'bold', 'angry', 'straight', 'curved'],
  stache: ['none', 'silk', 'gentle', 'twirl', 'dapper', 'velvet', 'painter', 'crescent', 'film', 'sombrero'],
  mouth: ['none', 'beam', 'soft', 'laugh', 'smitten', 'playful', 'tiny', 'pout', 'cool', 'dreamy'],
  nose: ['none', 'dot', 'oval', 'button', 'tiny', 'upturned', 'pierced'],
  hat: ['none', 'cap', 'beanie', 'tophat', 'crown', 'headband', 'cat', 'party', 'wizard'],
  outfit: ['none', 'bowtie', 'necktie', 'scarf', 'badge', 'collar', 'pearls', 'ribbon', 'vest'],
  earring: ['none', 'stud', 'hoop', 'pearl', 'drop', 'crystal', 'heart'],
  makeup: ['none', 'blush', 'glow', 'freckles', 'liner', 'sparkle', 'cute'],
  hair: ['none', 'bob', 'short', 'long', 'braid', 'bun', 'pony', 'pixie', 'waves', 'slick', 'mohawk', 'afro', 'spikes', 'curly', 'side'],
};

let _mascotCosRandCache = {};

function mbMascotHasPref(base) {
  try {
    const scoped = localStorage.getItem(_mascotLsKey(base));
    if (scoped !== null && scoped !== '') return true;
    const legacy = localStorage.getItem(base);
    return legacy !== null && legacy !== '';
  } catch (e) {
    return false;
  }
}

const MB_MASCOT_DEFAULT = {
  eye: 'logo', shape: 'blob', color: '', mouth: 'none', brow: 'none',
  eyeL: '#f8fafc', eyeR: '#2563eb', eyeSize: 100, eyeGap: 3, eyeY: 34, eyeTilt: -28
};
let mbMascotDefaultLive = { ...MB_MASCOT_DEFAULT };

function mbMascotDefaultLook() {
  return mbMascotDefaultLive;
}

function mbMascotLogoEyePaint(root, cfg) {
  if (!root || !cfg) return;
  root.style.setProperty('--logo-eye-l', cfg.l);
  root.style.setProperty('--logo-eye-r', cfg.r);
  root.style.setProperty('--logo-eye-scale', String(cfg.size / 100));
  root.style.setProperty('--logo-eye-gap', cfg.gap + 'px');
  root.style.setProperty('--logo-eye-y', cfg.y + '%');
  root.style.setProperty('--logo-eye-tilt', cfg.tilt + 'deg');
}

function mbMascotLogoEyeCfg() {
  const d = mbMascotDefaultLook();
  const hex = (key, fallback) => {
    if (!mbMascotHasPref(key)) return fallback;
    const v = String(getMascotPref(key, '') || '');
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback;
  };
  const num = (key, fallback, min, max) => {
    if (!mbMascotHasPref(key)) return fallback;
    const n = Number(getMascotPref(key, ''));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  return {
    l: hex('mb_mascot_logo_l', d.eyeL || '#f8fafc'),
    r: hex('mb_mascot_logo_r', d.eyeR || '#2563eb'),
    size: num('mb_mascot_logo_size', d.eyeSize || 100, 60, 170),
    gap: num('mb_mascot_logo_gap', d.eyeGap ?? 3, 0, 16),
    y: num('mb_mascot_logo_y', d.eyeY || 34, 18, 56),
    tilt: num('mb_mascot_logo_tilt', d.eyeTilt ?? -28, -70, 30)
  };
}

function mbMascotLogoEyeApply() {
  const cfg = mbMascotLogoEyeCfg();
  document.querySelectorAll('.mascot-theme-root:not([data-mascot-fixed])').forEach((root) => {
    mbMascotLogoEyePaint(root, cfg);
  });
}

function mbMascotLogoEyeSyncPanel() {
  const box = document.getElementById('s-mascot-logo-eye');
  const eye = document.getElementById('s-mascot-cos-eye');
  if (box) box.hidden = !(eye && eye.value === 'logo');
  const def = document.getElementById('mascot-def-logo-eye');
  const defEye = document.getElementById('mascot-def-eye');
  if (def) def.hidden = !!(defEye && defEye.value && defEye.value !== 'logo');
}

function mbMascotLogoEyeFillForm() {
  const cfg = mbMascotLogoEyeCfg();
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value;
  };
  set('s-mascot-logo-l', cfg.l);
  set('s-mascot-logo-r', cfg.r);
  set('s-mascot-logo-size', String(cfg.size));
  set('s-mascot-logo-gap', String(cfg.gap));
  set('s-mascot-logo-y', String(cfg.y));
  set('s-mascot-logo-tilt', String(cfg.tilt));
  mbMascotLogoEyeSyncPanel();
}

function mbMascotLogoEyeBind() {
  mbMascotLogoEyeFillForm();
  const map = {
    's-mascot-logo-l': 'mb_mascot_logo_l',
    's-mascot-logo-r': 'mb_mascot_logo_r',
    's-mascot-logo-size': 'mb_mascot_logo_size',
    's-mascot-logo-gap': 'mb_mascot_logo_gap',
    's-mascot-logo-y': 'mb_mascot_logo_y',
    's-mascot-logo-tilt': 'mb_mascot_logo_tilt'
  };
  Object.keys(map).forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const run = () => {
      setMascotPref(map[id], el.value);
      mbMascotLogoEyeApply();
    };
    el.addEventListener('input', run);
    el.addEventListener('change', run);
  });
  document.getElementById('s-mascot-cos-eye')?.addEventListener('change', mbMascotLogoEyeSyncPanel);
}

function getMascotCosmeticPref(part) {
  const base = `mb_mascot_cos_${part}`;
  let raw = '';
  if (!mbMascotHasPref(base) && (part === 'eye' || part === 'mouth' || part === 'brow')) {
    raw = String(mbMascotDefaultLook()[part] || (part === 'eye' ? 'logo' : 'none'));
  } else {
    raw = String(getMascotPref(base, '') || 'none');
  }
  let v = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'none';
  const leg = MASCOT_COS_LEGACY[part]?.[v];
  return leg || v;
}

function _rollMascotCosmeticFromPool(part) {
  const pool = MASCOT_COS_RANDOM_POOLS[part];
  if (!pool || !pool.length) return 'none';
  return pool[Math.floor(Math.random() * pool.length)];
}

/** DOM / tema için: random bir kez çekilir ve yenilemede aynı kalır. */
function getMascotCosmeticApplied(part) {
  const raw = getMascotCosmeticPref(part);
  if (raw !== 'random') return raw;
  const pool = MASCOT_COS_RANDOM_POOLS[part] || [];
  const pinned = String(getMascotPref(`mb_mascot_cos_pin_${part}`, '') || '');
  if (pinned && pool.includes(pinned)) return pinned;
  const next = _rollMascotCosmeticFromPool(part);
  setMascotPref(`mb_mascot_cos_pin_${part}`, next);
  return next;
}

function applyMascotCosmetics() {
  const attrs = {};
  for (const k of MASCOT_COS_KEYS) {
    attrs[`data-mascot-${k}`] = getMascotCosmeticApplied(k);
  }
  document.querySelectorAll('.mascot-theme-root:not([data-mascot-fixed])').forEach((root) => {
    for (const [attr, val] of Object.entries(attrs)) {
      root.setAttribute(attr, val);
    }
  });
}

function getMascotCosmeticColorPref(part) {
  const v = String(getMascotPref(`mb_mascot_cos_${part}_color`, '') || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v : '';
}

function applyMascotCosmeticColors() {
  document.querySelectorAll('.mascot-theme-root:not([data-mascot-fixed])').forEach((root) => {
    for (const p of MASCOT_COS_COLOR_PARTS) {
      const hex = getMascotCosmeticColorPref(p);
      if (hex) root.style.setProperty(`--cos-${p}-color`, hex);
      else root.style.removeProperty(`--cos-${p}-color`);
    }
  });
  mbMascotLogoEyeApply();
}

function _syncMascotCosColorInputsFromPrefs() {
  for (const part of MASCOT_COS_COLOR_PARTS) {
    const el = document.getElementById(`s-mascot-ccol-${part}`);
    if (!el) continue;
    const raw = getMascotCosmeticColorPref(part);
    el.value = raw || MASCOT_CCOL_PLACEHOLDER;
    el.dataset.cosInherit = raw ? '' : '1';
  }
}

/** 0 = neredeyse duruyor, 100 = hızlı */
function getMascotWanderSpeedPct() {
  const n = Number(getMascotPref('mb_mascot_wander_speed', '22'));
  if (!Number.isFinite(n)) return 22;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function getMascotShape() {
  if (typeof mbMascotHasPref === 'function' && !mbMascotHasPref('mb_mascot_shape')) {
    return mascotShapeFromString(mbMascotDefaultLook().shape || 'blob');
  }
  return mascotShapeFromString(getMascotPref('mb_mascot_shape', 'blob'));
}

function applyMascotShape() {
  const s = getMascotShape();
  document.querySelectorAll('.mascot-theme-root:not([data-mascot-fixed])').forEach((el) => {
    el.setAttribute('data-mascot-shape', s);
  });
}

function _mascotAnchorCenterPx(gm) {
  const x = parseFloat(String(gm.style.left || '0').replace('px', '')) || 0;
  const y = parseFloat(String(gm.style.top || '0').replace('px', '')) || 0;
  return { x, y };
}

/** Bırakılan noktadan viewport kenarına kadar (kenar payı ile) tam ofset aralığı. */
function _mascotWanderBoundsFromViewport(gm) {
  const t = 1;
  const edge = 12;
  const animPad = 18;
  const bubbleBelow = 58;
  let halfW = 40;
  let halfH = 44;
  try {
    const blob = gm.querySelector('.cust-empty-blob');
    const el = blob || gm.querySelector('.cust-empty-mascot');
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 8) halfW = (r.width / 2) * 1.12 + animPad * 0.35;
      if (r.height > 8) halfH = (r.height / 2) * 1.12 + animPad * 0.35 + bubbleBelow * 0.45;
    }
  } catch (e) {}
  halfW += animPad;
  halfH += animPad + bubbleBelow * 0.55;
  const { x: Px, y: Py } = _mascotAnchorCenterPx(gm);
  const vw = Number(window.innerWidth) || 800;
  const vh = Number(window.innerHeight) || 600;
  /* Tüm sekmelerde aynı: gezinme alanı viewport (dialer paneline sıkıştırma yok). */
  const dl = 0;
  const dt = 0;
  const dr = vw;
  const db = vh;
  const minCx = dl + edge + halfW;
  const maxCx = dr - edge - halfW;
  const minCy = dt + edge + halfH;
  const maxCy = db - edge - halfH;
  if (!Number.isFinite(Px) || !Number.isFinite(Py) || maxCx <= minCx + 4 || maxCy <= minCy + 4) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }
  const fullMinX = minCx - Px;
  const fullMaxX = maxCx - Px;
  const fullMinY = minCy - Py;
  const fullMaxY = maxCy - Py;
  return {
    minX: Math.min(t * fullMinX, 0),
    maxX: Math.max(t * fullMaxX, 0),
    minY: Math.min(t * fullMinY, 0),
    maxY: Math.max(t * fullMaxY, 0),
  };
}

function isMimiOff() {
  return getMascotPref('mb_mascot_off', '0') === '1';
}

/** Gizli (mini chip) veya tamamen kapalı — konuşma / kutlama yok. */
function isMimiHidden() {
  if (isMimiOff()) return true;
  return getMascotPref('mb_mascot_hidden', '0') === '1';
}

/** Yalnız soft gizle: üst çubukta mini chip kalır. */
function isMimiSoftHidden() {
  return !isMimiOff() && getMascotPref('mb_mascot_hidden', '0') === '1';
}

function isMimiBubbleMuted() {
  return getMascotPref('mb_mascot_bubble_mute', '0') === '1';
}

const MASCOT_SAY_KINDS = ['greet', 'page', 'cheer', 'appt', 'outcome', 'break', 'hint', 'coach', 'assist'];

function getMascotClockTz() {
  const v = String(getMascotPref('mb_mascot_clock', 'berlin') || 'berlin').toLowerCase();
  return v === 'istanbul' ? 'Europe/Istanbul' : 'Europe/Berlin';
}

function mascotSpeechOn(kind) {
  if (typeof isMimiHidden === 'function' && isMimiHidden()) return false;
  if (isMimiBubbleMuted()) return false;
  const k = String(kind || '').replace(/[^a-z]/g, '');
  if (!k) return true;
  return getMascotPref(`mb_mascot_say_${k}`, '1') !== '0';
}

function _syncMascotSayControls() {
  const master = document.getElementById('s-mascot-say-on');
  const list = document.getElementById('s-mascot-say-list');
  const on = master ? !!master.checked : !isMimiBubbleMuted();
  if (list) {
    list.style.opacity = on ? '' : '0.45';
    list.querySelectorAll('input').forEach((el) => {
      el.disabled = !on;
    });
  }
}

function toggleMimiBubbleMute() {
  const next = isMimiBubbleMuted() ? '0' : '1';
  setMascotPref('mb_mascot_bubble_mute', next);
  const master = document.getElementById('s-mascot-say-on');
  if (master) master.checked = next !== '1';
  _syncMascotSayControls();
  if (next === '1') {
    stopCustEmptyCoach();
    const bubble = document.getElementById('cust-empty-bubble');
    if (bubble) {
      bubble.style.display = 'none';
      bubble.classList.remove('cust-empty-bubble--pop');
    }
  } else if (!isMimiHidden()) {
    startCustEmptyCoach();
  }
  refreshGlobalMascotInfoPanel();
}

function _applyMascotVarsToEl(el, baseHue, variantKey, opts = {}) {
  if (!el || !el.style) return;
  const anchor = MASCOT_VARIANT_ANCHOR[variantKey];
  const hue = anchor == null ? baseHue : anchor;
  const offs = MASCOT_VARIANT_OFFSETS[variantKey] || MASCOT_VARIANT_OFFSETS.aurora;
  const d = offs.map((o) => _mascotWrapHue(hue + o));
  d.forEach((v, i) => el.style.setProperty(`--m-d${i}`, String(v)));
  const stops = _mascotBodyStops(variantKey, baseHue, opts.stops);
  stops.forEach((c, i) => el.style.setProperty(`--m-c${i}`, c));
  const bored = [18, 8, -4, -16];
  bored.forEach((o, i) => el.style.setProperty(`--m-b${i}`, String(_mascotWrapHue(hue + o))));
  const angryHue = Number(opts.angryHue);
  const breakHue = Number(opts.breakHue);
  const angryAnc = Number.isFinite(angryHue) ? _mascotWrapHue(angryHue) : _mascotWrapHue(baseHue * 0.26 + 11 * 0.74);
  const angryOff = [16, 5, -7, -18];
  angryOff.forEach((o, i) => el.style.setProperty(`--m-a${i}`, String(_mascotWrapHue(angryAnc + o))));
  const breakAnc = Number.isFinite(breakHue) ? _mascotWrapHue(breakHue) : _mascotWrapHue(baseHue * 0.2 + 216 * 0.8);
  const brkOff = [12, 2, -8, -18];
  brkOff.forEach((o, i) => el.style.setProperty(`--m-k${i}`, String(_mascotWrapHue(breakAnc + o))));
}

function formatMascotSpokenLine(msg) {
  return msg;
}

function applyMascotTheme() {
  const ownColor = mbMascotHasPref('mb_mascot_color') ? getMascotPref('mb_mascot_color', '') : '';
  const hex = ownColor || mbMascotDefaultLook().color || '#a855f7';
  const variant = resolveMascotVariantKeyFromPref();
  const breakHex = getMascotPref('mb_mascot_break_color', '#4f8cff') || '#4f8cff';
  const angryHex = getMascotPref('mb_mascot_angry_color', '#ff5b55') || '#ff5b55';
  const h = _mascotHexToHue(hex);
  const breakHue = _mascotHexToHue(breakHex);
  const angryHue = _mascotHexToHue(angryHex);
  const stops = getMascotCustomStops();
  const cust = document.getElementById('cust-empty');
  const prev = document.getElementById('settings-mascot-preview-wrap');
  const gm = document.getElementById('global-mascot');
  if (cust) _applyMascotVarsToEl(cust, h, variant, { breakHue, angryHue, stops });
  if (prev) _applyMascotVarsToEl(prev, h, variant, { breakHue, angryHue, stops });
  if (gm) _applyMascotVarsToEl(gm, h, variant, { breakHue, angryHue, stops });
  if (prev) prev.style.setProperty('--mascot-user-scale', String(getMascotUserScaleMul()));
  applyMascotShape();
  applyMascotCosmetics();
  applyMascotCosmeticColors();
  _applyMascotMoodColorFlag();
  _applyMascotCallHeatFlag();
  if (typeof updateCustEmptyMascotScale === 'function') updateCustEmptyMascotScale();
  updateMascotNameLabel();
}

function applyMascotThemeLiveFromForm() {
  const c = document.getElementById('s-mascot-color');
  const v = document.getElementById('s-mascot-variant');
  const bk = document.getElementById('s-mascot-break-color');
  const ag = document.getElementById('s-mascot-angry-color');
  const sh = document.getElementById('s-mascot-shape');
  if (!c || !v) {
    applyMascotTheme();
    return;
  }
  const h = _mascotHexToHue(c.value);
  const breakHue = _mascotHexToHue(bk?.value || '#4f8cff');
  const angryHue = _mascotHexToHue(ag?.value || '#ff5b55');
  const cust = document.getElementById('cust-empty');
  const prev = document.getElementById('settings-mascot-preview-wrap');
  const gm = document.getElementById('global-mascot');
  const vKey = resolveMascotVariantKeyFromFormValue(v.value);
  const stops = _mascotCustomStopsFromForm();
  if (cust) _applyMascotVarsToEl(cust, h, vKey, { breakHue, angryHue, stops });
  if (prev) _applyMascotVarsToEl(prev, h, vKey, { breakHue, angryHue, stops });
  if (gm) _applyMascotVarsToEl(gm, h, vKey, { breakHue, angryHue, stops });
  const sc = document.getElementById('s-mascot-user-scale');
  const mul = sc ? Math.max(0.5, Math.min(1.5, Number(sc.value) / 100 || 1)) : getMascotUserScaleMul();
  if (prev) prev.style.setProperty('--mascot-user-scale', String(mul));
  if (sh) {
    const sVal = mascotShapeFromString(sh.value);
    document.querySelectorAll('.mascot-theme-root:not([data-mascot-fixed])').forEach((el) => el.setAttribute('data-mascot-shape', sVal));
  }
  if (typeof updateCustEmptyMascotScale === 'function') updateCustEmptyMascotScale();
  applyMascotCosmetics();
  applyMascotCosmeticColors();
}

function updateMascotNameLabel() {
  const tag = document.getElementById('cust-empty-mascot-tag');
  if (!tag) return;
  tag.textContent = '';
  tag.style.display = 'none';
  refreshGlobalMascotInfoPanel();
}

let _mascotSettingsFormWired = false;

function loadMascotSettingsForm() {
  const n = document.getElementById('s-mascot-name');
  const c = document.getElementById('s-mascot-color');
  const v = document.getElementById('s-mascot-variant');
  const bk = document.getElementById('s-mascot-break-color');
  const ag = document.getElementById('s-mascot-angry-color');
  const won = document.getElementById('s-mascot-wander-on');
  const wd = document.getElementById('s-mascot-wander');
  const ws = document.getElementById('s-mascot-wander-speed');
  const sc = document.getElementById('s-mascot-user-scale');
  const sh = document.getElementById('s-mascot-shape');
  const cosEye = document.getElementById('s-mascot-cos-eye');
  const cosBrow = document.getElementById('s-mascot-cos-brow');
  const cosStache = document.getElementById('s-mascot-cos-stache');
  const cosMouth = document.getElementById('s-mascot-cos-mouth');
  const cosNose = document.getElementById('s-mascot-cos-nose');
  const cosHat = document.getElementById('s-mascot-cos-hat');
  const cosOutfit = document.getElementById('s-mascot-cos-outfit');
  const cosEarring = document.getElementById('s-mascot-cos-earring');
  const cosMakeup = document.getElementById('s-mascot-cos-makeup');
  const cosHair = document.getElementById('s-mascot-cos-hair');
  const coef = document.getElementById('s-mascot-age-coef');
  const coefHint = document.getElementById('s-mascot-age-coef-hint');
  if (!n || !c || !v) return;
  const en = document.getElementById('s-mascot-enabled');
  if (en) en.checked = !isMimiOff();
  n.value = getMascotPref('mb_mascot_name', '');
  c.value = getMascotPref('mb_mascot_color', '#a855f7');
  v.value = getMascotPref('mb_mascot_variant', 'aurora');
  getMascotCustomStops().forEach((hexStop, i) => {
    const gel = document.getElementById(`s-mascot-grad-${i}`);
    if (gel) gel.value = hexStop;
  });
  _syncMascotCustomGradPanel();
  if (bk) bk.value = getMascotPref('mb_mascot_break_color', '#4f8cff');
  if (ag) ag.value = getMascotPref('mb_mascot_angry_color', '#ff5b55');
  if (won) won.checked = isMascotWanderEnabled();
  if (wd) wd.value = String(getMascotWanderPct());
  if (ws) ws.value = String(getMascotWanderSpeedPct());
  _syncMascotWanderControls();
  if (sc) sc.value = String(getMascotUserScalePct());
  if (sh) sh.value = getMascotShape();
  if (cosEye) cosEye.value = getMascotCosmeticPref('eye');
  if (cosBrow) cosBrow.value = getMascotCosmeticPref('brow');
  if (cosStache) cosStache.value = getMascotCosmeticPref('stache');
  if (cosMouth) cosMouth.value = getMascotCosmeticPref('mouth');
  if (cosNose) cosNose.value = getMascotCosmeticPref('nose');
  if (cosHat) cosHat.value = getMascotCosmeticPref('hat');
  if (cosOutfit) cosOutfit.value = getMascotCosmeticPref('outfit');
  if (cosEarring) cosEarring.value = getMascotCosmeticPref('earring');
  if (cosMakeup) cosMakeup.value = getMascotCosmeticPref('makeup');
  if (cosHair) cosHair.value = getMascotCosmeticPref('hair');
  _syncMascotCosColorInputsFromPrefs();
  const role = currentUser?.role || '';
  const adminLike = ['firm_admin', 'admin', 'super_admin'].includes(role);
  if (coef) {
    coef.value = String(getMascotAgeCoeff());
    coef.disabled = !adminLike;
    coef.style.opacity = adminLike ? '' : '0.65';
  }
  if (coefHint) {
    coefHint.textContent = adminLike
      ? 'Firma geneli katsayıdır.'
      : 'Bu katsayıyı sadece admin değiştirebilir.';
  }
  const mood = document.getElementById('s-mascot-mood-color');
  if (mood) mood.checked = isMascotMoodColorOn();
  _syncMascotMoodColorControls();
  const heat = document.getElementById('s-mascot-call-heat');
  if (heat) heat.checked = isMascotCallHeatOn();
  _applyMascotCallHeatFlag();
  const clock = document.getElementById('s-mascot-clock');
  if (clock) clock.value = String(getMascotPref('mb_mascot_clock', 'berlin') || 'berlin') === 'istanbul' ? 'istanbul' : 'berlin';
  const sayOn = document.getElementById('s-mascot-say-on');
  if (sayOn) sayOn.checked = !isMimiBubbleMuted();
  MASCOT_SAY_KINDS.forEach((kind) => {
    const box = document.getElementById(`s-mascot-say-${kind}`);
    if (box) box.checked = getMascotPref(`mb_mascot_say_${kind}`, '1') !== '0';
  });
  _syncMascotSayControls();
  mbMascotLogoEyeFillForm();
  mbPaintMascotStyleBook();
  mbWireMascotStyleBook();
  if (currentUser?.firm_id) {
    loadFirmDialerSettingsCache().then(() => {
      if (coef) coef.value = String(getMascotAgeCoeff());
      refreshGlobalMascotInfoPanel();
    }).catch(() => {});
  }
  applyMascotTheme();
  if (_mascotSettingsFormWired) return;
  _mascotSettingsFormWired = true;
  const onLive = () => {
    applyMascotThemeLiveFromForm();
    const tag = document.getElementById('cust-empty-mascot-tag');
    if (tag) {
      tag.textContent = '';
      tag.style.display = 'none';
    }
    refreshGlobalMascotInfoPanel();
  };
  c.addEventListener('input', onLive);
  v.addEventListener('change', () => {
    if (v.value === 'random') _mascotVariantRandResolved = '';
    _syncMascotCustomGradPanel();
    onLive();
  });
  for (let gi = 0; gi < 4; gi += 1) {
    const gel = document.getElementById(`s-mascot-grad-${gi}`);
    gel?.addEventListener('input', () => {
      _paintMascotCustomGradPreview();
      onLive();
    });
  }
  n.addEventListener('input', onLive);
  bk?.addEventListener('input', onLive);
  ag?.addEventListener('input', onLive);
  document.getElementById('s-mascot-mood-color')?.addEventListener('change', () => {
    const box = document.getElementById('s-mascot-mood-color');
    setMascotPref('mb_mascot_mood_color', box?.checked ? '1' : '0');
    _syncMascotMoodColorControls();
  });
  document.getElementById('s-mascot-call-heat')?.addEventListener('change', () => {
    const box = document.getElementById('s-mascot-call-heat');
    setMascotPref('mb_mascot_call_heat', box?.checked ? '1' : '0');
    _applyMascotCallHeatFlag(!!box?.checked);
  });
  document.getElementById('s-mascot-clock')?.addEventListener('change', (ev) => {
    const v = ev.target.value === 'istanbul' ? 'istanbul' : 'berlin';
    setMascotPref('mb_mascot_clock', v);
  });
  document.getElementById('s-mascot-say-on')?.addEventListener('change', () => {
    const box = document.getElementById('s-mascot-say-on');
    const on = !!box?.checked;
    setMascotPref('mb_mascot_bubble_mute', on ? '0' : '1');
    if (!on) {
      const bubble = document.getElementById('cust-empty-bubble');
      if (bubble && !document.getElementById('global-mascot')?.classList.contains('global-mascot--aria')) {
        bubble.style.display = 'none';
      }
    }
    _syncMascotSayControls();
    if (typeof refreshGlobalMascotInfoPanel === 'function') refreshGlobalMascotInfoPanel();
  });
  MASCOT_SAY_KINDS.forEach((kind) => {
    document.getElementById(`s-mascot-say-${kind}`)?.addEventListener('change', (ev) => {
      setMascotPref(`mb_mascot_say_${kind}`, ev.target.checked ? '1' : '0');
    });
  });
  won?.addEventListener('change', () => {
    setMascotPref('mb_mascot_wander_on', won.checked ? '1' : '0');
    _syncMascotWanderControls();
    if (typeof syncGlobalMascotDock === 'function') syncGlobalMascotDock();
  });
  wd?.addEventListener('input', () => {
    setMascotPref('mb_mascot_wander_pct', wd.value);
    if (typeof syncGlobalMascotDock === 'function') syncGlobalMascotDock();
  });
  sc?.addEventListener('input', () => {
    setMascotPref('mb_mascot_user_scale', sc.value);
    const prevWrap = document.getElementById('settings-mascot-preview-wrap');
    if (prevWrap) prevWrap.style.setProperty('--mascot-user-scale', String(getMascotUserScaleMul()));
    if (typeof updateCustEmptyMascotScale === 'function') updateCustEmptyMascotScale();
    if (typeof syncGlobalMascotDock === 'function') syncGlobalMascotDock();
  });
  ws?.addEventListener('input', () => {
    setMascotPref('mb_mascot_wander_speed', ws.value);
    if (typeof syncGlobalMascotDock === 'function') syncGlobalMascotDock();
  });
  sh?.addEventListener('change', () => {
    setMascotPref('mb_mascot_shape', sh.value);
    applyMascotShape();
    onLive();
  });
  const onCos = (part, el) => {
    if (!el) return;
    el.addEventListener('change', () => {
      setMascotPref(`mb_mascot_cos_${part}`, el.value || 'none');
      delete _mascotCosRandCache[part];
      applyMascotCosmetics();
    });
  };
  onCos('eye', cosEye);
  onCos('brow', cosBrow);
  onCos('stache', cosStache);
  onCos('mouth', cosMouth);
  onCos('nose', cosNose);
  onCos('hat', cosHat);
  onCos('outfit', cosOutfit);
  onCos('earring', cosEarring);
  onCos('makeup', cosMakeup);
  onCos('hair', cosHair);
  for (const part of MASCOT_COS_COLOR_PARTS) {
    const cel = document.getElementById(`s-mascot-ccol-${part}`);
    if (!cel) continue;
    cel.addEventListener('input', () => {
      delete cel.dataset.cosInherit;
      setMascotPref(`mb_mascot_cos_${part}_color`, cel.value || '');
      applyMascotCosmeticColors();
    });
    cel.addEventListener('dblclick', (e) => {
      e.preventDefault();
      setMascotPref(`mb_mascot_cos_${part}_color`, '');
      _syncMascotCosColorInputsFromPrefs();
      applyMascotCosmeticColors();
    });
  }
}

function saveMascotSettings() {
  const n = document.getElementById('s-mascot-name');
  const c = document.getElementById('s-mascot-color');
  const v = document.getElementById('s-mascot-variant');
  const bk = document.getElementById('s-mascot-break-color');
  const ag = document.getElementById('s-mascot-angry-color');
  const won = document.getElementById('s-mascot-wander-on');
  const wd = document.getElementById('s-mascot-wander');
  const ws = document.getElementById('s-mascot-wander-speed');
  const sc = document.getElementById('s-mascot-user-scale');
  const sh = document.getElementById('s-mascot-shape');
  const cosEye = document.getElementById('s-mascot-cos-eye');
  const cosBrow = document.getElementById('s-mascot-cos-brow');
  const cosStache = document.getElementById('s-mascot-cos-stache');
  const cosMouth = document.getElementById('s-mascot-cos-mouth');
  const cosNose = document.getElementById('s-mascot-cos-nose');
  const cosHat = document.getElementById('s-mascot-cos-hat');
  const cosOutfit = document.getElementById('s-mascot-cos-outfit');
  const cosEarring = document.getElementById('s-mascot-cos-earring');
  const cosMakeup = document.getElementById('s-mascot-cos-makeup');
  const cosHair = document.getElementById('s-mascot-cos-hair');
  const coef = document.getElementById('s-mascot-age-coef');
  if (!n || !c || !v) return;
  const name = String(n.value || '')
    .trim()
    .slice(0, 28);
  let hex = String(c.value || '#a855f7').trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) hex = '#a855f7';
  const vRaw = String(v.value || 'aurora').toLowerCase();
  const variant = vRaw === 'random' || MASCOT_VARIANT_OFFSETS[vRaw] ? vRaw : 'aurora';
  setMascotPref('mb_mascot_name', name);
  setMascotPref('mb_mascot_color', hex);
  setMascotPref('mb_mascot_variant', variant);
  if (variant === 'random') _mascotVariantRandResolved = '';
  _mascotCustomStopsFromForm().forEach((hexStop, i) => {
    setMascotPref(`mb_mascot_grad_${i}`, hexStop);
  });
  if (bk) setMascotPref('mb_mascot_break_color', bk.value || '#4f8cff');
  if (ag) setMascotPref('mb_mascot_angry_color', ag.value || '#ff5b55');
  const mood = document.getElementById('s-mascot-mood-color');
  if (mood) setMascotPref('mb_mascot_mood_color', mood.checked ? '1' : '0');
  const heat = document.getElementById('s-mascot-call-heat');
  if (heat) setMascotPref('mb_mascot_call_heat', heat.checked ? '1' : '0');
  const clock = document.getElementById('s-mascot-clock');
  if (clock) setMascotPref('mb_mascot_clock', clock.value === 'istanbul' ? 'istanbul' : 'berlin');
  if (won) setMascotPref('mb_mascot_wander_on', won.checked ? '1' : '0');
  if (wd) setMascotPref('mb_mascot_wander_pct', wd.value || '35');
  if (ws) setMascotPref('mb_mascot_wander_speed', ws.value || '22');
  if (sc) setMascotPref('mb_mascot_user_scale', sc.value || '100');
  if (sh) setMascotPref('mb_mascot_shape', mascotShapeFromString(sh.value));
  if (cosEye) setMascotPref('mb_mascot_cos_eye', cosEye.value || 'none');
  if (cosBrow) setMascotPref('mb_mascot_cos_brow', cosBrow.value || 'none');
  if (cosStache) setMascotPref('mb_mascot_cos_stache', cosStache.value || 'none');
  if (cosMouth) setMascotPref('mb_mascot_cos_mouth', cosMouth.value || 'none');
  if (cosNose) setMascotPref('mb_mascot_cos_nose', cosNose.value || 'none');
  if (cosHat) setMascotPref('mb_mascot_cos_hat', cosHat.value || 'none');
  if (cosOutfit) setMascotPref('mb_mascot_cos_outfit', cosOutfit.value || 'none');
  if (cosEarring) setMascotPref('mb_mascot_cos_earring', cosEarring.value || 'none');
  if (cosMakeup) setMascotPref('mb_mascot_cos_makeup', cosMakeup.value || 'none');
  if (cosHair) setMascotPref('mb_mascot_cos_hair', cosHair.value || 'none');
  for (const part of MASCOT_COS_COLOR_PARTS) {
    const cel = document.getElementById(`s-mascot-ccol-${part}`);
    if (!cel) continue;
    if (cel.dataset.cosInherit === '1') setMascotPref(`mb_mascot_cos_${part}_color`, '');
    else setMascotPref(`mb_mascot_cos_${part}_color`, cel.value || '');
  }
  applyMascotTheme();
  const role = currentUser?.role || '';
  const adminLike = ['firm_admin', 'admin', 'super_admin'].includes(role);
  const desiredCoef = Number(coef?.value || getMascotAgeCoeff());
  if (adminLike && currentUser?.firm_id && Number.isFinite(desiredCoef) && desiredCoef > 0) {
    sb(`firms?id=eq.${currentUser.firm_id}&select=settings:settings_public`)
      .then((rows) => {
        const oldSettings = rows?.[0]?.settings || {};
        const oldDialer = oldSettings?.dialer || {};
        const dialer = { ...oldDialer, mascot_age_coeff: Math.max(1, Math.min(30, desiredCoef)) };
        return sb(`firms?id=eq.${currentUser.firm_id}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: JSON.stringify({ settings: { ...oldSettings, dialer } }),
        });
      })
      .then(() => loadFirmDialerSettingsCache())
      .then(() => refreshGlobalMascotInfoPanel())
      .catch(() => {});
  }
  if (typeof ariaPaintName === 'function') ariaPaintName();
  if (typeof refreshGlobalMascotInfoPanel === 'function') refreshGlobalMascotInfoPanel();
  toast(typeof t === 'function' ? t('dial.mascot_saved') : '✓ Maskot kaydedildi', 'ok');
  if (typeof syncGlobalMascotDock === 'function') syncGlobalMascotDock();
}

try {
  window.isMimiOff = isMimiOff;
  window.isMimiSoftHidden = isMimiSoftHidden;
  window.isMimiHidden = isMimiHidden;
  window.mascotSpeechOn = mascotSpeechOn;
  window.saveMascotSettings = saveMascotSettings;
  window.loadMascotSettingsForm = loadMascotSettingsForm;
  window.applyMascotTheme = applyMascotTheme;
  window.applyMascotShape = applyMascotShape;
  window.applyMascotCosmetics = applyMascotCosmetics;
  window.applyMascotCosmeticColors = applyMascotCosmeticColors;
  window.randomizeMascotAppearance = randomizeMascotAppearance;
  window.toggleMimiBubbleMute = toggleMimiBubbleMute;
  window.mbSaveMascotStyle = mbSaveMascotStyle;
  window.mbFlattenMascotColor = mbFlattenMascotColor;
  window.mbApplyMascotStyle = mbApplyMascotStyle;
  window.mbDeleteMascotStyle = mbDeleteMascotStyle;
} catch (e) {}

function mbMascotDefaultNormalize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const pick = (part, value, fallback) => {
    const v = mbMascotCosValue(part, value) || fallback;
    return v === 'random' ? fallback : v;
  };
  const color = /^#[0-9a-fA-F]{6}$/.test(String(src.color || '')) ? String(src.color).toLowerCase() : '';
  const hex = (value, fallback) => /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? String(value).toLowerCase() : fallback;
  const num = (value, fallback, min, max) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  return {
    eye: pick('eye', src.eye, 'logo'),
    shape: mascotShapeFromString(src.shape || 'blob'),
    color,
    mouth: pick('mouth', src.mouth, 'none'),
    brow: pick('brow', src.brow, 'none'),
    eyeL: hex(src.eyeL, '#f8fafc'),
    eyeR: hex(src.eyeR, '#2563eb'),
    eyeSize: num(src.eyeSize, 100, 60, 170),
    eyeGap: num(src.eyeGap, 3, 0, 16),
    eyeY: num(src.eyeY, 34, 18, 56),
    eyeTilt: num(src.eyeTilt, -28, -70, 30)
  };
}

function mbMascotDefaultCopyOptions(fromId, toId) {
  const from = document.getElementById(fromId);
  const to = document.getElementById(toId);
  if (!from || !to) return;
  to.innerHTML = from.innerHTML;
  Array.from(to.options).forEach((opt) => {
    if (opt.value === 'random') opt.remove();
  });
}

function mbMascotDefaultPaint(cfg) {
  const look = mbMascotDefaultNormalize(cfg);
  const root = document.getElementById('mascot-default-preview');
  if (!root) return look;
  root.setAttribute('data-mascot-eye', look.eye);
  root.setAttribute('data-mascot-shape', look.shape);
  root.setAttribute('data-mascot-mouth', look.mouth);
  root.setAttribute('data-mascot-brow', look.brow);
  mbMascotLogoEyePaint(root, {
    l: look.eyeL, r: look.eyeR, size: look.eyeSize, gap: look.eyeGap, y: look.eyeY, tilt: look.eyeTilt
  });
  return look;
}

function mbMascotDefaultFill(raw) {
  const cfg = mbMascotDefaultNormalize(raw);
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value;
  };
  set('mascot-def-eye', cfg.eye);
  set('mascot-def-shape', cfg.shape);
  set('mascot-def-mouth', cfg.mouth);
  set('mascot-def-brow', cfg.brow);
  set('mascot-def-eye-l', cfg.eyeL);
  set('mascot-def-eye-r', cfg.eyeR);
  set('mascot-def-eye-size', String(cfg.eyeSize));
  set('mascot-def-eye-gap', String(cfg.eyeGap));
  set('mascot-def-eye-y', String(cfg.eyeY));
  set('mascot-def-eye-tilt', String(cfg.eyeTilt));
  const auto = document.getElementById('mascot-def-color-auto');
  const color = document.getElementById('mascot-def-color');
  if (auto) auto.checked = !cfg.color;
  if (color) {
    color.disabled = !cfg.color;
    color.value = cfg.color || '#a855f7';
  }
  mbMascotLogoEyeSyncPanel();
  mbMascotDefaultPaint(cfg);
}

function mbMascotDefaultFromForm() {
  const auto = document.getElementById('mascot-def-color-auto');
  return mbMascotDefaultNormalize({
    eye: document.getElementById('mascot-def-eye')?.value,
    shape: document.getElementById('mascot-def-shape')?.value,
    mouth: document.getElementById('mascot-def-mouth')?.value,
    brow: document.getElementById('mascot-def-brow')?.value,
    color: auto?.checked ? '' : (document.getElementById('mascot-def-color')?.value || ''),
    eyeL: document.getElementById('mascot-def-eye-l')?.value,
    eyeR: document.getElementById('mascot-def-eye-r')?.value,
    eyeSize: document.getElementById('mascot-def-eye-size')?.value,
    eyeGap: document.getElementById('mascot-def-eye-gap')?.value,
    eyeY: document.getElementById('mascot-def-eye-y')?.value,
    eyeTilt: document.getElementById('mascot-def-eye-tilt')?.value
  });
}

function mbMascotDefaultBind() {
  mbMascotDefaultCopyOptions('s-mascot-cos-eye', 'mascot-def-eye');
  mbMascotDefaultCopyOptions('s-mascot-shape', 'mascot-def-shape');
  mbMascotDefaultCopyOptions('s-mascot-cos-mouth', 'mascot-def-mouth');
  mbMascotDefaultCopyOptions('s-mascot-cos-brow', 'mascot-def-brow');
  mbMascotDefaultFill(mbMascotDefaultLive);
  ['mascot-def-eye', 'mascot-def-shape', 'mascot-def-mouth', 'mascot-def-brow', 'mascot-def-color', 'mascot-def-color-auto',
    'mascot-def-eye-l', 'mascot-def-eye-r', 'mascot-def-eye-size', 'mascot-def-eye-gap', 'mascot-def-eye-y', 'mascot-def-eye-tilt'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const run = () => {
      const color = document.getElementById('mascot-def-color');
      const auto = document.getElementById('mascot-def-color-auto');
      if (color && auto) color.disabled = !!auto.checked;
      mbMascotLogoEyeSyncPanel();
      mbMascotDefaultPaint(mbMascotDefaultFromForm());
    };
    el.addEventListener('input', run);
    el.addEventListener('change', run);
  });
}

async function mbMascotDefaultBoot() {
  if (typeof sb !== 'function' || typeof currentUser === 'undefined' || !currentUser) return;
  let raw = null;
  try {
    const fid = currentUser.firm_id;
    const path = fid ? `firms?id=eq.${fid}&select=settings:settings_public` : 'firms?select=settings:settings_public&limit=1';
    const rows = await sb(path);
    raw = rows?.[0]?.settings?.mascotDefault || null;
  } catch (e) {
    return;
  }
  if (!raw) {
    if (typeof applyMascotTheme === 'function') applyMascotTheme();
    return;
  }
  mbMascotDefaultLive = mbMascotDefaultNormalize(raw);
  const card = document.getElementById('mascot-default-card');
  if (!(card && card.contains(document.activeElement))) mbMascotDefaultFill(mbMascotDefaultLive);
  if (typeof applyMascotTheme === 'function') applyMascotTheme();
}

async function mbSaveMascotDefault() {
  const cfg = mbMascotDefaultFromForm();
  mbMascotDefaultLive = cfg;
  mbMascotDefaultPaint(cfg);
  if (typeof sb !== 'function') return;
  try {
    const firms = await sb('firms?select=id,settings:settings_public');
    for (const firm of firms || []) {
      if (!firm?.id) continue;
      const prev = firm.settings && typeof firm.settings === 'object' ? firm.settings : {};
      await sb(`firms?id=eq.${firm.id}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify({ settings: { ...prev, mascotDefault: cfg } })
      });
    }
    if (typeof toast === 'function') toast(typeof t === 'function' ? t('dial.mascot_default_ok') : 'Varsayılan maskot kaydedildi', 'success');
  } catch (e) {
    if (typeof toast === 'function') toast(typeof t === 'function' ? t('dial.mascot_default_warn') : 'Varsayılan bu oturumda duruyor, kayıt yazılamadı', 'warn');
  }
}

mbMascotDefaultBind();
mbMascotLogoEyeBind();
