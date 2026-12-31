"""Copy the honeypot's logs from the server to this computer, read-only, with the built-in sftp command."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "dashboard/data"
USER = "honeylog"
CURRENT = "events.jsonl"
LOG_FILE = re.compile(r"events\.jsonl(?:-\d{8}\.gz)?")
HOST = re.compile(r"[A-Za-z0-9][A-Za-z0-9.:-]*")


def command(host: str, port: int, key: Path) -> list[str]:
    if not HOST.fullmatch(host):
        raise ValueError(f"not a server address: {host}")
    target = f"{USER}@[{host}]" if ":" in host else f"{USER}@{host}"
    # "-b -" reads the commands from stdin and never stops to ask for a password.
    return ["sftp", "-b", "-", "-P", str(port), "-i", str(key), "-o", "IdentitiesOnly=yes", target]


def is_local_test(log: Path) -> bool:
    """A file written by a collector on this computer must not be mixed with real records."""
    if not log.exists():
        return False
    with log.open("rb") as file:
        first = file.readline(100_000)
    try:
        return json.loads(first).get("sensor") == "local"
    except (ValueError, AttributeError):
        return False


def store(incoming: Path, live: Path) -> list[str]:
    """Move the downloaded logs into place. Older days that the server already deleted stay here."""
    names = sorted(path.name for path in incoming.iterdir() if path.is_file() and LOG_FILE.fullmatch(path.name))
    if not names:
        return []
    live.mkdir(parents=True, exist_ok=True)
    if CURRENT not in names:
        # The server just started a new day: yesterday's records are now in a dated file.
        (live / CURRENT).unlink(missing_ok=True)
    for name in names:
        (incoming / name).replace(live / name)
    return names


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Copy the honeypot's logs from the server to this computer.")
    parser.add_argument("host", help="address of the server")
    parser.add_argument("--port", type=int, default=22, help="SSH port")
    parser.add_argument("--key", type=Path, default=Path.home() / ".ssh/honeypot_logs", help="private key for the logs")
    args = parser.parse_args(argv)

    live = DATA / "live"
    if is_local_test(live / CURRENT):
        print("stopped: dashboard/data/live holds a local test. Delete that folder first.", file=sys.stderr)
        return 1
    DATA.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="incoming-", dir=DATA) as folder:
        try:
            line = command(args.host, args.port, args.key)
            done = subprocess.run(line, cwd=folder, input=b"get /logs/events.jsonl*\n", stdout=subprocess.DEVNULL)
        except ValueError as error:
            print(f"stopped: {error}", file=sys.stderr)
            return 1
        except FileNotFoundError:
            print("stopped: the sftp command (OpenSSH) was not found", file=sys.stderr)
            return 1
        if done.returncode:
            print("stopped: the logs could not be copied (see the message above)", file=sys.stderr)
            return 1
        names = store(Path(folder), live)
    print(f"copied {len(names)} file(s) to dashboard/data/live" if names else "the server has no log yet")
    return 0


if __name__ == "__main__":
    sys.exit(main())
