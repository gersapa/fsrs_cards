"""Integration tests for the CLI observations export (ADR 0187)."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs

API_ROOT = Path(__file__).resolve().parents[3]
SCRIPT = API_ROOT / "scripts" / "calibrate_exam_model.py"


def _load_cli() -> ModuleType:
    spec = importlib.util.spec_from_file_location("calibrate_exam_model", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _create_card(client: TestClient, front: str) -> UUID:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
        },
    )
    assert note.status_code == 201, note.text
    return UUID(note.json()["cards"][0]["card_id"])


def _review(client: TestClient, card_id: UUID, rating: int) -> None:
    response = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": str(card_id), "rating": rating},
    )
    assert response.status_code == 200, response.text


def _log_count(context: AppContext) -> int:
    with context.session_factory() as session:
        return int(
            session.execute(
                select(func.count()).select_from(review_logs)
            ).scalar_one()
        )


def _seed_reset_history(client: TestClient) -> None:
    card_id = _create_card(client, "Export card")
    _review(client, card_id, 3)
    _review(client, card_id, 3)
    _review(client, card_id, 3)
    reset = client.post(f"/v1/cards/{card_id}/reset")
    assert reset.status_code == 204, reset.text
    _review(client, card_id, 3)


def test_cli_writes_a_read_only_observations_export(
    context: AppContext,
    client: TestClient,
    database_url: str,
    tmp_path: Path,
) -> None:
    cli = _load_cli()
    _seed_reset_history(client)
    user_id = context.local_profile_lock.user_id()
    report_path = tmp_path / "readiness.json"
    export_path = tmp_path / "observations.json"
    before = _log_count(context)

    exit_code = cli.main(
        [
            "--database-url",
            database_url,
            "--user-id",
            str(user_id),
            "--output",
            str(report_path),
            "--observations-output",
            str(export_path),
        ]
    )

    assert exit_code == 0
    # The database was opened read-only and the export never wrote to it.
    assert _log_count(context) == before == 4

    payload = json.loads(export_path.read_text(encoding="utf-8"))
    assert payload["schema"] == "exam_calibration_observations/1"
    assert payload["source"] == "real"
    assert payload["personalized"] is False
    assert payload["user_id"] == str(user_id)
    assert payload["count"] == 3
    assert payload["eligible_count"] == 3
    assert payload["total_count"] == 4
    assert payload["excluded_post_reset"] == 1
    assert payload["include_post_reset"] is False
    assert len(payload["observations"]) == 3
    assert len(payload["reset_boundaries"]) == 1
    assert payload["real_fitting"]["gated"] is True
    assert isinstance(payload["warnings"], list)
    assert all(
        observation["card_id"] is not None
        for observation in payload["observations"]
    )

    report = json.loads(report_path.read_text(encoding="utf-8"))
    assert report["schema"] == "exam_calibration_readiness/1"
    assert report["source"] == "real"
    assert report["observations_export"] == {
        "schema": "exam_calibration_observations/1",
        "path": str(export_path),
        "count": 3,
        "eligible": 3,
        "included": 3,
        "include_post_reset": False,
    }


def test_cli_can_include_post_reset_rows_for_diagnostics(
    context: AppContext,
    client: TestClient,
    database_url: str,
    tmp_path: Path,
) -> None:
    cli = _load_cli()
    _seed_reset_history(client)
    user_id = context.local_profile_lock.user_id()
    export_path = tmp_path / "diagnostic.json"

    exit_code = cli.main(
        [
            "--database-url",
            database_url,
            "--user-id",
            str(user_id),
            "--observations-output",
            str(export_path),
            "--include-post-reset",
        ]
    )

    assert exit_code == 0
    payload = json.loads(export_path.read_text(encoding="utf-8"))
    assert payload["include_post_reset"] is True
    assert payload["count"] == 4
    assert payload["eligible_count"] == 3
    assert payload["excluded_post_reset"] == 1
