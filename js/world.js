'use strict';
/* =====================================================================
   World : 無限にランダム生成される地形
   - 高さは「どこでも計算できる関数 height(x,z)」で決まる（物理と描画で同じ式を使う）
   - 進行方向は -z 。 u = -z を「進んだ距離」として扱う
   - 地面はチャンク(32m四方)に分けて、近くのものだけメッシュ化する
   ===================================================================== */
const World = (function () {
  const CS = 32;                       // チャンク1辺(m)
  const LOD_N = [48, 16, 8];           // 近い→遠い の分割数
  const perm = new Uint8Array(512);
  const GXT = [0.7071, -0.7071, 0.7071, -0.7071, 1, -1, 0, 0];
  const GYT = [0.7071, 0.7071, -0.7071, -0.7071, 0, 0, 1, -1];
  const ph = [0, 0, 0, 0];
  let seed = 1, hs = 1, mode = 'trail';
  let scene = null;
  const chunks = new Map();
  let radius = 5;
  const shared = {};                   // 共有ジオメトリ/マテリアル

  /* ---------- 乱数・ノイズ ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(a, b, salt) {
    let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(salt | 0, 1274126177) + Math.imul(hs, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967296;
  }
  function noise(x, y) {
    const X = Math.floor(x), Y = Math.floor(y);
    const xf = x - X, yf = y - Y;
    const xi = X & 255, yi = Y & 255;
    const a = perm[xi] + yi, b = perm[xi + 1] + yi;
    const h00 = perm[a] & 7, h01 = perm[a + 1] & 7, h10 = perm[b] & 7, h11 = perm[b + 1] & 7;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const n00 = GXT[h00] * xf + GYT[h00] * yf;
    const n10 = GXT[h10] * (xf - 1) + GYT[h10] * yf;
    const n01 = GXT[h01] * xf + GYT[h01] * (yf - 1);
    const n11 = GXT[h11] * (xf - 1) + GYT[h11] * (yf - 1);
    const x1 = n00 + u * (n10 - n00), x2 = n01 + u * (n11 - n01);
    return (x1 + v * (x2 - x1)) * 1.4;
  }
  function sstep(a, b, x) {
    let t = (x - a) / (b - a);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }

  function setSeed(s) {
    featCache.clear();
    seed = s >>> 0; hs = (seed * 2654435761) >>> 0;
    const r = mulberry32(seed);
    const p = []; for (let i = 0; i < 256; i++) p.push(i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    for (let i = 0; i < 4; i++) ph[i] = r() * 6.2832;
  }

  /* ---------- 山道(トレイル)の中心線 ---------- */
  function pathX(u) {
    if (mode === 'indoor') return 0;
    if (mode === 'park') return sstep(0, 140, u) * (26 * Math.sin(u * 0.0075 + ph[0]) + 10 * Math.sin(u * 0.019 + ph[1]) + 3 * Math.sin(u * 0.05 + ph[2]));
    const env = sstep(0, 160, u);       // スタート付近はまっすぐ
    return env * (42 * Math.sin(u * 0.0048 + ph[0]) + 18 * Math.sin(u * 0.0117 + ph[1]) +
      7 * Math.sin(u * 0.029 + ph[2]) + 3 * Math.sin(u * 0.071 + ph[3]));
  }
  function pathSlope(u) { return (pathX(u + 0.5) - pathX(u - 0.5)); }          // dx/du
  function pathCurv(u) { return pathX(u + 1.5) - 2 * pathX(u) + pathX(u - 1.5); } // ≒ d²x/du² * 2.25

  /* ---------- ジャンプ台・うねり ---------- */
  const FSEG = 70;
  // 仕掛けの区間にきつい曲がり(壁ができる所)があれば、その仕掛けは丸ごと置かない。
  // 一部だけ消すと段差ができるし、道だけ凹んで壁が高く見えて走れなくなる。区間ごとに決めるので途中で形は変わらない
  const featCache = new Map();
  function featOK(k) {
    if (mode !== 'trail' && mode !== 'steep') return true;
    const key = mode + ':' + k;
    let v = featCache.get(key);
    if (v === undefined) {
      const u0 = k * FSEG + 8 + hash(k, 1, 11) * 16;
      v = true;
      for (let i = 0; i <= 8; i++) {
        const uu = u0 - 4 + i * 7;
        const kk = Math.abs(pathX(uu + 6) - 2 * pathX(uu) + pathX(uu - 6)) / 0.32;
        if (kk > 0.25) { v = false; break; }
      }
      featCache.set(key, v);
    }
    return v;
  }
  function feature(k, u, x, ad) {
    if (!featOK(k)) return 0;
    // k番目の区間に置く仕掛け。区間の頭から 20〜40m 先が開始点
    // 仕掛けは最大 u0+46m まで続く。区間(70m)をはみ出すと境目で段差ができるので 8〜24m に収める
    const u0 = k * FSEG + 8 + hash(k, 1, 11) * 16;
    const t = u - u0;
    if (t < -1 || t > 46) return 0;
    const r = hash(k, 2, 12);
    if (r < 0.28) {                     // キッカー(ジャンプ台) + 下り
      const m = 1 - sstep(2.6, 4.0, ad);
      const big = hash(k, 3, 13) > 0.78;
      const L = big ? 9 : 7, H = big ? 2.3 : 1.5;
      let h = 0;
      if (t >= 0 && t < L) h = H * Math.pow(t / L, 1.7);
      else if (t >= L && t < L + 1.4) h = H * (1 - sstep(0, 1, (t - L) / 1.4));
      const D = big ? 2.4 : 1.25, tt = t - L;
      if (tt > 0 && tt < 36) { const s = Math.sin(Math.PI * tt / 36); h -= D * s * s; }
      return h * m;
    } else if (r < 0.44) {              // 連続うねり(ローラー)
      const m = 1 - sstep(3.0, 4.6, ad);
      if (t < 0 || t > 24) return 0;
      const s = Math.sin(Math.PI * t / 6);
      return 0.65 * s * s * m;
    } else if (r < 0.56) {              // ガレ場(ごつごつ)
      const m = 1 - sstep(3.5, 5.5, ad);
      const w = sstep(0, 3, t) * (1 - sstep(22, 27, t));
      return w * m * (0.42 * noise(x * 0.42 + 3.3, u * 0.42) + 0.07);
    } else if (r < 0.80) {              // ドロップオフ: 木の台(デッキ)から2.7m飛び降りる
      return dropH(t, ad, k);
    }
    return 0;
  }
  // ドロップオフの形: ゆるい上り(5m) → 平らな木のデッキ(6m) → 垂直に近い段差(1.4m) → 着地の下りが元の高さへ戻る(26m)
  function dropH(t, ad, k) {
    const m = 1 - sstep(2.8, 4.0, ad);
    const deckH = 0.7 + 0.4 * hash(k, 4, 14), drop = 1.7 + 0.6 * hash(k, 5, 15);
    let h;
    if (t < 0) h = 0;
    else if (t < 5) h = deckH * sstep(0, 5, t);
    else if (t < 11) h = deckH;
    else if (t < 12.4) h = deckH - (deckH + drop) * sstep(11, 12.4, t);
    else if (t < 38.4) h = -drop * (0.5 * (1 + Math.cos(Math.PI * (t - 12.4) / 26)));
    else h = 0;
    return h * m;
  }
  // ドロップオフの木の板で描く範囲(デッキと段差の面)
  function dropWood(x, u) {
    if (mode !== 'trail' && mode !== 'steep') return 0;
    const k = Math.floor(u / FSEG);
    if (k < 1) return 0;
    const u0 = k * FSEG + 8 + hash(k, 1, 11) * 16, t = u - u0;
    if (t < 1 || t > 13.5 || hash(k, 2, 12) < 0.56 || hash(k, 2, 12) >= 0.80) return 0;
    const ad = Math.abs(x - pathX(u));
    if (!featOK(k)) return 0;
    return (1 - sstep(2.8, 3.8, ad)) * sstep(1, 3, t) * (1 - sstep(12.6, 13.4, t));
  }


  /* ---------- コーナーの壁: 土のバンク → 木のバーム → ウォールライド(急で高い木の壁) ----------
     曲がりの外側にできる。種類は道に沿ってゆっくり変わる(woodness/wallness が連続で変わるので境目で段差ができない)。
     height() と、色・木・岩の置き場所の判定が同じ式を使う */
  function bermParams(u, outside, steep) {
    const sel = noise(u * 0.011 + 77.7, 5.5);
    const wood = sstep(-0.12, 0.08, sel);                       // 木の壁になる度合い
    const wall = sstep(0.22, 0.42, sel) * sstep(0.5, 0.8, outside);   // ウォールライド(きつい曲がりだけ)
    const sc = steep ? 1.2 : 1;
    const H = (1.5 + 0.6 * wood + 0.6 * wall) * sc;              // 土1.5 → 木2.1 → ウォール2.7(登れる傾きに抑える)
    const a0 = 2.4 - 0.2 * wall, a1 = 7.0 - 0.6 * wood - 1.0 * wall;   // 立ち上がりの始まりと終わり(壁ほど短く急)
    const lip = a1 + 0.6 + 0.6 * (1 - wood);                     // 壁の天端(平ら)の終わり
    const back = 2.0 - 1.0 * wood;                               // 裏側の落ち込みの幅(木は垂直に近い)
    return { wood, wall, H, a0, a1, lip, back };
  }
  function bermShape(ad, outside, prm) {
    return prm.H * outside * sstep(prm.a0, prm.a1, ad) * (1 - sstep(prm.lip, prm.lip + prm.back, ad));
  }
  // 木の板で描く範囲(0〜1): 木の壁の表面だけ
  function bermWood(x, u) {
    if (mode !== 'trail' && mode !== 'steep') return 0;
    const px = pathX(u), dx = x - px, ad = dx < 0 ? -dx : dx;
    if (ad > 9.5) return 0;
    let kn = (pathX(u + 6) - 2 * px + pathX(u - 6)) / 0.32; kn = kn > 1 ? 1 : kn < -1 ? -1 : kn;
    const outside = dx < 0 ? kn : -kn;
    if (outside < 0.05) return 0;
    const prm = bermParams(u, outside, mode === 'steep');
    return prm.wood * sstep(0.05, 0.22, outside) * sstep(prm.a0 - 0.9, prm.a0 + 0.2, ad) * (1 - sstep(prm.lip + prm.back + 0.4, prm.lip + prm.back + 1.6, ad));
  }

  /* ---------- 高さ ---------- */

  /* ---------- パーク(ジャンプ台だらけの練習場) ----------
     広い土の道に、96mごとに「ジャンプ列 / パンプ(うねり) / U字の壁 / ギャップ / ステップアップ」を並べる */
  const PSEG = 96, PSTART = 30;
  // テーブルトップジャンプ1つ: 踏切(L) → 平らな天板(T) → 着地の下り(Ld)
  function tableJump(t, L, H, T, Ld) {
    if (t < 0) return 0;
    if (t < L) return H * Math.pow(t / L, 1.6);
    if (t < L + T) return H;
    if (t < L + T + Ld) return H * 0.5 * (1 + Math.cos(Math.PI * (t - L - T) / Ld));
    return 0;
  }
  function parkFeature(k, t, ad) {
    let r = hash(k, 5, 21);
    const w = 1 - sstep(5.5, 8.5, ad);
    if (t < 0 || t > 90) return 0;
    if (mode === 'indoor') {                         // 室内: 種類の割合を変えて、ファンボックスを足す
      if (r >= 0.82) {                               // ファンボックス2つ(ランプ→平らな天板→ランプ)
        const wb = 1 - sstep(4.2, 6.2, ad);
        return (tableJump(t - 6, 5.5, 1.3, 7, 5.5) + tableJump(t - 44, 6.5, 1.7, 9, 6.5)) * wb;
      }
      r = r / 0.82 * 0.9;
    }
    if (r < 0.30) {                                   // ジャンプ列(だんだん大きくなる3連)
      const sz = 1.4 + hash(k, 6, 22) * 0.5;
      let h = 0, c = 0;
      for (let i = 0; i < 3; i++) {
        const H = sz * (1 + i * 0.4), L = 5.2 + i * 1.0, T = 4 + i * 1.5, Ld = 9 + i * 2.5;
        h += tableJump(t - c, L, H, T, Ld);
        c += L + T + Ld + 6;
      }
      return h * w;
    } else if (r < 0.50) {                            // パンプ(うねり8つ)
      const a = 0.45 + hash(k, 7, 23) * 0.35;
      if (t < 4 || t > 4 + 56) return 0;
      const s = Math.sin(Math.PI * (t - 4) / 7);
      return a * s * s * w * Math.min(1, (t - 4) / 7) * Math.min(1, (4 + 56 - t) / 7);
    } else if (r < 0.68) {                            // U字の壁(クォーターパイプが両側に)
      const R = 3.0, win = sstep(0, 8, t) * (1 - sstep(44, 52, t));
      const s = Math.min(0.97, Math.max(0, (ad - 5.0) / R));
      const wall = R * (1 - Math.sqrt(1 - s * s));
      return wall * win * (1 - sstep(9, 11, ad));
    } else if (r < 0.84) {                            // 大きなギャップ(穴を飛び越す)
      const H = 1.7 + hash(k, 8, 24) * 0.6, L = 8, G = 5.5 + hash(k, 9, 25) * 2.5, Ld = 13;
      let h = t < L ? H * Math.pow(t / L, 1.7) : H * (1 - sstep(0, 1.2, t - L));
      if (t > L && t < L + G) { const q = Math.sin(Math.PI * (t - L) / G); h -= 0.9 * q * q; }
      const s = t - (L + G - 0.5);
      if (s > 0 && s < Ld) h += 0.4 * H * 0.5 * (1 + Math.cos(Math.PI * s / Ld)) * sstep(0, 3, s);
      return h * w;
    }
    // ダブル→ステップアップ
    const H1 = 1.4, H2 = 2.6;
    let h = tableJump(t - 4, 5, H1, 0.5, 6);
    h += tableJump(t - 30, 7.5, H2, 5, 14);
    return h * w;
  }

  /* ---------- 室内パーク(体育館): まっすぐな広間。壁と天井つき ---------- */
  const IN_HALF = 12, IN_SLOPE = 0.06, IN_CEIL = 12;
  function indoorHeight(x, z) {
    const u = -z, ad = x < 0 ? -x : x;
    let h = -IN_SLOPE * u + 0.012 * noise(x * 0.6 + 4, u * 0.6 + 2);
    h += 16 * sstep(IN_HALF, IN_HALF + 1.6, ad);                                   // 壁(天井より高く)
    const k = Math.floor((u - PSTART) / PSEG);
    if (k >= 0 && ad < IN_HALF) h += parkFeature(k, u - PSTART - k * PSEG, ad);
    return h;
  }
  function parkHeight(x, z) {
    const u = -z, px = pathX(u);
    const dx = x - px, ad = dx < 0 ? -dx : dx;
    const off = sstep(9, 13, ad);
    const xs = px + dx * off;
    let h = -0.08 * u;                                                              // 山に近い下り坂
    h += 4 * noise(xs * 0.0045 + 11.3, u * 0.0045) + 1.4 * noise(xs * 0.014 + 3.1, u * 0.014 + 7.7);
    h += off * (1.4 * noise(x * 0.03 + 5, u * 0.03 + 9) + 0.12 * noise(x * 0.3 + 5.5, u * 0.3 + 1.3));
    h += (1 - off) * 0.025 * noise(x * 0.5 + 8.1, u * 0.5 + 2.2);                   // 道の上はほぼ平ら
    if (ad < 11) {                                                                  // カーブのバンク(壁)
      let kn = pathCurv(u) / 0.045; kn = kn > 1 ? 1 : kn < -1 ? -1 : kn;
      const outside = dx < 0 ? kn : -kn;
      if (outside > 0) { const q = (ad - 5.0) / 1.9; h += 1.6 * outside * Math.exp(-q * q) * (1 - sstep(7, 10, ad)); }
    }
    const k = Math.floor((u - PSTART) / PSEG);
    if (k >= 0 && ad < 12) h += parkFeature(k, u - PSTART - k * PSEG, ad);
    return h;
  }
  // 壁(バンク)の範囲かどうか: 木や岩を置かないために使う(曲がりの外側で、道から8m以内)
  function onBerm(wx, u) {
    if (mode === 'park' || mode === 'indoor') return false;
    const px = pathX(u), dx = wx - px;
    if (Math.abs(dx) > 11) return false;
    let kn = (pathX(u + 6) - 2 * px + pathX(u - 6)) / 0.32; kn = kn > 1 ? 1 : kn < -1 ? -1 : kn;
    return (dx < 0 ? kn : -kn) > 0.1;
  }
  function height(x, z) {
    if (mode === 'indoor') return indoorHeight(x, z);
    if (mode === 'park') return parkHeight(x, z);
    const u = -z;
    const px = pathX(u);
    const dx = x - px, ad = dx < 0 ? -dx : dx;
    const off = sstep(2.4, 7.5, ad);                 // 0=トレイル上 1=道の外
    const xs = px + dx * off;                        // 大きな起伏は道に沿って(横傾きを抑える)
    const steep = mode === 'steep';                  // ダウンヒル: 山道をさらに急な斜面にする
    const slopeK = steep ? -0.22 : -0.09, hillK = steep ? 11 : 7;
    const baseAt = xx => slopeK * u + hillK * noise(xx * 0.0045 + 11.3, u * 0.0045) + 2 * noise(xx * 0.014 + 3.1, u * 0.014 + 7.7) + 0.7 * noise(xx * 0.045 + 9.2, u * 0.045 + 2.2);
    let h = baseAt(xs);                               // 全体にやや急な下り坂(スピードが乗りやすい)
    const rough = 0.2 + 0.8 * off;
    // コーナーのバンク(外側の走れる壁): 道の高さ(href)から、外側へなだらかに(木のバーム・ウォールライドほど急に)立ち上がる。
    // もとの地形のくぼみ・起伏は壁の範囲では置き換えるので、道から壁へ段差なくつながる。
    // 曲がりのきつさを広めに(前後6m)測るので、壁はコーナー全体に沿って長く続く
    let bw = 0;
    if (ad < 12) {
      let kn = (pathX(u + 6) - 2 * px + pathX(u - 6)) / 0.32; kn = kn > 1 ? 1 : kn < -1 ? -1 : kn;
      const outside = dx < 0 ? kn : -kn;               // 曲がりの外側だけ
      if (outside > 0.05) {
        const prm = bermParams(u, outside, steep);
        const w = Math.min(1, outside * 3) * sstep(1.2, 2.6, ad) * (1 - sstep(prm.lip + prm.back, prm.lip + prm.back + 1.6, ad));
        bw = w;
        h += w * ((baseAt(px) + bermShape(ad, outside, prm)) - h);
      }
    }
    h += (1 - bw) * rough * (0.2 * noise(x * 0.17 + 5.5, u * 0.17 + 1.3) + 0.07 * noise(x * 0.41 + 1.1, u * 0.41 + 8.8));   // 壁の表面は凸凹させない
    const k = Math.floor(u / FSEG);
    if (k >= 1 && ad < 7) h += feature(k, u, x, ad);
    return h;
  }
  function normal(x, z, out) {
    const e = 0.2;
    const hx = height(x + e, z) - height(x - e, z);
    const hz = height(x, z + e) - height(x, z - e);
    const nx = -hx / (2 * e), nz = -hz / (2 * e);
    const inv = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
    out.set(nx * inv, inv, nz * inv);
    return out;
  }
  function trailOff(ad) { return mode === 'indoor' ? sstep(IN_HALF, IN_HALF + 1.5, ad) : mode === 'park' ? sstep(9, 13, ad) : sstep(2.4, 7.5, ad); }
  function offTrail(x, z) { return trailOff(Math.abs(x - pathX(-z))); }
  function biome(x, u) { return noise(x * 0.004 + 30, u * 0.004 + 40); }

  /* ---------- 地面メッシュ ---------- */
  function terrainColor(x, u, ny, off, out, ex, ax) {
    if (mode === 'indoor') {                         // コンクリートの床・木のランプ・レンガの壁
      const v = noise(x * 0.5, u * 0.5) * 0.04, j = ((Math.abs(x * 0.25) % 1) < 0.03 || (Math.abs(u * 0.125) % 1) < 0.02) ? -0.05 : 0;
      if (ex > 3.2 + 8 * 0 && ax > IN_HALF) { const br = ((Math.floor(u / 1.2) + Math.floor(ex / 0.6)) & 1) ? 0.04 : 0; out[0] = 0.46 + br + v; out[1] = 0.30 + br + v; out[2] = 0.25 + br; return; }
      if (Math.abs(ex) > 0.04 && ax <= IN_HALF) { const pl = (Math.floor(u / 1.2) & 1) ? 0.03 : 0; out[0] = 0.62 + pl + v; out[1] = 0.44 + pl + v; out[2] = 0.26 + pl; return; }
      out[0] = 0.40 + v + j; out[1] = 0.41 + v + j; out[2] = 0.44 + v + j; return;
    }
    const bio = biome(x, u);
    const v = noise(x * 0.09 + 1, u * 0.09 + 2) * 0.5 + noise(x * 0.5, u * 0.5) * 0.5;
    const dry = sstep(-0.35, 0.55, -bio);
    let r = 0.20 + 0.30 * dry + 0.04 * v, g = 0.42 + 0.07 * dry + 0.05 * v, b = 0.13 + 0.07 * dry + 0.02 * v;
    const dirt = 1 - off;                            // トレイル
    const dv = 0.04 * v;
    if (mode === 'park') { r += (0.66 + dv - r) * dirt; g += (0.47 + dv - g) * dirt; b += (0.30 + dv - b) * dirt; }
    else { r += (0.50 + dv - r) * dirt; g += (0.36 + dv - g) * dirt; b += (0.24 + dv - b) * dirt; }
    const rock = sstep(0.16, 0.38, 1 - ny);
    const rv = 0.9 + 0.2 * v;
    r += (0.47 * rv - r) * rock; g += (0.44 * rv - g) * rock; b += (0.41 * rv - b) * rock;
    out[0] = r; out[1] = g; out[2] = b;
  }

  function buildTerrain(cx, cz, lod) {
    const n = LOD_N[lod], step = CS / n, m = n + 3;
    const pos = new Float32Array(m * m * 3), nor = new Float32Array(m * m * 3), col = new Float32Array(m * m * 3), wood = new Float32Array(m * m);
    const c3 = [0, 0, 0];
    let p = 0;
    for (let j = -1; j <= n + 1; j++) {
      for (let i = -1; i <= n + 1; i++) {
        const ci = i < 0 ? 0 : i > n ? n : i, cj = j < 0 ? 0 : j > n ? n : j;
        const lx = ci * step, lz = cj * step;
        const wx = cx * CS + lx, wz = cz * CS + lz;
        const h = height(wx, wz);
        const e = 0.3;
        const nx = -(height(wx + e, wz) - h) / e, nz = -(height(wx, wz + e) - h) / e;
        const inv = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
        const skirt = (i < 0 || i > n || j < 0 || j > n);
        pos[p] = lx; pos[p + 1] = h - (skirt ? 4 : 0); pos[p + 2] = lz;
        nor[p] = nx * inv; nor[p + 1] = inv; nor[p + 2] = nz * inv;
        const u = -wz;
        terrainColor(wx, u, inv, trailOff(Math.abs(wx - pathX(u))), c3, h + IN_SLOPE * u, Math.abs(wx));
        col[p] = c3[0]; col[p + 1] = c3[1]; col[p + 2] = c3[2];
        wood[p / 3] = Math.max(bermWood(wx, u), dropWood(wx, u));
        p += 3;
      }
    }
    const idx = new Uint32Array((m - 1) * (m - 1) * 6);
    let q = 0;
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) {
      const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
      idx[q++] = a; idx[q++] = c; idx[q++] = b;
      idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aWood', new THREE.BufferAttribute(wood, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return g;
  }

  /* ---------- 木と岩 ---------- */
  function mergeColored(parts) {
    const P = [], N = [], C = [];
    for (const { geo, color } of parts) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      const pa = g.attributes.position.array, na = g.attributes.normal.array;
      for (let i = 0; i < pa.length; i++) { P.push(pa[i]); N.push(na[i]); }
      for (let i = 0; i < pa.length / 3; i++) C.push(color[0], color[1], color[2]);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    return out;
  }
  function initShared() {
    if (shared.ready) return;
    const trunkCol = [0.30, 0.20, 0.13];
    const pine = mergeColored([
      { geo: new THREE.CylinderGeometry(0.12, 0.2, 2.4, 6).translate(0, 1.2, 0), color: trunkCol },
      { geo: new THREE.ConeGeometry(1.55, 2.8, 7).translate(0, 3.0, 0), color: [0.10, 0.30, 0.15] },
      { geo: new THREE.ConeGeometry(1.2, 2.4, 7).translate(0, 4.5, 0), color: [0.12, 0.34, 0.17] },
      { geo: new THREE.ConeGeometry(0.8, 2.0, 7).translate(0, 5.8, 0), color: [0.14, 0.38, 0.19] },
    ]);
    const round = mergeColored([
      { geo: new THREE.CylinderGeometry(0.13, 0.22, 2.6, 6).translate(0, 1.3, 0), color: [0.36, 0.28, 0.2] },
      { geo: new THREE.IcosahedronGeometry(1.7, 0).translate(0, 3.6, 0), color: [0.30, 0.50, 0.16] },
      { geo: new THREE.IcosahedronGeometry(1.2, 0).translate(0.9, 3.0, 0.4), color: [0.36, 0.55, 0.18] },
    ]);
    const rg = new THREE.IcosahedronGeometry(1, 0);
    const rp = rg.attributes.position, rr = mulberry32(7);
    const jit = {};
    for (let i = 0; i < rp.count; i++) {              // 頂点を揺らして岩っぽく(同じ座標は同じ揺れ)
      const k = rp.getX(i).toFixed(3) + rp.getY(i).toFixed(3) + rp.getZ(i).toFixed(3);
      if (!jit[k]) jit[k] = 0.78 + rr() * 0.42;
      const s = jit[k]; rp.setXYZ(i, rp.getX(i) * s, rp.getY(i) * s * 0.8, rp.getZ(i) * s);
    }
    const rgFlat = rg.index ? rg.toNonIndexed() : rg; rgFlat.computeVertexNormals();   // 面ごとに法線 = ゴツゴツした見た目
    shared.pine = pine; shared.round = round; shared.rock = rgFlat;
    shared.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // 木の質感: 樹皮・広葉樹の葉・マツの葉の写真を、木の中の座標で貼る。頂点色の比(幹=赤っぽい/広葉樹=黄緑/マツ=濃い緑)で振り分け、
    // 色は頂点色のまま「写真の明るさのムラ」だけを掛ける。画像が読めなければ従来の単色
    {
      const tu = { tBark: { value: null }, tBroad: { value: null }, tPine: { value: null },
        aBark: { value: new THREE.Vector3(1, 1, 1) }, aBroad: { value: new THREE.Vector3(1, 1, 1) }, aPine: { value: new THREE.Vector3(1, 1, 1) }, uOn: { value: 0 } };
      let n = 0;
      const load = (name, key, avgKey) => {
        const im = new Image();
        im.onload = () => {
          const cv = document.createElement('canvas'); cv.width = cv.height = 16;
          const cx = cv.getContext('2d'); cx.drawImage(im, 0, 0, 16, 16);
          const d = cx.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0;
          for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
          const m = d.length / 4 * 255; tu[avgKey].value.set(r / m, g / m, b / m);
          const tex = new THREE.Texture(im); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4; tex.needsUpdate = true;
          tu[key].value = tex; if (++n === 3) tu.uOn.value = 1;
        };
        im.src = 'img/' + name + '.jpg';
      };
      load('bark', 'tBark', 'aBark'); load('leaf-broad', 'tBroad', 'aBroad'); load('leaf-pine', 'tPine', 'aPine');
      shared.mat.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, tu);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLP;\nvarying vec3 vLN;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position;\nvLN = normal;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
varying vec3 vLP;
varying vec3 vLN;
uniform sampler2D tBark, tBroad, tPine;
uniform vec3 aBark, aBroad, aPine;
uniform float uOn;`)
          .replace('#include <color_fragment>', `#include <color_fragment>
if (uOn > 0.5) {
  float rg = vColor.r / max(vColor.g, 0.001);
  float wTrunk = smoothstep(0.85, 1.05, rg);                   // 幹(茶色)
  float wBroad = (1.0 - wTrunk) * smoothstep(0.42, 0.52, rg);  // 広葉樹(黄緑)
  vec3 tw = pow(abs(normalize(vLN)), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);   // 3方向から貼って、面の向きによる引き伸ばしをなくす
  vec2 uvX = vLP.zy, uvY = vLP.xz, uvZ = vLP.xy;
  vec3 dB = texture2D(tBark, vec2(vLP.x + vLP.z * 0.7, vLP.y * 0.9) * vec2(1.6, 0.55)).rgb / aBark;
  vec3 dL = (texture2D(tBroad, uvX * 0.55).rgb * tw.x + texture2D(tBroad, uvY * 0.55).rgb * tw.y + texture2D(tBroad, uvZ * 0.55).rgb * tw.z) / aBroad;
  vec3 dP = (texture2D(tPine, uvX * 0.7).rgb * tw.x + texture2D(tPine, uvY * 0.7).rgb * tw.y + texture2D(tPine, uvZ * 0.7).rgb * tw.z) / aPine;
  vec3 dt = mix(mix(dP, dL, wBroad), dB, wTrunk);
  float k = 1.0 - smoothstep(60.0, 170.0, length(vLP));
  diffuseColor.rgb *= mix(vec3(1.0), dt, 0.8);
}`);
      };
    }
    shared.terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // 地面の質感: AI生成の写真テクスチャ(土・草・ガレ場)を世界座標で敷く。色味はゲーム側の頂点色のまま、
    // 「写真の明るさのムラ(平均で割ったもの)」だけを掛けるので、朝・夕方の光や道/草の塗り分けはそのまま効く。
    // 草と土は頂点色の緑っぽさ、ガレ場は斜面のきつさで混ぜる。2つの大きさを重ねて繰り返し模様を目立たなくし、遠くは弱める。
    // 画像が読めなかったら(uTexOn=0)従来のノイズだけで描く
    const texU = { tDirt: { value: null }, tGrass: { value: null }, tGravel: { value: null },
      aDirt: { value: new THREE.Vector3(1, 1, 1) }, aGrass: { value: new THREE.Vector3(1, 1, 1) }, aGravel: { value: new THREE.Vector3(1, 1, 1) }, uTexOn: { value: 0 } };
    {
      let loaded = 0;
      const load = (name, key, avgKey) => {
        const im = new Image();
        im.onload = () => {
          const cv = document.createElement('canvas'); cv.width = cv.height = 16;
          const cx = cv.getContext('2d'); cx.drawImage(im, 0, 0, 16, 16);
          const d = cx.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0;
          for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
          const n = d.length / 4 * 255; texU[avgKey].value.set(r / n, g / n, b / n);
          const tex = new THREE.Texture(im); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4; tex.needsUpdate = true;
          texU[key].value = tex;
          if (++loaded === 3) texU.uTexOn.value = 1;
        };
        im.src = 'img/' + name + '.jpg';
      };
      load('dirt', 'tDirt', 'aDirt'); load('grass', 'tGrass', 'aGrass'); load('gravel', 'tGravel', 'aGravel');
    }
    shared.terrainMat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, texU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying float vNy;\nattribute float aWood;\nvarying float vWood;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvNy = normal.y;\nvWood = aWood;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWP;
varying float vNy;
varying float vWood;
uniform sampler2D tDirt, tGrass, tGravel;
uniform vec3 aDirt, aGrass, aGravel;
uniform float uTexOn;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 detail(sampler2D t, vec3 avg, vec2 q){
  vec3 a = texture2D(t, q * 0.24).rgb / avg;                 // 約4mで1周(近くの細かさ)
  vec3 b = texture2D(t, q * 0.037 + 0.37).rgb / avg;         // 約27mで1周(繰り返しを目立たなくする)
  return a * mix(vec3(1.0), b, 0.55);
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 q = vWP.xz;
  float dist = length(vWP - cameraPosition);
  float near = 1.0 - smoothstep(8.0, 55.0, dist);
  float coarse = vn(q * 0.35) * 0.55 + vn(q * 1.3) * 0.45;
  float m = 0.84 + 0.32 * coarse;
  if (uTexOn > 0.5) {
    float wG = smoothstep(-0.01, 0.07, vColor.g - vColor.r);
    float wR = smoothstep(0.88, 0.72, vNy);
    vec3 dt = mix(detail(tDirt, aDirt, q), detail(tGrass, aGrass, q), wG);
    dt = mix(dt, detail(tGravel, aGravel, q), wR);
    float k = 1.0 - smoothstep(30.0, 140.0, dist);          // 遠くは模様を弱めてチラつきを防ぐ
    diffuseColor.rgb *= m * mix(vec3(1.0), dt, 0.9 * k);
  } else {
    float fine = vn(q * 5.0) * 0.5 + vn(q * 17.0) * 0.5;
    m += (fine - 0.5) * 0.26 * near;
    float peb = step(0.9, vn(q * 23.0)) * near;
    diffuseColor.rgb = diffuseColor.rgb * m + peb * vec3(0.16, 0.15, 0.14);
  }
  if (vWood > 0.02) {                                       // 木の板(ウォールライド・木のバーム・ドロップオフ)
    float up = smoothstep(0.55, 0.8, vNy);                  // 上向きの面=板は進行方向に並ぶ / 壁の面=板は横に並ぶ
    vec2 pc = mix(vec2(vWP.y * 3.4, vWP.x * 0.6 + vWP.z * 0.9), vec2(vWP.x * 3.0, vWP.z * 0.5), up);
    float board = floor(pc.x);
    float f = fract(pc.x);
    float seam = smoothstep(0.0, 0.07, f) * smoothstep(1.0, 0.93, f);
    float seg = floor(pc.y / (1.4 + 1.2 * h21(vec2(board, 3.0))));
    float tone = 0.78 + 0.4 * h21(vec2(board, seg));
    float grain = vn(vec2(pc.x * 1.7, pc.y * 5.0)) * 0.6 + vn(vec2(pc.x * 0.6 + 3.0, pc.y * 1.6)) * 0.4;   // 板の長さ方向に流れる木目(細かすぎると遠くでチラつく)
    vec3 wc = vec3(0.60, 0.40, 0.21) * tone * (0.78 + 0.4 * grain) * (0.5 + 0.5 * seam);
    diffuseColor.rgb = mix(diffuseColor.rgb, wc, smoothstep(0.15, 0.6, vWood));
  }
}`);
    };
    shared.rockMat = new THREE.MeshLambertMaterial({ color: 0x8c8884 });
    shared.ready = true;
  }

  function buildProps(cx, cz) {
    if (mode === 'indoor') return { group: new THREE.Group(), obs: [] };
    const rnd = mulberry32(Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ hs);
    const obs = [];
    const pines = [], rounds = [], rocks = [];
    for (let a = 0; a < 90; a++) {
      const lx = rnd() * CS, lz = rnd() * CS, wx = cx * CS + lx, wz = cz * CS + lz;
      const u = -wz;
      const ad = Math.abs(wx - pathX(u));
      const bio = biome(wx, u);
      const forest = 0.12 + 0.88 * sstep(-0.25, 0.4, bio);
      const roll = rnd();
      const clear = mode === 'park' ? sstep(12, 19, ad) : sstep(5.5, 11, ad);
      if (onBerm(wx, u)) continue;
      if (roll > 0.45 * forest * clear + 0.03 * clear) continue;
      const h = height(wx, wz);
      const nrm = normal(wx, wz, new THREE.Vector3());
      if (nrm.y < 0.75) continue;
      const s = 0.8 + rnd() * 0.9;
      const isRound = bio < 0.1 ? rnd() < 0.7 : rnd() < 0.25;
      (isRound ? rounds : pines).push({ x: lx, y: h - 0.15, z: lz, s, ry: rnd() * 6.28, tint: 0.85 + rnd() * 0.3 });
      obs.push({ x: wx, z: wz, r: 0.26 * s, top: h + 20, type: 'tree' });
    }
    for (let a = 0; a < 26; a++) {
      const lx = rnd() * CS, lz = rnd() * CS, wx = cx * CS + lx, wz = cz * CS + lz;
      const u = -wz, ad = Math.abs(wx - pathX(u));
      const roll = rnd();
      const edge = mode === 'park' ? sstep(11, 17, ad) * 0.6 : sstep(3.6, 7, ad);
      if (onBerm(wx, u)) continue;
      if (roll > (0.16 + 0.2 * (1 - sstep(-0.2, 0.5, biome(wx, u)))) * edge) continue;
      const s = 0.35 + Math.pow(rnd(), 2.2) * 1.5;
      const h = height(wx, wz);
      rocks.push({ x: lx, y: h + s * 0.15, z: lz, s, ry: rnd() * 6.28, sy: 0.7 + rnd() * 0.5, tint: 0.8 + rnd() * 0.3 });
      if (s > 0.55) obs.push({ x: wx, z: wz, r: s * 0.85, top: h + s * 0.95, type: 'rock' });
    }
    const group = new THREE.Group();
    const dummy = new THREE.Object3D(), color = new THREE.Color();
    function inst(geo, mat, list, shadow) {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        dummy.position.set(o.x, o.y, o.z);
        dummy.rotation.set(0, o.ry, 0);
        dummy.scale.set(o.s, o.s * (o.sy || 1), o.s);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        color.setRGB(o.tint, o.tint, o.tint);
        im.setColorAt(i, color);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      im.castShadow = shadow; im.receiveShadow = false;
      group.add(im);
    }
    inst(shared.pine, shared.mat, pines, true);
    inst(shared.round, shared.mat, rounds, true);
    inst(shared.rock, shared.rockMat, rocks, true);
    group.position.set(cx * CS, 0, cz * CS);
    return { group, obs };
  }

  /* ---------- チャンク管理 ---------- */
  function lodFor(d) { return d <= 2.2 ? 0 : d <= 4.2 ? 1 : 2; }
  function makeChunk(cx, cz, lod) {
    const geo = buildTerrain(cx, cz, lod);
    const mesh = new THREE.Mesh(geo, shared.terrainMat);
    mesh.position.set(cx * CS, 0, cz * CS);
    mesh.receiveShadow = true;
    scene.add(mesh);
    const props = buildProps(cx, cz);
    scene.add(props.group);
    const c = { cx, cz, lod, mesh, props: props.group, obs: props.obs };
    chunks.set(cx + ',' + cz, c);
    return c;
  }
  function disposeChunk(c) {
    scene.remove(c.mesh); scene.remove(c.props);
    c.mesh.geometry.dispose();
    c.props.traverse(o => { if (o.isInstancedMesh) o.dispose && o.dispose(); });
    chunks.delete(c.cx + ',' + c.cz);
  }
  let ceiling = null;
  function setupCeiling() {
    if (ceiling) { scene.remove(ceiling); ceiling.geometry.dispose(); ceiling.material.map.dispose(); ceiling.material.dispose(); ceiling = null; }
    if (mode !== 'indoor') return;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d'); g.fillStyle = '#3b3f48'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#e9f0ff'; g.fillRect(8, 52, 112, 24); g.fillStyle = '#2c3038'; g.fillRect(0, 0, 128, 6);
    const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(30, 30);
    ceiling = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    ceiling.rotation.x = Math.PI / 2; ceiling.frustumCulled = false; scene.add(ceiling);
  }
  function init(sc, s, m) {
    scene = sc;
    clear();
    mode = m === 'park' ? 'park' : m === 'indoor' ? 'indoor' : m === 'steep' ? 'steep' : 'trail';
    setupCeiling();
    setSeed(s);
    initShared();
  }
  function clear() {
    for (const c of Array.from(chunks.values())) disposeChunk(c);
  }
  function setRadius(r) { radius = r; }
  // 毎フレーム呼ぶ。budget=このフレームで作る最大チャンク数
  function placeCeiling(px, pz) { if (ceiling) { ceiling.position.set(px, -IN_SLOPE * (-pz) + IN_CEIL, pz); ceiling.material.map.offset.set(px / 8, -pz / 8); } }
  // 毎フレーム呼ぶ。budget=このフレームで作る最大チャンク数。x2,z2 を渡すと2か所(画面分割の2人目)の周りも読み込む
  function update(px, pz, budget, x2, z2) {
    placeCeiling(px, pz);
    const cs = [[Math.floor(px / CS), Math.floor(pz / CS)]];
    if (x2 !== undefined) cs.push([Math.floor(x2 / CS), Math.floor(z2 / CS)]);
    const need = [], seen = new Set();
    const R = radius;
    for (const [pcx, pcz] of cs) for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const d = Math.hypot(dx, dz);
      if (d > R + 0.3) continue;
      const key = (pcx + dx) + ',' + (pcz + dz);
      if (seen.has(key)) { const e = need.find(n => n.key === key); if (d < e.d) e.d = d; continue; }
      seen.add(key); need.push({ cx: pcx + dx, cz: pcz + dz, d, key });
    }
    need.sort((a, b) => a.d - b.d);
    let made = 0;
    for (const nd of need) {
      const want = lodFor(nd.d);
      const c = chunks.get(nd.key);
      if (!c) { if (made >= budget) continue; makeChunk(nd.cx, nd.cz, want); made++; }
      else if (c.lod !== want && made < budget) {      // 距離が変わったので作り直し
        c.mesh.geometry.dispose();
        c.mesh.geometry = buildTerrain(c.cx, c.cz, want);
        c.lod = want; made++;
      }
    }
    for (const c of Array.from(chunks.values())) {
      let near = false;
      for (const [pcx, pcz] of cs) if (Math.hypot(c.cx - pcx, c.cz - pcz) <= R + 1.6) { near = true; break; }
      if (!near) disposeChunk(c);
    }
    return made;
  }
  function loadAround(px, pz, r) {                     // 開始前にまとめて読み込む
    const old = radius; radius = r;
    update(px, pz, 9999);
    radius = old;
  }
  const _o = [];
  function obstaclesNear(x, z) {
    _o.length = 0;
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = chunks.get((cx + dx) + ',' + (cz + dz));
      if (c) for (let i = 0; i < c.obs.length; i++) _o.push(c.obs[i]);
    }
    return _o;
  }

  return {
    CS, init, clear, setSeed, update, placeCeiling, loadAround, setRadius, height, normal, pathX, pathSlope, offTrail,
    obstaclesNear, noise, sstep, get mode() { return mode; }, get seed() { return seed; }, get chunkCount() { return chunks.size; },
  };
})();
