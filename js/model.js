'use strict';
/* =====================================================================
   Model : 自転車とライダーの見た目（プリミティブで組み立て）
   構造: root(車体の姿勢) → frame(体重移動でずれる) → bikeG(トリックで車体だけ動く)
                                                    └ riderGroup(ライダー。手足はIKで追従)
   ===================================================================== */
function makeModel(jerseyCol, frameCol) {
  const V = THREE.Vector3, Qn = THREE.Quaternion;
  const root = new THREE.Group();
  const frame = new THREE.Group(); root.add(frame);
  const bikeG = new THREE.Group(); frame.add(bikeG);          // 車体全体(テーブルトップなどで回る)
  const rearG = new THREE.Group(); bikeG.add(rearG);          // 後ろ三角+リアホイール(テールウィップで回る)
  const riderGroup = new THREE.Group(); frame.add(riderGroup);

  const M = {
    frame: new THREE.MeshLambertMaterial({ color: frameCol === undefined ? 0xff8a3d : frameCol }),
    dark: new THREE.MeshLambertMaterial({ color: 0x1b1b1f }),
    metal: new THREE.MeshLambertMaterial({ color: 0xb8bcc4 }),
    tire: new THREE.MeshLambertMaterial({ color: 0x15151a }),
    jersey: new THREE.MeshLambertMaterial({ color: jerseyCol === undefined ? 0x2d6cdf : jerseyCol }),
    pants: new THREE.MeshLambertMaterial({ color: 0x22252e }),
    skin: new THREE.MeshLambertMaterial({ color: 0xe8b999 }),
    helmet: new THREE.MeshLambertMaterial({ color: 0xf4f1ea }),
    visor: new THREE.MeshLambertMaterial({ color: 0x2b2d36 }),
    shoe: new THREE.MeshLambertMaterial({ color: 0xe9e9ee }),
    glove: new THREE.MeshLambertMaterial({ color: 0x191919 }),
    fork: new THREE.MeshLambertMaterial({ color: 0xd9a441 }),
  };
  const cylG = new THREE.CylinderGeometry(1, 1, 1, 8);

  function shadowOn(o) { o.castShadow = true; return o; }
  function tube(parent, mat, r) {
    const m = shadowOn(new THREE.Mesh(cylG, mat));
    m.userData.r = r; parent.add(m); return m;
  }
  const _a = new V(), _q = new Qn(), _up = new V(0, 1, 0);
  function link(m, a, b) {
    _a.copy(b).sub(a); const len = _a.length() || 1e-4;
    m.position.copy(a).add(b).multiplyScalar(0.5);
    _q.setFromUnitVectors(_up, _a.multiplyScalar(1 / len));
    m.quaternion.copy(_q);
    const r = m.userData.r;
    m.scale.set(r, len, r);
  }

  /* ---------- フレーム ---------- */
  const P = {
    bb: new V(0, -0.64, 0.05), headTop: new V(0, -0.12, -0.41), headBot: new V(0, -0.33, -0.48),
    seatTop: new V(0, -0.04, 0.16), rearAxle: new V(0, -0.62, 0.58), frontAxle: new V(0, -0.62, -0.58),
  };
  [
    [P.headTop, P.seatTop, 0.022], [P.headBot, P.bb, 0.028], [P.bb, P.seatTop, 0.024],
    [P.headTop, P.headBot, 0.032], [P.seatTop, P.rearAxle, 0.012], [P.bb, P.rearAxle, 0.014],
  ].forEach(([a, b, r]) => link(tube(rearG, M.frame, r), a, b));
  link(tube(rearG, M.dark, 0.016), new V(0, -0.2, 0.03), new V(0, -0.5, 0.26));
  const saddle = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.04, 0.26), M.dark));
  saddle.position.set(0, 0.0, 0.2); rearG.add(saddle);
  link(tube(rearG, M.metal, 0.012), P.seatTop, new V(0, -0.01, 0.17));
  const crank = new THREE.Group(); crank.position.copy(P.bb); rearG.add(crank);
  const crankArms = [];
  for (const side of [1, -1]) {
    const arm = tube(crank, M.metal, 0.016);
    const pedal = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.1), M.dark));
    crank.add(pedal);
    crankArms.push({ arm, pedal, side });
  }
  const chainring = shadowOn(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 14), M.metal));
  chainring.rotation.z = Math.PI / 2; chainring.position.set(0.045, 0, 0); crank.add(chainring);

  /* ---------- 車輪 ---------- */
  function makeWheel() {
    const g = new THREE.Group();
    const tire = shadowOn(new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.047, 8, 28), M.tire));
    tire.rotation.y = Math.PI / 2; g.add(tire);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.262, 0.012, 6, 28), M.metal);
    rim.rotation.y = Math.PI / 2; g.add(rim);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 8), M.metal);
    hub.rotation.z = Math.PI / 2; g.add(hub);
    const spokeGeo = new THREE.CylinderGeometry(0.003, 0.003, 0.5, 3);
    for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(spokeGeo, M.metal); sp.rotation.x = i * Math.PI / 6; g.add(sp); }
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.05), new THREE.MeshLambertMaterial({ color: 0xffd166 }));
    mark.position.set(0, 0.26, 0); g.add(mark);
    return g;
  }
  const rearWheel = makeWheel(); rearG.add(rearWheel);
  const fork = new THREE.Group(); bikeG.add(fork);
  fork.position.copy(P.headTop);
  const frontWheel = makeWheel(); fork.add(frontWheel);
  const steerAxis = new V().copy(P.headBot).sub(P.headTop).normalize();
  const forkL = tube(fork, M.fork, 0.017), forkR = tube(fork, M.fork, 0.017);
  const bar = tube(fork, M.dark, 0.012);
  const gripL = tube(fork, M.glove, 0.017), gripR = tube(fork, M.glove, 0.017);
  const stem = tube(fork, M.dark, 0.016);
  {
    const barC = new V(0, 0.07, 0), barL = new V(-0.37, 0.07, 0), barR = new V(0.37, 0.07, 0);
    link(stem, new V(0, 0, 0), barC);
    link(bar, barL, barR);
    link(gripL, barL, new V(-0.46, 0.07, 0)); link(gripR, barR, new V(0.46, 0.07, 0));
  }
  const frontAxleLocal = new V().copy(P.frontAxle).sub(P.headTop);
  link(forkL, new V(-0.04, -0.2, -0.05), frontAxleLocal.clone().add(new V(-0.045, 0, 0)));
  link(forkR, new V(0.04, -0.2, -0.05), frontAxleLocal.clone().add(new V(0.045, 0, 0)));

  /* ---------- ライダー ---------- */
  const torso = tube(riderGroup, M.jersey, 0.13);
  const neck = new THREE.Group(); riderGroup.add(neck);
  const head = shadowOn(new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), M.skin)); neck.add(head);
  const helmet = shadowOn(new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), M.helmet));
  helmet.position.y = 0.02; neck.add(helmet);
  const visor = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.09), M.visor));
  visor.position.set(0, 0.06, -0.13); visor.rotation.x = 0.25; neck.add(visor);
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.05, 0.03), M.visor);
  goggles.position.set(0, 0.015, -0.1); neck.add(goggles);
  const limbs = {
    thighL: tube(riderGroup, M.pants, 0.065), thighR: tube(riderGroup, M.pants, 0.065),
    shinL: tube(riderGroup, M.pants, 0.05), shinR: tube(riderGroup, M.pants, 0.05),
    upperL: tube(riderGroup, M.jersey, 0.047), upperR: tube(riderGroup, M.jersey, 0.047),
    foreL: tube(riderGroup, M.skin, 0.038), foreR: tube(riderGroup, M.skin, 0.038),
  };
  const shoeL = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.24), M.shoe));
  const shoeR = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.24), M.shoe));
  riderGroup.add(shoeL, shoeR);

  const _d = new V(), _m = new V(), _b = new V();
  function ik(rootP, target, l1, l2, bend, out) {
    _d.copy(target).sub(rootP);
    let d = _d.length();
    const maxd = l1 + l2 - 0.002;
    if (d > maxd) d = maxd;
    if (d < 0.12) d = 0.12;
    const dir = _d.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
    _m.copy(dir).multiplyScalar(a).add(rootP);
    _b.copy(bend); _b.addScaledVector(dir, -_b.dot(dir)); _b.normalize();
    out.copy(_m).addScaledVector(_b, h);
    return out;
  }
  const j1 = new V(), j2 = new V(), tmp = new V(), tmp2 = new V();
  const bendLeg = new V(0, 0.15, -1), bendArm = new V();

  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  riderGroup.traverse(o => { if (o.isMesh) o.castShadow = true; });

  let crankAngle = 0, wheelAngleR = 0, wheelAngleF = 0, riderDetached = false;
  const ZERO = { side: 1, barspin: 0, tailwhip: 0 };
  const _qa = new Qn(), _qb = new Qn(), _qc = new Qn();
  const AX_Y = new V(0, 1, 0), AX_FWD = new V(0, 0, -1), AX_X = new V(1, 0, 0);
  const HIP = new V(0, 0.05, 0.2);                 // 車体を回すときの支点(ライダーの腰)
  const lerp = (a, b, t) => a + (b - a) * t;

  function update(s, dt, pz) {
    const p = pz || ZERO;
    const g = k => p[k] || 0;
    root.position.copy(s.pos);
    root.quaternion.copy(s.q);
    frame.position.set(0, 0, -s.shift);

    // ホイール
    const vR = s.rear.grounded ? s.rear.vlong : s.vlongBody, vF = s.front.grounded ? s.front.vlong : s.vlongBody;
    wheelAngleR -= vR / 0.35 * dt; wheelAngleF -= vF / 0.35 * dt;
    rearWheel.position.set(0, -0.667 + s.rear.c, 0.58);
    rearWheel.rotation.set(wheelAngleR, 0, 0);
    fork.position.copy(P.headTop);
    frontWheel.position.set(0, (-0.667 + s.front.c) - P.headTop.y, frontAxleLocal.z);
    frontWheel.rotation.set(wheelAngleF, 0, 0);

    // ---- 車体のトリック変形 ----
    const side = p.side || 1;
    const roll = (g('tabletop') * 1.45 + g('scrub') * 0.95 + g('xup') * 0.55 + g('whip') * 0.5) * side;
    const yaw = (g('whip') * 0.75 + g('xup') * 0.25) * side;
    const pitch = g('superman') * -0.32 + g('seatgrab') * 0.12 + g('cliff') * 0.05 + g('tuck') * 0.05;
    _qa.setFromAxisAngle(AX_FWD, roll); _qb.setFromAxisAngle(AX_Y, yaw); _qc.setFromAxisAngle(AX_X, pitch);
    bikeG.quaternion.copy(_qb).multiply(_qa).multiply(_qc);
    bikeG.position.copy(HIP).sub(tmp.copy(HIP).applyQuaternion(bikeG.quaternion));
    bikeG.position.z -= g('superman') * 0.25 + g('cliff') * 0.08;
    bikeG.position.y += g('tuck') * 0.05;
    // テールウィップ: 後ろ三角だけヘッドチューブの軸で回る
    const tw = p.tailwhip || 0;
    _qa.setFromAxisAngle(AX_Y, -tw);
    rearG.quaternion.copy(_qa);
    tmp.set(0, 0, -0.43);
    rearG.position.copy(tmp).sub(tmp2.copy(tmp).applyQuaternion(_qa));
    // ハンドル: ステア + ターンダウン/Xアップ + バースピン
    const bars = p.barspin || 0;
    fork.quaternion.setFromAxisAngle(steerAxis, -s.steerAng - (g('turndown') * 1.45 + g('xup') * 0.95) * side - bars);

    // ペダル(漕いでいる時)
    const cadence = s.powerNow > 1 ? Math.min(2 + Math.abs(s.vlongBody) * 0.55, 9) : 0;
    crankAngle += cadence * dt;
    if (s.reversing && s.vlongBody < -0.3) crankAngle -= 3.2 * dt;     // バック中は逆ペダル
    if (!riderDetached) poseRider(s, p);
  }

  const hipC = new V(), pedL = new V(), pedR = new V(), handL = new V(), handR = new V(), shL = new V(), shR = new V(), hipL = new V(), hipR = new V();
  const SIDE_FOOT = (x, y, z, w, v) => { v.x = lerp(v.x, x, w); v.y = lerp(v.y, y, w); v.z = lerp(v.z, z, w); };
  function poseRider(s, p) {
    const g = k => p[k] || 0;
    const side = p.side || 1;
    const crouchHop = s.hopCharge;
    const lean = -s.shift * 0.9;
    rearG.updateMatrix(); bikeG.updateMatrix(); fork.updateMatrix();
    // クランク・ペダル(後ろ三角の座標)
    const a = crankAngle;
    for (const c of crankArms) {
      const ang = a + (c.side > 0 ? 0 : Math.PI);
      const py = -Math.cos(ang) * 0.17, pz = Math.sin(ang) * 0.17;
      link(c.arm, tmp.set(c.side * 0.08, 0, 0), tmp2.set(c.side * 0.12, py, pz));
      c.pedal.position.set(c.side * 0.14, py, pz);
    }
    // ペダルの位置(フレーム座標へ)
    const pedAt = (sd, ang) => new V(sd * 0.14, -0.64 - Math.cos(ang) * 0.17, 0.05 + Math.sin(ang) * 0.17).applyMatrix4(rearG.matrix).applyMatrix4(bikeG.matrix);
    pedL.copy(pedAt(-1, a + Math.PI)); pedR.copy(pedAt(1, a));
    // 体
    const sup = g('superman'), cl = g('cliff'), tk = g('tuck');
    const crouch = Math.min(1, crouchHop + tk * 0.9);
    const hipY = 0.04 - crouch * 0.12 - sup * 0.05 - cl * 0.2;
    hipC.set(0, hipY, 0.2 - lean * 0.9 - crouch * 0.05 + sup * 0.5 + cl * 0.55);
    const shY = lerp(0.42 - crouch * 0.14, 0.1, sup) - cl * 0.1;
    const shZ = lerp(-0.08 + lean * 0.6 - crouch * 0.1, -0.5, sup) + cl * 0.3;
    tmp.set(0, shY, shZ);
    link(torso, hipC, tmp);
    shL.set(-0.19, shY - 0.01, shZ); shR.set(0.19, shY - 0.01, shZ);
    neck.position.set(0, shY + 0.17 - sup * 0.1, shZ - 0.07 - sup * 0.08);
    neck.rotation.set(sup * 0.5, g('lookback') * Math.PI * side, 0);
    // 手: ハンドル(フォーク座標→フレーム座標)
    const barAt = sd => new V(sd * 0.44, 0.07, 0).applyMatrix4(fork.matrix).applyMatrix4(bikeG.matrix);
    handL.copy(barAt(-1)); handR.copy(barAt(1));
    const free = Math.max(g('nohand'), tk, Math.min(1, Math.abs(Math.sin((p.barspin || 0) / 2)) * 3 * ((p.barspin || 0) > 0.2 ? 1 : 0)));
    SIDE_FOOT(-0.58, 0.32 + tk * -0.2, -0.08 + tk * 0.15, free, handL);
    SIDE_FOOT(0.58, 0.32 + tk * -0.2, -0.08 + tk * 0.15, free, handR);
    SIDE_FOOT(0.12, 0.0, 0.22, g('seatgrab'), handR);          // 片手でサドルをつかむ
    // 足
    SIDE_FOOT(-0.45, -0.38, 0.12, g('cancan'), pedL);
    SIDE_FOOT(-0.34, -0.3, 0.64, g('nacnac'), pedL);
    SIDE_FOOT(0.12, -0.12, 0.88, g('indian'), pedR);
    SIDE_FOOT(-0.1, 0.1, 0.98, sup, pedL); SIDE_FOOT(0.1, 0.1, 0.98, sup, pedR);
    SIDE_FOOT(-0.1, -0.62, 0.74, cl, pedL); SIDE_FOOT(0.1, -0.62, 0.74, cl, pedR);
    SIDE_FOOT(-0.04, -0.3, 0.1, g('heel'), pedL); SIDE_FOOT(0.04, -0.3, 0.1, g('heel'), pedR);
    SIDE_FOOT(-0.14, -0.26, -0.06, tk, pedL); SIDE_FOOT(0.14, -0.26, -0.06, tk, pedR);
    const tw = p.tailwhip || 0, twAct = tw > 0.25 && Math.abs(tw % (Math.PI * 2)) > 0.01 ? 1 : 0;
    const twk = Math.min(1, Math.abs(Math.sin(tw / 2)) * 3) * (tw > 0.2 ? 1 : 0);
    SIDE_FOOT(-0.13, -0.3, 0.15, twk * twAct, pedL); SIDE_FOOT(0.13, -0.3, 0.15, twk * twAct, pedR);
    hipL.set(-0.1, hipC.y, hipC.z); hipR.set(0.1, hipC.y, hipC.z);
    legIK(hipL, pedL, limbs.thighL, limbs.shinL, shoeL);
    legIK(hipR, pedR, limbs.thighR, limbs.shinR, shoeR);
    armIK(shL, handL, limbs.upperL, limbs.foreL, -1);
    armIK(shR, handR, limbs.upperR, limbs.foreR, 1);
  }
  function legIK(h, p, thigh, shin, shoe) {
    ik(h, p, 0.43, 0.43, bendLeg, j1);
    link(thigh, h, j1); link(shin, j1, p);
    shoe.position.set(p.x, p.y + 0.02, p.z - 0.04);
  }
  function armIK(sh, hand, up_, fore, side) {
    bendArm.set(side * 0.7, -0.3, 0.2);
    ik(sh, hand, 0.30, 0.30, bendArm, j2);
    link(up_, sh, j2); link(fore, j2, hand);
  }

  function detachRider(scene) { riderDetached = true; scene.attach(riderGroup); }
  function attachRider() {
    riderDetached = false;
    frame.add(riderGroup);
    riderGroup.position.set(0, 0, 0); riderGroup.quaternion.identity();
  }
  function addTo(scene) { scene.add(root); }

  return { root, riderGroup, update, detachRider, attachRider, addTo, get detached() { return riderDetached; } };
}
const Model = makeModel();
