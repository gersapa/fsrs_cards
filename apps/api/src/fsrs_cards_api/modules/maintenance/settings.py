"""Per-profile backup preferences.

Backup settings are app-owned preferences, not scheduling data. A missing row
means the defaults: the library-adjacent ``backups`` folder, a 30-minute
automatic snapshot, ten recent snapshots, and GFS daily/weekly/monthly tiers.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

DEFAULT_AUTO_INTERVAL_MINUTES = 30
MIN_AUTO_INTERVAL_MINUTES = 5
MAX_AUTO_INTERVAL_MINUTES = 240

DEFAULT_RECENT_COUNT = 10
MIN_RECENT_COUNT = 1
MAX_RECENT_COUNT = 100

DEFAULT_DAILY_COUNT = 7
MAX_DAILY_COUNT = 365
DEFAULT_WEEKLY_COUNT = 4
MAX_WEEKLY_COUNT = 104
DEFAULT_MONTHLY_COUNT = 6
MAX_MONTHLY_COUNT = 120

AUTOMATIC_REASONS = ("auto", "daily")
TIERS = ("recent", "daily", "weekly", "monthly")

DEFAULT_EXTERNAL_REMINDER_ENABLED = True
DEFAULT_EXTERNAL_REMINDER_AMOUNT = 1
DEFAULT_EXTERNAL_REMINDER_UNIT = "weeks"
REMINDER_UNITS = ("days", "weeks", "months")
REMINDER_AMOUNT_RANGES: dict[str, tuple[int, int]] = {
    "days": (1, 30),
    "weeks": (1, 4),
    "months": (1, 12),
}
MAX_SNOOZE_DAYS = 30


@dataclass(frozen=True, slots=True)
class BackupSettings:
    directory: str | None = None
    auto_interval_minutes: int = DEFAULT_AUTO_INTERVAL_MINUTES
    recent_count: int = DEFAULT_RECENT_COUNT
    daily_count: int = DEFAULT_DAILY_COUNT
    weekly_count: int = DEFAULT_WEEKLY_COUNT
    monthly_count: int = DEFAULT_MONTHLY_COUNT


@dataclass(frozen=True, slots=True)
class ExternalReminderSettings:
    """Preferences and server-owned tracking state for an external backup nudge."""

    enabled: bool = DEFAULT_EXTERNAL_REMINDER_ENABLED
    amount: int = DEFAULT_EXTERNAL_REMINDER_AMOUNT
    unit: str = DEFAULT_EXTERNAL_REMINDER_UNIT
    default_directory: str | None = None
    started_at: datetime | None = None
    last_export_at: datetime | None = None
    snoozed_until: datetime | None = None


DEFAULT_BACKUP_SETTINGS = BackupSettings()
DEFAULT_EXTERNAL_REMINDER_SETTINGS = ExternalReminderSettings()
