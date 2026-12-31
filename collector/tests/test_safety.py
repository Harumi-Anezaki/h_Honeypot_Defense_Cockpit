"""The source may only use an allow-listed part of Python. This is what keeps "records only" true."""

import ast
import re
import unittest
from pathlib import Path

PACKAGE = Path(__file__).resolve().parent.parent / "honeypot"

ALLOWED_IMPORTS = {
    "argparse", "asyncio", "base64", "binascii", "collections", "dataclasses", "datetime", "ipaddress",
    "json", "os", "re", "signal", "sys", "time", "traceback", "urllib.parse", "__future__",
}  # fmt: skip
ALLOWED_ATTRIBUTES = {
    "os": {
        "O_APPEND", "O_CREAT", "O_WRONLY", "close", "environ", "fsdecode", "fstat", "makedirs", "open", "path",
        "stat", "write",
    },
    "sys": {"addaudithook", "platform", "stderr"},
    "asyncio": {
        "Event", "Server", "StreamReader", "StreamWriter", "create_task", "get_running_loop", "run", "sleep",
        "start_server", "timeout",
    },
    "signal": {"SIGTERM"},
}  # fmt: skip
FORBIDDEN_NAMES = {
    "eval", "exec", "compile", "__import__", "globals", "locals", "vars", "setattr", "delattr", "input",
    "breakpoint", "open",
}  # fmt: skip


def violations(source: str) -> list[str]:
    found = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            found += [f"import {a.name}" for a in node.names if a.name not in ALLOWED_IMPORTS or a.asname]
        elif isinstance(node, ast.ImportFrom) and node.level == 0:
            if node.module not in ALLOWED_IMPORTS:
                found.append(f"from {node.module}")
            allowed = ALLOWED_ATTRIBUTES.get(node.module or "")
            found += [f"from {node.module} import {a.name}" for a in node.names if allowed and a.name not in allowed]
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_NAMES:
            found.append(node.id)
        elif isinstance(node, ast.Attribute):
            if isinstance(node.value, ast.Name) and node.value.id in ALLOWED_ATTRIBUTES:
                if node.attr not in ALLOWED_ATTRIBUTES[node.value.id]:
                    found.append(f"{node.value.id}.{node.attr}")
            if node.attr.startswith("__") and node.attr.endswith("__"):
                found.append(node.attr)
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "getattr":
            # getattr(os, name) could reach anything, so only constant, harmless names are accepted.
            name = node.args[1].value if isinstance(node.args[1], ast.Constant) else None
            if name not in {"O_BINARY", "ipv4_mapped"}:
                found.append(f"getattr {name}")
    return found


class SourceSafetyTest(unittest.TestCase):
    def test_package_uses_only_the_allow_list(self):
        files = sorted(PACKAGE.rglob("*.py"))
        self.assertGreaterEqual(len(files), 8)
        for path in files:
            with self.subTest(path.name):
                self.assertEqual(violations(path.read_text(encoding="utf-8")), [])

    def test_checker_catches_forbidden_code(self):
        samples = (
            "import subprocess",
            "import socket",
            "import sqlite3",
            "import pickle",
            "import os as harmless",
            "from os import system",
            "from urllib.request import urlopen",
            "import urllib.request",
            "import os\nos.system('id')",
            "import os\nos.popen('id')",
            "import os\nos.execv('/bin/sh', [])",
            "import asyncio\nasyncio.create_subprocess_shell('id')",
            "import asyncio\nasyncio.open_connection('192.0.2.1', 80)",
            "eval(text)",
            "exec(text)",
            "compile(text, 'x', 'exec')",
            "__import__('subprocess')",
            "import os\ngetattr(os, 'system')('id')",
            "import os\ngetattr(os, name)('id')",
            "().__class__.__bases__",
            "open('/etc/passwd')",
        )
        for source in samples:
            with self.subTest(source):
                self.assertTrue(violations(source))


class ImageTest(unittest.TestCase):
    def test_image_adds_no_software_and_runs_as_a_normal_user(self):
        lines = (PACKAGE.parent / "Dockerfile").read_text("utf-8").splitlines()
        code = "\n".join(line for line in lines if not line.startswith("#"))
        self.assertNotRegex(code, r"\b(?:pip|apt|apt-get|curl|wget|ADD)\b")
        self.assertRegex(re.findall(r"^USER (.+)$", code, re.MULTILINE)[-1], r"^[1-9]\d*:[1-9]\d*$")


if __name__ == "__main__":
    unittest.main()
