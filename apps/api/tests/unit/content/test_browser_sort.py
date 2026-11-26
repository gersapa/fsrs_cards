"""Browser sort values: no-value rows always come last."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest

from fsrs_cards_api.modules.content.browser_sort import (
    has_missing_policy,
    is_missing,
    sort_browser_rows,
)
from fsrs_cards_api.modules.content.models import BrowserRow

NOW = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)
NOTE = UUID("00000000-0000-4000-8000-0000000000bb")


def row(index: int, **overrides: object) -> BrowserRow:
    card_id = UUID(f"00000000-0000-4000-8000-{index:012d}")
    base = BrowserRow(
        card_id=card_id,
        card_definition_id=UUID("00000000-0000-4000-8000-0000000000cc"),
        note_id=NOTE,
        guid="01900000-0000-7000-8000-0000000000bb",
        note_type="basic",
        note_type_name="Basic",
        template="card-1",
        template_name="Card 1",
        template_ordinal=0,
        deck_id=UUID("00000000-0000-4000-8000-0000000000dd"),
        deck_path="Default",
        fields={"front": "Alpha", "back": "First"},
        field_names=("front", "back"),
        searchable_field_names=("front", "back"),
        sort_field_name="front",
        sort_field="Alpha",
        answer="First",
        tags=("tag",),
        state=0,
        due=NOW,
        reps=2,
        lapses=1,
        stability=10.0,
        difficulty=5.0,
        importance=3,
        flag=2,
        suspended=False,
        buried=False,
        marked=False,
        created_at=NOW,
        updated_at=NOW,
        last_review=NOW,
        due_day=NOW.date(),
        created_day=NOW.date(),
        updated_day=NOW.date(),
        last_review_day=NOW.date(),
        retention=0.9,
        interval_days=5.0,
        first_review=NOW,
        first_review_day=NOW.date(),
        review_count=3,
        postponed_count=1,
        importance_average=3.0,
        time_average_seconds=1.5,
        retrievability=0.8,
        days_until_due=0,
    )
    return replace(base, **overrides) if overrides else base  # type: ignore[arg-type]


MISSING_CASES = [
    ("due", {"state": 2}, {"state": 0}),
    ("interval", {}, {"interval_days": None}),
    ("first_review", {}, {"first_review": None}),
    ("last_review", {}, {"last_review": None}),
    ("difficulty", {}, {"difficulty": None}),
    ("stability", {}, {"stability": None}),
    ("time_average", {}, {"time_average_seconds": None}),
    ("easyness", {}, {"interval_days": None}),
    ("reps", {}, {"reps": 0}),
    ("reviews", {}, {"review_count": 0}),
    ("lapses", {}, {"lapses": 0}),
    ("postponed", {}, {"postponed_count": 0}),
    ("flag", {}, {"flag": 0}),
    ("sort_field", {}, {"sort_field": ""}),
    ("answer", {}, {"answer": ""}),
    ("tags", {}, {"tags": ()}),
    ("deck", {}, {"deck_path": ""}),
    ("card", {}, {"template_name": ""}),
    ("card_type", {}, {"template_name": ""}),
    ("note_type", {}, {"note_type_name": ""}),
    ("field:front", {}, {"fields": {}}),
]


@pytest.mark.parametrize(("sort", "present", "missing"), MISSING_CASES)
def test_missing_rows_sort_last_in_both_directions(
    sort: str,
    present: dict[str, object],
    missing: dict[str, object],
) -> None:
    present_row = row(1, **present)
    missing_row = row(2, **missing)
    assert not is_missing(present_row, sort)
    assert is_missing(missing_row, sort)
    for direction in ("asc", "desc"):
        rows = [missing_row, present_row]
        sort_browser_rows(rows, sort, direction)
        assert rows == [present_row, missing_row], (sort, direction)


def test_easyness_is_missing_for_zero_stability() -> None:
    assert is_missing(row(1, stability=0.0), "easyness")
    assert not is_missing(row(2, stability=0.1), "easyness")


def test_rsd_sorts_by_value_and_keeps_nulls_last() -> None:
    low = row(1, rsd=0.2)
    high = row(2, rsd=0.9)
    missing = row(3, rsd=None)

    for sort, expected in (
        ("ascending_rsd", [low, high, missing]),
        ("descending_rsd", [high, low, missing]),
    ):
        rows = [missing, low, high]
        sort_browser_rows(rows, sort, "asc")
        assert rows == expected, sort


def test_rsd_is_missing_only_without_a_value() -> None:
    assert is_missing(row(1, rsd=None), "ascending_rsd")
    assert not is_missing(row(1, rsd=0.0), "descending_rsd")
    assert has_missing_policy("ascending_rsd")


def test_due_keeps_the_timestamp_but_puts_new_cards_last() -> None:
    earlier = row(1, state=2, due=NOW)
    later = row(2, state=2, due=NOW + timedelta(days=1))
    new = row(3, state=0, due=NOW - timedelta(days=5))

    assert not is_missing(earlier, "due")
    assert is_missing(new, "due")
    assert has_missing_policy("due")

    rows = [later, earlier, new]
    sort_browser_rows(rows, "due", "asc")
    assert rows == [earlier, later, new]

    rows = [earlier, later, new]
    sort_browser_rows(rows, "due", "desc")
    assert rows == [later, earlier, new]


@pytest.mark.parametrize(
    "sort",
    ["retention", "importance", "state", "added", "edited", "none"],
)
def test_real_zeros_and_always_present_sorts_are_not_missing(sort: str) -> None:
    assert not is_missing(
        row(
            1,
            interval_days=0.0,
            stability=0.0,
            state=0,
            importance=3,
            retention=0.0,
            days_until_due=0,
            time_average_seconds=0.0,
        ),
        sort,
    )
    assert not has_missing_policy(sort)


def test_zero_counts_and_flag_are_missing_but_interval_zero_is_not() -> None:
    zero = row(1, reps=0, review_count=0, lapses=0, postponed_count=0, flag=0)
    assert is_missing(zero, "reps")
    assert is_missing(zero, "reviews")
    assert is_missing(zero, "lapses")
    assert is_missing(zero, "postponed")
    assert is_missing(zero, "flag")
    assert not is_missing(row(2, interval_days=0.0), "interval")


def test_blank_field_sorts_last_for_field_and_sort_field() -> None:
    present_row = row(1, sort_field="Alpha", fields={"front": "Alpha"})
    blank_row = row(2, sort_field="", fields={"front": ""})
    absent_row = row(3, sort_field="", fields={})
    for sort in ("sort_field", "field:front"):
        assert not is_missing(present_row, sort)
        assert is_missing(blank_row, sort)
        assert is_missing(absent_row, sort)
        for direction in ("asc", "desc"):
            rows = [blank_row, present_row, absent_row]
            sort_browser_rows(rows, sort, direction)
            assert rows[0] is present_row
            assert rows[1] in (blank_row, absent_row)
            assert rows[2] in (blank_row, absent_row)
            assert rows[1] is not rows[2]


def test_relevance_keeps_rank_primary_and_blank_last_within_rank() -> None:
    other_note = UUID("00000000-0000-4000-8000-0000000000ee")
    first_present = row(1, sort_field="Alpha")
    first_blank = row(2, sort_field="")
    second_present = replace(row(3, sort_field="Beta"), note_id=other_note)
    rank = {NOTE: 0, other_note: 1}
    for direction in ("asc", "desc"):
        rows = [first_blank, second_present, first_present]
        sort_browser_rows(rows, "relevance", direction, rank)
        if direction == "asc":
            assert rows == [first_present, first_blank, second_present]
        else:
            assert rows == [second_present, first_present, first_blank]


def test_importance_sorts_by_the_note_average() -> None:
    low = row(1, importance_average=3.0)
    high = row(2, importance_average=1.0)
    rows = [low, high]
    sort_browser_rows(rows, "importance", "asc")
    assert rows == [high, low]
    sort_browser_rows(rows, "importance", "desc")
    assert rows == [low, high]


def test_missing_block_is_last_across_several_rows() -> None:
    rows = [
        row(1, interval_days=None),
        row(2, interval_days=30.0),
        row(3, interval_days=None),
        row(4, interval_days=5.0),
    ]
    sort_browser_rows(rows, "interval", "asc")
    assert [is_missing(item, "interval") for item in rows] == [
        False,
        False,
        True,
        True,
    ]
    assert [item.interval_days for item in rows[:2]] == [5.0, 30.0]
    sort_browser_rows(rows, "interval", "desc")
    assert [is_missing(item, "interval") for item in rows] == [
        False,
        False,
        True,
        True,
    ]
    assert [item.interval_days for item in rows[:2]] == [30.0, 5.0]
