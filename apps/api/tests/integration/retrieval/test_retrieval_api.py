"""HTTP contracts for local semantic retrieval."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context
from fsrs_cards_api.infrastructure.retrieval.hashing import HashingTextEmbedder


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


def _index_notes(client: TestClient, note_ids: list[str]) -> dict[str, object]:
    response = client.post(
        "/v1/retrieval/index-notes",
        json={"note_ids": note_ids},
    )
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


def test_search_limit_accepts_the_browser_ceiling_and_rejects_more(
    client: TestClient,
) -> None:
    _seed(client)
    _index(client)

    accepted = client.post(
        "/v1/retrieval/search",
        json={"query": "cell division", "limit": 100},
    )
    assert accepted.status_code == 200, accepted.text

    limited = client.post(
        "/v1/retrieval/search",
        json={"query": "cell division", "limit": 1},
    )
    assert limited.status_code == 200, limited.text
    body = limited.json()
    assert len(body["items"]) == 1
    assert body["matched"] > len(body["items"])

    rejected = client.post(
        "/v1/retrieval/search",
        json={"query": "cell division", "limit": 101},
    )
    assert rejected.status_code == 422


def test_min_score_filters_weak_matches(client: TestClient) -> None:
    _seed(client)
    _index(client)

    unfiltered = client.post(
        "/v1/retrieval/search",
        json={"query": "mitosis cell division", "limit": 3},
    )
    assert unfiltered.status_code == 200, unfiltered.text
    items = unfiltered.json()["items"]
    assert len(items) >= 2
    assert unfiltered.json()["matched"] == len(items)

    # Keep the best hit but drop the rest by requiring a score just above the
    # runner-up's.
    threshold = min(1.0, items[1]["score"] + 1e-6)
    filtered = client.post(
        "/v1/retrieval/search",
        json={
            "query": "mitosis cell division",
            "limit": 3,
            "min_score": threshold,
        },
    )
    assert filtered.status_code == 200, filtered.text
    kept = filtered.json()["items"]
    assert kept
    assert len(kept) < len(items)
    assert filtered.json()["matched"] == len(kept)
    assert all(item["score"] >= threshold for item in kept)

    # Omitting min_score preserves the old result set.
    unchanged = client.post(
        "/v1/retrieval/search",
        json={"query": "mitosis cell division", "limit": 3, "min_score": None},
    )
    assert [item["note_id"] for item in unchanged.json()["items"]] == [
        item["note_id"] for item in items
    ]


def test_exclude_from_search_omits_the_field_and_invalidates_vectors(
    client: TestClient,
    context: AppContext,
) -> None:
    deck_id = _deck(client)
    with_hidden = _note(
        client,
        deck_id=deck_id,
        front="alpha ordinary",
        back="zzhiddenzz",
    )
    with_visible = _note(
        client,
        deck_id=deck_id,
        front="zzhiddenzz alpha",
        back="ordinary",
    )
    _index(client)

    def search() -> list[dict[str, object]]:
        response = client.post(
            "/v1/retrieval/search",
            json={
                "query": "zzhiddenzz",
                "limit": 10,
                "min_score": 1e-9,
            },
        )
        assert response.status_code == 200, response.text
        return response.json()["items"]

    before = {item["note_id"] for item in search()}
    assert with_hidden in before
    assert with_visible in before

    user = context.local_profile_id()
    before_doc = context.content_service.get_index_document(
        user,
        UUID(with_hidden),
    )
    assert "zzhiddenzz" in before_doc.index_fields["back"]

    note_type = next(
        item
        for item in client.get("/v1/note-types").json()
        if item["key"] == "basic"
    )
    fields = [
        {
            "name": field["name"],
            "original_name": field["name"],
            "description": field["description"],
            "font_name": field["font_name"],
            "font_size": field["font_size"],
            "html_editor": field["html_editor"],
            "rtl": field["rtl"],
            "collapsed": field["collapsed"],
            "exclude_from_search": field["name"] == "back",
        }
        for field in note_type["fields"]
    ]
    updated = client.put(
        f"/v1/note-types/{note_type['note_type_id']}/fields",
        json={"fields": fields},
    )
    assert updated.status_code == 200, updated.text

    # The composition and its identity changed, so the old vectors are stale.
    status = client.get("/v1/retrieval/status").json()
    assert status["indexed"] < status["total"]
    after_doc = context.content_service.get_index_document(
        user,
        UUID(with_hidden),
    )
    assert "back" not in after_doc.index_fields
    assert after_doc.fields["back"] == "zzhiddenzz"
    assert after_doc.content_hash != before_doc.content_hash

    _index(client)
    after = {item["note_id"] for item in search()}
    assert with_hidden not in after
    assert with_visible in after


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


def test_suggest_considers_a_wide_neighbour_window(
    client: TestClient,
) -> None:
    deck_id = _deck(client)
    base = "windowtoken alpha beta gamma"
    for _ in range(14):
        _note(client, deck_id=deck_id, front=base, back="")
    for _ in range(2):
        _note(
            client,
            deck_id=deck_id,
            front=f"{base} tagged",
            back="",
            tags=["windowtag"],
        )
    _index(client)

    payload = {
        "note_type": "basic",
        "fields": {"front": base, "back": ""},
    }
    narrow = client.post(
        "/v1/retrieval/suggest",
        json={**payload, "limit": 12},
    )
    assert narrow.status_code == 200, narrow.text
    assert narrow.json()["tags"] == []

    wide = client.post(
        "/v1/retrieval/suggest",
        json={**payload, "limit": 100},
    )
    assert wide.status_code == 200, wide.text
    assert [tag["name"] for tag in wide.json()["tags"]] == ["windowtag"]

    rejected = client.post(
        "/v1/retrieval/suggest",
        json={**payload, "limit": 101},
    )
    assert rejected.status_code == 422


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


def test_suggest_respects_settings_caps_and_floors(
    client: TestClient,
) -> None:
    preset_id = client.get("/v1/presets").json()[0]["preset_id"]
    decks = []
    for index in range(4):
        created = client.post(
            "/v1/decks",
            json={"name": f"Settings deck {index}", "preset_id": preset_id},
        )
        assert created.status_code == 201, created.text
        decks.append(created.json()["deck_id"])

    for index, deck_id in enumerate(decks):
        for _ in range(2):
            _note(
                client,
                deck_id=deck_id,
                front=f"settingswindow shared phrase deck{index}",
                back="",
                tags=[f"settings-tag-{index}"],
            )
    _index(client)

    settings = client.get("/v1/settings").json()
    configured = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "suggestions": {
                "max_tags": 4,
                "tag_min_similarity": 0.30,
                "max_decks": 2,
                "deck_min_similarity": 0.30,
            },
        },
    )
    assert configured.status_code == 200, configured.text

    response = client.post(
        "/v1/retrieval/suggest",
        json={
            "note_type": "basic",
            "fields": {"front": "settingswindow shared phrase", "back": ""},
            "limit": 100,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert 0 < len(body["tags"]) <= 4
    assert 0 < len(body["decks"]) <= 2

    raised = client.patch(
        "/v1/settings",
        json={
            "version": configured.json()["version"],
            "suggestions": {
                "tag_min_similarity": 1.0,
                "deck_min_similarity": 1.0,
            },
        },
    )
    assert raised.status_code == 200, raised.text

    strict = client.post(
        "/v1/retrieval/suggest",
        json={
            "note_type": "basic",
            "fields": {"front": "settingswindow shared phrase", "back": ""},
            "limit": 100,
        },
    )
    assert strict.status_code == 200, strict.text
    assert strict.json()["tags"] == []
    assert strict.json()["decks"] == []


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


def test_targeted_index_embeds_only_stale_notes(client: TestClient) -> None:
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

    result = _index_notes(client, [seeded["mitosis"], seeded["paris"]])
    assert result["processed"] == 1
    assert result["skipped"] == 1
    assert result["model_id"] == "fsrs-test-hash-384-v1"
    assert client.get("/v1/retrieval/status").json()["stale"] == 0

    again = _index_notes(client, [seeded["mitosis"]])
    assert again["processed"] == 0
    assert again["skipped"] == 1


def test_targeted_index_skips_missing_and_deleted_notes(
    client: TestClient,
) -> None:
    seeded = _seed(client)
    response = client.delete(f"/v1/notes/{seeded['paris']}")
    assert response.status_code == 204, response.text

    result = _index_notes(
        client,
        [seeded["mitosis"], str(uuid4())],
    )
    assert result["processed"] == 1
    assert result["skipped"] == 1


def test_targeted_index_validates_note_id_bounds(client: TestClient) -> None:
    empty = client.post("/v1/retrieval/index-notes", json={"note_ids": []})
    assert empty.status_code == 422, empty.text
    too_many = client.post(
        "/v1/retrieval/index-notes",
        json={"note_ids": [str(uuid4()) for _ in range(201)]},
    )
    assert too_many.status_code == 422, too_many.text


def test_targeted_index_unavailable_without_a_model(
    database_url: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("FSRS_ALLOW_UNAUTHENTICATED_LOCAL", "1")
    context = create_app_context(
        database_url=database_url,
        environment="production",
    )
    try:
        client = TestClient(create_app(context), raise_server_exceptions=False)
        response = client.post(
            "/v1/retrieval/index-notes",
            json={"note_ids": [str(uuid4())]},
        )
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "retrieval_unavailable"
    finally:
        context.dispose()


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
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("FSRS_ALLOW_UNAUTHENTICATED_LOCAL", "1")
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
