# AGENTS.md — AIエージェント向けの開発規約

このリポジトリを変更する開発者とAIエージェントは、作業の前にこのファイルを読んでください。

> **現在の段階：VPSの設定（`infra/`）まで実装済み。ただし、本物のVPSではまだ動かしていません。**まだ確かめていないことは、`docs/DECISIONS.md` の「確認の状況」にあります。

---

## 1. Project Core

### 概要

- **種別**：通常アプリ（`standard`）。攻撃を受けるサーバー側と、手元で見る側の2つに分かれている
- **内容**：命令を絶対に実行しない低対話型のHTTPハニーポットと、そのログを3D地球儀とグラフで見るダッシュボード
- **技術**：Python（標準ライブラリだけ）／React（Vite）+ TypeScript、Three.js／国判定は DB-IP Lite

### ドキュメント

| ファイル | 内容 |
|---|---|
| `SECURITY.md` | 必ず守る条件、VPSに載せる前のチェック、運用中の点検 |
| `infra/RUNBOOK.md` | VPSに置く手順、公開、週1回の点検、止め方（初心者向け） |
| `docs/SPEC.md` | 実装済みの機能、ログの形式、分類、画面、設定項目 |
| `docs/DECISIONS.md` | 設計判断、見送ったもの、作らないもの（Non-Goals）、確認の状況 |
| `docs/VERIFY.md` | 変更した後の確認手順 |

### ディレクトリ構成

```text
.
├─ AGENTS.md                 この規約
├─ SECURITY.md               安全設計とチェック項目
├─ README.md / README.ja.md / README.zh-CN.md
├─ docs/                     SPEC.md / DECISIONS.md / VERIFY.md / demo/（録画の手順）/ images/（README の GIF）
├─ collector/                VPSで動かす側
│  ├─ Dockerfile
│  ├─ honeypot/
│  │  ├─ __main__.py         起動と設定の読み込み
│  │  ├─ server.py           接続の受け付けと上限
│  │  ├─ http_parser.py      受け取ったデータを文字に分ける
│  │  ├─ decoys.py           返す固定ページ
│  │  ├─ classifier.py       種別を決めるルール
│  │  ├─ recorder.py         ログへの追記
│  │  └─ guard.py            実行中のガード
│  └─ tests/
├─ infra/                    VPSに安全に置くための設定
│  ├─ RUNBOOK.md             手順書
│  ├─ setup.sh / lock-ssh.sh / check.sh / publish.sh / lib.sh
│  ├─ compose.yaml           コンテナの制限
│  └─ firewall/ logrotate/ ssh/
├─ dashboard/                手元のPCで動かす側
│  ├─ vite.config.ts         待ち受けの範囲と設定の読み込み
│  ├─ shared/model.ts        サーバーと画面で共通の型
│  ├─ server/                plugin.ts（API）/ log-store.ts（読み込み）/ event.ts（1行の検査）/ aggregate.ts（集計）/ geo.ts（国判定）
│  ├─ src/                   App.tsx / useDashboard.ts（取得）/ useReplay.ts（再生）/ useFit.ts（入る行数）/ comb.ts（六角形の割り当て）/ format.ts / styles.css（色）
│  │  ├─ components/         画面の部品。GlobeView.tsx が globe/ とつなぐ
│  │  └─ globe/              engine.ts（進行）/ director.ts（カメラの動き）/ lens.ts（画面での位置）/ labels.ts（国名の置き場所）
│  │                         land.ts（国の柱）/ fort.ts（砦とシールド）/ traffic.ts（線と光）/ backdrop.ts（海・空気・星）
│  │                         paint.ts・batch.ts（描画の共通部品）/ finish.ts（光のにじみと色調）
│  │                         honeycomb.ts（六角形のマス）/ atlas.ts（国の位置）/ sphere.ts（座標）
│  ├─ scripts/               update-geoip.mjs（国判定データの取得）
│  ├─ tests/
│  └─ data/                  mock/ live/ geoip/（すべて Git 管理外）
└─ tools/                    generate_mock_logs.py / local_probe.py / fetch_logs.py / samples.py / tests/
```

### 絶対に守ること

