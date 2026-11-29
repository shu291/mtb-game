'use strict';
/* =====================================================================
   Sound : 外部ファイル不要。ノイズを加工して 風切り音・タイヤ・フリーホイール・着地音を作る
   ===================================================================== */
const Sound = (function () {
  let ctx = null, master = null, wind, windF, windG, tireG, tireF, skidG, noiseBuf, muted = false, clickT = 0;
  function mk(freq, q, type) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(master); src.start();
    return { f, g };
  }
  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.8; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); let b0 = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b0 = 0.97 * b0 + 0.03 * w; d[i] = (w * 0.5 + b0 * 6) * 0.6; }
    const w = mk(400, 0.5, 'lowpass'); windF = w.f; windG = w.g;
    const t = mk(900, 0.8); tireF = t.f; tireG = t.g;
    skidG = mk(2100, 6).g;
  }
  function burst(freq, dur, vol, type) {
    if (!ctx) return;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    src.loop = false;
    const f = ctx.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain(); const t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  function thump(power) {
    if (!ctx) return;
    burst(260, 0.28, Math.min(1, power * 0.12), 'lowpass');
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.2);
    g.gain.setValueAtTime(Math.min(0.9, power * 0.09), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.3);
  }
  function crash() { burst(900, 0.7, 0.9, 'lowpass'); setTimeout(() => thump(9), 60); }
  function update(dt, o) {
    if (!ctx) return;
    const t = ctx.currentTime, sp = o.speed;
    windG.gain.setTargetAtTime(Math.min(0.5, (sp / 22) * (sp / 22) * 0.55), t, 0.1);
    windF.frequency.setTargetAtTime(250 + sp * 55, t, 0.1);
    const gr = o.grounded ? 1 : 0;
    tireG.gain.setTargetAtTime(Math.min(0.35, sp / 20 * 0.3) * gr * (0.45 + 0.55 * o.off), t, 0.06);
    tireF.frequency.setTargetAtTime(500 + sp * 60 + o.off * 500, t, 0.1);
    skidG.gain.setTargetAtTime(o.skid && gr ? 0.18 : 0, t, 0.03);
    // フリーホイールのカチカチ音(漕いでいない時)
    if (!o.pedaling && sp > 1.5 && gr) {
      clickT -= dt;
      if (clickT <= 0) { burst(5200, 0.012, 0.16, 'highpass'); clickT = Math.max(0.025, 0.42 / (sp + 1)); }
    }
  }
  function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.8; }
  function toggle() { setMuted(!muted); return muted; }
  return { start, update, thump, crash, setMuted, toggle, get muted() { return muted; } };
})();
