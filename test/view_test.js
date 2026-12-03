// 見た目確認用の道具(ブラウザのコンソール用)。ゲーム本体には読み込まない。
//   drive(frames, vmax)   自動操縦でフレームを進める(ページが裏に回って止まっていても動く)
//   shot(name)            いまの画面をPNGにして http://127.0.0.1:4572/ へPOST(受け側は別途起動)
//   orbit(name, off, tgt, fov)  バイクの周りの好きな位置から撮る
window.drive = function (n, vmax) {
  const s = G.Bike.s, W = G.World, FV = G.camera.position.constructor;
  for (let i = 0; i < n; i++) {
    const u = -s.pos.z, la = Math.max(6, s.speed * 0.9);
    const dx = W.pathX(u + la) - s.pos.x, dz = -(u + la) - s.pos.z;
    const f = new FV(0, 0, -1).applyQuaternion(s.q);
    let d = Math.atan2(-dx, -dz) - Math.atan2(-f.x, -f.z);
    while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const st = Math.max(-1, Math.min(1, -d * 2));
    G.keys.ArrowRight = st > 0.15; G.keys.ArrowLeft = st < -0.15;
    G.keys.ArrowUp = s.speed < vmax; G.keys.ArrowDown = s.speed > vmax + 4;
    G.playFrame(1 / 60);
  }
  return 'v=' + s.speed.toFixed(1) + ' crashed=' + s.crashed;
};
window.shot = async function (name) {
  G.renderer.render(G.scene, G.camera);
  const d = G.renderer.domElement.toDataURL('image/png');
  const r = await fetch('http://127.0.0.1:4572/' + name, { method: 'POST', body: d });
  return r.status + ' ' + d.length;
};
window.orbit = async function (name, off, tgt, fov) {
  const s = G.Bike.s, c = G.camera, V = c.position.constructor;
  const sp = c.position.clone(), sq = c.quaternion.clone(), sf = c.fov;
  G.Model.setChest(false);
  c.position.copy(new V(...off).applyQuaternion(s.q).add(s.pos)); c.up.set(0, 1, 0);
  c.lookAt(new V(...tgt).applyQuaternion(s.q).add(s.pos)); c.fov = fov || 50; c.updateProjectionMatrix();
  const r = await shot(name);
  c.position.copy(sp); c.quaternion.copy(sq); c.fov = sf; c.updateProjectionMatrix();
  return r;
};
'view helpers loaded';
