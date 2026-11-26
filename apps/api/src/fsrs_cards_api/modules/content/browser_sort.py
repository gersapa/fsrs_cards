"""One policy for Browser sort values and no-value placement.

Both sort engines consume this module: the SQL ``compile_order`` compiler uses
``MISSING_RULES`` for its CASE expressions, and the Python oracle uses
``is_missing``/``browser_value_key`` so a page selected by SQL is ordered
exactly the same way by Python.

Rows with no value always sort below rows that have one, in both directions.
Zero is only "no value" where the column's zero is the default for an
unstudied card (Rep, Rev, Lap, Pos) or means "no flag". Real zeros (Due today,
Importance, Interval, Stability, Time average) keep their place. Due is special:
a new card (state 0) has no scheduled due — its stored instant is only the
creation time — so new cards sort last in both directions while every other
card keeps the raw due order.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True, slots=True)
class MissingRule:
    """How one sort key decides that a row has no value."""

    kind: str
    """``null``, ``zero``, or ``blank``."""

    row_attr: str
    """Attribute read from a ``BrowserRow``/``BrowserRowOut``."""

    column: str
    """Projection column used by the SQL compiler."""


MISSING_RULES: dict[str, MissingRule] = {
    "due": MissingRule("zero", "state", "state"),
    "interval": MissingRule("null", "interval_days", "interval_days"),
    "first_review": MissingRule("null", "first_review", "first_review"),
    "last_review": MissingRule("null", "last_review", "last_review"),
    "difficulty": MissingRule("null", "difficulty", "difficulty"),
    "stability": MissingRule("null", "stability", "stability"),
    "reps": MissingRule("zero", "reps", "reps"),
    "reviews": MissingRule("zero", "review_count", "review_count"),
    "lapses": MissingRule("zero", "lapses", "lapses"),
    "postponed": MissingRule("zero", "postponed_count", "postponed_count"),
    "flag": MissingRule("zero", "flag", "flag"),
    "sort_field": MissingRule("blank", "sort_field", "sort_text"),
    "answer": MissingRule("blank", "answer", "answer_text"),
    "tags": MissingRule("blank", "tags", "tags_text"),
    "deck": MissingRule("blank", "deck_path", "path_fold"),
    "card": MissingRule("blank", "template_name", "template_name_fold"),
    "card_type": MissingRule("blank", "template_name", "template_name_fold"),
    "note_type": MissingRule("blank", "note_type_name", "note_type_name_fold"),
    "rsd": MissingRule("null", "rsd", "rsd"),
}

SPECIAL_SORTS = frozenset({"easyness", "time_average"})

# RSD sorts embed their direction in the key name. They are handled in Python
# after the values are resolved, never by the SQL grammar compiler.
RSD_SORTS = frozenset({"ascending_rsd", "descending_rsd"})

NEVER_MISSING_SORTS = frozenset(
    {
        "retention",
        "importance",
        "state",
        "added",
        "edited",
        "none",
        "relevance",
    }
)


def has_missing_policy(sort: str) -> bool:
    """Whether this sort distinguishes rows with no value."""
    return (
        sort == "relevance"
        or sort in RSD_SORTS
        or sort.startswith("field:")
        or sort in SPECIAL_SORTS
        or sort in MISSING_RULES
    )


def _normalized_sort(sort: str) -> str:
    """Map a direction-carrying RSD key onto its value key."""
    return "rsd" if sort in RSD_SORTS else sort


def is_missing(row: Any, sort: str) -> bool:
    """Whether ``row`` has no value for ``sort``.

    Works for both ``BrowserRow`` (Python oracle) and ``BrowserRowOut`` (tests
    operating on API payloads). Relevance's tiebreak is the sort field.
    """
    if sort == "relevance":
        sort = "sort_field"
    sort = _normalized_sort(sort)
    if sort.startswith("field:"):
        value = row.fields.get(sort.split(":", 1)[1])
        return value is None or value == ""
    if sort == "easyness":
        return (
            row.interval_days is None
            or row.stability is None
            or row.stability <= 0
        )
    if sort == "time_average":
        return row.time_average_seconds is None
    rule = MISSING_RULES.get(sort)
    if rule is None:
        return False
    raw: object = getattr(row, rule.row_attr)
    if rule.kind == "null":
        return raw is None
    if rule.kind == "zero":
        return raw == 0
    if isinstance(raw, (tuple, list, set)):
        return len(raw) == 0
    return raw is None or raw == ""


def _number(value: float | None) -> float:
    return 0.0 if value is None else value


def browser_value_key(row: Any, sort: str) -> Any:
    """The value half of the sort key, without the missing flag.

    Placeholders keep phase one comparable when a missing row is still mixed
    with present rows; the missing partition is applied afterwards.
    """
    tie = str(row.note_id), row.template_ordinal, str(row.card_id)
    sort = _normalized_sort(sort)
    if sort.startswith("field:"):
        name = sort.split(":", 1)[1]
        return (row.fields.get(name, "").casefold(), *tie)
    if sort == "answer":
        return (row.answer.casefold(), *tie)
    if sort == "card":
        return (row.template_name.casefold(), row.template_ordinal, *tie)
    if sort == "card_type":
        return (row.template_name.casefold(), *tie)
    if sort == "note_type":
        return (row.note_type_name.casefold(), *tie)
    if sort == "deck":
        return (row.deck_path.casefold(), *tie)
    if sort == "due":
        return (row.due, *tie)
    if sort == "retention":
        return (row.retention, *tie)
    if sort == "interval":
        return (_number(row.interval_days), *tie)
    if sort == "first_review":
        return (row.first_review.timestamp() if row.first_review else 0.0, *tie)
    if sort == "last_review":
        return (row.last_review.timestamp() if row.last_review else 0.0, *tie)
    if sort == "reviews":
        return (row.review_count, *tie)
    if sort == "postponed":
        return (row.postponed_count, *tie)
    if sort == "easyness":
        ratio = (
            None
            if row.interval_days is None
            or row.stability is None
            or row.stability <= 0
            else row.interval_days / row.stability
        )
        return (_number(ratio), *tie)
    if sort == "time_average":
        return (_number(row.time_average_seconds), *tie)
    if sort == "none":
        return (row.created_at, *tie)
    if sort == "state":
        return (row.state, *tie)
    if sort == "reps":
        return (row.reps, *tie)
    if sort == "lapses":
        return (row.lapses, *tie)
    if sort == "difficulty":
        return (_number(row.difficulty), *tie)
    if sort == "stability":
        return (_number(row.stability), *tie)
    if sort == "rsd":
        return (_number(getattr(row, "rsd", None)), *tie)
    if sort == "importance":
        return (row.importance_average, *tie)
    if sort == "flag":
        return (row.flag, *tie)
    if sort == "added":
        return (row.created_at, *tie)
    if sort == "edited":
        return (row.updated_at, *tie)
    if sort == "tags":
        return (", ".join(sorted(row.tags)), *tie)
    return (row.sort_field.casefold(), *tie)


def sort_browser_rows(
    rows: list[Any],
    sort: str,
    direction: str,
    rank: Mapping[Any, int] | None = None,
) -> None:
    """Order a page in place: values in ``direction``, missing rows last.

    The two passes are stable. Phase one orders values and tiebreakers exactly
    as the SQL value keys do; phase two moves the missing partition to the end
    without reversing it. Relevance keeps its rank primary and applies the
    sort-field missing rule inside each rank.
    """
    reverse = direction == "desc"
    if sort == "descending_rsd":
        reverse = True
    elif sort == "ascending_rsd":
        reverse = False
    value_sort = "sort_field" if rank is not None else sort
    rows.sort(
        key=lambda row: browser_value_key(row, value_sort),
        reverse=reverse,
    )
    if rank is not None:
        sign = 1 if direction == "asc" else -1

        def relevance_key(row: Any) -> tuple[int, bool]:
            index = rank.get(row.note_id, len(rank))
            return sign * index, is_missing(row, "sort_field")

        rows.sort(key=relevance_key)
        return
    if has_missing_policy(sort):
        rows.sort(key=lambda row: is_missing(row, sort))
