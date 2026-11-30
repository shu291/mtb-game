'use strict';
/* =====================================================================
   Net : 友達とオンラインで同じコースを走る(PeerJS = ブラウザ同士の直通回線 WebRTC)
   - 部屋を作った人(ホスト)に、友達(ゲスト)がコードで入る。ホストが全員の通信を中継する(スター型)
   - 各自が自分のバイクを自分で物理計算し、位置・向き・ポーズだけを毎秒15回送る(衝突はなし＝すり抜け)
   - 同じ「コースのタネ」を使うので、全員が同じ地形を走る
   - 連絡係サーバーは PeerJS の無料公開サーバー(接続の最初の握手だけ。ゲームの通信は直通)
   ===================================================================== */
const Net = (function () {
  const V = THREE.Vector3, Qn = THREE.Quaternion;
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const PREFIX = 'mtbtrail-';
  const COLORS = [0xe53935, 0x43a047, 0x8e24aa, 0xfb8c00, 0x00acc1, 0xd81b60, 0x6d4c41, 0x5c6bc0];
  const MAX_PLAYERS = 8;
  const SEND_DT = 1 / 15;

  let cb = {};                       // main.js から渡される部品
  let peer = null, isHost = false, hostConn = null, active = false;
  let myId = '', myName = 'ライダー', room = '';
  const conns = new Map();           // ホスト: 接続中のゲスト peerId -> conn
  const remotes = new Map();         // 相手のバイク id -> remote
  let sendAcc = 0, boardAcc = 0, status = '', statusKind = '';

  const colorOf = id => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return COLORS[h % COLORS.length]; };
  const r3 = x => Math.round(x * 1000) / 1000, r2 = x => Math.round(x * 100) / 100;
  function setStatus(t, kind) { status = t; statusKind = kind || ''; if (cb.onStatus) cb.onStatus(t, kind || ''); }
  const randCode = () => { let c = ''; for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return c; };

  /* ---------- 相手のバイク ---------- */
  function makeTag(name, color) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const g = cv.getContext('2d');
    g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = Math.min(244, g.measureText(name).width + 28);
    g.fillStyle = 'rgba(10,14,24,.72)'; g.beginPath();
    if (g.roundRect) g.roundRect(128 - w / 2, 8, w, 48, 24); else g.rect(128 - w / 2, 8, w, 48);
    g.fill();
    g.fillStyle = '#' + color.toString(16).padStart(6, '0'); g.beginPath(); g.arc(128 - w / 2 + 18, 32, 7, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.fillText(name, 128 + 8, 33, w - 40);
    const tex = new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.renderOrder = 999; sp.scale.set(2.4, 0.6, 1);
    return sp;
  }
  function addRemote(id, name) {
    if (remotes.has(id)) return remotes.get(id);
    const color = colorOf(id);
    const model = makeModel(color, undefined);
    model.addTo(cb.scene);
    const tag = makeTag(name, color); cb.scene.add(tag);
    const r = {
      id, name, color, model, tag, got: false, t: 0,
      pos: new V(), q: new Qn(), tp: new V(), tq: new Qn(), vel: new V(),
      st: { pos: null, q: null, shift: 0, steerAng: 0, rear: { grounded: true, vlong: 0, c: 0 }, front: { grounded: true, vlong: 0, c: 0 }, vlongBody: 0, powerNow: 0, reversing: false, hopCharge: 0 },
      pose: { side: 1, barspin: 0, tailwhip: 0 }, tpose: {}, u: 0, score: 0, crashed: false,
    };
    r.st.pos = r.pos; r.st.q = r.q;
    model.root.visible = false; tag.visible = false;
    remotes.set(id, r);
    return r;
  }
  function removeRemote(id, quiet) {
    const r = remotes.get(id); if (!r) return;
    cb.scene.remove(r.model.root); cb.scene.remove(r.tag);
    if (r.tag.material.map) r.tag.material.map.dispose(); r.tag.material.dispose();
    remotes.delete(id);
    if (cb.toast && !quiet) cb.toast(r.name + ' が退出しました');
  }
  // 相手が画面分割で入っていたら、2人目(id + '-2')も一緒に消す
  function removeWithTwin(id) { removeRemote(id); removeRemote(id + '-2', true); }
  function clearRemotes() { for (const id of Array.from(remotes.keys())) { const r = remotes.get(id); cb.scene.remove(r.model.root); cb.scene.remove(r.tag); remotes.delete(id); } }

  function onState(m) {
    if (!m.i || m.i === myId || m.i === myId + '-2') return;
    const r = addRemote(m.i, m.n || 'ライダー');
    if (m.n && m.n !== r.name) { r.name = m.n; cb.scene.remove(r.tag); r.tag = makeTag(r.name, r.color); cb.scene.add(r.tag); }
    r.t = performance.now();
    r.tp.set(m.p[0], m.p[1], m.p[2]); r.tq.set(m.q[0], m.q[1], m.q[2], m.q[3]); r.vel.set(m.v[0], m.v[1], m.v[2]);
    const st = r.st;
    st.shift = m.sh; st.steerAng = m.sa; st.rear.c = m.rc; st.front.c = m.fc; st.vlongBody = m.vl;
    st.rear.vlong = m.vl; st.front.vlong = m.vl; st.rear.grounded = !!m.rg; st.front.grounded = !!m.fg;
    st.powerNow = m.pw; st.hopCharge = m.hc; st.reversing = !!m.rv;
    r.crashed = !!m.cr; r.u = m.u || 0; r.score = m.sc || 0;
    r.tpose = m.pz || {};
    if (!r.got) { r.got = true; r.pos.copy(r.tp); r.q.copy(r.tq); r.model.root.visible = true; r.tag.visible = true; if (cb.toast) cb.toast(r.name + ' が走り始めた！'); }
  }

  /* ---------- 通信 ---------- */
  function sendAll(msg, except) {
    if (isHost) { for (const [id, c] of conns) if (id !== except && c.open) c.send(msg); }
    else if (hostConn && hostConn.open) hostConn.send(msg);
  }
  function handle(m, fromId) {
    if (!m || !m.t) return;
    if (m.t === 'st') { onState(m); if (isHost) sendAll(m, fromId); }
    else if (m.t === 'fx') { if (cb.toast) cb.toast(m.x); if (isHost) sendAll(m, fromId); }
    else if (m.t === 'seed') { if (!isHost && cb.onSeed) cb.onSeed(m.seed, m.name, m.mode); }
    else if (m.t === 'welcome') { if (cb.onSeed) cb.onSeed(m.seed, m.host, m.mode); setStatus('合言葉「' + room + '」の部屋に参加した！', 'ok'); }
    else if (m.t === 'left') { removeWithTwin(m.id); }
    else if (m.t === 'match' || m.t === 'fin' || m.t === 'reg') { if (cb.onMsg) cb.onMsg(m); if (isHost) sendAll(m, fromId); }
  }
  function hookConn(c, guestSide) {
    c.on('data', d => handle(d, c.peer));
    c.on('close', () => {
      if (isHost) { conns.delete(c.peer); removeWithTwin(c.peer); sendAll({ t: 'left', id: c.peer }); }
      else if (guestSide) { leave(true); }
    });
    c.on('error', () => { });
  }

  function newPeer(id, onOpen, onFail) {
    if (typeof Peer === 'undefined') { setStatus('通信の部品(PeerJS)が読み込めませんでした', 'err'); return null; }
    const ice = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }].concat(window.MTB_ICE || []);   // 中継(TURN)は js/turn-config.js で足せる
    const p = new Peer(id, { debug: 0, config: { iceServers: ice } });
    p.on('open', pid => onOpen(pid));
    p.on('error', e => onFail(e));
    p.on('disconnected', () => { if (active && !p.destroyed) { try { p.reconnect(); } catch (e) { } } });
    return p;
  }
  const errText = e => {
    const t = e && e.type;
    if (t === 'peer-unavailable') return 'その合言葉の部屋が見つかりません（合言葉を確かめてね。ひらがな/カタカナ・数字の違いに注意）';
    if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'ネットにつながらないか、連絡係サーバーに届きません';
    if (t === 'browser-incompatible') return 'このブラウザはオンライン対戦に対応していません';
    return '接続エラー（' + (t || '不明') + '）';
  };

  // 合言葉: 好きな文字でOK(日本語も)。大文字小文字・空白は無視。通信用のIDは合言葉から計算した英数字にする
  const cleanCode = c => (c || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase().slice(0, 20);
  function hash53(str) {                       // cyrb53: 短い文字列から53bitの数を作る
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }
  const peerIdOf = c => PREFIX + 'w' + hash53(c).toString(36);
  function host(name, getSeed, tries, custom) {
    leave(true);
    custom = cleanCode(custom);
    if (custom && custom.length < 2) { setStatus('合言葉は2文字以上にしてね（空なら自動で作る）', 'err'); return; }
    myName = name || myName; isHost = true; active = true; tries = tries || 0;
    const code = custom || randCode().toLowerCase();
    setStatus('部屋を作っています…');
    peer = newPeer(peerIdOf(code), pid => {
      myId = pid; room = code;
      setStatus('合言葉「' + code + '」の部屋ができた。友達に合言葉を教えてスタートを押そう', 'ok');
      if (cb.onRoom) cb.onRoom(code, true);
    }, e => {
      if (e && e.type === 'unavailable-id' && custom) { setStatus('その合言葉「' + code + '」はいま使われています。別の合言葉にしてね', 'err'); leave(true); return; }
      if (e && e.type === 'unavailable-id' && tries < 5) { try { peer.destroy(); } catch (x) { } return host(name, getSeed, tries + 1); }
      setStatus(errText(e), 'err'); if (e && e.type !== 'peer-unavailable') leave(true);
    });
    if (!peer) return;
    peer.on('connection', c => {
      c.on('open', () => {
        if (conns.size >= MAX_PLAYERS - 1) { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); return; }
        conns.set(c.peer, c); hookConn(c, false);
        c.send({ t: 'welcome', seed: getSeed(), host: myName, mode: cb.getMode ? cb.getMode() : 'trail' });
        if (cb.toast) cb.toast('友達が入ってきた！');
      });
    });
  }

  function join(name, code) {
    leave(true);
    code = cleanCode(code);
    if (code.length < 2) { setStatus('合言葉を入れてね', 'err'); return; }
    myName = name || myName; isHost = false; active = true; room = code;
    setStatus('合言葉「' + code + '」の部屋につないでいます…');
    let done = false;
    peer = newPeer(undefined, pid => {
      myId = pid;
      const c = peer.connect(peerIdOf(code), { reliable: false, serialization: 'json' });
      hostConn = c;
      const to = setTimeout(() => { if (!done) { setStatus('つながりませんでした。合言葉を確かめてね。学校・会社のWi-Fiは直通を止めることがある（スマホのテザリングなら通りやすい）', 'err'); leave(true); } }, 15000);
      c.on('open', () => { done = true; clearTimeout(to); hookConn(c, true); });
      c.on('data', d => { if (d && d.t === 'full') { setStatus('部屋がいっぱいです（最大' + MAX_PLAYERS + '人）', 'err'); leave(true); } });
    }, e => { setStatus(errText(e), 'err'); leave(true); });
  }

  function leave(silent) {
    const was = active;
    active = false;
    try { if (hostConn) hostConn.close(); } catch (e) { }
    for (const c of conns.values()) { try { c.close(); } catch (e) { } }
    conns.clear(); hostConn = null;
    try { if (peer) peer.destroy(); } catch (e) { }
    peer = null; isHost = false; room = ''; myId = '';
    clearRemotes();
    if (was && cb.onRoom) cb.onRoom('', false);
    if (was && !silent) setStatus('');
    if (was && silent && cb.toast && statusKind !== 'err') cb.toast('オンラインから切れました');
    if (cb.onBoard) cb.onBoard([]);
  }

  function announceSeed(seed, mode) { if (active && isHost) sendAll({ t: 'seed', seed, name: myName, mode }); }
  function send(m) { if (active) sendAll(m); }
  function ids() { const s = new Set(); if (myId) s.add(myId); for (const k of conns.keys()) s.add(k); for (const k of remotes.keys()) s.add(k); return Array.from(s).sort(); }
  function info(id) { const r = remotes.get(id); return r ? { name: r.name, u: r.u, score: r.score, got: r.got } : null; }
  function say(text) { if (active) { const x = myName + ': ' + text; sendAll({ t: 'fx', x }); } }

  /* ---------- 毎フレーム ---------- */
  function sendState(L, id, name) {
    const s = L.s, pz = {};
    for (const k in L.pose) { const v = L.pose[k]; if (typeof v === 'number' && Math.abs(v) > 0.005) pz[k] = r3(v); }
    pz.side = L.pose.side || 1;
    sendAll({
      t: 'st', i: id, n: name,
      p: [r2(s.pos.x), r2(s.pos.y), r2(s.pos.z)], q: [r3(s.q.x), r3(s.q.y), r3(s.q.z), r3(s.q.w)], v: [r2(s.vel.x), r2(s.vel.y), r2(s.vel.z)],
      sh: r3(s.shift), sa: r3(s.steerAng), rc: r3(s.rear.c), fc: r3(s.front.c), vl: r2(s.vlongBody), pw: Math.round(s.powerNow),
      rg: s.rear.grounded ? 1 : 0, fg: s.front.grounded ? 1 : 0, hc: r2(s.hopCharge), rv: s.reversing ? 1 : 0, cr: s.crashed ? 1 : 0,
      pz, u: Math.round(L.u), sc: Math.round(L.score),
    });
  }
  const _q = new Qn(), _v = new V();
  function update(dt) {
    if (!active) return;
    const L = cb.local(), L2 = cb.local2 ? cb.local2() : null;
    // 自分(と、画面分割ならP2)の状態を送る
    sendAcc += dt;
    if (sendAcc >= SEND_DT && myId && (isHost ? conns.size > 0 : (hostConn && hostConn.open))) {
      sendAcc = 0;
      sendState(L, myId, myName);
      if (L2) sendState(L2, myId + '-2', L2.name || myName + ' 2P');
    }
    // 相手を滑らかに動かす
    const now = performance.now(), k = 1 - Math.exp(-14 * dt), kp = 1 - Math.exp(-22 * dt);
    const cam = cb.camera.position, cam2 = cb.camera2 ? cb.camera2() : null;
    for (const r of remotes.values()) {
      if (!r.got) continue;
      const age = Math.min(0.3, (now - r.t) / 1000);
      _v.copy(r.tp).addScaledVector(r.vel, age);
      if (r.pos.distanceToSquared(_v) > 900) r.pos.copy(_v); else r.pos.lerp(_v, k);
      r.q.slerp(r.tq, k);
      for (const key in r.tpose) {
        const t = r.tpose[key]; if (key === 'side') { r.pose.side = t; continue; }
        r.pose[key] = (r.pose[key] || 0) + (t - (r.pose[key] || 0)) * kp;
      }
      for (const key in r.pose) if (key !== 'side' && !(key in r.tpose)) { r.pose[key] *= (1 - kp); if (Math.abs(r.pose[key]) < 0.003) r.pose[key] = 0; }
      r.model.update(r.st, dt, r.pose);
      const d = cam2 ? Math.min(r.pos.distanceTo(cam), r.pos.distanceTo(cam2)) : r.pos.distanceTo(cam);
      r.tag.position.set(r.pos.x, r.pos.y + 2.1, r.pos.z);
      const sc = Math.max(1, Math.min(14, d * 0.07));
      r.tag.scale.set(2.4 * sc, 0.6 * sc, 1);
      r.tag.visible = d < 400;
      r.model.root.visible = d < 300;
    }
    // ランキング(4回/秒)
    boardAcc += dt;
    if (boardAcc > 0.25 && cb.onBoard) {
      boardAcc = 0;
      const rows = [{ id: myId, me: true, name: myName, u: L.u, score: L.score, color: colorOf(myId || 'me') }];
      if (L2) rows.push({ id: myId + '-2', me: false, mine2: true, name: L2.name || myName + ' 2P', u: L2.u, score: L2.score, color: colorOf(myId + '-2') });
      for (const r of remotes.values()) if (r.got) rows.push({ id: r.id, me: false, name: r.name, u: r.u, score: r.score, color: r.color });
      rows.sort((a, b) => b.u - a.u);
      cb.onBoard(rows);
    }
  }

  return {
    init(o) { cb = o; },
    host, join, leave, announceSeed, say, update, send, ids, info,
    get active() { return active; }, get isHost() { return isHost; }, get room() { return room; },
    get count() { return remotes.size; }, get myId() { return myId; }, get myName() { return myName; }, colorOf,
  };
})();
