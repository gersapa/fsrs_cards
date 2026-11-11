"""Pure calendar arithmetic for the external backup reminder.

The reminder anchors every interval at the last successful external export (or
at the moment tracking started), so month-end clamping never accumulates drift.
"""

from __future__ import annotations

from calendar import monthrange
from dataclasses import dataclass
from datetime import datetime, timedelta

from .settings import MAX_SNOOZE_DAYS, ExternalReminderSettings

DAY_SECONDS = 86_400


@dataclass(frozen=True, slots=True)
class ReminderState:
    started_at: datetime
    last_export_at: datetime | None
    snoozed_until: datetime | None
    next_due_at: datetime
    is_due: bool
    snooze_days: int


def add_months_clamped(moment: datetime, months: int) -> datetime:
    index = moment.month - 1 + months
    year = moment.year + index // 12
    month = index % 12 + 1
    day = min(moment.day, monthrange(year, month)[1])
    return moment.replace(year=year, month=month, day=day)


def add_interval(moment: datetime, amount: int, unit: str) -> datetime:
    if unit == "days":
        return moment + timedelta(days=amount)
    if unit == "weeks":
        return moment + timedelta(weeks=amount)
    if unit == "months":
        return add_months_clamped(moment, amount)
    raise ValueError(f"unsupported reminder unit: {unit}")


def interval_seconds(base: datetime, due: datetime) -> int:
    return max(0, int((due - base).total_seconds()))


def snooze_days(base: datetime, due: datetime) -> int:
    days = interval_seconds(base, due)
    # floor(0.2 * days + 0.5) without floating point or banker's rounding.
    raw = (2 * days + 5 * DAY_SECONDS) // (10 * DAY_SECONDS)
    return max(1, min(MAX_SNOOZE_DAYS, raw))


def normal_due_at(reminder: ExternalReminderSettings) -> datetime | None:
    anchor = reminder.last_export_at or reminder.started_at
    if anchor is None:
        return None
    return add_interval(anchor, reminder.amount, reminder.unit)


def reminder_anchor(reminder: ExternalReminderSettings) -> datetime | None:
    return reminder.last_export_at or reminder.started_at


def compute_reminder_state(
    reminder: ExternalReminderSettings,
    now: datetime,
) -> ReminderState:
    anchor = reminder_anchor(reminder)
    normal_due = normal_due_at(reminder) or now
    effective_due = (
        max(normal_due, reminder.snoozed_until)
        if reminder.snoozed_until is not None
        else normal_due
    )
    days = snooze_days(anchor or now, normal_due)
    return ReminderState(
        started_at=reminder.started_at or now,
        last_export_at=reminder.last_export_at,
        snoozed_until=reminder.snoozed_until,
        next_due_at=effective_due,
        is_due=reminder.enabled and now >= effective_due,
        snooze_days=days,
    )


def snooze_until(
    reminder: ExternalReminderSettings,
    now: datetime,
) -> datetime:
    anchor = reminder_anchor(reminder)
    normal_due = normal_due_at(reminder) or now
    days = snooze_days(anchor or now, normal_due)
    return now + timedelta(days=days)
