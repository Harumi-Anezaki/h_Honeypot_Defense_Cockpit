"""The server settings that keep the honeypot from being used against others must stay in place."""

import re
import unittest
from pathlib import Path

INFRA = Path(__file__).resolve().parent.parent.parent / "infra"


def read(name: str) -> str:
    text = (INFRA / name).read_text("utf-8")
    return "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))


class InfraTest(unittest.TestCase):
    def test_container_limits(self):
        compose = read("compose.yaml")
        for needed in (
            'user: "10001:10001"', "read_only: true", "cap_drop: [ALL]", "no-new-privileges:true", "pids_limit:",
            "mem_limit:", "enable_ipv6: false", 'dns: ["127.0.0.1"]', "${HONEYPOT_PUBLISH:-127.0.0.1:8080}:8080",
        ):  # fmt: skip
            self.assertIn(needed, compose)
        self.assertNotRegex(compose, r"privileged|cap_add|docker\.sock|network_mode|\bpid:")
        self.assertEqual(re.findall(r"volumes: (.+)", compose), ['["/srv/honeypot/logs:/logs"]'])

    def test_names_agree(self):
        bridge = re.search(r"bridge\.name: (\S+)", read("compose.yaml"))[1]
        self.assertIn(f"BRIDGE={bridge}\n", read("firewall/honeypot-firewall.sh"))
        self.assertIn(f"-i {bridge} -j HONEYPOT-EGRESS", read("check.sh"))
        self.assertIn("/srv/honeypot/logs/events.jsonl {", read("logrotate/honeypot"))

    def test_only_replies_may_leave_and_the_last_rule_drops(self):
        rules = re.findall(r"^-A \$CHAIN (.+)$", read("firewall/honeypot-firewall.sh"), re.MULTILINE)
        passing = [rule for rule in rules if "LOG" not in rule and not rule.endswith("DROP")]
        self.assertEqual(passing, ["-m conntrack --ctstate ESTABLISHED --ctdir REPLY -j RETURN"])
        self.assertEqual(rules[-1], "-j DROP")

    def test_nothing_is_public_before_the_check(self):
        self.assertNotIn("0.0.0.0", read("setup.sh"))
        publish = read("publish.sh")
        self.assertLess(publish.index("check.sh"), publish.index("0.0.0.0:80"))

    def test_files_have_linux_line_endings(self):
        for path in INFRA.rglob("*"):
            if path.is_file():
                with self.subTest(path.name):
                    self.assertNotIn(b"\r", path.read_bytes())


if __name__ == "__main__":
    unittest.main()
