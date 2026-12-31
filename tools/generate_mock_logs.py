"""Write simulated logs for the dashboard. No network access.

The requests go through the collector's own parser, classifier and record builder, so the result has
exactly the same format as a real log.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import samples

sys.path.insert(0, str(samples.ROOT / "collector"))

from honeypot.decoys import choose_page  # noqa: E402
from honeypot.http_parser import Request, head_length, looks_like_http, parse_head  # noqa: E402
from honeypot.recorder import LOG_NAME, build_event, encode  # noqa: E402

DEFAULT_OUT = samples.ROOT / "dashboard/data/mock"
SENSOR = "mock"
# Invented shares, in the order of mock-countries.json. They say nothing about real countries.
COUNTRY_SHARES = (18, 17, 9, 7, 6, 6, 5, 5, 4, 4, 3, 3, 3, 3, 2, 2, 2, 2, 2, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1)
HOUR_SHARES = (6, 7, 8, 9, 8, 6, 5, 4, 3, 3, 4, 4, 5, 5, 4, 4, 5, 6, 7, 8, 9, 8, 7, 6)


def to_request(raw: bytes) -> Request:
    if not looks_like_http(raw):
        return Request(body=raw, problem="not-http")
    length = head_length(raw)
    return Request(**{**parse_head(raw[:length]).__dict__, "body": raw[length:]})


def address(rng: random.Random) -> str:
    """A reserved address that the dashboard maps to a simulated country (or, rarely, to none)."""
    if rng.random() < 0.02:
        return f"203.0.113.{rng.randint(1, 254)}"
    index = rng.choices(range(len(samples.COUNTRIES)), COUNTRY_SHARES)[0]
    if rng.random() < 0.06:
        return f"2001:db8:{index:x}::{rng.randint(1, 0xFFFF):x}"
    return f"198.18.{index}.{rng.randint(1, 254)}"


def visits(rng: random.Random, start: datetime, end: datetime, count: int) -> list[tuple[datetime, str, bytes]]:
    """Bursts of requests, each from one address with one kind of behaviour."""
    days = max(1, (end - start).days)
    found: list[tuple[datetime, str, bytes]] = []
    while len(found) < count:
        day = start + timedelta(days=rng.randrange(days))
        hour = rng.choices(range(24), HOUR_SHARES)[0]
        moment = day + timedelta(hours=hour, seconds=rng.uniform(0, 3600))
        source = address(rng)
        behaviour, _, (low, high) = rng.choices(samples.PROFILES, [share for _, share, _ in samples.PROFILES])[0]
        for _ in range(rng.randint(low, high)):
            if start <= moment <= end:
                found.append((moment, source, behaviour(rng)))
            moment += timedelta(seconds=rng.uniform(0.4, 25))
    return found[:count]


def generate(events: int, days: int, seed: int, end: datetime) -> list[bytes]:
    rng = random.Random(seed)
    start = end - timedelta(days=days)
    tests = [
        (end - timedelta(seconds=20 * number + 5), address(rng), raw)
        for number, raw in enumerate(samples.DISPLAY_TESTS[:events])
    ]
    plan = sorted(visits(rng, start, end, events - len(tests)) + tests, key=lambda item: item[0])
    lines = []
    for sequence, (moment, source, raw) in enumerate(plan, 1):
        request = to_request(raw)
        page = choose_page(request)
        event = build_event(
            request,
            ip=source,
            port=rng.randint(1024, 65535),
            status=page.status if page else None,
            sensor=SENSOR,
            moment=moment,
            sequence=sequence,
        )
        lines.append(encode(event))
    return lines


def is_replaceable(path: Path) -> bool:
    """Only a file this tool wrote may be overwritten, never a real log."""
    if not path.exists():
        return True
    with path.open("rb") as file:
        first = file.readline(100_000)
    try:
        return json.loads(first).get("sensor") == SENSOR
    except (ValueError, AttributeError):
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Write simulated honeypot logs for the dashboard.")
    parser.add_argument("--events", type=int, default=5000)
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--seed", type=int, default=1, help="the same seed gives the same requests")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="output folder")
    args = parser.parse_args()
    if args.events < 1 or args.days < 1:
        parser.error("--events and --days must be 1 or more")

    target = args.out / LOG_NAME
    if not is_replaceable(target):
        print(f"stopped: {target} was not written by this tool", file=sys.stderr)
        return 1
    args.out.mkdir(parents=True, exist_ok=True)
    lines = generate(args.events, args.days, args.seed, datetime.now(timezone.utc))
    target.write_bytes(b"".join(lines))
    print(f"wrote {len(lines)} simulated events to {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
