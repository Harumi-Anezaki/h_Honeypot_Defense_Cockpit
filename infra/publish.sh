#!/bin/bash
# publish.sh open   Pass every check, then receive requests from the internet on port 80.
# publish.sh close  Go back to "this server only".
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

need_root
case "${1:-}" in
  open)
    bash "$INFRA/check.sh" || die "点検に合格していないため、公開しません。"
    say "公開すると、本物の攻撃が届き始めます。"
    read -r -p "業者から、ハニーポットを置く許可を得ましたか？ 得ていれば「はい」と入力： " answer
    [ "$answer" = "はい" ] || [ "$answer" = yes ] || die "許可を得てから、もう一度実行してください。"
    echo "HONEYPOT_PUBLISH=0.0.0.0:80" >"$INFRA/.env"
    if ! compose up -d; then
      rm -f "$INFRA/.env"
      compose up -d
      die "80番ポートで起動できなかったため、公開していない状態に戻しました。"
    fi
    say "公開しました。RUNBOOK.md の「公開した直後の確認」を必ず行ってください。"
    ;;
  close)
    rm -f "$INFRA/.env"
    compose up -d
    say "公開をやめました。サーバーの外からは届きません。"
    ;;
  *) die "使い方：sudo bash infra/publish.sh open（公開する）／ close（公開をやめる）" ;;
esac
