"""Retrieval quality gate: a small golden set with recall@k and MRR.

The suite runs on the deterministic hashing embedder, so it measures ranking
logic and filter plumbing rather than model quality. The fixture is English and
intentionally unambiguous; a production-model evaluation is a separate exercise.
"""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

GOLDEN = json.loads(
    (Path(__file__).resolve().parents[2] / "fixtures" / "retrieval_golden.json")
    .read_text(encoding="utf-8")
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


def test_golden_set_meets_recall_and_mrr_thresholds(
    client: TestClient,
) -> None:
    ids = _seed(client)
    ranks: list[int] = []
    for case in GOLDEN["queries"]:
        response = client.post(
            "/v1/retrieval/search",
            json={"query": case["query"], "limit": 5},
        )
        assert response.status_code == 200, response.text
        ordered = [item["note_id"] for item in response.json()["items"]]
        expected = ids[case["expected"]]
        ranks.append(ordered.index(expected) + 1 if expected in ordered else 0)

    total = len(ranks)
    recall_at_1 = sum(1 for rank in ranks if rank == 1) / total
    recall_at_3 = sum(1 for rank in ranks if 1 <= rank <= 3) / total
    mrr = sum(1.0 / rank for rank in ranks if rank > 0) / total

    # The hashing embedder is lexical: every query is written to share content
    # words with its target, so the ranking must be nearly exact.
    assert recall_at_1 >= 0.9, f"recall@1={recall_at_1:.3f} ranks={ranks}"
    assert recall_at_3 >= 1.0, f"recall@3={recall_at_3:.3f} ranks={ranks}"
    assert mrr >= 0.93, f"mrr={mrr:.3f} ranks={ranks}"
