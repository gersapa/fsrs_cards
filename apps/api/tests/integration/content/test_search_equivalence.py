"""SQL search must agree with the Python evaluator point for point."""

from __future__ import annotations

from uuid import UUID

from fastapi.testclient import TestClient

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.modules.content.models import CardFilter
from fsrs_cards_api.modules.content.service import ContentService
from tests.integration.content.search_corpus import (
    QUERIES,
    SORTS,
    seed_browser_corpus,
)


def _page(
    service: ContentService,
    user: object,
    *,
    query: str,
    sort: str,
    direction: str,
    limit: int,
    offset: int,
) -> tuple[int, tuple[object, ...]]:
    page = service.browse_cards(
        user,  # type: ignore[arg-type]
        query=query,
        sort=sort,
        direction=direction,
        limit=limit,
        offset=offset,
    )
    return page.total, tuple(row.card_id for row in page.items)


def test_sql_and_python_paths_agree(
    client: TestClient,
    context: AppContext,
) -> None:
    seed_browser_corpus(client)
    user = context.local_profile_id()
    python_service = ContentService(
        SqlContentUnitOfWorkFactory(context.session_factory),
        context.clock,
        browser_search_backend="python",
    )
    sql_service = context.content_service
    for query in QUERIES:
        for sort in SORTS:
            for direction in ("asc", "desc"):
                expected = _page(
                    python_service,
                    user,
                    query=query,
                    sort=sort,
                    direction=direction,
                    limit=100,
                    offset=0,
                )
                actual = _page(
                    sql_service,
                    user,
                    query=query,
                    sort=sort,
                    direction=direction,
                    limit=100,
                    offset=0,
                )
                assert actual == expected, (query, sort, direction)
        for offset, limit in ((1, 2), (2, 1)):
            expected = _page(
                python_service,
                user,
                query=query,
                sort="sort_field",
                direction="asc",
                limit=limit,
                offset=offset,
            )
            actual = _page(
                sql_service,
                user,
                query=query,
                sort="sort_field",
                direction="asc",
                limit=limit,
                offset=offset,
            )
            assert actual == expected, (query, offset, limit)


def test_relevance_order_agrees_between_paths(
    client: TestClient,
    context: AppContext,
) -> None:
    seeded = seed_browser_corpus(client)
    user = context.local_profile_id()
    note_ids = [UUID(note["note_id"]) for note in seeded["notes"]]
    # Deliberately not sorted or in creation order.
    order = [note_ids[2], note_ids[0], note_ids[3], note_ids[1]]
    python_service = ContentService(
        SqlContentUnitOfWorkFactory(context.session_factory),
        context.clock,
        browser_search_backend="python",
    )
    sql_service = context.content_service
    for direction in ("asc", "desc"):
        expected = python_service.browse_cards(
            user,
            query="",
            sort="relevance",
            direction=direction,
            limit=500,
            offset=0,
            note_ids=order,
        )
        actual = sql_service.browse_cards(
            user,
            query="",
            sort="relevance",
            direction=direction,
            limit=500,
            offset=0,
            note_ids=order,
        )
        assert actual.total == expected.total
        assert [row.card_id for row in actual.items] == [
            row.card_id for row in expected.items
        ], direction

    # Paging inside the relevance order agrees as well.
    for offset, limit in ((1, 2), (2, 1)):
        expected = python_service.browse_cards(
            user,
            query="",
            sort="relevance",
            direction="asc",
            limit=limit,
            offset=offset,
            note_ids=order,
        )
        actual = sql_service.browse_cards(
            user,
            query="",
            sort="relevance",
            direction="asc",
            limit=limit,
            offset=offset,
            note_ids=order,
        )
        assert [row.card_id for row in actual.items] == [
            row.card_id for row in expected.items
        ], (offset, limit)


def test_search_consumers_agree(
    client: TestClient,
    context: AppContext,
) -> None:
    seed_browser_corpus(client)
    user = context.local_profile_id()
    python_service = ContentService(
        SqlContentUnitOfWorkFactory(context.session_factory),
        context.clock,
        browser_search_backend="python",
    )
    sql_service = context.content_service
    for query in QUERIES:
        assert sql_service.search_note_ids(user, query) == (
            python_service.search_note_ids(user, query)
        )
        assert set(sql_service.search_card_ids(user, query)) == set(
            python_service.search_card_ids(user, query)
        )
        card_filter = CardFilter(query=query)
        assert set(sql_service.scope_card_ids(user, card_filter)) == set(
            python_service.scope_card_ids(user, card_filter)
        )
