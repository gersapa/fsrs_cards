"""HTTP contract for the card browser search endpoint."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from types import SimpleNamespace
from uuid import UUID

from fastapi.testclient import TestClient
from fsrs_core.domain.card import State
from fsrs_core.kernel.ids import UserId
from sqlalchemy import func, select, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)
from fsrs_cards_api.infrastructure.content.models import card_schedule_changes
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from fsrs_cards_api.modules.content.browser_sort import (
    browser_value_key,
    is_missing,
)
from fsrs_cards_api.modules.content.rsd import RsdCondition
from fsrs_cards_api.modules.content.service import ContentService
from tests.integration.content.search_corpus import (
    SORTS,
    seed_mixed_browser_corpus,
)


def _seed(client: TestClient) -> dict[str, object]:
    deck = client.get("/v1/decks").json()[0]
    basic = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Capital of France?", "back": "Paris"},
            "tags": ["Geography"],
            "importance_tier": "a",
        },
    )
    assert basic.status_code == 201, basic.text
    cloze = client.post(
        "/v1/notes",
        json={
            "note_type": "cloze",
            "deck_id": deck["deck_id"],
            "fields": {
                "text": "Alpha {{c1::beta}} and {{c2::gamma}}",
                "back_extra": "Greek letters",
            },
            "tags": ["Science"],
        },
    )
    assert cloze.status_code == 201, cloze.text
    return {
        "deck": deck,
        "basic": basic.json(),
        "cloze": cloze.json(),
    }


def _rows(client: TestClient, query: str = "", **params: object) -> list[dict[str, object]]:
    response = client.get(
        "/v1/browser/cards",
        params={"query": query, **params},
    )
    assert response.status_code == 200, response.text
    return response.json()["items"]


def test_tag_search_matches_tags_not_field_text(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    response = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {
                "front": "A cardiac catheterization vignette",
                "back": "Answer",
            },
            "tags": ["cardiology"],
        },
    )
    assert response.status_code == 201, response.text
    note_id = response.json()["note_id"]

    def total(query: str) -> int:
        page = client.get(
            "/v1/browser/cards",
            params={"query": query, "note_ids": [note_id]},
        )
        assert page.status_code == 200, page.text
        return page.json()["total"]

    assert total("cardiac") == 1
    assert total("tag:cardiac") == 0
    assert total("tag:cardiology") == 1


def test_tagexact_matches_only_the_exact_tag(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    response = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Exact tag scope", "back": "Answer"},
            "tags": ["heart::failure"],
        },
    )
    assert response.status_code == 201, response.text
    note_id = response.json()["note_id"]

    def total(query: str) -> int:
        page = client.get(
            "/v1/browser/cards",
            params={"query": query, "note_ids": [note_id]},
        )
        assert page.status_code == 200, page.text
        return page.json()["total"]

    assert total("tag:heart") == 1
    assert total("tag:heart::fail") == 0
    assert total("tag:*heart*") == 1
    assert total("tagexact:heart") == 0
    assert total("tagexact:heart::fail") == 0
    assert total("tagexact:heart::failure") == 1


def test_browser_lists_one_row_per_card(
    client: TestClient, context: AppContext
) -> None:
    seeded = _seed(client)
    page = client.get("/v1/browser/cards").json()
    assert page["total"] == 3
    assert page["limit"] == 100
    assert page["offset"] == 0

    by_note = {row["note_id"]: row for row in page["items"]}
    basic = by_note[seeded["basic"]["note_id"]]
    assert basic["sort_field"] == "Capital of France?"
    assert basic["sort_field_name"] == "front"
    assert basic["answer"] == "Paris"
    assert basic["deck_path"] == "Default"
    assert basic["note_type"] == "basic"
    assert basic["note_type_name"] == "Basic"
    assert basic["importance_tier"] == "a"
    assert basic["importance_source"] == "note"
    assert basic["importance_value"] == 9.0
    assert basic["importance_label"] == "Vital"
    assert basic["tags"] == ["geography"]
    assert basic["state"] == 0
    assert basic["retention"] == 0.9
    assert basic["interval_days"] is None
    assert basic["first_review"] is None
    assert basic["first_review_day"] is None
    assert basic["last_review_day"] is None
    assert basic["review_count"] == 0
    assert basic["postponed_count"] == 0
    assert basic["importance_average"] == 9.0
    assert len(basic["importance_breakdown"]) == 1
    assert basic["importance_breakdown"][0]["importance_tier"] == "a"
    assert basic["importance_breakdown"][0]["importance_value"] == 9.0
    assert basic["time_average_seconds"] is None
    assert basic["retrievability"] is None
    calendar = context.content_service.get_settings(
        context.local_profile_id()
    ).calendar
    assert basic["created_day"] == str(
        calendar.study_day(datetime.fromisoformat(basic["created_at"]))
    )
    assert basic["updated_day"] == str(
        calendar.study_day(datetime.fromisoformat(basic["updated_at"]))
    )
    cloze = by_note[seeded["cloze"]["note_id"]]
    assert cloze["sort_field_name"] == "text"
    # Cloze's sort field is the cloze text, so the Answer column is Back Extra.
    assert cloze["answer"] == "Greek letters"
    assert basic["days_until_due"] == 0

    assert len([row for row in page["items"] if row["note_id"] == seeded["cloze"]["note_id"]]) == 2
    cloze_rows = [
        row for row in page["items"] if row["note_id"] == seeded["cloze"]["note_id"]
    ]
    assert all(row["importance_average"] == 2.0 for row in cloze_rows)
    assert len(cloze_rows[0]["importance_breakdown"]) == 2
    assert all(row["importance_tier"] == "c" for row in cloze_rows)


def test_search_terms_filter_cards(client: TestClient) -> None:
    _seed(client)
    assert len(_rows(client, "paris")) == 1
    assert len(_rows(client, "tag:science")) == 2
    assert len(_rows(client, "tag:geo")) == 0
    assert len(_rows(client, "tag:geo*")) == 1
    assert len(_rows(client, "note:cloze")) == 2
    assert len(_rows(client, "note:Basic")) == 1
    assert len(_rows(client, "deck:Default")) == 3
    assert len(_rows(client, "is:new")) == 3
    assert len(_rows(client, "prop:importance=a")) == 1
    assert len(_rows(client, "tag:science or tag:geography")) == 3
    assert len(_rows(client, "-tag:science")) == 1
    assert _rows(client, "no-such-text") == []


def test_search_respects_suspension_flag_and_burial(client: TestClient) -> None:
    seeded = _seed(client)
    basic = seeded["basic"]
    card_id = basic["cards"][0]["card_id"]

    assert client.post(f"/v1/cards/{card_id}/suspend").status_code == 204
    suspended = _rows(client, "is:suspended")
    assert [row["card_id"] for row in suspended] == [card_id]

    assert client.put(f"/v1/cards/{card_id}/flag", json={"flag": 2}).status_code == 200
    flagged = _rows(client, "flag:2")
    assert [row["card_id"] for row in flagged] == [card_id]

    assert client.post(f"/v1/cards/{card_id}/bury").status_code == 204
    buried = _rows(client, "is:buried")
    assert [row["card_id"] for row in buried] == [card_id]

    assert client.delete(f"/v1/cards/{card_id}/suspend").status_code == 204
    assert _rows(client, "is:suspended") == []


def test_note_ids_restrict_rows_to_those_notes(client: TestClient) -> None:
    seeded = _seed(client)
    basic = seeded["basic"]
    cloze = seeded["cloze"]
    basic_note_id = basic["note_id"]  # type: ignore[index]
    cloze_note_id = cloze["note_id"]  # type: ignore[index]

    rows = _rows(client, note_ids=[basic_note_id])
    assert rows
    assert {row["note_id"] for row in rows} == {basic_note_id}
    assert len(rows) == len(basic["cards"])  # type: ignore[index]

    # An unknown id selects nothing; omitting the filter still lists the library.
    assert (
        _rows(client, note_ids=["00000000-0000-0000-0000-000000000000"]) == []
    )
    assert len(_rows(client)) == 3

    # The filter combines with the normal search grammar.
    assert _rows(client, "back:Paris", note_ids=[basic_note_id])
    assert _rows(client, "back:Paris", note_ids=[cloze_note_id]) == []


def test_relevance_sort_follows_the_note_id_order(client: TestClient) -> None:
    seeded = _seed(client)
    basic_note_id = seeded["basic"]["note_id"]  # type: ignore[index]
    cloze_note_id = seeded["cloze"]["note_id"]  # type: ignore[index]

    ascending = _rows(
        client,
        sort="relevance",
        note_ids=[cloze_note_id, basic_note_id],
    )
    assert [row["note_id"] for row in ascending] == [
        cloze_note_id,
        cloze_note_id,
        basic_note_id,
    ]

    descending = _rows(
        client,
        sort="relevance",
        direction="desc",
        note_ids=[cloze_note_id, basic_note_id],
    )
    assert [row["note_id"] for row in descending] == [
        basic_note_id,
        cloze_note_id,
        cloze_note_id,
    ]

    # Ranks are per note, so a reordered list changes the page order.
    reordered = _rows(
        client,
        sort="relevance",
        note_ids=[basic_note_id, cloze_note_id],
    )
    assert [row["note_id"] for row in reordered] == [
        basic_note_id,
        cloze_note_id,
        cloze_note_id,
    ]


def test_relevance_sort_requires_note_ids(client: TestClient) -> None:
    _seed(client)
    response = client.get("/v1/browser/cards", params={"sort": "relevance"})
    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "content_error"


def test_sort_and_pagination(client: TestClient) -> None:
    _seed(client)
    response = client.get(
        "/v1/browser/cards",
        params={"sort": "sort_field", "direction": "desc", "limit": 1, "offset": 1},
    )
    assert response.status_code == 200, response.text
    page = response.json()
    assert page["total"] == 3
    assert len(page["items"]) == 1

    ascending = client.get(
        "/v1/browser/cards",
        params={"sort": "sort_field", "direction": "asc"},
    ).json()["items"]
    descending = client.get(
        "/v1/browser/cards",
        params={"sort": "sort_field", "direction": "desc"},
    ).json()["items"]
    assert [row["card_id"] for row in ascending] == [
        row["card_id"] for row in reversed(descending)
    ]

    by_due = _rows(client, sort="due")
    assert len(by_due) == 3


MIXED_MISSING_SORTS = frozenset(
    {
        "due",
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
    }
)

# JSON datetimes are strings, so only these values can be compared directly.
JSON_VALUE_SORTS = frozenset(SORTS) - {
    "due",
    "first_review",
    "last_review",
    "added",
    "edited",
    "none",
}


def test_missing_values_sort_last_both_directions(
    client: TestClient,
    context: AppContext,
) -> None:
    seed_mixed_browser_corpus(client, context)
    for sort in SORTS:
        for direction in ("asc", "desc"):
            rows = [
                SimpleNamespace(**row)
                for row in _rows(
                    client,
                    "",
                    sort=sort,
                    direction=direction,
                    limit=500,
                )
            ]
            flags = [is_missing(row, sort) for row in rows]
            assert flags == sorted(flags), (sort, direction)
            if sort in MIXED_MISSING_SORTS:
                assert any(flags) and not all(flags), sort
            if sort not in JSON_VALUE_SORTS:
                continue
            present = [
                row
                for row, missing in zip(rows, flags, strict=True)
                if not missing
            ]
            keys = [browser_value_key(row, sort) for row in present]
            assert keys == sorted(keys, reverse=direction == "desc"), (
                sort,
                direction,
            )

    interval_rows = [
        SimpleNamespace(**row)
        for row in _rows(client, "", sort="interval", direction="asc", limit=500)
    ]
    zero_intervals = [row for row in interval_rows if row.interval_days == 0.0]
    assert zero_intervals
    assert not is_missing(zero_intervals[0], "interval")

    state_rows = [
        SimpleNamespace(**row)
        for row in _rows(client, "", sort="state", direction="asc", limit=500)
    ]
    assert not any(is_missing(row, "state") for row in state_rows)

    flag_rows = [
        SimpleNamespace(**row)
        for row in _rows(client, "", sort="flag", direction="asc", limit=500)
    ]
    assert any(is_missing(row, "flag") for row in flag_rows)
    assert any(row.flag == 4 and not is_missing(row, "flag") for row in flag_rows)


def test_browser_counts_match_the_sidebar_filters(client: TestClient) -> None:
    seeded = _seed(client)
    card_id = seeded["basic"]["cards"][0]["card_id"]  # type: ignore[index]
    assert client.put(f"/v1/cards/{card_id}/flag", json={"flag": 2}).status_code == 200
    assert client.post(f"/v1/cards/{card_id}/bury").status_code == 204

    response = client.get("/v1/browser/counts")
    assert response.status_code == 200, response.text
    counts = response.json()

    for flag in range(0, 7):
        assert counts["flags"][str(flag)] == len(_rows(client, f"flag:{flag}"))
    assert counts["flags"]["2"] == 1
    assert counts["states"]["new"] == 3
    assert counts["states"]["buried"] == 1
    assert counts["decks"]["Default"] == 3
    assert counts["note_types"] == {"Basic": 1, "Cloze": 2}
    assert set(counts["today"]) == {
        "all_due",
        "due_today",
        "overdue",
        "added",
        "edited",
        "studied",
    }
    assert counts["today"]["added"] == 3
    assert counts["today"]["overdue"] == 0
    assert counts["today"]["all_due"] == counts["today"]["due_today"]


def test_browser_counts_cover_edges_and_deck_rollup(client: TestClient) -> None:
    _seed(client)
    rows = _rows(client)
    first, second, third = (row["card_id"] for row in rows[:3])
    assert client.put(f"/v1/cards/{first}/flag", json={"flag": 7}).status_code == 200
    assert client.put(f"/v1/cards/{second}/flag", json={"flag": 2}).status_code == 200
    assert client.post(f"/v1/cards/{third}/suspend").status_code == 204
    assert client.post(f"/v1/cards/{second}/bury").status_code == 204

    parent = client.get("/v1/decks").json()[0]
    preset_id = client.get("/v1/presets").json()[0]["preset_id"]
    child = client.post(
        "/v1/decks",
        json={
            "name": "Child",
            "preset_id": preset_id,
            "parent_id": parent["deck_id"],
        },
    )
    assert child.status_code == 201, child.text
    child_id = child.json()["deck_id"]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": child_id,
            "fields": {"front": "child note", "back": "child answer"},
            "tags": [],
        },
    )
    assert created.status_code == 201, created.text

    counts = client.get("/v1/browser/counts").json()
    assert "7" not in counts["flags"]
    assert set(counts["flags"]) == {str(value) for value in range(0, 7)}
    assert counts["flags"]["0"] == 2
    assert counts["flags"]["2"] == 1
    assert counts["states"]["new"] == 4
    assert counts["states"]["suspended"] == 1
    assert counts["states"]["buried"] == 1
    assert counts["today"]["added"] == 4
    assert counts["today"]["edited"] == 4
    assert counts["today"]["studied"] == 0
    assert counts["today"]["overdue"] == 0
    assert counts["decks"] == {"Default": 4, f"{parent['name']}::Child": 1}
    assert counts["note_types"] == {"Basic": 2, "Cloze": 2}


def test_browser_counts_partition_due_by_study_day(
    client: TestClient,
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    deck = client.get("/v1/decks").json()[0]

    def create_card(front: str) -> UUID:
        created = client.post(
            "/v1/notes",
            json={
                "note_type": "basic",
                "deck_id": deck["deck_id"],
                "fields": {"front": front, "back": "answer"},
                "tags": [],
            },
        )
        assert created.status_code == 201, created.text
        return UUID(created.json()["cards"][0]["card_id"])

    overdue_id = create_card("overdue review")
    today_id = create_card("due later today")
    new_id = create_card("old new")
    suspended_id = create_card("suspended overdue")
    buried_id = create_card("buried overdue")

    now = context.clock.now_utc()
    calendar = content.get_settings(user).calendar
    study_day = calendar.study_day(now)
    today_start = calendar.day_start(study_day)
    tomorrow_start = calendar.day_start(study_day.add_days(1))
    later_today = now + (tomorrow_start - now) / 2

    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.card_id == overdue_id)
            .values(
                state=State.REVIEW.value,
                due=today_start - timedelta(hours=1),
                stability=10.0,
                difficulty=5.0,
                last_review=now - timedelta(days=12),
                reps=1,
                lapses=0,
                step=None,
            )
        )
        session.execute(
            update(cards)
            .where(cards.c.card_id == today_id)
            .values(
                state=State.LEARNING.value,
                step=1,
                due=later_today,
            )
        )
        session.execute(
            update(cards)
            .where(cards.c.card_id == new_id)
            .values(due=today_start - timedelta(days=30))
        )
        session.execute(
            update(cards)
            .where(cards.c.card_id == suspended_id)
            .values(
                state=State.REVIEW.value,
                due=today_start - timedelta(hours=1),
                stability=10.0,
                difficulty=5.0,
                last_review=now - timedelta(days=12),
                reps=1,
                lapses=0,
                step=None,
            )
        )
        session.execute(
            update(cards)
            .where(cards.c.card_id == buried_id)
            .values(
                state=State.REVIEW.value,
                due=today_start - timedelta(hours=1),
                stability=10.0,
                difficulty=5.0,
                last_review=now - timedelta(days=12),
                reps=1,
                lapses=0,
                step=None,
            )
        )
        session.commit()

    suspended = client.post(f"/v1/cards/{suspended_id}/suspend")
    assert suspended.status_code == 204, suspended.text
    buried = client.post(f"/v1/cards/{buried_id}/bury")
    assert buried.status_code == 204, buried.text
    with context.session_factory() as session:
        SqlBrowserIndexRepository(session).rebuild_user(user)
        session.commit()

    counts = client.get("/v1/browser/counts").json()["today"]
    queries = {
        "all_due": "prop:due<=0 -is:new -is:suspended -is:buried",
        "due_today": "prop:due=0 -is:new -is:suspended -is:buried",
        "overdue": "prop:due<0 -is:new -is:suspended -is:buried",
    }
    for key, query in queries.items():
        assert counts[key] == len(_rows(client, query)), query
    assert counts["all_due"] == counts["due_today"] + counts["overdue"]
    assert (counts["due_today"], counts["overdue"]) == (1, 1)

    all_due_ids = {row["card_id"] for row in _rows(client, queries["all_due"])}
    assert all_due_ids == {str(overdue_id), str(today_id)}
    # The later-today card belongs to Due today but is not available yet.
    due_now_ids = {row["card_id"] for row in _rows(client, "is:due")}
    assert due_now_ids == {str(overdue_id)}

    deck_counts = client.get("/v1/decks/counts").json()
    entry = next(
        row for row in deck_counts if row["deck_id"] == deck["deck_id"]
    )
    assert (entry["new"], entry["learn"], entry["due"]) == (1, 1, 1)
    assert (entry["total"], entry["mature"], entry["young"]) == (3, 0, 1)
    assert entry["learn"] + entry["due"] == counts["all_due"]


def test_match_case_uses_raw_text(client: TestClient) -> None:
    _seed(client)
    assert len(_rows(client, "paris")) == 1
    assert (
        len(
            _rows(
                client,
                "paris",
                case_sensitive="true",
            )
        )
        == 0
    )
    assert (
        len(
            _rows(
                client,
                "Paris",
                case_sensitive="true",
            )
        )
        == 1
    )
    assert (
        len(
            _rows(
                client,
                "Par*",
                case_sensitive="true",
            )
        )
        == 1
    )
    assert (
        len(
            _rows(
                client,
                "par*",
                case_sensitive="true",
            )
        )
        == 0
    )


def test_invalid_query_uses_the_error_envelope(client: TestClient) -> None:
    _seed(client)
    response = client.get("/v1/browser/cards", params={"query": "is:unknown"})
    assert response.status_code == 422
    payload = response.json()
    assert payload["error"]["code"] == "content_error"
    assert "is:unknown" in payload["error"]["message"] or "Unknown" in payload["error"]["message"]


def test_unknown_sort_column_is_rejected(client: TestClient) -> None:
    _seed(client)
    response = client.get("/v1/browser/cards", params={"sort": "nonsense"})
    assert response.status_code == 422


def test_metric_sort_columns_are_accepted(client: TestClient) -> None:
    _seed(client)
    for sort in (
        "none",
        "retention",
        "interval",
        "first_review",
        "last_review",
        "reviews",
        "postponed",
        "easyness",
        "time_average",
        "note_type",
        "card_type",
        "importance",
    ):
        response = client.get("/v1/browser/cards", params={"sort": sort})
        assert response.status_code == 200, (sort, response.text)


def test_reschedule_classifies_moves_and_counts_postponements(
    client: TestClient,
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Reschedule me", "back": "Later"},
            "tags": [],
        },
    )
    assert created.status_code == 201, created.text
    card_id = UUID(created.json()["cards"][0]["card_id"])

    now = context.clock.now_utc()
    calendar = content.get_settings(user).calendar
    today_start = calendar.day_start(calendar.study_day(now))
    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.card_id == card_id)
            .values(
                state=State.REVIEW.value,
                due=today_start,
                stability=10.0,
                difficulty=5.0,
                last_review=now - timedelta(days=2),
                reps=1,
                lapses=0,
                step=None,
            )
        )
        session.commit()
        SqlBrowserIndexRepository(session).rebuild_user(user)
        session.commit()

    first = client.post(f"/v1/cards/{card_id}/reschedule", json={"days": 3})
    assert first.status_code == 200, first.text
    first_body = first.json()
    assert first_body["outcome"] == "postponed"
    assert first_body["postponed_count"] == 1
    assert datetime.fromisoformat(first_body["due"]) > today_start

    # Earlier than the current due but still in the future: an advance.
    second = client.post(f"/v1/cards/{card_id}/reschedule", json={"days": 1})
    assert second.status_code == 200, second.text
    second_body = second.json()
    assert second_body["outcome"] == "advanced"
    assert second_body["postponed_count"] == 1

    third = client.post(f"/v1/cards/{card_id}/reschedule", json={"days": 5})
    assert third.status_code == 200, third.text
    third_body = third.json()
    assert third_body["outcome"] == "postponed"
    assert third_body["postponed_count"] == 2

    row = next(
        row
        for row in _rows(client)
        if row["card_id"] == str(card_id)
    )
    assert row["postponed_count"] == 2
    assert row["interval_days"] is not None
    assert row["interval_days"] >= 5.5

    with context.session_factory() as session:
        kinds = dict(
            session.execute(
                select(
                    card_schedule_changes.c.kind,
                    func.count(),
                ).group_by(card_schedule_changes.c.kind)
            ).all()
        )
        assert kinds == {"postponed": 2, "advanced": 1}
        card_row = session.execute(
            select(
                cards.c.stability,
                cards.c.difficulty,
                cards.c.reps,
                cards.c.lapses,
            ).where(cards.c.card_id == card_id)
        ).one()
        assert card_row.stability == 10.0
        assert card_row.difficulty == 5.0
        assert card_row.reps == 1
        assert card_row.lapses == 0

    # New cards are introduced by the new-card limit.
    new_note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Still new", "back": "Later"},
            "tags": [],
        },
    )
    assert new_note.status_code == 201, new_note.text
    new_id = new_note.json()["cards"][0]["card_id"]
    refused = client.post(f"/v1/cards/{new_id}/reschedule", json={"days": 1})
    assert refused.status_code == 422, refused.text

    assert client.post(f"/v1/cards/{card_id}/reschedule", json={}).status_code == 422
    assert (
        client.post(
            f"/v1/cards/{card_id}/reschedule",
            json={"days": 1, "date": "2026-01-01"},
        ).status_code
        == 422
    )


def test_field_sort_orders_by_a_note_field(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    for front in ("Zebra field", "Alpha field"):
        response = client.post(
            "/v1/notes",
            json={
                "note_type": "basic",
                "deck_id": deck["deck_id"],
                "fields": {"front": front, "back": "Answer"},
                "tags": [],
            },
        )
        assert response.status_code == 201, response.text

    rows = _rows(client, sort="field:front", direction="asc")
    assert [row["sort_field"] for row in rows] == [
        "Alpha field",
        "Zebra field",
    ]

    empty = client.get(
        "/v1/browser/cards",
        params={"sort": "field:"},
    )
    assert empty.status_code == 422


# -- RSD (retrieval at a specified date) ------------------------------------


def _rsd_cards(
    client: TestClient,
    context: AppContext,
) -> tuple[list[dict[str, object]], UserId]:
    seed_mixed_browser_corpus(client, context)
    rows = client.get(
        "/v1/browser/cards", params={"limit": 500}
    ).json()["items"]
    return rows, context.local_profile_id()


def _expected_values(
    context: AppContext,
    user: UserId,
    rows: list[dict[str, object]],
    target: date,
) -> dict[str, float | None]:
    card_ids = [UUID(str(row["card_id"])) for row in rows]
    condition = RsdCondition(target_day=target, min_fraction=0.0)
    values = context.content_service.resolve_rsd(user, card_ids, condition)
    return {str(key): value for key, value in values.items()}


def test_no_rsd_leaves_rows_unchanged(client: TestClient) -> None:
    response = client.get("/v1/browser/cards", params={"limit": 500})
    assert response.status_code == 200, response.text
    assert all(row["rsd"] is None for row in response.json()["items"])


def test_include_rsd_selects_cards_inside_the_range(
    client: TestClient,
    context: AppContext,
) -> None:
    rows, user = _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=30)).date()
    values = _expected_values(context, user, rows, target)
    present = {
        card_id: value
        for card_id, value in values.items()
        if value is not None
    }
    assert present, "the mixed corpus must contain studied cards"
    bound = (min(present.values()) + max(present.values())) / 2

    response = client.get(
        "/v1/browser/cards",
        params={
            "limit": 500,
            "rsd_date": target.isoformat(),
            "rsd_min": bound,
        },
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    expected_ids = {
        card_id for card_id, value in present.items() if value >= bound
    }
    assert {row["card_id"] for row in payload["items"]} == expected_ids
    assert payload["total"] == len(expected_ids)
    for row in payload["items"]:
        assert row["rsd"] >= bound


def test_exclude_rsd_matches_outside_and_null(
    client: TestClient,
    context: AppContext,
) -> None:
    rows, user = _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=18)).date()
    values = _expected_values(context, user, rows, target)
    bound = 0.7

    response = client.get(
        "/v1/browser/cards",
        params={
            "limit": 500,
            "rsd_date": target.isoformat(),
            "rsd_min": bound,
            "rsd_mode": "exclude",
        },
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    expected_ids = {
        card_id
        for card_id, value in values.items()
        if value is None or value < bound
    }
    assert {row["card_id"] for row in payload["items"]} == expected_ids
    assert payload["total"] == len(expected_ids)
    assert any(row["rsd"] is None for row in payload["items"])


def test_rsd_pagination_covers_the_passing_set(
    client: TestClient,
    context: AppContext,
) -> None:
    rows, user = _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=30)).date()
    values = _expected_values(context, user, rows, target)
    present = [value for value in values.values() if value is not None]
    bound = (min(present) + max(present)) / 2
    params = {
        "limit": 2,
        "rsd_date": target.isoformat(),
        "rsd_min": bound,
        "sort": "ascending_rsd",
    }
    first = client.get("/v1/browser/cards", params=params).json()
    second = client.get(
        "/v1/browser/cards", params={**params, "offset": 2}
    ).json()
    union = {row["card_id"] for row in first["items"] + second["items"]}
    assert first["total"] == second["total"]
    assert len(first["items"]) + len(second["items"]) == first["total"]
    assert all(row["rsd"] >= bound for row in first["items"])
    assert union == {
        card_id
        for card_id, value in values.items()
        if value is not None and value >= bound
    }


def test_rsd_sort_is_full_precision_and_nulls_last(
    client: TestClient,
    context: AppContext,
) -> None:
    rows, user = _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=25)).date()

    ascending = client.get(
        "/v1/browser/cards",
        params={
            "limit": 500,
            "rsd_date": target.isoformat(),
            "rsd_min": 0.0,
            "sort": "ascending_rsd",
        },
    )
    assert ascending.status_code == 200, ascending.text
    present = [row["rsd"] for row in ascending.json()["items"]]
    assert None not in present
    assert present == sorted(present)

    descending = client.get(
        "/v1/browser/cards",
        params={
            "limit": 500,
            "rsd_date": target.isoformat(),
            "rsd_min": 0.0,
            "sort": "descending_rsd",
        },
    )
    assert descending.status_code == 200, descending.text
    ordered = [row["rsd"] for row in descending.json()["items"]]
    assert ordered == sorted(ordered, reverse=True)
    _ = user


def test_new_card_has_no_rsd_estimate(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Past target", "back": "Answer"},
            "tags": [],
        },
    )
    assert created.status_code == 201, created.text
    card_id = created.json()["cards"][0]["card_id"]
    response = client.get(
        "/v1/browser/cards",
        params={
            "note_ids": [created.json()["note_id"]],
            "rsd_date": "2000-01-01",
            "rsd_min": 0.0,
            "rsd_mode": "exclude",
        },
    )
    assert response.status_code == 200, response.text
    rows = {row["card_id"]: row for row in response.json()["items"]}
    assert rows[card_id]["rsd"] is None


def test_note_ids_combine_with_rsd(
    client: TestClient,
    context: AppContext,
) -> None:
    rows, user = _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=30)).date()
    note_id = str(rows[0]["note_id"])
    response = client.get(
        "/v1/browser/cards",
        params={
            "note_ids": [note_id],
            "rsd_date": target.isoformat(),
            "rsd_min": 0.0,
            "rsd_mode": "exclude",
        },
    )
    assert response.status_code == 200, response.text
    assert all(
        row["note_id"] == note_id for row in response.json()["items"]
    )
    _ = user


def test_invalid_rsd_combinations_are_rejected(client: TestClient) -> None:
    assert (
        client.get(
            "/v1/browser/cards", params={"rsd_min": 0.5}
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/v1/browser/cards",
            params={"rsd_date": "2026-12-01"},
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/v1/browser/cards",
            params={"sort": "ascending_rsd"},
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/v1/browser/cards",
            params={
                "rsd_date": "2026-12-01",
                "rsd_min": 0.8,
                "rsd_max": 0.2,
            },
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/v1/browser/cards",
            params={"rsd_date": "2026-12-01", "rsd_min": 1.5},
        ).status_code
        == 422
    )


# -- scope-aware facet counts -----------------------------------------------


def _count_total(counts: dict[str, object]) -> int:
    decks = counts["decks"]
    assert isinstance(decks, dict)
    return sum(int(value) for value in decks.values())


def _table_total(client: TestClient, **params: object) -> int:
    response = client.get(
        "/v1/browser/cards", params={"limit": 500, **params}
    )
    assert response.status_code == 200, response.text
    return int(response.json()["total"])


def test_counts_without_scope_equal_the_library_total(
    client: TestClient,
    context: AppContext,
) -> None:
    _rsd_cards(client, context)
    baseline = client.get("/v1/browser/counts").json()
    empty = client.get(
        "/v1/browser/counts", params={"query": ""}
    ).json()
    assert baseline == empty
    assert _count_total(baseline) == _table_total(client)


def test_counts_follow_a_query_scope(
    client: TestClient,
    context: AppContext,
) -> None:
    _rsd_cards(client, context)
    for query in ("mixed", "alpha", "tag:mixed", "deckexact:Default"):
        counts = client.get(
            "/v1/browser/counts", params={"query": query}
        ).json()
        assert _count_total(counts) == _table_total(client, query=query)


def test_counts_follow_an_rsd_scope(
    client: TestClient,
    context: AppContext,
) -> None:
    rows, user = _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=30)).date()
    values = _expected_values(context, user, rows, target)
    present = [value for value in values.values() if value is not None]
    bound = (min(present) + max(present)) / 2
    params = {
        "rsd_date": target.isoformat(),
        "rsd_min": bound,
    }
    counts = client.get("/v1/browser/counts", params=params).json()
    assert _count_total(counts) == _table_total(client, **params)


def test_counts_follow_query_and_rsd_together(
    client: TestClient,
    context: AppContext,
) -> None:
    rows, user = _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=30)).date()
    params = {
        "query": "reviewed",
        "rsd_date": target.isoformat(),
        "rsd_min": 0.0,
        "rsd_mode": "exclude",
    }
    counts = client.get("/v1/browser/counts", params=params).json()
    assert _count_total(counts) == _table_total(client, **params)
    _ = user


def test_counts_empty_passing_set_is_all_zero(
    client: TestClient,
    context: AppContext,
) -> None:
    _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=60)).date()
    params = {
        "rsd_date": target.isoformat(),
        "rsd_min": 1.0,
        "rsd_max": 1.0,
    }
    assert _table_total(client, **params) == 0
    counts = client.get("/v1/browser/counts", params=params).json()
    assert _count_total(counts) == 0


def test_counts_exclude_matches_null_cards(
    client: TestClient,
    context: AppContext,
) -> None:
    _rsd_cards(client, context)
    target = (context.clock.now_utc() + timedelta(days=20)).date()
    params = {
        "rsd_date": target.isoformat(),
        "rsd_min": 0.95,
        "rsd_mode": "exclude",
    }
    counts = client.get("/v1/browser/counts", params=params).json()
    assert _count_total(counts) == _table_total(client, **params)
