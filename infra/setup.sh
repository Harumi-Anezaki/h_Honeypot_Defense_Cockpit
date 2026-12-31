#!/bin/bash
# Prepare an Ubuntu LTS server and start the honeypot, reachable from this server only.
# Run it again to update everything.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
export DEBIAN_FRONTEND=noninteractive

check_server() {
  local name version
  name=$(. /etc/os-release && echo "$ID")
  version=$(. /etc/os-release && echo "$VERSION_ID")
  case "$name $version" in
    "ubuntu 22.04" | "ubuntu 24.04" | "ubuntu 26.04") ;;
    *) die "対応しているのは Ubuntu 22.04、24.04、26.04 です（このサーバーは $name $version）。" ;;
  esac
  # Oracle's images depend on their own iptables rules to reach the boot disk; ufw can make them unbootable.
  if grep -qs OracleCloud /sys/class/dmi/id/chassis_asset_tag; then
    die "Oracle Cloud のサーバーでは、この設定で起動できなくなるおそれがあるため、対応していません。"
  fi
  case "$(systemd-detect-virt --container || true)" in
    none | "") ;;
    *) die "コンテナ型のVPSには対応していません。KVMなど、仮想マシン型のVPSを使ってください。" ;;
  esac
}

install_docker() {
  apt-get update
  apt-get upgrade -y
  apt-get install -y ca-certificates curl iptables ufw logrotate unattended-upgrades
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat >/etc/apt/sources.list.d/docker.sources <<SOURCE
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "$VERSION_CODENAME")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
SOURCE
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' \
    >/etc/apt/apt.conf.d/20auto-upgrades
}

create_users_and_folders() {
  local owner
  owner=$(getent passwd "$HONEYPOT_ID" | cut -d: -f1)
  [ -z "$owner" ] || [ "$owner" = honeypot ] || die "ユーザー番号 $HONEYPOT_ID が $owner に使われています。"
  getent group honeypot >/dev/null || groupadd --gid "$HONEYPOT_ID" honeypot
  getent passwd honeypot >/dev/null ||
    useradd --uid "$HONEYPOT_ID" --gid honeypot --no-create-home --home-dir / --shell /usr/sbin/nologin honeypot
  getent passwd honeylog >/dev/null ||
    useradd --gid honeypot --no-create-home --home-dir / --shell /usr/sbin/nologin honeylog
  # sshd accepts only a folder that belongs to root as the reader's top folder.
  install -d -o root -g root -m 0755 /srv/honeypot
  install -d -o honeypot -g honeypot -m 0750 "$LOGS"
}

set_firewall() {
  local port
  for port in $(sshd_value port); do ufw limit "$port/tcp"; done
  ufw default deny incoming
  ufw default deny outgoing
  # Name lookup, time, address renewal (DHCP) and updates. Nothing else may leave this server.
  ufw allow out 53
  ufw allow out 123/udp
  ufw allow out 67/udp
  ufw allow out 547/udp
  ufw allow out 80/tcp
  ufw allow out 443/tcp
  ufw --force enable
  install -m 0755 "$INFRA/firewall/honeypot-firewall.sh" /usr/local/sbin/honeypot-firewall
  install -m 0644 "$INFRA/firewall/honeypot-firewall.service" /etc/systemd/system/honeypot-firewall.service
  systemctl daemon-reload
  systemctl enable honeypot-firewall.service
  systemctl start honeypot-firewall.service
  /usr/local/sbin/honeypot-firewall # the service does nothing when it is already active
}

allow_log_reader() {
  local key="$INFRA/log-key.pub"
  if [ -f "$key" ]; then
    ssh-keygen -l -f "$key" >/dev/null || die "infra/log-key.pub が、SSHの公開鍵ではありません。"
    # Only the first line, without a Windows line ending.
    head -n 1 "$key" | tr -d '\r' | sed 's/^/restrict /' >/etc/ssh/honeypot-logs.keys
    chmod 0644 /etc/ssh/honeypot-logs.keys
  fi
  install_ssh_config 10-honeypot-logs.conf
}

need_root
check_server
say "1/6 更新と Docker の導入（数分かかります）"
install_docker
say "2/6 専用ユーザーとログ用フォルダー"
create_users_and_folders
say "3/6 ファイアウォール"
set_firewall
say "4/6 ログの切り替え"
install -m 0644 "$INFRA/logrotate/honeypot" /etc/logrotate.d/honeypot
say "5/6 ログを読むだけのSSHユーザー"
allow_log_reader
say "6/6 おとりの起動"
compose build --pull
compose up -d
say "準備ができました（$(publish_address) で待ち受け）。次は RUNBOOK.md の続きへ進んでください。"
[ ! -f /var/run/reboot-required ] || echo "更新を終えるには再起動が必要です：sudo reboot"
