"""Native JSON export/import over the documented library schema."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from fsrs_core.domain.card import Card
from fsrs_core.domain.config import DailyLimits, SchedulerConfig
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.enums import Rating, State
from fsrs_core.kernel.ids import CardId, PresetId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from sqlalchemy import delete, func, insert, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.mappers import (
    card_definition_from_row,
    deck_from_row,
    group_from_row,
    note_from_row,
    option_from_row,
    weight_profile_from_row,
)
from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
    card_importance,
    card_templates,
    deck_daily_limits_today,
    decks,
    group_members,
    groups,
    importance_labels,
    note_options,
    note_tags,
    note_type_fields,
    note_type_prefs,
    note_types,
    notes,
    tags,
    weight_profile_decks,
    weight_profiles,
)
from fsrs_cards_api.infrastructure.content.repositories import (
    SqlDeckRepository,
    SqlNoteRepository,
    SqlNoteTypeRepository,
    SqlTagRepository,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.mappers import (
    card_from_row,
    card_to_values,
    preset_from_row,
    preset_to_values,
    review_log_from_row,
    review_log_to_values,
    settings_from_row,
    settings_to_values,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (
    cards,
    presets,
    review_logs,
    user_settings,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.review_order import review_log_order
from fsrs_cards_api.infrastructure.sessions.mappers import (
    item_from_row,
    session_from_row,
)
from fsrs_cards_api.infrastructure.sessions.models import (
    review_session_items,
    review_sessions,
)
from fsrs_cards_api.infrastructure.statistics.projections import (
    rebuild_user as rebuild_statistics_projections,
)
from fsrs_cards_api.modules.content.importance import DEFAULT_IMPORTANCE_LABELS
from fsrs_cards_api.modules.content.models import (
    Deck,
    ImportanceLabel,
    Note,
    NoteType,
)
from fsrs_cards_api.modules.content.multiple_choice import (
    choice_spec,
    derive_options,
    normalize_fields,
)
from fsrs_cards_api.modules.content.note_types import custom_note_type_key
from fsrs_cards_api.modules.import_export.errors import (
    ImportValidationError,
    LibraryNotEmpty,
    UnsupportedFormatVersion,
    UnsupportedLibrarySchema,
)

FORMAT_VERSION = 1
LIBRARY_SCHEMA_VERSION = 10


def _instant(value: datetime | None) -> str | None:
    return None if value is None else value.astimezone(UTC).isoformat()


def _parse_instant(value: str | None) -> datetime | None:
    return None if value is None else datetime.fromisoformat(value)


def _validate_importance_labels(
    labels: Sequence[Mapping[str, Any]],
) -> dict[int, ImportanceLabel]:
    """Validate imported global tiers before they reach a storage constraint."""
    by_tier: dict[int, ImportanceLabel] = {}
    for data in labels:
        try:
            tier = int(data["tier"])
            label = str(data["label"])
            value_tenths = int(data["value_tenths"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ImportValidationError(
                "importance_labels rows need tier, label, and value_tenths"
            ) from exc
        if tier not in (1, 2, 3) or tier in by_tier:
            raise ImportValidationError(
                "importance_labels must contain exactly tiers a, b, and c"
            )
        if not label.strip():
            raise ImportValidationError("importance label must not be empty")
        if not 1 <= value_tenths <= 99:
            raise ImportValidationError(
                "importance value must be between 1 and 99 tenths"
            )
        by_tier[tier] = ImportanceLabel(tier, label, value_tenths)
    if set(by_tier) != {1, 2, 3}:
        raise ImportValidationError(
            "importance_labels must contain exactly tiers a, b, and c"
        )
    if not (
        by_tier[1].value_tenths
        > by_tier[2].value_tenths
        > by_tier[3].value_tenths
    ):
        raise ImportValidationError(
            "importance values must satisfy a > b > c"
        )
    return by_tier


def _day(value: date | StudyDay | None) -> str | None:
    if value is None:
        return None
    return (value.value if isinstance(value, StudyDay) else value).isoformat()


def _uuid(value: str) -> UUID:
    return UUID(value)


def _uuid_or_none(value: object) -> UUID | None:
    return None if value is None else _uuid(str(value))


def _preset_dict(preset: SchedulingPreset) -> dict[str, Any]:
    return {
        "preset_id": str(preset.id),
        "name": preset.name,
        "parameters": list(preset.scheduler.parameters),
        "desired_retention": preset.scheduler.desired_retention,
        "learning_steps_seconds": [
            int(step.total_seconds()) for step in preset.scheduler.learning_steps
        ],
        "relearning_steps_seconds": [
            int(step.total_seconds()) for step in preset.scheduler.relearning_steps
        ],
        "maximum_interval": preset.scheduler.maximum_interval,
        "enable_fuzzing": preset.scheduler.enable_fuzzing,
        "new_per_day": preset.limits.new_per_day,
        "reviews_per_day": preset.limits.reviews_per_day,
        "version": preset.version,
        "created_at": _instant(preset.created_at),
        "updated_at": _instant(preset.updated_at),
    }


def _preset_from_dict(data: Mapping[str, Any]) -> SchedulingPreset:
    scheduler = SchedulerConfig(
        parameters=tuple(float(value) for value in data["parameters"]),
        desired_retention=float(data["desired_retention"]),
        learning_steps=tuple(
            timedelta(seconds=int(value))
            for value in data["learning_steps_seconds"]
        ),
        relearning_steps=tuple(
            timedelta(seconds=int(value))
            for value in data["relearning_steps_seconds"]
        ),
        maximum_interval=int(data["maximum_interval"]),
        enable_fuzzing=bool(data["enable_fuzzing"]),
    )
    return SchedulingPreset(
        id=PresetId(_uuid(data["preset_id"])),
        user_id=UserId(UUID(int=0)),
        name=str(data["name"]),
        scheduler=scheduler,
        limits=DailyLimits(
            new_per_day=int(data["new_per_day"]),
            reviews_per_day=int(data["reviews_per_day"]),
        ),
        created_at=_parse_instant(data["created_at"]) or datetime.now(UTC),
        updated_at=_parse_instant(data["updated_at"]) or datetime.now(UTC),
        version=int(data["version"]),
    )


def _card_dict(card: Card) -> dict[str, Any]:
    return {
        "card_id": str(card.id),
        "preset_id": str(card.preset_id),
        "state": int(card.state),
        "step": card.step,
        "stability": card.stability,
        "difficulty": card.difficulty,
        "due": _instant(card.due),
        "last_review": _instant(card.last_review),
        "created_at": _instant(card.created_at),
        "updated_at": _instant(card.updated_at),
        "reps": card.reps,
        "lapses": card.lapses,
        "retention_override": card.retention_override,
        "version": card.version,
    }


def _card_from_dict(data: Mapping[str, Any]) -> Card:
    return Card(
        id=CardId(_uuid(data["card_id"])),
        user_id=UserId(UUID(int=0)),
        preset_id=PresetId(_uuid(data["preset_id"])),
        state=State(int(data["state"])),
        step=data.get("step"),
        stability=data.get("stability"),
        difficulty=data.get("difficulty"),
        due=_parse_instant(data["due"]) or datetime.now(UTC),
        last_review=_parse_instant(data.get("last_review")),
        created_at=_parse_instant(data["created_at"]) or datetime.now(UTC),
        updated_at=_parse_instant(data["updated_at"]) or datetime.now(UTC),
        reps=int(data["reps"]),
        lapses=int(data["lapses"]),
        retention_override=data.get("retention_override"),
        version=int(data["version"]),
    )


def _log_dict(log: ReviewLog) -> dict[str, Any]:
    return {
        "log_id": str(log.id),
        "card_id": str(log.card_id),
        "preset_id": str(log.preset_id),
        "preset_version": log.preset_version,
        "sequence": log.sequence,
        "parameters_hash": log.parameters_hash,
        "rating": int(log.rating),
        "review_time": _instant(log.review_time),
        "study_day": log.study_day.value.isoformat(),
        "timezone": log.timezone,
        "day_start_hour": log.day_start_hour,
        "utc_offset_minutes": log.utc_offset_minutes,
        "elapsed_study_days": log.elapsed_study_days,
        "elapsed_engine_days": log.elapsed_engine_days,
        "effective_desired_retention": log.effective_desired_retention,
        "retention_source": log.retention_source.value,
        "state_before": int(log.state_before),
        "step_before": log.step_before,
        "stability_before": log.stability_before,
        "difficulty_before": log.difficulty_before,
        "state_after": int(log.state_after),
        "step_after": log.step_after,
        "stability_after": log.stability_after,
        "difficulty_after": log.difficulty_after,
        "scheduled_interval_days": log.scheduled_interval_days,
        "scheduled_interval_seconds": log.scheduled_interval_seconds,
        "duration_ms": log.duration_ms,
        "created_at": _instant(log.created_at),
    }


def _log_from_dict(data: Mapping[str, Any]) -> ReviewLog:
    from fsrs_core.domain.overrides import RetentionSource

    return ReviewLog(
        id=ReviewLogId(_uuid(data["log_id"])),
        user_id=UserId(UUID(int=0)),
        card_id=CardId(_uuid(data["card_id"])),
        preset_id=PresetId(_uuid(data["preset_id"])),
        preset_version=int(data["preset_version"]),
        sequence=int(data["sequence"]),
        parameters_hash=str(data["parameters_hash"]),
        rating=Rating(int(data["rating"])),
        review_time=_parse_instant(data["review_time"]) or datetime.now(UTC),
        study_day=StudyDay(date.fromisoformat(data["study_day"])),
        timezone=str(data["timezone"]),
        day_start_hour=int(data["day_start_hour"]),
        utc_offset_minutes=int(data["utc_offset_minutes"]),
        elapsed_study_days=int(data["elapsed_study_days"]),
        elapsed_engine_days=int(data["elapsed_engine_days"]),
        effective_desired_retention=float(data["effective_desired_retention"]),
        retention_source=RetentionSource(data["retention_source"]),
        state_before=State(int(data["state_before"])),
        step_before=data.get("step_before"),
        stability_before=data.get("stability_before"),
        difficulty_before=data.get("difficulty_before"),
        state_after=State(int(data["state_after"])),
        step_after=data.get("step_after"),
        stability_after=float(data["stability_after"]),
        difficulty_after=float(data["difficulty_after"]),
        scheduled_interval_days=int(data["scheduled_interval_days"]),
        scheduled_interval_seconds=int(data["scheduled_interval_seconds"]),
        duration_ms=data.get("duration_ms"),
        created_at=_parse_instant(data["created_at"]) or datetime.now(UTC),
    )


def _settings_dict(settings: UserSettings) -> dict[str, Any]:
    return {
        "timezone": settings.timezone,
        "day_start_hour": settings.day_start_hour,
        "default_preset_id": (
            str(settings.default_preset_id)
            if settings.default_preset_id is not None
            else None
        ),
        "version": settings.version,
    }


def _settings_from_dict(data: Mapping[str, Any]) -> UserSettings:
    return UserSettings(
        user_id=UserId(UUID(int=0)),
        timezone=str(data["timezone"]),
        day_start_hour=int(data["day_start_hour"]),
        default_preset_id=(
            PresetId(_uuid(data["default_preset_id"]))
            if data.get("default_preset_id")
            else None
        ),
        version=int(data["version"]),
    )


def _branch_tenths(data: Mapping[str, Any]) -> int:
    """Branch importance from a v3 field or the legacy 0-100 priority weight."""
    raw = data.get("branch_importance_tenths")
    if raw is None:
        raw = data.get("priority_weight", 50)
    value = int(raw)
    # The API/UI require 1.0-9.9, stored as 10-99 tenths. Clamp the legacy
    # closed 0-100 scale into that range.
    return max(10, min(99, value))


def _deck_dict(deck: Deck) -> dict[str, Any]:
    return {
        "deck_id": str(deck.id),
        "parent_deck_id": str(deck.parent_id) if deck.parent_id else None,
        "name": deck.name,
        "preset_id": str(deck.preset_id),
        "retention_override": deck.retention_override,
        "branch_importance_tenths": deck.branch_importance_tenths,
        "new_per_day": deck.new_per_day,
        "reviews_per_day": deck.reviews_per_day,
        "position": deck.position,
        "deleted_at": _instant(deck.deleted_at),
        "created_at": _instant(deck.created_at),
        "updated_at": _instant(deck.updated_at),
    }


def _note_dict(
    note: Note,
    note_type_key: str,
    tags_for_note: Sequence[str],
) -> dict[str, Any]:
    return {
        "note_id": str(note.id),
        "guid": note.guid,
        "content_hash": note.content_hash,
        "revision": note.revision,
        "note_type": note_type_key,
        "deck_id": str(note.deck_id),
        "fields": dict(note.fields),
        "tags": list(tags_for_note),
        "importance": note.importance,
        "deleted_at": _instant(note.deleted_at),
        "deleted_reason": note.deleted_reason,
        "deletion_batch_id": (
            str(note.deletion_batch_id) if note.deletion_batch_id else None
        ),
        "created_at": _instant(note.created_at),
        "updated_at": _instant(note.updated_at),
    }


def _note_type_dict(note_type: NoteType) -> dict[str, Any]:
    return {
        "note_type_id": str(note_type.id),
        "key": note_type.key,
        "builtin": note_type.is_builtin,
        "name": note_type.name,
        "schema_version": note_type.schema_version,
        "latex_header": note_type.latex_header,
        "latex_footer": note_type.latex_footer,
        "latex_svg": note_type.latex_svg,
        "sort_field_ordinal": note_type.sort_field_ordinal,
        "allows_multiple_correct": note_type.allows_multiple_correct,
        "quick_add": note_type.quick_add,
        "fields": [
            {
                "name": field.name,
                "field_type": field.field_type,
                "required": field.required,
                "ordinal": field.ordinal,
                "description": field.description,
                "font_name": field.font_name,
                "font_size": field.font_size,
                "html_editor": field.html_editor,
                "rtl": field.rtl,
                "collapsed": field.collapsed,
                "exclude_from_search": field.exclude_from_search,
            }
            for field in note_type.fields
        ],
        "templates": [
            {
                "template_id": str(template.id),
                "key": template.key,
                "name": template.name,
                "ordinal": template.ordinal,
                "render": dict(template.render),
            }
            for template in note_type.templates
        ],
    }


def _insert_imported_note_type(
    session: Session,
    user_id: UserId,
    data: Mapping[str, Any],
) -> None:
    """Recreate a custom note type carried by an export payload."""
    note_type_id = _uuid(data["note_type_id"])
    now = datetime.now(UTC)
    session.execute(
        insert(note_types).values(
            note_type_id=note_type_id,
            user_id=user_id,
            key=data["key"],
            name=data["name"],
            schema_version=int(data.get("schema_version", 1)),
            latex_header=data.get("latex_header"),
            latex_footer=data.get("latex_footer"),
            latex_svg=bool(data.get("latex_svg", False)),
            sort_field_ordinal=int(data.get("sort_field_ordinal", 0)),
            allows_multiple_correct=bool(
                data.get("allows_multiple_correct", False)
            ),
            quick_add=bool(data.get("quick_add", False)),
            created_at=now,
            updated_at=now,
        )
    )
    for field in data.get("fields", []):
        session.execute(
            insert(note_type_fields).values(
                note_type_id=note_type_id,
                ordinal=int(field["ordinal"]),
                name=field["name"],
                field_type=field["field_type"],
                required=bool(field["required"]),
                description=field.get("description"),
                font_name=field.get("font_name"),
                font_size=field.get("font_size"),
                html_editor=bool(field.get("html_editor", False)),
                rtl=bool(field.get("rtl", False)),
                collapsed=bool(field.get("collapsed", False)),
                exclude_from_search=bool(field.get("exclude_from_search", False)),
            )
        )
    for template in data.get("templates", []):
        session.execute(
            insert(card_templates).values(
                template_id=_uuid(template["template_id"]),
                note_type_id=note_type_id,
                key=template["key"],
                name=template["name"],
                ordinal=int(template["ordinal"]),
                render=dict(template["render"]),
            )
        )


def export_library(session: Session, user_id: UserId) -> dict[str, Any]:
    preset_rows = session.execute(
        select(presets).where(presets.c.user_id == user_id).order_by(presets.c.created_at)
    ).mappings()
    preset_values = [preset_from_row(row) for row in preset_rows]
    card_rows = session.execute(
        select(cards).where(cards.c.user_id == user_id).order_by(cards.c.created_at)
    ).mappings()
    card_values = [card_from_row(row) for row in card_rows]
    log_rows = session.execute(
        select(review_logs)
        .where(review_logs.c.user_id == user_id)
        .order_by(*review_log_order())
    ).mappings()
    log_values = [review_log_from_row(row) for row in log_rows]
    settings_row = session.execute(
        select(user_settings).where(user_settings.c.user_id == user_id)
    ).mappings().first()
    settings_value = settings_from_row(settings_row) if settings_row is not None else None

    note_type_values = [
        note_type
        for note_type in SqlNoteTypeRepository(session).list_for_user(
            user_id, include_hidden=True
        )
    ]

    deck_rows = session.execute(
        select(decks).where(decks.c.user_id == user_id).order_by(decks.c.position)
    ).mappings()
    deck_values = [deck_from_row(row) for row in deck_rows]

    note_rows = session.execute(
        select(notes, note_types.c.key)
        .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
        .where(notes.c.user_id == user_id)
        .order_by(notes.c.created_at)
    ).mappings().all()
    tag_rows = session.execute(
        select(tags).where(tags.c.user_id == user_id).order_by(tags.c.name)
    ).mappings().all()
    note_tag_rows = session.execute(
        select(note_tags.c.note_id, tags.c.name)
        .join(
            tags,
            (tags.c.tag_id == note_tags.c.tag_id) & (tags.c.user_id == note_tags.c.user_id),
        )
        .where(note_tags.c.user_id == user_id)
    ).all()
    note_tags_map: dict[UUID, list[str]] = {}
    for note_id, name in note_tag_rows:
        note_tags_map.setdefault(note_id, []).append(name)
    note_values = []
    for row in note_rows:
        note = note_from_row(row, str(row["key"]))
        note_values.append(_note_dict(note, note.note_type_key, note_tags_map.get(note.id, [])))

    option_rows = session.execute(
        select(note_options)
        .where(note_options.c.user_id == user_id)
        .order_by(note_options.c.note_id, note_options.c.position)
    ).mappings()
    option_values = [option_from_row(row) for row in option_rows]

    definition_rows = session.execute(
        select(card_definitions, card_templates.c.key)
        .join(
            card_templates,
            card_templates.c.template_id == card_definitions.c.template_id,
        )
        .where(card_definitions.c.user_id == user_id)
        .order_by(card_definitions.c.note_id, card_definitions.c.ordinal)
    ).mappings().all()
    definition_values = [
        card_definition_from_row(row, str(row["key"])) for row in definition_rows
    ]

    importance_rows = session.execute(
        select(card_importance).where(card_importance.c.user_id == user_id)
    ).mappings().all()
    label_rows = session.execute(
        select(importance_labels).where(importance_labels.c.user_id == user_id)
    ).mappings().all()

    group_rows = session.execute(
        select(groups).where(groups.c.user_id == user_id)
    ).mappings().all()
    group_values = []
    for row in group_rows:
        members = session.execute(
            select(group_members.c.card_id).where(
                group_members.c.user_id == user_id,
                group_members.c.group_id == row["group_id"],
            )
        ).scalars()
        group_values.append(group_from_row(row, tuple(members)))

    profile_rows = session.execute(
        select(weight_profiles).where(weight_profiles.c.user_id == user_id)
    ).mappings().all()
    profile_values = []
    for row in profile_rows:
        weights = session.execute(
            select(
                weight_profile_decks.c.deck_id,
                weight_profile_decks.c.weight_tenths,
            ).where(
                weight_profile_decks.c.user_id == user_id,
                weight_profile_decks.c.profile_id == row["profile_id"],
            )
        ).all()
        profile_values.append(
            weight_profile_from_row(row, {deck_id: weight for deck_id, weight in weights})
        )

    session_rows = session.execute(
        select(review_sessions).where(review_sessions.c.user_id == user_id)
    ).mappings()
    session_values = [session_from_row(row) for row in session_rows]
    item_rows = session.execute(
        select(review_session_items)
        .where(review_session_items.c.user_id == user_id)
        .order_by(review_session_items.c.session_id, review_session_items.c.ordinal)
    ).mappings()
    item_values = [item_from_row(row) for row in item_rows]

    return {
        "format_version": FORMAT_VERSION,
        "library_schema_version": LIBRARY_SCHEMA_VERSION,
        "exported_at": datetime.now(UTC).isoformat(),
        "note_types": [_note_type_dict(value) for value in note_type_values],
        "user_settings": _settings_dict(settings_value) if settings_value else None,
        "presets": [_preset_dict(preset) for preset in preset_values],
        "cards": [_card_dict(card) for card in card_values],
        "review_logs": [_log_dict(log) for log in log_values],
        "decks": [_deck_dict(deck) for deck in deck_values],
        "notes": note_values,
        "note_options": [
            {
                "option_id": str(option.id),
                "note_id": str(option.note_id),
                "position": option.position,
                "text": option.text,
                "is_correct": option.is_correct,
                "deleted_at": _instant(option.deleted_at),
                "created_at": _instant(option.created_at),
                "updated_at": _instant(option.updated_at),
            }
            for option in option_values
        ],
        "card_definitions": [
            {
                "card_definition_id": str(value.id),
                "note_id": str(value.note_id),
                "template_id": str(value.template_id),
                "fsrs_card_id": str(value.fsrs_card_id),
                "ordinal": value.ordinal,
                "deleted_at": _instant(value.deleted_at),
                "deleted_reason": value.deleted_reason,
                "deletion_batch_id": (
                    str(value.deletion_batch_id)
                    if value.deletion_batch_id
                    else None
                ),
                "created_at": _instant(value.created_at),
                "updated_at": _instant(value.updated_at),
            }
            for value in definition_values
        ],
        "tags": [
            {
                "tag_id": str(row["tag_id"]),
                "name": row["name"],
                "created_at": _instant(row["created_at"]),
            }
            for row in tag_rows
        ],
        "card_importance": [
            {
                "card_id": str(row["card_id"]),
                "tier": row["tier"],
                "updated_at": _instant(row["updated_at"]),
            }
            for row in importance_rows
        ],
        "importance_labels": [
            {
                "tier": row["tier"],
                "label": row["label"],
                "value_tenths": row["value_tenths"],
                "updated_at": _instant(row["updated_at"]),
            }
            for row in label_rows
        ],
        "groups": [
            {
                "group_id": str(group.id),
                "name": group.name,
                "kind": group.kind,
                "filter_schema_version": group.filter_schema_version,
                "filter_json": dict(group.filter_json),
                "retention_override": group.retention_override,
                "member_card_ids": [str(card_id) for card_id in group.member_card_ids],
                "deleted_at": _instant(group.deleted_at),
                "created_at": _instant(group.created_at),
                "updated_at": _instant(group.updated_at),
            }
            for group in group_values
        ],
        "weight_profiles": [
            {
                "profile_id": str(profile.id),
                "name": profile.name,
                "weights": {
                    str(deck_id): weight for deck_id, weight in profile.weights.items()
                },
                "created_at": _instant(profile.created_at),
                "updated_at": _instant(profile.updated_at),
            }
            for profile in profile_values
        ],
        "sessions": [
            {
                "session_id": str(session.id),
                "mode": session.mode,
                "allow_ahead": session.allow_ahead,
                "scope_schema_version": session.scope_schema_version,
                "scope_json": dict(session.scope_json),
                "settings_schema_version": session.settings_schema_version,
                "settings_json": dict(session.settings_json),
                "seed": session.seed,
                "target_count": session.target_count,
                "coverage_json": dict(session.coverage_json),
                "queue_as_of": _instant(session.queue_as_of),
                "status": session.status,
                "ended_reason": session.ended_reason,
                "created_at": _instant(session.created_at),
                "updated_at": _instant(session.updated_at),
                "ended_at": _instant(session.ended_at),
                "deleted_at": _instant(session.deleted_at),
            }
            for session in session_values
        ],
        "session_items": [
            {
                "item_id": str(item.id),
                "session_id": str(item.session_id),
                "card_id": str(item.card_id),
                "source_kind": item.source_kind,
                "status": item.status,
                "log_id": str(item.log_id) if item.log_id else None,
                "ordinal": item.ordinal,
                "original_due": _instant(item.original_due),
                "study_day": item.study_day.value.isoformat(),
                "created_at": _instant(item.created_at),
                "updated_at": _instant(item.updated_at),
                "reviewed_at": _instant(item.reviewed_at),
            }
            for item in item_values
        ],
    }


def _sync_restored_field_options(
    session: Session,
    user_id: UserId,
    payload: Mapping[str, Any],
) -> None:
    """Rebuild the note_options mirror for restored field-based Multiple Choice.

    The v2 format derives choices from note fields and does not export the
    mirror. The mirror is required for presentations, so it is regenerated here
    for every restored field-based MC note. Existing positions (for example from
    a legacy payload) are preserved.
    """
    note_rows = payload.get("notes", [])
    keys = {str(data["note_type"]) for data in note_rows}
    if not keys:
        return
    repository = SqlNoteTypeRepository(session)
    specs = {}
    for key in keys:
        note_type = repository.get_by_key(user_id, key, include_hidden=True)
        if note_type is not None and choice_spec(note_type) is not None:
            specs[key] = note_type
    if not specs:
        return
    for data in note_rows:
        note_type = specs.get(str(data["note_type"]))
        if note_type is None:
            continue
        note_id = _uuid(data["note_id"])
        values = normalize_fields(note_type, dict(data.get("fields", {})))
        derived = derive_options(note_type, values)
        existing = {
            int(position)
            for position in session.execute(
                select(note_options.c.position).where(
                    note_options.c.user_id == user_id,
                    note_options.c.note_id == note_id,
                )
            ).scalars()
        }
        created_at = _parse_instant(data.get("created_at")) or datetime.now(UTC)
        updated_at = _parse_instant(data.get("updated_at")) or created_at
        for option in derived:
            if option.slot in existing:
                continue
            session.execute(
                insert(note_options).values(
                    option_id=uuid4(),
                    user_id=user_id,
                    note_id=note_id,
                    position=option.slot,
                    text=option.text,
                    is_correct=option.is_correct,
                    deleted_at=None,
                    created_at=created_at,
                    updated_at=updated_at,
                )
            )


def import_library(session: Session, user_id: UserId, payload: Mapping[str, Any]) -> dict[str, int]:
    if int(payload.get("format_version", 0)) != FORMAT_VERSION:
        raise UnsupportedFormatVersion(str(payload.get("format_version")))
    raw_schema_version = payload.get("library_schema_version")
    if not isinstance(raw_schema_version, int) or isinstance(raw_schema_version, bool):
        raise ImportValidationError("library_schema_version must be an integer")
    if raw_schema_version > LIBRARY_SCHEMA_VERSION:
        raise UnsupportedLibrarySchema(str(raw_schema_version))
    notes_count = int(
        session.execute(
            select(func.count()).select_from(notes).where(notes.c.user_id == user_id)
        ).scalar_one()
    )
    cards_count = int(
        session.execute(
            select(func.count()).select_from(cards).where(cards.c.user_id == user_id)
        ).scalar_one()
    )
    logs_count = int(
        session.execute(
            select(func.count())
            .select_from(review_logs)
            .where(review_logs.c.user_id == user_id)
        ).scalar_one()
    )
    sessions_count = int(
        session.execute(
            select(func.count())
            .select_from(review_sessions)
            .where(review_sessions.c.user_id == user_id)
        ).scalar_one()
    )
    groups_count = int(
        session.execute(
            select(func.count()).select_from(groups).where(groups.c.user_id == user_id)
        ).scalar_one()
    )
    profiles_count = int(
        session.execute(
            select(func.count())
            .select_from(weight_profiles)
            .where(weight_profiles.c.user_id == user_id)
        ).scalar_one()
    )
    from fsrs_cards_api.infrastructure.exam_planning.models import exam_plans

    plans_count = int(
        session.execute(
            select(func.count())
            .select_from(exam_plans)
            .where(exam_plans.c.user_id == user_id)
        ).scalar_one()
    )
    if (
        notes_count
        or cards_count
        or logs_count
        or sessions_count
        or groups_count
        or profiles_count
        or plans_count
    ):
        raise LibraryNotEmpty()

    # Only bootstrap defaults remain; replace them with the imported library.
    session.execute(
        delete(deck_daily_limits_today).where(
            deck_daily_limits_today.c.user_id == user_id
        )
    )
    session.execute(delete(decks).where(decks.c.user_id == user_id))
    session.execute(delete(user_settings).where(user_settings.c.user_id == user_id))
    session.execute(delete(presets).where(presets.c.user_id == user_id))
    session.execute(
        delete(importance_labels).where(
            importance_labels.c.user_id == user_id
        )
    )
    session.execute(delete(tags).where(tags.c.user_id == user_id))

    all_keys = {
        row[0] for row in session.execute(select(note_types.c.key)).all()
    }
    scoped_keys = {
        row[0]
        for row in session.execute(
            select(note_types.c.key).where(
                or_(
                    note_types.c.user_id == user_id,
                    note_types.c.user_id.is_(None),
                )
            )
        ).all()
    }
    key_map: dict[str, str] = {}
    counts: dict[str, int] = {}

    # Built-in and own note types keep their key; a key owned by another user
    # cannot be reused because note_types.key is globally unique.
    for data in payload.get("note_types", []):
        source_key = str(data["key"])
        target_key = source_key
        if target_key not in scoped_keys:
            while target_key in all_keys:
                target_key = custom_note_type_key(
                    source_key, uuid4().hex[:8]
                )
            _insert_imported_note_type(
                session, user_id, {**data, "key": target_key}
            )
            all_keys.add(target_key)
            scoped_keys.add(target_key)
        key_map[source_key] = target_key

    # A built-in's multi-answer choice is a per-user preference; carry it over
    # from the payload when the exported profile had enabled it.
    prefs_now = datetime.now(UTC)
    for data in payload.get("note_types", []):
        if not data.get("allows_multiple_correct"):
            continue
        row = session.execute(
            select(note_types.c.note_type_id, note_types.c.user_id).where(
                note_types.c.key == data["key"]
            )
        ).first()
        if row is None or row[1] is not None:
            continue
        existing_pref = session.execute(
            select(note_type_prefs.c.user_id).where(
                note_type_prefs.c.user_id == user_id,
                note_type_prefs.c.note_type_id == row[0],
            )
        ).first()
        if existing_pref is None:
            session.execute(
                insert(note_type_prefs).values(
                    user_id=user_id,
                    note_type_id=row[0],
                    allows_multiple_correct=True,
                    hidden=False,
                    updated_at=prefs_now,
                )
            )
        else:
            session.execute(
                update(note_type_prefs)
                .where(
                    note_type_prefs.c.user_id == user_id,
                    note_type_prefs.c.note_type_id == row[0],
                )
                .values(
                    allows_multiple_correct=True,
                    updated_at=prefs_now,
                )
            )

    # v2 payloads carry the full per-user built-in overrides.
    for pref in payload.get("note_type_prefs", []):
        row = session.execute(
            select(note_types.c.note_type_id, note_types.c.user_id).where(
                note_types.c.key == pref["key"]
            )
        ).first()
        if row is None or row[1] is not None:
            continue
        note_type_id = row[0]
        values = {
            "name": pref.get("name"),
            "latex_header": pref.get("latex_header"),
            "latex_footer": pref.get("latex_footer"),
            "latex_svg": pref.get("latex_svg"),
            "allows_multiple_correct": pref.get("allows_multiple_correct"),
            "quick_add": pref.get("quick_add"),
            "hidden": bool(pref.get("hidden", False)),
            "updated_at": prefs_now,
        }
        existing_pref = session.execute(
            select(note_type_prefs.c.user_id).where(
                note_type_prefs.c.user_id == user_id,
                note_type_prefs.c.note_type_id == note_type_id,
            )
        ).first()
        if existing_pref is None:
            session.execute(
                insert(note_type_prefs).values(
                    user_id=user_id,
                    note_type_id=note_type_id,
                    **values,
                )
            )
        else:
            session.execute(
                update(note_type_prefs)
                .where(
                    note_type_prefs.c.user_id == user_id,
                    note_type_prefs.c.note_type_id == note_type_id,
                )
                .values(**values)
            )

    try:
        for data in payload.get("presets", []):
            preset = _preset_from_dict(data)
            session.execute(
                insert(presets).values(**preset_to_values(replace(preset, user_id=user_id)))
            )
            counts["presets"] = counts.get("presets", 0) + 1

        settings_data = payload.get("user_settings")
        if settings_data:
            settings = replace(_settings_from_dict(settings_data), user_id=user_id)
            session.execute(insert(user_settings).values(**settings_to_values(settings)))

        deck_values = _sorted_decks(payload.get("decks", []))
        for data in deck_values:
            session.execute(
                insert(decks).values(
                    deck_id=_uuid(data["deck_id"]),
                    user_id=user_id,
                    parent_deck_id=(
                        _uuid(data["parent_deck_id"])
                        if data.get("parent_deck_id")
                        else None
                    ),
                    name=data["name"],
                    preset_id=_uuid(data["preset_id"]),
                    retention_override=data.get("retention_override"),
                    branch_importance_tenths=_branch_tenths(data),
                    new_per_day=data.get("new_per_day"),
                    reviews_per_day=data.get("reviews_per_day"),
                    position=int(data["position"]),
                    deleted_at=_parse_instant(data.get("deleted_at")),
                    created_at=_parse_instant(data["created_at"]),
                    updated_at=_parse_instant(data["updated_at"]),
                )
            )
            counts["decks"] = counts.get("decks", 0) + 1

        tag_ids: dict[str, UUID] = {}
        for data in payload.get("tags", []):
            tag_id = _uuid(data["tag_id"])
            tag_ids[data["name"]] = tag_id
            session.execute(
                insert(tags).values(
                    tag_id=tag_id,
                    user_id=user_id,
                    name=data["name"],
                    created_at=_parse_instant(data["created_at"]),
                )
            )

        options_by_note: dict[UUID, list[Mapping[str, Any]]] = {}
        for option in payload.get("note_options", []):
            options_by_note.setdefault(_uuid(option["note_id"]), []).append(option)

        for data in payload.get("notes", []):
            source_key = str(data["note_type"])
            mapped_key = key_map.get(source_key)
            if mapped_key is None:
                raise ImportValidationError(
                    f"unknown note type {source_key!r}"
                )
            note_type_id = session.execute(
                select(note_types.c.note_type_id)
                .where(
                    note_types.c.key == mapped_key,
                    or_(
                        note_types.c.user_id == user_id,
                        note_types.c.user_id.is_(None),
                    ),
                )
                .order_by(note_types.c.user_id.is_(None))
                .limit(1)
            ).scalar_one()
            fields = dict(data.get("fields", {}))
            if (
                data["note_type"] == "multiple_choice"
                and "prompt" in fields
                and "front" not in fields
            ):
                # Reconcile an export written before choices became fields.
                fields["front"] = fields.pop("prompt")
                letters: list[str] = []
                for option in sorted(
                    options_by_note.get(_uuid(data["note_id"]), []),
                    key=lambda item: int(item["position"]),
                ):
                    position = int(option["position"])
                    if not 0 <= position <= 7:
                        continue
                    fields.setdefault(
                        f"choice_{position + 1}", str(option["text"])
                    )
                    if option.get("is_correct"):
                        letters.append(chr(ord("a") + position))
                fields.setdefault("correct", ",".join(sorted(set(letters))))
            session.execute(
                insert(notes).values(
                    note_id=_uuid(data["note_id"]),
                    user_id=user_id,
                    note_type_id=note_type_id,
                    deck_id=_uuid(data["deck_id"]),
                    guid=str(data.get("guid") or uuid4().hex),
                    content_hash=str(data.get("content_hash") or ""),
                    revision=int(data.get("revision", 1)),
                    importance=data.get("importance"),
                    fields={
                        "schema_version": 1,
                        "values": fields,
                    },
                    deleted_at=_parse_instant(data.get("deleted_at")),
                    deleted_reason=data.get("deleted_reason"),
                    deletion_batch_id=_uuid_or_none(
                        data.get("deletion_batch_id")
                    ),
                    created_at=_parse_instant(data["created_at"]),
                    updated_at=_parse_instant(data["updated_at"]),
                )
            )
            for tag_name in data.get("tags", []):
                note_tag_id = tag_ids.get(tag_name)
                if note_tag_id is None:
                    raise ImportValidationError(f"unknown tag {tag_name!r}")
                session.execute(
                    insert(note_tags).values(
                        user_id=user_id,
                        note_id=_uuid(data["note_id"]),
                        tag_id=note_tag_id,
                    )
                )
            counts["notes"] = counts.get("notes", 0) + 1

        for data in payload.get("note_options", []):
            session.execute(
                insert(note_options).values(
                    option_id=_uuid(data["option_id"]),
                    user_id=user_id,
                    note_id=_uuid(data["note_id"]),
                    position=int(data["position"]),
                    text=data["text"],
                    is_correct=bool(data["is_correct"]),
                    deleted_at=_parse_instant(data.get("deleted_at")),
                    created_at=_parse_instant(data["created_at"]),
                    updated_at=_parse_instant(data["updated_at"]),
                )
            )

        _sync_restored_field_options(session, user_id, payload)

        for data in payload.get("cards", []):
            card = replace(_card_from_dict(data), user_id=user_id)
            session.execute(insert(cards).values(**card_to_values(card)))
            counts["cards"] = counts.get("cards", 0) + 1

        for data in payload.get("card_definitions", []):
            session.execute(
                insert(card_definitions).values(
                    card_definition_id=_uuid(data["card_definition_id"]),
                    user_id=user_id,
                    note_id=_uuid(data["note_id"]),
                    template_id=_uuid(data["template_id"]),
                    fsrs_card_id=_uuid(data["fsrs_card_id"]),
                    ordinal=int(data["ordinal"]),
                    deleted_at=_parse_instant(data.get("deleted_at")),
                    deleted_reason=data.get("deleted_reason"),
                    deletion_batch_id=_uuid_or_none(
                        data.get("deletion_batch_id")
                    ),
                    created_at=_parse_instant(data["created_at"]),
                    updated_at=_parse_instant(data["updated_at"]),
                )
            )

        for data in payload.get("review_logs", []):
            log = replace(_log_from_dict(data), user_id=user_id)
            session.execute(insert(review_logs).values(**review_log_to_values(log)))
            counts["review_logs"] = counts.get("review_logs", 0) + 1

        for data in payload.get("card_importance", []):
            session.execute(
                insert(card_importance).values(
                    user_id=user_id,
                    card_id=_uuid(data["card_id"]),
                    tier=int(data["tier"]),
                    updated_at=(
                        _parse_instant(data.get("updated_at"))
                        or datetime.now(UTC)
                    ),
                )
            )

        labels = list(payload.get("importance_labels") or [])
        if not labels:
            labels = [
                {
                    "tier": label.tier,
                    "label": label.label,
                    "value_tenths": label.value_tenths,
                }
                for label in DEFAULT_IMPORTANCE_LABELS
            ]
        validated = _validate_importance_labels(labels)
        for data in labels:
            tier = int(data["tier"])
            label = validated[tier]
            session.execute(
                insert(importance_labels).values(
                    user_id=user_id,
                    tier=tier,
                    label=label.label,
                    value_tenths=label.value_tenths,
                    updated_at=(
                        _parse_instant(data.get("updated_at"))
                        or datetime.now(UTC)
                    ),
                )
            )

        for data in payload.get("groups", []):
            session.execute(
                insert(groups).values(
                    group_id=_uuid(data["group_id"]),
                    user_id=user_id,
                    name=data["name"],
                    kind=data["kind"],
                    filter_schema_version=int(data["filter_schema_version"]),
                    filter_json=dict(data["filter_json"]),
                    retention_override=data.get("retention_override"),
                    deleted_at=_parse_instant(data.get("deleted_at")),
                    created_at=_parse_instant(data["created_at"]),
                    updated_at=_parse_instant(data["updated_at"]),
                )
            )
            for card_id in data.get("member_card_ids", []):
                session.execute(
                    insert(group_members).values(
                        user_id=user_id,
                        group_id=_uuid(data["group_id"]),
                        card_id=_uuid(card_id),
                    )
                )

        for data in payload.get("weight_profiles", []):
            profile_id = _uuid(data["profile_id"])
            session.execute(
                insert(weight_profiles).values(
                    profile_id=profile_id,
                    user_id=user_id,
                    name=data["name"],
                    created_at=_parse_instant(data["created_at"]),
                    updated_at=_parse_instant(data["updated_at"]),
                )
            )
            for deck_id, weight in data.get("weights", {}).items():
                session.execute(
                    insert(weight_profile_decks).values(
                        user_id=user_id,
                        profile_id=profile_id,
                        deck_id=_uuid(deck_id),
                        weight_tenths=int(weight),
                    )
                )

        for data in payload.get("sessions", []):
            deleted_at = _parse_instant(data.get("deleted_at"))
            status = data["status"]
            if deleted_at is not None and status == "active":
                # A deleted session must never hold the one-active slot. Older
                # or hand-edited payloads may carry this combination.
                status = "paused"
            session.execute(
                insert(review_sessions).values(
                    session_id=_uuid(data["session_id"]),
                    user_id=user_id,
                    mode=data["mode"],
                    allow_ahead=bool(data["allow_ahead"]),
                    scope_schema_version=int(data["scope_schema_version"]),
                    scope_json=dict(data["scope_json"]),
                    settings_schema_version=int(data["settings_schema_version"]),
                    settings_json=dict(data["settings_json"]),
                    seed=int(data["seed"]),
                    target_count=data.get("target_count"),
                    coverage_json=dict(data["coverage_json"]),
                    queue_as_of=_parse_instant(data["queue_as_of"]),
                    status=status,
                    ended_reason=data.get("ended_reason"),
                    created_at=_parse_instant(data["created_at"]),
                    updated_at=_parse_instant(data["updated_at"]),
                    ended_at=_parse_instant(data.get("ended_at")),
                    deleted_at=deleted_at,
                )
            )
            counts["sessions"] = counts.get("sessions", 0) + 1

        for data in payload.get("session_items", []):
            session.execute(
                insert(review_session_items).values(
                    item_id=_uuid(data["item_id"]),
                    user_id=user_id,
                    session_id=_uuid(data["session_id"]),
                    card_id=_uuid(data["card_id"]),
                    source_kind=data["source_kind"],
                    status=data["status"],
                    log_id=(
                        _uuid(data["log_id"]) if data.get("log_id") else None
                    ),
                    ordinal=int(data["ordinal"]),
                    original_due=_parse_instant(data["original_due"]),
                    study_day=date.fromisoformat(data["study_day"]),
                    created_at=_parse_instant(data["created_at"]),
                    updated_at=_parse_instant(data["updated_at"]),
                    reviewed_at=_parse_instant(data.get("reviewed_at")),
                )
            )
    except IntegrityError as exc:
        raise ImportValidationError("import violates a storage constraint") from exc
    except (KeyError, TypeError, ValueError) as exc:
        raise ImportValidationError(f"invalid import payload: {exc}") from exc

    # The restore path writes tables directly; derive the search projections
    # once inside the same transaction before the caller commits.
    SqlNoteRepository(session).rebuild_search_index(user_id)
    SqlDeckRepository(session).rebuild_paths(user_id)
    SqlTagRepository(session).rebuild_name_folds(user_id)
    SqlNoteTypeRepository(session).rebuild_template_name_folds(user_id)
    if counts.get("review_logs"):
        rebuild_statistics_projections(session, user_id)
    return counts


def _sorted_decks(values: Sequence[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    parents = {
        data["deck_id"]: data.get("parent_deck_id")
        for data in values
    }

    def depth(deck_id: str, seen: set[str] | None = None) -> int:
        visited = set() if seen is None else seen
        if deck_id in visited or len(visited) > 1000:
            return 0
        visited.add(deck_id)
        parent = parents.get(deck_id)
        return 0 if not parent else depth(parent, visited) + 1

    return sorted(values, key=lambda data: depth(data["deck_id"]))


__all__ = ["export_library", "import_library", "FORMAT_VERSION"]
