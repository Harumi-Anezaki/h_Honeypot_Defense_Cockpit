"""The guard cannot be undone, so every check runs in its own child process."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

COLLECTOR = Path(__file__).resolve().parent.parent

CHILD = r"""
import ctypes, json, os, socket, subprocess, sys
sys.path.insert(0, sys.argv[1])
from honeypot import guard
from honeypot.http_parser import Request
from honeypot.recorder import Recorder

recorder = Recorder(sys.argv[2], sensor="test", max_bytes=10_000_000)
other = os.path.join(sys.argv[2], "other.txt")
listener = socket.create_server(("127.0.0.1", 0))
address = listener.getsockname()
code = compile("1 + 1", "x", "eval")
guard.arm(recorder.path)

attempts = {
    "os.system": lambda: os.system("echo x"),
    "os.popen": lambda: os.popen("echo x"),
    "subprocess": lambda: subprocess.run([sys.executable, "-V"]),
    "os.execv": lambda: os.execv(sys.executable, [sys.executable, "-V"]),
    "tcp connect": lambda: socket.socket().connect(address),
    "udp send": lambda: socket.socket(type=socket.SOCK_DGRAM).sendto(b"x", address),
    "dns lookup": lambda: socket.getaddrinfo("localhost", 80),
    "eval text": lambda: eval("1 + 1"),
    "eval code object": lambda: eval(code),
    "load library": lambda: ctypes.CDLL("example"),
    "read other file": lambda: open(__file__ if "__file__" in globals() else sys.executable, "rb"),
    "write other file": lambda: open(other, "w"),
    "delete log": lambda: os.remove(recorder.path),
    "rename log": lambda: os.rename(recorder.path, other),
}
result = {}
for name, attempt in attempts.items():
    try:
        attempt()
        result[name] = "allowed"
    except guard.GuardViolation:
        result[name] = "blocked"
    except Exception as error:
        result[name] = repr(error)
recorder.record(Request(method="GET", target="/", path="/"), ip="127.0.0.1", port=1, status=200)
print(json.dumps({"result": result, "recorded": recorder.recorded}))
"""


class GuardTest(unittest.TestCase):
    def test_dangerous_operations_are_refused_and_logging_still_works(self):
        with tempfile.TemporaryDirectory() as folder:
            done = subprocess.run(
                [sys.executable, "-c", CHILD, str(COLLECTOR), folder], capture_output=True, text=True, timeout=30
            )
            self.assertEqual(done.returncode, 0, done.stderr)
            report = json.loads(done.stdout)
            for name, outcome in report["result"].items():
                with self.subTest(name):
                    self.assertEqual(outcome, "blocked")
            self.assertEqual(report["recorded"], 1)
            self.assertEqual(len(Path(folder, "events.jsonl").read_text("ascii").splitlines()), 1)
            self.assertFalse(Path(folder, "other.txt").exists())
            self.assertIn("guard: blocked os.system", done.stderr)


if __name__ == "__main__":
    unittest.main()
