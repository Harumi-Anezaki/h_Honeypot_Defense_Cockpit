#!/bin/bash
# Stop every connection that starts inside the honeypot container. Safe to run again at any time.
# ufw does not see container traffic, so the rules go into DOCKER-USER (to other machines) and
# INPUT (to this server). Replies to visitors are the only packets that may leave.
set -euo pipefail

BRIDGE=honeypot0
CHAIN=HONEYPOT-EGRESS

protect() {
  local ipt=$1
  # One transaction: there is no moment without rules, even when they are replaced.
  "$ipt-restore" -w --noflush <<RULES
*filter
:$CHAIN - [0:0]
-A $CHAIN -m conntrack --ctstate ESTABLISHED --ctdir REPLY -j RETURN
-A $CHAIN -p tcp --syn -m limit --limit 10/min -j LOG --log-prefix "honeypot-egress: "
-A $CHAIN -p udp -m conntrack --ctstate NEW -m limit --limit 10/min -j LOG --log-prefix "honeypot-egress: "
-A $CHAIN -j DROP
COMMIT
RULES
  # Docker keeps this chain when it already exists, so the rules can be in place before Docker starts.
  "$ipt" -w -n -L DOCKER-USER >/dev/null 2>&1 || "$ipt" -w -N DOCKER-USER
  local parent
  for parent in DOCKER-USER INPUT; do
    "$ipt" -w -C "$parent" -i "$BRIDGE" -j "$CHAIN" 2>/dev/null || "$ipt" -w -I "$parent" 1 -i "$BRIDGE" -j "$CHAIN"
  done
}

protect iptables
if [ -e /proc/net/if_inet6 ]; then protect ip6tables; fi
