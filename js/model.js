'use strict';
/* =====================================================================
   Model : 自転車とライダーの見た目（プリミティブで組み立て）
   構造: root(車体の姿勢) → frame(体重移動でずれる) → bikeG(トリックで車体だけ動く)
                                                    └ riderGroup(ライダー。手足はIKで追従)
   ===================================================================== */

/* 模様はキャンバスで描く(明暗だけ。色は素材の color を掛けるので、相手の色違いバイクでもそのまま効く) */
function makePattern(draw, repeatX, repeatY) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'); draw(g, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(repeatX || 1, repeatY || 1); tex.anisotropy = 4;
  return tex;
}
// AI生成の写真(img/bike-*.jpg)が読めたら、模様をそれに差し替える。色は素材の color を掛けるので、写真は「明暗だけ」にして
// (平均が約0.8になるよう揃える)、相手の色違いバイクでも色が変わるようにする。読めなければプログラムで描いた模様のまま
const photoCache = {};
function upgradeWithPhoto(tex, name, rx, ry) {
  const apply = cv => { tex.image = cv; tex.repeat.set(rx, ry); tex.needsUpdate = true; };
  if (photoCache[name]) { if (photoCache[name].cv) apply(photoCache[name].cv); else photoCache[name].wait.push(apply); return tex; }
  const rec = photoCache[name] = { cv: null, wait: [apply] };
  const im = new Image();
  im.onload = () => {
    const n = 256, cv = document.createElement('canvas'); cv.width = cv.height = n;
    const g = cv.getContext('2d'); g.drawImage(im, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n), px = d.data; let sum = 0;
    for (let i = 0; i < px.length; i += 4) { px[i] = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; sum += px[i]; }
    const k = 0.8 * 255 / (sum / (px.length / 4));
    for (let i = 0; i < px.length; i += 4) { const v = Math.min(255, px[i] * k); px[i] = px[i + 1] = px[i + 2] = v; }
    g.putImageData(d, 0, 0);
    rec.cv = cv; rec.wait.forEach(f => f(cv)); rec.wait.length = 0;
  };
  im.src = 'img/' + name + '.jpg';
  return tex;
}
const PAT = {
  // ジャージ: 細かいメッシュの穴 + 斜めのストライプ
  jersey: () => makePattern((g, n) => {
    g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, n, n);
    g.fillStyle = '#cfcfcf';
    for (let i = -n; i < n * 2; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 12, 0); g.lineTo(i + 12 - n, n); g.lineTo(i - n, n); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,.28)';
    for (let y = 0; y < n; y += 4) for (let x = (y / 4 % 2) * 2; x < n; x += 4) g.fillRect(x, y, 1.4, 1.4);
  }, 2, 2),
  // グローブ: 穴あきの合皮 + 縫い目
  glove: () => makePattern((g, n) => {
    g.fillStyle = '#e2e2e2'; g.fillRect(0, 0, n, n);
    g.fillStyle = 'rgba(0,0,0,.4)';
    for (let y = 8; y < n; y += 16) for (let x = (y / 16 % 2) * 8 + 4; x < n; x += 16) { g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.setLineDash([5, 4]); g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(0, 2); g.lineTo(n, 2); g.moveTo(0, n - 2); g.lineTo(n, n - 2); g.stroke();
  }, 2, 1),
  // フレーム: メタリックの粒と細かい傷
  frame: () => makePattern((g, n) => {
    g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 700; i++) { const v = 200 + Math.random() * 55 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * n, Math.random() * n, 1.3, 1.3); }
    g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 0.7;
    for (let i = 0; i < 14; i++) { const x = Math.random() * n, y = Math.random() * n; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.random() * 14 - 7, y + Math.random() * 14 - 7); g.stroke(); }
  }, 1, 3),
  // タイヤ: ゴムの粒 + 土のかすれ
  tire: () => makePattern((g, n) => {
    g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 900; i++) { const v = 150 + Math.random() * 100 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * n, Math.random() * n, 1.6, 1.6); }
    for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.arc(Math.random() * n, Math.random() * n, 3 + Math.random() * 6, 0, 7); g.fill(); }
  }, 6, 1),
};
function makeModel(jerseyCol, frameCol) {
  const V = THREE.Vector3, Qn = THREE.Quaternion;
  const root = new THREE.Group();
  const frame = new THREE.Group(); root.add(frame);
  const bikeG = new THREE.Group(); frame.add(bikeG);          // 車体全体(テーブルトップなどで回る)
  const rearG = new THREE.Group(); bikeG.add(rearG);          // 後ろ三角+リアホイール(テールウィップで回る)
  const riderGroup = new THREE.Group(); frame.add(riderGroup);

  const M = {
    frame: new THREE.MeshLambertMaterial({ color: frameCol === undefined ? 0xff8a3d : frameCol, map: upgradeWithPhoto(PAT.frame(), 'bike-frame', 1, 2) }),
    dark: new THREE.MeshLambertMaterial({ color: 0x1b1b1f }),
    metal: new THREE.MeshLambertMaterial({ color: 0xb8bcc4 }),
    tire: new THREE.MeshLambertMaterial({ color: 0x2a2a30, emissive: 0x0b0b0e, map: upgradeWithPhoto(PAT.tire(), 'bike-tire', 5, 1) }),
    jersey: new THREE.MeshLambertMaterial({ color: jerseyCol === undefined ? 0x2d6cdf : jerseyCol, map: upgradeWithPhoto(PAT.jersey(), 'bike-jersey', 2, 2) }),
    pants: new THREE.MeshLambertMaterial({ color: 0x22252e }),
    skin: new THREE.MeshLambertMaterial({ color: 0xe8b999 }),
    helmet: new THREE.MeshLambertMaterial({ color: 0xf4f1ea }),
    visor: new THREE.MeshLambertMaterial({ color: 0x2b2d36 }),
    shoe: new THREE.MeshLambertMaterial({ color: 0xe9e9ee }),
    glove: new THREE.MeshLambertMaterial({ color: 0x3c3f4a, map: PAT.glove() }),
    grip: new THREE.MeshLambertMaterial({ color: 0x161618 }),
    fork: new THREE.MeshLambertMaterial({ color: 0xd9a441 }),
    rotor: new THREE.MeshLambertMaterial({ color: 0x9aa0aa }),
    accent: new THREE.MeshLambertMaterial({ color: 0xff8a3d }),
    lens: new THREE.MeshBasicMaterial({ color: 0x9fe8c8 }),
  };
  const knobGeo = new THREE.BoxGeometry(0.03, 0.024, 0.026);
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
    // タイヤのブロック(3列・互い違い)。胸視点で前輪がアップになるので凸凹を付ける
    const NK = 26, knobs = new THREE.InstancedMesh(knobGeo, M.tire, NK * 3), d = new THREE.Object3D();
    let ki = 0;
    for (let c = 0; c < 3; c++) for (let i = 0; i < NK; i++) {
      const a = (i + (c === 1 ? 0.5 : 0)) / NK * Math.PI * 2;
      d.position.set((c - 1) * 0.034, Math.cos(a) * 0.351, Math.sin(a) * 0.351);
      d.rotation.set(a, 0, (c - 1) * -0.4); d.updateMatrix(); knobs.setMatrixAt(ki++, d.matrix);
    }
    g.add(knobs);
    // ディスクブレーキのローター(くり抜き穴つき)
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.004, 24), M.rotor);
    rotor.rotation.z = Math.PI / 2; rotor.position.x = -0.045; g.add(rotor);
    const rotorHole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.006, 12), M.dark);
    rotorHole.rotation.z = Math.PI / 2; rotorHole.position.x = -0.045; g.add(rotorHole);
    // リムのデカール(蛍光色の帯)
    const decal = new THREE.Mesh(new THREE.TorusGeometry(0.262, 0.0065, 4, 28, 0.9), M.accent);
    decal.rotation.y = Math.PI / 2; g.add(decal);
    return g;
  }
  const rearWheel = makeWheel(); rearG.add(rearWheel);
  const fork = new THREE.Group(); bikeG.add(fork);
  fork.position.copy(P.headTop);
  const frontWheel = makeWheel(); fork.add(frontWheel);
  const steerAxis = new V().copy(P.headBot).sub(P.headTop).normalize();
  const forkL = tube(fork, M.fork, 0.017), forkR = tube(fork, M.fork, 0.017);
  const bar = tube(fork, M.dark, 0.012);
  const gripL = tube(fork, M.grip, 0.017), gripR = tube(fork, M.grip, 0.017);
  const stem = tube(fork, M.dark, 0.016);
  {
    const barC = new V(0, 0.07, 0), barL = new V(-0.37, 0.07, 0), barR = new V(0.37, 0.07, 0);
    link(stem, new V(0, 0, 0), barC);
    link(bar, barL, barR);
    link(gripL, barL, new V(-0.46, 0.07, 0)); link(gripR, barR, new V(0.46, 0.07, 0));
  }
  const frontAxleLocal = new V().copy(P.frontAxle).sub(P.headTop);
  {
    const aL = frontAxleLocal.clone().add(new V(-0.045, 0, 0)), aR = frontAxleLocal.clone().add(new V(0.045, 0, 0));
    const tL = new V(-0.04, -0.2, -0.05), tR = new V(0.04, -0.2, -0.05);
    link(forkL, tL, aL); link(forkR, tR, aR);
    // サスペンションフォーク: 上は金色のスタンション、下は太いロアレッグ
    link(tube(fork, M.dark, 0.026), tL.clone().lerp(aL, 0.5), aL);
    link(tube(fork, M.dark, 0.026), tR.clone().lerp(aR, 0.5), aR);
    const crown = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.04, 0.06), M.dark));
    crown.position.set(0, -0.2, -0.05); fork.add(crown);
    const arch = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.03), M.dark));
    arch.position.set(0, -0.36, -0.06); fork.add(arch);
    // ステム(ハンドルを留める箱)・ヘッドセットのキャップ・サイクルコンピューター
    const stemBox = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 0.075), M.dark));
    stemBox.position.set(0, 0.045, -0.025); fork.add(stemBox);
    const cap = shadowOn(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 12), M.accent));
    cap.position.set(0, 0.0, 0.01); fork.add(cap);
    const comp = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.022, 0.05), M.dark));
    comp.position.set(-0.115, 0.09, -0.02); comp.rotation.x = 0.35; fork.add(comp);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.058, 0.034), M.lens);
    screen.rotation.x = -Math.PI / 2 + 0.35; screen.position.set(-0.115, 0.1025, -0.022); fork.add(screen);
    // ブレーキレバー(指をかける)とクランプ
    for (const sd of [-1, 1]) {
      link(tube(fork, M.metal, 0.0085), new V(sd * 0.355, 0.075, -0.005), new V(sd * 0.31, 0.058, -0.135));
      const cl = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.034, 0.03), M.dark));
      cl.position.set(sd * 0.355, 0.07, -0.015); fork.add(cl);
      const endCap = shadowOn(new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 10), M.accent));
      endCap.rotation.z = Math.PI / 2; endCap.position.set(sd * 0.466, 0.07, 0); fork.add(endCap);
    }
    // ブレーキホース
    link(tube(fork, M.dark, 0.005), new V(-0.31, 0.058, -0.1), new V(-0.04, -0.02, 0.0));
    link(tube(fork, M.dark, 0.005), new V(-0.04, -0.02, 0.0), new V(-0.03, -0.2, -0.04));
  }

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
  // グローブ: 手のひら+指(グリップに巻く)+親指+手首のカフ。胸視点でいちばん近くに見える部分
  function makeHand(sd) {
    const h = new THREE.Group();
    const box = (w, hh, d, x, y, z, mat, rz) => { const m = shadowOn(new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat || M.glove)); m.position.set(x, y, z); if (rz) m.rotation.z = rz; h.add(m); return m; };
    box(0.098, 0.05, 0.1, 0, 0.034, 0.02);                  // 手のひら(グリップの上〜手前)
    box(0.092, 0.07, 0.032, 0, 0.0, -0.045);                // 指(グリップの前側に回る)
    box(0.09, 0.026, 0.056, 0, -0.04, -0.02);               // 指先(グリップの下に回る)
    box(0.03, 0.03, 0.07, -sd * 0.056, 0.012, 0.0);         // 親指
    box(0.1, 0.016, 0.1, 0, 0.062, 0.03, M.accent);         // 甲のワンポイント
    return h;
  }
  const handMeshL = makeHand(-1), handMeshR = makeHand(1);
  riderGroup.add(handMeshL, handMeshR);
  const cuffL = tube(riderGroup, M.glove, 0.046), cuffR = tube(riderGroup, M.glove, 0.046);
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
    const barAt = sd => new V(sd * 0.418, 0.07, 0).applyMatrix4(fork.matrix).applyMatrix4(bikeG.matrix);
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
    // グローブ(ハンドルと同じ向き)と手首のカフ
    _qa.copy(bikeG.quaternion).multiply(fork.quaternion);
    handMeshL.position.copy(handL); handMeshL.quaternion.copy(_qa);
    handMeshR.position.copy(handR); handMeshR.quaternion.copy(_qa);
    link(cuffL, handL, tmp.copy(handL).lerp(j1c.copy(handL).add(armDirL), 1));
    link(cuffR, handR, tmp.copy(handR).lerp(j1c.copy(handR).add(armDirR), 1));
  }
  const j1c = new V(), armDirL = new V(), armDirR = new V();
  function legIK(h, p, thigh, shin, shoe) {
    ik(h, p, 0.43, 0.43, bendLeg, j1);
    link(thigh, h, j1); link(shin, j1, p);
    shoe.position.set(p.x, p.y + 0.02, p.z - 0.04);
  }
  function armIK(sh, hand, up_, fore, side) {
    bendArm.set(side * 0.7, -0.3, 0.2);
    ik(sh, hand, 0.30, 0.30, bendArm, j2);
    link(up_, sh, j2); link(fore, j2, hand);
    (side < 0 ? armDirL : armDirR).copy(j2).sub(hand).normalize().multiplyScalar(0.1);   // 手首から肘の向きへ10cm(カフの長さ)
  }

  // 胸視点: カメラが胸の位置に来るので、胴体と頭は消して、腕・手・ハンドル・前輪だけ見せる
  function setChest(on) { torso.visible = !on; neck.visible = !on; }
  function detachRider(scene) { riderDetached = true; scene.attach(riderGroup); }
  function attachRider() {
    riderDetached = false;
    frame.add(riderGroup);
    riderGroup.position.set(0, 0, 0); riderGroup.quaternion.identity();
  }
  function addTo(scene) { scene.add(root); }

  return { root, riderGroup, setChest, update, detachRider, attachRider, addTo, get detached() { return riderDetached; } };
}
const Model = makeModel();
