# 機能仕様（SPEC）

実装されている機能と仕様の正本です。安全設計とVPSのチェック項目は [SECURITY.md](../SECURITY.md) にあります。

## 1. 概要

| 部分 | 動かす場所 | 役割 |
|---|---|---|
| `collector/` | VPS（今は自分のPCで確認） | HTTPを受け、固定のページを返し、内容をログに書く |
| `dashboard/` | 手元のPC | ログを読み、3D地球儀とグラフで表示する |
| `infra/` | VPS | 安全に置くための設定、点検、公開の切り替え |
| `tools/` | 手元のPC | 模擬ログの生成、ローカルでの確認、VPSからのログの取得 |

2つの部分をつなぐのはログファイルだけです。collector から dashboard へ接続する仕組みはありません。

> **まだ確かめていないこと**：`infra/` の設定は、本物のVPSではまだ動かしていません。一覧は [DECISIONS.md](DECISIONS.md) の「確認の状況」にあります。

## 2. collector

### 2-1. 起動

`collector/` で `python -m honeypot` を実行する。引数が環境変数より優先される。

| 引数 | 環境変数 | 既定値 |
|---|---|---|
| `--host` | `HONEYPOT_HOST` | `127.0.0.1` |
| `--port` | `HONEYPOT_PORT` | `8080` |
| `--log-dir` | `HONEYPOT_LOG_DIR` | `logs` |
| `--sensor` | `HONEYPOT_SENSOR` | `local` |

待ち受けを始めると、ログファイル以外を開くこと、コマンドの実行、外への接続、`eval`・`exec` などを、プロセス自身が拒否する（`guard.py`）。拒否した時は、標準エラー出力に `guard: blocked (操作名)` と出る。

### 2-2. 受け付けの上限

値は `server.py` の `Limits` と `__main__.py` の `MAX_LOG_BYTES` にある。

| 項目 | 上限 | 超えた時 |
|---|---|---|
| ヘッダー | 16KB | 431を返して閉じ、記録する |
| 本文 | 16KB | 413を返して閉じ、記録する |
| 1リクエストを受け取る時間 | 10秒 | 408を返して閉じ、記録する |
| 同時接続 | 全体で128、同じIPから16 | 応答せずに断り、件数だけ数える |
| ログファイル1つの大きさ | 200MB | 記録を止め、件数だけ数える。ファイルが切り替わると再開する |

1回の接続で受けるのは1リクエストだけで、応答したら閉じる。

### 2-3. 返すページ

どれも `decoys.py` の固定の文面で、受け取った値は埋め込まない。パスは、大文字と小文字、重なった `/`、末尾の `/` を区別せずに選ぶ。

| パス | 応答 |
|---|---|
| `/`、`/index.html`、`/index.php` | 「It works!」だけのページ（200） |
| `/wp-login.php`、`/wp-admin` | ログイン画面（200）。送信すると、失敗の表示（200） |
| `/admin`、`/admin/login`、`/admin.php`、`/administrator`、`/login`、`/user/login` | 管理画面のログイン（200）。送信すると、失敗の表示（401） |
| `/phpmyadmin`、`/phpmyadmin/index.php`、`/pma` | データベース管理のログイン（200）。送信すると、失敗の表示（200） |
| `/manager/html` | Basic認証の要求（401） |
| `/xmlrpc.php` | GETは405。POSTは、認証失敗のXML（200） |
| `/.env`、`/.env.local`、`/.env.production`、`/.env.bak` | 作り物の設定ファイル（200） |
| `/.git/config`、`/.git/HEAD` | 作り物のGitの設定（200） |
| `/robots.txt` | 検索エンジンの巡回を断る内容（200） |
| `/server-status` | 403 |
| それ以外 | 404 |

GET・HEAD・POST 以外のメソッドには405を返す（OPTIONS は200）。HTTPとして読めないデータには400を返す。

### 2-4. ログの形式

`events.jsonl` に、1リクエストを1行のJSONで追記する。改行や制御文字は `\n` や `\u001b` のような表記に置き換わるので、1件が複数行に分かれることはない。

| 項目 | 内容 |
|---|---|
| `v`、`kind` | 形式の版（`1`）と、行の種類（`event`） |
| `id` | 時刻と通し番号から作る識別子 |
| `ts` | 記録した時刻（UTC、ミリ秒まで） |
| `sensor` | サーバーの名前 |
| `src_ip`、`src_port` | 接続してきた相手。ヘッダーに書かれたアドレスは使わない |
| `method`、`path`、`query` | メソッド（16文字まで）、パスとクエリ文字列（それぞれ2,048文字まで） |
| `user_agent` | 512文字まで |
| `username`、`password` | Basic認証、本文（フォームかJSON）、クエリ文字列の順に探したもの。256文字まで。なければ `null` |
| `body`、`body_bytes` | 本文（4,096文字まで）と、受け取った長さ |
| `headers` | `host`、`referer`、`content-type`、`accept-language`、`x-forwarded-for` だけ（それぞれ256文字まで） |
| `status` | 返した応答コード。応答せずに閉じた時は `null` |
| `problem` | `not-http`、`malformed`、`timeout`、`closed-early`、`header-too-large`、`body-too-large`、`no-request`。問題がなければ `null` |
| `category`、`rules`、`ruleset` | 種別、一致したルールの名前、ルールの版 |
| `truncated` | 長いため途中で切った項目の名前 |

