"""Run the shared browser-search corpus against the live API."""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.integration.content.search_corpus import (
    QUERIES,
    SORTS,
    page_signature,
    seed_browser_corpus,
)


def _browse(
    client: TestClient,
    *,
    query: str,
    sort: str = "sort_field",
    direction: str = "asc",
) -> dict[str, object]:
    response = client.get(
        "/v1/browser/cards",
        params={"query": query, "sort": sort, "direction": direction},
    )
    assert response.status_code == 200, (query, sort, direction, response.text)
    return response.json()


def test_corpus_queries_are_deterministic(client: TestClient) -> None:
    seed_browser_corpus(client)
    for query in QUERIES:
        first = page_signature(_browse(client, query=query))
        second = page_signature(_browse(client, query=query))
        assert first == second, query


def test_corpus_sorts_are_deterministic(client: TestClient) -> None:
    seed_browser_corpus(client)
    for sort in SORTS:
        for direction in ("asc", "desc"):
            first = page_signature(
                _browse(client, query="", sort=sort, direction=direction)
            )
            second = page_signature(
                _browse(client, query="", sort=sort, direction=direction)
            )
            assert first == second, (sort, direction)
