# SECURITY.md — 安全設計とチェック項目

このハニーポットを自分で運用する人のための文書です。

> **状態（2026-12-31）：Phase 1 まで。** 「2. ローカル検証手順」は、Windows 11 ですべて合格しています。
> 「3. VPSに載せる前のチェック」で使うテンプレート（`infra/`）は、まだありません。Phase 2 で作り、実際のVPSの動作に合わせてこの文書も直します。**それまでは、インターネットに公開しないでください。**

## 1. 必ず守る条件

1. **受け取った入力は、文字として記録するだけ。** コマンド、SQL、テンプレート、ファイル名として使わない。応答は固定の文面で、入力された値を埋め込まない。
2. **collector から外へ接続しない。** 通知、名前解決、逆スキャン、外部APIの呼び出しを作らない。
3. **collector は Python の標準ライブラリだけで動かす。** 使ってよいモジュールを許可リストで決め、それ以外の import や `eval`・`exec` があればテストを失敗させる。
4. **ログは、手元PCからVPSへ取りに行く。** VPSに、手元PCや他のサービスへ入れる鍵を置かない。
5. **dashboard は 127.0.0.1 だけで待ち受ける。** インターネットにも家庭内LANにも公開しない。
6. **実際のログ、GeoIPデータ、`.env` を Git に入れない。**

### 受け付ける量の上限

| 項目 | 上限 | 超えた時 |
|---|---|---|
| ヘッダー | 16KB | エラーを返して閉じ、超えたことを記録する |
| 本文 | 16KB（記録は先頭の4,096文字） | エラーを返して閉じ、超えたことを記録する |
| 1リクエストを受け取る時間 | 10秒 | エラーを返して閉じ、時間切れと記録する |
| 同時接続 | 全体で128、同じIPから16 | 新しい接続を断り、件数だけ数える |
| ログファイル1つの大きさ | 200MB | 記録を止め、件数だけ数える |

ログファイルは1日ごとに切り替える想定なので、1日に増えるログは最大200MBになる。

### ログの扱い

- 記録したID・パスワードを、他のサービスで試さない。漏えいした本物の認証情報が含まれることがあり、試すと不正アクセスになる。
- 送信元へ接続し返したり、スキャンし返したりしない。
- ログや画面の画像を公開する時は、IPアドレス、ID、パスワードを伏せる。

## 2. ローカル検証手順（Phase 1）

必要なもの：Python 3.12 以降、Node.js 22.18 以降。

コマンドは PowerShell で、リポジトリ直下から実行する。Windows 以外では、`npm.cmd` を `npm` に、`py` を `python3` に読み替える。

### 2-1. 自動テスト

```powershell
py -m unittest discover -s collector/tests -t collector
npm.cmd --prefix dashboard ci
npm.cmd --prefix dashboard test
```

### 2-2. 模擬ログで画面を確かめる

```powershell
py tools/generate_mock_logs.py
npm.cmd --prefix dashboard start
```

ブラウザーで `http://127.0.0.1:5173` を開く。

模擬ログの送信元には、性能試験用・文書用に予約されたIPアドレス（`198.18.0.0/15`、`2001:db8::/32`、`203.0.113.0/24`）だけを使う。実在する第三者のIPアドレスを「攻撃元」として表示しないため。

### 2-3. 受信から表示まで通して確かめる

ダッシュボードを動かしたまま、別のターミナルで collector を起動する（`127.0.0.1:8080` だけで待ち受ける）。

```powershell
cd collector
py -m honeypot --log-dir ../dashboard/data/live
```

さらに別のターミナルから、見本のリクエストを送る。送信先は `127.0.0.1` に固定してあり、他のサーバーには送れない。

```powershell
py tools/local_probe.py
```

画面の「データ」を「実ログ」に切り替え、送った内容が表示されることを確かめる。終わったら、実際のログと混ざらないように `dashboard/data/live` を削除する。

### 2-4. 合格条件

- [ ] 自動テストがすべて通る
- [ ] 「模擬データ」と画面に表示され、各国からサーバーの位置へアーク線が出る
- [ ] 「記録した件数」と、時間帯別・攻撃種別の合計が、生成したログの件数（初期値5,000件）と合う
- [ ] `<script>` や外部画像のタグを仕込んだログが、文字のまま表示される
- [ ] ブラウザーの開発者ツールで、`127.0.0.1` 以外への通信が0件
- [ ] 偽ログイン画面に何を送っても失敗画面が返り、送った値が応答に出てこない
- [ ] collector の中でコマンド実行、外部接続、`eval` を試すテストが、すべて拒否される
- [ ] 長すぎるヘッダーや本文、わざと遅い送信、多数の同時接続を受けても、上限で切断して動き続ける
- [ ] 秘密情報の検査で検出が0件

