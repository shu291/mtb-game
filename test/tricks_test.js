// トリックの自動テスト(基本操作の組み合わせ入力版)。
// plan.events: [[空中時間(秒), キー, 押す(true)/離す(false)], ...]  ・ plan.minH: これ以上高く飛んだ時だけ試す
window.runTrickTest = function (plans, seeds, secs) {
  const B = G.Bike, s = B.s, W = G.World, T = G.Tricks, FV = G.camera.position.constructor;
  const keys = G.keys, taps = [];
  const stats = {};
  for (const p of plans) stats[p.name] = { tries: 0, crashes: 0, ok: 0, pts: 0, names: {}, hints: 0 };
  function ap() {
    const u = -s.pos.z, la = Math.max(6, s.speed * 0.9);
    const dx = W.pathX(u + la) - s.pos.x, dz = -(u + la) - s.pos.z;
    const f = new FV(0, 0, -1).applyQuaternion(s.q);
    let d = Math.atan2(-dx, -dz) - Math.atan2(-f.x, -f.z);
    while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    G.ctl.steer = Math.max(-1, Math.min(1, -d * 2));
    G.ctl.pedal = s.speed < 11 ? 1 : 0; G.ctl.brake = s.speed > 16 ? 1 : 0;
  }
  const ALLK = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'Space'];
  let planIdx = 0;
  for (const seed of seeds) {
    W.init(G.scene, seed, window.TEST_MODE || "trail"); B.reset(W.pathX(0), 0, 0, 3); W.update(s.pos.x, s.pos.z, 99); T.resetAir(); T.clearPose();
    for (const k of ALLK) keys[k] = false;
    let plan = null, started = false, skip = false, ei = 0, pending = null, pendingT = 0, rec = null;
    for (let i = 0; i < secs * 240; i++) {
      if (i % 4 === 0) {
        ap();
        if (s.airTime > 0.05 && !s.crashed) {
          if (!started) {
            started = true; plan = plans[planIdx++ % plans.length]; ei = 0; skip = false; rec = { plan: plan.name, air: 0, crashed: false };
            for (const k of ALLK) keys[k] = false;
          }
          if (plan.minH && s.airTime < 0.12 && s.hAbove < plan.minH) skip = true;
          if (!skip) { while (ei < plan.events.length && plan.events[ei][0] <= s.airTime) { keys[plan.events[ei][1]] = plan.events[ei][2]; ei++; } }
        } else { for (const k of ALLK) keys[k] = false; }
        T.update(1 / 60, s, keys, taps); taps.length = 0;
        if (T.takeHint() && plan) stats[plan.name].hints++;
      }
      if (i % 120 === 0) W.update(s.pos.x, s.pos.z, 4);
      B.step(1 / 240, G.ctl);
      for (const ev of s.events) {
        if (ev.type === 'land') {
          const res = T.land(ev, s);
          if (started && ev.air >= 0.35 && plan && !skip) {
            stats[plan.name].tries++; if (rec) { rec.air = ev.air; recRef = rec; }
            if (res) { pending = { res, plan: plan.name, rec }; pendingT = 0; }
            else if (rec && !rec.crashed) { /* 何も決まらず着地 */ }
          }
          started = false; plan = null;
          for (const k of ALLK) keys[k] = false;
        }
        if (ev.type === 'crash') {
          if (pending) { stats[pending.plan].crashes++; pending = null; }
          else if (plan && !skip) { stats[plan.name].crashes++; }
        }
      }
      s.events.length = 0;
      if (pending) { pendingT += 1 / 240; if (pendingT > 0.6) { const r = pending.res, st = stats[pending.plan]; st.pts += r.pts; st.ok++; r.names.concat(r.extras).forEach(n => { st.names[n] = 1; }); pending = null; } }
      if (s.crashed && s.crashTime > 0.5) { const u = Math.max(0, -s.pos.z - 10); B.reset(W.pathX(u), -u, -Math.atan(W.pathSlope(u)), 6); W.update(s.pos.x, s.pos.z, 99); T.resetAir(); T.clearPose(); started = false; plan = null; pending = null; for (const k of ALLK) keys[k] = false; }
    }
  }
  const out = {};
  for (const k in stats) { const x = stats[k]; out[k] = { tries: x.tries, crash: x.crashes, ok: x.ok, hint: x.hints, avgPts: x.ok ? Math.round(x.pts / x.ok) : 0, names: Object.keys(x.names).filter(n => !/ギャップ|ビッグ|スムーズ/.test(n)).slice(0, 6).join('|') }; }
  return out;
};
'loaded';
