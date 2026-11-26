"""Bounded, in-memory import report registry.

An import returns a compact response with a ``report_id``. The full detail log
lives here, user-scoped and expiring, so the panel can open groups in the
Browser and download the complete CSV log without holding every row in the
response.
"""

from __future__ import annotations

import csv
import io
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID, uuid4

from fsrs_core.kernel.ids import UserId

from .notes import ImportDetail, ImportReport

_REPORT_ID = re.compile(r"^[0-9a-f]{32}$")
MAX_DETAIL_ROWS = 200
MAX_STORED_DETAILS = 100_000

LOG_COLUMNS = (
    "row",
    "action",
    "note_id",
    "guid",
    "note_type",
    "deck",
    "code",
    "message",
)


def valid_report_id(report_id: str) -> bool:
    return _REPORT_ID.fullmatch(report_id) is not None


@dataclass(frozen=True, slots=True)
class StoredImportReport:
    report_id: str
    format: str
    report: ImportReport
    created_at: float

    def details_for(self, action: str) -> list[ImportDetail]:
        return [
            detail
            for detail in self.report.details
            if detail.action == action
        ]

    def note_ids(self, action: str) -> list[UUID]:
        seen: set[UUID] = set()
        ordered: list[UUID] = []
        for detail in self.details_for(action):
            if detail.note_id is None:
                continue
            if detail.note_id in seen:
                continue
            seen.add(detail.note_id)
            ordered.append(detail.note_id)
        return ordered


def group_action_counts(report: ImportReport) -> dict[str, int]:
    """Exact New/Updated/Skipped/Failed counts for the unified log."""
    if not report.details:
        # Restore and older code paths only report aggregate counts.
        return {
            "new": report.added,
            "updated": report.updated,
            "skipped": report.ignored + report.unchanged,
            "failed": report.errors_total,
        }
    counts = {"new": 0, "updated": 0, "skipped": 0, "failed": 0}
    for detail in report.details:
        counts[detail.action] = counts.get(detail.action, 0) + 1
    # Rows rejected before the engine (for example too many columns) appear in
    # ``errors`` only; count them so the log is exact.
    counted_failed = counts["failed"]
    if report.errors_total > counted_failed:
        counts["failed"] = report.errors_total
    # The engine's skipped count includes blank lines that have no detail row.
    if report.skipped > counts["skipped"] + report.ignored:
        counts["skipped"] = report.skipped + report.ignored
    return counts


class ImportReportRegistry:
    """Thread-safe, user-scoped storage for recent import logs."""

    def __init__(
        self,
        *,
        retain_seconds: float = 3600.0,
        max_entries: int = 128,
        max_details: int = MAX_STORED_DETAILS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._entries: dict[tuple[str, str], StoredImportReport] = {}
        self._lock = threading.Lock()
        self._retain_seconds = retain_seconds
        self._max_entries = max_entries
        self._max_details = max_details
        self._clock = clock

    def store(
        self,
        user_id: UserId,
        report: ImportReport,
        *,
        format: str,
    ) -> str:
        report_id = uuid4().hex
        details = report.details
        if len(details) > self._max_details:
            report = ImportReport(
                added=report.added,
                updated=report.updated,
                unchanged=report.unchanged,
                ignored=report.ignored,
                skipped=report.skipped,
                total_rows=report.total_rows,
                cards_added=report.cards_added,
                errors=report.errors,
                warnings=report.warnings,
                errors_total=report.errors_total,
                source_filled=report.source_filled,
                source_replaced=report.source_replaced,
                source_kept=report.source_kept,
                source_missing=report.source_missing,
                importance_reset=report.importance_reset,
                cancelled=report.cancelled,
                details=details[: self._max_details],
            )
        now = self._clock()
        entry = StoredImportReport(
            report_id=report_id,
            format=format,
            report=report,
            created_at=now,
        )
        with self._lock:
            self._entries[(str(user_id), report_id)] = entry
            self._prune(now)
        return report_id

    def get(
        self, user_id: UserId, report_id: str
    ) -> StoredImportReport | None:
        if not valid_report_id(report_id):
            return None
        now = self._clock()
        with self._lock:
            self._prune(now)
            return self._entries.get((str(user_id), report_id))

    def log_csv(self, user_id: UserId, report_id: str) -> str | None:
        entry = self.get(user_id, report_id)
        if entry is None:
            return None
        buffer = io.StringIO()
        writer = csv.writer(buffer, lineterminator="\n")
        writer.writerow(LOG_COLUMNS)
        for detail in entry.report.details:
            writer.writerow(
                [
                    "" if detail.row is None else detail.row,
                    detail.action,
                    "" if detail.note_id is None else str(detail.note_id),
                    detail.guid or "",
                    detail.note_type or "",
                    detail.deck or "",
                    detail.code or "",
                    detail.message or "",
                ]
            )
        return buffer.getvalue()

    def _prune(self, now: float) -> None:
        stale = [
            key
            for key, entry in self._entries.items()
            if now - entry.created_at > self._retain_seconds
        ]
        for key in stale:
            del self._entries[key]
        while len(self._entries) > self._max_entries:
            oldest = min(
                self._entries.items(),
                key=lambda item: item[1].created_at,
            )[0]
            del self._entries[oldest]
