"""Accept a connection, read one bounded request, answer with a fixed page, record it, close."""

from __future__ import annotations

import asyncio
from collections import Counter
from dataclasses import dataclass, replace

from . import decoys
from .http_parser import Request, content_length, head_length, is_chunked, looks_like_http, parse_head
from .recorder import Recorder

CHUNK = 4096


@dataclass(frozen=True)
class Limits:
    max_header_bytes: int = 16 * 1024
    max_body_bytes: int = 16 * 1024
    request_seconds: float = 10.0
    close_seconds: float = 2.0
    max_connections: int = 128
    max_connections_per_ip: int = 16
    gap_report_seconds: float = 60.0


class HoneypotServer:
    def __init__(self, recorder: Recorder, limits: Limits = Limits()):
        self.recorder = recorder
        self.limits = limits
        self.refused = 0
        self._active: Counter[str] = Counter()
        self._server: asyncio.Server | None = None

    async def start(self, host: str, port: int) -> int:
        self._server = await asyncio.start_server(self._on_connection, host, port, backlog=256)
        return self._server.sockets[0].getsockname()[1]

    async def stop(self) -> None:
        if self._server is not None:
            self._server.close()
            self.report_gaps()

    async def report_gaps_forever(self) -> None:
        while True:
            await asyncio.sleep(self.limits.gap_report_seconds)
            self.report_gaps()

    def report_gaps(self) -> None:
        if (self.refused or self.recorder.suppressed) and self.recorder.record_gap(self.refused):
            self.refused = 0

    async def _on_connection(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        ip, port = (writer.get_extra_info("peername") or ("", 0))[:2]
        limits = self.limits
        if self._active.total() >= limits.max_connections or self._active[ip] >= limits.max_connections_per_ip:
            self.refused += 1
            writer.transport.abort()
            return
        self._active[ip] += 1
        try:
            await self._serve(reader, writer, ip, port)
        except OSError:
            pass  # the client went away; there is nobody left to answer
        finally:
            await self._close(writer)
            self._active[ip] -= 1
            if not self._active[ip]:
                del self._active[ip]

    async def _serve(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, ip: str, port: int) -> None:
        raw = bytearray()
        try:
            async with asyncio.timeout(self.limits.request_seconds):
                request = await self._read_request(reader, raw)
        except TimeoutError:
            request = self._to_request(raw, "timeout")
        except ConnectionError:
            request = self._to_request(raw, "closed-early")

        page = decoys.choose_page(request)
        self.recorder.record(request, ip=ip, port=port, status=page.status if page else None)
        if page is not None:
            writer.write(decoys.render(page, head_only=request.method == "HEAD"))
            async with asyncio.timeout(self.limits.close_seconds):
                await writer.drain()

    async def _read_request(self, reader: asyncio.StreamReader, raw: bytearray) -> Request:
        """Fill `raw` within the limits. The caller still owns it if the time runs out."""
        limits = self.limits
        searched = 0
        while (length := head_length(raw, searched)) < 0:
            if raw and not looks_like_http(raw):
                return self._to_request(raw, "not-http")
            if len(raw) > limits.max_header_bytes:
                return self._to_request(raw, "header-too-large")
            chunk = await reader.read(CHUNK)
            if not chunk:
                return self._to_request(raw, "closed-early")
            searched = max(0, len(raw) - 3)  # the blank line may straddle two chunks
            raw += chunk
        if length > limits.max_header_bytes:
            return self._to_request(raw, "header-too-large")

        head = parse_head(bytes(raw[:length]))
        if head.problem:
            return self._to_request(raw, head.problem)
        chunked = is_chunked(head)
        expected = limits.max_body_bytes + 1 if chunked else content_length(head)
        while (received := len(raw) - length) < expected:
            if received > limits.max_body_bytes or (chunked and received >= 5 and raw.endswith(b"0\r\n\r\n")):
                break
            chunk = await reader.read(CHUNK)
            if not chunk:
                return self._to_request(raw, "closed-early")
            raw += chunk
        return self._to_request(raw, "body-too-large" if len(raw) - length > limits.max_body_bytes else None)

    def _to_request(self, raw: bytearray, problem: str | None) -> Request:
        """Turn whatever arrived into a request, keeping the note about what was wrong with it."""
        if not raw:
            return Request(problem="no-request")
        if problem == "not-http":
            return Request(body=bytes(raw[: self.limits.max_body_bytes]), problem=problem)
        length = head_length(raw)
        head = parse_head(bytes(raw if length < 0 else raw[:length]))
        body = b"" if length < 0 else bytes(raw[length : length + self.limits.max_body_bytes])
        return replace(head, body=body, problem=problem)

    async def _close(self, writer: asyncio.StreamWriter) -> None:
        try:
            writer.close()
            async with asyncio.timeout(self.limits.close_seconds):
                await writer.wait_closed()
        except OSError:  # includes TimeoutError
            writer.transport.abort()
