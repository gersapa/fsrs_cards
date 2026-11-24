"""App-owned stored grade models fitted from calibration exports.

Only aggregate model data is stored: probabilities, counts, the selection
disclosure, and content-free export metadata. Review rows, card ids, and the
exported user id are never persisted here (ADR 0187/0191).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    ForeignKey,
    Index,
    Integer,
    String,
    Table,
    UniqueConstraint,
    Uuid,
    insert,
    select,
)
from sqlalchemy.engine import RowMapping
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata

exam_grade_models = Table(
    "exam_grade_models",
    metadata,
    Column("artifact_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("model_id", String(64), nullable=False),
    Column("model_version", String(128), nullable=False),
    Column("source", String(16), nullable=False),
    Column("label", String(64), nullable=False),
    Column("artifact_hash", String(64), nullable=False),
    Column("personalized", Boolean, nullable=False),
    Column("sufficient", Boolean, nullable=False),
    Column("total_observations", Integer, nullable=False),
    Column("test_observations", Integer, nullable=False),
    Column("model_json", JSON, nullable=False),
    Column("disclosure_json", JSON, nullable=False),
    Column("export_json", JSON, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    UniqueConstraint(
        "user_id",
        "artifact_hash",
        name="uq_exam_grade_models_user_id_artifact_hash",
    ),
)

Index(
    "ix_exam_grade_models_user_id_created_at",
    exam_grade_models.c.user_id,
    exam_grade_models.c.created_at,
)


@dataclass(frozen=True, slots=True)
class GradeModelArtifactRecord:
    artifact_id: UUID
    user_id: UUID
    model_id: str
    model_version: str
    source: str
    label: str
    artifact_hash: str
    personalized: bool
    sufficient: bool
    total_observations: int
    test_observations: int
    model: dict[str, Any]
    disclosure: dict[str, Any]
    export: dict[str, Any]
    created_at: datetime


def _record(row: RowMapping) -> GradeModelArtifactRecord:
    return GradeModelArtifactRecord(
        artifact_id=row["artifact_id"],
        user_id=row["user_id"],
        model_id=row["model_id"],
        model_version=row["model_version"],
        source=row["source"],
        label=row["label"],
        artifact_hash=row["artifact_hash"],
        personalized=bool(row["personalized"]),
        sufficient=bool(row["sufficient"]),
        total_observations=int(row["total_observations"]),
        test_observations=int(row["test_observations"]),
        model=dict(row["model_json"]),
        disclosure=dict(row["disclosure_json"]),
        export=dict(row["export_json"]),
        created_at=row["created_at"],
    )


def _values(record: GradeModelArtifactRecord) -> dict[str, object]:
    return {
        "artifact_id": record.artifact_id,
        "user_id": record.user_id,
        "model_id": record.model_id,
        "model_version": record.model_version,
        "source": record.source,
        "label": record.label,
        "artifact_hash": record.artifact_hash,
        "personalized": record.personalized,
        "sufficient": record.sufficient,
        "total_observations": record.total_observations,
        "test_observations": record.test_observations,
        "model_json": record.model,
        "disclosure_json": record.disclosure,
        "export_json": record.export,
        "created_at": record.created_at,
    }


class SqlGradeModelRepository:
    """User-scoped reads and one immutable insert per fitted model."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def save(self, record: GradeModelArtifactRecord) -> None:
        with self._session_factory() as session:
            session.execute(
                insert(exam_grade_models).values(**_values(record))
            )
            session.commit()

    def get(
        self,
        user_id: UserId,
        artifact_id: UUID,
    ) -> GradeModelArtifactRecord | None:
        with self._session_factory() as session:
            row = (
                session.execute(
                    select(exam_grade_models).where(
                        exam_grade_models.c.user_id == user_id,
                        exam_grade_models.c.artifact_id == artifact_id,
                    )
                )
                .mappings()
                .one_or_none()
            )
        return None if row is None else _record(row)

    def get_by_hash(
        self,
        user_id: UserId,
        artifact_hash: str,
    ) -> GradeModelArtifactRecord | None:
        with self._session_factory() as session:
            row = (
                session.execute(
                    select(exam_grade_models).where(
                        exam_grade_models.c.user_id == user_id,
                        exam_grade_models.c.artifact_hash == artifact_hash,
                    )
                )
                .mappings()
                .one_or_none()
            )
        return None if row is None else _record(row)

    def list(self, user_id: UserId) -> tuple[GradeModelArtifactRecord, ...]:
        with self._session_factory() as session:
            rows = (
                session.execute(
                    select(exam_grade_models)
                    .where(exam_grade_models.c.user_id == user_id)
                    .order_by(
                        exam_grade_models.c.created_at.desc(),
                        exam_grade_models.c.artifact_id.desc(),
                    )
                )
                .mappings()
                .all()
            )
        return tuple(_record(row) for row in rows)
