"""Pure arithmetic for the external backup reminder."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from fsrs_cards_api.modules.maintenance.reminder import (
    add_interval,
    add_months_clamped,
    compute_reminder_state,
    snooze_days,
    snooze_until,
)
from fsrs_cards_api.modules.maintenance.settings import ExternalReminderSettings

BASE = datetime(2026, 1, 31, 9, 15, tzinfo=UTC)


def test_add_months_clamps_leap_and_non_leap_years() -> None:
    assert add_months_clamped(
        datetime(2026, 1, 31, 9, 15, tzinfo=UTC), 1
    ) == datetime(2026, 2, 28, 9, 15, tzinfo=UTC)
    assert add_months_clamped(
        datetime(2028, 1, 31, 9, 15, tzinfo=UTC), 1
    ) == datetime(2028, 2, 29, 9, 15, tzinfo=UTC)
    assert add_months_clamped(
        datetime(2026, 3, 31, 9, 15, tzinfo=UTC), 1
    ) == datetime(2026, 4, 30, 9, 15, tzinfo=UTC)
    assert add_months_clamped(
        datetime(2026, 12, 31, 9, 15, tzinfo=UTC), 2
    ) == datetime(2027, 2, 28, 9, 15, tzinfo=UTC)


def test_add_interval_supports_days_weeks_and_months() -> None:
    assert add_interval(BASE, 2, "days") == BASE + timedelta(days=2)
    assert add_interval(BASE, 2, "weeks") == BASE + timedelta(weeks=2)
    assert add_interval(BASE, 1, "months") == datetime(
        2026, 2, 28, 9, 15, tzinfo=UTC
    )
    with pytest.raises(ValueError):
        add_interval(BASE, 1, "years")


@pytest.mark.parametrize(
    ("amount", "unit", "expected"),
    [
        (1, "days", 1),
        (7, "days", 1),
        (10, "days", 2),
        (14, "days", 3),
        (21, "days", 4),
        (28, "days", 6),
        (1, "months", 6),
        (3, "months", 18),
        (6, "months", 30),
        (12, "months", 30),
    ],
)
def test_snooze_days_follows_the_twenty_percent_rule(
    amount: int,
    unit: str,
    expected: int,
) -> None:
    due = add_interval(BASE, amount, unit)
    assert snooze_days(BASE, due) == expected


def test_snooze_days_rounds_half_up() -> None:
    base = datetime(2026, 1, 1, 12, tzinfo=UTC)
    assert snooze_days(base, base + timedelta(days=7, hours=12)) == 2
    assert snooze_days(base, base) == 1


def test_compute_state_defaults_to_started_at() -> None:
    now = datetime(2026, 1, 8, 9, 15, tzinfo=UTC)
    reminder = ExternalReminderSettings(
        enabled=True,
        amount=1,
        unit="weeks",
        started_at=now - timedelta(days=7),
    )
    state = compute_reminder_state(reminder, now)
    assert state.next_due_at == now
    assert state.is_due is True
    assert state.snooze_days == 1


def test_compute_state_uses_the_latest_export_anchor() -> None:
    now = datetime(2026, 1, 8, 9, 15, tzinfo=UTC)
    reminder = ExternalReminderSettings(
        enabled=True,
        amount=1,
        unit="weeks",
        started_at=now - timedelta(days=30),
        last_export_at=now - timedelta(days=3),
    )
    state = compute_reminder_state(reminder, now)
    assert state.next_due_at == now + timedelta(days=4)
    assert state.is_due is False


def test_compute_state_respects_a_snooze() -> None:
    now = datetime(2026, 1, 8, 9, 15, tzinfo=UTC)
    reminder = ExternalReminderSettings(
        enabled=True,
        amount=1,
        unit="weeks",
        started_at=now - timedelta(days=7),
        snoozed_until=now + timedelta(days=1),
    )
    state = compute_reminder_state(reminder, now)
    assert state.next_due_at == now + timedelta(days=1)
    assert state.is_due is False


def test_disabled_reminder_is_never_due() -> None:
    now = datetime(2026, 1, 8, 9, 15, tzinfo=UTC)
    reminder = ExternalReminderSettings(
        enabled=False,
        amount=1,
        unit="weeks",
        started_at=now - timedelta(days=30),
    )
    state = compute_reminder_state(reminder, now)
    assert state.is_due is False


def test_snooze_counts_from_the_click_not_the_due_date() -> None:
    now = datetime(2026, 1, 8, 9, 15, tzinfo=UTC)
    reminder = ExternalReminderSettings(
        enabled=True,
        amount=1,
        unit="weeks",
        started_at=now - timedelta(days=14),
    )
    assert snooze_until(reminder, now) == now + timedelta(days=1)
