"""Row/domain mapping for content tables."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import CardId, UserId

from fsrs_cards_api.modules.content.models import (
    CardDefinition,
    CardTemplate,
    Deck,
    Group,
    ImportanceLabel,
    Note,
    NoteOption,
    NoteType,
    NoteTypeField,
    WeightProfile,
)

Row = Mapping[Any, Any]
FIELDS_SCHEMA_VERSION = 1


def deck_to_values(deck: Deck) -> dict[str, Any]:
    return {
        "deck_id": deck.id,
        "user_id": deck.user_id,
        "parent_deck_id": deck.parent_id,
        "name": deck.name,
        "preset_id": deck.preset_id,
        "retention_override": deck.retention_override,
        "branch_importance_tenths": deck.branch_importance_tenths,
        "default_importance_tier": deck.default_importance_tier,
        "new_per_day": deck.new_per_day,
        "reviews_per_day": deck.reviews_per_day,
        "position": deck.position,
        "deleted_at": deck.deleted_at,
        "created_at": deck.created_at,
        "updated_at": deck.updated_at,
    }


def deck_from_row(row: Row) -> Deck:
    return Deck(
        id=row["deck_id"],
        user_id=UserId(row["user_id"]),
        parent_id=row["parent_deck_id"],
        name=row["name"],
        preset_id=row["preset_id"],
        retention_override=row["retention_override"],
        branch_importance_tenths=int(row["branch_importance_tenths"]),
        default_importance_tier=row["default_importance_tier"],
        new_per_day=row["new_per_day"],
        reviews_per_day=row["reviews_per_day"],
        position=row["position"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        deleted_at=row["deleted_at"],
    )


def fields_envelope(values: Mapping[str, str]) -> dict[str, Any]:
    return {"schema_version": FIELDS_SCHEMA_VERSION, "values": dict(values)}


def fields_values(column: Mapping[str, Any] | None) -> dict[str, str]:
    if not column:
        return {}
    raw = column.get("values", {})
    if not isinstance(raw, Mapping):
        return {}
    return {str(key): str(value) for key, value in raw.items()}


def note_to_values(note: Note) -> dict[str, Any]:
    return {
        "note_id": note.id,
        "user_id": note.user_id,
        "note_type_id": note.note_type_id,
        "deck_id": note.deck_id,
        "guid": note.guid,
        "content_hash": note.content_hash,
        "revision": note.revision,
        "fields": fields_envelope(note.fields),
        "importance": note.importance,
        "deleted_at": note.deleted_at,
        "deleted_reason": note.deleted_reason,
        "deletion_batch_id": note.deletion_batch_id,
        "created_at": note.created_at,
        "updated_at": note.updated_at,
    }


def note_from_row(row: Row, note_type_key: str) -> Note:
    return Note(
        id=row["note_id"],
        guid=str(row["guid"]),
        user_id=UserId(row["user_id"]),
        note_type_id=row["note_type_id"],
        note_type_key=note_type_key,
        deck_id=row["deck_id"],
        fields=fields_values(row["fields"]),
        content_hash=str(row["content_hash"]),
        revision=int(row["revision"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        deleted_at=row["deleted_at"],
        deleted_reason=row["deleted_reason"],
        deletion_batch_id=row["deletion_batch_id"],
        importance=row["importance"],
    )


def option_to_values(option: NoteOption) -> dict[str, Any]:
    return {
        "option_id": option.id,
        "user_id": option.user_id,
        "note_id": option.note_id,
        "position": option.position,
        "text": option.text,
        "is_correct": option.is_correct,
        "deleted_at": option.deleted_at,
        "created_at": option.created_at,
        "updated_at": option.updated_at,
    }


def option_from_row(row: Row) -> NoteOption:
    return NoteOption(
        id=row["option_id"],
        user_id=UserId(row["user_id"]),
        note_id=row["note_id"],
        position=row["position"],
        text=row["text"],
        is_correct=row["is_correct"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        deleted_at=row["deleted_at"],
    )


def card_definition_to_values(definition: CardDefinition) -> dict[str, Any]:
    return {
        "card_definition_id": definition.id,
        "user_id": definition.user_id,
        "note_id": definition.note_id,
        "template_id": definition.template_id,
        "fsrs_card_id": definition.fsrs_card_id,
        "ordinal": definition.ordinal,
        "deleted_at": definition.deleted_at,
        "deleted_reason": definition.deleted_reason,
        "deletion_batch_id": definition.deletion_batch_id,
        "created_at": definition.created_at,
        "updated_at": definition.updated_at,
    }


def card_definition_from_row(row: Row, template_key: str) -> CardDefinition:
    return CardDefinition(
        id=row["card_definition_id"],
        user_id=UserId(row["user_id"]),
        note_id=row["note_id"],
        template_id=row["template_id"],
        template_key=template_key,
        fsrs_card_id=CardId(row["fsrs_card_id"]),
        ordinal=row["ordinal"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        deleted_at=row["deleted_at"],
        deleted_reason=row["deleted_reason"],
        deletion_batch_id=row["deletion_batch_id"],
    )


def group_to_values(group: Group) -> dict[str, Any]:
    return {
        "group_id": group.id,
        "user_id": group.user_id,
        "name": group.name,
        "kind": group.kind,
        "filter_schema_version": group.filter_schema_version,
        "filter_json": dict(group.filter_json),
        "retention_override": group.retention_override,
        "deleted_at": group.deleted_at,
        "created_at": group.created_at,
        "updated_at": group.updated_at,
    }


def group_from_row(row: Row, member_card_ids: Sequence[CardId] = ()) -> Group:
    return Group(
        id=row["group_id"],
        user_id=UserId(row["user_id"]),
        name=row["name"],
        kind=row["kind"],
        filter_schema_version=row["filter_schema_version"],
        filter_json=row["filter_json"],
        retention_override=row["retention_override"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        deleted_at=row["deleted_at"],
        member_card_ids=tuple(member_card_ids),
    )


def weight_profile_to_values(profile: WeightProfile) -> dict[str, Any]:
    return {
        "profile_id": profile.id,
        "user_id": profile.user_id,
        "name": profile.name,
        "created_at": profile.created_at,
        "updated_at": profile.updated_at,
    }


def weight_profile_from_row(row: Row, weights: Mapping[UUID, int]) -> WeightProfile:
    return WeightProfile(
        id=row["profile_id"],
        user_id=UserId(row["user_id"]),
        name=row["name"],
        weights=dict(weights),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def importance_label_from_row(row: Row) -> ImportanceLabel:
    return ImportanceLabel(
        tier=int(row["tier"]),
        label=str(row["label"]),
        value_tenths=int(row["value_tenths"]),
    )


def note_type_from_rows(
    row: Row,
    fields: Sequence[Row],
    templates: Sequence[Row],
) -> NoteType:
    return NoteType(
        id=row["note_type_id"],
        user_id=UserId(row["user_id"]) if row["user_id"] is not None else None,
        key=row["key"],
        name=row["name"],
        schema_version=row["schema_version"],
        latex_header=row["latex_header"],
        latex_footer=row["latex_footer"],
        latex_svg=bool(row["latex_svg"]),
        sort_field_ordinal=int(row["sort_field_ordinal"]),
        allows_multiple_correct=bool(row["allows_multiple_correct"]),
        quick_add=bool(row["quick_add"]),
        fields=tuple(
            NoteTypeField(
                name=field["name"],
                field_type=field["field_type"],
                required=field["required"],
                ordinal=field["ordinal"],
                description=field["description"],
                font_name=field["font_name"],
                font_size=field["font_size"],
                html_editor=bool(field["html_editor"]),
                rtl=bool(field["rtl"]),
                collapsed=bool(field["collapsed"]),
                exclude_from_search=bool(field["exclude_from_search"]),
            )
            for field in fields
        ),
        templates=tuple(
            CardTemplate(
                id=template["template_id"],
                key=template["key"],
                name=template["name"],
                ordinal=template["ordinal"],
                render=template["render"],
            )
            for template in templates
        ),
    )
