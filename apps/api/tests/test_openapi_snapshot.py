"""The committed OpenAPI snapshot is the frontend contract."""

from __future__ import annotations

import json
from pathlib import Path

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext

ROOT = Path(__file__).resolve().parents[3]
SNAPSHOT = ROOT / "docs" / "contracts" / "openapi.v1.json"


def test_openapi_snapshot_is_current(context: AppContext) -> None:
    current = create_app(context).openapi()
    expected = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    assert current == expected, (
        "OpenAPI snapshot is stale; run `pnpm openapi:export` and commit the result."
    )
