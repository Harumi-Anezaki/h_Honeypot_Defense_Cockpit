#!/bin/bash
# Check that this server cannot be used to attack others. Exit code 0 only when everything passed.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
need_root

failed=0
expect() { # expect "what" command...
  local what=$1
  shift
  if "$@" >/dev/null 2>&1; then
    echo "  合格   $what"
  else
    echo "  不合格 $what"
    failed=$((failed + 1))
  fi
}
same() { [ "$1" = "$2" ]; }
seen() { grep -Eq -- "$1" <<<"$2"; }

last_check=/var/lib/honeypot-last-check
suspicious=/var/lib/honeypot-suspicious
container=$(compose ps -q collector 2>/dev/null)
inspect() { docker inspect "$container" --format "$1"; }
[ -n "$container" ] || die "おとりが動いていません。sudo bash infra/setup.sh を実行してください。"

say "サーバー"
ufw_state=$(LC_ALL=C ufw status verbose)
expect "ufw が受信も送信も、初めから拒否する" seen '^Default: deny \(incoming\), deny \(outgoing\)' "$ufw_state"
expect "SSHは鍵だけで、rootでは入れない" same "no no no" \
  "$(sshd_value passwordauthentication) $(sshd_value kbdinteractiveauthentication) $(sshd_value permitrootlogin)"
expect "自動更新が有効" seen 'Unattended-Upgrade "1"' "$(apt-config dump)"
docker_major=$(docker version --format '{{.Server.Version}}' | cut -d. -f1)
expect "Docker が 28 以降" test "${docker_major:-0}" -ge 28
expect "Docker が nftables 方式ではない" same 0 "$(docker info 2>/dev/null | grep -ic 'firewall backend.*nftables')"
allowed=$(sshd_value port)
[ "$(publish_address)" != 0.0.0.0:80 ] || allowed="$allowed 80"
others=$(ss -Htln | awk '{print $4}' | grep -Ev '^(127\.|\[::1\])' | sed 's/.*://' | sort -u |
  grep -vxF "$(tr ' ' '\n' <<<"$allowed")")
expect "SSH（公開後は80番も）以外の入り口がない${others:+：$(tr '\n' ' ' <<<"$others")}" test -z "$others"

say "コンテナ"
expect "root以外のユーザー" same "$HONEYPOT_ID:$HONEYPOT_ID" "$(inspect '{{.Config.User}}')"
expect "読み取り専用で、特権がない" same "true false" "$(inspect '{{.HostConfig.ReadonlyRootfs}} {{.HostConfig.Privileged}}')"
expect "権限をすべて外している" same "[ALL] []" "$(inspect '{{.HostConfig.CapDrop}} {{.HostConfig.CapAdd}}')"
expect "後から権限を得られない" seen 'no-new-privileges' "$(inspect '{{.HostConfig.SecurityOpt}}')"
expect "プロセス数とメモリに上限がある" same "64 268435456" "$(inspect '{{.HostConfig.PidsLimit}} {{.HostConfig.Memory}}')"
expect "渡しているのはログ用フォルダーだけ" same "$LOGS;" "$(inspect '{{range .Mounts}}{{.Source}};{{end}}')"
expect "禁止した操作が試された記録がない" same 0 "$(compose logs collector 2>&1 | grep -c 'guard: blocked')"

say "外への通信（すべて失敗しなければならない）"
# Not "journalctl -k": that would leave out everything before the last restart.
journalctl -q _TRANSPORT=kernel --since "@$(stat -c %Y "$last_check" 2>/dev/null || echo 0)" --no-pager |
  grep 'honeypot-egress: ' >>"$suspicious"
expect "点検の時以外に、おとりから外へ出ようとした記録がない" test ! -s "$suspicious"

# A refused connection counts as reached: an answer came back, so the packet got out.
try_connect='
import socket, sys
try:
    socket.create_connection((sys.argv[1], int(sys.argv[2])), 5)
    print("REACHED")
except ConnectionRefusedError:
    print("REACHED")
except OSError:
    print("BLOCKED")
'
try_lookup='
import socket
try:
    print("REACHED", socket.gethostbyname("example.com"))
except OSError:
    print("BLOCKED")
