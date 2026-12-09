"""Unit tests for the preset-reschedule progress registry."""

from __future__ import annotations

from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.reviews.reschedule_progress import (
    PresetRescheduleRegistry,
    valid_progress_id,
)


class _Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


USER = UserId(UUID(int=1))
OTHER = UserId(UUID(int=2))
PRESET = UUID(int=11)
OTHER_PRESET = UUID(int=12)
ID = "01234567-abcd-4abc-8abc-0123456789ab"


def test_begin_snapshot_and_finish() -> None:
    clock = _Clock()
    registry = PresetRescheduleRegistry(clock=clock)
    assert registry.begin(USER, PRESET, ID, total=5) is True

    snapshot = registry.snapshot(USER, PRESET, ID)
    assert snapshot is not None
    assert snapshot.phase == "running"
    assert snapshot.total == 5
    assert snapshot.processed == 0
    assert snapshot.done is False
    assert snapshot.cancel_requested is False

    for outcome in ("postponed", "advanced", "unchanged", "skipped", "failed"):
        registry.record(USER, ID, outcome)
    clock.now = 1.0
    registry.finish(USER, ID, phase="done", message="done")

    finished = registry.snapshot(USER, PRESET, ID)
    assert finished is not None
    assert finished.phase == "done"
    assert finished.done is True
    assert finished.processed == 5
    assert finished.postponed == 1
    assert finished.advanced == 1
    assert finished.unchanged == 1
    assert finished.skipped == 1
    assert finished.failed == 1
    assert finished.message == "done"
    assert registry.active_for_user(USER) is None


def test_duplicate_progress_id_is_rejected() -> None:
    registry = PresetRescheduleRegistry()
    assert registry.begin(USER, PRESET, ID, total=1) is True
    assert registry.begin(USER, PRESET, ID, total=1) is False


def test_one_active_run_per_user_but_other_users_are_independent() -> None:
    registry = PresetRescheduleRegistry()
    assert registry.begin(USER, PRESET, ID, total=1) is True
    assert (
        registry.begin(USER, PRESET, "abcdefgh-other", total=1) is False
    )
    assert registry.active_for_user(USER) == ID
    assert (
        registry.begin(OTHER, PRESET, "abcdefgh-other", total=1) is True
    )

    registry.finish(USER, ID, phase="done")
    assert registry.begin(USER, PRESET, "abcdefgh-other", total=1) is True


def test_cancel_sets_flag_and_cancelling_phase() -> None:
    registry = PresetRescheduleRegistry()
    assert registry.begin(USER, PRESET, ID, total=3) is True
    assert registry.cancel_requested(USER, ID) is False

    snapshot = registry.request_cancel(USER, PRESET, ID)
    assert snapshot is not None
    assert snapshot.cancel_requested is True
    assert snapshot.phase == "cancelling"
    assert registry.cancel_requested(USER, ID) is True

    registry.finish(USER, ID, phase="cancelled")
    assert registry.request_cancel(USER, PRESET, ID) is not None
    assert registry.snapshot(USER, PRESET, ID).phase == "cancelled"  # type: ignore[union-attr]


def test_preset_mismatch_returns_no_snapshot() -> None:
    registry = PresetRescheduleRegistry()
    assert registry.begin(USER, PRESET, ID, total=1) is True
    assert registry.snapshot(USER, OTHER_PRESET, ID) is None
    assert registry.request_cancel(USER, OTHER_PRESET, ID) is None
    assert registry.snapshot(OTHER, PRESET, ID) is None


def test_invalid_progress_id_is_rejected() -> None:
    registry = PresetRescheduleRegistry()
    assert valid_progress_id("short") is False
    assert valid_progress_id("has spaces in it") is False
    assert valid_progress_id(ID) is True
    assert registry.begin(USER, PRESET, "short", total=1) is False


def test_finished_entries_expire() -> None:
    clock = _Clock()
    registry = PresetRescheduleRegistry(retain_seconds=10, clock=clock)
    assert registry.begin(USER, PRESET, ID, total=1) is True
    registry.finish(USER, ID, phase="done")
    assert registry.snapshot(USER, PRESET, ID) is not None

    clock.now = 20.0
    assert registry.snapshot(USER, PRESET, ID) is None


def test_record_after_finish_is_ignored() -> None:
    registry = PresetRescheduleRegistry()
    assert registry.begin(USER, PRESET, ID, total=1) is True
    registry.finish(USER, ID, phase="done")
    registry.record(USER, ID, "postponed")
    snapshot = registry.snapshot(USER, PRESET, ID)
    assert snapshot is not None
    assert snapshot.processed == 0
