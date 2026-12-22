// Ana iş parçacığı ölçümü: rAF kare sayısı, uzun görevler ve kare içi iş süresi (LoAF).
// await import('/tests/load/ab-metrics.js'); await mbAb.measure(8000)
async function measure(ms) {
  const loaf = [];
  const lt = [];
  let frames = 0;
  let stop = false;
  const po1 = new PerformanceObserver((l) => l.getEntries().forEach((e) => loaf.push(e)));
  const po2 = new PerformanceObserver((l) => l.getEntries().forEach((e) => lt.push(Math.round(e.duration))));
  try { po1.observe({ type: 'long-animation-frame' }); } catch (e) {}
  try { po2.observe({ type: 'longtask' }); } catch (e) {}
  const tick = () => { if (stop) return; frames += 1; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  // Ana iş parçacığı tepkiselliği: 50 ms'lik zamanlayıcı ne kadar gecikiyor?
  const lags = [];
  let last = performance.now();
  const iv = setInterval(() => {
    const now = performance.now();
    lags.push(Math.max(0, now - last - 50));
    last = now;
  }, 50);
  await new Promise((r) => setTimeout(r, ms));
  stop = true;
  clearInterval(iv);
  po1.disconnect();
  po2.disconnect();
  const sorted = lags.slice().sort((a, b) => a - b);
  return {
    fps: +(frames / (ms / 1000)).toFixed(1),
    loaf_n: loaf.length,
    loaf_ms: Math.round(loaf.reduce((a, e) => a + e.duration, 0)),
    longtasks: lt,
    lag_p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] || 0),
    lag_max: Math.round(sorted[sorted.length - 1] || 0),
  };
}
window.mbAb = { measure };