記録できなかったものがある時は、60秒ごとと終了時に、`kind` が `gap` の行を書く。`suppressed` は、上限に達したか書き込めなかったために記録しなかった件数、`refused_connections` は断った接続の数。

### 2-5. 種別の分け方

1件に1つの種別を付ける。複数のルールに一致した時は、表の上の種別を選ぶ。一致したルールの名前は、すべて `rules` に残す。

| 種別 | ルール |
|---|---|
| コード注入風（`code_injection`） | `shell-command`、`php-wrapper`、`template-expression`、`jndi-lookup`、`shellshock`、`php-code`、`script-tag` |
| SQLi風（`sqli`） | `boolean-condition`、`sql-statement`、`sql-comment`、`union-select`、`time-delay` |
| パストラバーサル風（`path_traversal`） | `dot-dot`、`system-file` |
| 認証試行（`auth_attempt`） | `basic-auth`、`login-form`、`xmlrpc-login` |
| スキャン（`scan`） | `sensitive-file`、`admin-panel`、`scanner-agent`、`proxy-request`、`unusual-method` と、`problem` の値のうち `body-too-large` 以外 |
| その他（`other`） | どれにも一致しない |

- パス、クエリ文字列、本文を、送られたまま・1回デコード・2回デコードの3通りで調べる（先頭の8,192文字）。
- `jndi-lookup`、`shellshock`、`php-code`、`script-tag`、`union-select`、`time-delay` は、User-Agent と Referer も調べる。

## 3. dashboard

### 3-1. 起動

| コマンド | 内容 |
|---|---|
| `npm.cmd --prefix dashboard start` | 画面を組み立てて起動する。ふだんはこれを使う |
| `npm.cmd --prefix dashboard run dev` | 開発用。コードの変更がすぐ反映される |
| `npm.cmd --prefix dashboard run geoip` | 国を判定するデータを取得する。インターネットを使うのは、このコマンドだけ |

Windows 以外では、`npm.cmd` を `npm` に読み替える。

`http://127.0.0.1:5173` で開く。アドレスとポートは固定で、ほかの機器からは開けない。

### 3-2. 画面と操作

| 場所 | 表示と操作 |
|---|---|
| 上部 | 「データ」（模擬ログ・実ログ）、「期間」（24時間・7日・30日・すべて）、「更新を止める」。データと期間の選択はURLに残り、読み込み直しても変わらない |
| お知らせ | 模擬データやローカル検証のデータであること、読み込みの失敗、記録の抜け、データがない時の案内 |
| 数値 | 記録した件数、送信元IPアドレスの数、送信元の国・地域の数、認証試行の件数 |
| 送信元の国 | 3D地球儀。国の代表点からサーバーの位置へ線を引き、件数が多いほど太くする。点や線に触れると国名と件数が出る。横に上位8つの国・地域を並べる。「線を動かす」と「表で見る」がある |
| 時間帯別の件数 | 0時台から23時台までの棒グラフ。時刻は、このPCのタイムゾーン。「表で見る」がある |
| 攻撃の種別 | 円グラフと、種別ごとの件数・割合 |
| 狙われたパス | 件数の多い順に10件 |
| 最新のログ | 新しい順に100件。時刻を押すと、User-Agent、クエリ文字列、一致したルールなどが開く。「パスワードと本文を表示」がある |

- 画面は5秒ごとに更新する。タブが隠れている間は止まる。
- OSで動きを減らす設定にしていると、線は止まった状態で始まる。
- WebGL 2 が使えないブラウザーでは、地球儀の場所に案内を出す。

### 3-3. ログの読み込み

- 模擬ログは `dashboard/data/mock`、実ログは `dashboard/data/live`（`COCKPIT_LIVE_LOG_DIR` で変更できる）から読む。
- 対象は `events.jsonl` と、ローテーション後の `events.jsonl-20270101`、`events.jsonl-20270101.gz` の形のファイル。
- 前回から増えた分だけを読む。ファイルが置き換わったら、最初から読み直す。
- 新しいファイルから順に読み、合計が40万件に達したら、残りの古いファイルは読まない。
- 1ファイル300MB（展開後も同じ）、1行256KBを超えるものは読まない。
- 開けないファイルと読み取れない行は、除いて数え、件数をお知らせに出す。
- 期間は、実ログでは現在の時刻から、模擬ログでは最後の記録から、さかのぼって数える。
- ログは信用しない入力として扱う。決まった項目だけを取り出し、型と長さを確かめる。

