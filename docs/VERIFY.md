# 変更後の確認手順（VERIFY）

コマンドは、リポジトリの直下で PowerShell から実行します。Windows 以外では、`npm.cmd` を `npm` に、`py` を `python3` に読み替えます。

## 1. 準備（最初の1回だけ）

```powershell
npm.cmd --prefix dashboard ci
npm.cmd --prefix dashboard run geoip
py tools/generate_mock_logs.py
```

2つ目のコマンドで取得するデータがない時は、国判定のテスト1件が省かれます。

## 2. 毎回行う確認

### collector の自動テスト

```powershell
py -m unittest discover -s collector/tests -t collector
```

全部合格すること。Windows では、ログのファイル名の変更に追従するテスト1件が省かれる。

| 確認すること | 合格の条件 | テスト |
|---|---|---|
| 使ってよい機能 | 一覧にないモジュール、関数、`eval` などを使っていない。イメージにほかのソフトを入れず、一般ユーザーで動かす | `test_safety.py` |
| 実行中のガード | コマンドの実行、外への接続、ほかのファイルの読み書きなど14種類が、すべて拒否される | `test_guard.py` |
| 解析と分類 | 種別が期待どおりになり、壊れた入力でも例外が出ない | `test_parser_and_classifier.py` |
| 記録 | 細工した文字列でも1件1行になる。上限で止まり、抜けた件数を数える | `test_recorder.py` |
| 受け付け | 送った値が応答に出ない。長すぎる入力、遅い送信、多数の接続を、上限で切って動き続ける | `test_server.py` |

### infra とログ取得の自動テスト

```powershell
py -m unittest discover -s tools/tests -t tools
```

全部合格すること。コンテナの制限、ファイアウォールのルール、公開前の点検が外れていないことと、ログの取得で記録を消したり二重に数えたりしないことを確かめる。

`infra/` を変えた時は、[infra/RUNBOOK.md](../infra/RUNBOOK.md) の手順6の点検を、VPSの上でも行う。

### dashboard の自動テスト・型検査・組み立て

```powershell
npm.cmd --prefix dashboard test
npm.cmd --prefix dashboard run typecheck
npm.cmd --prefix dashboard run build
```

全部合格し、エラーが出ないこと。

| 確認すること | 合格の条件 | テスト |
|---|---|---|
| ログの読み込み | 増えた分だけを読み、ファイルの切り替えに追従する。壊れた行やファイルがあっても、残りを表示する | `log.test.ts` |
| 集計 | 合計が合う。パスワードと本文は、求めた時だけ返す | `summary.test.ts` |
| 公開範囲 | このPC以外の名前とほかのサイトからのアクセスを断る。ログの文字をHTMLとして扱う処理がない | `safety.test.ts` |
| 地球儀と再生 | 位置から国を正しく見つける。六角形のマスが球を覆う。記録が続けて届いても、再生待ちの列が増え続けない | `globe.test.ts` |

### 秘密情報

```powershell
python "$HOME/.gemini/config/scripts/check_secrets.py" --all
```

検出が0件であること。

### 個人パスと実際のログ

- コード・設定・ドキュメントに、ユーザー名を含む絶対パスがないこと。
- `git status` に、`events.jsonl`、`dashboard/data/`、`.env` が出ていないこと。

### ドキュメント

- 機能・画面・操作・設定項目を変えたなら、`docs/SPEC.md` と3言語の README も直っていること。
- 3言語の README で、見出し・箇条書き・表・コードブロックの数と順番が同じであること。

## 3. 画面を変えた時の確認

`npm.cmd --prefix dashboard start` で起動し、`http://127.0.0.1:5173` を開いて確かめます。

| 操作 | 合格の条件 |
|---|---|
| 模擬ログを開く | 「模擬データ」と表示され、各国からサーバーの位置へ白い線が出る。続いて、種別の色の光が飛ぶ |
| 記録が1件流れるところを見る | 一覧、地球儀、外側の棒、種別が、同じ色で同時に光る |
| 「再生を止める」を押す | 光が止まり、一覧が新しい順になる。白い線は端から端までつながっている |
| 外側の棒、円グラフの種別、地球儀の国に触れる | 件数か割合が出る |
| 国の一覧で、国を押す | 地球儀がその国へ回る |
| 国と外側の棒の「表で見る」を押す | 合計が、画面の左上の件数と一致する。Esc、表の外側、「閉じる」のどれでも閉じる |
| 記録がない「実ログ」に切り替える | 前の一覧が残らず、「この期間の記録はありません」と出る |
| 「記録の詳細」の行を開く | 長い文字列が折り返され、横にはみ出さない |
| 「パスワードと本文を表示」を切り替える | オンの時だけ見える |
| `<script>` や `<img>` を含む行を見る | 文字のまま表示され、画面のタイトルが変わらない |
| 開発者ツールのネットワークとコンソールを見る | `127.0.0.1` 以外への通信とエラーがない |
| 窓の幅と高さを変える | 横にはみ出さず、文字どうしが重ならない |
| OSの設定で、アニメーションをオフにして開く | 再生が止まった状態で始まる |

## 4. collector を変えた時の確認

ダッシュボードを動かしたまま、`collector` フォルダーで次を実行します。

```powershell
py -m honeypot --log-dir ../dashboard/data/live
```

別のターミナルから、見本のリクエストを送ります。

```powershell
py tools/local_probe.py
```

- `submitted text in answers: none` と出る（送った値が、応答に含まれていない）。
- 画面を「実ログ」に切り替えると、送った件数が増えている。
- collector のターミナルに `guard: blocked` が出ていない。
- `Ctrl+C` で終わる。

終わったら、`dashboard/data/live` を削除します。
