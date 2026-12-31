"""Split received bytes into strings. Nothing here acts on the content."""

from __future__ import annotations

import base64
import binascii
import json
from dataclasses import dataclass
from urllib.parse import parse_qsl

MAX_HEADERS = 100
MAX_FORM_FIELDS = 100

USERNAME_FIELDS = frozenset(
    {"log", "user", "username", "user_name", "userid", "login", "loginname", "uname", "account", "email", "pma_username"}
)
PASSWORD_FIELDS = frozenset({"pwd", "pass", "password", "passwd", "psw", "user_pass", "pma_password"})


def to_text(data: bytes) -> str:
    """Decode without ever failing: UTF-8 when valid, otherwise one character per byte."""
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return data.decode("latin-1")


@dataclass(frozen=True)
class Request:
    method: str = ""
    target: str = ""
    path: str = ""
    query: str = ""
    version: str = ""
    headers: tuple[tuple[str, str], ...] = ()
    body: bytes = b""
    # Why the request is incomplete or unusual: "not-http", "malformed", "timeout",
    # "closed-early", "header-too-large", "body-too-large", "no-request" or None.
    problem: str | None = None

    def header(self, name: str) -> str:
        wanted = name.lower()
        for key, value in self.headers:
            if key == wanted:
                return value
        return ""


def looks_like_http(data: bytes) -> bool:
    """HTTP methods start with a letter. TLS, SSH banners from tools, RDP and so on mostly do not."""
    return bool(data) and (65 <= data[0] <= 90 or 97 <= data[0] <= 122)


def head_length(data: bytes | bytearray, start: int = 0) -> int:
    """Length of the head including the blank line, or -1 while it is still incomplete.

    `start` skips bytes that were already searched, so a client sending one byte at a time stays cheap.
    """
    found = ((data.find(mark, start), len(mark)) for mark in (b"\r\n\r\n", b"\n\n"))
    return min((position + size for position, size in found if position >= 0), default=-1)


def split_target(target: str) -> tuple[str, str]:
    path, _, query = target.partition("?")
    return path, query


def parse_head(head: bytes) -> Request:
    lines = to_text(head).replace("\r\n", "\n").split("\n")
    parts = lines[0].split(" ")
    method = parts[0]
    target = " ".join(parts[1:-1]) if len(parts) >= 3 else "".join(parts[1:2])
    version = parts[-1] if len(parts) >= 3 else ""
    path, query = split_target(target)

    headers: list[tuple[str, str]] = []
    for line in lines[1:]:
        if not line or len(headers) >= MAX_HEADERS:
            break
        name, colon, value = line.partition(":")
        if colon:
            headers.append((name.strip().lower(), value.strip()))

    well_formed = method.isalpha() and bool(target) and version.startswith("HTTP/")
    return Request(
        method=method,
        target=target,
        path=path,
        query=query,
        version=version,
        headers=tuple(headers),
        problem=None if well_formed else "malformed",
    )


def content_length(request: Request) -> int:
    value = request.header("content-length")
    return int(value) if value.isascii() and value.isdigit() and len(value) <= 12 else 0


def is_chunked(request: Request) -> bool:
    return "chunked" in request.header("transfer-encoding").lower()


def _from_pairs(pairs: list[tuple[str, str]]) -> tuple[str | None, str | None]:
    username = password = None
    for name, value in pairs:
        key = name.lower()
        if username is None and key in USERNAME_FIELDS:
            username = value
        elif password is None and key in PASSWORD_FIELDS:
            password = value
    return username, password


def _form_pairs(text: str) -> list[tuple[str, str]]:
    try:
        return parse_qsl(text, keep_blank_values=True, max_num_fields=MAX_FORM_FIELDS)
    except ValueError:
        return []


def _json_pairs(text: str) -> list[tuple[str, str]]:
    try:
        data = json.loads(text)
    except (ValueError, RecursionError):
        return []
    if not isinstance(data, dict):
        return []
    return [(key, str(value)) for key, value in data.items() if isinstance(value, (str, int))]


def _basic_auth(request: Request) -> tuple[str | None, str | None]:
    scheme, _, token = request.header("authorization").partition(" ")
    if scheme.lower() != "basic":
        return None, None
    try:
        decoded = to_text(base64.b64decode(token.strip(), validate=True))
    except (binascii.Error, ValueError):
        return None, None
    username, colon, password = decoded.partition(":")
    return (username, password) if colon else (None, None)


def extract_credentials(request: Request) -> tuple[str | None, str | None]:
    """Find a submitted ID and password: Basic auth, then the body, then the query string."""
    username, password = _basic_auth(request)
    if username is not None:
        return username, password

    body = to_text(request.body).strip()
    pairs = _json_pairs(body) if body.startswith("{") else _form_pairs(body)
    username, password = _from_pairs(pairs)
    if username is None and password is None:
        username, password = _from_pairs(_form_pairs(request.query))
    return username, password
