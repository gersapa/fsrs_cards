"""HTTP contracts for local semantic retrieval."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.retrieval.hashing import HashingTextEmbedder
from fsrs_cards_api.main import create_app


def _deck(client: TestClient) -> str:
    return str(client.get("/v1/decks").json()[0]["deck_id"])


def _note(
    client: TestClient,
    *,
    deck_id: str,
    front: str,
    back: str,
    tags: list[str] | None = None,
) -> str:
    response = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": front, "back": back},
            "tags": tags or [],
        },
    )
    assert response.status_code == 201, response.text
    return str(response.json()["note_id"])


def _seed(client: TestClient) -> dict[str, str]:
    deck_id = _deck(client)
    mitosis = _note(
        client,
        deck_id=deck_id,
        front="Mitosis",
        back="Mitosis is cell division that produces two identical cells.",
        tags=["biology"],
    )
    meiosis = _note(
        client,
        deck_id=deck_id,
        front="Meiosis",
        back="Meiosis is cell division that produces gametes.",
        tags=["biology"],
    )
    paris = _note(
        client,
        deck_id=deck_id,
        front="Capital of France",
        back="Paris is the capital of France.",
        tags=["history"],
    )
    return {"mitosis": mitosis, "meiosis": meiosis, "paris": paris}


def _index(client: TestClient) -> dict[str, object]:
    response = client.post("/v1/retrieval/index", json={"limit": 100})
    assert response.status_code == 200, response.text
    return response.json()


def test_status_and_index_a_library(client: TestClient) -> None:
    _seed(client)
    status = client.get("/v1/retrieval/status").json()
    assert status["available"] is True
    assert status["model_id"] == "fsrs-test-hash-384-v1"
    assert status["dimension"] == 384
    assert status["total"] == 3
    assert status["indexed"] == 0
    assert status["stale"] == 3

    indexed = _index(client)
    assert indexed["processed"] == 3
    assert indexed["indexed"] == 3
    assert indexed["total"] == 3
    assert indexed["remaining"] == 0

    status = client.get("/v1/retrieval/status").json()
    assert status["indexed"] == 3
    assert status["stale"] == 0
    assert status["coverage"] == 1.0


def test_semantic_search_ranks_overlapping_text(client: TestClient) -> None:
    seeded = _seed(client)
    _index(client)

    response = client.post(
        "/v1/retrieval/search",
        json={"query": "mitosis cell division", "limit": 3},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["items"][0]["note_id"] == seeded["mitosis"]
    assert body["coverage"] == 1.0


def test_suggest_returns_weighted_tags_and_deck_for_a_draft(
    client: TestClient,
) -> None:
    deck_id = _deck(client)
    _seed(client)
    # Two identical neighbours guarantee tag and deck support >= 2 even when
    # the test embedder ranks the other seeded notes below the relative floor.
    for _ in range(2):
        _note(
            client,
            deck_id=deck_id,
            front="Mitosis cell division",
            back="",
            tags=["biology"],
        )
    _index(client)

    response = client.post(
        "/v1/retrieval/suggest",
        json={
            "note_type": "basic",
            "fields": {
                "front": "Mitosis cell division",
                "back": "",
            },
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert [tag["name"] for tag in body["tags"]][:1] == ["biology"]
    assert body["tags"][0]["support"] >= 2
    assert body["decks"][0]["deck_id"] == deck_id
    assert body["decks"][0]["support"] >= 2
    assert body["coverage"] == 1.0
    assert "fields" not in body


def test_suggest_returns_nothing_for_a_short_draft(client: TestClient) -> None:
    _seed(client)
    _index(client)

    response = client.post(
        "/v1/retrieval/suggest",
        json={"note_type": "basic", "fields": {"front": "Mit"}},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["tags"] == []
    assert body["decks"] == []
    assert body["indexed"] == 3


def test_related_excludes_the_source_and_finds_the_sibling(
    client: TestClient,
) -> None:
    seeded = _seed(client)
    _index(client)

    response = client.post(
        "/v1/retrieval/search",
        json={"note_id": seeded["meiosis"], "limit": 3},
    )
    assert response.status_code == 200, response.text
    ids = [item["note_id"] for item in response.json()["items"]]
    assert seeded["meiosis"] not in ids
    assert seeded["mitosis"] in ids


def test_filter_uses_the_browser_search_grammar(client: TestClient) -> None:
    seeded = _seed(client)
    _index(client)

    response = client.post(
        "/v1/retrieval/search",
        json={
            "query": "Paris capital France",
            "filter": "tag:history",
            "limit": 3,
        },
    )
    assert response.status_code == 200, response.text
    ids = [item["note_id"] for item in response.json()["items"]]
    assert ids == [seeded["paris"]]


def test_edited_note_becomes_stale_and_is_reindexed(client: TestClient) -> None:
    seeded = _seed(client)
    _index(client)
    response = client.patch(
        f"/v1/notes/{seeded['mitosis']}",
        json={
            "fields": {
                "front": "Mitosis revised",
                "back": "A revised explanation of mitotic cell division.",
            }
        },
    )
    assert response.status_code == 200, response.text

    status = client.get("/v1/retrieval/status").json()
    assert status["stale"] == 1
    indexed = _index(client)
    assert indexed["processed"] == 1
    assert indexed["remaining"] == 0


def test_deleted_note_disappears_from_results(client: TestClient) -> None:
    seeded = _seed(client)
    _index(client)
    response = client.delete(f"/v1/notes/{seeded['paris']}")
    assert response.status_code == 204, response.text

    status = client.get("/v1/retrieval/status").json()
    assert status["total"] == 2

    search = client.post(
        "/v1/retrieval/search",
        json={"query": "Paris capital France", "limit": 3},
    )
    assert search.status_code == 200, search.text
    assert seeded["paris"] not in [
        item["note_id"] for item in search.json()["items"]
    ]


def test_rebuild_clears_the_derived_vectors(client: TestClient) -> None:
    _seed(client)
    _index(client)
    rebuilt = client.post("/v1/retrieval/rebuild")
    assert rebuilt.status_code == 200, rebuilt.text
    assert rebuilt.json()["indexed"] == 0
    assert rebuilt.json()["stale"] == 3
    assert _index(client)["remaining"] == 0


def test_sidecar_is_a_derived_file_beside_the_library(
    client: TestClient,
    database_url: str,
) -> None:
    _seed(client)
    _index(client)
    path = database_url.removeprefix("sqlite+pysqlite:///")
    sidecar = Path(f"{path}.assistant-index.sqlite")
    assert sidecar.is_file()
    assert sidecar.name.endswith(".assistant-index.sqlite")


def test_retrieval_reports_unavailable_without_a_model(
    database_url: str,
) -> None:
    context = create_app_context(
        database_url=database_url,
        environment="production",
    )
    try:
        client = TestClient(create_app(context), raise_server_exceptions=False)
        status = client.get("/v1/retrieval/status")
        assert status.status_code == 200
        assert status.json()["available"] is False
        assert status.json()["indexed"] == 0

        search = client.post(
            "/v1/retrieval/search",
            json={"query": "anything"},
        )
        assert search.status_code == 503
        assert search.json()["error"]["code"] == "retrieval_unavailable"

        index = client.post("/v1/retrieval/index", json={"limit": 10})
        assert index.status_code == 503

        suggest = client.post(
            "/v1/retrieval/suggest",
            json={
                "note_type": "basic",
                "fields": {"front": "Anything at all"},
            },
        )
        assert suggest.status_code == 503
        assert suggest.json()["error"]["code"] == "retrieval_unavailable"
    finally:
        context.dispose()


class _LegacyEmbedder(HashingTextEmbedder):
    """A previous model generation; same dimensions, different identity."""

    model_id = "legacy-test-model"


def test_index_prunes_vectors_from_a_previous_model(
    database_url: str,
) -> None:
    legacy = create_app_context(
        database_url=database_url,
        environment="test",
        embedder=_LegacyEmbedder(),
    )
    try:
        client = TestClient(create_app(legacy))
        _seed(client)
        assert _index(client)["remaining"] == 0
    finally:
        legacy.dispose()

    current = create_app_context(database_url=database_url, environment="test")
    try:
        client = TestClient(create_app(current))
        status = client.get("/v1/retrieval/status").json()
        assert status["model_id"] == "fsrs-test-hash-384-v1"
        assert status["stale"] == 3
        assert _index(client)["remaining"] == 0
    finally:
        current.dispose()

    path = database_url.removeprefix("sqlite+pysqlite:///")
    sidecar = Path(f"{path}.assistant-index.sqlite")
    with sqlite3.connect(sidecar) as connection:
        models = [
            row[0]
            for row in connection.execute(
                "SELECT DISTINCT model_id FROM retrieval_documents "
                "ORDER BY model_id"
            ).fetchall()
        ]
    assert models == ["fsrs-test-hash-384-v1"]
