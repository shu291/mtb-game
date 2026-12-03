// 高速で急ハンドルを切り続けたときの再現テスト（木・岩なし、地形は凸凹のまま）
// 使い方: runSteerTest({speeds:[12,16,20,24], holds:[0.7,1.5,3], seeds:[1,2,3,4,5,6], mode:'trail'})
// 「ロスト」= 横向き60°超 / 速度が元の半分以下 / 転倒。ハンドルを戻したあと立て直せるかも見る。
window.runSteerTest = function (o) {
  o = o || {};
  const B = G.Bike, s = B.s, W = G.World, c = G.ctl, FV = G.camera.position.constructor;
  const orig = W.obstaclesNear, res = [];
  for (const v0 of o.speeds || [12, 16, 20, 24]) for (const hold of o.holds || [0.7, 1.5, 3]) {
    let lost = 0, crash = 0, n = 0, worstSlip = 0, minV = 99, yawSum = 0;
    for (const seed of o.seeds || [1, 2, 3, 4, 5, 6]) {
      W.init(G.scene, seed, o.mode || 'trail'); W.obstaclesNear = () => [];
      B.reset(W.pathX(0), 0, 0, v0); s.stamina = 1; s.sprintLock = false; W.update(s.pos.x, s.pos.z, 99);
      let bad = false, cr = false, slipMax = 0, vmin = 99, yaw = 0;
      for (let i = 0; i < 240 * (hold + 3); i++) {
        const t = i / 240;
        c.pedal = s.speed < v0 ? 1 : 0; c.brake = 0; c.sprint = false; c.hop = false; c.pitch = 0;
        c.steer = t < hold ? 1 : (t < hold + 1 ? -0.6 : 0);
        if (i % 120 === 0) W.update(s.pos.x, s.pos.z, 4);
        B.step(1 / 240, c);
        const f = new FV(0, 0, -1).applyQuaternion(s.q);
        let sl = Math.atan2(-f.x, -f.z) - Math.atan2(-s.vel.x, -s.vel.z);
        while (sl > Math.PI) sl -= 2 * Math.PI; while (sl < -Math.PI) sl += 2 * Math.PI;
        if (s.speed > 3) slipMax = Math.max(slipMax, Math.abs(sl));
        vmin = Math.min(vmin, s.speed); yaw += s.w.y / 240;
        for (const e of s.events) if (e.type === 'crash') cr = true;
        s.events.length = 0;
        if (cr) break;
      }
      if (slipMax > 1.05 || vmin < v0 * 0.5) bad = true;
      n++; if (bad) lost++; if (cr) crash++;
      worstSlip = Math.max(worstSlip, slipMax); minV = Math.min(minV, vmin);
    }
    res.push(`v${v0} hold${hold}: ロスト${lost}/${n} 転倒${crash} 最大横滑り${(worstSlip * 57.3).toFixed(0)}° 最低速${minV.toFixed(1)}`);
  }
  W.obstaclesNear = orig;
  return res.join('\n');
};

// 壁(バンク)を走るテスト: カーブでは外側へ3.8mずらして走り、転倒を数える。noObs=true で木・岩を消して壁だけを見る
window.bermRide = function (seeds, secs, mode, noObs) {
  const B = G.Bike, s = B.s, W = G.World, FV = G.camera.position.constructor, out = [], orig = W.obstaclesNear;
  for (const seed of seeds) {
    W.init(G.scene, seed, mode || 'trail'); if (noObs) W.obstaclesNear = () => [];
    B.reset(W.pathX(0), 0, 0, 3); s.stamina = 1; W.update(s.pos.x, s.pos.z, 99);
    let cr = 0, maxLean = 0, onWall = 0, steps = 0; const why = [];
    for (let i = 0; i < secs * 240; i++) {
      if (i % 4 === 0) {
        const u = -s.pos.z, la = Math.max(6, s.speed * 0.9);
        const kn = Math.max(-1, Math.min(1, (W.pathX(u + la + 6) - 2 * W.pathX(u + la) + W.pathX(u + la - 6)) / 0.32));
        const dx = W.pathX(u + la) - kn * (window.BERM_OFF || 3.8) - s.pos.x, dz = -(u + la) - s.pos.z;
        const f = new FV(0, 0, -1).applyQuaternion(s.q);
        let d = Math.atan2(-dx, -dz) - Math.atan2(-f.x, -f.z);
        while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        G.ctl.steer = Math.max(-1, Math.min(1, -d * 2)); G.ctl.pedal = s.speed < 12 ? 1 : 0; G.ctl.brake = s.speed > 16 ? 1 : 0;
      }
      if (i % 120 === 0) W.update(s.pos.x, s.pos.z, 4);
      B.step(1 / 240, G.ctl);
      const ad = Math.abs(s.pos.x - W.pathX(-s.pos.z)); steps++; if (ad > 2.6 && ad < 7) onWall++;
      if (!s.crashed) maxLean = Math.max(maxLean, Math.abs(s.rollLean));
      for (const e of s.events) if (e.type === 'crash') { cr++; why.push(e.reason + '@' + Math.round(-s.pos.z)); }
      s.events.length = 0;
      if (s.crashed && s.crashTime > 0.5) { const u = Math.max(0, -s.pos.z - 10); B.reset(W.pathX(u), -u, -Math.atan(W.pathSlope(u)), 4); W.update(s.pos.x, s.pos.z, 99); }
    }
    out.push(`seed${seed}: u${Math.round(-s.pos.z)} 転倒${cr} 壁上${(onWall / steps * 100).toFixed(0)}% 最大傾き${(maxLean * 57.3).toFixed(0)}° ${why.slice(0, 3)}`);
  }
  W.obstaclesNear = orig; return out.join('\n');
};
