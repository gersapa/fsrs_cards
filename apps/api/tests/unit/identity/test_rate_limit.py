"""Fixed-window auth rate limiting."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fsrs_cards_api.infrastructure.identity.rate_limit import (
    FixedWindowRateLimiter,
    RateLimitPolicy,
)


class MutableClock:
    def __init__(self, instant: datetime) -> None:
        self.instant = instant

    def now_utc(self) -> datetime:
        return self.instant

    def advance(self, delta: timedelta) -> None:
        self.instant += delta


POLICY = RateLimitPolicy(max_attempts=2, window_seconds=60)


def test_allows_limit_then_denies() -> None:
    clock = MutableClock(datetime(2026, 10, 31, 9, 0, tzinfo=UTC))
    limiter = FixedWindowRateLimiter(clock)
    keys = ["login:1.2.3.4:user@example.com"]

    assert limiter.consume(keys, POLICY).allowed
    assert limiter.consume(keys, POLICY).allowed

    denied = limiter.consume(keys, POLICY)
    assert not denied.allowed
    assert denied.retry_after_seconds == 60


def test_windows_roll_over() -> None:
    clock = MutableClock(datetime(2026, 10, 31, 9, 0, tzinfo=UTC))
    limiter = FixedWindowRateLimiter(clock)
    keys = ["register:1.2.3.4"]

    limiter.consume(keys, POLICY)
    limiter.consume(keys, POLICY)
    assert not limiter.consume(keys, POLICY).allowed

    clock.advance(timedelta(seconds=60))
    assert limiter.consume(keys, POLICY).allowed


def test_keys_are_independent() -> None:
    clock = MutableClock(datetime(2026, 10, 31, 9, 0, tzinfo=UTC))
    limiter = FixedWindowRateLimiter(clock)

    limiter.consume(["ip"], POLICY)
    limiter.consume(["ip"], POLICY)
    assert not limiter.consume(["ip"], POLICY).allowed
    assert limiter.consume(["other-ip"], POLICY).allowed


def test_all_keys_must_allow() -> None:
    clock = MutableClock(datetime(2026, 10, 31, 9, 0, tzinfo=UTC))
    limiter = FixedWindowRateLimiter(clock)
    keys = ["ip", "ip:email"]

    limiter.consume([keys[0]], POLICY)
    limiter.consume([keys[0]], POLICY)
    # The IP bucket is exhausted, so the combined check fails.
    assert not limiter.consume(keys, POLICY).allowed


def test_reset_clears_windows() -> None:
    clock = MutableClock(datetime(2026, 10, 31, 9, 0, tzinfo=UTC))
    limiter = FixedWindowRateLimiter(clock)
    limiter.consume(["key"], POLICY)
    limiter.consume(["key"], POLICY)
    limiter.reset()
    assert limiter.consume(["key"], POLICY).allowed
