// 学校・会社のWi-Fiでもオンラインを通すための「中継サーバー(TURN)」の設定。空のままでも動く(中継なし)。
// 無料の中継サービス(例: Metered の無料枠 / Cloudflare Calls TURN)に登録すると、ダッシュボードに
// iceServers の例が出る。その配列の中身をここへ貼る。例:
//   window.MTB_ICE = [{ urls: ['turn:xxxx.relay.metered.ca:80', 'turns:xxxx.relay.metered.ca:443?transport=tcp'], username: '...', credential: '...' }];
window.MTB_ICE = [];
