"""SQL persistence for app-owned exam plan snapshots."""

from __future__ import annotations

from typing import Any, cast
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select, update
from sqlalchemy.engine import CursorResult, RowMapping
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.modules.exam_planning.errors import ExamPlanSuperseded

from .models import ExamPlanRecord, exam_plans


def _record(row: RowMapping) -> ExamPlanRecord:
    return ExamPlanRecord(
        plan_id=row["plan_id"],
        user_id=row["user_id"],
        status=row["status"],
        exam_at=row["exam_at"],
        plan_start_at=row["plan_start_at"],
        time_zone=row["time_zone"],
        optimizer=row["optimizer"],
        daily_attempt_cap=row["daily_attempt_cap"],
        request=dict(row["request_json"]),
        result=dict(row["result_json"]),
        snapshot_fingerprint=row["snapshot_fingerprint"],
        engine_id=row["engine_id"],
        engine_version=row["engine_version"],
        memory_model_id=row["memory_model_id"],
        memory_model_version=row["memory_model_version"],
        grade_model_id=row["grade_model_id"],
        grade_model_version=row["grade_model_version"],
        grade_model_source=row["grade_model_source"],
        grade_model_artifact_hash=row["grade_model_artifact_hash"],
        grade_model_label=row["grade_model_label"],
        grade_model_personalized=bool(row["grade_model_personalized"]),
        created_at=row["created_at"],
        superseded_at=row["superseded_at"],
        supersedes_plan_id=row["supersedes_plan_id"],
    )


def _values(record: ExamPlanRecord) -> dict[str, object]:
    return {
        "plan_id": record.plan_id,
        "user_id": record.user_id,
        "status": record.status,
        "exam_at": record.exam_at,
        "plan_start_at": record.plan_start_at,
        "time_zone": record.time_zone,
        "optimizer": record.optimizer,
        "daily_attempt_cap": record.daily_attempt_cap,
        "request_json": record.request,
        "result_json": record.result,
        "snapshot_fingerprint": record.snapshot_fingerprint,
        "engine_id": record.engine_id,
        "engine_version": record.engine_version,
        "memory_model_id": record.memory_model_id,
        "memory_model_version": record.memory_model_version,
        "grade_model_id": record.grade_model_id,
        "grade_model_version": record.grade_model_version,
        "grade_model_source": record.grade_model_source,
        "grade_model_artifact_hash": record.grade_model_artifact_hash,
        "grade_model_label": record.grade_model_label,
        "grade_model_personalized": record.grade_model_personalized,
        "created_at": record.created_at,
        "superseded_at": record.superseded_at,
        "supersedes_plan_id": record.supersedes_plan_id,
    }


class SqlExamPlanRepository:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def save(self, record: ExamPlanRecord) -> None:
        with self._session_factory() as session:
            session.execute(insert(exam_plans).values(**_values(record)))
            session.commit()

    def supersede_and_save(
        self,
        user_id: UserId,
        previous_plan_id: UUID,
        record: ExamPlanRecord,
    ) -> None:
        with self._session_factory() as session:
            result = session.execute(
                update(exam_plans)
                .where(
                    exam_plans.c.user_id == user_id,
                    exam_plans.c.plan_id == previous_plan_id,
                    exam_plans.c.superseded_at.is_(None),
                )
                .values(superseded_at=record.created_at)
            )
            if int(cast(CursorResult[Any], result).rowcount) != 1:
                session.rollback()
                raise ExamPlanSuperseded(
                    "The plan chain changed before this replan could be saved."
                )
            session.execute(insert(exam_plans).values(**_values(record)))
            session.commit()

    def get(self, user_id: UserId, plan_id: UUID) -> ExamPlanRecord | None:
        with self._session_factory() as session:
            row = session.execute(
                select(exam_plans).where(
                    exam_plans.c.user_id == user_id,
                    exam_plans.c.plan_id == plan_id,
                )
            ).mappings().one_or_none()
        return None if row is None else _record(row)

    def latest(self, user_id: UserId) -> ExamPlanRecord | None:
        with self._session_factory() as session:
            row = session.execute(
                select(exam_plans)
                .where(
                    exam_plans.c.user_id == user_id,
                    exam_plans.c.superseded_at.is_(None),
                )
                .order_by(
                    exam_plans.c.created_at.desc(),
                    exam_plans.c.plan_id.desc(),
                )
                .limit(1)
            ).mappings().one_or_none()
        return None if row is None else _record(row)
