"""Compact review-log encodings and merge the daily-statistics indexes.

Revision ID: 0045_review_log_compact
Revises: 0044_long_note_tags
Create Date: 2026-11-13
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0045_review_log_compact"
down_revision: str | None = "0044_long_note_tags"
branch_labels: str | None = None
depends_on: str | None = None

SCHEMA_VERSION = 43
PREVIOUS_SCHEMA_VERSION = 42

EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
EPOCH_DATE = date(1970, 1, 1)
RETENTION_CODES = {"card": 0, "deck": 1, "preset": 2}
RETENTION_NAMES = {code: name for name, code in RETENTION_CODES.items()}

COLUMNS = (
    "log_id",
    "user_id",
    "card_id",
    "preset_id",
    "preset_version",
    "sequence",
    "parameters_hash",
    "rating",
    "review_time",
    "study_day",
    "timezone",
    "day_start_hour",
    "utc_offset_minutes",
    "elapsed_study_days",
    "elapsed_engine_days",
    "effective_desired_retention",
    "retention_source",
    "state_before",
    "step_before",
    "stability_before",
    "difficulty_before",
    "state_after",
    "step_after",
    "stability_after",
    "difficulty_after",
    "scheduled_interval_days",
    "scheduled_interval_seconds",
    "duration_ms",
    "created_at",
)

OLD_INDEXES = (
    "ix_review_logs_user_id_preset_id_study_day_state_before",
    "ix_review_logs_user_id_preset_id_study_day_rating",
)
MERGED_INDEX = "ix_review_logs_user_id_preset_id_study_day_state_before_rating"


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _epoch_micros(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, datetime):
        moment = value
    else:
        moment = datetime.fromisoformat(str(value))
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    moment = moment.astimezone(UTC)
    delta = moment - EPOCH
    return delta.days * 86_400_000_000 + delta.seconds * 1_000_000 + delta.microseconds


def _epoch_day(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, datetime):
        day = value.date()
    elif isinstance(value, date):
        day = value
    else:
        day = date.fromisoformat(str(value))
    return (day - EPOCH_DATE).days


def _retention_code(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, int):
        if value not in RETENTION_NAMES:
            raise ValueError(f"invalid retention source code: {value}")
        return value
    try:
        return RETENTION_CODES[str(value)]
    except KeyError as exc:
        raise ValueError(f"invalid retention source: {value!r}") from exc


def _format_instant(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, int):
        moment = EPOCH + timedelta(microseconds=value)
    elif isinstance(value, datetime):
        moment = value
    else:
        moment = datetime.fromisoformat(str(value))
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S.%f")


def _format_day(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, int):
        return (EPOCH_DATE + timedelta(days=value)).isoformat()
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return date.fromisoformat(str(value)).isoformat()


def _retention_name(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, int):
        try:
            return RETENTION_NAMES[value]
        except KeyError as exc:
            raise ValueError(f"invalid retention source code: {value}") from exc
    name = str(value)
    if name not in RETENTION_CODES:
        raise ValueError(f"invalid retention source: {name!r}")
    return name


def _register_sqlite_functions(connection: sa.engine.Connection) -> None:
    raw = getattr(connection.connection, "driver_connection", connection.connection)
    functions = {
        "fsrs_epoch_micros": _epoch_micros,
        "fsrs_epoch_day": _epoch_day,
        "fsrs_retention_code": _retention_code,
        "fsrs_format_instant": _format_instant,
        "fsrs_format_day": _format_day,
        "fsrs_retention_name": _retention_name,
    }
    for name, function in functions.items():
        try:
            raw.create_function(name, 1, function, deterministic=True)
        except TypeError:
            raw.create_function(name, 1, function)


def _metadata_with_parents() -> sa.MetaData:
    """A metadata with FK target stubs; only the review-log table is created."""
    metadata = sa.MetaData()
    sa.Table(
        "users",
        metadata,
        sa.Column("user_id", sa.Uuid(as_uuid=True), primary_key=True),
    )
    sa.Table(
        "cards",
        metadata,
        sa.Column("card_id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.UniqueConstraint("user_id", "card_id"),
    )
    return metadata


def _compact_table(name: str) -> sa.Table:
    metadata = _metadata_with_parents()
    return sa.Table(
        name,
        metadata,
        sa.Column("log_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("card_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("preset_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("preset_version", sa.Integer(), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("parameters_hash", sa.String(64), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("review_time", sa.BigInteger(), nullable=False),
        sa.Column("study_day", sa.Integer(), nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False),
        sa.Column("day_start_hour", sa.Integer(), nullable=False),
        sa.Column("utc_offset_minutes", sa.Integer(), nullable=False),
        sa.Column("elapsed_study_days", sa.Integer(), nullable=False),
        sa.Column("elapsed_engine_days", sa.Integer(), nullable=False),
        sa.Column("effective_desired_retention", sa.Float(), nullable=False),
        sa.Column("retention_source", sa.SmallInteger(), nullable=False),
        sa.Column("state_before", sa.Integer(), nullable=False),
        sa.Column("step_before", sa.Integer(), nullable=True),
        sa.Column("stability_before", sa.Float(), nullable=True),
        sa.Column("difficulty_before", sa.Float(), nullable=True),
        sa.Column("state_after", sa.Integer(), nullable=False),
        sa.Column("step_after", sa.Integer(), nullable=True),
        sa.Column("stability_after", sa.Float(), nullable=False),
        sa.Column("difficulty_after", sa.Float(), nullable=False),
        sa.Column("scheduled_interval_days", sa.Integer(), nullable=False),
        sa.Column("scheduled_interval_seconds", sa.Integer(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("log_id", name="pk_review_logs"),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_review_logs_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_review_logs_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id", "log_id", name="uq_review_logs_user_id_log_id"
        ),
        sa.UniqueConstraint(
            "user_id",
            "card_id",
            "sequence",
            name="uq_review_logs_user_id_card_id_sequence",
        ),
        sa.CheckConstraint(
            "rating IN (1, 2, 3, 4)",
            name="ck_review_logs_ck_review_logs_rating",
        ),
        sa.CheckConstraint(
            "state_before IN (0, 1, 2, 3) AND state_after IN (0, 1, 2, 3)",
            name="ck_review_logs_ck_review_logs_states",
        ),
        sa.CheckConstraint(
            "state_after <> 0",
            name="ck_review_logs_ck_review_logs_state_after_not_new",
        ),
        sa.CheckConstraint(
            "day_start_hour >= 0 AND day_start_hour <= 23",
            name="ck_review_logs_ck_review_logs_day_start_hour",
        ),
        sa.CheckConstraint(
            "elapsed_study_days >= 0 AND elapsed_engine_days >= 0",
            name="ck_review_logs_ck_review_logs_elapsed_days",
        ),
        sa.CheckConstraint(
            "effective_desired_retention > 0 AND effective_desired_retention < 1",
            name="ck_review_logs_ck_review_logs_retention",
        ),
        sa.CheckConstraint(
            "scheduled_interval_days >= 0 AND scheduled_interval_seconds >= 0",
            name="ck_review_logs_ck_review_logs_intervals",
        ),
        sa.CheckConstraint(
            "duration_ms IS NULL OR duration_ms >= 0",
            name="ck_review_logs_ck_review_logs_duration",
        ),
        sa.CheckConstraint(
            "preset_version >= 0",
            name="ck_review_logs_ck_review_logs_preset_version",
        ),
        sa.CheckConstraint(
            "sequence >= 0",
            name="ck_review_logs_ck_review_logs_sequence",
        ),
        sa.CheckConstraint(
            "retention_source IN (0, 1, 2)",
            name="ck_review_logs_ck_review_logs_retention_source",
        ),
    )


def _legacy_table(name: str) -> sa.Table:
    metadata = _metadata_with_parents()
    return sa.Table(
        name,
        metadata,
        sa.Column("log_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("card_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("preset_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("preset_version", sa.Integer(), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("parameters_hash", sa.String(64), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("review_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("study_day", sa.Date(), nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False),
        sa.Column("day_start_hour", sa.Integer(), nullable=False),
        sa.Column("utc_offset_minutes", sa.Integer(), nullable=False),
        sa.Column("elapsed_study_days", sa.Integer(), nullable=False),
        sa.Column("elapsed_engine_days", sa.Integer(), nullable=False),
        sa.Column("effective_desired_retention", sa.Float(), nullable=False),
        sa.Column("retention_source", sa.String(16), nullable=False),
        sa.Column("state_before", sa.Integer(), nullable=False),
        sa.Column("step_before", sa.Integer(), nullable=True),
        sa.Column("stability_before", sa.Float(), nullable=True),
        sa.Column("difficulty_before", sa.Float(), nullable=True),
        sa.Column("state_after", sa.Integer(), nullable=False),
        sa.Column("step_after", sa.Integer(), nullable=True),
        sa.Column("stability_after", sa.Float(), nullable=False),
        sa.Column("difficulty_after", sa.Float(), nullable=False),
        sa.Column("scheduled_interval_days", sa.Integer(), nullable=False),
        sa.Column("scheduled_interval_seconds", sa.Integer(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("log_id", name="pk_review_logs"),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_review_logs_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_review_logs_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id", "log_id", name="uq_review_logs_user_id_log_id"
        ),
        sa.UniqueConstraint(
            "user_id",
            "card_id",
            "sequence",
            name="uq_review_logs_user_id_card_id_sequence",
        ),
        sa.CheckConstraint(
            "rating IN (1, 2, 3, 4)",
            name="ck_review_logs_ck_review_logs_rating",
        ),
        sa.CheckConstraint(
            "state_before IN (0, 1, 2, 3) AND state_after IN (0, 1, 2, 3)",
            name="ck_review_logs_ck_review_logs_states",
        ),
        sa.CheckConstraint(
            "state_after <> 0",
            name="ck_review_logs_ck_review_logs_state_after_not_new",
        ),
        sa.CheckConstraint(
            "day_start_hour >= 0 AND day_start_hour <= 23",
            name="ck_review_logs_ck_review_logs_day_start_hour",
        ),
        sa.CheckConstraint(
            "elapsed_study_days >= 0 AND elapsed_engine_days >= 0",
            name="ck_review_logs_ck_review_logs_elapsed_days",
        ),
        sa.CheckConstraint(
            "effective_desired_retention > 0 AND effective_desired_retention < 1",
            name="ck_review_logs_ck_review_logs_retention",
        ),
        sa.CheckConstraint(
            "scheduled_interval_days >= 0 AND scheduled_interval_seconds >= 0",
            name="ck_review_logs_ck_review_logs_intervals",
        ),
        sa.CheckConstraint(
            "duration_ms IS NULL OR duration_ms >= 0",
            name="ck_review_logs_ck_review_logs_duration",
        ),
        sa.CheckConstraint(
            "preset_version >= 0",
            name="ck_review_logs_ck_review_logs_preset_version",
        ),
        sa.CheckConstraint(
            "sequence >= 0",
            name="ck_review_logs_ck_review_logs_sequence",
        ),
        sa.CheckConstraint(
            "retention_source IN ('card', 'deck', 'preset')",
            name="ck_review_logs_ck_review_logs_retention_source",
        ),
    )


def _assert_same_logical_rows(
    connection: sa.engine.Connection,
    *,
    old_table: str,
    new_table: str,
) -> None:
    comparisons = (
        ("old.user_id", "new.user_id"),
        ("old.card_id", "new.card_id"),
        ("old.preset_id", "new.preset_id"),
        ("old.preset_version", "new.preset_version"),
        ("old.sequence", "new.sequence"),
        ("old.parameters_hash", "new.parameters_hash"),
        ("old.rating", "new.rating"),
        ("fsrs_epoch_micros(old.review_time)", "new.review_time"),
        ("fsrs_epoch_day(old.study_day)", "new.study_day"),
        ("old.timezone", "new.timezone"),
        ("old.day_start_hour", "new.day_start_hour"),
        ("old.utc_offset_minutes", "new.utc_offset_minutes"),
        ("old.elapsed_study_days", "new.elapsed_study_days"),
        ("old.elapsed_engine_days", "new.elapsed_engine_days"),
        (
            "old.effective_desired_retention",
            "new.effective_desired_retention",
        ),
        ("fsrs_retention_code(old.retention_source)", "new.retention_source"),
        ("old.state_before", "new.state_before"),
        ("old.step_before", "new.step_before"),
        ("old.stability_before", "new.stability_before"),
        ("old.difficulty_before", "new.difficulty_before"),
        ("old.state_after", "new.state_after"),
        ("old.step_after", "new.step_after"),
        ("old.stability_after", "new.stability_after"),
        ("old.difficulty_after", "new.difficulty_after"),
        ("old.scheduled_interval_days", "new.scheduled_interval_days"),
        ("old.scheduled_interval_seconds", "new.scheduled_interval_seconds"),
        ("old.duration_ms", "new.duration_ms"),
        ("fsrs_epoch_micros(old.created_at)", "new.created_at"),
    )
    mismatch = connection.execute(
        sa.text(
            f"SELECT COUNT(*) FROM {old_table} old "
            f"LEFT JOIN {new_table} new ON old.log_id = new.log_id "
            "WHERE new.log_id IS NULL OR "
            + " OR ".join(f"{left} IS NOT {right}" for left, right in comparisons)
        )
    ).scalar_one()
    extra = connection.execute(
        sa.text(
            f"SELECT COUNT(*) FROM {new_table} new "
            f"LEFT JOIN {old_table} old ON old.log_id = new.log_id "
            "WHERE old.log_id IS NULL"
        )
    ).scalar_one()
    if mismatch or extra:
        raise RuntimeError(
            f"review_logs migration mismatch: {mismatch} changed, {extra} extra"
        )


def _create_indexes(indexes: tuple[str, ...]) -> None:
    for name in indexes:
        if name == "ix_review_logs_user_id_card_id_review_time":
            op.create_index(
                name,
                "review_logs",
                ["user_id", "card_id", "review_time"],
            )
        elif name == "ix_review_logs_user_id_preset_id_study_day_state_before":
            op.create_index(
                name,
                "review_logs",
                ["user_id", "preset_id", "study_day", "state_before"],
            )
        elif name == "ix_review_logs_user_id_preset_id_study_day_rating":
            op.create_index(
                name,
                "review_logs",
                ["user_id", "preset_id", "study_day", "rating"],
            )
        elif name == MERGED_INDEX:
            op.create_index(
                name,
                "review_logs",
                ["user_id", "preset_id", "study_day", "state_before", "rating"],
            )
        else:
            raise ValueError(f"unknown review_logs index: {name}")


def _upgrade_sqlite() -> None:
    connection = op.get_bind()
    _register_sqlite_functions(connection)
    _compact_table("review_logs__new").create(connection)
    select_columns = [
        "fsrs_epoch_micros(review_time)" if column == "review_time" else
        "fsrs_epoch_micros(created_at)" if column == "created_at" else
        "fsrs_epoch_day(study_day)" if column == "study_day" else
        "fsrs_retention_code(retention_source)" if column == "retention_source" else
        column
        for column in COLUMNS
    ]
    connection.execute(
        sa.text(
            f"INSERT INTO review_logs__new ({', '.join(COLUMNS)}) "
            f"SELECT {', '.join(select_columns)} FROM review_logs"
        )
    )
    _assert_same_logical_rows(
        connection, old_table="review_logs", new_table="review_logs__new"
    )
    connection.execute(sa.text("DROP TABLE review_logs"))
    connection.execute(sa.text("ALTER TABLE review_logs__new RENAME TO review_logs"))
    _create_indexes(
        ("ix_review_logs_user_id_card_id_review_time", MERGED_INDEX)
    )
    violations = connection.execute(sa.text("PRAGMA foreign_key_check")).fetchall()
    if violations:
        raise RuntimeError(f"review_logs migration broke foreign keys: {violations}")
    connection.execute(sa.text("ANALYZE review_logs"))
    _set_schema_version(SCHEMA_VERSION)


def _downgrade_sqlite() -> None:
    connection = op.get_bind()
    _register_sqlite_functions(connection)
    _legacy_table("review_logs__legacy").create(connection)
    select_columns = [
        "fsrs_format_instant(review_time)" if column == "review_time" else
        "fsrs_format_instant(created_at)" if column == "created_at" else
        "fsrs_format_day(study_day)" if column == "study_day" else
        "fsrs_retention_name(retention_source)" if column == "retention_source" else
        column
        for column in COLUMNS
    ]
    connection.execute(
        sa.text(
            f"INSERT INTO review_logs__legacy ({', '.join(COLUMNS)}) "
            f"SELECT {', '.join(select_columns)} FROM review_logs"
        )
    )
    _assert_same_logical_rows(
        connection, old_table="review_logs__legacy", new_table="review_logs"
    )
    connection.execute(sa.text("DROP TABLE review_logs"))
    connection.execute(
        sa.text("ALTER TABLE review_logs__legacy RENAME TO review_logs")
    )
    _create_indexes(
        (
            "ix_review_logs_user_id_card_id_review_time",
            "ix_review_logs_user_id_preset_id_study_day_state_before",
            "ix_review_logs_user_id_preset_id_study_day_rating",
        )
    )
    violations = connection.execute(sa.text("PRAGMA foreign_key_check")).fetchall()
    if violations:
        raise RuntimeError(f"review_logs downgrade broke foreign keys: {violations}")
    connection.execute(sa.text("ANALYZE review_logs"))
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)


def _retention_check_name(connection: sa.engine.Connection) -> str | None:
    for check in sa.inspect(connection).get_check_constraints("review_logs"):
        if "retention_source" in (check.get("sqltext") or "").lower():
            return check["name"]
    return None


def _drop_retention_check(
    connection: sa.engine.Connection,
    check_name: str | None,
) -> None:
    """Drop the retention check by the exact name the catalog reported.

    The metadata convention is ``ck_%(table_name)s_%(constraint_name)s``, so
    the stored name already carries the prefix. ``op.drop_constraint`` would
    apply the convention again and target a name that does not exist; raw SQL
    uses the catalog name unchanged.
    """

    if check_name is None:
        return
    connection.execute(
        sa.text(f'ALTER TABLE review_logs DROP CONSTRAINT "{check_name}"')
    )


def _upgrade_postgres() -> None:
    connection = op.get_bind()
    _drop_retention_check(connection, _retention_check_name(connection))
    op.execute(
        sa.text(
            "ALTER TABLE review_logs ALTER COLUMN retention_source TYPE SMALLINT "
            "USING CASE retention_source "
            "WHEN 'card' THEN 0 WHEN 'deck' THEN 1 WHEN 'preset' THEN 2 END"
        )
    )
    op.create_check_constraint(
        "ck_review_logs_retention_source",
        "review_logs",
        "retention_source IN (0, 1, 2)",
    )
    for name in OLD_INDEXES:
        op.drop_index(name, table_name="review_logs")
    _create_indexes((MERGED_INDEX,))
    _set_schema_version(SCHEMA_VERSION)


def _downgrade_postgres() -> None:
    connection = op.get_bind()
    _drop_retention_check(connection, _retention_check_name(connection))
    op.execute(
        sa.text(
            "ALTER TABLE review_logs ALTER COLUMN retention_source TYPE VARCHAR(16) "
            "USING CASE retention_source "
            "WHEN 0 THEN 'card' WHEN 1 THEN 'deck' WHEN 2 THEN 'preset' END"
        )
    )
    op.create_check_constraint(
        "ck_review_logs_retention_source",
        "review_logs",
        "retention_source IN ('card', 'deck', 'preset')",
    )
    op.drop_index(MERGED_INDEX, table_name="review_logs")
    _create_indexes(OLD_INDEXES)
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)


def upgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        _upgrade_sqlite()
    else:
        _upgrade_postgres()


def downgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        _downgrade_sqlite()
    else:
        _downgrade_postgres()
