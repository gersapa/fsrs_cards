"""Unit tests for the Anki-style browser search language."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

import pytest

from fsrs_cards_api.modules.content.errors import InvalidSearch
from fsrs_cards_api.modules.content.models import BrowserRow
from fsrs_cards_api.modules.content.search import parse_search

NOW = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
TODAY = date(2026, 11, 1)
CARD = UUID("00000000-0000-4000-8000-0000000000aa")
NOTE = UUID("00000000-0000-4000-8000-0000000000bb")


def row(**overrides: object) -> BrowserRow:
    base = BrowserRow(
        card_id=CARD,
        card_definition_id=UUID("00000000-0000-4000-8000-0000000000cc"),
        note_id=NOTE,
        guid="01900000-0000-7000-8000-0000000000bb",
        note_type="basic",
        note_type_name="Basic",
        template="card-1",
        template_name="Card 1",
        template_ordinal=0,
        deck_id=UUID("00000000-0000-4000-8000-0000000000dd"),
        deck_path="Default::Spanish",
        fields={"front": "Capital of France?", "back": "Paris"},
        field_names=("front", "back"),
        searchable_field_names=("front", "back"),
        sort_field_name="front",
        sort_field="Capital of France?",
        answer="Paris",
        tags=("geography", "geo::europe", "high yield, boards"),
        state=0,
        due=NOW + timedelta(days=2),
        reps=0,
        lapses=0,
        stability=None,
        difficulty=None,
        importance=3,
        flag=0,
        suspended=False,
        buried=False,
        marked=False,
        created_at=NOW - timedelta(days=1),
        updated_at=NOW - timedelta(days=1),
        last_review=None,
        due_day=(NOW + timedelta(days=2)).date(),
        created_day=(NOW - timedelta(days=1)).date(),
        updated_day=(NOW - timedelta(days=1)).date(),
        last_review_day=None,
    )
    return replace(base, **overrides)  # type: ignore[arg-type]


def matches(query: str, card: BrowserRow | None = None) -> bool:
    return parse_search(query).matches(card or row(), now=NOW, today=TODAY)


def test_empty_query_matches_everything() -> None:
    assert matches("")
    assert matches("   ")


def test_bare_terms_match_searchable_fields_only() -> None:
    assert matches("paris")
    assert matches("CAPITAL")


def test_bare_apostrophes_are_literal() -> None:
    text_row = row(fields={"front": "don't stop", "back": "patient's notes"})
    assert matches("don't", text_row)
    assert matches("patient's", text_row)
    assert not matches("dont", text_row)
    assert not matches("Madrid")
    card = row(searchable_field_names=("front",))
    assert not matches("paris", card)


def test_quoted_terms_and_wildcards() -> None:
    assert matches('"of france"')
    assert matches("Cap*France*")
    assert not matches("Cap*Spain*")


def test_field_and_tag_and_deck_and_note_type_terms() -> None:
    assert matches("back:Paris")
    assert not matches("back:France")
    assert matches("front:france")
    assert matches("tag:geo")
    assert matches("tag:geography")
    assert matches("tag:geo::europe")
    assert matches('tag:"high yield, boards"')
    assert not matches("tag:history")
    assert matches("deck:Default")
    assert matches("deck:Spanish")
    assert matches("deck:default::spanish")
    assert not matches("deck:Other")
    assert matches("note:basic")
    assert matches("note:Basic")
    assert not matches("note:cloze")


def test_is_conditions() -> None:
    due = row(state=2, due=NOW - timedelta(days=1), stability=40.0)
    assert matches("is:new")
    assert not matches("is:new", due)
    assert matches("is:review", due)
    assert matches("is:due", due)
    assert matches("is:mature", due)
    assert matches("is:young", row(stability=10.0, state=2))
    assert matches("is:suspended", row(suspended=True))
    assert matches("is:buried", row(buried=True))
    assert matches("is:flagged", row(flag=3))
    assert matches("is:marked", row(marked=True))
    assert not matches("is:due", row(suspended=True, state=2))
    assert matches("is:learn", row(state=3))


def test_flag_term() -> None:
    assert matches("flag:0")
    assert matches("flag:2", row(flag=2))
    assert not matches("flag:2")


def test_day_terms() -> None:
    yesterday = TODAY - timedelta(days=1)
    today_card = row(created_day=TODAY, updated_day=TODAY)
    yesterday_card = row(created_day=yesterday, updated_day=yesterday)
    assert matches("added:1", today_card)
    assert not matches("added:1", yesterday_card)
    assert matches("added:2", yesterday_card)
    assert not matches("added:0")
    assert matches("edited:1", today_card)
    assert not matches("edited:1", yesterday_card)
    assert matches("edited:2", yesterday_card)
    reviewed_two_days_ago = row(
        last_review=NOW - timedelta(days=2),
        last_review_day=TODAY - timedelta(days=2),
    )
    assert matches("rated:3", reviewed_two_days_ago)
    assert not matches("rated:2", reviewed_two_days_ago)
    assert not matches("rated:3", row(last_review=None))
    assert matches(
        "due:0",
        row(due=NOW - timedelta(days=1), due_day=(NOW - timedelta(days=1)).date(), state=2),
    )
    assert matches(
        "due:3",
        row(due=NOW + timedelta(days=2), due_day=(NOW + timedelta(days=2)).date()),
    )
    assert not matches(
        "due:1",
        row(due=NOW + timedelta(days=2), due_day=(NOW + timedelta(days=2)).date()),
    )


def test_property_terms() -> None:
    card = row(
        reps=4,
        lapses=2,
        difficulty=6.5,
        stability=30.0,
        importance=1,
        importance_value_tenths=90,
        flag=2,
    )
    assert matches("prop:reps>=4", card)
    assert not matches("prop:reps>4", card)
    assert matches("prop:lapses=2", card)
    assert matches("prop:difficulty<7", card)
    assert matches("prop:stability>=21", card)
    assert matches("prop:importance=a", card)
    assert matches("prop:priority=a", card)
    assert matches("prop:flag!=0", card)
    assert matches(
        "prop:due<=2",
        row(due=NOW + timedelta(days=2), due_day=(NOW + timedelta(days=2)).date(), state=2),
    )
    assert not matches("prop:difficulty<7", row(difficulty=None))


def test_importance_accepts_letters_and_label_values() -> None:
    high = row(importance=1, importance_value_tenths=90)
    mid = row(importance=2, importance_value_tenths=50)
    low = row(importance=3, importance_value_tenths=20)

    assert matches("prop:importance=a", high)
    assert not matches("prop:importance=a", mid)
    assert matches("prop:importance>=b", high)
    assert matches("prop:importance>=b", mid)
    assert not matches("prop:importance>=b", low)
    assert matches("prop:importance>b", high)
    assert not matches("prop:importance>b", mid)
    assert matches("prop:importance>c", mid)
    assert not matches("prop:importance>c", low)
    assert matches("prop:importance<b", low)
    assert not matches("prop:importance<b", mid)
    assert matches("prop:importance<=b", mid)
    assert matches("prop:importance<=b", low)
    assert not matches("prop:importance<=b", high)
    assert matches("prop:importance!=c", high)
    # Numbers compare the resolved label value in decimal units.
    assert matches("prop:importance>=9", high)
    assert not matches("prop:importance>=9", mid)
    assert matches("prop:importance<3", low)
    assert matches("prop:importance=5", mid)
    # The old key is a one-release alias for saved searches.
    assert matches("prop:priority=a", high)
    with pytest.raises(InvalidSearch):
        parse_search("prop:importance=d")


def test_extended_property_terms() -> None:
    card = row(
        retention=0.85,
        interval_days=12.5,
        last_review_day=TODAY - timedelta(days=5),
        postponed_count=2,
    )
    assert matches("prop:retention>=0.85", card)
    assert matches("prop:retention<0.9", card)
    assert matches("prop:interval>=12", card)
    assert not matches("prop:interval>12.5", card)
    assert matches("prop:last_review=5", card)
    assert matches("prop:last_review>=5", card)
    assert not matches("prop:last_review>5", card)
    assert matches("prop:postpones>=1", card)
    assert not matches("prop:interval>=0", row(interval_days=None))
    assert not matches("prop:interval!=10", row(interval_days=None))
    assert not matches("prop:last_review!=5", row(last_review_day=None))


def test_absolute_day_properties() -> None:
    card = row(
        last_review_day=date(2026, 10, 15),
        due_day=date(2026, 11, 10),
    )
    assert matches("prop:last_day=2026-10-15", card)
    assert matches('prop:last_day>="2026-10-01"', card)
    assert not matches("prop:last_day>2026-10-15", card)
    assert matches("prop:last_day<=2026-10-15", card)
    assert matches("prop:due_day=2026-11-10", card)
    assert matches("prop:due_day>2026-11-01", card)
    assert not matches("prop:due_day<2026-11-10", card)
    assert not matches("prop:last_day>=2026-01-01", row(last_review_day=None))


def test_added_day_property() -> None:
    card = row(created_day=date(2026, 10, 15))
    assert matches("prop:added_day=2026-10-15", card)
    assert matches('prop:added_day="2026-10-15"', card)
    assert not matches("prop:added_day=2026-10-14", card)
    assert matches("prop:added_day!=2026-10-14", card)
    assert not matches("prop:added_day!=2026-10-15", card)
    assert matches("prop:added_day>2026-10-14", card)
    assert matches("prop:added_day>=2026-10-15", card)
    assert not matches("prop:added_day>2026-10-15", card)
    assert matches("prop:added_day<2026-10-16", card)
    assert matches("prop:added_day<=2026-10-15", card)
    assert not matches("prop:added_day<2026-10-15", card)


def test_exact_tag_terms() -> None:
    card = row(tags=("heart", "heart::failure", "cardiology"))
    assert matches("tag:heart", card)
    assert matches("tagexact:heart", card)
    assert not matches("tag:cardio", card)
    assert not matches("tagexact:cardio", card)
    assert matches("tag:card*", card)
    assert matches("tag:*heart*", card)
    assert not matches("tag:heart::fail", card)

    child_only = row(tags=("heart::failure",))
    assert matches("tag:heart", child_only)
    assert not matches("tagexact:heart", child_only)

    assert not matches("tagexact:heart", row(tags=("cardiac",)))
    assert not matches("tag:cardiac", row(tags=("uworld::topic::cardiac-catheterization",)))


def test_exact_deck_and_note_type_terms() -> None:
    card = row(
        deck_path="Default::Spanish",
        note_type="basic_and_reversed",
        note_type_name="Basic (and reversed)",
    )
    assert matches("deck:Default", card)
    assert not matches("deckexact:Default", card)
    assert matches("deckexact:Default::Spanish", card)
    assert matches("note:Basic", card)
    assert not matches("noteexact:Basic", card)
    assert matches('noteexact:"Basic (and reversed)"', card)
    assert matches("notetypeexact:basic_and_reversed", card)


def test_today_due_buckets_partition_active_cards() -> None:
    all_due = "prop:due<=0 -is:new -is:suspended -is:buried"
    due_today = "prop:due=0 -is:new -is:suspended -is:buried"
    overdue = "prop:due<0 -is:new -is:suspended -is:buried"

    overdue_card = row(
        state=2,
        due=NOW - timedelta(days=1),
        due_day=TODAY - timedelta(days=1),
        stability=10.0,
    )
    today_card = row(
        state=3,
        due=NOW + timedelta(hours=3),
        due_day=TODAY,
    )
    new_card = row(
        state=0,
        due=NOW - timedelta(days=1),
        due_day=TODAY - timedelta(days=1),
    )
    suspended = row(
        state=2,
        suspended=True,
        due=NOW - timedelta(days=1),
        due_day=TODAY - timedelta(days=1),
    )
    buried = row(
        state=2,
        buried=True,
        due=NOW - timedelta(days=1),
        due_day=TODAY - timedelta(days=1),
    )

    assert matches(all_due, overdue_card)
    assert not matches(due_today, overdue_card)
    assert matches(overdue, overdue_card)

    assert matches(all_due, today_card)
    assert matches(due_today, today_card)
    assert not matches(overdue, today_card)

    for excluded in (new_card, suspended, buried):
        assert not matches(all_due, excluded)
        assert not matches(due_today, excluded)
        assert not matches(overdue, excluded)


def test_boolean_syntax() -> None:
    assert matches("is:new or deck:Other")
    assert matches("tag:history or tag:geo")
    assert not matches("tag:history and tag:geo")
    assert matches("-tag:history")
    assert not matches("-tag:geo")
    assert matches("(tag:history or tag:geo) is:new")
    assert not matches("-(tag:history or tag:geo)")
    assert matches("-(tag:history or is:review)")
    assert not matches("-(tag:geo or is:new)")


@pytest.mark.parametrize(
    "query",
    [
        "is:unknown",
        "flag:9",
        "flag:x",
        "added:-1",
        "prop:reps",
        "prop:unknown>=2",
        "prop:reps>=abc",
        "prop:last_day>=not-a-date",
        "prop:due_day>=2026-13-01",
        "prop:added_day>=not-a-date",
        "prop:added_day>=2026-13-01",
        "(tag:geo",
        '"unterminated',
        "tag:geo or",
    ],
)
def test_invalid_queries_raise(query: str) -> None:
    with pytest.raises(InvalidSearch):
        parse_search(query)
