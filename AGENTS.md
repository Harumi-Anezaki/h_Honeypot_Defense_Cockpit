# AGENTS.md — AIエージェント向けの開発規約

このリポジトリを変更する開発者とAIエージェントは、作業の前にこのファイルを読んでください。

> **現在の段階：Phase 1（自分のPCの中での動作確認）まで実装済み。** VPSの設定（`infra/`）は Phase 2 で作ります。まだ確かめていないことは、`docs/DECISIONS.md` の「確認の状況」にあります。

---

## 1. Project Core

### 概要

- **種別**：通常アプリ（`standard`）。攻撃を受けるサーバー側と、手元で見る側の2つに分かれている
- **内容**：命令を絶対に実行しない低対話型のHTTPハニーポットと、そのログを3D地球儀とグラフで見るダッシュボード
- **技術**：Python（標準ライブラリだけ）／React（Vite）+ TypeScript、react-globe.gl／国判定は DB-IP Lite

### ドキュメント

| ファイル | 内容 |
|---|---|
| `SECURITY.md` | 必ず守る条件、VPSに載せる前のチェック、運用中の点検 |
| `docs/SPEC.md` | 実装済みの機能、ログの形式、分類、画面、設定項目 |
| `docs/DECISIONS.md` | 設計判断、見送ったもの、作らないもの（Non-Goals）、確認の状況 |
| `docs/VERIFY.md` | 変更した後の確認手順 |

### ディレクトリ構成

```text
.
├─ AGENTS.md                 この規約
├─ SECURITY.md               安全設計とチェック項目
├─ README.md / README.ja.md / README.zh-CN.md
├─ docs/                     SPEC.md / DECISIONS.md / VERIFY.md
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
├─ dashboard/                手元のPCで動かす側
│  ├─ vite.config.ts         待ち受けの範囲と設定の読み込み
│  ├─ shared/model.ts        サーバーと画面で共通の型
│  ├─ server/                plugin.ts（API）/ log-store.ts（読み込み）/ event.ts（1行の検査）/ aggregate.ts（集計）/ geo.ts（国判定）
│  ├─ src/                   App.tsx / useDashboard.ts / format.ts / styles.css（色）/ components/
│  ├─ scripts/               update-geoip.mjs（国判定データの取得）
│  ├─ tests/
│  └─ data/                  mock/ live/ geoip/（すべて Git 管理外）
└─ tools/                    generate_mock_logs.py / local_probe.py / samples.py
```

### 絶対に守ること

1. **受け取った内容を実行しない**：collector が受け取った値を、コマンド・コード・SQL・テンプレート・ファイル名として使わない。応答は `decoys.py` の定数だけにし、受け取った値を埋め込まない。
2. **collector から外へ接続しない**：通知、名前解決、逆スキャン、外部APIの呼び出しを作らない。
3. **collector は Python の標準ライブラリだけで書く**：`collector/tests/test_safety.py` の一覧にないものは使わない。テストを通すために一覧を広げない。必要な時は、理由を説明して利用者の承認を得る。
4. **ログの内容は、文字としてだけ表示する**：`visibleText()` を通し、React の通常の表示を使う。HTML として差し込まない（`dangerouslySetInnerHTML` を使わない）。地球儀のラベルは HTML として描かれるので、ログの文字を渡さない。
5. **ダッシュボードはPCの中だけで動かす**：`127.0.0.1` 以外で待ち受けない。外部の画像・フォント・スクリプト・APIを使わない。例外は、利用者が実行する `update-geoip.mjs` だけ。
6. **パスワードと本文は、求められた時だけ返す**：APIの既定の応答に含めない。
7. **模擬データの送信元には、予約済みのアドレスだけを使う**：`tools/samples.py` と `dashboard/server/geo.ts` の対応に従う。
8. **LLM を使わない**：分類と集計は、決まったルールで行う。
9. **秘密情報・個人パス・実際のログを入れない**：APIキー、パスワード、PC固有の絶対パス、`events.jsonl` を、Git で管理するファイルに含めない。
10. **Non-Goals を実装しない**：`docs/DECISIONS.md` の「作らないもの」は、依頼なしに作らない。
11. **公開できる状態を保つ**：リポジトリ内に `.agents/` を作らない。
12. **ドキュメントを同時に直す**：機能・画面・操作・設定項目を変えたら、同じ作業の中で `docs/SPEC.md` と3言語の README を直す。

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
| コメントとプログラムの出力 | 英語。理由だけを短く書く | 処理の言い換え |
| 画面の文言とドキュメント | 日本語（README は3言語） | 英語だけの表示 |

### 状態の正本

- 記録の正本はログファイル。dashboard は読むだけで、書き換えない。
- 件数や順位は `dashboard/server/aggregate.ts` だけで計算する。画面では計算し直さない。
- データの種類と期間は `App.tsx` が持ち、URLに残す。それ以外の表示の状態は保存しない。

### 変える時に、一緒に直すもの

| 変えるもの | 一緒に直すもの |
|---|---|
| 分類のルール | `RULESET_VERSION` を1つ上げる。一致する例と、一致しない例のテストを足す。正規表現の繰り返しには上限を付ける |
| ログの項目 | `recorder.py` の `SCHEMA_VERSION`、`dashboard/server/event.ts`、`docs/SPEC.md` |
| 種別 | `classifier.py`、`shared/model.ts`、`format.ts`、`styles.css` の色 |
| 模擬の国 | `mock-countries.json` の並び（末尾にだけ足す）、`generate_mock_logs.py` の `COUNTRY_SHARES` |

### 画面

- 暗い配色だけにし、色は `styles.css` の先頭の変数にまとめる。
- 青は「全件」、そのほかの色は種別を表す。種別の色と並びは、隣り合う色の見分けやすさを検査して決めたので、入れ替えない。
- 色だけで区別しない。種別の名前と数字を、必ず横に出す。
- 文言は短く、「です・ます」で書く。お知らせには、何が起きたかと、次に何をすればよいかを書く。

### ファイルの分割と書式

- 1ファイル300行を目安に分ける。`styles.css` は、見出しのコメントで区切って1ファイルに保つ。
- 1行は120文字を目安にする。
- `dashboard` の TypeScript は、Node.js がそのまま実行できる書き方にする（import に拡張子を付け、`enum` などを使わない）。