1. **受け取った内容を実行しない**：collector が受け取った値を、コマンド・コード・SQL・テンプレート・ファイル名として使わない。応答は `decoys.py` の定数だけにし、受け取った値を埋め込まない。
2. **collector から外へ接続しない**：通知、名前解決、逆スキャン、外部APIの呼び出しを作らない。
3. **collector は Python の標準ライブラリだけで書く**：`collector/tests/test_safety.py` の一覧にないものは使わない。テストを通すために一覧を広げない。必要な時は、理由を説明して利用者の承認を得る。
4. **ログの内容は、文字としてだけ表示する**：`visibleText()` を通し、React の通常の表示を使う。HTML として差し込まない（`dangerouslySetInnerHTML` を使わない）。地球儀の上の国名は国コードから作り、ログの文字を渡さない。
5. **ダッシュボードはPCの中だけで動かす**：`127.0.0.1` 以外で待ち受けない。外部の画像・フォント・スクリプト・APIを使わない。例外は、利用者が実行する `update-geoip.mjs` だけ。
6. **パスワードと本文は、求められた時だけ返す**：APIの既定の応答に含めない。
7. **模擬データの送信元には、予約済みのアドレスだけを使う**：`tools/samples.py` と `dashboard/server/geo.ts` の対応に従う。
8. **公開前の点検を弱めない**：`infra/check.sh` の項目を、合格させるために減らしたり緩めたりしない。`publish.sh open` から点検を外さない。
9. **LLM を使わない**：分類と集計は、決まったルールで行う。
10. **秘密情報・個人パス・実際のログを入れない**：APIキー、パスワード、PC固有の絶対パス、`events.jsonl` を、Git で管理するファイルに含めない。
11. **Non-Goals を実装しない**：`docs/DECISIONS.md` の「作らないもの」は、依頼なしに作らない。
12. **公開できる状態を保つ**：リポジトリ内に `.agents/` を作らない。
13. **ドキュメントを同時に直す**：機能・画面・操作・設定項目を変えたら、同じ作業の中で `docs/SPEC.md` と3言語の README を直す。

---

## 2. Coding & UI Conventions

### 命名と言語

| 対象 | する | しない |
|---|---|---|
| Python のファイル・関数・変数 | `snake_case`（`parse_head`） | `camelCase` |
| React のコンポーネント、クラス、型 | `PascalCase`（`LogStream.tsx`、`LogStore`） | 略語だけの名前（`Mgr`、`Util`） |
| TypeScript の関数・変数・フック | `camelCase`（`useDashboard`） | `snake_case`（ログの項目名だけは、そのまま使う） |
| 環境変数 | `HONEYPOT_`（collector）、`COCKPIT_`（dashboard）で始める | 接頭辞のない名前 |
| CSS クラス | `kebab-case`。状態は `is-` で始める（`is-new`） | コンポーネントに色コードを直接書く |
| コメントとプログラムの出力 | 英語。理由だけを短く書く。`infra/` のメッセージだけは、利用者が読むので日本語 | 処理の言い換え |
| 画面の文言とドキュメント | 日本語（README は3言語） | 英語だけの表示 |

### 状態の正本

- 記録の正本はログファイル。dashboard は読むだけで、書き換えない。
- 件数や順位は `dashboard/server/aggregate.ts` だけで計算する。画面では計算し直さない。
- データの種類と期間は `App.tsx` が持ち、URLに残す。それ以外の表示の状態は保存しない。

### 変える時に、一緒に直すもの

| 変えるもの | 一緒に直すもの |
|---|---|
| 分類のルール | `RULESET_VERSION` を1つ上げる。一致する例と、一致しない例のテストを足す。正規表現の繰り返しには上限を付ける |
| コンテナのネットワーク名やログの場所 | `infra/` の `compose.yaml`、`check.sh`、`firewall/`、`logrotate/`、`ssh/` |
| ログの項目 | `recorder.py` の `SCHEMA_VERSION`、`dashboard/server/event.ts`、`docs/SPEC.md` |
| 種別 | `classifier.py`、`shared/model.ts`、`format.ts`（名前と説明）、`styles.css` の色 |
| 世界地図（`world-atlas`） | 地図の国番号と2文字のコードの対応表 `src/globe/country-codes.json` |
| 模擬の国 | `mock-countries.json` の並び（末尾にだけ足す）、`generate_mock_logs.py` の `COUNTRY_SHARES` |

### 画面

- 暗い配色だけにし、色は `styles.css` の先頭の変数にまとめる。
- 金色は「全件」、ハニーポット自身、選択中の項目を表す。そのほかの色は種別を表し、種別と関係のない所には使わない。
- 種別の色と並びは、隣り合う色の見分けやすさを検査して決めたので、入れ替えない。
- 色だけで区別しない。種別の名前と数字を、必ず横に出す。
- 最初に見える画面（`.stage`）は人に見せる場所なので、送信元のIPアドレス、ID、パスワードを出さない。これらは「記録の詳細」だけに置く。
- 中央の大きな数字は、いつでも読めるようにする。地球儀とシールドは、数字の下から描き始める（`lens.ts` の `frame`）。
- 飛んでくる光は、直近100件の再生。今起きている攻撃のように書かない。
- 動きには止める方法を付け、OSで動きを減らす設定の時は、止めた状態で始める。
- 文言は短く、「です・ます」で書く。お知らせには、何が起きたかと、次に何をすればよいかを書く。

### ファイルの分割と書式

- 1ファイル300行を目安に分ける。`styles.css` は、見出しのコメントで区切って1ファイルに保つ。
- 1行は120文字を目安にする。
- `dashboard` の TypeScript は、Node.js がそのまま実行できる書き方にする（import に拡張子を付け、`enum` などを使わない）。
