'use strict';
/* =====================================================================
   main : 画面・入力・カメラ・ゲーム進行
   ===================================================================== */
(function () {
  const V = THREE.Vector3;
  const $ = id => document.getElementById(id);
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };

  /* ---------- three.js の準備 ---------- */
  const canvas = $('gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, 1, 0.1, 1400);
  scene.add(camera);

  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x6b5a45, 0.7);
  const sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.castShadow = true;
  sun.shadow.camera.left = -42; sun.shadow.camera.right = 42; sun.shadow.camera.top = 42; sun.shadow.camera.bottom = -42;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 320;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.35;
  scene.add(hemi, sun, sun.target);

  // 空
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { skyTex: { value: null }, useTex: { value: 0 }, top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sun: { value: new V(0, 1, 0) }, sunCol: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vD; void main(){ vD=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top,hor,sunCol; uniform vec3 sun; uniform sampler2D skyTex; uniform float useTex; varying vec3 vD; void main(){ float h=clamp(vD.y,0.0,1.0); vec3 c=mix(hor,top,pow(h,0.5)); if(useTex>0.5){ vec3 d=normalize(vD); vec2 uv=vec2(atan(d.x,-d.z)*0.15915494+0.5, asin(clamp(d.y,-1.0,1.0))*0.31830989+0.5); c=texture2D(skyTex,uv).rgb; } float s=max(dot(normalize(vD),sun),0.0); c+=sunCol*(pow(s,900.0)*2.0+pow(s,14.0)*0.28); gl_FragColor=vec4(c,1.0); }',
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  scene.add(sky);

  const PRESETS = [
    { name: '朝', sky: 'sky-morning', sun: [0.55, 0.32, -0.55], top: 0x4c86d8, hor: 0xd3dfe6, sunCol: 0xffe2b0, light: 0xfff0d6, li: 1.05, hs: 0xbcd4ff, hg: 0x6b5d49, hi: 0.75, fog: 0xd3dfe6 },
    { name: '昼', sky: 'sky-noon', sun: [0.25, 0.85, -0.3], top: 0x2e78d6, hor: 0xbcd7ee, sunCol: 0xfff6dc, light: 0xffffff, li: 1.15, hs: 0xcfe2ff, hg: 0x6a6a50, hi: 0.8, fog: 0xbcd7ee },
    { name: '夕方', sun: [-0.62, 0.17, -0.5], top: 0x2a3c78, hor: 0xf5a56b, sunCol: 0xffb070, light: 0xffb478, li: 1.1, hs: 0xa9b6e8, hg: 0x5a4636, hi: 0.7, fog: 0xe9a57a },
  ];
  const INDOOR = { name: '室内', sun: [0.2, 0.9, 0.1], top: 0x2a2d36, hor: 0x3a3e4a, sunCol: 0xffffff, light: 0xfff4e0, li: 0.4, hs: 0xdfe6ff, hg: 0x8a8378, hi: 0.95, fog: 0x2e313a };
  // 空の写真(360°パノラマ)。夕方・室内は写真がないので従来のグラデーション
  const skyCache = {};
  function setSkyTex(name) {
    skyMat.uniforms.useTex.value = 0;
    if (!name) return;
    const use = tex => { if (preset && preset.sky === name) { skyMat.uniforms.skyTex.value = tex; skyMat.uniforms.useTex.value = 1; } };
    if (skyCache[name]) { use(skyCache[name]); return; }
    new THREE.TextureLoader().load('img/' + name + '.jpg', tex => {
      tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.wrapS = THREE.RepeatWrapping; tex.needsUpdate = true;
      skyCache[name] = tex; use(tex);
    });
  }
  let preset = PRESETS[0];
  function applyPreset(p) {
    preset = p;
    const d = new V(...p.sun).normalize();
    skyMat.uniforms.top.value.setHex(p.top); skyMat.uniforms.hor.value.setHex(p.hor);
    setSkyTex(p.sky);
    skyMat.uniforms.sun.value.copy(d); skyMat.uniforms.sunCol.value.setHex(p.sunCol);
    sun.color.setHex(p.light); sun.intensity = p.li; sun.userData.dir = d;
    hemi.color.setHex(p.hs); hemi.groundColor.setHex(p.hg); hemi.intensity = p.hi;
    scene.fog = new THREE.Fog(p.fog, 70, 200);
    renderer.setClearColor(p.fog);
  }

  Model.addTo(scene);

  /* ---------- 入力 ---------- */
  const keys = {};
  const split = { on: false };
  const taps = [];                                 // このフレームで押された瞬間のキー(バースピン等)
  addEventListener('keydown', e => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) toggleDex(); return; }
    if (e.repeat) { return; }
    keys[e.code] = true;
    taps.push(e.code);
    if (dexOpen) { if (e.code === 'Escape') toggleDex(); return; }
    if (game.state === 'play') {
      if (e.code === 'KeyR') { if (match.phase === 'run' && match.type === 'race' && !match.mine) { match.pen += 3; msg('リスタート +3秒', 1500); } respawn(true); }
      if (e.code === 'KeyV') game.fpv = !game.fpv;
      if (e.code === 'KeyP' || e.code === 'Escape') { if (match.phase === 'run' || match.phase === 'count') msg('対決中は止められない', 1200); else pause(true); }
    } else if (game.state === 'pause' && (e.code === 'KeyP' || e.code === 'Escape')) pause(false);
    if (e.code === 'KeyU') { const m = Sound.toggle(); msg(m ? '音: OFF' : '音: ON'); }
    Sound.start();
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (game.state === 'play') pause(true); });
  // 画面のボタンはキーボードと同じキーを押したことにする(空中の回転・ポーズもそのまま効く)
  const TOUCH_CODE = { left: 'ArrowLeft', right: 'ArrowRight', pedal: 'ArrowUp', brake: 'ArrowDown', sprint: 'ShiftLeft', hop: 'Space' };
  function pressKey(code, down) {
    if (down) { if (!keys[code]) taps.push(code); keys[code] = true; } else keys[code] = false;
  }
  document.querySelectorAll('#touch button[data-k]').forEach(b => {
    const code = TOUCH_CODE[b.dataset.k];
    const on = e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (_) {} pressKey(code, true); b.classList.add('on'); Sound.start(); };
    const off = e => { e.preventDefault(); pressKey(code, false); b.classList.remove('on'); };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
  });
  document.querySelectorAll('#tutil button').forEach(b => {
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); Sound.start();
      const code = b.dataset.u === 'pause' ? 'KeyP' : b.dataset.u === 'view' ? 'KeyV' : 'KeyR';
      dispatchEvent(new KeyboardEvent('keydown', { code })); dispatchEvent(new KeyboardEvent('keyup', { code }));
    });
  });
  // 十字キー: 指をすべらせて方向を変えられる(斜めは2方向同時)。Shift/Space系の技はダッシュ・ジャンプを押しながら使う
  { const dp = $('dpad');
    if (dp) {
      const DIRS = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };
      let pid = null;
      const apply = e => {
        const r = dp.getBoundingClientRect(), dx = (e.clientX - (r.left + r.width / 2)) / r.width, dy = (e.clientY - (r.top + r.height / 2)) / r.height, dz = 0.14;
        const want = { left: dx < -dz, right: dx > dz, up: dy < -dz, down: dy > dz };
        for (const d in DIRS) { if (want[d] !== !!keys[DIRS[d]]) pressKey(DIRS[d], want[d]); dp.dataset[d] = want[d] ? '1' : ''; }
      };
      const end = e => { if (e.pointerId !== pid) return; pid = null; for (const d in DIRS) { pressKey(DIRS[d], false); dp.dataset[d] = ''; } };
      dp.addEventListener('pointerdown', e => { e.preventDefault(); if (pid !== null) return; pid = e.pointerId; try { dp.setPointerCapture(pid); } catch (_) {} Sound.start(); apply(e); });
      dp.addEventListener('pointermove', e => { if (e.pointerId === pid) apply(e); });
      dp.addEventListener('pointerup', end); dp.addEventListener('pointercancel', end);
    } }
  // 指だけで操作する端末(マウスやトラックパッドが主ではない)のときだけボタンを出す。#touch を付けると強制表示
  const fingerOnly = matchMedia('(hover: none) and (pointer: coarse)').matches || /[#&]touch\b/.test(location.hash);
  if (fingerOnly) document.body.classList.add('touch');

  const ctl = { steer: 0, pedal: 0, sprint: false, brake: 0, rearBrake: 0, hop: false, pitch: 0, spin: 0 };
  function readInput() {
    const k = keys;
    const sp = split.on;
    const l = k.KeyA || (!sp && k.ArrowLeft), r = k.KeyD || (!sp && k.ArrowRight);
    ctl.steer = (r ? 1 : 0) - (l ? 1 : 0);
    ctl.pedal = (k.KeyW || (!sp && k.ArrowUp) ) ? 1 : 0;
    ctl.sprint = !!(k.ShiftLeft || (!sp && k.ShiftRight));
    ctl.brake = (k.KeyS || (!sp && k.ArrowDown) ) ? 1 : 0;
    ctl.rearBrake = 0;
    ctl.hop = !!k.Space;
    ctl.pitch = (k.KeyQ ? 1 : 0) - (k.KeyE ? 1 : 0);   // 地面: 前輪/後輪を上げる ・ 空中: 宙返り
    ctl.spin = 0;
  }

  /* ---------- ゲーム状態 ---------- */
  const game = {
    state: 'menu', fpv: false, score: 0, trickScore: 0, maxU: 0, crashes: 0, seed: 1, time: 0,
    best: lsGet('mtb.best', { dist: 0, score: 0 }), pending: [], quality: 'mid',
    mode: 'trail', chain: 0, lastBank: -99, nearCool: 0, ms: {},
  };
  const QUAL = { low: { radius: 3, shadow: false, pr: 1, map: 1024 }, mid: { radius: 4, shadow: true, pr: 1.5, map: 2048 }, high: { radius: 5, shadow: true, pr: 2, map: 2048 } };

  function resize() {
    const q = QUAL[game.quality] || QUAL.mid;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.pr));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    if (split.on) World.setRadius(Math.min(q.radius, 3));
  }
  addEventListener('resize', resize);

  function applyQuality(name) {
    game.quality = name; const q = QUAL[name];
    World.setRadius(q.radius);
    renderer.shadowMap.enabled = q.shadow; sun.castShadow = q.shadow;
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    sun.shadow.mapSize.set(q.map, q.map);
    scene.fog.far = 40 * q.radius + 40; scene.fog.near = scene.fog.far * 0.35;
    resize();
  }

  function newCourse(seed, mode, off, v0) {
    game.seed = seed; game.mode = mode;
    World.init(scene, seed, mode);
    applyPreset(mode === 'indoor' ? INDOOR : PRESETS[seed % 3]);
    const x0 = World.pathX(0);
    World.loadAround(x0, 0, 2);
    Bike.reset(x0 + (off || 0), 0, 0, v0 === undefined ? 3 : v0);
    Model.attachRider();
    game.score = 0; game.trickScore = 0; game.maxU = 0; game.crashes = 0; game.time = 0; game.pending.length = 0;
    game.chain = 0; game.lastBank = -99; game.ms = {}; game.nearCool = 0;
    Tricks.resetAir(); Tricks.clearPose();
    cam.init = false;
  }

  function startGame(opts) {
    opts = (opts && opts.match) ? opts : null;
    const seedTxt = $('seedIn').value.trim();
    let seed = seedTxt ? (parseInt(seedTxt, 10) >>> 0) : Math.floor(Math.random() * 1e6);
    if (!seed) seed = Math.floor(Math.random() * 1e6) + 1;
    const mode = ['park', 'indoor', 'steep'].includes($('mode').value) ? $('mode').value : 'trail';
    $('seedIn').value = seed;
    location.hash = (Net.room ? 'room=' + encodeURIComponent(Net.room) + '&' : '') + 'seed=' + seed + (mode !== 'trail' ? '&mode=' + mode : '');
    if (!opts) { Net.announceSeed(seed, mode); match.phase = 'idle'; clearGate(); $('matchbar').style.display = 'none'; }
    $('loading').style.display = 'flex';
    $('menu').classList.add('hidden');
    Sound.start();
    setTimeout(() => {
      const base = opts ? opts.off : 0; P2.base = base;
      newCourse(seed, mode, split.on ? base - 0.8 : base, opts ? 0 : 3);
      Bike.s.assist = parseFloat($('assist').value) || 1;
      applyQuality($('quality').value);
      if (mode === 'indoor') { scene.fog.near = 30; scene.fog.far = 190; }
      World.update(Bike.s.pos.x, Bike.s.pos.z, 99);
      $('loading').style.display = 'none';
      game.state = 'play';
      for (const k in keys) keys[k] = false;
      if (split.on) p2Reset(opts ? 0 : 0);
      if (opts) setupGate(mode);
      else msg((mode === 'park' ? 'パーク ' : mode === 'indoor' ? '室内パーク ' : mode === 'steep' ? 'ダウンヒル ' : 'コース ') + seed + '（' + preset.name + '）  Wでこぎ出そう', 3200);
      last = performance.now();
    }, 30);
  }
  function pause(on) {
    if (on) { game.state = 'pause'; $('pause').classList.remove('hidden'); }
    else { game.state = 'play'; $('pause').classList.add('hidden'); last = performance.now(); }
  }
  function toMenu() {
    setSplit(false);
    saveBest(); match.phase = 'idle'; clearGate(); $('matchbar').style.display = 'none'; $('result').classList.add('hidden'); $('bigcount').style.opacity = 0;
    game.state = 'menu'; $('pause').classList.add('hidden'); $('menu').classList.remove('hidden');
    $('bestDist').textContent = Math.floor(game.best.dist); $('bestScore').textContent = Math.floor(game.best.score);
  }
  function saveBest() {
    const total = totalScore();
    let ch = false;
    if (game.maxU > game.best.dist) { game.best.dist = game.maxU; ch = true; }
    if (total > game.best.score) { game.best.score = total; ch = true; }
    if (ch) lsSet('mtb.best', game.best);
  }
  const totalScore = () => Math.floor(game.maxU * 1 + game.trickScore);

  /* ---------- 表示メッセージ ---------- */
  let toastT = 0, msgT = 0;
  function toast(html, ms) {
    const el = $('toast'); el.innerHTML = html; el.classList.add('show'); toastT = (ms || 1800) / 1000;
    if (split.on) halfToast(1, html, ms);
  }
  function msg(t, ms) { const el = $('cursormsg'); el.textContent = t; el.classList.add('show'); msgT = (ms || 1800) / 1000; }

  /* ---------- 転倒したライダー(簡易ラグドール) ---------- */
  const rag = { on: false, vel: new V(), av: new V(), t: 0 };
  const _q = new THREE.Quaternion(), _v = new V();
  function ragStart() {
    const s = Bike.s;
    Model.update(s, 0);                    // 切り離す前に今の位置へ合わせる
    Model.root.updateMatrixWorld(true);
    Model.detachRider(scene);
    const rg = Model.riderGroup;
    rag.on = true; rag.t = 0;
    rag.vel.copy(s.vel).multiplyScalar(0.95); rag.vel.y += 2.2;
    rag.av.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 8);
    rag.av.addScaledVector(new V(1, 0, 0).applyQuaternion(s.q), clamp(s.speed * 0.5, 2, 9) * (Math.random() < 0.5 ? 1 : -1));
  }
  function ragUpdate(dt) {
    const rg = Model.riderGroup;
    rag.t += dt;
    rag.vel.y -= 9.81 * dt;
    rg.position.addScaledVector(rag.vel, dt);
    const gh = World.height(rg.position.x, rg.position.z);
    const rad = 0.5;
    if (rg.position.y - rad < gh) {
      rg.position.y = gh + rad;
      const n = World.normal(rg.position.x, rg.position.z, _v);
      const vn = rag.vel.dot(n);
      if (vn < 0) {
        rag.vel.addScaledVector(n, -vn * 1.3);
        rag.vel.x *= 0.82; rag.vel.z *= 0.82;
        rag.av.multiplyScalar(0.75);
        if (-vn > 3) { Sound.thump(-vn * 0.8); cam.shake = Math.max(cam.shake, 0.25); }
      }
      rag.vel.x *= 1 - 1.4 * dt; rag.vel.z *= 1 - 1.4 * dt;
      rag.av.multiplyScalar(1 - 1.2 * dt);
    }
    _q.set(rag.av.x * dt * 0.5, rag.av.y * dt * 0.5, rag.av.z * dt * 0.5, 0).multiply(rg.quaternion);
    rg.quaternion.set(rg.quaternion.x + _q.x, rg.quaternion.y + _q.y, rg.quaternion.z + _q.z, rg.quaternion.w + _q.w).normalize();
  }

  /* ---------- やり直し ---------- */
  let respawning = false;
  function respawn(manual) {
    if (respawning) return;
    respawning = true;
    $('fade').style.opacity = 1;
    setTimeout(() => {
      const s = Bike.s;
      const u = Math.max(0, -s.pos.z - (manual ? 2 : 10));
      const x = World.pathX(u), z = -u;
      const yaw = -Math.atan(World.pathSlope(u));
      Bike.reset(x, z, yaw, manual ? 3 : 4);
      Model.attachRider(); rag.on = false;
      $('crash').classList.remove('show');
      cam.init = false; game.pending.length = 0; game.chain = 0;
      Tricks.resetAir(); Tricks.clearPose();
      World.update(x, z, 99);
      $('fade').style.opacity = 0;
      respawning = false;
    }, 380);
  }

  /* ---------- カメラ ---------- */
  const cam = { yaw: 0, y: 0, ly: 0, init: false, shake: 0, fov: 68, dist: 4.4, cq: new THREE.Quaternion(), chestOn: false, cy: 0.46, cz: -0.08, tilt: 0.46, fovBase: 82 };   // 胸のカメラ(車体座標のy,z)・下向き角・基本の視野
  const camPos = new V(), look = new V(), fwdH = new V();
  const _f = new V(), _u = new V(), _cu = new V(), _qq = new THREE.Quaternion(), _m = new THREE.Matrix4();
  function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
  /* ---------- スピード線(画面のふちに流れる線。ダッシュで強く) ---------- */
  const vig = $('vig');
  const fxc = $('speedfx'), fxg = fxc.getContext('2d');
  const fxLines = Array.from({ length: 46 }, () => ({ a: Math.random() * 6.283, r: Math.random(), l: 0.3 + Math.random() * 0.5, v: 0.8 + Math.random() }));
  let fxI = 0;
  function updateSpeedFx(s, dt) {
    const target = split.on ? 0 : clamp((s.speed - 9) / 11, 0, 1) * (s.sprinting ? 1 : 0.3);
    fxI += (target - fxI) * (1 - Math.exp(-6 * dt));
    const w = fxc.clientWidth, h = fxc.clientHeight;
    if (fxc.width !== w || fxc.height !== h) { fxc.width = w; fxc.height = h; }
    fxg.clearRect(0, 0, w, h);
    if (fxI < 0.03) return;
    const cx = w / 2, cy = h * 0.48, R = Math.hypot(cx, cy);
    fxg.lineCap = 'round';
    for (const L of fxLines) {
      L.r += dt * L.v * (0.7 + fxI * 1.6); if (L.r > 1) { L.r -= 1; L.a = Math.random() * 6.283; L.l = 0.3 + Math.random() * 0.5; }
      const r0 = R * (0.38 + L.r * 0.62), r1 = r0 + R * 0.16 * L.l * (0.5 + fxI) * (0.4 + L.r);
      fxg.strokeStyle = 'rgba(255,255,255,' + (0.5 * fxI * L.r).toFixed(3) + ')'; fxg.lineWidth = 1 + 2 * fxI * L.r;
      fxg.beginPath(); fxg.moveTo(cx + Math.cos(L.a) * r0, cy + Math.sin(L.a) * r0); fxg.lineTo(cx + Math.cos(L.a) * r1, cy + Math.sin(L.a) * r1); fxg.stroke();
    }
  }
  function updateCamera(dt) {
    const s = Bike.s;
    _f.set(0, 0, -1).applyQuaternion(s.q);
    let tYaw;
    const hv = Math.hypot(s.vel.x, s.vel.z);
    if (hv > 2.5 && !s.crashed && s.vlongBody > -0.5) tYaw = Math.atan2(-s.vel.x, -s.vel.z);
    else tYaw = Math.atan2(-_f.x, -_f.z);
    if (!cam.init) { cam.yaw = tYaw; cam.y = s.pos.y; cam.ly = s.pos.y; cam.init = true; }
    cam.yaw += angDiff(cam.yaw, tYaw) * (1 - Math.exp(-(s.crashed ? 1.2 : 3.6) * dt));
    cam.y += (s.pos.y - cam.y) * (1 - Math.exp(-6 * dt));
    cam.ly += (s.pos.y - cam.ly) * (1 - Math.exp(-9 * dt));
    fwdH.set(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));
    const speed = s.speed;
    const chest = game.fpv && !s.crashed && !split.on;           // 胸視点(Vキー)。転んだら自動で三人称に戻る
    let targetFov = 66 + clamp(speed, 0, 28) * 1.1 + (s.sprinting && speed > 6 ? 10 : 0);   // ダッシュ中は視野を広げて速く見せる
    if (chest) {
      // 胸に付けたカメラの広角。手とタイヤが画面の端まで入るよう、横の視野が約100°以上になる縦の視野にする
      const need = 2 * Math.atan(Math.tan(50 * Math.PI / 180) / Math.max(camera.aspect, 0.5)) * 57.3;
      targetFov = clamp(Math.max(cam.fovBase + clamp(speed, 0, 25) * 0.55 + (s.sprinting && speed > 6 ? 5 : 0), need), 70, 100);
    }
    cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-3 * dt));
    const wantNear = chest ? 0.04 : 0.1;
    if (Math.abs(camera.fov - cam.fov) > 0.05 || camera.near !== wantNear) { camera.fov = cam.fov; camera.near = wantNear; camera.updateProjectionMatrix(); }
    cam.shake *= Math.exp(-5 * dt);
    updateSpeedFx(s, dt);
    const sh = cam.shake + clamp(speed - 8, 0, 14) * 0.0016 * (0.4 + 0.6 * World.offTrail(s.pos.x, s.pos.z)) + (chest ? 0.003 : 0);

    if (chest) {
      // 胸の位置(ハンドルの後ろ・少し上)に固定。体重移動(shift)にも付いていく
      _v.set(0, cam.cy, cam.cz - s.shift).applyQuaternion(s.q).add(s.pos);
      camera.position.copy(_v);
      // 向きは車体に合わせて約20°下向き。ロールは水平へ4割寄せる(傾きすぎて酔わないように)。路面の細かい揺れはなめらかに
      _f.set(0, -Math.sin(cam.tilt), -Math.cos(cam.tilt)).applyQuaternion(s.q);
      _cu.set(0, 1, 0).applyQuaternion(s.q); _u.set(0, 0.6, 0).addScaledVector(_cu, 0.4).normalize();
      look.copy(_v).add(_f);
      _m.lookAt(_v, look, _u); _qq.setFromRotationMatrix(_m);
      if (!cam.chestOn) { cam.cq.copy(_qq); cam.chestOn = true; }
      cam.cq.slerp(_qq, 1 - Math.exp(-16 * dt));
      camera.quaternion.copy(cam.cq);
    } else {
      cam.chestOn = false;
      const dist = cam.dist + clamp(speed, 0, 22) * 0.06 + (s.sprinting ? 0.5 : 0) + (s.crashed ? 2.5 : 0);
      camPos.set(s.pos.x - fwdH.x * dist, cam.y + 1.55 + (s.crashed ? 0.9 : 0), s.pos.z - fwdH.z * dist);
      const gh = World.height(camPos.x, camPos.z) + 0.7;
      if (camPos.y < gh) camPos.y = gh;
      camera.position.copy(camPos);
      camera.up.set(0, 1, 0);
      look.set(s.pos.x + fwdH.x * 3.5, cam.ly + 0.65, s.pos.z + fwdH.z * 3.5);
      if (s.crashed && rag.on) look.copy(Model.riderGroup.position);
      camera.lookAt(look);
    }
    if (sh > 0.001) camera.position.set(camera.position.x + (Math.random() - 0.5) * sh, camera.position.y + (Math.random() - 0.5) * sh, camera.position.z + (Math.random() - 0.5) * sh);
    sky.position.copy(camera.position);
    // 影カメラ・太陽
    const d = sun.userData.dir;
    sun.position.set(s.pos.x + d.x * 150, s.pos.y + d.y * 150, s.pos.z + d.z * 150);
    sun.target.position.copy(s.pos);
    Model.root.visible = true;
    Model.riderGroup.visible = true;
    Model.setChest(chest);
    vig.style.opacity = chest ? String(0.55 + clamp(speed / 22, 0, 1) * 0.45) : '0';   // 胸視点は周りを少し暗くして、速いほど視界がせばまる
  }

  /* ---------- イベント処理 ---------- */
  function handleEvents() {
    const s = Bike.s;
    for (const ev of s.events) {
      if (ev.type === 'land') {
        const imp = ev.impact;
        if (imp > 3) { Sound.thump(imp); cam.shake = Math.max(cam.shake, clamp(imp * 0.03, 0, 0.35)); }
        const res = Tricks.land(ev, s);
        if (res && !s.crashed && ev.impact < 10.5) { res.t = 0.6; game.pending.push(res); }
      } else if (ev.type === 'hop') {
        Tricks.noteHop();
      } else if (ev.type === 'crash') {
        if (game.pending.length || Tricks.live.active) { toast('<span style="color:var(--danger)">失敗…</span>', 1200); }
        game.chain = 0; Tricks.resetAir(); Tricks.clearPose();
        game.crashes++; game.pending.length = 0;
        matchCrash();
        $('crashmsg').textContent = ev.reason; $('crash').classList.add('show');
        Sound.crash(); cam.shake = 0.5; ragStart();
        saveBest();
      }
    }
    s.events.length = 0;
  }
  /* ---------- トリックの確定・演出 ---------- */
  const fmt = n => Math.round(n).toLocaleString();
  function flashBoost() { const e = $('boostFx'); e.classList.add('on'); setTimeout(() => e.classList.remove('on'), 140); }
  function commitTrick(p) {
    game.chain = (game.time - game.lastBank < 6) ? game.chain + 1 : 1;
    game.lastBank = game.time;
    const cm = Math.min(2.5, 1 + 0.25 * (game.chain - 1));
    const pts = Math.round(p.pts * cm);
    game.trickScore += pts;
    const fresh = Tricks.discover(p.ids);
    const names = p.names.concat(p.extras);
    let html = names.join(' <span style="color:var(--muted)">+</span> ');
    html += '<small>+' + fmt(pts) + (p.count > 1 ? '　倍率 ×' + p.mult.toFixed(1) : '') + (game.chain > 1 ? '　チェーン ×' + cm.toFixed(2) : '') + '</small>';
    if (fresh.length) html += '<small style="color:var(--primary)">図鑑に追加: ' + fresh.join('、') + '</small>';
    toast(html, 2800);
    if (Net.active && pts >= 300) Net.say(names.slice(0, 3).join('+') + ' +' + fmt(pts));
    const dv = clamp(pts / 900, 0.4, 4.0);
    Bike.boost(dv, 0.25);
    flashBoost(); cam.shake = Math.max(cam.shake, 0.12);
    refreshDexCount();
  }
  function award(id, pts, label) {
    game.trickScore += Math.round(pts);
    const fresh = Tricks.discover([id]);
    toast((label || Tricks.byId[id].jp) + '<small>+' + fmt(pts) + (fresh.length ? '　図鑑に追加' : '') + '</small>', 1800);
    if (fresh.length) refreshDexCount();
  }
  function updatePending(dt) {
    for (let i = game.pending.length - 1; i >= 0; i--) {
      const p = game.pending[i]; p.t -= dt;
      if (p.t <= 0) { game.pending.splice(i, 1); commitTrick(p); }
    }
  }
  // 地上技・ニアミス・スピード到達
  const gt = { wheelie: 0, stoppie: 0, drift: 0, pedal: 0, fakie: 0 };
  function groundTricks(dt, s) {
    if (s.crashed) { gt.wheelie = gt.stoppie = gt.drift = gt.fakie = 0; return; }
    const fOn = s.rear.grounded && s.front.grounded && s.vlongBody < -1.2;
    if (fOn) { gt.fakie += dt; if (gt.fakie > 1.5) msg('フェイキー ' + gt.fakie.toFixed(1) + '秒', 300); }
    else { if (gt.fakie > 2.0) award('fakie', Tricks.byId.fakie.pts * gt.fakie, 'フェイキー ' + gt.fakie.toFixed(1) + '秒'); gt.fakie = 0; }
    const wOn = s.rear.grounded && !s.front.grounded && s.speed > 1.5;
    const sOn = s.front.grounded && !s.rear.grounded && s.speed > 2.5;
    const dOn = s.rear.grounded && s.speed > 5 && Math.abs(s.rear.vlat || 0) > 2.2 && false;
    if (wOn) { gt.wheelie += dt; if (s.powerNow > 1) gt.pedal += dt; if (gt.wheelie > 1) msg((gt.pedal > gt.wheelie * 0.5 ? 'ウィリー ' : 'マニュアル ') + gt.wheelie.toFixed(1) + '秒', 300); }
    else { if (gt.wheelie > 1.0) { const man = gt.pedal <= gt.wheelie * 0.5; award(man ? 'manual' : 'wheelie', Tricks.byId[man ? 'manual' : 'wheelie'].pts * gt.wheelie, (man ? 'マニュアル ' : 'ウィリー ') + gt.wheelie.toFixed(1) + '秒'); } gt.wheelie = 0; gt.pedal = 0; }
    if (sOn) { gt.stoppie += dt; if (gt.stoppie > 0.8) msg('ストッピー ' + gt.stoppie.toFixed(1) + '秒', 300); }
    else { if (gt.stoppie > 0.9) award('stoppie', Tricks.byId.stoppie.pts * gt.stoppie, 'ストッピー ' + gt.stoppie.toFixed(1) + '秒'); gt.stoppie = 0; }
    if (dOn) { gt.drift += dt; if (gt.drift > 0.8) msg('ドリフト ' + gt.drift.toFixed(1) + '秒', 300); }
    else { if (gt.drift > 0.9) award('drift', Tricks.byId.drift.pts * gt.drift * Math.min(2, s.speed / 8), 'ドリフト ' + gt.drift.toFixed(1) + '秒'); gt.drift = 0; }
    // ニアミス
    game.nearCool -= dt;
    if (game.nearCool <= 0 && s.speed > 8 && (s.rear.grounded || s.front.grounded)) {
      const obs = World.obstaclesNear(s.pos.x, s.pos.z);
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i]; if (o.type !== 'tree') continue;
        const d = Math.hypot(o.x - s.pos.x, o.z - s.pos.z) - o.r;
        if (d < 0.6 && d > 0.3) { award('nearmiss', 80 + s.speed * 6, 'ニアミス'); game.nearCool = 1.2; break; }
      }
    }
    // スピード到達
    const kmh = s.speed * 3.6;
    for (const [v, id] of [[60, 'speed60'], [80, 'speed80'], [100, 'speed100']]) {
      if (kmh >= v && !game.ms[id]) { game.ms[id] = true; award(id, Tricks.byId[id].pts); }
    }
  }
  // 空中トリックの表示
  const tl = { box: $('trickLive'), names: $('tlNames'), mult: $('tlMult'), t: 0 };
  function updateLive(dt, s) {
    tl.t -= dt; if (tl.t > 0) return; tl.t = 0.05;
    const L = Tricks.live;
    if (L.active && s.airTime > 0.1 && !s.crashed) {
      let h = L.items.map(n => '<b>' + n + '</b>').join(' + ');
      for (const c of L.combos) h += '<span class="cmb">' + c.jp + '</span>';
      tl.names.innerHTML = h;
      tl.mult.innerHTML = '×' + L.mult.toFixed(1) + '<small>' + fmt(L.pts) + '</small>';
      tl.box.classList.add('on');
    } else tl.box.classList.remove('on');
  }

  /* ---------- トリック図鑑 ---------- */
  const CATS = [['pose', '空中ポーズ（押している間）'], ['tech', 'バー・フレーム技（タップ）'], ['rot', '回転・宙返り（押し続ける）'], ['combo', 'コンボ（重ね技）'], ['ground', '地上技'], ['bonus', 'ボーナス']];
  let dexOpen = false, dexPrev = null;
  function refreshDexCount() {
    const t = Tricks.discovered() + ' / ' + Tricks.total();
    $('dexCount').textContent = '(' + t + ')'; $('dexNum').textContent = t;
  }
  function buildDex() {
    const got = Tricks.dex();
    let html = '';
    for (const [cat, label] of CATS) {
      html += '<h3>' + label + '</h3><div class="dgrid">';
      for (const r of Tricks.REG) {
        if (r.cat !== cat) continue;
        html += '<div class="dcell' + (got[r.id] ? ' got' : '') + '"><div class="n"><span>' + (got[r.id] ? '✓ ' : '') + r.jp + '</span>' + (r.key ? '<kbd>' + r.key + '</kbd>' : '') + '</div>' +
          '<div class="d">' + r.desc + '</div><div class="p">' + fmt(r.pts) + ' pt</div></div>';
      }
      html += '</div>';
    }
    $('dexList').innerHTML = html;
    refreshDexCount();
  }
  function toggleDex() {
    if (dexOpen) {
      dexOpen = false; $('dex').classList.add('hidden');
      if (dexPrev === 'play') pause(false);
      return;
    }
    if (game.state === 'loading') return;
    dexPrev = game.state;
    if (game.state === 'play') pause(true);
    buildDex(); dexOpen = true; $('dex').classList.remove('hidden');
  }

  /* ---------- HUD ---------- */
  const el = { dist: $('dist'), score: $('score'), speed: $('speed'), slope: $('slope'), stam: $('stam'), stamtxt: $('stamtxt') };
  let hudT = 0;
  function updateHUD(dt) {
    hudT -= dt; if (hudT > 0) return; hudT = 0.05;
    const s = Bike.s;
    const km = s.speed * 3.6;
    el.speed.innerHTML = (s.vlongBody < -0.5 ? '<small style="color:var(--accent);margin:0 6px 0 0">R</small>' : '') + Math.round(km) + '<small>km/h</small>';
    el.dist.innerHTML = Math.floor(game.maxU) + '<small>m</small>';
    el.score.textContent = totalScore().toLocaleString();
    const sl = Math.round(s.slope * 100);
    el.slope.textContent = Math.abs(sl) < 2 ? '平坦' : (sl < 0 ? '下り ' : '上り ') + Math.abs(sl) + '%';
    const st = Bike.s.stamina;
    el.stam.style.width = (st * 100).toFixed(0) + '%';
    el.stam.style.background = st < 0.25 ? 'var(--danger)' : st < 0.5 ? 'var(--accent)' : 'var(--primary)';
    el.stamtxt.textContent = Math.round(st * 100) + '%';
    // ジャンプゲージ: 中央の線=ふつうの最大。そこから先が「ため」で、右端MAXでふつうの2倍の高さ
    {
      const g = document.getElementById('jgauge'), v = (s.hopCharge + s.hopExtra) / 2;
      if (v > 0.02 && !s.crashed) {
        const f = document.getElementById('jgFill');
        g.style.display = 'block';
        f.style.width = (v * 100).toFixed(0) + '%';
        f.style.background = s.hopExtra >= 1 ? 'var(--danger)' : s.hopExtra > 0 ? 'var(--accent)' : 'var(--primary)';
        document.getElementById('jgTxt').textContent = s.hopExtra >= 1 ? 'MAX ×2' : s.hopExtra > 0 ? '×' + (1 + s.hopExtra).toFixed(1) : '';
      } else g.style.display = 'none';
    }
  }

  /* ---------- メインループ ---------- */
  const DT = 1 / 240;
  let acc = 0, last = performance.now();
  function simulate(frameDt) {
    readInput();
    if (match.phase === 'count') { ctl.steer = 0; ctl.pedal = 0; ctl.sprint = false; ctl.brake = 1; ctl.hop = false; ctl.pitch = 0; }
    acc += frameDt;
    let n = 0;
    while (acc >= DT && n < 12) { Bike.step(DT, ctl); acc -= DT; n++; }
    if (n === 12) acc = 0;
  }
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000; last = now;
    dt = clamp(dt, 0.001, 0.05);
    if (game.state === 'menu') {
      taps.length = 0;
      renderer.render(scene, camera);
      return;
    }
    if (game.state === 'play') playFrame(dt);
    if (split.on && game.state !== 'menu' && P2.bike) renderSplit(); else renderer.render(scene, camera);
  }
  // 1フレーム分のゲーム進行(テストからも呼べる)
  function playFrame(dt) {
    game.time += dt;
    simulate(dt);
    const s = Bike.s;
    Tricks.update(dt, s, match.phase === 'count' ? {} : (split.on ? { KeyW: keys.KeyW, KeyS: keys.KeyS, KeyA: keys.KeyA, KeyD: keys.KeyD, ShiftLeft: keys.ShiftLeft, Space: keys.Space } : keys), taps);
    taps.length = 0;
    const hint = Tricks.takeHint(); if (hint) msg(hint, 900);
    handleEvents();
    if (rag.on) ragUpdate(dt);
    if (s.crashed && s.crashTime > 2.3 && !respawning) respawn(false);
    game.maxU = Math.max(game.maxU, -s.pos.z);
    updatePending(dt);
    groundTricks(dt, s);
    updateLive(dt, s);
    if (split.on) { const s2 = P2.bike.s; World.update(s.pos.x, s.pos.z, 2, s2.pos.x, s2.pos.z); p2Frame(dt); } else World.update(s.pos.x, s.pos.z, 2);
    Model.update(s, dt, Tricks.pose);
    updateCamera(dt);
    Net.update(dt);
    matchTick(dt);
    const off = World.offTrail(s.pos.x, s.pos.z);
    Sound.update(dt, { speed: s.speed * (s.sprinting ? 1.18 : 1), grounded: s.rear.grounded || s.front.grounded, off, skid: s.rear.skid || s.front.skid, pedaling: s.powerNow > 1 });
    updateHUD(dt);
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('show'); }
    if (msgT > 0) { msgT -= dt; if (msgT <= 0) $('cursormsg').classList.remove('show'); }
  }


  /* ---------- 対決(レース / トリックバトル) ----------
     ルール: ホストが「対決スタート」→ 全員が同じ新コースのスタート位置へ → 3・2・1・GO。
     レース    = ゴールまでの距離を競う。ころぶと+3秒、やり直し(R)も+3秒。技の成功ブーストは使える。全員ゴールか、1位から25秒で終了。
     トリックバトル = 90秒でいちばん技の点が高い人が勝ち。ころぶと持ち点が15%へる。ビッグコンボ(300点〜)は相手の画面にも流れる。 */
  const match = { type: null, phase: 'idle', t: 0, t0: 0, goal: 0, dur: 90, ids: [], fin: {}, names: {}, pen: 0, mine: null, firstFin: 0, rank: 0, total: 0 };
  let boardRows = [], gate = null;
  const myIdNow = () => Net.myId || 'me';
  const p2Id = () => (Net.active && Net.myId) ? Net.myId + '-2' : 'p2';
  const p2Name = () => Net.active ? ((Net.myName || 'ライダー').slice(0, 8) + ' 2P') : 'P2';
  const goalFor = mode => mode === 'trail' || mode === 'steep' ? 1000 : 760;
  const fmtT = t => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); };
  const medal = i => ['🥇', '🥈', '🥉'][i] || (i + 1) + '位';
  function clearGate() { if (gate) { scene.remove(gate); gate = null; } }
  function setupGate(mode) {
    clearGate();
    if (match.type !== 'race') return;
    const w = mode === 'trail' ? 9 : 13, g = new THREE.Group();
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const c = cv.getContext('2d');
    for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) & 1 ? '#111' : '#fff'; c.fillRect(i * 16, j * 16, 16, 16); }
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), side: THREE.DoubleSide }));
    banner.position.set(0, 5.6, 0); g.add(banner);
    const pm = new THREE.MeshLambertMaterial({ color: 0xe53935 });
    for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.35, 6.3, 0.35), pm); p.position.set(sx * (w / 2 + 0.2), 3.1, 0); g.add(p); }
    const u = match.goal, x = World.pathX(u);
    g.position.set(x, World.height(x, -u) - 0.1, -u);
    scene.add(g); gate = g;
  }
  function beginMatch(m) {
    if (!m.local) setSplit(netSplitWanted());
    match.type = m.type; match.phase = 'count'; match.t = 3.2; match.goal = m.goal; match.dur = m.dur; match.ids = m.ids.slice();
    match.fin = {}; match.names = {}; match.pen = 0; match.mine = null; match.firstFin = 0; match.rank = 0; match.total = m.ids.length;
    $('seedIn').value = m.seed; $('mode').value = m.mode;
    $('result').classList.add('hidden'); $('pause').classList.add('hidden');
    if (dexOpen) toggleDex();
    const idx = Math.max(0, m.ids.indexOf(myIdNow()));
    startGame({ match: true, off: (idx - (m.ids.length - 1) / 2) * 1.6 });
    if (split.on && Net.active) Net.send({ t: 'reg', i: p2Id(), n: p2Name() });   // 相手にも「P2もいる」と知らせる
  }
  function startMatch(type) {                                  // ホスト(またはソロ)だけが呼ぶ
    const mode = ['park', 'indoor', 'steep'].includes($('mode').value) ? $('mode').value : 'trail';
    if (Net.active) setSplit(netSplitWanted());
    const ids = Net.ids(); if (!ids.length) ids.push('me');
    if (split.on && !ids.includes(p2Id())) ids.push(p2Id());
    const m = { local: split.on && !Net.active, t: 'match', type, seed: Math.floor(Math.random() * 900000) + 1000, mode, goal: goalFor(mode), dur: 90, ids };
    if (Net.active) Net.send(m);
    beginMatch(m);
  }
  function finishMe() {
    if (match.mine) return;
    const val = match.type === 'race' ? (game.time - match.t0) + match.pen : game.trickScore;
    match.mine = { val };
    match.fin[myIdNow()] = val; match.names[myIdNow()] = Net.myName || 'あなた';
    if (!match.firstFin) match.firstFin = performance.now();
    Net.send({ t: 'fin', i: myIdNow(), v: val, n: Net.myName });
    $('bigcount').textContent = match.type === 'race' ? 'ゴール！' : 'タイムアップ！';
    $('bigcount').style.opacity = 1; setTimeout(() => { if (match.phase !== 'count') $('bigcount').style.opacity = 0; }, 1600);
    Sound.thump(8);
  }
  function onMatchMsg(m) {
    if (m.t === 'match') beginMatch(m);
    else if (m.t === 'reg') { if (!match.ids.includes(m.i)) { match.ids.push(m.i); match.total = match.ids.length; } }
    else if (m.t === 'fin') {
      match.fin[m.i] = m.v; match.names[m.i] = m.n || 'ライダー';
      if (!match.firstFin) match.firstFin = performance.now();
      msg((m.n || 'ライダー') + (match.type === 'race' ? ' がゴール ' + fmtT(m.v) : ' が終了 ' + fmt(m.v) + '点'), 2200);
    }
  }
  function matchCrash() {
    if (match.phase !== 'run' || match.mine) return;
    if (match.type === 'race') { match.pen += 3; msg('ころんだ！ +3秒', 1500); }
    else { const lost = Math.round(game.trickScore * 0.15); game.trickScore -= lost; if (lost) msg('ころんだ！ -' + fmt(lost) + '点', 1500); }
  }
  // 順位表(自分の順位も出す)
  function matchRows() {
    const rows = (split.on && !Net.active) ? splitRows() : boardRows.length ? boardRows.slice() : [{ id: myIdNow(), me: true, name: Net.myName || 'あなた', u: Math.max(0, -Bike.s.pos.z), score: game.trickScore, color: 0x2d6cdf }];
    for (const r of rows) {
      r.fin = match.fin[r.id]; if (r.me && match.mine) r.fin = match.mine.val;
      if (match.type === 'trick') r.val = r.me ? (match.mine ? match.mine.val : game.trickScore) : (r.fin !== undefined ? r.fin : r.score);
    }
    if (match.type === 'race') rows.sort((a, b) => (a.fin !== undefined && b.fin !== undefined) ? a.fin - b.fin : a.fin !== undefined ? -1 : b.fin !== undefined ? 1 : b.u - a.u);
    else rows.sort((a, b) => b.val - a.val);
    return rows;
  }
  function renderBoard() {
    const el = $('netboard');
    if (match.phase === 'idle' || match.phase === 'done') {
      const rows = boardRows;
      if (rows.length < 2) { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.innerHTML = rows.slice().sort((a, b) => b.u - a.u).map((r, i) => '<div class="r' + (r.me ? ' me' : '') + '"><i style="background:#' + r.color.toString(16).padStart(6, '0') + '"></i><span class="n">' + (i + 1) + '. ' + r.name.replace(/[<>&]/g, '') + '</span><span class="d">' + Math.round(r.u) + 'm</span></div>').join('');
      return;
    }
    const rows = matchRows();
    match.rank = Math.max(1, rows.findIndex(r => r.me) + 1); match.total = rows.length;
    if (rows.length < 2) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.innerHTML = rows.map((r, i) => '<div class="r' + (r.me ? ' me' : '') + '"><i style="background:#' + r.color.toString(16).padStart(6, '0') + '"></i><span class="n">' + (i + 1) + '. ' + r.name.replace(/[<>&]/g, '') + '</span><span class="d">' +
      (match.type === 'race' ? (r.fin !== undefined ? fmtT(r.fin) : Math.max(0, Math.round(match.goal - r.u)) + 'm') : fmt(r.val) + 'pt') + '</span></div>').join('');
  }
  function matchTick(dt) {
    const bar = $('matchbar'), big = $('bigcount');
    if (match.phase === 'idle' || match.phase === 'done') return;
    bar.style.display = 'block';
    if (match.phase === 'count') {
      match.t -= dt;
      const n = Math.ceil(match.t - 0.2);
      big.style.opacity = 1; big.textContent = n > 0 ? n : 'GO!';
      bar.innerHTML = '<b>' + (match.type === 'race' ? 'レース' : 'トリックバトル') + '</b>　' + (match.type === 'race' ? 'ゴールまで ' + match.goal + 'm' : '90秒で技の点を競え') ;
      if (match.t <= 0.2 && match.phase === 'count') {
        match.phase = 'run'; match.t0 = game.time; big.textContent = 'GO!'; setTimeout(() => { if (match.phase === 'run') big.style.opacity = 0; }, 700);
        Sound.thump(6);
      }
      return;
    }
    const el = game.time - match.t0;
    const rk = split.on ? '' : match.total > 1 ? '　<b>' + match.rank + '位</b>/' + match.total : '';
    if (match.type === 'race') {
      const u = Math.max(0, -Bike.s.pos.z);
      if (!match.mine && u >= match.goal) finishMe();
      const t = match.mine ? match.mine.val : el + match.pen;
      bar.innerHTML = '<b>レース</b>　' + (match.mine ? 'ゴール ' + fmtT(t) : '残り ' + Math.max(0, Math.round(match.goal - u)) + 'm　' + fmtT(t) + (match.pen ? ' <small>(+' + match.pen + '秒)</small>' : '')) + rk;
    } else {
      const left = Math.max(0, match.dur - el);
      if (!match.mine && left <= 0) finishMe();
      bar.innerHTML = '<b>トリックバトル</b>　残り ' + Math.ceil(left) + '秒　<b>' + fmt(match.mine ? match.mine.val : game.trickScore) + '</b>pt' + rk;
    }
    // 終了判定
    if (match.mine || match.firstFin) {
      const present = Net.ids().concat(split.on ? [p2Id()] : []).filter(i => match.ids.includes(i));
      if (!present.includes(myIdNow())) present.push(myIdNow());
      const all = present.every(i => match.fin[i] !== undefined);
      const wait = performance.now() - match.firstFin;
      if (all || (match.type === 'race' ? wait > 25000 : wait > 3500)) endMatch();
    }
    if (el % 0.5 < dt || split.on) renderBoard();
  }
  function endMatch() {
    match.phase = 'done'; $('matchbar').style.display = 'none';
    const rows = matchRows();
    const meIdx = rows.findIndex(r => r.me);
    const isRace = match.type === 'race';
    let pbTxt = '';
    if (match.mine) {
      const key = 'mtb.pb.' + match.type + '.' + World.mode; const old = lsGet(key, null);
      const better = isRace ? (old === null || match.mine.val < old) : (old === null || match.mine.val > old);
      if (better) { lsSet(key, match.mine.val); pbTxt = old === null ? '' : '　自己ベスト更新！'; }
      else pbTxt = '　自己ベスト ' + (isRace ? fmtT(old) : fmt(old) + 'pt');
    }
    $('resTitle').textContent = split.on ? (rows.length > 1 && rows[0].fin === rows[1].fin ? 'ひきわけ！' : rows[0].name + ' の勝ち！') : rows.length < 2 ? (isRace ? 'ゴール！ ' + (match.mine ? fmtT(match.mine.val) : '') : 'タイムアップ！') : (meIdx === 0 ? '🏆 優勝！' : (meIdx + 1) + '位');
    $('resRows').innerHTML = rows.map((r, i) => '<div class="rr' + (r.me ? ' me' : '') + '"><span>' + medal(i) + '</span><span class="n"><i style="background:#' + r.color.toString(16).padStart(6, '0') + '"></i>' + r.name.replace(/[<>&]/g, '') + '</span><span class="d">' +
      (isRace ? (r.fin !== undefined ? fmtT(r.fin) : 'リタイア ' + Math.round(r.u) + 'm') : fmt(r.val) + ' pt') + '</span></div>').join('');
    $('resNote').textContent = (isRace ? 'ころび・リスタートは1回+3秒。' : 'ころぶと持ち点が15%へる。') + pbTxt;
    $('resAgain').style.display = (Net.active && !Net.isHost) ? 'none' : '';
    $('resWait').style.display = (Net.active && !Net.isHost) ? '' : 'none';
    $('result').classList.remove('hidden');
    $('bigcount').style.opacity = 0;
  }


  /* ---------- 1台で2人(画面分割) ----------
     P1 = WASD + 左Shift + Space ／ P2 = ↑↓←→ + 右Shift + Enter。左右に画面を分けて、それぞれのバイク・カメラ・技。
     P1は通常のゲーム処理、P2は軽量版(地上技の得点とラグドールは省略)。対決のルールは同じものを使う。 */
  const P2 = { bike: null, tricks: null, model: null, camera: null, cam: { yaw: 0, y: 0, ly: 0, init: false, dist: 4.4, fov: 66 }, acc: 0,
    ctl: { steer: 0, pedal: 0, sprint: false, brake: 0, rearBrake: 0, hop: false, pitch: 0, spin: 0 },
    score: 0, pending: [], chain: 0, lastBank: -99, maxU: 0, pen: 0, crashT: 0, time: 0, hud: 0 };
  function p2Init() {
    if (P2.bike) return;
    P2.bike = makeBike(); P2.tricks = makeTricks(P2.bike); P2.model = makeModel(0xe53935, 0x2d6cdf);
    P2.model.addTo(scene);
    P2.camera = new THREE.PerspectiveCamera(66, 1, 0.1, 1100);
  }
  const netSplitWanted = () => !!(Net.active && $('netSplit') && $('netSplit').checked);
  function setSplit(on) {
    if (on === split.on) return;
    split.on = on; document.body.classList.toggle('split', on);
    if (on) { p2Init(); P2.model.root.visible = true; game.fpv = false; } else if (P2.model) P2.model.root.visible = false;
    resize();
  }
  function p2Reset() {
    p2Init();
    const x0 = World.pathX(0) + (P2.base || 0) + 0.8;
    P2.bike.reset(x0, 0, 0, match.phase === 'count' ? 0 : 3); P2.bike.s.assist = Bike.s.assist;
    P2.tricks.resetAir(); P2.tricks.clearPose();
    P2.cam.init = false; P2.score = 0; P2.pending.length = 0; P2.chain = 0; P2.lastBank = -99; P2.maxU = 0; P2.pen = 0; P2.crashT = 0; P2.time = 0;
    P2.model.update(P2.bike.s, 0, P2.tricks.pose);
  }
  function splitRows() {
    const s1 = Bike.s, s2 = P2.bike.s;
    return [
      { id: myIdNow(), me: true, name: 'P1', u: Math.max(0, -s1.pos.z), score: game.trickScore, color: 0x2d6cdf },
      { id: p2Id(), me: false, name: 'P2', u: Math.max(0, -s2.pos.z), score: P2.score, color: 0xe53935 },
    ];
  }
  function halfToast(n, html, ms) {
    const e = $('spt' + n); e.innerHTML = html; e.classList.add('show');
    clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('show'), ms || 1800);
  }
  function p2Crash(ev) {
    P2.pending.length = 0; P2.chain = 0; P2.tricks.resetAir(); P2.tricks.clearPose(); P2.crashT = 0;
    if (match.phase === 'run' && match.fin[p2Id()] === undefined) {
      if (match.type === 'race') { P2.pen += 3; halfToast(2, '<span style="color:var(--danger)">ころんだ！ +3秒</span>', 1500); }
      else { const lost = Math.round(P2.score * 0.15); P2.score -= lost; halfToast(2, '<span style="color:var(--danger)">ころんだ！ -' + fmt(lost) + '点</span>', 1500); }
    } else halfToast(2, '<span style="color:var(--danger)">失敗…</span>', 1000);
  }
  function p2Respawn() {
    const s = P2.bike.s, u = Math.max(0, -s.pos.z - 10);
    P2.bike.reset(World.pathX(u) + 0.8, -u, -Math.atan(World.pathSlope(u)), 4);
    P2.tricks.resetAir(); P2.tricks.clearPose(); P2.pending.length = 0; P2.chain = 0; P2.cam.init = false; P2.crashT = 0;
  }
  function p2Frame(dt) {
    const k = keys, c = P2.ctl, B = P2.bike, s = B.s;
    P2.time += dt;
    c.steer = (k.ArrowRight ? 1 : 0) - (k.ArrowLeft ? 1 : 0); c.pedal = k.ArrowUp ? 1 : 0; c.sprint = !!k.ShiftRight; c.brake = k.ArrowDown ? 1 : 0;
    c.hop = !!k.Enter; c.pitch = 0; c.spin = 0;
    if (match.phase === 'count') { c.steer = 0; c.pedal = 0; c.sprint = false; c.brake = 1; c.hop = false; }
    P2.acc += dt; let n = 0;
    while (P2.acc >= DT && n < 12) { B.step(DT, c); P2.acc -= DT; n++; }
    if (n === 12) P2.acc = 0;
    P2.tricks.update(dt, s, match.phase === 'count' ? {} : { ArrowUp: k.ArrowUp, ArrowDown: k.ArrowDown, ArrowLeft: k.ArrowLeft, ArrowRight: k.ArrowRight, ShiftLeft: k.ShiftRight, Space: k.Enter }, []);
    for (const ev of s.events) {
      if (ev.type === 'land') {
        const res = P2.tricks.land(ev, s);
        if (res && !s.crashed && ev.impact < 10.5) { res.t = 0.6; P2.pending.push(res); }
      } else if (ev.type === 'hop') P2.tricks.noteHop();
      else if (ev.type === 'crash') p2Crash(ev);
    }
    s.events.length = 0;
    if (k.Backspace && !P2._bs) { P2._bs = true; if (match.phase === 'run' && match.type === 'race' && match.fin[p2Id()] === undefined) P2.pen += 3; p2Respawn(); } if (!k.Backspace) P2._bs = false;
    if (s.crashed) { P2.crashT += dt; if (P2.crashT > 2.3) p2Respawn(); }
    P2.maxU = Math.max(P2.maxU, -s.pos.z);
    for (let i = P2.pending.length - 1; i >= 0; i--) {
      const p = P2.pending[i]; p.t -= dt;
      if (p.t <= 0) {
        P2.pending.splice(i, 1);
        P2.chain = (P2.time - P2.lastBank < 6) ? P2.chain + 1 : 1; P2.lastBank = P2.time;
        const cm = Math.min(2.5, 1 + 0.25 * (P2.chain - 1)), pts = Math.round(p.pts * cm);
        P2.score += pts;
        halfToast(2, p.names.concat(p.extras).join(' + ') + '<small>+' + fmt(pts) + (p.count > 1 ? '　倍率 ×' + p.mult.toFixed(1) : '') + '</small>', 2400);
        B.boost(clamp(pts / 900, 0.4, 4.0), 0.25);
      }
    }
    P2.model.update(s, dt, P2.tricks.pose);
    // 対決の終了判定(P2)
    const pid = p2Id();
    if (match.fin[pid] === undefined && (match.phase === 'run' || match.phase === 'fin')) {
      const el = game.time - match.t0;
      if (match.type === 'race' && -s.pos.z >= match.goal) { match.fin[pid] = el + P2.pen; }
      else if (match.type === 'trick' && el >= match.dur) { match.fin[pid] = P2.score; }
      if (match.fin[pid] !== undefined) { match.names[pid] = p2Name(); if (!match.firstFin) match.firstFin = performance.now(); Net.send({ t: 'fin', i: pid, v: match.fin[pid], n: p2Name() }); halfToast(2, match.type === 'race' ? 'ゴール！ ' + fmtT(match.fin[pid]) : 'タイムアップ！', 2500); }
    }
    // カメラ
    splitCamera(P2.cam, P2.camera, s, dt);
    // 画面の数字(10Hz)
    P2.hud -= dt;
    if (P2.hud <= 0) { P2.hud = 0.1; updateHalfHud(); }
  }
  function splitCamera(cm, cam, s, dt) {
    const hv = Math.hypot(s.vel.x, s.vel.z);
    _f.set(0, 0, -1).applyQuaternion(s.q);
    const tYaw = (hv > 2.5 && !s.crashed && s.vlongBody > -0.5) ? Math.atan2(-s.vel.x, -s.vel.z) : Math.atan2(-_f.x, -_f.z);
    if (!cm.init) { cm.yaw = tYaw; cm.y = s.pos.y; cm.ly = s.pos.y; cm.init = true; }
    cm.yaw += angDiff(cm.yaw, tYaw) * (1 - Math.exp(-(s.crashed ? 1.2 : 3.6) * dt));
    cm.y += (s.pos.y - cm.y) * (1 - Math.exp(-6 * dt)); cm.ly += (s.pos.y - cm.ly) * (1 - Math.exp(-9 * dt));
    const fx = -Math.sin(cm.yaw), fz = -Math.cos(cm.yaw);
    const dist = cm.dist + clamp(s.speed, 0, 22) * 0.06 + (s.crashed ? 2.5 : 0);
    let cy = cm.y + 1.55 + (s.crashed ? 0.9 : 0);
    const cx = s.pos.x - fx * dist, cz = s.pos.z - fz * dist;
    const gh = World.height(cx, cz) + 0.7; if (cy < gh) cy = gh;
    cam.position.set(cx, cy, cz); cam.up.set(0, 1, 0);
    cam.lookAt(s.pos.x + fx * 3.5, cm.ly + 0.65, s.pos.z + fz * 3.5);
    const tf = 66 + clamp(s.speed, 0, 24) * 1.1; cm.fov += (tf - cm.fov) * (1 - Math.exp(-3 * dt));
    if (Math.abs(cam.fov - cm.fov) > 0.05) cam.fov = cm.fov;
  }
  function updateHalfHud() {
    const s1 = Bike.s, s2 = P2.bike.s;
    const part = (n, s, score, pen, fin, u) => {
      let t = Math.round(s.speed * 3.6) + '<small>km/h</small>';
      if (match.type === 'race' && match.phase !== 'idle') t += '　' + (fin !== undefined ? 'ゴール ' + fmtT(fin) : '残り ' + Math.max(0, Math.round(match.goal - u)) + 'm' + (pen ? ' <small style="color:var(--danger)">+' + pen + '秒</small>' : ''));
      else if (match.type === 'trick' && match.phase !== 'idle') t += '　<b>' + fmt(fin !== undefined ? fin : score) + '</b>pt';
      else t += '　' + Math.floor(u) + 'm　<b>' + fmt(score) + '</b>pt';
      $('sph' + n).innerHTML = '<em>P' + n + '</em>' + t;
    };
    part(1, s1, split.on && match.type === 'trick' ? game.trickScore : totalScore(), match.pen, match.mine ? match.mine.val : undefined, Math.max(0, -s1.pos.z));
    part(2, s2, P2.score, P2.pen, match.fin[p2Id()], Math.max(0, -s2.pos.z));
  }
  // 左右2枚に描き分ける
  function setView(s, cam) {
    sky.position.copy(cam.position);
    const d = sun.userData.dir;
    sun.position.set(s.pos.x + d.x * 150, s.pos.y + d.y * 150, s.pos.z + d.z * 150);
    sun.target.position.copy(s.pos); sun.target.updateMatrixWorld();
    World.placeCeiling(s.pos.x, s.pos.z);
  }
  function renderSplit() {
    const W = innerWidth, H = innerHeight, hw = Math.floor(W / 2);
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, hw, H); renderer.setScissor(0, 0, hw, H);
    camera.aspect = hw / H; camera.updateProjectionMatrix(); setView(Bike.s, camera); renderer.render(scene, camera);
    renderer.setViewport(hw, 0, W - hw, H); renderer.setScissor(hw, 0, W - hw, H);
    P2.camera.aspect = (W - hw) / H; P2.camera.updateProjectionMatrix(); setView(P2.bike.s, P2.camera); renderer.render(scene, P2.camera);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
  }
  function startSplit(type) {
    Net.leave(true);
    if (!type) { setSplit(true); game.fpv = false; match.phase = 'idle'; clearGate(); $('matchbar').style.display = 'none'; startGame(); return; }
    setSplit(true); game.fpv = false; startMatch(type);
  }

  /* ---------- オンライン ---------- */
  Net.init({
    scene, camera,
    local: () => ({ s: Bike.s, pose: Tricks.pose, u: Math.max(0, -Bike.s.pos.z), score: match.type === 'trick' && match.phase !== 'idle' ? (match.mine ? match.mine.val : game.trickScore) : totalScore() }),
    local2: () => (split.on && P2.bike) ? { s: P2.bike.s, pose: P2.tricks.pose, u: Math.max(0, -P2.bike.s.pos.z), score: match.type === 'trick' && match.phase !== 'idle' ? (match.fin[p2Id()] !== undefined ? match.fin[p2Id()] : P2.score) : Math.floor(P2.maxU + P2.score), name: p2Name() } : null,
    camera2: () => (split.on && P2.camera) ? P2.camera.position : null,
    onMsg: onMatchMsg,
    toast: t => msg(t, 2400),
    getMode: () => $('mode').value,
    onSeed: (seed, hostName, mode) => {
      if (!seed) return;
      $('seedIn').value = seed; if (mode) $('mode').value = mode;
      if (game.state === 'menu' || game.seed !== seed || game.mode !== (mode || game.mode)) { if (game.state === 'pause') pause(false); setSplit(netSplitWanted()); startGame(); }
    },
    onStatus: (t, kind) => { const e = $('netStatus'); if (e) { e.textContent = t || '合言葉を決めて部屋を作ると、友達は同じ合言葉で入れる。同じコースを一緒に走れる（ぶつからず、すり抜け）。'; e.className = kind; } },
    onRoom: (code, host) => {
      $('matchRow').style.display = (Net.active && !Net.isHost) ? 'none' : 'flex'; $('matchWait').style.display = (Net.active && !Net.isHost) ? '' : 'none';
      $('roomRow').style.display = code ? 'flex' : 'none'; $('roomBig').textContent = code;
      $('leaveRow').style.display = code ? 'flex' : 'none'; $('hostRow').style.display = code ? 'none' : 'flex'; $('joinRow').style.display = code ? 'none' : 'flex'; $('netHost').style.display = code ? 'none' : ''; $('netJoin').style.display = code ? 'none' : ''; $('netCode').style.display = code ? 'none' : '';
    },
    onBoard: rows => { boardRows = rows; renderBoard(); },
  });
  const nameIn = $('netName'); nameIn.value = lsGet('mtb.name', '');
  const myNm = () => { const n = nameIn.value.trim().slice(0, 10) || 'ライダー' + Math.floor(Math.random() * 90 + 10); nameIn.value = n; lsSet('mtb.name', n); return n; };
  $('netHost').addEventListener('click', () => {
    let seed = parseInt($('seedIn').value, 10) >>> 0; if (!seed) seed = Math.floor(Math.random() * 1e6) + 1;
    $('seedIn').value = seed;
    Net.host(myNm(), () => parseInt($('seedIn').value, 10) >>> 0 || seed, 0, $('netMyCode').value);
  });
  $('netJoin').addEventListener('click', () => Net.join(myNm(), $('netCode').value));
  $('netLeave').addEventListener('click', () => Net.leave(false));
  $('netCopy').addEventListener('click', () => {
    const url = location.href.split('#')[0] + '#room=' + encodeURIComponent(Net.room);
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => msg('リンクをコピーした', 1500), () => msg(url, 6000));
  });
  $('splitFree').addEventListener('click', () => startSplit(null));
  $('splitRace').addEventListener('click', () => startSplit('race'));
  $('splitTrick').addEventListener('click', () => startSplit('trick'));
  $('matchRace').addEventListener('click', () => startMatch('race'));
  $('matchTrick').addEventListener('click', () => startMatch('trick'));
  $('resAgain').addEventListener('click', () => startMatch(match.type));
  $('resMenu').addEventListener('click', () => { $('result').classList.add('hidden'); toMenu(); });
  { const rm = /room=([^&]+)/.exec(location.hash); if (rm) { try { $('netCode').value = decodeURIComponent(rm[1]); } catch (e) { $('netCode').value = rm[1]; } $('netStatus').textContent = '友達の部屋のリンクから来たね。名前を入れて「この合言葉で参加」を押そう'; $('netStatus').className = 'ok'; } }

  /* ---------- 起動 ---------- */
  $('startBtn').addEventListener('click', () => { setSplit(netSplitWanted()); startGame(); });
  $('resumeBtn').addEventListener('click', () => pause(false));
  $('dexBtn').addEventListener('click', toggleDex);
  $('pauseDexBtn').addEventListener('click', toggleDex);
  $('dexClose').addEventListener('click', () => { if (dexOpen) toggleDex(); });
  refreshDexCount();
  $('menuBtn').addEventListener('click', toMenu);
  $('seedIn').addEventListener('keydown', e => { if (e.key === 'Enter') startGame(); });
  addEventListener('keydown', e => { if (game.state === 'menu' && (e.code === 'Enter') && e.target.tagName !== 'SELECT' && e.target.tagName !== 'INPUT') startGame(); });
  const m = /seed=(\d+)/.exec(location.hash); if (m) $('seedIn').value = m[1];
  { const mm = /mode=(park|indoor|steep)/.exec(location.hash); if (mm) $('mode').value = mm[1]; }
  $('bestDist').textContent = Math.floor(game.best.dist); $('bestScore').textContent = Math.floor(game.best.score);
  // メニューの背景用に一度コースを作っておく
  World.init(scene, 12345); applyPreset(PRESETS[0]);
  const x0 = World.pathX(0); World.loadAround(x0, 0, 3);
  Bike.reset(x0, 0, 0, 0); Model.update(Bike.s, 0.016);
  camera.position.set(x0 + 3, Bike.s.pos.y + 1.4, 6); camera.lookAt(x0, Bike.s.pos.y + 0.3, 0);
  sun.userData.dir = new V(...preset.sun).normalize();
  applyQuality('mid');
  resize();
  requestAnimationFrame(frame);

  // デバッグ・自動テスト用
  window.G = {
    Bike, World, Model, Tricks, Net, game, ctl, keys, taps, cam, scene, camera, renderer, gt,
    sim(seconds, fn) { for (let t = 0; t < seconds; t += DT) { if (fn) fn(t); Bike.step(DT, ctl); } Bike.s.events.length = 0; },
    start: startGame, playFrame, commitTrick, startMatch, match, beginMatch, split, P2, startSplit,
  };
})();
