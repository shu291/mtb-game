// 学校・会社のWi-Fiでもオンラインを通すための「中継サーバー(TURN)」の設定。
// Metered の無料プラン(カード登録なし)。月の上限を超えると中継が止まるだけで、請求は来ない。
// 443番ポートのTCP(turns)は、学校のフィルタでも通りやすい。直通できる人はこれを使わない。
// ※このファイルは公開される。鍵を取り替えたいときは Metered の画面で作り直してここへ貼る。
window.MTB_ICE = [
  { urls: 'turn:global.relay.metered.ca:80', username: 'f86e7dc482a01465e1b3f7d1', credential: 'oTIiV2vEcJ17ri+P' },
  { urls: 'turn:global.relay.metered.ca:80?transport=tcp', username: 'f86e7dc482a01465e1b3f7d1', credential: 'oTIiV2vEcJ17ri+P' },
  { urls: 'turn:global.relay.metered.ca:443', username: 'f86e7dc482a01465e1b3f7d1', credential: 'oTIiV2vEcJ17ri+P' },
  { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: 'f86e7dc482a01465e1b3f7d1', credential: 'oTIiV2vEcJ17ri+P' },
];
