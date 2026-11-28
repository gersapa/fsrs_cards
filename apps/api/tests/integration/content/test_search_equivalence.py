"""SQL search must agree with the Python evaluator point for point."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import browser_cards
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.modules.content.browser_sort import (
    browser_value_key,
    has_missing_policy,
    is_missing,
)
from fsrs_cards_api.modules.content.models import CardFilter
from fsrs_cards_api.modules.content.service import ContentService
from tests.integration.content.search_corpus import (
    QUERIES,
    SORTS,
    seed_browser_corpus,
    seed_mixed_browser_corpus,
)

# Sorts whose corpus has both a present and a missing row.
MIXED_SORTS = frozenset(
    {
        "interval",
        "first_review",
        "last_review",
        "difficulty",
        "stability",
        "easyness",
        "time_average",
        "reps",
        "reviews",
        "lapses",
        "postponed",
        "flag",
        "sort_field",
        "answer",
        "tags",
        "field:front",
        "field:text",
    }
)

# Every query runs against these sorts, and every sort runs against these
# queries. The cross-product otherwise repeats the same parser and evaluator
# paths thousands of times for a four-card corpus.
REPRESENTATIVE_SORTS = (
    "none",
    "sort_field",
    "due",
    "interval",
    "retention",
    "tags",
)
REPRESENTATIVE_QUERIES = (
    "",
    "paris",
    "(capital or science) -tag:geography",
    "deck:Default::Spanish",
    "cap*",
    "prop:due<=0 -is:new -is:suspended -is:buried",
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
    def compare(
        query: str,
        sort: str,
        direction: str,
        *,
        limit: int = 100,
        offset: int = 0,
    ) -> None:
        expected = _page(
            python_service,
            user,
            query=query,
            sort=sort,
            direction=direction,
            limit=limit,
            offset=offset,
        )
        actual = _page(
            sql_service,
            user,
            query=query,
            sort=sort,
            direction=direction,
            limit=limit,
            offset=offset,
        )
        assert actual == expected, (query, sort, direction, limit, offset)

    # Every query against the representative sorts.
    for query in QUERIES:
        for sort in REPRESENTATIVE_SORTS:
            for direction in ("asc", "desc"):
                compare(query, sort, direction)
        for offset, limit in ((1, 2), (2, 1)):
            compare(
                query,
                "sort_field",
                "asc",
                limit=limit,
                offset=offset,
            )

    # Every remaining sort against the representative queries.
    for sort in SORTS:
        if sort in REPRESENTATIVE_SORTS:
            continue
        for query in REPRESENTATIVE_QUERIES:
            for direction in ("asc", "desc"):
                compare(query, sort, direction)


def test_missing_values_sort_last_and_agree(
    client: TestClient,
    context: AppContext,
) -> None:
    seed_mixed_browser_corpus(client, context)
    user = context.local_profile_id()
    python_service = ContentService(
        SqlContentUnitOfWorkFactory(context.session_factory),
        context.clock,
        browser_search_backend="python",
    )
    sql_service = context.content_service
    for sort in SORTS:
        for direction in ("asc", "desc"):
            expected = python_service.browse_cards(
                user,
                query="",
                sort=sort,
                direction=direction,
                limit=500,
                offset=0,
            )
            actual = sql_service.browse_cards(
                user,
                query="",
                sort=sort,
                direction=direction,
                limit=500,
                offset=0,
            )
            assert [row.card_id for row in actual.items] == [
                row.card_id for row in expected.items
            ], (sort, direction)
            flags = [is_missing(row, sort) for row in expected.items]
            assert flags == sorted(flags), (sort, direction)
            if sort in MIXED_SORTS:
                assert any(flags) and not all(flags), sort
            elif not has_missing_policy(sort):
                assert not any(flags), sort
            present = [
                row
                for row, missing in zip(expected.items, flags, strict=True)
                if not missing
            ]
            keys = [browser_value_key(row, sort) for row in present]
            assert keys == sorted(keys, reverse=direction == "desc"), (
                sort,
                direction,
            )


def test_extended_properties_and_absolute_dates_agree(
    client: TestClient,
    context: AppContext,
) -> None:
    seeded = seed_mixed_browser_corpus(client, context)
    user = context.local_profile_id()
    python_service = ContentService(
        SqlContentUnitOfWorkFactory(context.session_factory),
        context.clock,
        browser_search_backend="python",
    )
    sql_service = context.content_service
    today = context.clock.now_utc().date()
    reviewed_a_day = (today - timedelta(days=5)).isoformat()
    reviewed_c_day = (today - timedelta(days=10)).isoformat()
    reviewed_c_due = (today + timedelta(days=3)).isoformat()
    queries = [
        "prop:retention>=0.9",
        "prop:interval>=14",
        "prop:interval=0",
        "prop:last_review>=5",
        "prop:last_review<5",
        "prop:last_review!=5",
        "prop:postpones>=1",
        f"prop:last_day={reviewed_c_day}",
        f"prop:last_day>={reviewed_a_day}",
        f"prop:due_day={reviewed_c_due}",
        f"prop:added_day={today}",
        f"prop:added_day!={today}",
        f"prop:added_day<{today}",
        f"prop:added_day>={today - timedelta(days=1)}",
        "noteexact:Cloze",
        "deckexact:Default",
    ]
    for query in queries:
        expected = _page(
            python_service,
            user,
            query=query,
            sort="sort_field",
            direction="asc",
            limit=500,
            offset=0,
        )
        actual = _page(
            sql_service,
            user,
            query=query,
            sort="sort_field",
            direction="asc",
            limit=500,
            offset=0,
        )
        assert actual == expected, query
    assert seeded["card_ids"]["reviewed_a"] in _page(
        python_service,
        user,
        query="prop:postpones>=1",
        sort="sort_field",
        direction="asc",
        limit=500,
        offset=0,
    )[1]
    assert _page(
        sql_service,
        user,
        query=f"prop:last_day={reviewed_c_day}",
        sort="sort_field",
        direction="asc",
        limit=500,
        offset=0,
    )[1] == (seeded["card_ids"]["reviewed_c"],)


def test_time_average_keeps_sub_millisecond_order(
    client: TestClient,
    context: AppContext,
) -> None:
    seeded = seed_mixed_browser_corpus(client, context)
    user = context.local_profile_id()
    page = context.content_service.browse_cards(
        user,
        query="",
        sort="time_average",
        direction="asc",
        limit=500,
        offset=0,
    )
    pair = {seeded["card_ids"]["reviewed_c"], seeded["card_ids"]["reviewed_a"]}
    order = [row.card_id for row in page.items if row.card_id in pair]
    # 1998/2 ms = 0.999 s, 1999/2 ms = 0.9995 s. Integer division would tie
    # the two values and let the tie-breakers decide instead.
    assert order == [
        seeded["card_ids"]["reviewed_c"],
        seeded["card_ids"]["reviewed_a"],
    ]


def test_missing_boundary_pagination_agrees(
    client: TestClient,
    context: AppContext,
) -> None:
    seed_mixed_browser_corpus(client, context)
    user = context.local_profile_id()
    python_service = ContentService(
        SqlContentUnitOfWorkFactory(context.session_factory),
        context.clock,
        browser_search_backend="python",
    )
    sql_service = context.content_service
    for sort in (
        "sort_field",
        "field:front",
        "field:text",
        "interval",
        "reviews",
        "flag",
        "tags",
    ):
        full = python_service.browse_cards(
            user,
            query="",
            sort=sort,
            direction="asc",
            limit=500,
            offset=0,
        )
        flags = [is_missing(row, sort) for row in full.items]
        boundary = flags.index(True) if True in flags else len(flags)
        windows = {
            (0, 3),
            (max(0, boundary - 1), 3),
            (boundary, 3),
        }
        for direction in ("asc", "desc"):
            for offset, limit in sorted(windows):
                expected = python_service.browse_cards(
                    user,
                    query="",
                    sort=sort,
                    direction=direction,
                    limit=limit,
                    offset=offset,
                )
                actual = sql_service.browse_cards(
                    user,
                    query="",
                    sort=sort,
                    direction=direction,
                    limit=limit,
                    offset=offset,
                )
                assert [row.card_id for row in actual.items] == [
                    row.card_id for row in expected.items
                ], (sort, direction, offset, limit)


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


def test_added_day_uses_the_study_calendar(
    client: TestClient,
    context: AppContext,
) -> None:
    seeded = seed_mixed_browser_corpus(client, context)
    user = context.local_profile_id()
    card_ids = seeded["card_ids"]
    before_day = card_ids["reviewed_a"]
    at_day_start = card_ids["reviewed_c"]

    settings = client.get("/v1/settings").json()
    changed = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "timezone": "Europe/Berlin",
            "day_start_hour": 3,
        },
    )
    assert changed.status_code == 200, changed.text

    # Europe/Berlin is UTC+2 on 2026-10-15, so the study day starts at 01:00
    # UTC. One card is one minute before it and one is exactly at it.
    with context.session_factory() as session:
        session.execute(
            update(browser_cards)
            .where(
                browser_cards.c.user_id == user,
                browser_cards.c.card_id == before_day,
            )
            .values(created_at=datetime(2026, 10, 15, 0, 59, tzinfo=UTC))
        )
        session.execute(
            update(browser_cards)
            .where(
                browser_cards.c.user_id == user,
                browser_cards.c.card_id == at_day_start,
            )
            .values(created_at=datetime(2026, 10, 15, 1, 0, tzinfo=UTC))
        )
        session.commit()

    python_service = ContentService(
        SqlContentUnitOfWorkFactory(context.session_factory),
        context.clock,
        browser_search_backend="python",
    )
    sql_service = context.content_service
    query = "prop:added_day=2026-10-15"
    expected = _page(
        python_service,
        user,
        query=query,
        sort="sort_field",
        direction="asc",
        limit=500,
        offset=0,
    )[1]
    actual = _page(
        sql_service,
        user,
        query=query,
        sort="sort_field",
        direction="asc",
        limit=500,
        offset=0,
    )[1]
    assert actual == expected
    assert at_day_start in actual
    assert before_day not in actual
