import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import fetch_logs


class FetchLogsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name)
        self.live = self.data / "live"
        patch = mock.patch.object(fetch_logs, "DATA", self.data)
        patch.start()
        self.addCleanup(patch.stop)

    def fetch(self, files: dict[str, str], code=0) -> int:
        def fake_sftp(line, cwd, **_):
            for name, text in files.items():
                Path(cwd, name).write_text(text)
            return mock.Mock(returncode=code)

        with mock.patch("fetch_logs.subprocess.run", fake_sftp), mock.patch("builtins.print"):
            return fetch_logs.main(["192.0.2.1"])

    def names(self) -> list[str]:
        return sorted(path.name for path in self.live.iterdir()) if self.live.exists() else []

    def test_new_files_replace_old_ones_and_older_days_stay(self):
        self.assertEqual(self.fetch({"events.jsonl": "1", "events.jsonl-20270101.gz": "a"}), 0)
        self.assertEqual(self.fetch({"events.jsonl": "2", "events.jsonl-20270102.gz": "b", "evil.exe": "x"}), 0)
        self.assertEqual(self.names(), ["events.jsonl", "events.jsonl-20270101.gz", "events.jsonl-20270102.gz"])
        self.assertEqual((self.live / "events.jsonl").read_text(), "2")

    def test_a_day_is_not_counted_twice_right_after_the_change(self):
        self.fetch({"events.jsonl": "1"})
        self.fetch({"events.jsonl-20270101.gz": "a"})
        self.assertEqual(self.names(), ["events.jsonl-20270101.gz"])

    def test_a_failed_copy_changes_nothing(self):
        self.fetch({"events.jsonl": "1"})
        self.assertEqual(self.fetch({"events.jsonl": "half"}, code=255), 1)
        self.assertEqual((self.live / "events.jsonl").read_text(), "1")

    def test_local_test_records_are_not_overwritten(self):
        self.live.mkdir()
        (self.live / "events.jsonl").write_text(json.dumps({"sensor": "local"}) + "\n")
        self.assertEqual(self.fetch({"events.jsonl": "1"}), 1)
        self.assertIn("local", (self.live / "events.jsonl").read_text())

    def test_address_cannot_be_an_option(self):
        for host in ("-oProxyCommand=calc", "a b", "user@host", ""):
            with self.subTest(host), self.assertRaises(ValueError):
                fetch_logs.command(host, 22, Path("key"))
        self.assertEqual(fetch_logs.command("2001:db8::1", 22, Path("key"))[-1], "honeylog@[2001:db8::1]")


if __name__ == "__main__":
    unittest.main()
