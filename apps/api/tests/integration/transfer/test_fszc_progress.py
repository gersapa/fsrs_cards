"""Progress reporting and cooperative cancel for the .fszc import."""

from __future__ import annotations

import io
import json
from uuid import UUID

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.import_export.fszc import import_container
from fsrs_cards_api.modules.import_export.notes import NoteImportOptions

from .test_fszc_import import (
    _container,
    _options,
    _record,
    _record_guid,
    _target_type,
)


class RecordingReporter:
    def __init__(self, cancel_after: int | None = None) -> None:
        self.phases: list[tuple[str, int, int]] = []
        self.advances: list[tuple[int, str | None]] = []
        self._cancelled = False
        self._cancel_after = cancel_after

    def phase(
        self,
        name: str,
        *,
        total: int | None = None,
        processed: int | None = None,
    ) -> None:
        self.phases.append((name, processed or 0, total or 0))

    def advance(
        self,
        processed: int,
        current: str | None = None,
        *,
        overall: int | None = None,
    ) -> None:
        self.advances.append((processed, current))
        if (
            self._cancel_after is not None
            and len(self.advances) >= self._cancel_after
        ):
            self._cancelled = True

    def finish(self) -> None:
        pass

    def fail(self, message: str) -> None:
        pass

    @property
    def cancelled(self) -> bool:
        return self._cancelled


def test_import_reports_a_done_snapshot(client: TestClient) -> None:
    note_type = _target_type(client)
    data = _container(
        [_record(guid=f"uw-{index}", front=f"Question {index}") for index in range(3)]
    )
    progress_id = "11111111-2222-4333-8444-555555555555"
    imported = client.post(
        "/v1/import/fszc",
        files={"file": ("set.fszc", data, "application/zip")},
        data={
            "options": json.dumps(_options(client, note_type)),
            "progress_id": progress_id,
        },
    )
    assert imported.status_code == 200, imported.text
    assert imported.json()["added"] == 3
    assert imported.json()["cancelled"] is False

    snapshot = client.get(f"/v1/import/fszc/progress/{progress_id}")
    assert snapshot.status_code == 200, snapshot.text
    body = snapshot.json()
    assert body["phase"] == "done"
    assert body["processed"] == 3
    assert body["total"] == 3
    assert body["done"] is True
    assert body["cancelled"] is False
    assert body["stage"] == "notes"
    assert body["stage_index"] == 3
    assert body["stage_count"] == 3
    assert body["unit"] == "records"
    assert body["overall_processed"] == 3
    assert body["overall_unit"] == "records"


def test_unknown_progress_ids_are_not_found(client: TestClient) -> None:
    missing = "99999999-2222-4333-8444-555555555555"
    assert client.get(f"/v1/import/fszc/progress/{missing}").status_code == 404
    assert (
        client.post(f"/v1/import/fszc/progress/{missing}/cancel").status_code
        == 404
    )
    assert client.get("/v1/import/fszc/progress/nope").status_code == 422


def test_import_container_reports_record_progress(
    client: TestClient, context: AppContext, user: UserId
) -> None:
    note_type = _target_type(client)
    deck_id = UUID(str(_options(client, note_type)["deck_id"]))
    reporter = RecordingReporter()
    data = _container(
        [
            _record(guid="uw-1", front="One"),
            _record(guid="uw-2", front="Two"),
            {
                "guid": _record_guid("uw-3"),
                "fields": {"front": "Bad", "question_id": "uw-3", "Bogus": "x"},
            },
        ]
    )

    report, _counts, _key = import_container(
        io.BytesIO(data),
        content_service=context.content_service,
        media_service=context.media_service,
        user_id=user,
        options=NoteImportOptions(
            note_type_key="",
            deck_id=deck_id,
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        ),
        progress=reporter,
    )

    assert report.added == 2
    assert report.skipped == 1
    assert report.cancelled is False
    assert reporter.phases[0][0] == "reading"
    assert ("notes", 1, 3) in reporter.phases
    assert reporter.advances[-1][0] == 3
    assert reporter.advances[-1][1] == "uw-2"


def test_cancel_stops_the_note_engine(
    client: TestClient, context: AppContext, user: UserId
) -> None:
    note_type = _target_type(client)
    deck_id = UUID(str(_options(client, note_type)["deck_id"]))
    reporter = RecordingReporter(cancel_after=3)
    data = _container(
        [
            _record(guid=f"uw-{index}", front=f"Question {index}")
            for index in range(10)
        ]
    )

    report, _counts, _key = import_container(
        io.BytesIO(data),
        content_service=context.content_service,
        media_service=context.media_service,
        user_id=user,
        options=NoteImportOptions(
            note_type_key="",
            deck_id=deck_id,
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        ),
        progress=reporter,
    )

    assert report.cancelled is True
    assert report.added == 3
    assert report.total_rows == 10
