# Shared by the scripts in this folder.
# shellcheck shell=bash disable=SC2034
INFRA=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
LOGS=/srv/honeypot/logs
HONEYPOT_ID=10001

say() { printf '\n== %s\n' "$*"; }
die() { printf '\n中止しました：%s\n' "$*" >&2; exit 1; }
need_root() { [ "$(id -u)" = 0 ] || die "先頭に sudo を付けて実行してください。"; }
compose() { docker compose -f "$INFRA/compose.yaml" "$@"; }
sshd_value() { mkdir -p /run/sshd && sshd -T | awk -v name="$1" '$1 == name { print $2 }'; }

# Where the honeypot listens: 127.0.0.1:8080 (only this server) or 0.0.0.0:80 (public).
publish_address() {
  local value=""
  [ ! -f "$INFRA/.env" ] || value=$(sed -n 's/^HONEYPOT_PUBLISH=//p' "$INFRA/.env")
  echo "${value:-127.0.0.1:8080}"
}

# Check a new sshd setting before using it, so that a mistake cannot lock anybody out.
install_ssh_config() {
  local target=/etc/ssh/sshd_config.d/$1 backup
  backup=$(mktemp)
  [ ! -f "$target" ] || cp "$target" "$backup"
  install -m 0644 "$INFRA/ssh/$1" "$target"
  mkdir -p /run/sshd
  if ! sshd -t; then
    if [ -s "$backup" ]; then cp "$backup" "$target"; else rm -f "$target"; fi
    die "SSHの設定に問題があったため、元に戻しました。"
  fi
  rm -f "$backup"
  systemctl try-reload-or-restart ssh
}