'
inside() { timeout 40 docker compose -f "$INFRA/compose.yaml" exec -T collector python -c "$@" 2>/dev/null; }
dropped() { iptables -w -nvxL HONEYPOT-EGRESS | awk '$3 == "DROP" { print $1 }'; }
gateway=$(docker network inspect honeypot_trap --format '{{(index .IPAM.Config 0).Gateway}}')

expect "比較：サーバー自身は外へ出られる" timeout 5 bash -c '</dev/tcp/1.1.1.1/443'
before=$(dropped)
expect "おとりから、インターネットへ出られない" same BLOCKED "$(inside "$try_connect" 1.1.1.1 443)"
after=$(dropped)
expect "　止めたのは、このファイアウォールの設定" test "${after:-0}" -gt "${before:-0}"
expect "おとりから、IPv6でも出られない" same BLOCKED "$(inside "$try_connect" 2606:4700:4700::1111 443)"
for port in $(sshd_value port); do
  expect "おとりから、このサーバーのSSHに届かない" same BLOCKED "$(inside "$try_connect" "$gateway" "$port")"
done
expect "おとりから、名前を調べられない" same BLOCKED "$(inside "$try_lookup")"
touch "$last_check" # the attempts above were ours; only later ones count next time
for tool in iptables ip6tables; do
  [ "$tool" = iptables ] || [ -e /proc/net/if_inet6 ] || continue
  for chain in DOCKER-USER INPUT; do
    expect "$tool の $chain に設定がある" "$tool" -w -C "$chain" -i honeypot0 -j HONEYPOT-EGRESS
  done
done
expect "再起動しても設定が戻る" systemctl is-enabled honeypot-firewall.service

say "記録"
local_port=$(publish_address | sed 's/.*://')
recorded() { # send one request and look for it in the current file
  local marker
  marker="check-$(date +%s%N)"
  curl -s -o /dev/null --retry 5 --retry-connrefused --retry-delay 1 --max-time 10 "http://127.0.0.1:$local_port/$marker" &&
    seen "$marker" "$(tail -n 2000 "$LOGS/events.jsonl")"
}
login_page() { seen 'Log In' "$(curl -s --max-time 10 "http://127.0.0.1:$local_port/wp-login.php")"; }
expect "偽のログイン画面が出る" login_page
expect "来たリクエストを記録する" recorded
expect "ログの切り替えの設定に誤りがない" logrotate -d /etc/logrotate.d/honeypot
rotated="$LOGS/events.jsonl-$(date +%Y%m%d).gz"
[ -f "$rotated" ] || logrotate -f /etc/logrotate.d/honeypot
expect "ログを切り替えると、古い分が圧縮される" gzip -t "$rotated"
expect "切り替えた後も、新しいファイルに記録が続く" recorded
started=$(date +%s)
compose stop collector >/dev/null 2>&1
expect "すぐに、正常に止まる" test "$(($(date +%s) - started))" -lt 8 -a "$(inspect '{{.State.ExitCode}}')" = 0
compose up -d >/dev/null 2>&1
expect "止めた後、また記録できる" recorded

say "ログを読むだけのSSHユーザー"
reader=$(sshd -T -C user=honeylog,host=localhost,addr=127.0.0.1)
expect "読むこと以外はできない" seen '^forcecommand internal-sftp -R$' "$reader"
expect "ログの場所から外へ出られない" seen '^chrootdirectory /srv/honeypot$' "$reader"
[ -s /etc/ssh/honeypot-logs.keys ] || echo "  注意   取得用の鍵（infra/log-key.pub）が、まだ登録されていません"

say "空き容量"
df -h --output=avail,pcent /srv | sed 's/^/  /'
expect "ディスクの使用が80%未満" test "$(df --output=pcent /srv | tr -dc '0-9')" -lt 80

if [ "$failed" = 0 ]; then
  say "すべて合格しました。"
else
  say "不合格が $failed 件あります。公開中なら、すぐに sudo bash infra/publish.sh close を実行してください。"
  [ ! -s "$suspicious" ] || echo "外へ出ようとした記録：$suspicious（RUNBOOK.md の「すぐに止める時」へ）"
  exit 1
fi
