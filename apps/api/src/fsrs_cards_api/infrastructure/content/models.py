"""Content, priority, group, and weight-profile tables.

Built-in note types are seeded by migration ``0003_content``; see
``modules/content/note_types.py`` for the code definitions.
"""

from __future__ import annotations

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    SmallInteger,
    String,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (  # noqa: F401
    cards,
    presets,
    review_logs,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.types import StudyDayInt, UuidBlob

note_types = Table(
    "note_types",
    metadata,
    Column("note_type_id", Uuid(as_uuid=True), primary_key=True),
    # NULL marks a shared built-in; set for user-created (custom) note types.
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        nullable=True,
    ),
    Column("key", String(40), nullable=False, unique=True),
    Column("name", String(100), nullable=False),
    Column("schema_version", Integer, nullable=False),
    Column("latex_header", Text, nullable=True),
    Column("latex_footer", Text, nullable=True),
    Column("latex_svg", Boolean, nullable=False, server_default="0"),
    Column("sort_field_ordinal", Integer, nullable=False, server_default="0"),
    Column("allows_multiple_correct", Boolean, nullable=False, server_default="0"),
    Column("quick_add", Boolean, nullable=False, server_default="0"),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    CheckConstraint("schema_version >= 1", name="ck_note_types_schema_version"),
)

