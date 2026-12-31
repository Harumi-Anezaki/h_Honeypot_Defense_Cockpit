"""Send sample requests to a collector running on this computer and check its answers.

The destination is fixed to 127.0.0.1 and cannot be changed, so this cannot be pointed at anyone else.
"""

from __future__ import annotations

import argparse
import random
import socket
import sys
from collections import Counter

import samples

TARGET = "127.0.0.1"
MARKER = "zq7marker"


def send(port: int, raw: bytes, source: str) -> bytes:
    with socket.socket() as connection:
        connection.settimeout(15)
        try:
            connection.bind((source, 0))
        except OSError:
            pass  # some systems only have 127.0.0.1; every request then shows the same address
        connection.connect((TARGET, port))
        connection.sendall(raw)
        answer = b""
        while chunk := connection.recv(65536):
            answer += chunk
        return answer


def main() -> int:
    parser = argparse.ArgumentParser(description="Send sample requests to a collector on this computer.")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--visits", type=int, default=40, help="number of simulated visitors")
    parser.add_argument("--seed", type=int, default=None)
    args = parser.parse_args()

    rng = random.Random(args.seed)
    statuses: Counter[str] = Counter()
    reflected = 0
    try:
        for _ in range(args.visits):
            index = rng.randrange(len(samples.COUNTRIES))
            source = f"127.{100 + index}.0.{rng.randint(1, 254)}"
            behaviour, _, (low, high) = rng.choices(samples.PROFILES, [share for _, share, _ in samples.PROFILES])[0]
            for _ in range(min(rng.randint(low, high), 8)):
                statuses[send(args.port, behaviour(rng), source).split(b" ", 2)[1].decode()] += 1
        for raw in samples.DISPLAY_TESTS:
            statuses[send(args.port, raw, TARGET).split(b" ", 2)[1].decode()] += 1
        for path in ("/wp-login.php", "/admin", "/phpmyadmin/index.php", f"/{MARKER}"):
            body = f"log={MARKER}&username={MARKER}&pma_username={MARKER}&password={MARKER}"
            reflected += MARKER.encode() in send(args.port, samples.raw_request("POST", path, MARKER, body), TARGET)
    except ConnectionRefusedError:
        print(f"no collector is listening on {TARGET}:{args.port}; start it first", file=sys.stderr)
        return 1

    total = sum(statuses.values()) + 4
    print(f"sent {total} requests; answers by status: {dict(sorted(statuses.items()))}")
    print("submitted text in answers:", "none" if not reflected else f"FOUND in {reflected} answers")
    return 1 if reflected else 0


if __name__ == "__main__":
    sys.exit(main())
