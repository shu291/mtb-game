'use strict';
/* =====================================================================
   Tricks : トリック体系
   - 空中ポーズ(15) + バー/フレーム技(2) + 回転(スピン8) + 宙返り(6) を「重ね技」できる
   - 同時に決めた数が増えるほど倍率UP。着地が決まったら得点になり、スピードも乗る
   - 地上技(ウィリー/ストッピー/ドリフトなど)・ボーナス・コンボ名も図鑑に登録
   ===================================================================== */
function makeTricks(Bike) {
  const TAU = Math.PI * 2;
  const REG = [];
  const byId = {};
  function add(id, jp, cat, key, pts, desc) { const r = { id, jp, cat, key, pts, desc: desc || '' }; REG.push(r); byId[id] = r; }

  /* ---- 空中ポーズ: 押している間だけ決まる(長く保つほど加点) ---- */
  add('tabletop', 'テーブルトップ', 'pose', '1', 300, '車体を真横に倒す');
  add('scrub', 'スクラブ', 'pose', '2', 200, '低く横に寝かせて飛距離を抑える');
  add('whip', 'ウィップ', 'pose', '3', 250, '車体のお尻を横に振る');
  add('nohand', 'ノーハンダー', 'pose', '4', 250, '両手を離す');
  add('superman', 'スーパーマン', 'pose', '5', 400, '体を後ろに伸ばして飛ぶ');
  add('cancan', 'カンカン', 'pose', '6', 350, '片足をペダルから外して横へ');
  add('nacnac', 'ナックナック', 'pose', '7', 400, '片足をサドルの後ろへ振る');
  add('seatgrab', 'シートグラブ', 'pose', '8', 300, '片手でサドルをつかむ');
  add('indian', 'インディアンエア', 'pose', '9', 350, '片足を後ろへまっすぐ蹴り出す');
  add('turndown', 'ターンダウン', 'pose', '0', 350, 'ハンドルを90°ひねって倒す');
  add('lookback', 'ルックバック', 'pose', 'K', 300, '後ろを振り向く');
  add('tuck', 'タック（ノーハンド）', 'pose', 'F', 300, '膝を抱えて両手を離す');
  add('heel', 'ヒールクリッカー', 'pose', 'G', 350, '両足のかかとを打ち合わせる');
  add('cliff', 'クリフハンガー', 'pose', 'H', 450, '体を後ろにぶら下げる');
  add('xup', 'Xアップ', 'pose', 'J', 350, 'ハンドルを切って車体を交差させる');
  /* ---- バー・フレーム技: 1回押すごとに1回転(連打でダブル・トリプル) ---- */
  add('barspin', 'バースピン', 'tech', 'B', 400, 'ハンドルをくるっと1回転（連打で×2,×3）');
  add('tailwhip', 'テールウィップ', 'tech', 'N', 600, 'フレームを1回転させる（連打で×2,×3）');
  /* ---- 回転(スピン) ---- */
  const SP = [['360', 500], ['720', 1300], ['1080', 2400], ['1440', 4000]];
  SP.forEach(([d, p], i) => {
    add('spinL' + (i + 1), d + ' 左スピン', 'rot', 'Z', p, '空中でZを押し続ける');
    add('spinR' + (i + 1), d + ' 右スピン', 'rot', 'X', p, '空中でXを押し続ける');
  });
  /* ---- 宙返り ---- */
  const FL = [['', 700], ['ダブル', 1800], ['トリプル', 3500]];
  FL.forEach(([n, p], i) => {
    add('back' + (i + 1), n + 'バックフリップ', 'rot', 'Q', p, '空中でQを押し続ける');
    add('front' + (i + 1), n + 'フロントフリップ', 'rot', 'E', p, '空中でEを押し続ける');
  });
  /* ---- コンボ(特定の組み合わせで名前が付いて追加ボーナス) ---- */
  const COMBOS = [
    ['flair', 'フレア', 800, ['flip:back', 'spin'], 'バックフリップ + スピン'],
    ['corkscrew', 'コークスクリュー', 800, ['flip:front', 'spin'], 'フロントフリップ + スピン'],
    ['supermanSeat', 'スーパーマン・シートグラブ', 500, ['superman', 'seatgrab'], '5 + 8'],
    ['supermanIndian', 'スーパーマン・インディアン', 500, ['superman', 'indian'], '5 + 9'],
    ['superWhip', 'スーパー・テールウィップ', 900, ['superman', 'tailwhip'], '5 + N'],
    ['tuckWhip', 'タック・テールウィップ', 700, ['tuck', 'tailwhip'], 'F + N'],
    ['doubleTrick', 'ダブルトリック', 1000, ['barspin', 'tailwhip'], 'B + N'],
    ['nohandFlip', 'ノーハンド・フリップ', 900, ['nohand', 'flip'], '4 + Q/E'],
    ['tableFlip', 'テーブル・フリップ', 900, ['tabletop', 'flip'], '1 + Q/E'],
    ['cancanSpin', 'カンカン・スピン', 600, ['cancan', 'spin'], '6 + Z/X'],
    ['triple', 'トリプルコンボ', 600, ['#3'], '3つ以上を同時に'],
    ['quad', 'クアッドコンボ', 1500, ['#4'], '4つ以上を同時に'],
    ['mega', 'メガコンボ', 3000, ['#5'], '5つ以上を同時に'],
  ];
  COMBOS.forEach(([id, jp, p, need, d]) => { add(id, jp, 'combo', '', p, d); byId[id].need = need; });
  /* ---- 地上技・ボーナス ---- */
  add('wheelie', 'ウィリー', 'ground', 'Q', 60, '地面でQ。前輪を上げたまま走る（秒数で加点）');
  add('manual', 'マニュアル', 'ground', 'Q', 90, 'こがずにウィリーを保つ');
  add('stoppie', 'ストッピー', 'ground', 'E+S', 80, '走りながらE+Sで後輪を浮かせる');
  add('drift', 'ドリフト', 'ground', 'C', 50, 'Cで後輪をロックして横に滑らせる');
  add('hop', 'バニーホップ', 'ground', 'Space', 150, 'Spaceでジャンプして0.5秒以上飛ぶ');
  add('bigair', 'ビッグエア', 'bonus', '', 300, '高さ3.5m以上に飛ぶ');
  add('gap', 'ギャップジャンプ', 'bonus', '', 250, '14m以上の距離を飛ぶ');
  add('smooth', 'スムーズランディング', 'bonus', '', 200, 'やさしく着地する');
  add('nearmiss', 'ニアミス', 'bonus', '', 80, '木のすぐそばを高速で抜ける');
  add('speed60', 'スピードデーモン 60', 'bonus', '', 200, '時速60kmに到達');
  add('speed80', 'スピードデーモン 80', 'bonus', '', 500, '時速80kmに到達');
  add('speed100', 'スピードデーモン 100', 'bonus', '', 1000, '時速100kmに到達');

  /* ---- 操作表記(基本操作の組み合わせ) ---- */
  const LBL = {
    tabletop: ['Shift+←', 'Shiftを押しながら←'], scrub: ['Shift+→', 'Shiftを押しながら→'],
    whip: ['Shift+↑←', 'Shiftを押しながら↑と←'], nohand: ['Shift', 'Shiftを押し続ける（両手を離す）'],
    superman: ['Shift+↑', 'Shiftを押しながら↑'], cancan: ['Space+←', 'Spaceを押しながら←'],
    nacnac: ['Shift+↓←', 'Shiftを押しながら↓と←'], seatgrab: ['Space+↑', 'Spaceを押しながら↑'],
    indian: ['Shift+↓→', 'Shiftを押しながら↓と→'], turndown: ['Space+↑←', 'Spaceを押しながら↑と←'],
    lookback: ['Space+→', 'Spaceを押しながら→'], tuck: ['Space', 'Spaceを押し続ける（膝を抱える）'],
    heel: ['Space+↓', 'Spaceを押しながら↓'], cliff: ['Shift+↓', 'Shiftを押しながら↓'],
    xup: ['Shift+↑→', 'Shiftを押しながら↑と→'],
    barspin: ['Spaceちょん押し', '空中でSpaceをちょん押し（連打で×2,×3）'],
    tailwhip: ['Shiftちょん押し', '空中でShiftをちょん押し（連打で×2,×3）'],
  };
  for (const id in LBL) { byId[id].key = LBL[id][0]; byId[id].desc = LBL[id][1] + (byId[id].desc ? ' ／ ' + byId[id].desc : ''); }
  REG.forEach(r => {
    if (/^spin[LR]/.test(r.id)) { r.key = r.id[4] === 'L' ? '←' : '→'; r.desc = '空中で' + (r.id[4] === 'L' ? '←' : '→') + 'をちょん押し（連打・長押しで複数回転）'; }
    if (/^back/.test(r.id)) { r.key = '↓'; r.desc = '空中で↓をちょん押し（もっと高く飛べば連打でダブル・トリプル）'; }
    if (/^front/.test(r.id)) { r.key = '↑'; r.desc = '空中で↑をちょん押し（もっと高く飛べば連打でダブル・トリプル）'; }
  });
  REG.push({ id: 'fakie', jp: 'フェイキー', cat: 'ground', key: 'S長押し', pts: 40, desc: 'ブレーキを押し続けて止まるとバック。後ろ向きに進み続ける（秒数で加点）' }); byId.fakie = REG[REG.length - 1];
  byId.wheelie.key = 'Q'; byId.manual.key = 'Q'; byId.stoppie.key = 'E+S'; byId.drift.key = 'C'; byId.hop.key = 'Space';

  /* ---- 状態 ---- */
  const POSES = ['tabletop', 'scrub', 'whip', 'nohand', 'superman', 'cancan', 'nacnac', 'seatgrab', 'indian', 'turndown', 'lookback', 'tuck', 'heel', 'cliff', 'xup'];
  const pose = { side: 1, barspin: 0, tailwhip: 0 };
  POSES.forEach(k => { pose[k] = 0; });
  const air = { hold: {}, done: new Set(), barT: 0, tailT: 0, startX: 0, startZ: 0, maxH: 0, started: false, hop: 0 };
  let dex = {};
  try { dex = JSON.parse(localStorage.getItem('mtb.dex') || '{}'); } catch (e) { dex = {}; }
  const saveDex = () => { try { localStorage.setItem('mtb.dex', JSON.stringify(dex)); } catch (e) { } };
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

  /* ---- 基本操作の組み合わせ ----
     方向キー(↑↓←→ / WASD) ・ Shift ・ Space だけで技が決まる。
       ・方向キーをちょん押し ........ 回転(←→ スピン / ↑ フロントフリップ / ↓ バックフリップ)
       ・Shift/Space を押しながら方向 .. ポーズ(下の表)。両方押せば重ね技
       ・Shift/Space をちょん押し .... Space=バースピン / Shift=テールウィップ(連打で複数回転) */
  const MAP_SHIFT = { N: 'nohand', U: 'superman', D: 'cliff', L: 'tabletop', R: 'scrub', UL: 'whip', UR: 'xup', DL: 'nacnac', DR: 'indian' };
  const MAP_SPACE = { N: 'tuck', U: 'seatgrab', D: 'heel', L: 'cancan', R: 'lookback', UL: 'turndown' };
  const HOLD_T = 0.15;                              // これより短い押しは「ちょん押し」
  const NAMES = ['up', 'down', 'left', 'right', 'shift', 'space'];
  const btn = {};
  NAMES.forEach(n => { btn[n] = { now: false, was: false, armed: true, active: false, t: 0 }; });
  let hint = null;
  const takeHint = () => { const h = hint; hint = null; return h; };
  const FLIP_T = 0.52, SPIN_T = 0.46;               // 1回転に必要な空中時間(秒)

  function resetAir() {
    air.hold = {}; air.done.clear(); air.barT = 0; air.tailT = 0; air.started = false; air.maxH = 0;
    pose.barspin = 0; pose.tailwhip = 0;
  }
  function clearPose() { POSES.forEach(k => { pose[k] = 0; }); pose.barspin = 0; pose.tailwhip = 0; air.barT = 0; air.tailT = 0; }

  const flipCount = sum => { const a = Math.abs(sum); return a < 5.2 ? 0 : Math.floor((a + 1.1) / TAU); };

  // 今の空中で決まっているものをまとめる
  function evaluate(pitchSum, yawSum, airTime) {
    const items = [], ids = [];
    let pts = 0;
    air.done.forEach(id => {
      const r = byId[id]; const hold = air.hold[id] || 0;
      pts += r.pts * (1 + Math.min(hold, 2) * 0.3);
      items.push(r.jp); ids.push(id);
    });
    const bars = Math.floor((pose.barspin + 0.35) / TAU);
    if (bars > 0) { pts += byId.barspin.pts * bars * (1 + 0.4 * (bars - 1)); items.push('バースピン' + (bars > 1 ? ' ×' + bars : '')); ids.push('barspin'); }
    const tails = Math.floor((pose.tailwhip + 0.35) / TAU);
    if (tails > 0) { pts += byId.tailwhip.pts * tails * (1 + 0.4 * (tails - 1)); items.push('テールウィップ' + (tails > 1 ? ' ×' + tails : '')); ids.push('tailwhip'); }
    const fn = Math.min(3, flipCount(pitchSum));
    let flipKind = null;
    if (fn > 0) {
      flipKind = pitchSum > 0 ? 'back' : 'front';
      const rid = flipKind + fn; pts += byId[rid].pts; items.push(byId[rid].jp); ids.push(rid);
    }
    const sn = Math.min(4, flipCount(yawSum));
    let spinKind = null;
    if (sn > 0) {
      spinKind = yawSum > 0 ? 'L' : 'R';             // 上から見て反時計回り = 左
      const rid = 'spin' + spinKind + sn; pts += byId[rid].pts; items.push(byId[rid].jp); ids.push(rid);
    }
    const count = items.length;
    const has = n => n === 'flip' ? !!flipKind : n === 'flip:back' ? flipKind === 'back' : n === 'flip:front' ? flipKind === 'front' : n === 'spin' ? !!spinKind : ids.indexOf(n) >= 0;
    const combos = [];
    for (const r of REG) {
      if (r.cat !== 'combo') continue;
      const ok = r.need.every(n => n[0] === '#' ? count >= +n.slice(1) : has(n));
      if (ok) { combos.push(r); pts += r.pts; }
    }
    const mult = Math.min(6, 1 + 0.5 * Math.max(0, count - 1));
    const airBonus = 1 + Math.min(airTime, 3) * 0.2;
    return { items, ids, combos, count, mult, pts: Math.round(pts * mult * airBonus), raw: pts, flipKind, spinKind };
  }

  const dirCode = (u, d, l, r) => {
    const dy = (u ? 1 : 0) - (d ? 1 : 0), dx = (r ? 1 : 0) - (l ? 1 : 0);
    return (dy > 0 ? 'U' : dy < 0 ? 'D' : '') + (dx < 0 ? 'L' : dx > 0 ? 'R' : '') || 'N';
  };
  // 回転を1回転ぶん予約。空中時間が足りなければ断る(失敗しないように)
  function tryTurn(axis, dir, s, quiet) {
    const k = s.kin;
    const cur = axis === 'pitch' ? k.thTurns : k.psiTurns;
    const next = cur + dir;
    const lim = axis === 'pitch' ? 3 : 4;
    if (Math.abs(next) > lim) return false;
    const need = Math.abs(next) * (axis === 'pitch' ? FLIP_T : SPIN_T) + 0.08;
    if (Math.abs(next) > Math.abs(cur) && s.tLand < need) { if (!quiet) hint = 'もっと高く飛ぼう！'; return false; }
    return Bike.addTurn(axis, dir);
  }

  /* ---- 毎フレーム ---- */
  const live = { items: [], combos: [], count: 0, mult: 1, pts: 0, active: false };
  function update(dt, s, keys, taps) {
    const L = {
      up: keys.KeyW || keys.ArrowUp, down: keys.KeyS || keys.ArrowDown, left: keys.KeyA || keys.ArrowLeft, right: keys.KeyD || keys.ArrowRight,
      shift: keys.ShiftLeft || keys.ShiftRight, space: keys.Space,
    };
    const inAir = !s.crashed && s.airTime > 0.1 && s.hAbove > 0.35;
    const nearLand = s.hAbove < 1.0 && s.vel.y < 0;
    if (s.airTime > 0.05 && !air.started) { air.started = true; air.startX = s.pos.x; air.startZ = s.pos.z; air.maxH = 0; }
    if (air.started) air.maxH = Math.max(air.maxH, s.hAbove);
    const grounded = s.airTime <= 0.02;
    // ボタンの状態: 離陸時に押しっぱなしのキーは、いったん離すまで技に使わない(誤爆防止)
    const taps2 = [];
    for (const n of NAMES) {
      const b = btn[n];
      b.was = b.now; b.now = !!L[n];
      if (grounded || !inAir) { b.armed = !b.now; b.active = false; b.t = 0; continue; }
      if (!b.now) b.armed = true;
      if (b.now && !b.was && b.armed) { b.active = true; b.t = 0; b.press = true; } else b.press = false;
      if (b.now && b.active) b.t += dt;
      if (!b.now && b.was && b.active) { if (b.t < HOLD_T) taps2.push(n); b.active = false; }
    }
    const modHeld = n => btn[n].now && btn[n].active;
    const anyMod = modHeld('shift') || modHeld('space');
    const dir = dirCode(L.up, L.down, L.left, L.right);
    // ① 方向キーのちょん押し = 回転(宙返り・スピン)
    if (inAir && !nearLand && !anyMod) {
      const dirs = { up: ['pitch', -1], down: ['pitch', 1], left: ['yaw', 1], right: ['yaw', -1] };
      for (const n in dirs) {
        const b = btn[n];
        const [axis, d] = dirs[n];
        if (b.press) tryTurn(axis, d, s);
        // 押し続けているあいだは、1回転が終わるたびに次の1回転
        else if (b.now && b.active && b.t > 0.3) {
          const cur = axis === 'pitch' ? s.kin.thTurns : s.kin.psiTurns;
          if (cur === 0 && tryTurn(axis, d, s, true)) b.t = 0.05;
        }
      }
    }
    // ② Shift / Space を押しながら方向 = ポーズ
    const want = {};
    if (inAir && !nearLand) {
      if (modHeld('shift') && btn.shift.t >= HOLD_T && MAP_SHIFT[dir]) want[MAP_SHIFT[dir]] = 1;
      if (modHeld('space') && btn.space.t >= HOLD_T && MAP_SPACE[dir]) want[MAP_SPACE[dir]] = 1;
      const dx = (L.right ? 1 : 0) - (L.left ? 1 : 0);
      if (dx) pose.side = dx;
    }
    for (const id of POSES) {
      const w = want[id] ? 1 : 0;
      pose[id] += clamp(w - pose[id], -9 * dt, 7 * dt);
      if (pose[id] > 0.7) { air.hold[id] = (air.hold[id] || 0) + dt; if (air.hold[id] >= 0.22) air.done.add(id); }
      if (!inAir) pose[id] = Math.max(0, pose[id] - 12 * dt);
    }
    // ③ Space / Shift のちょん押し = バースピン / テールウィップ
    if (inAir && !nearLand) {
      for (const n of taps2) {
        if (n === 'space' && air.barT < TAU * 3) air.barT += TAU;
        if (n === 'shift' && air.tailT < TAU * 3) air.tailT += TAU;
      }
    }
    const fast = nearLand ? 3 : 1;
    pose.barspin += clamp(air.barT - pose.barspin, 0, 16 * dt * fast);
    pose.tailwhip += clamp(air.tailT - pose.tailwhip, 0, 13 * dt * fast);
    if (!inAir && !air.started) { pose.barspin = 0; pose.tailwhip = 0; air.barT = 0; air.tailT = 0; }
    // 表示用のまとめ
    if (air.started && s.airTime > 0.1) {
      const e = evaluate(s.pitchSum, s.yawSum, s.airTime);
      live.items = e.items; live.combos = e.combos; live.count = e.count; live.mult = e.mult; live.pts = e.pts; live.active = e.count > 0;
    } else live.active = false;
  }

  /* ---- 着地 ---- */
  // 戻り値: 得点候補(あとで転ばなければ確定)。トリックがなければ null
  function land(ev, s) {
    let res = null;
    if (ev.air >= 0.35) {
      const e = evaluate(ev.pitch, ev.yaw, ev.air);
      const dist = Math.hypot(s.pos.x - air.startX, s.pos.z - air.startZ);
      const extras = [];
      let pts = e.pts;
      const ids = e.ids.concat(e.combos.map(c => c.id));
      if (air.maxH > 3.5) { const p = Math.round(300 * (air.maxH - 3)); pts += p; extras.push('ビッグエア'); ids.push('bigair'); }
      if (dist > 14) { const p = Math.round(20 * dist); pts += p; extras.push('ギャップ ' + Math.round(dist) + 'm'); ids.push('gap'); }
      if (ev.impact < 2.2 && ev.air > 0.7) { pts += 200; extras.push('スムーズ着地'); ids.push('smooth'); }
      if (air.hop > 0 && ev.air > 0.5 && e.count === 0) { pts += 150; extras.push('バニーホップ'); ids.push('hop'); }
      if (e.count > 0 || extras.length) res = { names: e.items.concat(e.combos.map(c => c.jp)), extras, pts, count: e.count, mult: e.mult, ids, air: ev.air };
    }
    air.hop = 0;
    resetAir();
    return res;
  }
  function noteHop() { air.hop = 1; }

  function discover(ids) {
    let fresh = [];
    for (const id of ids) if (byId[id] && !dex[id]) { dex[id] = 1; fresh.push(byId[id].jp); }
    if (fresh.length) saveDex();
    return fresh;
  }
  const discovered = () => Object.keys(dex).filter(k => byId[k]).length;

  return { REG, byId, pose, live, update, land, noteHop, discover, discovered, resetAir, clearPose, takeHint, dex: () => dex, total: () => REG.length, POSES };
}
const Tricks = makeTricks(Bike);
