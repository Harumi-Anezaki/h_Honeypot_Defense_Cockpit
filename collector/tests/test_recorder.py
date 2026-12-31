import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from honeypot.http_parser import Request
from honeypot.recorder import Recorder, normalise_ip

HOSTILE = "\x1b[31m\u202e\r\n{\"kind\":\"event\"}\n\x00<script>"


class RecorderTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.log = Path(self.folder.name, "events.jsonl")

    def recorder(self, max_bytes=10_000_000) -> Recorder:
        recorder = Recorder(self.folder.name, sensor="test", max_bytes=max_bytes)
        self.addCleanup(recorder.close)
        return recorder

    def write(self, recorder: Recorder, path="/", body=b""):
        recorder.record(Request(method="GET", target=path, path=path, body=body), ip="192.0.2.7", port=5, status=200)

    def lines(self, path=None) -> list[dict]:
        return [json.loads(line) for line in (path or self.log).read_text("ascii").splitlines()]

    def test_hostile_text_stays_on_one_line_and_round_trips(self):
        self.write(self.recorder(), HOSTILE, HOSTILE.encode())
        (event,) = self.lines()
        self.assertEqual((event["path"], event["body"], event["src_ip"]), (HOSTILE, HOSTILE, "192.0.2.7"))

    def test_long_fields_are_clipped_and_noted(self):
        self.write(self.recorder(), "/" + "a" * 5000, b"b" * 9000)
        (event,) = self.lines()
        self.assertEqual((len(event["path"]), len(event["body"]), event["body_bytes"]), (2048, 4096, 9000))
        self.assertEqual(event["truncated"], ["path", "body"])

    def test_a_flood_stops_at_the_limit_and_is_counted(self):
        recorder = self.recorder(max_bytes=5000)
        for _ in range(200):
            self.write(recorder)
        self.assertLessEqual(self.log.stat().st_size, 5000)
        self.assertEqual(recorder.recorded + recorder.suppressed, 200)
        self.assertGreater(recorder.suppressed, 0)

    @unittest.skipIf(os.name == "nt", "Windows cannot rename a file that is open")
    def test_follows_a_renamed_file(self):
        recorder = self.recorder()
        self.write(recorder, "/before")
        rotated = self.log.with_name("events.jsonl-20261231")
        self.log.rename(rotated)
        self.write(recorder, "/after")
        self.assertEqual([e["path"] for e in self.lines(rotated)], ["/before"])
        self.assertEqual([e["path"] for e in self.lines()], ["/after"])

    def test_gap_note_waits_for_room_and_then_resets_the_counter(self):
        recorder = self.recorder()
        self.write(recorder)
        recorder.max_bytes = self.log.stat().st_size  # full from here on
        for _ in range(4):
            self.write(recorder)
        self.assertFalse(recorder.record_gap(refused_connections=3))
        self.assertEqual(recorder.suppressed, 4)
        self.log.write_bytes(b"")  # what a rotation with copytruncate leaves behind
        self.assertTrue(recorder.record_gap(refused_connections=3))
        (gap,) = self.lines()
        self.assertEqual((gap["kind"], gap["suppressed"], gap["refused_connections"]), ("gap", 4, 3))
        self.assertEqual(recorder.suppressed, 0)

    def test_records_the_disk_refuses_are_counted_and_logging_recovers(self):
        recorder = self.recorder()
        with mock.patch("honeypot.recorder.os.write", side_effect=OSError(28, "No space left on device")):
            self.write(recorder)
        rotated_away = mock.patch("honeypot.recorder.os.stat", side_effect=FileNotFoundError)
        with rotated_away, mock.patch("honeypot.recorder.os.open", side_effect=PermissionError):
            self.write(recorder)
        self.write(recorder, "/later")
        self.assertEqual((recorder.recorded, recorder.suppressed), (1, 2))
        self.assertEqual([event["path"] for event in self.lines()], ["/later"])

    def test_ip_is_normalised(self):
        self.assertEqual(normalise_ip("::ffff:192.0.2.1"), "192.0.2.1")
        self.assertEqual(normalise_ip("2001:db8::1"), "2001:db8::1")
        self.assertEqual(normalise_ip("not an address"), "")


if __name__ == "__main__":
    unittest.main()
