// ─────────────────────────────────────────────
// Otomatik test "gerçek ekran" modu: uygulama gizli çerçevede bir temsilci olarak açılır.
// Diğer betiklerden önce yüklenmeli. Hat, havuz ve varlık yazımı kapalıdır (MB_PASSIVE_VIEW);
// depolama çerçeveye özel bellekte tutulur, ana sekmenin oturumu ezilmez.
// ─────────────────────────────────────────────
(function mbSimEmbedBoot() {
  let agentId = '';
  try { agentId = new URLSearchParams(location.search).get('mb_sim') || ''; } catch (_) { return; }
  if (!agentId || window.parent === window) return;
  let boot = null;
  try { boot = window.parent.MB_AT?.simBoot?.(agentId) || null; } catch (_) { return; }
  if (!boot?.user?.id || !boot.base?.session_token) return;

  window.MB_PASSIVE_VIEW = true;
  window.MB_SIM_AGENT = agentId;

  const makeStore = (seed) => {
    const map = new Map(Object.entries(seed || {}));
    return {
      get length() { return map.size; },
      key(i) { return Array.from(map.keys())[i] ?? null; },
      getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
      setItem(k, v) { map.set(String(k), String(v)); },
      removeItem(k) { map.delete(String(k)); },
      clear() { map.clear(); },
    };
  };
  const seed = {};
  try {
    const skip = /^(mb_session|mb_base_session|mb_impersonation|mb_last_page|mb_ops_buf|mb_login_remember)$/;
    for (let i = 0; i < window.parent.localStorage.length; i++) {
      const k = window.parent.localStorage.key(i);
      if (k && !skip.test(k)) seed[k] = window.parent.localStorage.getItem(k);
    }
  } catch (_) {}
  seed.mb_session = JSON.stringify({ ...boot.user, session_token: boot.base.session_token });
  seed.mb_base_session = JSON.stringify(boot.base);
  seed.mb_impersonation = JSON.stringify({
    user_id: boot.user.id, firm_id: boot.user.firm_id, name: boot.user.name, role: boot.user.role, email: boot.user.email, firm_name: '',
  });
  seed.mb_last_page = 'dialer';
  try {
    Object.defineProperty(window, 'localStorage', { value: makeStore(seed), configurable: true });
    Object.defineProperty(window, 'sessionStorage', { value: makeStore({}), configurable: true });
  } catch (_) {}

  // Ekranın sunucu istekleri rapora sayılır: süre, ağ hatası, 5xx ve 429 başarısız.
  const realFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  if (realFetch) window.fetch = function mbSimFetch(input, init) {
    let url = '';
    try { url = typeof input === 'string' ? input : (input?.url || String(input)); } catch (_) {}
    if (!/\/(rest|functions|auth|storage)\/v1\//.test(url)) return realFetch(input, init);
    const t0 = performance.now();
    const report = (ok) => {
      try { window.parent.MB_AT?.simCount?.(performance.now() - t0, ok); } catch (_) {}
    };
    return realFetch(input, init).then((res) => {
      report(res.status < 500 && res.status !== 429);
      return res;
    }, (err) => {
      report(false);
      throw err;
    });
  };

  // Sekme davranışı ana sekmeden sürülür: arka plan = hidden.
  window.__mbSimHidden = false;
  try {
    Object.defineProperty(document, 'visibilityState', { get: () => (window.__mbSimHidden ? 'hidden' : 'visible'), configurable: true });
    Object.defineProperty(document, 'hidden', { get: () => !!window.__mbSimHidden, configurable: true });
  } catch (_) {}
  let hiddenAt = 0;
  window.__mbSimSetHidden = (on) => {
    window.__mbSimHidden = !!on;
    hiddenAt = on ? Date.now() : 0;
    try { document.dispatchEvent(new Event('visibilitychange')); } catch (_) {}
  };

  // Chrome arka plan kısıtlaması: gizli sekmede zamanlayıcı en sık 1 sn, 5 dk sonra 1 dk.
  // Worker zamanlayıcıları (havuz nabzı) gerçekte de kısılmaz; onlara dokunulmaz.
  const minGap = () => {
    if (!window.__mbSimHidden) return 0;
    return Date.now() - hiddenAt >= 5 * 60000 ? 60000 : 1000;
  };
  const realSetInterval = window.setInterval.bind(window);
  const realSetTimeout = window.setTimeout.bind(window);
  window.setInterval = function mbSimInterval(fn, ms, ...args) {
    if (typeof fn !== 'function') return realSetInterval(fn, ms, ...args);
    let last = 0;
    return realSetInterval(() => {
      const gap = minGap();
      const now = Date.now();
      if (gap && now - last < gap) return;
      last = now;
      fn(...args);
    }, ms);
  };
  window.setTimeout = function mbSimTimeout(fn, ms, ...args) {
    const gap = minGap();
    return realSetTimeout(fn, gap ? Math.max(Number(ms) || 0, gap) : ms, ...args);
  };
})();