### 2-5. ローカルでは確かめられないこと

次の項目は Docker と Linux のファイアウォールが必要なため、VPS上で「3.」のチェックとして確かめる。

- コンテナイメージのビルドと、コンテナの権限制限
- 外向き通信の遮断
- Docker を通した時に、送信元IPアドレスが正しく記録されること
- ログローテーションの後に、新しいファイルへ記録が続くこと
- コンテナを止めた時に、collector が正常に終わること

## 3. VPSに載せる前のチェック

**すべて通るまで、80番ポートを開けない。** 最初は `127.0.0.1:8080:8080` で公開し、SSHトンネルを使って自分だけで試す。

```bash
ssh -L 8080:127.0.0.1:8080 <ユーザー名>@<VPSのアドレス>
```

### 3-1. 契約と置き場所

- [ ] VPS事業者の利用規約で、ハニーポットの設置が禁止されていない。書かれていなければ問い合わせ、回答を残した
- [ ] ハニーポット専用のVPSで、他のサービス、個人データ、APIキー、他のサーバーへのSSH鍵がない
- [ ] 実在の会社やサービスと紛らわしいドメイン名を付けていない。偽ログイン画面にロゴや商標画像を使っていない
- [ ] ログの保存期間（初期値30日）を決めた

### 3-2. ホスト

- [ ] OSが最新で、自動セキュリティ更新が有効になっている
- [ ] Docker Engine が 28.0.0 以降（それより古い版では、`127.0.0.1` だけに公開したポートへ、同じネットワーク上の他の機器から届くことがある）
- [ ] SSHは公開鍵だけで、rootログインを禁止し、接続元を自分のIPアドレスに限っている

  ```bash
  sudo sshd -T | grep -Ei '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) '
  ```

  3行とも `no` なら合格。

- [ ] 外から届くアドレスで待ち受けているのが、SSH（公開後は80番も）だけ。Docker のAPI（2375番、2376番）が出ていない

  ```bash
  sudo ss -tulpn
  ```

### 3-3. ファイアウォール（踏み台防止の要）

**ufw だけでは、コンテナの通信を止められない。** Docker はコンテナの通信を、ufw が見ている `INPUT`・`OUTPUT` チェーンより手前で振り分ける。そのため、ホスト自身の通信は ufw で、コンテナの通信は `DOCKER-USER` チェーンで、別々に止める。

- [ ] ufw の既定が、受信も送信も拒否になっている。許可した送信は、DNS、時刻同期、OSの更新だけ

  ```bash
  sudo ufw status verbose
  ```

- [ ] Docker のファイアウォール方式が iptables になっている。nftables 方式には `DOCKER-USER` チェーンがなく、ルールが効かない

  ```bash
  docker info | grep -i firewall
  ```

  何も表示されない版では、下の通信テストの結果で判断する。

- [ ] コンテナから始まる通信を捨てるルールが、IPv4 と IPv6 の両方にある

  ```bash
  sudo iptables -L DOCKER-USER -n -v
  sudo ip6tables -L DOCKER-USER -n -v
  ```

- [ ] コンテナの中から外へ出られない。次の4つが**すべて失敗する**（時間切れ、または名前解決のエラー）

  ```bash
  docker compose exec collector python -c "import socket; socket.create_connection(('1.1.1.1', 443), 5)"
  docker compose exec collector python -c "import socket; socket.create_connection(('2606:4700:4700::1111', 443), 5)"
  docker compose exec collector python -c "import socket; print(socket.gethostbyname('example.com'))"
  docker compose exec collector python -c "import socket; socket.create_connection(('<ブリッジのゲートウェイIP>', 22), 5)"
  ```

- [ ] 1つ目のテストの後に `DOCKER-USER` の件数が増えている（別の理由ではなく、このルールが止めたことの確認）
- [ ] VPSを再起動した後も、上の4つがすべて失敗する

### 3-4. コンテナ