# Built-in note types are shared rows, so per-user renames and LaTeX options
# live here. A hidden row removes the note type from that user's list.
note_type_prefs = Table(
    "note_type_user_prefs",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "note_type_id",
        Uuid(as_uuid=True),
        ForeignKey("note_types.note_type_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("name", String(100), nullable=True),
    Column("latex_header", Text, nullable=True),
    Column("latex_footer", Text, nullable=True),
    Column("latex_svg", Boolean, nullable=True),
    Column("allows_multiple_correct", Boolean, nullable=True),
    Column("quick_add", Boolean, nullable=True),
    Column("hidden", Boolean, nullable=False, server_default="0"),
    Column("updated_at", UtcDateTime(), nullable=False),
)

note_type_fields = Table(
    "note_type_fields",
    metadata,
    Column(
        "note_type_id",
        Uuid(as_uuid=True),
        ForeignKey("note_types.note_type_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("ordinal", Integer, primary_key=True),
    Column("name", String(50), nullable=False),
    Column("field_type", String(16), nullable=False),
    Column("required", Boolean, nullable=False),
    Column("description", Text, nullable=True),
    Column("font_name", String(100), nullable=True),
    Column("font_size", Integer, nullable=True),
    Column("html_editor", Boolean, nullable=False, server_default="0"),
    Column("rtl", Boolean, nullable=False, server_default="0"),
    Column("collapsed", Boolean, nullable=False, server_default="0"),
    Column("exclude_from_search", Boolean, nullable=False, server_default="0"),
    UniqueConstraint("note_type_id", "name", name="uq_note_type_fields_note_type_id_name"),
    CheckConstraint("ordinal >= 0", name="ck_note_type_fields_ordinal"),
    CheckConstraint(
        "field_type IN ('text', 'options')",
        name="ck_note_type_fields_field_type",
    ),
)

card_templates = Table(
    "card_templates",
    metadata,
    Column("template_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "note_type_id",
        Uuid(as_uuid=True),
        ForeignKey("note_types.note_type_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("key", String(50), nullable=False),
    Column("name", String(100), nullable=False),
    Column("name_fold", String(300), nullable=False, server_default=""),
    Column("ordinal", Integer, nullable=False),
    Column("render", JSON, nullable=False),
    Column("deleted_at", UtcDateTime(), nullable=True),
    UniqueConstraint(
        "note_type_id",
        "key",
        name="uq_card_templates_note_type_id_key",
    ),
    UniqueConstraint(
        "note_type_id",
        "ordinal",
        name="uq_card_templates_note_type_id_ordinal",
    ),
    CheckConstraint("ordinal >= 0", name="ck_card_templates_ordinal"),
)

decks = Table(
    "decks",
    metadata,
    Column("deck_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("parent_deck_id", Uuid(as_uuid=True), nullable=True),
    Column("name", String(100), nullable=False),
    Column("path_text", Text, nullable=False, server_default=""),
    Column("path_fold", Text, nullable=False, server_default=""),
    Column("preset_id", Uuid(as_uuid=True), nullable=False),
    Column("retention_override", Float, nullable=True),
    Column(
        "branch_importance_tenths",
        Integer,
        nullable=False,
        server_default="50",
    ),
    Column("new_per_day", Integer, nullable=True),
    Column("reviews_per_day", Integer, nullable=True),
    Column("position", Integer, nullable=False),
    Column("deleted_at", UtcDateTime(), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "parent_deck_id"],
        ["decks.user_id", "decks.deck_id"],
        name="fk_decks_user_id_parent_deck_id_decks",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "preset_id"],
        ["presets.user_id", "presets.preset_id"],
        name="fk_decks_user_id_preset_id_presets",
        ondelete="RESTRICT",
    ),
    UniqueConstraint("user_id", "deck_id", name="uq_decks_user_id_deck_id"),
    CheckConstraint("position >= 0", name="ck_decks_position"),
    CheckConstraint(
        "retention_override IS NULL OR "
        "(retention_override > 0 AND retention_override < 1)",
        name="ck_decks_retention_override",
    ),
    CheckConstraint(
        "branch_importance_tenths >= 10 AND branch_importance_tenths <= 99",
        name="ck_decks_branch_importance_tenths",
    ),
)

Index("ix_decks_user_id_parent_deck_id", decks.c.user_id, decks.c.parent_deck_id)

# Ephemeral per-deck caps for one stored study day. Rows are ignored once the
# study day advances and are intentionally excluded from library archives.
deck_daily_limits_today = Table(
    "deck_daily_limits_today",
    metadata,
    Column("user_id", Uuid(as_uuid=True), primary_key=True),
    Column("deck_id", Uuid(as_uuid=True), primary_key=True),
    Column("study_day", StudyDayInt(), primary_key=True),
    Column("new_per_day", Integer, nullable=True),
    Column("reviews_per_day", Integer, nullable=True),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id"],
        ["users.user_id"],
        name="fk_deck_daily_limits_today_user_id_users",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "deck_id"],
        ["decks.user_id", "decks.deck_id"],
        name="fk_deck_daily_limits_today_user_id_deck_id_decks",
        ondelete="CASCADE",
    ),
    CheckConstraint(
        "new_per_day IS NULL OR new_per_day >= 0",
        name="ck_deck_daily_limits_today_new_per_day",
    ),
    CheckConstraint(
        "reviews_per_day IS NULL OR reviews_per_day >= 0",
        name="ck_deck_daily_limits_today_reviews_per_day",
    ),
    CheckConstraint(
        "new_per_day IS NOT NULL OR reviews_per_day IS NOT NULL",
        name="ck_deck_daily_limits_today_not_empty",
    ),
)

Index(
    "ix_deck_daily_limits_today_user_id_study_day",
    deck_daily_limits_today.c.user_id,
    deck_daily_limits_today.c.study_day,
)

notes = Table(
    "notes",
    metadata,
    Column("note_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column(
        "note_type_id",
        Uuid(as_uuid=True),
        ForeignKey("note_types.note_type_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("deck_id", Uuid(as_uuid=True), nullable=False),
    # Stable external identity for repeatable imports and future sync.
    Column("guid", String(64), nullable=False),
    # Canonical SHA-256 of the master-controlled content (fields + tags).
    Column("content_hash", String(64), nullable=False),
    # Incremented whenever the master-controlled content changes.
    Column("revision", Integer, nullable=False, server_default="1"),
    # Explicit note importance tier (1-3); NULL falls back to the global c tier.
    Column("importance", SmallInteger, nullable=True),
    # {"schema_version": 1, "values": {...}}
    Column("fields", JSON, nullable=False),
    # Derived search projections; see modules/content/search_projection.py.
    Column("search_text_raw", Text, nullable=False, server_default=""),
    Column("search_text_fold", Text, nullable=False, server_default=""),
    Column("has_searchable_fields", Boolean, nullable=False, server_default="0"),
    Column("sort_text", Text, nullable=False, server_default=""),
    Column("answer_text", Text, nullable=False, server_default=""),
    Column("tags_text", Text, nullable=False, server_default=""),
    Column("deleted_at", UtcDateTime(), nullable=True),
    Column("deleted_reason", String(16), nullable=True),
    Column("deletion_batch_id", Uuid(as_uuid=True), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "deck_id"],
        ["decks.user_id", "decks.deck_id"],
        name="fk_notes_user_id_deck_id_decks",
        ondelete="RESTRICT",
    ),
    UniqueConstraint("user_id", "note_id", name="uq_notes_user_id_note_id"),
    UniqueConstraint("user_id", "guid", name="uq_notes_user_id_guid"),
    CheckConstraint(
        "importance IS NULL OR (importance >= 1 AND importance <= 3)",
        name="ck_notes_importance",
    ),
)

Index(
    "ix_notes_user_id_deck_id_created_at",
    notes.c.user_id,
    notes.c.deck_id,
    notes.c.created_at,
)
Index("ix_notes_user_id_note_type_id", notes.c.user_id, notes.c.note_type_id)
Index("ix_notes_user_id_deleted_at", notes.c.user_id, notes.c.deleted_at)

note_search_fields = Table(
    "note_search_fields",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("note_id", Uuid(as_uuid=True), primary_key=True),
    Column("ordinal", Integer, primary_key=True),
    Column("field_name", String(50), nullable=False),
    Column("field_name_fold", String(150), nullable=False),
    Column("field_text", Text, nullable=False),
    Column("field_fold", Text, nullable=False),
    Column("searchable", Boolean, nullable=False, server_default="0"),
    ForeignKeyConstraint(
        ["user_id", "note_id"],
        ["notes.user_id", "notes.note_id"],
        name="fk_note_search_fields_user_id_note_id_notes",
        ondelete="CASCADE",
    ),
    CheckConstraint("ordinal >= 0", name="ck_note_search_fields_ordinal"),
)

Index(
    "ix_note_search_fields_user_id_field_name_fold",
    note_search_fields.c.user_id,
    note_search_fields.c.field_name_fold,
)

browser_cards = Table(
    "browser_cards",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    Column("card_definition_id", Uuid(as_uuid=True), nullable=False),
    Column("note_id", Uuid(as_uuid=True), nullable=False),
    Column("note_type_id", Uuid(as_uuid=True), nullable=False),
    Column("deck_id", Uuid(as_uuid=True), nullable=False),
    Column("template_key", String(50), nullable=False),
    Column("template_name", String(100), nullable=False),
    Column("template_name_fold", String(300), nullable=False),
    Column("definition_ordinal", Integer, nullable=False),
    Column("fields", JSON, nullable=False),
    Column("tags", JSON, nullable=False),
    Column("search_text_raw", Text, nullable=False),
    Column("search_text_fold", Text, nullable=False),
    Column("has_searchable_fields", Boolean, nullable=False),
    Column("sort_text", Text, nullable=False),
    Column("answer_text", Text, nullable=False),
    Column("tags_text", Text, nullable=False),
    Column("sort_prefix", String(200), nullable=False),
    Column("answer_prefix", String(200), nullable=False),
    Column("tags_prefix", String(200), nullable=False),
    Column("state", Integer, nullable=False),
    Column("due", UtcDateTime(), nullable=False),
    Column("reps", Integer, nullable=False),
    Column("lapses", Integer, nullable=False),
    Column("stability", Float, nullable=True),
    Column("difficulty", Float, nullable=True),
    Column("last_review", UtcDateTime(), nullable=True),
    Column("note_type_name", String(100), nullable=False, server_default=""),
    Column(
        "note_type_name_fold",
        String(300),
        nullable=False,
        server_default="",
    ),
    Column("retention", Float, nullable=False, server_default="0.9"),
    Column("interval_days", Float, nullable=True),
    Column("first_review", UtcDateTime(), nullable=True),
    Column("first_review_day", Date, nullable=True),
    Column("last_review_day", Date, nullable=True),
    Column("review_count", Integer, nullable=False, server_default="0"),
    Column("duration_total_ms", Integer, nullable=False, server_default="0"),
    Column("duration_count", Integer, nullable=False, server_default="0"),
    Column("importance_avg", Float, nullable=False, server_default="2"),
    Column("importance_breakdown", JSON, nullable=False, server_default="[]"),
    Column("postponed_count", Integer, nullable=False, server_default="0"),
    Column("importance_tier", Integer, nullable=False, server_default="3"),
    Column(
        "importance_source",
        String(8),
        nullable=False,
        server_default="default",
    ),
    # Legacy-migration shims: old migrations rebuild this projection while the
    # database still has the pre-0057 priority schema. These columns are not
    # part of the head schema and new code uses importance_* only.
    Column("priority_avg", Float, nullable=True),
    Column("priority_breakdown", JSON, nullable=True),
    Column("priority", Integer, nullable=True),
    Column("flag", Integer, nullable=False),
    Column("suspended", Boolean, nullable=False),
    Column("burial_until", String(10), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    CheckConstraint("definition_ordinal >= 0", name="ck_browser_cards_ordinal"),
    CheckConstraint(
        "importance_tier >= 1 AND importance_tier <= 3",
        name="ck_browser_cards_importance_tier",
    ),
    CheckConstraint(
        "importance_source IN ('card', 'note', 'default')",
        name="ck_browser_cards_importance_source",
    ),
)

Index("ix_browser_cards_user_id_sort_prefix", browser_cards.c.user_id, browser_cards.c.sort_prefix)
Index("ix_browser_cards_user_id_answer_prefix", browser_cards.c.user_id, browser_cards.c.answer_prefix)
Index("ix_browser_cards_user_id_tags_prefix", browser_cards.c.user_id, browser_cards.c.tags_prefix)
Index("ix_browser_cards_user_id_template_name_fold", browser_cards.c.user_id, browser_cards.c.template_name_fold)
Index("ix_browser_cards_user_id_note_id", browser_cards.c.user_id, browser_cards.c.note_id)
Index("ix_browser_cards_user_id_deck_id", browser_cards.c.user_id, browser_cards.c.deck_id)
Index("ix_browser_cards_user_id_note_type_id", browser_cards.c.user_id, browser_cards.c.note_type_id)
Index("ix_browser_cards_user_id_state", browser_cards.c.user_id, browser_cards.c.state)
Index("ix_browser_cards_user_id_due", browser_cards.c.user_id, browser_cards.c.due)
Index("ix_browser_cards_user_id_created_at", browser_cards.c.user_id, browser_cards.c.created_at)
Index("ix_browser_cards_user_id_updated_at", browser_cards.c.user_id, browser_cards.c.updated_at)

# Append-only record of explicit reschedules. The browser projection keeps the
# per-card postponed count, while this table preserves the due-date history and
# the direction of each move for future analysis.
card_schedule_changes = Table(
    "card_schedule_changes",
    metadata,
    Column("event_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("card_id", Uuid(as_uuid=True), nullable=False),
    Column("kind", String(16), nullable=False),
    Column("old_due", UtcDateTime(), nullable=False),
    Column("new_due", UtcDateTime(), nullable=False),
    Column("days", Integer, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_schedule_changes_user_id_card_id_cards",
        ondelete="RESTRICT",
    ),
    UniqueConstraint(
        "user_id",
        "event_id",
        name="uq_card_schedule_changes_user_id_event_id",
    ),
    CheckConstraint(
        "kind in ('postponed', 'advanced')",
        name="ck_card_schedule_changes_kind",
    ),
    CheckConstraint("days >= 0", name="ck_card_schedule_changes_days"),
)

Index(
    "ix_card_schedule_changes_user_id_card_id",
    card_schedule_changes.c.user_id,
    card_schedule_changes.c.card_id,
)
Index(
    "ix_card_schedule_changes_user_id_created_at",
    card_schedule_changes.c.user_id,
    card_schedule_changes.c.created_at,
)

note_options = Table(
    "note_options",
    metadata,
    Column("option_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("note_id", Uuid(as_uuid=True), nullable=False),
    Column("position", Integer, nullable=False),
    Column("text", String(2000), nullable=False),
    Column("is_correct", Boolean, nullable=False),
    Column("deleted_at", UtcDateTime(), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "note_id"],
        ["notes.user_id", "notes.note_id"],
        name="fk_note_options_user_id_note_id_notes",
        ondelete="RESTRICT",
    ),
    UniqueConstraint("note_id", "position", name="uq_note_options_note_id_position"),
    CheckConstraint("position >= 0 AND position <= 11", name="ck_note_options_position"),
    CheckConstraint("length(trim(text)) > 0", name="ck_note_options_text"),
)

card_definitions = Table(
    "card_definitions",
    metadata,
    Column("card_definition_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("note_id", Uuid(as_uuid=True), nullable=False),
    Column(
        "template_id",
        Uuid(as_uuid=True),
        ForeignKey("card_templates.template_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("fsrs_card_id", Uuid(as_uuid=True), nullable=False),
    # 0 unless the note type generates several cards per template (cloze).
    Column("ordinal", Integer, nullable=False),
    Column("deleted_at", UtcDateTime(), nullable=True),
    Column("deleted_reason", String(16), nullable=True),
    Column("deletion_batch_id", Uuid(as_uuid=True), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "note_id"],
        ["notes.user_id", "notes.note_id"],
        name="fk_card_definitions_user_id_note_id_notes",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "fsrs_card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_definitions_user_id_fsrs_card_id_cards",
        ondelete="RESTRICT",
    ),
    UniqueConstraint(
        "user_id",
        "fsrs_card_id",
        name="uq_card_definitions_user_id_fsrs_card_id",
    ),
    CheckConstraint("ordinal >= 0", name="ck_card_definitions_ordinal"),
)

# Only active bindings are unique per note/template/ordinal. A note-type
# conversion soft-deletes the old binding and creates a new card for the same
# key, so a full constraint would reject changing a note back to a type it has
# used before (and restoring a deleted card would collide the same way).
Index(
    "uq_card_definitions_user_id_note_id_template_id_ordinal",
    card_definitions.c.user_id,
    card_definitions.c.note_id,
    card_definitions.c.template_id,
    card_definitions.c.ordinal,
    unique=True,
    sqlite_where=text("deleted_at IS NULL"),
    postgresql_where=text("deleted_at IS NULL"),
)

Index(
    "ix_card_definitions_user_id_note_id",
    card_definitions.c.user_id,
    card_definitions.c.note_id,
)
Index(
    "ix_card_definitions_user_id_deleted_at",
    card_definitions.c.user_id,
    card_definitions.c.deleted_at,
)

tags = Table(
    "tags",
    metadata,
    Column("tag_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("name", String(512), nullable=False),
    Column("name_fold", Text, nullable=False, server_default=""),
    Column("created_at", UtcDateTime(), nullable=False),
    UniqueConstraint("user_id", "name", name="uq_tags_user_id_name"),
    UniqueConstraint("user_id", "tag_id", name="uq_tags_user_id_tag_id"),
)

note_tags = Table(
    "note_tags",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("note_id", Uuid(as_uuid=True), primary_key=True),
    Column("tag_id", Uuid(as_uuid=True), primary_key=True),
    ForeignKeyConstraint(
        ["user_id", "note_id"],
        ["notes.user_id", "notes.note_id"],
        name="fk_note_tags_user_id_note_id_notes",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "tag_id"],
        ["tags.user_id", "tags.tag_id"],
        name="fk_note_tags_user_id_tag_id_tags",
        ondelete="RESTRICT",
    ),
)

card_importance = Table(
    "card_importance",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    Column("tier", Integer, nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_importance_user_id_card_id_cards",
        ondelete="RESTRICT",
    ),
    CheckConstraint("tier >= 1 AND tier <= 3", name="ck_card_importance_tier"),
)

importance_labels = Table(
    "importance_labels",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("tier", Integer, primary_key=True),
    Column("label", String(40), nullable=False),
    Column("value_tenths", Integer, nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    CheckConstraint(
        "tier >= 1 AND tier <= 3",
        name="ck_importance_labels_tier",
    ),
    CheckConstraint(
        "value_tenths >= 1 AND value_tenths <= 99",
        name="ck_importance_labels_value_tenths",
    ),
    CheckConstraint(
        "length(trim(label)) > 0",
        name="ck_importance_labels_label",
    ),
)

# Deprecated compatibility tables. Old migrations call the current browser
# index while the database still has the legacy priority schema, and the
# browser/persistence modules still import these names. They are not part of the
# migrated schema at head; the owning workstreams remove them once their callers
# use ``card_importance``/``importance_labels``.
card_priorities = Table(
    "card_priorities",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    Column("priority", Integer, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_priorities_user_id_card_id_cards",
        ondelete="RESTRICT",
    ),
    CheckConstraint(
        "priority >= 1 AND priority <= 5",
        name="ck_card_priorities_priority",
    ),
)

priority_labels = Table(
    "priority_labels",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("priority", Integer, primary_key=True),
    Column("label", String(40), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    CheckConstraint(
        "priority >= 1 AND priority <= 5",
        name="ck_priority_labels_priority",
    ),
    CheckConstraint(
        "length(trim(label)) > 0",
        name="ck_priority_labels_label",
    ),
)

groups = Table(
    "groups",
    metadata,
    Column("group_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("name", String(100), nullable=False),
    Column("kind", String(16), nullable=False),
    Column("filter_schema_version", Integer, nullable=False),
    Column("filter_json", JSON, nullable=False),
    Column("retention_override", Float, nullable=True),
    Column("deleted_at", UtcDateTime(), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    UniqueConstraint("user_id", "group_id", name="uq_groups_user_id_group_id"),
    CheckConstraint("kind IN ('dynamic', 'snapshot')", name="ck_groups_kind"),
    CheckConstraint(
        "filter_schema_version >= 1",
        name="ck_groups_filter_schema_version",
    ),
    CheckConstraint(
        "retention_override IS NULL OR "
        "(retention_override > 0 AND retention_override < 1)",
        name="ck_groups_retention_override",
    ),
)

Index("ix_groups_user_id", groups.c.user_id)

group_members = Table(
    "group_members",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("group_id", Uuid(as_uuid=True), primary_key=True),
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    ForeignKeyConstraint(
        ["user_id", "group_id"],
        ["groups.user_id", "groups.group_id"],
        name="fk_group_members_user_id_group_id_groups",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_group_members_user_id_card_id_cards",
        ondelete="RESTRICT",
    ),
)

weight_profiles = Table(
    "weight_profiles",
    metadata,
    Column("profile_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("name", String(100), nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    UniqueConstraint("user_id", "name", name="uq_weight_profiles_user_id_name"),
    UniqueConstraint(
        "user_id",
        "profile_id",
        name="uq_weight_profiles_user_id_profile_id",
    ),
)

weight_profile_decks = Table(
    "weight_profile_decks",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("profile_id", Uuid(as_uuid=True), primary_key=True),
    Column("deck_id", Uuid(as_uuid=True), primary_key=True),
    Column("weight_tenths", Integer, nullable=False),
    ForeignKeyConstraint(
        ["user_id", "profile_id"],
        ["weight_profiles.user_id", "weight_profiles.profile_id"],
        name="fk_weight_profile_decks_user_id_profile_id_weight_profiles",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "deck_id"],
        ["decks.user_id", "decks.deck_id"],
        name="fk_weight_profile_decks_user_id_deck_id_decks",
        ondelete="RESTRICT",
    ),
    CheckConstraint(
        "weight_tenths >= 0 AND weight_tenths <= 1000",
        name="ck_weight_profile_decks_weight_tenths",
    ),
)

preset_optimizations = Table(
    "preset_optimizations",
    metadata,
    Column("optimization_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("preset_id", Uuid(as_uuid=True), nullable=False),
    Column("preset_version_before", Integer, nullable=False),
    Column("preset_version_after", Integer, nullable=False),
    Column("review_count", Integer, nullable=False),
    Column("card_count", Integer, nullable=False),
    Column("duration_ms", Integer, nullable=False),
    Column("parameters", JSON, nullable=False),
    Column("previous_parameters", JSON, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "preset_id"],
        ["presets.user_id", "presets.preset_id"],
        name="fk_preset_optimizations_user_id_preset_id_presets",
        ondelete="CASCADE",
    ),
    UniqueConstraint(
        "user_id",
        "optimization_id",
        name="uq_preset_optimizations_user_id_optimization_id",
    ),
    CheckConstraint(
        "review_count >= 0 AND card_count >= 0 AND duration_ms >= 0",
        name="ck_preset_optimizations_counts",
    ),
    CheckConstraint(
        "preset_version_before >= 0 AND preset_version_after >= 0",
        name="ck_preset_optimizations_versions",
    ),
)

Index(
    "ix_preset_optimizations_user_id_preset_id_created_at",
    preset_optimizations.c.user_id,
    preset_optimizations.c.preset_id,
    preset_optimizations.c.created_at,
)

preset_options = Table(
    "preset_options",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("preset_id", Uuid(as_uuid=True), primary_key=True),
    Column("version", Integer, nullable=False),
    Column("leech_threshold", Integer, nullable=False),
    Column("leech_action", String(16), nullable=False),
    Column("max_answer_seconds", Integer, nullable=False),
    Column("show_timer", Boolean, nullable=False),
    Column("stop_timer_on_answer", Boolean, nullable=False),
    Column("auto_advance_question_seconds", Float, nullable=False),
    Column("auto_advance_answer_seconds", Float, nullable=False),
    Column("auto_advance_question_action", String(24), nullable=False),
    Column("auto_advance_answer_action", String(24), nullable=False),
    Column("new_gather_order", String(32), nullable=False),
    Column("new_sort_order", String(32), nullable=False),
    Column("new_review_order", String(16), nullable=False),
    Column("interday_order", String(16), nullable=False),
    Column("review_sort_order", String(32), nullable=False),
    Column(
        "bury_new_siblings",
        Boolean,
        nullable=False,
        server_default="0",
    ),
    Column(
        "bury_review_siblings",
        Boolean,
        nullable=False,
        server_default="0",
    ),
    Column(
        "bury_interday_learning_siblings",
        Boolean,
        nullable=False,
        server_default="0",
    ),
    Column(
        "new_cards_ignore_review_limit",
        Boolean,
        nullable=False,
        server_default="1",
    ),
    Column(
        "limits_start_from_top",
        Boolean,
        nullable=False,
        server_default="0",
    ),
    Column(
        "reschedule_on_change",
        Boolean,
        nullable=False,
        server_default="0",
    ),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "preset_id"],
        ["presets.user_id", "presets.preset_id"],
        name="fk_preset_options_user_id_preset_id_presets",
        ondelete="CASCADE",
    ),
    CheckConstraint("version >= 0", name="ck_preset_options_version"),
    CheckConstraint(
        "leech_threshold >= 0 AND leech_threshold <= 100",
        name="ck_preset_options_leech_threshold",
    ),
    CheckConstraint(
        "leech_action IN ('tag', 'suspend')",
        name="ck_preset_options_leech_action",
    ),
    CheckConstraint(
        "max_answer_seconds >= 0",
        name="ck_preset_options_max_answer_seconds",
    ),
    CheckConstraint(
        "auto_advance_question_seconds >= 0 AND auto_advance_answer_seconds >= 0",
        name="ck_preset_options_auto_advance",
    ),
)

card_suspensions = Table(
    "card_suspensions",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    Column("suspended_at", UtcDateTime(), nullable=False),
    Column("reason", String(32), nullable=False),
    Column("note", String(500), nullable=True),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_suspensions_user_id_card_id_cards",
        ondelete="CASCADE",
    ),
    CheckConstraint(
        "reason IN ('manual', 'leech')",
        name="ck_card_suspensions_reason",
    ),
)

Index(
    "ix_card_suspensions_user_id_suspended_at",
    card_suspensions.c.user_id,
    card_suspensions.c.suspended_at,
)

card_flags = Table(
    "card_flags",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    Column("flag", Integer, nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_flags_user_id_card_id_cards",
        ondelete="CASCADE",
    ),
    CheckConstraint("flag BETWEEN 1 AND 7", name="ck_card_flags_flag"),
)

card_burials = Table(
    "card_burials",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    Column("buried_at", UtcDateTime(), nullable=False),
    Column("until_day", String(10), nullable=False),
    # ``manual`` rows come from the card/note actions; ``auto`` rows come from
    # sibling burying and keep the review log that caused them, so undoing that
    # review deletes exactly its automatic burials.
    Column("reason", String(16), nullable=False, server_default="manual"),
    Column("source_log_id", UuidBlob(), nullable=True),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_burials_user_id_card_id_cards",
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["user_id", "source_log_id"],
        ["review_logs.user_id", "review_logs.log_id"],
        name="fk_card_burials_user_id_source_log_id_review_logs",
        ondelete="CASCADE",
    ),
    CheckConstraint(
        "reason IN ('manual', 'auto')",
        name="ck_card_burials_reason",
    ),
    CheckConstraint(
        "(reason = 'manual' AND source_log_id IS NULL) OR "
        "(reason = 'auto' AND source_log_id IS NOT NULL)",
        name="ck_card_burials_source_log",
    ),
)

Index(
    "ix_card_burials_user_id_until_day",
    card_burials.c.user_id,
    card_burials.c.until_day,
)

Index(
    "ix_card_burials_user_id_source_log_id",
    card_burials.c.user_id,
    card_burials.c.source_log_id,
)

card_skips = Table(
    "card_skips",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    Column("study_day", String(10), nullable=False),
    # The card is hidden while the user's review-log count for ``study_day`` is
    # below this threshold. The row expires when the study day changes.
    Column("after_grade_count", Integer, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_skips_user_id_card_id_cards",
        ondelete="CASCADE",
    ),
    CheckConstraint(
        "after_grade_count >= 1",
        name="ck_card_skips_after_grade_count",
    ),
)

Index(
    "ix_card_skips_user_id_study_day",
    card_skips.c.user_id,
    card_skips.c.study_day,
)

retention_options = Table(
    "retention_options",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("position", Integer, primary_key=True),
    Column("retention", Float, nullable=False),
    CheckConstraint(
        "retention >= 0.80 AND retention <= 0.97",
        name="ck_retention_options_retention",
    ),
    CheckConstraint(
        "position >= 1 AND position <= 5",
        name="ck_retention_options_position",
    ),
)

browser_settings = Table(
    "browser_settings",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("editor_open", Boolean, nullable=False, server_default="0"),
    Column("updated_at", UtcDateTime(), nullable=False),
)

suggestion_settings = Table(
    "suggestion_settings",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("max_tags", Integer, nullable=False, server_default="7"),
    Column(
        "tag_min_similarity", Float, nullable=False, server_default="0.30"
    ),
    Column("max_decks", Integer, nullable=False, server_default="4"),
    Column(
        "deck_min_similarity", Float, nullable=False, server_default="0.30"
    ),
    Column("updated_at", UtcDateTime(), nullable=False),
    CheckConstraint(
        "max_tags >= 4 AND max_tags <= 10",
        name="ck_suggestion_settings_max_tags",
    ),
    CheckConstraint(
        "tag_min_similarity >= 0.20 AND tag_min_similarity <= 1.00",
        name="ck_suggestion_settings_tag_min_similarity",
    ),
    CheckConstraint(
        "max_decks >= 2 AND max_decks <= 8",
        name="ck_suggestion_settings_max_decks",
    ),
    CheckConstraint(
        "deck_min_similarity >= 0.20 AND deck_min_similarity <= 1.00",
        name="ck_suggestion_settings_deck_min_similarity",
    ),
)

revision_simulator_defaults = Table(
    "revision_simulator_defaults",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("source", String(16), primary_key=True),
    Column(
        "config_schema_version",
        Integer,
        nullable=False,
        server_default="1",
    ),
    Column("config", JSON, nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    CheckConstraint(
        "source IN ('profile', 'synthetic')",
        name="ck_revision_simulator_defaults_source",
    ),
    CheckConstraint(
        "config_schema_version >= 1",
        name="ck_revision_simulator_defaults_config_schema_version",
    ),
)

review_rating_keys = Table(
    "review_rating_keys",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("rating", Integer, primary_key=True),
    Column("key", String(8), nullable=False),
    CheckConstraint(
        "rating >= 1 AND rating <= 4",
        name="ck_review_rating_keys_rating",
    ),
)
