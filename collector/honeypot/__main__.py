"""Command line entry point: python -m honeypot"""

from __future__ import annotations

import argparse
import asyncio
import os
import signal
import sys

from . import guard
from .recorder import Recorder
from .server import HoneypotServer

LOOPBACK = ("127.0.0.1", "::1", "localhost")
MAX_LOG_BYTES = 200 * 1024 * 1024


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    env = os.environ
    parser = argparse.ArgumentParser(prog="honeypot", description="Low-interaction HTTP honeypot (records only).")
    parser.add_argument("--host", default=env.get("HONEYPOT_HOST", "127.0.0.1"), help="default: 127.0.0.1")
    parser.add_argument("--port", type=int, default=int(env.get("HONEYPOT_PORT", "8080")), help="default: 8080")
    parser.add_argument("--log-dir", default=env.get("HONEYPOT_LOG_DIR", "logs"), help="default: ./logs")
    parser.add_argument("--sensor", default=env.get("HONEYPOT_SENSOR", "local"), help="name written to every record")
    return parser.parse_args(argv)


async def run(args: argparse.Namespace) -> None:
    recorder = Recorder(args.log_dir, sensor=args.sensor, max_bytes=MAX_LOG_BYTES)
    server = HoneypotServer(recorder)
    port = await server.start(args.host, args.port)

    stopping = asyncio.Event()
    if sys.platform != "win32":
        asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, stopping.set)

    if args.host not in LOOPBACK:
        print("warning: listening on a non-loopback address; read SECURITY.md first", flush=True)
    guard.arm(recorder.path)
    print(f"honeypot listening on {args.host}:{port}, writing {recorder.path}", flush=True)

    reporter = asyncio.create_task(server.report_gaps_forever())
    try:
        await stopping.wait()
    finally:
        reporter.cancel()
        await server.stop()
        recorder.close()


def main() -> None:
    try:
        asyncio.run(run(parse_args()))
    except KeyboardInterrupt:
        print("honeypot stopped", flush=True)


if __name__ == "__main__":
    main()