- [ ] root以外のユーザー、読み取り専用、権限なしで動いている

  ```bash
  docker inspect "$(docker compose ps -q collector)" --format 'user={{.Config.User}} readonly={{.HostConfig.ReadonlyRootfs}} privileged={{.HostConfig.Privileged}} capdrop={{.HostConfig.CapDrop}} secopt={{.HostConfig.SecurityOpt}} pids={{.HostConfig.PidsLimit}}'
  ```

  `user` が空でも `0` でも `root` でもなく、`readonly=true`、`privileged=false`、`capdrop=[ALL]`、`secopt` に `no-new-privileges` があり、`pids` に上限があれば合格。

- [ ] コンテナがすぐに止まる（10秒近くかかる時は、停止の合図が届いていない）。止めた後は `docker compose up -d` で戻す

  ```bash
  time docker compose stop collector
  ```

- [ ] コンテナに渡しているのがログ用フォルダーだけで、`docker.sock` を渡していない

  ```bash
  docker inspect "$(docker compose ps -q collector)" --format '{{json .Mounts}}'
  ```

### 3-5. ログの保存と取得

- [ ] ログローテーションの設定にエラーがなく、保存期間が決めたとおりになっている（`-d` は確認だけで、ファイルを変えない）

  ```bash
  sudo logrotate -d /etc/logrotate.d/honeypot
  ```

- [ ] ログファイルの名前が変わった後、新しい `events.jsonl` に記録が続いている
- [ ] 上限を超える量を送っても、ログファイルの大きさが200MBで止まり、記録できなかった件数が画面に出る
- [ ] ログ取得専用のユーザーは、SFTPでログを読むことしかできない。シェルへのログイン、書き込み、他のフォルダーの閲覧がすべて失敗する
- [ ] 取得用のSSH鍵はこの用途専用で、VPSの中に秘密鍵がない

### 3-6. 80番ポートを開けた直後

- [ ] スマートフォンの回線など、VPSの外から偽ログイン画面が開ける
- [ ] その時のログの送信元が、自分の回線のIPアドレスになっている。`172.` などのDocker内部のアドレスなら、送信元が隠れている（rootless モードや、IPv6 で受けた時に起きる）。直すまで80番を閉じる
- [ ] 3-3 の通信テストをもう一度行い、4つともすべて失敗する

## 4. 運用中の点検

### 毎週

- [ ] 3-3 の通信テストが、4つともすべて失敗する
- [ ] OS と Docker を更新した
- [ ] ディスクの空きが十分ある
- [ ] VPS事業者の管理画面で、送信量が急に増えていない

### すぐに止める条件

- 自分のテスト以外で、コンテナから外へ接続を始めようとした記録がある
- `docker compose logs collector` に `guard: blocked` がある（禁止した操作が、プログラムの中で試された）
- `docker compose top collector` に、見覚えのないプロセスがある
- VPS事業者から、不審な通信について連絡が来た

### 侵害が疑われる時

1. `docker compose down` でコンテナを止める。
2. ログを手元PCへ取得する。
3. VPSを破棄して、新しく作り直す。同じVPSを掃除して使い続けない。
4. SSH鍵を作り直す。

## 5. この設計で防げないこと

- **Linux や Docker 自体の未知の脆弱性。** そのため、VPSを専用にし、更新を続け、疑わしい時は作り直す。
- **実行時ガードの回避。** collector は、コマンド実行や外部接続をプロセスの中でも拒否する（Python の監査フック）。これは補助で、完全な隔離ではない。主な防御は、コンテナの権限制限とファイアウォール。
- **攻撃者の特定。** 記録される送信元は、乗っ取られた第三者の機器やVPNのことが多い。画面に出る国は「送信元IPアドレスの国」で、攻撃者の所在地とは限らない。
- **HTTPS への攻撃の観測。** 最初の版は HTTP だけを受ける。

## 参考

- [Docker: Packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/)（ufw との関係）
- [Docker with iptables](https://docs.docker.com/engine/network/firewall-iptables/)（`DOCKER-USER` チェーン）
- [Docker with nftables](https://docs.docker.com/engine/network/firewall-nftables/)（`DOCKER-USER` がない方式）
- [Docker: Port publishing](https://docs.docker.com/engine/network/port-publishing/)（`127.0.0.1` だけに公開する方法と、28.0.0 より前の注意）
- [Docker: Rootless mode troubleshooting](https://docs.docker.com/engine/security/rootless/troubleshoot/)（送信元IPアドレスが隠れる条件）
