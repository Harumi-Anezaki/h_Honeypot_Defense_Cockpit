"""Append one JSON line per request. Input is stored as escaped text and never interpreted."""

from __future__ import annotations

import ipaddress
import json
import os
from datetime import datetime, timezone

from .classifier import RULESET_VERSION, classify
from .http_parser import Request, extract_credentials, to_text

SCHEMA_VERSION = 1
LOG_NAME = "events.jsonl"
LOGGED_HEADERS = ("host", "referer", "content-type", "accept-language", "x-forwarded-for")
TEXT_LIMITS = {"path": 2048, "query": 2048, "user_agent": 512, "username": 256, "password": 256, "body": 4096}
HEADER_LIMIT = 256


def timestamp(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def normalise_ip(address: str) -> str:
    """Write an IPv4 client that arrived over an IPv6 socket (::ffff:192.0.2.1) as plain IPv4."""
    try:
        parsed = ipaddress.ip_address(address.partition("%")[0])
    except ValueError:
        return ""
    mapped = getattr(parsed, "ipv4_mapped", None)
    return str(mapped or parsed)


def build_event(
    request: Request, *, ip: str, port: int, status: int | None, sensor: str, moment: datetime, sequence: int
) -> dict:
    username, password = extract_credentials(request)
    fields = {
        "path": request.path,
        "query": request.query,
        "user_agent": request.header("user-agent"),
        "username": username,
        "password": password,
        "body": to_text(request.body),
    }
    truncated = [name for name, value in fields.items() if value is not None and len(value) > TEXT_LIMITS[name]]
    clipped = {name: value if value is None else value[: TEXT_LIMITS[name]] for name, value in fields.items()}
    result = classify(request)
    return {
        "v": SCHEMA_VERSION,
        "kind": "event",
        "id": f"{int(moment.timestamp() * 1000):x}-{sequence:x}",
        "ts": timestamp(moment),
        "sensor": sensor,
        "src_ip": normalise_ip(ip),
        "src_port": port,
        "method": request.method[:16],
        **clipped,
        "headers": {name: request.header(name)[:HEADER_LIMIT] for name in LOGGED_HEADERS if request.header(name)},
        "body_bytes": len(request.body),
        "status": status,
        "problem": request.problem,
        "category": result.category,
        "rules": list(result.rules),
        "ruleset": RULESET_VERSION,
        "truncated": truncated,
    }


def encode(record: dict) -> bytes:
    """One ASCII line. Control characters, line breaks and bidi marks all become \\uXXXX."""
    return json.dumps(record, ensure_ascii=True, separators=(",", ":")).encode("ascii") + b"\n"


class Recorder:
    """Appends to a single file and follows it when logrotate renames it.

    When the file reaches `max_bytes`, records are only counted until the file is rotated, so a flood
    of requests cannot fill the disk.
    """

    def __init__(self, log_dir: str, sensor: str, max_bytes: int):
        os.makedirs(log_dir, exist_ok=True)
        self.path = os.path.abspath(os.path.join(log_dir, LOG_NAME))
        self.sensor = sensor
        self.max_bytes = max_bytes
        self.recorded = 0
        self.suppressed = 0
        self._sequence = 0
        self._fd = -1
        self._open()

    def _open(self) -> None:
        """Switch to the file now at `path`. If it cannot be opened, the previous one stays in use."""
        opened = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | getattr(os, "O_BINARY", 0), 0o640)
        if self._fd >= 0:
            os.close(self._fd)
        self._fd = opened
        info = os.fstat(self._fd)
        self._identity = (info.st_dev, info.st_ino)
        self._size = info.st_size

    def _follow_rotation(self) -> None:
        try:
            info = os.stat(self.path)
            if (info.st_dev, info.st_ino) == self._identity:
                self._size = info.st_size
                return
        except FileNotFoundError:
            pass
        self._open()

    def _append(self, record: dict) -> bool:
        """Returns False when the record was not stored: no room under the limit, or the disk refused it."""
        line = encode(record)
        try:
            self._follow_rotation()
            if self._size + len(line) > self.max_bytes:
                return False
            return os.write(self._fd, line) == len(line)
        except OSError:
            return False

    def record(self, request: Request, *, ip: str, port: int, status: int | None) -> None:
        self._sequence += 1
        event = build_event(
            request,
            ip=ip,
            port=port,
            status=status,
            sensor=self.sensor,
            moment=datetime.now(timezone.utc),
            sequence=self._sequence,
        )
        if self._append(event):
            self.recorded += 1
        else:
            self.suppressed += 1

    def record_gap(self, refused_connections: int) -> bool:
        """Note what is missing from the log. Returns True once the note has been written."""
        written = self._append(
            {
                "v": SCHEMA_VERSION,
                "kind": "gap",
                "ts": timestamp(datetime.now(timezone.utc)),
                "sensor": self.sensor,
                "suppressed": self.suppressed,
                "refused_connections": refused_connections,
            }
        )
        if written:
            self.suppressed = 0
        return written

    def close(self) -> None:
        os.close(self._fd)
