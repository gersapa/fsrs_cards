"""Per-profile backup preferences.

Backup settings are app-owned preferences, not scheduling data. A missing row
means the defaults: the library-adjacent ``backups`` folder, a 30-minute
automatic snapshot, ten recent snapshots, and GFS daily/weekly/monthly tiers.
"""

from __future__ import annotations

from dataclasses import dataclass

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


@dataclass(frozen=True, slots=True)
class BackupSettings:
    directory: str | None = None
    auto_interval_minutes: int = DEFAULT_AUTO_INTERVAL_MINUTES
    recent_count: int = DEFAULT_RECENT_COUNT
    daily_count: int = DEFAULT_DAILY_COUNT
    weekly_count: int = DEFAULT_WEEKLY_COUNT
    monthly_count: int = DEFAULT_MONTHLY_COUNT


DEFAULT_BACKUP_SETTINGS = BackupSettings()
