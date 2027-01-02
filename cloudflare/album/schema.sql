-- アイカツのアルバム（LINE連携）の保存先。Cloudflare D1「kadosoba-album」。2027-01-01〜
-- LINE の利用者番号そのものは残さない（users.id は sha256）。名前・アイコン・メールは LINE から受け取らない。
create table if not exists users (
  id text primary key,
  created_at integer not null,
  last_login_at integer not null
);
-- ログインの印。ブラウザのクッキーの値そのものではなく sha256 を残す
create table if not exists sessions (
  token_hash text primary key,
  user_id text not null references users(id) on delete cascade,
  expires_at integer not null
);
create index if not exists sessions_user on sessions(user_id);
create index if not exists sessions_expires on sessions(expires_at);
-- 1人1行。data は {"E1-01_PR":[枚数,変えた時刻(ms)], ...}（0枚は「外した」印。別の端末と合わせるときに要る）
create table if not exists albums (
  user_id text primary key references users(id) on delete cascade,
  data text not null,
  rev integer not null,
  updated_at integer not null,
  -- 見た目と表紙。{"look":["wide",時刻], "cover:e1":["E1-01_PR",時刻], ...}（2027-01-03〜。alter table albums add column prefs text で足した）
  prefs text
);
-- ログインの途中（10分で捨てる。2027-01-01〜）。ホーム画面に追加したカドソバから LINE へ行くと、戻ってくるのは Safari になり、
-- クッキーが別なので、途中の印はブラウザではなくここに置く。handoff は始めた画面だけが知っている合言葉の sha256
create table if not exists logins (
  state text primary key,
  nonce text not null,
  verifier text not null,
  back text not null,
  handoff text not null,
  user_id text,
  confirm text,
  approved integer not null default 0,
  expires_at integer not null
);
create index if not exists logins_handoff on logins(handoff);
create index if not exists logins_expires on logins(expires_at);
-- ひとことポスト（アルバムの簡単な問い合わせ。2027-01-01〜）。LINE の利用者とは結びつけない。
-- sender は続けて送れないようにするための印（IPを日ごとに元に戻せない形にしたもの）で、1日たったら null にする。
-- kind: wish＝ほしい機能 / bug＝うまく動かない / card＝カードのまちがい / other＝感想・その他
create table if not exists posts (
  id integer primary key autoincrement,
  kind text not null,
  body text not null,
  device text not null,
  sender text,
  created_at integer not null
);
-- 予約・新商品のページで「お店を見る」を押した回数（2027-01-01〜）。商品・お店・日（日本時間）ごとの回数だけで、だれが押したかは残さない。
-- shop: amazon / rakuten / official / shop（そのほかの店）。**購入の数ではない**
create table if not exists product_clicks (
  day text not null,
  item text not null,
  shop text not null,
  n integer not null default 0,
  primary key (day, item, shop)
) without rowid;
