"""Compile the browser search grammar to portable SQLAlchemy predicates.

``modules/content/search.py`` stays the semantic source of truth. This module
translates the parsed tree over the maintained ``browser_cards`` row. Any node
it cannot represent returns ``None`` so the caller can fall back to Python.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any, cast
from uuid import UUID

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.study_day import StudyDay
from sqlalchemy import (
    Float,
    and_,
    case,
    false,
    func,
    not_,
    or_,
    select,
    true,
)
from sqlalchemy import (
    cast as sql_cast,
)
from sqlalchemy.sql.elements import ColumnElement

from fsrs_cards_api.modules.content.browser_sort import MISSING_RULES
from fsrs_cards_api.modules.content.models import BrowserSearchContext
from fsrs_cards_api.modules.content.search import (
    And,
    DaysCondition,
    DeckCondition,
    FieldCondition,
    FlagCondition,
    ImportanceCondition,
    IsCondition,
    MatchAll,
    Not,
    NoteTypeCondition,
    Or,
    PropertyCondition,
    SearchExpression,
    SearchNode,
    TagCondition,
    TextCondition,
    deck_path_matches,
    note_type_matches,
)
from fsrs_cards_api.modules.content.search_projection import DELIMITER

from .models import (
    browser_cards,
    decks,
    importance_labels,
    note_search_fields,
    note_tags,
    tags,
)

TAG_JOIN = note_tags.join(
    tags,
    and_(
        tags.c.user_id == note_tags.c.user_id,
        tags.c.tag_id == note_tags.c.tag_id,
    ),
)


def _fold(value: str, context: BrowserSearchContext) -> str:
    return value if context.case_sensitive else value.casefold()


def _translate(
    needle: str,
    context: BrowserSearchContext,
    *,
    double_delimiter: bool,
) -> tuple[str, bool]:
    folded = _fold(needle, context)
    if double_delimiter:
        folded = folded.replace(DELIMITER, DELIMITER * 2)
    wildcard = "*" in folded or "_" in folded
    escaped: list[str] = []
    for char in folded:
        if char == "*":
            escaped.append("%")
        elif char == "_":
            escaped.append("_")
        elif char == "!":
            escaped.append("!!")
        elif char == "%":
            escaped.append("!%")
        else:
            escaped.append(char)
    return "".join(escaped), wildcard


def like_pattern(needle: str, context: BrowserSearchContext) -> str:
    """Translate ``*``/``_`` into a LIKE pattern matching the Python evaluator.

    Wildcard terms anchor to the whole value (``re.fullmatch``); plain terms are
    substring matches. Used for one row per value (fields, tags).
    """
    translated, wildcard = _translate(
        needle, context, double_delimiter=False
    )
    return translated if wildcard else f"%{translated}%"


def text_like_pattern(needle: str, context: BrowserSearchContext) -> str:
    """Text terms match inside the delimiter-framed concatenation.

    Each field is framed by a single U+001F; literal delimiters inside values
    are doubled. A wildcard pattern is anchored to a frame, which reproduces
    the per-field ``re.fullmatch`` behavior exactly.
    """
    translated, wildcard = _translate(
        needle, context, double_delimiter=True
    )
    if wildcard:
        return f"%{DELIMITER}{translated}{DELIMITER}%"
    return f"%{translated}%"


def _day_start(context: BrowserSearchContext, offset: int = 0) -> datetime:
    return _day_start_on(context, context.today + timedelta(days=offset))


def _day_start_on(context: BrowserSearchContext, day: date) -> datetime:
    if context.calendar is None:
        return datetime(day.year, day.month, day.day, tzinfo=UTC)
    return context.calendar.day_start(StudyDay(day))


def _text_column(context: BrowserSearchContext) -> ColumnElement[str]:
    return (
        browser_cards.c.search_text_fold
        if not context.case_sensitive
        else browser_cards.c.search_text_raw
    )


def _field_column(context: BrowserSearchContext) -> ColumnElement[str]:
    return (
        note_search_fields.c.field_fold
        if not context.case_sensitive
        else note_search_fields.c.field_text
    )


def _tag_column(context: BrowserSearchContext) -> ColumnElement[str]:
    return tags.c.name_fold if not context.case_sensitive else tags.c.name


def _buried(context: BrowserSearchContext) -> ColumnElement[bool]:
    return and_(
        browser_cards.c.burial_until.is_not(None),
        browser_cards.c.burial_until > context.today.isoformat(),
    )


def _compile_text(
    condition: TextCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool]:
    return and_(
        browser_cards.c.has_searchable_fields.is_(True),
        _text_column(context).like(
            text_like_pattern(condition.text, context),
            escape="!",
        ),
    )


def _compile_field(
    condition: FieldCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool]:
    wanted = (
        condition.field if context.case_sensitive else condition.field.casefold()
    )
    pattern = like_pattern(condition.text, context)
    clauses: list[ColumnElement[bool]] = []
    for note_type in context.note_types.values():
        canonical = next(
            (
                field.name
                for field in note_type.fields
                if (
                    field.name
                    if context.case_sensitive
                    else field.name.casefold()
                )
                == wanted
            ),
            None,
        )
        if canonical is None:
            continue
        exists = (
            select(1)
            .select_from(note_search_fields)
            .where(
                note_search_fields.c.user_id == context.user_id,
                note_search_fields.c.note_id == browser_cards.c.note_id,
                note_search_fields.c.field_name == canonical,
                _field_column(context).like(pattern, escape="!"),
            )
            # A field sort also joins note_search_fields in the outer query;
            # pin the correlation so this EXISTS keeps its own FROM.
            .correlate(browser_cards)
            .exists()
        )
        clauses.append(
            and_(browser_cards.c.note_type_id == note_type.id, exists)
        )
    return or_(*clauses) if clauses else false()


def _matching_deck_ids(
    condition: DeckCondition,
    context: BrowserSearchContext,
) -> tuple[UUID, ...]:
    if condition.exact:
        wanted = (
            condition.name
            if context.case_sensitive
            else condition.name.casefold()
        )
        return tuple(
            deck_id
            for deck_id, path in context.deck_paths.items()
            if (path if context.case_sensitive else path.casefold()) == wanted
        )
    return tuple(
        deck_id
        for deck_id, path in context.deck_paths.items()
        if deck_path_matches(
            path,
            condition.name,
            case_sensitive=context.case_sensitive,
        )
    )


def _matching_note_type_ids(
    condition: NoteTypeCondition,
    context: BrowserSearchContext,
) -> tuple[UUID, ...]:
    if condition.exact:
        wanted = (
            condition.name
            if context.case_sensitive
            else condition.name.casefold()
        )
        return tuple(
            note_type.id
            for note_type in context.note_types.values()
            if wanted
            in (
                note_type.key
                if context.case_sensitive
                else note_type.key.casefold(),
                note_type.name
                if context.case_sensitive
                else note_type.name.casefold(),
            )
        )
    return tuple(
        note_type.id
        for note_type in context.note_types.values()
        if note_type_matches(
            note_type.key,
            note_type.name,
            condition.name,
            case_sensitive=context.case_sensitive,
        )
    )


def _compile_tag(
    condition: TagCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool]:
    column = _tag_column(context)
    wanted = condition.tag if context.case_sensitive else condition.tag.casefold()
    if condition.exact:
        predicate = column == wanted
    else:
        translated, wildcard = _translate(
            condition.tag, context, double_delimiter=False
        )
        predicate = (
            column.like(translated, escape="!")
            if wildcard
            else or_(
                column == wanted,
                column.like(f"{translated}::%", escape="!"),
            )
        )
    return (
        select(1)
        .select_from(TAG_JOIN)
        .where(
            note_tags.c.user_id == context.user_id,
            note_tags.c.note_id == browser_cards.c.note_id,
            predicate,
        )
        .exists()
    )


def _compile_is(
    condition: IsCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool] | None:
    match condition.value:
        case "new":
            return browser_cards.c.state == State.NEW.value
        case "learn" | "learning":
            return browser_cards.c.state.in_(
                (State.LEARNING.value, State.RELEARNING.value)
            )
        case "review":
            return browser_cards.c.state == State.REVIEW.value
        case "due":
            return and_(
                browser_cards.c.state != State.NEW.value,
                browser_cards.c.due <= context.now,
                not_(browser_cards.c.suspended),
                not_(_buried(context)),
            )
        case "suspended":
            return browser_cards.c.suspended.is_(True)
        case "buried":
            return _buried(context)
        case "flagged":
            return browser_cards.c.flag > 0
        case "marked":
            return (
                select(1)
                .select_from(TAG_JOIN)
                .where(
                    note_tags.c.user_id == context.user_id,
                    note_tags.c.note_id == browser_cards.c.note_id,
                    tags.c.name == "marked",
                )
                .exists()
            )
        case "young":
            return and_(
                browser_cards.c.stability.is_not(None),
                browser_cards.c.stability < 21,
            )
        case "mature":
            return and_(
                browser_cards.c.stability.is_not(None),
                browser_cards.c.stability >= 21,
            )
        case _:
            return None


def _compile_days(
    condition: DaysCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool] | None:
    match condition.field:
        case "added":
            return browser_cards.c.created_at >= _day_start(
                context, -(condition.days - 1)
            )
        case "edited":
            return browser_cards.c.updated_at >= _day_start(
                context, -(condition.days - 1)
            )
        case "rated":
            return and_(
                browser_cards.c.last_review.is_not(None),
                browser_cards.c.last_review
                >= _day_start(context, -(condition.days - 1)),
            )
        case "due":
            return browser_cards.c.due < _day_start(
                context, condition.days + 1
            )
        case _:
            return None


def _due_range(
    condition: PropertyCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool]:
    value = cast(float, condition.value)
    op = condition.op
    if op in ("=", "!="):
        if not float(value).is_integer():
            return true() if op == "!=" else false()
        day = int(value)
        if op == "=":
            return and_(
                browser_cards.c.due >= _day_start(context, day),
                browser_cards.c.due < _day_start(context, day + 1),
            )
        return or_(
            browser_cards.c.due < _day_start(context, day),
            browser_cards.c.due >= _day_start(context, day + 1),
        )
    if op == ">":
        low: int | None = math.floor(value) + 1
        high: int | None = None
    elif op == ">=":
        low = math.ceil(value)
        high = None
    elif op == "<":
        low = None
        high = math.ceil(value) - 1
    else:  # <=
        low = None
        high = math.floor(value)
    clauses: list[ColumnElement[bool]] = []
    if low is not None:
        clauses.append(browser_cards.c.due >= _day_start(context, low))
    if high is not None:
        clauses.append(browser_cards.c.due < _day_start(context, high + 1))
    return and_(*clauses)


def _last_review_range(
    condition: PropertyCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool]:
    value = cast(float, condition.value)
    op = condition.op
    column = browser_cards.c.last_review_day
    if op in ("=", "!="):
        if not value.is_integer():
            return (
                column.is_not(None)
                if op == "!="
                else false()
            )
        day = (context.today - timedelta(days=int(value))).isoformat()
        if op == "=":
            return column == day
        return and_(column.is_not(None), column != day)
    if op == ">":
        high = context.today - timedelta(days=math.floor(value) + 1)
        return and_(column.is_not(None), column <= high.isoformat())
    if op == ">=":
        high = context.today - timedelta(days=math.ceil(value))
        return and_(column.is_not(None), column <= high.isoformat())
    if op == "<":
        low = context.today - timedelta(days=math.ceil(value) - 1)
        return and_(column.is_not(None), column >= low.isoformat())
    low = context.today - timedelta(days=math.floor(value))
    return and_(column.is_not(None), column >= low.isoformat())


def _due_day_condition(
    condition: PropertyCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool]:
    day = condition.value
    if not isinstance(day, date):  # pragma: no cover - parser guarantees date
        return false()
    start = _day_start_on(context, day)
    next_start = _day_start_on(context, day + timedelta(days=1))
    op = condition.op
    if op == "=":
        return and_(browser_cards.c.due >= start, browser_cards.c.due < next_start)
    if op == "!=":
        return or_(browser_cards.c.due < start, browser_cards.c.due >= next_start)
    if op == "<":
        return browser_cards.c.due < start
    if op == "<=":
        return browser_cards.c.due < next_start
    if op == ">":
        return browser_cards.c.due >= next_start
    return browser_cards.c.due >= start


def _added_day_condition(
    condition: PropertyCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool]:
    day = condition.value
    if not isinstance(day, date):  # pragma: no cover - parser guarantees date
        return false()
    start = _day_start_on(context, day)
    next_start = _day_start_on(context, day + timedelta(days=1))
    column = browser_cards.c.created_at
    op = condition.op
    if op == "=":
        return and_(column >= start, column < next_start)
    if op == "!=":
        return or_(column < start, column >= next_start)
    if op == "<":
        return column < start
    if op == "<=":
        return column < next_start
    if op == ">":
        return column >= next_start
    return column >= start


def _compile_property(
    condition: PropertyCondition,
    context: BrowserSearchContext,
) -> Any:
    if condition.prop == "due":
        return _due_range(condition, context)
    if condition.prop == "added_day":
        return _added_day_condition(condition, context)
    value = cast(float, condition.value)
    if condition.prop == "reps":
        return _compare(browser_cards.c.reps, condition.op, value)
    if condition.prop == "lapses":
        return _compare(browser_cards.c.lapses, condition.op, value)
    if condition.prop == "flag":
        return _compare(browser_cards.c.flag, condition.op, value)
    if condition.prop == "retention":
        return _compare(browser_cards.c.retention, condition.op, value)
    if condition.prop == "postpones":
        return _compare(browser_cards.c.postponed_count, condition.op, value)
    if condition.prop in ("difficulty", "stability", "interval"):
        column = {
            "difficulty": browser_cards.c.difficulty,
            "stability": browser_cards.c.stability,
            "interval": browser_cards.c.interval_days,
        }[condition.prop]
        return and_(
            column.is_not(None),
            _compare(column, condition.op, value),
        )
    if condition.prop == "last_review":
        return _last_review_range(condition, context)
    if condition.prop == "last_day":
        return and_(
            browser_cards.c.last_review_day.is_not(None),
            _compare(
                browser_cards.c.last_review_day,
                condition.op,
                cast(date, condition.value).isoformat(),
            ),
        )
    if condition.prop == "due_day":
        return _due_day_condition(condition, context)
    return None


_TIER_OPS = {
    "=": "=",
    "!=": "!=",
    "<": ">",
    "<=": ">=",
    ">": "<",
    ">=": "<=",
}


def _compile_importance(
    condition: ImportanceCondition,
    context: BrowserSearchContext,
) -> ColumnElement[bool]:
    if condition.tier is not None:
        return cast(
            ColumnElement[bool],
            _compare(
                browser_cards.c.importance_tier,
                _TIER_OPS[condition.op],
                condition.tier,
            ),
        )
    # The projection stores tiers only; label values are joined here so a
    # numeric comparison always follows the user's current labels.
    value_tenths = (
        select(importance_labels.c.value_tenths)
        .where(
            importance_labels.c.user_id == context.user_id,
            importance_labels.c.tier == browser_cards.c.importance_tier,
        )
        .scalar_subquery()
    )
    assert condition.value is not None
    return cast(
        ColumnElement[bool],
        _compare(value_tenths, condition.op, condition.value * 10.0),
    )


def _compare(column: Any, op: str, value: float | str) -> Any:
    if op == "=":
        return column == value
    if op == "!=":
        return column != value
    if op == "<":
        return column < value
    if op == "<=":
        return column <= value
    if op == ">":
        return column > value
    return column >= value


def _compile(
    node: SearchNode,
    context: BrowserSearchContext,
) -> ColumnElement[bool] | None:
    if isinstance(node, MatchAll):
        return true()
    if isinstance(node, And):
        compiled = [_compile(child, context) for child in node.children]
        if any(child is None for child in compiled):
            return None
        return and_(*[child for child in compiled if child is not None])
    if isinstance(node, Or):
        compiled = [_compile(child, context) for child in node.children]
        if any(child is None for child in compiled):
            return None
        return or_(*[child for child in compiled if child is not None])
    if isinstance(node, Not):
        child = _compile(node.child, context)
        return None if child is None else not_(child)
    if isinstance(node, TextCondition):
        return _compile_text(node, context)
    if isinstance(node, FieldCondition):
        return _compile_field(node, context)
    if isinstance(node, DeckCondition):
        ids = _matching_deck_ids(node, context)
        return browser_cards.c.deck_id.in_(ids) if ids else false()
    if isinstance(node, NoteTypeCondition):
        ids = _matching_note_type_ids(node, context)
        return browser_cards.c.note_type_id.in_(ids) if ids else false()
    if isinstance(node, ImportanceCondition):
        return _compile_importance(node, context)
    if isinstance(node, TagCondition):
        return _compile_tag(node, context)
    if isinstance(node, IsCondition):
        return _compile_is(node, context)
    if isinstance(node, FlagCondition):
        return browser_cards.c.flag == node.flag
    if isinstance(node, DaysCondition):
        return _compile_days(node, context)
    if isinstance(node, PropertyCondition):
        return cast(
            ColumnElement[bool] | None,
            _compile_property(node, context),
        )
    return None


def compile_search(
    expression: SearchExpression,
    context: BrowserSearchContext,
) -> ColumnElement[bool] | None:
    return _compile(expression.root, context)


def _collated(
    column: ColumnElement[str],
    dialect: str,
) -> ColumnElement[str]:
    return column.collate("BINARY" if dialect == "sqlite" else "C")


def _order_column(name: str) -> ColumnElement[Any]:
    if name == "path_fold":
        return func.coalesce(decks.c.path_fold, "")
    return browser_cards.c[name]


def _missing_expression(sort: str) -> ColumnElement[Any] | None:
    """A 0/1 key that is 1 when the row has no value for ``sort``.

    It is always ordered ascending, so no-value rows stay last in both
    directions. The rule table is shared with the Python oracle.
    """
    if sort.startswith("field:"):
        return case(
            (
                or_(
                    note_search_fields.c.field_fold.is_(None),
                    note_search_fields.c.field_text == "",
                ),
                1,
            ),
            else_=0,
        )
    if sort == "easyness":
        return case(
            (
                or_(
                    browser_cards.c.interval_days.is_(None),
                    browser_cards.c.stability.is_(None),
                    browser_cards.c.stability <= 0,
                ),
                1,
            ),
            else_=0,
        )
    if sort == "time_average":
        return case((browser_cards.c.duration_count <= 0, 1), else_=0)
    rule = MISSING_RULES.get(sort)
    if rule is None:
        return None
    column = _order_column(rule.column)
    predicate: ColumnElement[bool] = column.is_(None)
    if rule.kind == "zero":
        predicate = column == 0
    elif rule.kind != "null":
        predicate = column == ""
    return case((predicate, 1), else_=0)


def _tie_keys(direction: str) -> list[ColumnElement[Any]]:
    keys: list[ColumnElement[Any]] = [
        browser_cards.c.note_id,
        browser_cards.c.definition_ordinal,
        browser_cards.c.card_id,
    ]
    if direction == "desc":
        return [key.desc() for key in keys]
    return keys


def _order_parts(
    sort: str,
    context: BrowserSearchContext,
    dialect: str,
) -> tuple[ColumnElement[Any] | None, list[ColumnElement[Any]]]:
    """The missing key and the value keys for one sort, before direction."""
    del context  # kept in the signature for the compiler API
    missing = _missing_expression(sort)
    if sort.startswith("field:"):
        # The Python oracle orders a field sort by the folded value and then
        # the shared tie-breakers. Coalescing the outer-join miss to "" keeps
        # NULL and blank values in the same missing partition, and dropping the
        # original text keeps case variants tied instead of ordering by case.
        keys: list[ColumnElement[Any]] = [
            _collated(
                func.coalesce(note_search_fields.c.field_fold, ""),
                dialect,
            ),
        ]
    elif sort == "answer":
        keys = [
            _collated(browser_cards.c.answer_prefix, dialect),
            _collated(browser_cards.c.answer_text, dialect),
        ]
    elif sort == "card":
        keys = [
            _collated(browser_cards.c.template_name_fold, dialect),
            browser_cards.c.definition_ordinal,
        ]
    elif sort == "card_type":
        keys = [_collated(browser_cards.c.template_name_fold, dialect)]
    elif sort == "note_type":
        keys = [_collated(browser_cards.c.note_type_name_fold, dialect)]
    elif sort == "deck":
        keys = [_collated(func.coalesce(decks.c.path_fold, ""), dialect)]
    elif sort == "due":
        keys = [browser_cards.c.due]
    elif sort == "retention":
        keys = [browser_cards.c.retention]
    elif sort == "interval":
        keys = [browser_cards.c.interval_days]
    elif sort == "first_review":
        keys = [browser_cards.c.first_review]
    elif sort == "last_review":
        keys = [browser_cards.c.last_review]
    elif sort == "reviews":
        keys = [browser_cards.c.review_count]
    elif sort == "postponed":
        keys = [browser_cards.c.postponed_count]
    elif sort == "easyness":
        # Every row the missing policy calls no-ratio must have a NULL value
        # key, including a negative stability, so the missing partition ties on
        # the shared tie-breakers instead of ordering by a stray value.
        denominator = case(
            (browser_cards.c.stability > 0, browser_cards.c.stability),
            else_=None,
        )
        keys = [browser_cards.c.interval_days / denominator]
    elif sort == "time_average":
        # Match the Python oracle's seconds as a float. Integer division would
        # truncate milliseconds and tie distinct averages. Counts <= 0 are
        # NULL here so every no-average row stays tied in the missing partition.
        denominator = case(
            (browser_cards.c.duration_count > 0, browser_cards.c.duration_count),
            else_=None,
        )
        keys = [
            sql_cast(browser_cards.c.duration_total_ms, Float)
            / denominator
            / 1000.0
        ]
    elif sort == "none":
        keys = [browser_cards.c.created_at]
    elif sort == "state":
        keys = [browser_cards.c.state]
    elif sort == "reps":
        keys = [browser_cards.c.reps]
    elif sort == "lapses":
        keys = [browser_cards.c.lapses]
    elif sort in ("difficulty", "stability"):
        keys = [
            browser_cards.c.difficulty
            if sort == "difficulty"
            else browser_cards.c.stability
        ]
    elif sort == "importance":
        keys = [browser_cards.c.importance_avg]
    elif sort == "flag":
        keys = [browser_cards.c.flag]
    elif sort == "added":
        keys = [browser_cards.c.created_at]
    elif sort == "edited":
        keys = [browser_cards.c.updated_at]
    elif sort == "tags":
        keys = [
            _collated(browser_cards.c.tags_prefix, dialect),
            _collated(browser_cards.c.tags_text, dialect),
        ]
    else:
        keys = [
            _collated(browser_cards.c.sort_prefix, dialect),
            _collated(browser_cards.c.sort_text, dialect),
        ]
    return missing, keys


def compile_order(
    sort: str,
    direction: str,
    context: BrowserSearchContext,
    dialect: str,
    relevance_order: Sequence[UUID] | None = None,
) -> list[ColumnElement[Any]]:
    """The SQL equivalent of ``sort_browser_rows``, including tie-breakers.

    No-value rows always come last: the missing key is ascending in both
    directions, while only value keys and tie-breakers follow ``direction``.
    """
    if sort == "relevance" and relevance_order is not None:
        rank = case(
            *(
                (browser_cards.c.note_id == note_id, index)
                for index, note_id in enumerate(relevance_order)
            ),
            else_=len(relevance_order),
        )
        missing, values = _order_parts("sort_field", context, dialect)
        keys: list[ColumnElement[Any]] = [
            rank.desc() if direction == "desc" else rank
        ]
        if missing is not None:
            keys.append(missing.asc())
        if direction == "desc":
            keys.extend(key.desc() for key in values)
        else:
            keys.extend(values)
        keys.extend(_tie_keys(direction))
        return keys
    missing, values = _order_parts(sort, context, dialect)
    keys = [missing.asc()] if missing is not None else []
    if direction == "desc":
        values = [key.desc() for key in values]
    keys.extend(values)
    keys.extend(_tie_keys(direction))
    return keys
