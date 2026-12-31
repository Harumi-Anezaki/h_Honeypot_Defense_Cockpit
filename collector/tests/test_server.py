"""Real connections over loopback. Time limits are shortened so the whole file takes a few seconds."""

import asyncio
import contextlib
import json
import tempfile
import unittest
from pathlib import Path

from honeypot.recorder import Recorder
from honeypot.server import HoneypotServer, Limits

FAST = Limits(request_seconds=0.6, close_seconds=0.5, max_connections=20, max_connections_per_ip=8)


async def hang_up(writer: asyncio.StreamWriter) -> None:
    writer.close()
    with contextlib.suppress(OSError):
        await writer.wait_closed()


class ServerTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.recorder = Recorder(self.folder.name, sensor="test", max_bytes=10_000_000)
        self.server = HoneypotServer(self.recorder, FAST)
        self.port = await self.server.start("127.0.0.1", 0)

    async def asyncTearDown(self):
        await self.server.stop()
        self.recorder.close()
        self.folder.cleanup()

    def events(self) -> list[dict]:
        lines = Path(self.folder.name, "events.jsonl").read_text("ascii").splitlines()
        return [json.loads(line) for line in lines]

    async def send(self, data: bytes, source="127.0.0.1", finish=False) -> bytes:
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port, local_addr=(source, 0))
        try:
            writer.write(data)
            if finish:
                writer.write_eof()
            return await asyncio.wait_for(reader.read(), 5)
        except ConnectionError:
            return b""  # the server may reset a connection it stopped reading from
        finally:
            await hang_up(writer)

    async def test_login_is_answered_and_recorded(self):
        body = b"log=admin&pwd=hunter2"
        head = b"POST /wp-login.php HTTP/1.1\r\nHost: x\r\nContent-Length: %d\r\n\r\n" % len(body)
        answer = await self.send(head + body)
        self.assertTrue(answer.startswith(b"HTTP/1.1 200 OK"))
        self.assertIn(b"incorrect", answer)
        self.assertNotIn(b"hunter2", answer)
        (event,) = self.events()
        self.assertEqual((event["username"], event["password"], event["category"]), ("admin", "hunter2", "auth_attempt"))
        self.assertEqual(event["status"], 200)

    async def test_source_address_comes_from_the_socket_not_from_headers(self):
        try:
            await self.send(b"GET / HTTP/1.1\r\nX-Forwarded-For: 192.0.2.99\r\n\r\n", source="127.0.110.5")
        except OSError:
            self.skipTest("this system only has 127.0.0.1")
        (event,) = self.events()
        self.assertEqual(event["src_ip"], "127.0.110.5")
        self.assertEqual(event["headers"]["x-forwarded-for"], "192.0.2.99")

    async def test_body_split_over_several_packets(self):
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        for part in (b"POST /admin HTTP/1.1\r\nContent-Le", b"ngth: 24\r\n\r", b"\nusername=ro", b"ot&password=x"):
            writer.write(part)
            await writer.drain()
            await asyncio.sleep(0.02)
        self.assertIn(b" 401 ", await reader.readline())
        await hang_up(writer)
        self.assertEqual(self.events()[0]["username"], "root")

    async def test_chunked_body_is_recorded_as_text(self):
        head = b"POST /login HTTP/1.1\r\nTransfer-Encoding: chunked\r\nX-Count: 0\r\n\r\n"
        self.assertIn(b" 401 ", await self.send(head + b"5\r\nhello\r\n0\r\n\r\n"))
        self.assertIn("hello", self.events()[0]["body"])

    async def test_limits(self):
        cases = {
            "header-too-large": (b"GET / HTTP/1.1\r\nX: " + b"a" * 40_000, b" 431 "),
            "body-too-large": (b"POST / HTTP/1.1\r\nContent-Length: 90000\r\n\r\n" + b"a" * 40_000, b" 413 "),
            "timeout": (b"GET /slow HTTP/1.1\r\nHost", b" 408 "),
            "not-http": (b"\x16\x03\x01\x02\x00\x01\x00", b" 400 "),
            "malformed": (b"GET /\r\n\r\n", b" 400 "),
        }
        answers = await asyncio.gather(*(self.send(data) for data, _ in cases.values()))
        for (problem, (_, status)), answer in zip(cases.items(), answers):
            with self.subTest(problem):
                self.assertTrue(status in answer[:20] or answer == b"", answer[:40])
        self.assertEqual({event["problem"] for event in self.events()}, set(cases))
        self.assertTrue(all(len(event["body"]) <= 4096 for event in self.events()))

    async def test_client_that_leaves_early(self):
        self.assertEqual(await self.send(b"", finish=True), b"")
        self.assertEqual(await self.send(b"GET /half", finish=True), b"")
        self.assertEqual({event["problem"] for event in self.events()}, {"no-request", "closed-early"})
        self.assertTrue(all(event["status"] is None for event in self.events()))

    async def test_too_many_connections_are_refused_and_service_recovers(self):
        idle = await asyncio.gather(*(asyncio.open_connection("127.0.0.1", self.port) for _ in range(30)))
        await asyncio.sleep(0.2)
        self.assertEqual(self.server.refused, 30 - FAST.max_connections_per_ip)
        await asyncio.gather(*(hang_up(writer) for _, writer in idle))
        await asyncio.sleep(FAST.request_seconds + 0.3)
        self.assertIn(b" 200 ", await self.send(b"GET / HTTP/1.1\r\n\r\n"))
        self.server.report_gaps()
        gaps = [event for event in self.events() if event["kind"] == "gap"]
        self.assertEqual(gaps[-1]["refused_connections"], 30 - FAST.max_connections_per_ip)

    async def test_burst_of_requests_is_fully_recorded(self):
        gate = asyncio.Semaphore(6)

        async def one(number: int) -> bytes:
            async with gate:
                return await self.send(b"GET /burst/%d HTTP/1.1\r\n\r\n" % number)

        answers = await asyncio.gather(*(one(number) for number in range(300)))
        self.assertTrue(all(b" 404 " in answer for answer in answers))
        self.assertEqual(len({event["path"] for event in self.events()}), 300)


if __name__ == "__main__":
    unittest.main()
