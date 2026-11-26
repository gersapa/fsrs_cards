"""Opt-in multilingual quality gate for the real ONNX embedder.

Skipped unless the downloaded model is present, because the asset is 470 MB
and is not part of the repository or the default CI signal.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import (
    DEFAULT_EMBEDDING_MODEL_DIR,
    create_app_context,
)
from fsrs_cards_api.infrastructure.retrieval.onnx import OnnxTextEmbedder

MODEL_DIR = Path("data/models") / DEFAULT_EMBEDDING_MODEL_DIR
pytestmark = pytest.mark.skipif(
    not (MODEL_DIR / "model.onnx").is_file()
    or not (MODEL_DIR / "tokenizer.json").is_file(),
    reason="multilingual ONNX embedding model is not downloaded",
)

GOLDEN = json.loads(
    (
        Path(__file__).resolve().parents[2]
        / "fixtures"
        / "retrieval_golden_multilingual.json"
    ).read_text(encoding="utf-8")
)


def _deck(client: TestClient) -> str:
    return str(client.get("/v1/decks").json()[0]["deck_id"])


def _note(client: TestClient, deck_id: str, note: dict[str, str]) -> str:
    response = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": note["front"], "back": note["back"]},
            "tags": [note["slug"]],
        },
    )
    assert response.status_code == 201, response.text
    return str(response.json()["note_id"])


def _seed(client: TestClient) -> dict[str, str]:
    deck_id = _deck(client)
    ids = {
        note["slug"]: _note(client, deck_id, note) for note in GOLDEN["notes"]
    }
    response = client.post("/v1/retrieval/index", json={"limit": 200})
    assert response.status_code == 200, response.text
    assert response.json()["remaining"] == 0
    return ids


def test_multilingual_golden_set_meets_recall_and_mrr(
    database_url: str,
) -> None:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        embedder=OnnxTextEmbedder(MODEL_DIR, provider_preference="cpu"),
    )
    try:
        client = TestClient(create_app(context), raise_server_exceptions=False)
        ids = _seed(client)
        ranks: list[int] = []
        for case in GOLDEN["queries"]:
            response = client.post(
                "/v1/retrieval/search",
                json={"query": case["query"], "limit": 5},
            )
            assert response.status_code == 200, response.text
            ordered = [
                item["note_id"] for item in response.json()["items"]
            ]
            expected = ids[case["expected"]]
            ranks.append(
                ordered.index(expected) + 1 if expected in ordered else 0
            )
    finally:
        context.dispose()

    total = len(ranks)
    recall_at_1 = sum(1 for rank in ranks if rank == 1) / total
    recall_at_3 = sum(1 for rank in ranks if 1 <= rank <= 3) / total
    mrr = sum(1.0 / rank for rank in ranks if rank > 0) / total

    assert recall_at_1 >= 0.75, f"recall@1={recall_at_1:.3f} ranks={ranks}"
    assert recall_at_3 >= 0.9, f"recall@3={recall_at_3:.3f} ranks={ranks}"
    assert mrr >= 0.8, f"mrr={mrr:.3f} ranks={ranks}"