### 3-4. 国の判定

- `dashboard/data/geoip/dbip-country-lite.mmdb`（DB-IP Lite）を使い、手元のファイルだけで判定する。利用条件のため、画面の下に DB-IP へのリンクを表示する。
- 次の予約済みのアドレスは、`dashboard/server/mock-countries.json` の N 番目（0から数える）の国に、仮に割り当てる。

| アドレス | 使う場面 |
|---|---|
| `198.18.N.*`、`2001:db8:N::*` | 模擬ログ |
| `127.(100+N).*.*` | ローカルでの確認 |

- そのほかの文書用のアドレスと `127.0.0.1` は「国が不明」にする。

### 3-5. ローカルAPI

`GET /api/dashboard?source=mock|live&range=24h|7d|30d|all`

- 集計結果と、最新のログ100件を JSON で返す。型は `dashboard/shared/model.ts` の `DashboardData`。
- パスワード、本文、パスワードを含むクエリ文字列は返さない。`&reveal=1` を付けた時だけ返す。
- このPC以外のホスト名でのアクセスと、ほかのサイトからのアクセスには403を返す。知らない値には400、GET以外には405、ログを読めない時は500を返す。

### 3-6. 設定項目

`dashboard/.env.example` を `dashboard/.env` にコピーして使う。緯度・経度が正しくない時は、東京になる。

| 環境変数 | 既定値 | 内容 |
|---|---|---|
| `COCKPIT_HOME_LABEL` | `東京` | 線が集まる場所の名前 |
| `COCKPIT_HOME_LAT` | `35.68` | その緯度 |
| `COCKPIT_HOME_LNG` | `139.76` | その経度 |
| `COCKPIT_LIVE_LOG_DIR` | `data/live` | 実ログのフォルダー |

### 3-7. 表示の安全

- ログの文字は、HTMLとして扱わずに表示する。見えない文字や、文字の並びを逆にする制御文字は、`\u202e` のような形で見せる。
- 外部への通信を、コンテンツセキュリティポリシー（CSP）で禁止する。
- ログファイルそのものは配信しない。

## 4. tools

| コマンド | 内容 | 主な引数 |
|---|---|---|
| `py tools/generate_mock_logs.py` | 模擬ログを `dashboard/data/mock` に作る。自分が作ったログだけを上書きし、それ以外のログがあれば止まる | `--events`（5000）、`--days`（7）、`--seed`（1）、`--out` |
| `py tools/local_probe.py` | 自分のPCの collector に見本のリクエストを送り、送った値が応答に出ないことを確かめる。送信先は `127.0.0.1` 固定 | `--port`（8080）、`--visits`（40）、`--seed` |
| `py tools/fetch_logs.py (アドレス)` | VPSのログを、SFTPで `dashboard/data/live` に写す。サーバーで消えた古い日の分は手元に残す。ローカルで試したログがある時は止まる | `--port`（22）、`--key`（`~/.ssh/honeypot_logs`） |

模擬ログは、collector と同じ解析・分類・記録の処理を通して作るので、形式は本物と同じになる。

## 5. infra

Ubuntu 22.04、24.04、26.04 の、仮想マシン型のVPSが対象。Oracle Cloud とコンテナ型のVPSでは、`setup.sh` が止まる。手順は [RUNBOOK.md](../infra/RUNBOOK.md) にある。

| コマンド（サーバーで、`sudo bash` を付けて実行） | 内容 |
|---|---|
| `infra/setup.sh` | OSの更新、Docker の導入、ファイアウォール、ログの切り替え、読み取り専用のSSHユーザー、おとりの起動。もう一度実行すると更新になる |
| `infra/lock-ssh.sh` | SSHを鍵だけにし、root を禁止する。直近1日に鍵で入った記録がなければ止まる |
| `infra/check.sh` | 踏み台にされない状態かを点検する。不合格があれば終了コード1。途中で、おとりを数秒止める |
| `infra/publish.sh open` | 点検に合格し、業者の許可を確認した時だけ、80番で公開する |
| `infra/publish.sh close` | サーバーの中だけに戻す |

- **コンテナ**：`python:3.14-slim` に `honeypot/` だけを入れる。UID 10001、読み取り専用、権限なし、64プロセス、256MB まで。初めは `127.0.0.1:8080` だけで待ち受ける。
- **外向き通信**：コンテナから始まる通信をすべて捨てる。出てよいのは、届いたリクエストへの返事だけ。出ようとした記録は、カーネルのログに `honeypot-egress:` と残る。
- **ログ**：`/srv/honeypot/logs` に置く。1日ごとに切り替えて圧縮し、30日で消す。
- **取得用のユーザー**：`honeylog`。`infra/log-key.pub` の鍵で、ログのフォルダーをSFTPで読むことしかできない。
