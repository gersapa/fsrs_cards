"""Content model, note types, priorities, groups, and weight profiles.

Revision ID: 0003_content
Revises: 0002_fsrs_store
Create Date: 2026-10-31

Built-in note types are seeded here with stable IDs so code can reference them
without querying by name. Future custom note types reuse the same tables.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.modules.content.note_types import (
    BUILTIN_NOTE_TYPES,
    NOTE_TYPE_SCHEMA_VERSION,
)

revision: str = "0003_content"
down_revision: str | None = "0002_fsrs_store"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 3


def _timestamp_columns() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "note_types",
        sa.Column("note_type_id", sa.Uuid(), primary_key=True),
        sa.Column("key", sa.String(length=40), nullable=False, unique=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("schema_version >= 1", name="ck_note_types_schema_version"),
    )
    op.create_table(
        "note_type_fields",
        sa.Column(
            "note_type_id",
            sa.Uuid(),
            sa.ForeignKey("note_types.note_type_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("ordinal", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=50), nullable=False),
        sa.Column("field_type", sa.String(length=16), nullable=False),
        sa.Column("required", sa.Boolean(), nullable=False),
        sa.UniqueConstraint(
            "note_type_id",
            "name",
            name="uq_note_type_fields_note_type_id_name",
        ),
        sa.CheckConstraint("ordinal >= 0", name="ck_note_type_fields_ordinal"),
        sa.CheckConstraint(
            "field_type IN ('text', 'options')",
            name="ck_note_type_fields_field_type",
        ),
    )
    op.create_table(
        "card_templates",
        sa.Column("template_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "note_type_id",
            sa.Uuid(),
            sa.ForeignKey("note_types.note_type_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("key", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("render", sa.JSON(), nullable=False),
        sa.UniqueConstraint(
            "note_type_id",
            "key",
            name="uq_card_templates_note_type_id_key",
        ),
        sa.UniqueConstraint(
            "note_type_id",
            "ordinal",
            name="uq_card_templates_note_type_id_ordinal",
        ),
        sa.CheckConstraint("ordinal >= 0", name="ck_card_templates_ordinal"),
    )

    op.create_table(
        "decks",
        sa.Column("deck_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("parent_deck_id", sa.Uuid(), nullable=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("preset_id", sa.Uuid(), nullable=False),
        sa.Column("retention_override", sa.Float(), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamp_columns(),
        sa.ForeignKeyConstraint(
            ["user_id", "parent_deck_id"],
            ["decks.user_id", "decks.deck_id"],
            name="fk_decks_user_id_parent_deck_id_decks",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "preset_id"],
            ["presets.user_id", "presets.preset_id"],
            name="fk_decks_user_id_preset_id_presets",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("user_id", "deck_id", name="uq_decks_user_id_deck_id"),
        sa.CheckConstraint("position >= 0", name="ck_decks_position"),
        sa.CheckConstraint(
            "retention_override IS NULL OR "
            "(retention_override > 0 AND retention_override < 1)",
            name="ck_decks_retention_override",
        ),
    )
    op.create_index(
        "ix_decks_user_id_parent_deck_id",
        "decks",
        ["user_id", "parent_deck_id"],
    )

    op.create_table(
        "notes",
        sa.Column("note_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "note_type_id",
            sa.Uuid(),
            sa.ForeignKey("note_types.note_type_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("deck_id", sa.Uuid(), nullable=False),
        sa.Column("fields", sa.JSON(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamp_columns(),
        sa.ForeignKeyConstraint(
            ["user_id", "deck_id"],
            ["decks.user_id", "decks.deck_id"],
            name="fk_notes_user_id_deck_id_decks",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("user_id", "note_id", name="uq_notes_user_id_note_id"),
    )
    op.create_index(
        "ix_notes_user_id_deck_id_created_at",
        "notes",
        ["user_id", "deck_id", "created_at"],
    )
    op.create_index(
        "ix_notes_user_id_note_type_id",
        "notes",
        ["user_id", "note_type_id"],
    )

    op.create_table(
        "note_options",
        sa.Column("option_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("note_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("text", sa.String(length=2000), nullable=False),
        sa.Column("is_correct", sa.Boolean(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamp_columns(),
        sa.ForeignKeyConstraint(
            ["user_id", "note_id"],
            ["notes.user_id", "notes.note_id"],
            name="fk_note_options_user_id_note_id_notes",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "note_id",
            "position",
            name="uq_note_options_note_id_position",
        ),
        sa.CheckConstraint(
            "position >= 0 AND position <= 7",
            name="ck_note_options_position",
        ),
        sa.CheckConstraint(
            "length(trim(text)) > 0",
            name="ck_note_options_text",
        ),
    )

    op.create_table(
        "card_definitions",
        sa.Column("card_definition_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("note_id", sa.Uuid(), nullable=False),
        sa.Column(
            "template_id",
            sa.Uuid(),
            sa.ForeignKey("card_templates.template_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("fsrs_card_id", sa.Uuid(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamp_columns(),
        sa.ForeignKeyConstraint(
            ["user_id", "note_id"],
            ["notes.user_id", "notes.note_id"],
            name="fk_card_definitions_user_id_note_id_notes",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "fsrs_card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_definitions_user_id_fsrs_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id",
            "fsrs_card_id",
            name="uq_card_definitions_user_id_fsrs_card_id",
        ),
        sa.UniqueConstraint(
            "user_id",
            "note_id",
            "template_id",
            "ordinal",
            name="uq_card_definitions_user_id_note_id_template_id_ordinal",
        ),
        sa.CheckConstraint("ordinal >= 0", name="ck_card_definitions_ordinal"),
    )
    op.create_index(
        "ix_card_definitions_user_id_note_id",
        "card_definitions",
        ["user_id", "note_id"],
    )

    op.create_table(
        "tags",
        sa.Column("tag_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "name", name="uq_tags_user_id_name"),
        sa.UniqueConstraint("user_id", "tag_id", name="uq_tags_user_id_tag_id"),
    )
    op.create_table(
        "note_tags",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("note_id", sa.Uuid(), primary_key=True),
        sa.Column("tag_id", sa.Uuid(), primary_key=True),
        sa.ForeignKeyConstraint(
            ["user_id", "note_id"],
            ["notes.user_id", "notes.note_id"],
            name="fk_note_tags_user_id_note_id_notes",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "tag_id"],
            ["tags.user_id", "tags.tag_id"],
            name="fk_note_tags_user_id_tag_id_tags",
            ondelete="RESTRICT",
        ),
    )

    op.create_table(
        "card_priorities",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("card_id", sa.Uuid(), primary_key=True),
        sa.Column("priority", sa.Integer(), nullable=False),
        *_timestamp_columns(),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_priorities_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "priority >= 1 AND priority <= 5",
            name="ck_card_priorities_priority",
        ),
    )
    op.create_table(
        "priority_labels",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("priority", sa.Integer(), primary_key=True),
        sa.Column("label", sa.String(length=40), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "priority >= 1 AND priority <= 5",
            name="ck_priority_labels_priority",
        ),
        sa.CheckConstraint(
            "length(trim(label)) > 0",
            name="ck_priority_labels_label",
        ),
    )

    op.create_table(
        "groups",
        sa.Column("group_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("filter_schema_version", sa.Integer(), nullable=False),
        sa.Column("filter_json", sa.JSON(), nullable=False),
        sa.Column("retention_override", sa.Float(), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamp_columns(),
        sa.UniqueConstraint("user_id", "group_id", name="uq_groups_user_id_group_id"),
        sa.CheckConstraint("kind IN ('dynamic', 'snapshot')", name="ck_groups_kind"),
        sa.CheckConstraint(
            "filter_schema_version >= 1",
            name="ck_groups_filter_schema_version",
        ),
        sa.CheckConstraint(
            "retention_override IS NULL OR "
            "(retention_override > 0 AND retention_override < 1)",
            name="ck_groups_retention_override",
        ),
    )
    op.create_index("ix_groups_user_id", "groups", ["user_id"])
    op.create_table(
        "group_members",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("group_id", sa.Uuid(), primary_key=True),
        sa.Column("card_id", sa.Uuid(), primary_key=True),
        sa.ForeignKeyConstraint(
            ["user_id", "group_id"],
            ["groups.user_id", "groups.group_id"],
            name="fk_group_members_user_id_group_id_groups",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_group_members_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
    )

    op.create_table(
        "weight_profiles",
        sa.Column("profile_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=100), nullable=False),
        *_timestamp_columns(),
        sa.UniqueConstraint(
            "user_id",
            "name",
            name="uq_weight_profiles_user_id_name",
        ),
        sa.UniqueConstraint(
            "user_id",
            "profile_id",
            name="uq_weight_profiles_user_id_profile_id",
        ),
    )
    op.create_table(
        "weight_profile_decks",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("profile_id", sa.Uuid(), primary_key=True),
        sa.Column("deck_id", sa.Uuid(), primary_key=True),
        sa.Column("weight_tenths", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "profile_id"],
            ["weight_profiles.user_id", "weight_profiles.profile_id"],
            name="fk_weight_profile_decks_user_id_profile_id_weight_profiles",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "deck_id"],
            ["decks.user_id", "decks.deck_id"],
            name="fk_weight_profile_decks_user_id_deck_id_decks",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "weight_tenths >= 0 AND weight_tenths <= 1000",
            name="ck_weight_profile_decks_weight_tenths",
        ),
    )

    _seed_builtin_note_types()
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def _seed_builtin_note_types() -> None:
    now = datetime.now(UTC)
    note_type_table = sa.table(
        "note_types",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("key", sa.String()),
        sa.column("name", sa.String()),
        sa.column("schema_version", sa.Integer()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    field_table = sa.table(
        "note_type_fields",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("ordinal", sa.Integer()),
        sa.column("name", sa.String()),
        sa.column("field_type", sa.String()),
        sa.column("required", sa.Boolean()),
    )
    template_table = sa.table(
        "card_templates",
        sa.column("template_id", sa.Uuid()),
        sa.column("note_type_id", sa.Uuid()),
        sa.column("key", sa.String()),
        sa.column("name", sa.String()),
        sa.column("ordinal", sa.Integer()),
        sa.column("render", sa.JSON()),
    )

    op.bulk_insert(
        note_type_table,
        [
            {
                "note_type_id": note_type.id,
                "key": note_type.key,
                "name": note_type.name,
                "schema_version": NOTE_TYPE_SCHEMA_VERSION,
                "created_at": now,
                "updated_at": now,
            }
            for note_type in BUILTIN_NOTE_TYPES
        ],
    )
    op.bulk_insert(
        field_table,
        [
            {
                "note_type_id": note_type.id,
                "ordinal": ordinal,
                "name": field.name,
                "field_type": field.field_type,
                "required": field.required,
            }
            for note_type in BUILTIN_NOTE_TYPES
            for ordinal, field in enumerate(note_type.fields)
        ],
    )
    op.bulk_insert(
        template_table,
        [
            {
                "template_id": template.id,
                "note_type_id": note_type.id,
                "key": template.key,
                "name": template.name,
                "ordinal": template.ordinal,
                "render": template.render,
            }
            for note_type in BUILTIN_NOTE_TYPES
            for template in note_type.templates
        ],
    )


def downgrade() -> None:
    for table in (
        "weight_profile_decks",
        "weight_profiles",
        "group_members",
        "groups",
        "priority_labels",
        "card_priorities",
        "note_tags",
        "tags",
        "card_definitions",
        "note_options",
        "notes",
        "decks",
        "card_templates",
        "note_type_fields",
        "note_types",
    ):
        op.drop_table(table)
    op.execute(sa.text("UPDATE library_meta SET schema_version = 2"))
