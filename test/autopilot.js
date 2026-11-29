// 物理の自動テスト: ブラウザの javascript_tool から eval して使う（ゲーム本体には読み込まない）
window.runSeeds = function (seeds, secs, opts) {
  opts = opts || {};
  const B = G.Bike, s = B.s, W = G.World, FV = G.camera.position.constructor;
  function ap() {
    const u = -s.pos.z, la = Math.max(6, s.speed * 0.9);
    const dx = W.pathX(u + la) - s.pos.x, dz = -(u + la) - s.pos.z;
    const f = new FV(0, 0, -1).applyQuaternion(s.q);
    let d = Math.atan2(-dx, -dz) - Math.atan2(-f.x, -f.z);
    while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    G.ctl.steer = Math.max(-1, Math.min(1, -d * 2));
    G.ctl.pedal = s.speed < (opts.vmax || 9) ? 1 : 0;
    G.ctl.brake = s.speed > (opts.vbrake || 14) ? 1 : 0;
  }
  const out = [];
  for (const seed of seeds) {
    W.init(G.scene, seed, window.TEST_MODE || "trail"); B.reset(W.pathX(0), 0, 0, 3);
    W.update(s.pos.x, s.pos.z, 99);
    let maxLean = 0, jumps = 0, maxImp = 0, maxAir = 0, crashes = [], total = 0;
    let respawns = 0;
    for (let i = 0; i < secs * 240; i++) {
      if (i % 4 === 0) ap();
      if (i % 120 === 0) W.update(s.pos.x, s.pos.z, 4);
      B.step(1 / 240, G.ctl);
      if (!s.crashed) maxLean = Math.max(maxLean, Math.abs(s.rollLean));
      for (const e of s.events) {
        if (e.type === 'land' && e.air > 0.25) { jumps++; maxImp = Math.max(maxImp, e.impact); maxAir = Math.max(maxAir, e.air); }
        if (e.type === 'crash') crashes.push({ r: e.reason, u: Math.round(-s.pos.z), v: +(s.speed * 3.6).toFixed(0), lean: +(s.rollLean * 57.3).toFixed(0) });
      }
      s.events.length = 0;
      if (s.crashed && s.crashTime > 0.5) {            // 転んだら少し手前に戻して続ける
        const u = Math.max(0, -s.pos.z - 10);
        B.reset(W.pathX(u), -u, -Math.atan(W.pathSlope(u)), 4); W.update(s.pos.x, s.pos.z, 99); respawns++;
      }
    }
    out.push({ seed, u: Math.round(-s.pos.z), crashes: crashes.length, maxLean: +(maxLean * 57.3).toFixed(0), jumps, maxImp: +maxImp.toFixed(1), maxAir: +maxAir.toFixed(2), why: crashes.map(c => c.r + '@' + c.u + '/' + c.v + 'km/h/lean' + c.lean).slice(0, 4) });
  }
  return out;
};
'loaded';
