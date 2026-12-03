'use strict';
/* =====================================================================
   Bike : マウンテンバイクの物理（自作の剛体シミュレーション）
   - 1つの剛体(自転車+ライダー 88kg)。重心まわりに 3軸の慣性
   - 前後サスペンション: 非線形(だんだん硬くなる)ばね + 伸び/縮みで違うダンパー
   - タイヤ: 摩擦円(横グリップ+駆動/ブレーキの合計がμN以内)
   - ライダーのバランス: 地面からの反力の向きに車体を傾ける(=コーナーで自然にバンクする)
   - 空中では角運動量が保存される。前後の体重移動で回転を操作する
   座標: 車体の前=-z, 右=+x, 上=+y
   ===================================================================== */
function makeBike() {
  const V = THREE.Vector3, Q = THREE.Quaternion;
  const M = 88, G = 9.81, RW = 0.35;
  const STEER_A = 8.0;                             // ハンドルで出せる横加速の上限(m/s²)。タイヤの限界(約10)の手前
  const IX = 30, IY = 14, IZ = 12;                  // ピッチ / ヨー / ロール の慣性
  const K0 = 9000, K1 = 122000, TRAVEL = 0.30, KSTOP = 70000;
  const AXLE_Y = -0.667, AXLE_Z = 0.58;
  const SAMP = [-0.3, -0.15, 0, 0.15, 0.3];
  const SQ = SAMP.map(s => Math.sqrt(RW * RW - s * s));
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

  // 当たり判定の点(車体ローカル)。ここが地面に触れたら転倒
  const HULL = [
    { p: new V(0, 0.62, -0.18), r: 0.17, name: 'head' },
    { p: new V(0, 0.30, -0.06), r: 0.22, name: 'body' },
    { p: new V(0, -0.02, -0.52), r: 0.10, name: 'bars' },
    { p: new V(0.37, -0.02, -0.46), r: 0.07, name: 'barL' },
    { p: new V(-0.37, -0.02, -0.46), r: 0.07, name: 'barR' },
    { p: new V(0, -0.02, 0.34), r: 0.12, name: 'rear' },
  ];

  const s = {
    pos: new V(), vel: new V(), q: new Q(), w: new V(),
    shift: 0, steerS: 0, steerAng: 0,
    stamina: 1, sprintLock: false, hopCharge: 0, hopExtra: 0, hopCool: 0,
    crashed: false, crashTime: 0, crashReason: '',
    rear: { grounded: false, c: 0, N: 0, vlong: 0, skid: false },
    front: { grounded: false, c: 0, N: 0, vlong: 0, skid: false },
    airTime: 0, pitchSum: 0, yawSum: 0, rollLean: 0, lowside: 0,
    wasGround: true, coyote: 0, speed: 0, vlongBody: 0,
    events: [], lastImpact: 0, slope: 0, mu: 1, sprinting: false, powerNow: 0, assist: 1, hAbove: 0, tLand: 0, reversing: false, brakeEff: 0,
    kin: { back: false, on: false, th: 0, psi: 0, ph: 0, dth: 0, dpsi: 0, dph: 0, thTurns: 0, psiTurns: 0, th0: 0, psiBase: 0 },
  };

  // 作業用ベクトル(毎回newしない)
  const fwd = new V(), up = new V(), right = new V();
  const F = new V(), T = new V(), Fsum = new V();
  const tA = new V(), tB = new V(), tC = new V(), tD = new V(), tN = new V(), tRel = new V(), tV = new V(), tF = new V(), tL = new V(), tFv = new V(), tCr = new V(), tW = new V();
  const tQ = new Q(), tQ2 = new Q(), qi = new Q();
  const Y_UP = new V(0, 1, 0);

  function reset(x, z, yaw, speed) {
    const y = World.height(x, z);
    s.pos.set(x, y + 1.05, z);
    const n = World.normal(x, z, tN);
    tQ.setFromAxisAngle(Y_UP, yaw);
    tQ2.setFromUnitVectors(Y_UP, n);
    s.q.copy(tQ2).multiply(tQ);
    tA.set(0, 0, -1).applyQuaternion(s.q);
    s.vel.copy(tA).multiplyScalar(speed || 0);
    s.w.set(0, 0, 0);
    s.shift = 0; s.steerS = 0; s.steerAng = 0; s.hopCharge = 0; s.hopExtra = 0; s.hopCool = 0;
    s.crashed = false; s.crashTime = 0; s.airTime = 0; s.pitchSum = 0; s.yawSum = 0; s.lowside = 0;
    s.wasGround = true; s.coyote = 0; s.kin.on = false;
    s.rear.grounded = s.front.grounded = false;
    s.events.length = 0;
  }

  function crash(reason) {
    if (s.crashed) return;
    s.crashed = true; s.crashTime = 0; s.crashReason = reason;
    s.events.push({ type: 'crash', reason });
  }

  // 壁(バンク)に乗っているときの横加速の上乗せ(m/s²)。
  // 内側へ傾いた面では、面の押し返しが向心力の一部を出してくれる(遠心力を壁が受け止める)。
  // 曲がる側(turn: 左が+)へ面が傾いているときだけ効く。傾き角φのとき、摩擦係数μ=AMAX/G として a=G(tanφ+μ)/(1-μtanφ)
  function bankExtra(turn, base) {
    if (!s.wasGround || Math.abs(turn) < 0.01) return 0;
    World.normal(s.pos.x, s.pos.z, tN);
    const hl = Math.hypot(fwd.x, fwd.z) || 1;
    const side = (tN.x * (-fwd.z) + tN.z * fwd.x) / hl;           // 面の法線が進行方向の右へどれだけ傾くか
    const toward = turn > 0 ? -side : side;                        // 曲がる中心側へ傾いているか(+なら味方)
    if (toward <= 0.05) return 0;
    const phi = Math.asin(clamp(toward, 0, 0.93));
    const mu = base / G, t = Math.tan(phi);
    return clamp(G * (t + mu) / Math.max(1 - mu * t, 0.25) - base, 0, 12);
  }
  function wheel(wh, isFront, dt, ctl, anyDrive) {
    // 車体が前後に動く分(体重移動)だけフレームの位置がずれる
    tA.set(0, AXLE_Y, (isFront ? -AXLE_Z : AXLE_Z) - s.shift).applyQuaternion(s.q).add(s.pos); // フル伸長時の車軸(world)
    // タイヤの進行方向(水平)
    tF.copy(fwd);
    if (isFront) { tQ2.setFromAxisAngle(up, -s.steerAng); tF.applyQuaternion(tQ2); }
    tF.y = 0; tF.normalize();
    let req = -1e9;
    for (let i = 0; i < 5; i++) {
      const H = World.height(tA.x + tF.x * SAMP[i], tA.z + tF.z * SAMP[i]) + SQ[i];
      if (H > req) req = H;
    }
    const cv = req - tA.y;
    if (cv <= 0 || up.y < 0.2) { wh.grounded = false; wh.c = 0; wh.N = 0; wh.skid = false; return; }
    const c = cv / Math.max(up.y, 0.35);
    World.normal(tA.x, tA.z, tN);
    // 横傾きの地面でタイヤが受ける押し返しの横成分を弱める
    // (実際はタイヤのたわみ・ハンドルの逃げで吸収される。入れないと小石でヨーが暴れる)
    {
      const rx = -tF.z, rz = tF.x;                      // タイヤ進行方向(水平)に対する右
      const nl = tN.x * rx + tN.z * rz;
      // 壁(バンク・ウォールライド)のような急な横傾きでは弱めない(弱めると壁に支えられず滑り落ちる)
      const kk = 0.55 * (1 - World.sstep(0.3, 0.6, Math.abs(nl)));
      tN.x -= rx * nl * kk; tN.z -= rz * nl * kk; tN.normalize();
    }
    // 実際の車軸位置と接地点
    tB.copy(tA).addScaledVector(up, c);
    tC.copy(tB).addScaledVector(tN, -RW);                 // 接地点
    tRel.copy(tC).sub(s.pos);
    // ロール回転は「ライダーのバランス」で扱うので接地速度からは除く
    tW.copy(s.w).addScaledVector(fwd, -s.w.dot(fwd));
    tV.crossVectors(tW, tRel).add(s.vel);
    const vn = tV.dot(tN);
    // サスペンション(ばね+ダンパー)
    const Fs = c <= TRAVEL ? K0 * c + K1 * c * c * c : (K0 * TRAVEL + K1 * TRAVEL * TRAVEL * TRAVEL) + KSTOP * (c - TRAVEL);
    const cd = (vn < 0 ? 900 : 1500) + (c > TRAVEL ? 3500 : 0);
    let Fn = Fs - cd * vn;
    if (Fn < 0) Fn = 0; if (Fn > 14000) Fn = 14000;
    // 着地の瞬間
    if (!wh.grounded && !s.wasGround && -vn > s.lastImpact) s.lastImpact = -vn;
    wh.grounded = true; wh.c = c; wh.N = Fn;
    // タイヤの向き(接地面に投影)
    tF.addScaledVector(tN, -tF.dot(tN)).normalize();
    tL.crossVectors(tF, tN);                              // 右向き
    const vlong = tV.dot(tF), vlat = tV.dot(tL);
    wh.vlong = vlong;
    const off = World.offTrail(tC.x, tC.z);
    const mu = 1.02;                               // 草でも滑らない(転がり抵抗 crr だけ増える)
    s.mu = mu;
    const crr = 0.009 + 0.026 * off;
    // 横方向: ほぼクーロン摩擦(なめらか)
    let Fl = -mu * Fn * Math.tanh(vlat / 0.35);
    // 前後方向
    let Fx = 0;
    if (!isFront) Fx += anyDrive;
    wh.vlat = vlat;
    const brakeF = isFront ? s.brakeEff * 270 : s.brakeEff * 300;   // Cキー=後輪だけブレーキ(ドリフト)
    const brakeCmd = brakeF * Math.tanh(vlong / 0.25);
    Fx -= brakeCmd;
    Fx -= crr * Fn * Math.tanh(vlong / 0.3);
    const lim = mu * Fn;
    const allowed = Math.max(Math.sqrt(Math.max(0, lim * lim - Fl * Fl)), 0.25 * lim);   // 横のグリップを優先(ブレーキで曲がれなくならない)
    wh.skid = false;
    if (Fx > allowed) Fx = allowed; else if (Fx < -allowed) { Fx = -allowed; wh.skid = Math.abs(vlong) > 2; }
    wh.skid = false;                                     // 横滑り(ドリフト)状態は作らない
    // 力を合成
    tFv.set(0, 0, 0).addScaledVector(tN, Fn).addScaledVector(tF, Fx).addScaledVector(tL, Fl);
    F.add(tFv); Fsum.add(tFv);
    tCr.crossVectors(tRel, tFv); T.add(tCr);
  }

  /* 空中の姿勢制御。q = Ry(ψ)·Rx(θ)·Rz(φ) の3つの角度を、角速度の指令でなめらかに動かす。
     - 宙返り(θ)・スピン(ψ)は「予約」方式: Bike.addTurn() で1回転ぶんを予約すると、自動で回りきって着地姿勢に戻る
     - 予約が無いときは「進行方向に向く」「着地間際は地面の傾きに合わせる」
     - バック(後ろ向きに飛んでいる)ときは、車体の向きを進行方向の逆に保つ(フェイキー) */
  const eul = new THREE.Euler(0, 0, 0, 'YXZ');
  const TWO_PI = Math.PI * 2;
  function airAttitude(dt, ctl, landing, hsp, hx, hz, speed) {
    const k = s.kin, aLv = s.assist;
    if (!k.on) {
      eul.setFromQuaternion(s.q, 'YXZ');
      k.th = eul.x; k.psi = eul.y; k.ph = eul.z;
      k.dpsi = s.w.y; k.dth = s.w.x * Math.cos(k.psi) - s.w.z * Math.sin(k.psi);
      tA.set(0, 0, 1).applyQuaternion(s.q); k.dph = s.w.dot(tA);
      k.thTurns = 0; k.psiTurns = 0; k.th0 = k.th;
      k.back = s.vlongBody < -1;                         // 離陸の瞬間に「後ろ向きで飛んでいるか」を決めて固定(宙返り中に反転しないように)
      const vh0 = hsp > 2.5 ? Math.atan2(-s.vel.x, -s.vel.z) + (k.back ? Math.PI : 0) : k.psi;
      k.psiBase = vh0 + TWO_PI * Math.round((k.psi - vh0) / TWO_PI);
      k.on = true;
    }
    const back = k.back, fdir = back ? -1 : 1;
    // ヨー(向き)
    if (hsp > 2.5) {
      const vh = Math.atan2(-s.vel.x, -s.vel.z) + (back ? Math.PI : 0);
      k.psiBase = vh + TWO_PI * Math.round((k.psiBase - vh) / TWO_PI);
    }
    let ye = k.psiBase + TWO_PI * k.psiTurns - k.psi;
    if (k.psiTurns !== 0 && Math.abs(ye) < 0.15) { k.psi -= TWO_PI * k.psiTurns; k.psiTurns = 0; ye = k.psiBase - k.psi; }   // 回りきった
    let wantYaw = Math.sign(ye) * Math.min(Math.sqrt(2 * (landing ? 50 : 40) * Math.abs(ye)), 13);
    if (k.psiTurns === 0) wantYaw = wantYaw * aLv - ctl.steer * 0.4;
    const yb = Math.abs(wantYaw) < Math.abs(k.dpsi) ? 160 : 110;
    k.dpsi += clamp(wantYaw - k.dpsi, -yb * dt, yb * dt);
    // ピッチ
    let base = k.th0;
    if (landing) { World.normal(s.pos.x + hx * 0.5, s.pos.z + hz * 0.5, tN); base = Math.atan2(-(tN.x * hx * fdir + tN.z * hz * fdir), tN.y); }
    else if (speed > 2.5) base = Math.atan2(s.vel.y * fdir, hsp);
    if (k.thTurns === 0) base = k.th0 + aLv * (base - k.th0);
    let te = base + TWO_PI * k.thTurns - k.th;
    if (k.thTurns !== 0 && Math.abs(te) < 0.15) { k.th -= TWO_PI * k.thTurns; k.thTurns = 0; te = base - k.th; }
    let wantPitch = Math.sign(te) * Math.min(Math.sqrt(2 * (landing ? 50 : 40) * Math.abs(te)), 13);
    const pb = Math.abs(wantPitch) < Math.abs(k.dth) ? 160 : 105;
    k.dth += clamp(wantPitch - k.dth, -pb * dt, pb * dt);
    // ロール(φ>0 は左へ傾く向き。ハンドル入力で少し傾ける)
    const wantRoll = clamp(10 * (-ctl.steer * 0.55 - k.ph), -6, 6);
    k.dph += clamp(wantRoll - k.dph, -60 * dt, 60 * dt);
    k.psi += k.dpsi * dt; k.th += k.dth * dt; k.ph += k.dph * dt;
    eul.set(k.th, k.psi, k.ph, 'YXZ');
    s.q.setFromEuler(eul);
    s.w.set(Math.cos(k.psi) * k.dth, k.dpsi, -Math.sin(k.psi) * k.dth);
    tB.set(0, 0, 1).applyQuaternion(s.q).multiplyScalar(k.dph);
    s.w.add(tB);
  }
  // 空中で回転を1回転ぶん予約する。axis: 'pitch'(+1=バックフリップ, -1=フロントフリップ) / 'yaw'(+1=左スピン, -1=右スピン)
  function addTurn(axis, dir) {
    if (!s.kin.on || s.crashed) return false;
    if (axis === 'pitch') s.kin.thTurns += dir; else s.kin.psiTurns += dir;
    return true;
  }

  function step(dt, ctlIn) {
    const ctl = s.crashed ? NOCTL : ctlIn;
    fwd.set(0, 0, -1).applyQuaternion(s.q);
    up.set(0, 1, 0).applyQuaternion(s.q);
    right.set(1, 0, 0).applyQuaternion(s.q);
    const speed = s.vel.length();
    s.speed = speed;
    s.vlongBody = s.vel.dot(fwd);

    // ----- ライダーの操作 -----
    // ブレーキを押し続けて止まったら、そのまま後ろへ進む(バック)
    const reversing = !s.crashed && ctl.brake > 0 && ctl.pedal <= 0 && s.vlongBody < 0.5 && s.wasGround;
    s.reversing = reversing;
    s.brakeEff = reversing ? 0 : ctl.brake;
    const slopeShift = s.wasGround ? clamp(-fwd.y * 0.8, -0.05, 0.16) : 0;   // 下りでは自然に体が後ろへ
    const tgtShift = clamp(ctl.pitch * 0.20 + s.brakeEff * 0.17 - s.hopCharge * 0.06 + slopeShift, -0.2, 0.26);
    s.shift += clamp(tgtShift - s.shift, -1.4 * dt, 1.4 * dt);
    s.steerS += (ctl.steer - s.steerS) * (1 - Math.exp(-12 * dt));
    const vv = Math.max(s.vlongBody, 0);
    const vs = Math.abs(s.vlongBody);
    // ハンドルを切れる量は「横Gの予算」で決める。タイヤが耐えられる横加速(約10m/s²)より少し手前(STEER_A)で頭打ちにして、
    // どれだけ長く押しっぱなしにしても「曲がりすぎて前輪が滑る→操作不能」にならないようにする(速いほど少ししか切れない)
    const sa = STEER_A + (vs > 3 ? bankExtra(-s.steerS, STEER_A) : 0);   // 壁の上では壁が横Gを受けるので、そのぶん深く切れる
    const dmax = clamp(Math.atan(1.16 * sa / (vs * vs + 1.0)), 0.012, 0.52);
    s.steerAng = s.steerS * dmax;

    F.set(0, -M * G, 0); T.set(0, 0, 0); Fsum.set(0, 0, 0);
    const aero = (ctl.pedal > 0 && vv > 10 && s.wasGround) ? 0.72 : 1;        // こぎながら高速だと自動で前傾(空気抵抗が減る)
    F.addScaledVector(s.vel, -0.5 * 1.2 * 0.42 * aero * speed);                // 空気抵抗

    // ペダル出力(スピードが出やすいよう強め)
    let drive = 0;
    if (ctl.pedal > 0) {
      // 使い切ったら、Shiftを離すかスタミナが3割戻るまでダッシュ禁止(しきい値でON/OFFがちらつくのを防ぐ)
      if (s.stamina <= 0.02) s.sprintLock = true;
      else if (!ctl.sprint || s.stamina > 0.3) s.sprintLock = false;
      const sprint = ctl.sprint && !s.sprintLock;
      const pf = 0.55 + 0.45 * Math.sqrt(Math.max(s.stamina, 0));
      s.sprinting = sprint;
      const P = (sprint ? 1050 : 330) * pf * ctl.pedal;                // ダッシュは出力を大きく(以前720)
      const cad = sprint ? 1 - World.sstep(16, 27, vv) : 1 - World.sstep(13, 23, vv);   // ダッシュ中は高速まで空回りしにくい
      drive = Math.min(P / Math.max(vv, 1.4), sprint ? 700 : 400) * cad;
      s.stamina -= (sprint ? 0.12 : (vv > 8 ? 0 : 0.004)) * dt * ctl.pedal;   // 高速で流しているときは消耗しない
      if (!sprint) s.stamina += 0.03 * dt;
      s.powerNow = P * cad;
    } else {
      s.stamina += 0.1 * dt; s.powerNow = 0; s.sprinting = false;
    }
    if (reversing) drive = -260 * clamp((3.4 + s.vlongBody) / 1.2, 0, 1);       // 後ろへ(最大 約12km/h)
    s.stamina = clamp(s.stamina, 0, 1);

    // ジャンプ(バニーホップ): 押している間しゃがんで、離すと跳ぶ
    s.hopCool -= dt;
    // ゲージ: 0.42秒でふつうの最大(今までのジャンプ)、さらに押し続けると約1秒で「ため」MAX = ふつうの2倍の高さ
    if (ctl.hop && s.wasGround) {
      if (s.hopCharge < 1) s.hopCharge = Math.min(1, s.hopCharge + dt / 0.42);
      else s.hopExtra = Math.min(1, s.hopExtra + dt / 1.0);
    }
    else if (ctl.hop) { /* 空中のSpaceはトリック用 */ }
    else if (s.hopCharge > 0) {
      if (s.hopCharge > 0.12 && s.hopCool <= 0 && (s.rear.grounded || s.front.grounded || s.coyote > 0)) {
        const ch = s.hopCharge, ex = s.hopExtra;
        // 高さは速度の2乗に比例するので、MAX(ex=1)で上向きの速度を√2倍 = 高さ2倍
        s.vel.addScaledVector(up, (1.5 + 2.2 * ch) * (1 + (Math.SQRT2 - 1) * ex));
        s.w.addScaledVector(right, 1.3 * ch);
        s.hopCool = 0.4;
        s.events.push({ type: 'hop', power: ch + ex });
      }
      s.hopCharge = 0; s.hopExtra = 0;
    }

    // ----- 車輪 -----
    s.lastImpact = 0;
    wheel(s.rear, false, dt, ctl, drive);
    wheel(s.front, true, dt, ctl, 0);
    const anyGround = s.rear.grounded || s.front.grounded;
    if (anyGround) s.coyote = 0.1; else s.coyote -= dt;

    // ----- 車体(ライダー・ハンドル等)の地面接触 = 転倒 -----
    for (let i = 0; i < HULL.length; i++) {
      const h = HULL[i];
      tA.copy(h.p); tA.z -= s.shift; tA.applyQuaternion(s.q).add(s.pos);
      const gh = World.height(tA.x, tA.z);
      const pen = gh + h.r - tA.y;
      if (pen > 0) {
        World.normal(tA.x, tA.z, tN);
        tRel.copy(tA).sub(s.pos);
        tV.crossVectors(s.w, tRel).add(s.vel);
        const vn = tV.dot(tN);
        let Fn = 40000 * pen - 900 * vn; if (Fn < 0) Fn = 0; if (Fn > 22000) Fn = 22000;
        tFv.copy(tN).multiplyScalar(Fn);
        tB.copy(tV).addScaledVector(tN, -vn);                              // 接線速度
        const vt = tB.length();
        tFv.addScaledVector(tB, -Math.min(0.8 * Fn / (vt + 1e-3), 700));
        F.add(tFv); tCr.crossVectors(tRel, tFv); T.add(tCr);
        if (!s.crashed && (Fn > 600 || h.name === 'head')) {
          s.crashHull = h.name;
          s.crashCtx = { pitch: Math.asin(clamp(fwd.y, -1, 1)) * 57.3, lean: s.rollLean * 57.3, air: !(s.rear.grounded || s.front.grounded), fc: s.front.c, rc: s.rear.c, pen };
          crash(h.name === 'head' ? 'あたまから落ちた！' : '車体が地面に当たった！');
        }
      }
    }

    // ----- 木・岩 -----
    {
      const obs = World.obstaclesNear(s.pos.x, s.pos.z);
      for (let k = 0; k < 3; k++) {
        if (k === 0) tA.set(0, AXLE_Y, -AXLE_Z - s.shift); else if (k === 1) tA.set(0, AXLE_Y, AXLE_Z - s.shift); else tA.set(0, 0.2, -0.2);
        tA.applyQuaternion(s.q).add(s.pos);
        const baseY = k === 2 ? tA.y - 0.5 : tA.y - RW * 0.7;
        for (let i = 0; i < obs.length; i++) {
          const o = obs[i];
          const dx = tA.x - o.x, dz = tA.z - o.z;
          const rr = o.r + (k === 2 ? 0.25 : 0.12);
          const d2 = dx * dx + dz * dz;
          if (d2 > rr * rr || baseY > o.top) continue;
          const d = Math.sqrt(d2) + 1e-6;
          const nx = dx / d, nz = dz / d;
          const vrel = s.vel.x * nx + s.vel.z * nz;
          s.pos.x += nx * (rr - d); s.pos.z += nz * (rr - d);
          if (vrel < 0) {
            s.vel.x -= nx * vrel * 1.12; s.vel.z -= nz * vrel * 1.12;
            s.vel.multiplyScalar(0.9);
            s.events.push({ type: 'bump', v: -vrel });
            if (-vrel > 5.2 && !s.crashed) crash(o.type === 'tree' ? '木にぶつかった！' : '岩にぶつかった！');
            else if (-vrel > 2) s.w.addScaledVector(up, (nx * fwd.z - nz * fwd.x) * 0.5 * -vrel);
          }
        }
      }
    }

    // ----- ライダーのバランス(ロール) -----
    s.rollLean = Math.asin(clamp(-right.y, -1, 1));
    const wRoll = s.w.dot(fwd);
    if (anyGround && !s.crashed) {
      // タイヤ・サスの力が作るロール方向のトルクは捨てる(ロールはライダーが制御)
      T.addScaledVector(fwd, -T.dot(fwd));
      const Fr = Fsum.dot(right), Fu = Fsum.dot(up);
      const e = Math.atan2(Fr, Math.max(Fu, 60));
      const tq = clamp(3800 * e - 330 * wRoll, -1900, 1900);
      T.addScaledVector(fwd, tq);
      // 傾きすぎの判定は「地面に対する傾き」で行う(壁を走っているときは、壁と同じ角度に傾いていて当たり前)
      World.normal(s.pos.x, s.pos.z, tN);
      const relLean = Math.asin(clamp(-right.dot(tN), -1, 1));
      if (Math.abs(relLean) > 1.08) { s.lowside += dt; if (s.lowside > 0.22) crash('バランスを崩した！'); }
      else s.lowside = Math.max(0, s.lowside - dt);
    }
    // ----- 横滑り止め(ESC) -----
    // 速いまま曲げすぎると前後のタイヤが同時に滑り、ハンドルを戻しても回り続けて操作不能になる。
    // そこで「ハンドルが指す向きの回転の速さ」を目標に、実際のヨー回転をそこへ寄せるトルクを足す。
    // 目標はタイヤの限界(横加速 AMAX)を超えない範囲にするので、押しっぱなしでもスピンしない。ハンドルを戻せばすぐ直進に戻る。
    if (anyGround && !s.crashed) {
      const vh = Math.hypot(s.vel.x, s.vel.z), v = s.vlongBody;
      if (vh > 1.5 && v > 0.5) {
        const fl = Math.hypot(fwd.x, fwd.z) || 1;
        let beta = Math.atan2(-s.vel.x, -s.vel.z) - Math.atan2(-fwd.x / fl, -fwd.z / fl);   // 進行方向が車体の向きからどれだけずれたか(左が+)
        beta = wrapPi(beta);
        if (Math.abs(beta) < 1.9) {
          const rKin = -v * Math.tan(s.steerAng) / 1.16;                       // ハンドルなりの回転速度(左が+)
          const AMAX = 8.5 + bankExtra(rKin, 8.5);                             // 壁の上は壁が遠心力を受け止める
          const rLim = AMAX / Math.max(vh, 3);
          const rDes = clamp(rKin, -rLim, rLim) + clamp(beta, -0.6, 0.6) * 2.2;  // 横滑りしていたら、向きを進行方向へ戻す
          const load = clamp((s.front.N + s.rear.N) / 900, 0, 1);               // 接地が弱いとき(ジャンプ直後など)は弱める
          T.addScaledVector(up, clamp(110 * (rDes - s.w.dot(up)), -520, 520) * load);
        }
      }
    }
    // ----- 空中・片輪浮きの姿勢づくり -----
    // 操作なし: ライダーが自然に「落ちていく方向」へ車体を合わせ、着地間際は地面の傾きに合わせる。
    // 宙返りの途中なら回転の向きのまま回りきる(戻ろうとしない)。
    s.hAbove = anyGround ? 0 : s.pos.y - World.height(s.pos.x, s.pos.z);
    s.tLand = anyGround ? 0 : (s.vel.y + Math.sqrt(s.vel.y * s.vel.y + 2 * G * Math.max(s.hAbove - 0.95, 0))) / G;   // 着地まであと何秒か
    const assistLv = s.assist;
    const hsp = Math.hypot(s.vel.x, s.vel.z);
    let hx, hz;
    if (hsp > 2) { hx = s.vel.x / hsp; hz = s.vel.z / hsp; }
    else { const fl = Math.hypot(fwd.x, fwd.z) || 1; hx = fwd.x / fl; hz = fwd.z / fl; }
    const landing = !anyGround && s.hAbove < 1.7 && s.vel.y < 0;
    const pitchRate = s.w.dot(right);
    const bodyPitch = Math.atan2(fwd.y, fwd.x * hx + fwd.z * hz);
    const groundPitchAt = () => {
      World.normal(s.pos.x + hx * 0.5, s.pos.z + hz * 0.5, tN);
      return Math.atan2(-(tN.x * hx + tN.z * hz), tN.y);
    };
    if (!s.crashed && anyGround && !(s.rear.grounded && s.front.grounded)) {     // 片輪だけ接地(ウィリー・ストッピー・縁から落ちる時)
      const k = 0.6;
      let tq = 0;
      if (anyGround && ctl.pitch > 0.1 && s.rear.grounded && speed > 1.2) {
        // ウィリー: 前輪が浮いたらバランスポイント(約29°)で保持
        tq = clamp(260 * (0.5 - (bodyPitch - groundPitchAt())) - 80 * pitchRate, -420, 420);
      } else if (anyGround && ctl.pitch < -0.1 && ctl.brake > 0.3 && s.front.grounded && speed > 2.5) {
        // ストッピー(前ブレーキで後輪を浮かせて保持)
        tq = clamp(220 * (-0.5 - (bodyPitch - groundPitchAt())) - 80 * pitchRate, -380, 380);
      } else if (!anyGround && Math.abs(ctl.pitch) > 0.1) {
        // 空中でQ/E: 回転速度を指定(宙返り)
        tq = clamp(150 * (ctl.pitch * 9.5 - pitchRate), -900, 900);
      } else {
        const target = landing ? groundPitchAt() : (speed > 2.5 ? Math.atan2(s.vel.y, hsp) : bodyPitch);
        let err = wrapPi(target - bodyPitch);
        if (Math.abs(s.pitchSum) > 1.8 && Math.abs(err) > 0.8 && Math.sign(err) !== Math.sign(s.pitchSum)) err += Math.sign(s.pitchSum) * 2 * Math.PI;
        if (Math.abs(s.pitchSum) > 1.8 || Math.abs(pitchRate) > 3) {
          // 回転中: 目標の姿勢で「ちょうど止まる」速度に合わせて減速(行き過ぎない)
          const want = Math.sign(err) * Math.min(Math.sqrt(2 * (landing ? 26 : 18) * Math.abs(err)), 9.5);
          tq = clamp(150 * (want - pitchRate), -900, 900) * assistLv;
        } else {
          const kp = landing ? 520 : 300, kd = landing ? 150 : 105, lim = landing ? 620 : 330;
          tq = clamp(kp * err - kd * pitchRate, -lim, lim) * assistLv * (1 - Math.abs(ctl.pitch)) + (anyGround ? ctl.pitch * 95 : 0);
        }
      }
      T.addScaledVector(right, tq * k);
    }
    // 両輪接地でQを押す: 前輪を持ち上げる(ウィリー開始)
    if (!s.crashed && s.rear.grounded && s.front.grounded && ctl.pitch > 0.1 && speed > 1.2) T.addScaledVector(right, 400);
    // 両輪接地でE+ブレーキ: 後輪を持ち上げる(ストッピー開始)
    if (!s.crashed && s.rear.grounded && s.front.grounded && ctl.pitch < -0.1 && ctl.brake > 0.3 && speed > 3) T.addScaledVector(right, -360);

    // ----- 積分 -----
    s.vel.addScaledVector(F, dt / M);
    s.pos.addScaledVector(s.vel, dt);
    if (!anyGround && !s.crashed) {
      // 空中は姿勢(向き・ピッチ・ロール)を直接制御する。宙返りとスピンを重ねても軸が混ざらない
      airAttitude(dt, ctl, landing, hsp, hx, hz, speed);
    } else {
      s.kin.on = false;
      qi.copy(s.q).invert();
      tA.copy(T).applyQuaternion(qi);                     // トルク(車体座標)
      tB.copy(s.w).applyQuaternion(qi);                   // 角速度(車体座標)
      const wx = tB.x + dt * (tA.x + (IY - IZ) * tB.y * tB.z) / IX;
      const wy = tB.y + dt * (tA.y + (IZ - IX) * tB.z * tB.x) / IY;
      const wz = tB.z + dt * (tA.z + (IX - IY) * tB.x * tB.y) / IZ;
      s.w.set(wx, wy, wz).applyQuaternion(s.q);
      if (!anyGround) s.w.multiplyScalar(1 - 0.12 * dt);
      tQ.set(s.w.x * dt * 0.5, s.w.y * dt * 0.5, s.w.z * dt * 0.5, 0).multiply(s.q);
      s.q.set(s.q.x + tQ.x, s.q.y + tQ.y, s.q.z + tQ.z, s.q.w + tQ.w).normalize();
    }

    // ----- 状態の記録(トリック・着地) -----
    if (!anyGround) {
      s.airTime += dt;
      s.pitchSum += s.w.dot(right) * dt;
      s.yawSum += s.w.dot(Y_UP) * dt;
    } else if (!s.wasGround) {
      const hard = s.lastImpact;
      s.events.push({ type: 'land', impact: hard, air: s.airTime, pitch: s.pitchSum, yaw: s.yawSum });
      s.airTime = 0; s.pitchSum = 0; s.yawSum = 0;
    }
    s.wasGround = anyGround;
    if (s.crashed) s.crashTime += dt;
    // 坂の傾き(進行方向)
    s.slope = fwd.y;
  }

  const NOCTL = { steer: 0, pedal: 0, sprint: false, brake: 0, rearBrake: 0, hop: false, pitch: 0, spin: 0 };

  // トリック成功などで前へ加速(+スタミナ回復)
  function boost(dv, stam) {
    const fl = Math.hypot(fwd.x, fwd.z) || 1;
    s.vel.x += fwd.x / fl * dv; s.vel.z += fwd.z / fl * dv;
    s.stamina = Math.min(1, s.stamina + (stam || 0));
  }

  return { s, reset, step, crash, boost, addTurn, NOCTL, RW, AXLE_Y, AXLE_Z, HULL };
}
const Bike = makeBike();
