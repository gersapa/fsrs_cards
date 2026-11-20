"""Bounded import report registry."""

from __future__ import annotations

from uuid import uuid4

from fsrs_cards_api.modules.import_export.notes import ImportDetail, ImportReport
from fsrs_cards_api.modules.import_export.reports import ImportReportRegistry


def _report() -> ImportReport:
    note_id = uuid4()
    return ImportReport(
        added=1,
        total_rows=2,
        details=(
            ImportDetail(
                row=2,
                action="new",
                note_id=note_id,
                guid="abc",
                note_type="basic",
                deck="Deck A",
            ),
            ImportDetail(
                row=3,
                action="failed",
                code="invalid_note",
                message="bad row",
            ),
        ),
    )


def test_reports_are_user_scoped_and_expire() -> None:
    now = {"value": 0.0}

    def clock() -> float:
        return now["value"]

    registry = ImportReportRegistry(retain_seconds=10.0, clock=clock)
    first = uuid4()
    second = uuid4()
    report_id = registry.store(first, _report(), format="csv")
    stored = registry.get(first, report_id)
    assert stored is not None
    assert stored.report.added == 1
    assert registry.get(second, report_id) is None
    now["value"] = 11.0
    assert registry.get(first, report_id) is None


def test_log_csv_has_the_full_detail_log() -> None:
    registry = ImportReportRegistry()
    user = uuid4()
    report_id = registry.store(user, _report(), format="csv")
    log = registry.log_csv(user, report_id)
    assert log is not None
    lines = log.splitlines()
    assert lines[0] == (
        "row,action,note_id,guid,note_type,deck,code,message"
    )
    assert "new" in lines[1]
    assert "failed" in lines[2]
    assert registry.log_csv(user, "0" * 32) is None


def test_registry_bounds_retained_entries() -> None:
    registry = ImportReportRegistry(max_entries=2)
    user = uuid4()
    ids = [
        registry.store(user, ImportReport(added=1), format="csv")
        for _ in range(3)
    ]
    assert registry.get(user, ids[0]) is None
    assert registry.get(user, ids[1]) is not None
    assert registry.get(user, ids[2]) is not None
