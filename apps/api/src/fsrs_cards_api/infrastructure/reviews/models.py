"""Multiple-choice presentation tables."""

from __future__ import annotations

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Table,
    UniqueConstraint,
    Uuid,
)

from fsrs_cards_api.infrastructure.content.models import note_options  # noqa: F401
from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (  # noqa: F401
    cards,
    review_logs,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.types import UuidBlob

card_presentations = Table(
    "card_presentations",
    metadata,
    Column("presentation_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("card_id", Uuid(as_uuid=True), nullable=False),
    Column("review_log_id", UuidBlob(), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("served_at", UtcDateTime(), nullable=False),
    Column("answered_at", UtcDateTime(), nullable=True),
    Column("selected_option_id", Uuid(as_uuid=True), nullable=True),
    Column("is_correct", Boolean, nullable=True),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_card_presentations_user_id_card_id_cards",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "review_log_id"],
        ["review_logs.user_id", "review_logs.log_id"],
        name="fk_card_presentations_user_id_review_log_id_review_logs",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["selected_option_id"],
        ["note_options.option_id"],
        name="fk_card_presentations_selected_option_id_note_options",
        ondelete="RESTRICT",
    ),
    UniqueConstraint(
        "user_id",
        "review_log_id",
        name="uq_card_presentations_user_id_review_log_id",
    ),
)

Index(
    "ix_card_presentations_user_id_card_id_created_at",
    card_presentations.c.user_id,
    card_presentations.c.card_id,
    card_presentations.c.created_at,
)
Index(
    "ix_card_presentations_user_id_card_id_answered_at",
    card_presentations.c.user_id,
    card_presentations.c.card_id,
    card_presentations.c.answered_at,
)

# One row per card's latest review. It carries only the values the review log
# cannot supply (the pre-review due and last review) plus the automatic leech
# action, so undo restores the card exactly. A newer review for the same card
# replaces the row; deleting the log cascades the row.
review_undo_snapshots = Table(
    "review_undo_snapshots",
    metadata,
    Column("log_id", UuidBlob(), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("card_id", Uuid(as_uuid=True), nullable=False),
    Column("due_before", UtcDateTime(), nullable=False),
    Column("last_review_before", UtcDateTime(), nullable=True),
    Column("leech_action", String(16), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "log_id"],
        ["review_logs.user_id", "review_logs.log_id"],
        name="fk_review_undo_snapshots_user_id_log_id_review_logs",
        ondelete="CASCADE",
    ),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_review_undo_snapshots_user_id_card_id_cards",
        ondelete="CASCADE",
    ),
    UniqueConstraint(
        "user_id",
        "card_id",
        name="uq_review_undo_snapshots_user_id_card_id",
    ),
    CheckConstraint(
        "leech_action IS NULL OR leech_action IN ('suspend', 'tag', 'tag_present')",
        name="ck_review_undo_snapshots_leech_action",
    ),
)

card_presentation_options = Table(
    "card_presentation_options",
    metadata,
    Column(
        "presentation_id",
        Uuid(as_uuid=True),
        ForeignKey("card_presentations.presentation_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "option_id",
        Uuid(as_uuid=True),
        ForeignKey("note_options.option_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("display_position", Integer, nullable=False),
    Column("text", String(2000), nullable=False),
    Column("is_correct", Boolean, nullable=False),
    Column("selected", Boolean, nullable=False, server_default="0"),
    UniqueConstraint(
        "presentation_id",
        "display_position",
        name="uq_card_presentation_options_presentation_id_display_position",
    ),
    CheckConstraint(
        "display_position >= 0 AND display_position <= 11",
        name="ck_card_presentation_options_display_position",
    ),
)
