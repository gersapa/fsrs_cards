"""Unit tests for the in-process FSZC import progress registry."""

from __future__ import annotations

from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.import_export.progress import (
    ImportProgressRegistry,
    valid_progress_id,
)


class _Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


USER = UserId(UUID(int=1))
OTHER = UserId(UUID(int=2))
ID = "01234567-abcd-4abc-8abc-0123456789ab"


def test_begin_advance_and_finish() -> None:
    clock = _Clock()
    registry = ImportProgressRegistry(clock=clock)
    reporter = registry.begin(USER, ID)
    assert reporter is not None

    reporter.phase("notes", total=10, processed=2)
    reporter.advance(3, "Question three")
    clock.now = 1.0
    snapshot = registry.snapshot(USER, ID)
    assert snapshot is not None
    assert snapshot.phase == "notes"
    assert snapshot.processed == 3
    assert snapshot.total == 10
    assert snapshot.current == "Question three"
    assert snapshot.done is False

    clock.now = 2.0
    reporter.finish()
    finished = registry.snapshot(USER, ID)
    assert finished is not None
    assert finished.phase == "done"
    assert finished.processed == 10
    assert finished.done is True
    assert finished.cancelled is False


def test_cancel_marks_the_reporter_and_finishes_cancelled() -> None:
    registry = ImportProgressRegistry()
    reporter = registry.begin(USER, ID)
    assert reporter is not None
    reporter.phase("notes", total=10, processed=4)

    snapshot = registry.cancel(USER, ID)
    assert snapshot is not None
    assert snapshot.done is False
    assert snapshot.cancelled is False
    assert reporter.cancelled is True

    reporter.finish()
    final = registry.snapshot(USER, ID)
    assert final is not None
    assert final.phase == "cancelled"
    assert final.cancelled is True
    assert final.processed == 4


def test_fail_sets_a_generic_message() -> None:
    registry = ImportProgressRegistry()
    reporter = registry.begin(USER, ID)
    assert reporter is not None
    reporter.fail("The import failed.")
    snapshot = registry.snapshot(USER, ID)
    assert snapshot is not None
    assert snapshot.phase == "failed"
    assert snapshot.done is True
    assert snapshot.message == "The import failed."


def test_entries_are_user_scoped() -> None:
    registry = ImportProgressRegistry()
    registry.begin(USER, ID)
    assert registry.snapshot(OTHER, ID) is None
    assert registry.cancel(OTHER, ID) is None


def test_invalid_ids_are_ignored() -> None:
    registry = ImportProgressRegistry()
    assert valid_progress_id("short") is False
    assert valid_progress_id("has spaces in it") is False
    assert valid_progress_id(ID) is True
    assert registry.begin(USER, "short") is None
    assert registry.snapshot(USER, "short") is None


def test_finished_entries_expire_but_active_ones_do_not() -> None:
    clock = _Clock()
    registry = ImportProgressRegistry(
        retain_seconds=60, stale_seconds=3600, clock=clock
    )
    done = registry.begin(USER, ID)
    assert done is not None
    done.finish()

    active = registry.begin(USER, "11234567-abcd-4abc-8abc-0123456789ab")
    assert active is not None

    clock.now = 61
    assert registry.snapshot(USER, ID) is None
    assert registry.snapshot(USER, "11234567-abcd-4abc-8abc-0123456789ab") is not None

    clock.now = 3700
    assert registry.snapshot(USER, "11234567-abcd-4abc-8abc-0123456789ab") is None


def test_registry_evicts_the_oldest_finished_entry() -> None:
    clock = _Clock()
    registry = ImportProgressRegistry(max_entries=2, clock=clock)
    first = registry.begin(USER, ID)
    assert first is not None
    first.finish()
    clock.now = 1
    second = registry.begin(USER, "21234567-abcd-4abc-8abc-0123456789ab")
    assert second is not None
    second.finish()
    clock.now = 2
    third = registry.begin(USER, "31234567-abcd-4abc-8abc-0123456789ab")
    assert third is not None

    assert registry.snapshot(USER, ID) is None
    assert (
        registry.snapshot(USER, "21234567-abcd-4abc-8abc-0123456789ab")
        is not None
    )
    assert (
        registry.snapshot(USER, "31234567-abcd-4abc-8abc-0123456789ab")
        is not None
    )
