"""Pure browser read-model helpers.

These functions shape ``BrowserRecord`` projections into browser rows and
counts. They do not touch persistence, sessions, or scheduling.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

from fsrs_core.kernel.study_calendar import StudyCalendar

from .browser_sort import RSD_SORTS
from .errors import InvalidGroup
from .models import (
    BrowserAggregateCounts,
    BrowserCounts,
    BrowserRecord,
    BrowserRow,
    NoteType,
)

BROWSER_SORTS = frozenset(
    {
        "sort_field",
        "answer",
        "card",
        "card_type",
        "note_type",
        "deck",
        "due",
        "retention",
        "interval",
        "first_review",
        "last_review",
        "reviews",
        "postponed",
        "easyness",
        "time_average",
        "none",
        "state",
        "reps",
        "lapses",
        "difficulty",
        "stability",
        "importance",
        "flag",
        "added",
        "edited",
        "tags",
        "relevance",
    }
)
BROWSER_MAX_LIMIT = 1000


def is_browser_sort(sort: str) -> bool:
    return (
        sort in BROWSER_SORTS
        or sort in RSD_SORTS
        or (sort.startswith("field:") and len(sort) > len("field:"))
    )


def browser_row(
    record: BrowserRecord,
    note_types: Mapping[UUID, NoteType],
    deck_paths: Mapping[UUID, str],
    today: date,
    calendar: StudyCalendar | None,
    retrievability: float | None = None,
    day_cache: dict[datetime, date] | None = None,
    *,
    rsd: float | None = None,
) -> BrowserRow:
    def day_of(value: datetime) -> date:
        if calendar is None:
            return value.date()
        if day_cache is None:
            return calendar.study_day(value).value
        # Due/created/updated instants repeat across cards (whole days, shared
        # creation batches), so the timezone conversion is memoized per scan.
        cached = day_cache.get(value)
        if cached is None:
            cached = calendar.study_day(value).value
            day_cache[value] = cached
        return cached

    note_type = note_types.get(record.note_type_id)
    fields = note_type.fields if note_type is not None else ()
    names = tuple(field.name for field in fields)
    sort_ordinal = note_type.sort_field_ordinal if note_type is not None else 0
    sort_name = next(
        (field.name for field in fields if field.ordinal == sort_ordinal),
        names[0] if names else "",
    )
    answer_name = next((name for name in names if name != sort_name), "")
    if "occlusion" in names:
        if "header" in names:
            sort_name = "header"
        answer_name = "back_extra" if "back_extra" in names else ""
    due_day = day_of(record.due)
    return BrowserRow(
        card_id=record.card_id,
        card_definition_id=record.card_definition_id,
        note_id=record.note_id,
        guid=record.guid,
        note_type=note_type.key if note_type is not None else "",
        note_type_name=(
            note_type.name if note_type is not None else record.note_type_name
        ),
        template=record.template_key,
        template_name=record.template_name,
        template_ordinal=record.template_ordinal,
        deck_id=record.deck_id,
        deck_path=deck_paths.get(record.deck_id, ""),
        fields=record.fields,
        field_names=names,
        searchable_field_names=tuple(
            field.name for field in fields if not field.exclude_from_search
        ),
        sort_field_name=sort_name,
        sort_field=record.fields.get(sort_name, ""),
        answer=record.fields.get(answer_name, ""),
        tags=record.tags,
        state=record.state,
        due=record.due,
        reps=record.reps,
        lapses=record.lapses,
        stability=record.stability,
        difficulty=record.difficulty,
        importance=record.importance,
        flag=record.flag,
        suspended=record.suspended,
        buried=(
            record.burial_until is not None
            and record.burial_until > today.isoformat()
        ),
        marked=any(tag == "marked" for tag in record.tags),
        created_at=record.created_at,
        updated_at=record.updated_at,
        last_review=record.last_review,
        due_day=due_day,
        created_day=day_of(record.created_at),
        updated_day=day_of(record.updated_at),
        last_review_day=(
            record.last_review_day
            if record.last_review_day is not None
            else (
                None
                if record.last_review is None
                else day_of(record.last_review)
            )
        ),
        retention=record.retention,
        interval_days=record.interval_days,
        first_review=record.first_review,
        first_review_day=record.first_review_day,
        review_count=record.review_count,
        postponed_count=record.postponed_count,
        importance_source=record.importance_source,
        importance_average=record.importance_avg,
        importance_breakdown=record.importance_breakdown,
        importance_value_tenths=record.importance_value_tenths,
        importance_label=record.importance_label,
        time_average_seconds=(
            None
            if record.duration_count <= 0
            else record.duration_total_ms / record.duration_count / 1000.0
        ),
        retrievability=retrievability,
        rsd=rsd,
        # Raw projection value. A NEW card's due is its creation instant, so an
        # old unstudied card has a negative value here; the UI shows New instead.
        days_until_due=(due_day - today).days,
    )


def study_day_start(
    calendar: StudyCalendar | None,
    now: datetime,
    offset: int,
) -> datetime:
    """Return the UTC instant at which the offset study day starts."""
    if calendar is None:
        day = now.date() + timedelta(days=offset)
        return datetime(day.year, day.month, day.day, tzinfo=UTC)
    return calendar.day_start(calendar.study_day(now).add_days(offset))


def browser_counts_from_aggregates(
    aggregates: BrowserAggregateCounts,
    deck_paths: Mapping[UUID, str],
    note_types: Mapping[UUID, NoteType],
) -> BrowserCounts:
    flags = {value: 0 for value in range(0, 7)}
    for flag, count in aggregates.flags.items():
        if flag in flags:
            flags[flag] = count
    decks: dict[str, int] = {}
    for deck_id, count in aggregates.decks.items():
        prefix = ""
        for index, segment in enumerate(deck_paths.get(deck_id, "").split("::")):
            prefix = segment if index == 0 else f"{prefix}::{segment}"
            decks[prefix] = decks.get(prefix, 0) + count
    note_type_counts: dict[str, int] = {}
    for note_type_id, count in aggregates.note_types.items():
        note_type = note_types.get(note_type_id)
        name = note_type.name if note_type is not None else ""
        note_type_counts[name] = note_type_counts.get(name, 0) + count
    return BrowserCounts(
        flags=flags,
        states=dict(aggregates.states),
        today=dict(aggregates.today),
        decks=decks,
        note_types=note_type_counts,
    )


def normalize_filter(filter_json: Mapping[str, Any]) -> tuple[int, dict[str, Any]]:
    if not isinstance(filter_json, Mapping):
        raise InvalidGroup("filter must be a JSON object")
    version = filter_json.get("schema_version", 1)
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise InvalidGroup("filter schema_version must be a positive integer")
    return version, dict(filter_json)
