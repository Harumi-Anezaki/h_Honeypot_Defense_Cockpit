#!/bin/bash
# Allow SSH with keys only and never as root. Refuses when that could lock you out.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

need_root
user=${SUDO_USER:-root}
[ "$user" != root ] || die "root ではなく、自分用のユーザーで入り直してから実行してください。"
login=$(journalctl -q --since "-1 day" -t sshd -t sshd-session -g "Accepted publickey for $user " -n 1 -o cat || true)
[ -n "$login" ] || die "$user が鍵で入った記録が、直近1日にありません。先に、鍵を使って入り直してください。"

install_ssh_config 10-honeypot-lock.conf
for name in passwordauthentication kbdinteractiveauthentication permitrootlogin; do
  [ "$(sshd_value "$name")" = no ] || die "$name が no になりません。/etc/ssh/ の他の設定を確認してください。"
done
say "鍵でしか入れなくなりました。この画面は閉じずに、別の画面でもう一度入れることを確かめてください。"
echo "入れない時は、この画面で次を実行すると戻ります："
echo "  sudo rm /etc/ssh/sshd_config.d/10-honeypot-lock.conf && sudo systemctl reload ssh"
