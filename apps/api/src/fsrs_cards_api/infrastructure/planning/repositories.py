"""SQLite implementation of exam_revision's PlanRepository plus app metadata."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from exam_revision.domain.errors import CrossUserAccess, PlanVersionConflict
from exam_revision.domain.models import (
    CapacityObservation,
    Plan,
    PlanDiff,
    PlanId,
    PlanVersion,
)
from exam_revision.domain.policies import DayType, ObservationSource
from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_day import StudyDay
from sqlalchemy import delete, insert, select, update
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.modules.planning.models import PlanMetadata

from .models import (
    revision_capacity_observations,
    revision_plan_adjustments,
    revision_plan_days,
    revision_plan_versions,
    revision_planned_reviews,
    revision_plans,
)
from .serialization import (
    capacity_from_dict,
    capacity_to_dict,
    diff_to_dict,
    forecast_from_dict,
    forecast_to_dict,
    observation_to_dict,
    plan_from_dict,
    plan_to_dict,
    request_to_dict,
)


def _metadata_from_row(row: Any) -> PlanMetadata:
    return PlanMetadata(
        plan_id=row["plan_id"],
        user_id=UserId(row["user_id"]),
        target_at=row["target_at"],
        target_timezone=row["target_timezone"],
        target_label=row["target_label"],
        target_retention=row["target_retention"],
        start_day=StudyDay(row["start_day"]),
        available_days=row["available_days"],
        status=row["status"],
        created_at=row["created_at"],
        stale_at=row["stale_at"],
        stale_reason=row["stale_reason"],
        stale_resolution=row["stale_resolution"],
    )


class SqlPlanRepository:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    # -- PlanRepository ----------------------------------------------------

    def save_plan(self, plan: Plan) -> None:
        with self._session_factory() as session:
            other_user = session.execute(
                select(revision_plans.c.user_id).where(
                    revision_plans.c.plan_id == plan.plan_id
                )
            ).scalar_one_or_none()
            if other_user is not None and other_user != plan.user_id:
                raise CrossUserAccess("plan belongs to another user")
            duplicate = session.execute(
                select(revision_plan_versions.c.version_id).where(
                    revision_plan_versions.c.plan_id == plan.plan_id,
                    revision_plan_versions.c.version == plan.version,
                )
            ).scalar_one_or_none()
            if duplicate is not None:
                raise PlanVersionConflict(
                    f"plan {plan.plan_id} version {plan.version} already exists"
                )

            existing = session.execute(
                select(revision_plans.c.plan_id).where(
                    revision_plans.c.plan_id == plan.plan_id
                )
            ).scalar_one_or_none()
            if existing is None:
                session.execute(
                    update(revision_plans)
                    .where(
                        revision_plans.c.user_id == plan.user_id,
                        revision_plans.c.plan_id != plan.plan_id,
                        revision_plans.c.status == "active",
                    )
                    .values(status="archived")
                )
                request = plan.request
                session.execute(
                    insert(revision_plans).values(
                        plan_id=plan.plan_id,
                        user_id=plan.user_id,
                        target_at=request.target.at_utc,
                        target_timezone=request.target.timezone,
                        target_label=request.target.label,
                        target_retention=request.target_retention,
                        start_day=request.start_day.value,
                        available_days=request.available_days,
                        status="active",
                        request_json=request_to_dict(request),
                        created_at=plan.created_at,
                        stale_at=None,
                        stale_reason=None,
                        stale_resolution=None,
                    )
                )
            else:
                session.execute(
                    update(revision_plans)
                    .where(
                        revision_plans.c.user_id == plan.user_id,
                        revision_plans.c.plan_id == plan.plan_id,
                    )
                    .values(
                        status="active",
                        stale_at=None,
                        stale_reason=None,
                        stale_resolution=None,
                    )
                )

            version_id = uuid4()
            session.execute(
                insert(revision_plan_versions).values(
                    version_id=version_id,
                    user_id=plan.user_id,
                    plan_id=plan.plan_id,
                    version=plan.version,
                    reason=plan.reason.value,
                    created_at=plan.created_at,
                    capacity_json=capacity_to_dict(plan.capacity),
                    forecast_json=forecast_to_dict(plan.forecast),
                    plan_json=plan_to_dict(plan),
                    result_json=None,
                    diff_json=None,
                )
            )
            # One executemany per table instead of one INSERT per row: a
            # 30k-review plan would otherwise issue 30k statements here.
            day_rows = [
                {
                    "version_id": version_id,
                    "user_id": plan.user_id,
                    "study_day": day.study_day.value,
                    "estimated_minutes": day.estimated_minutes,
                }
                for day in plan.days
            ]
            if day_rows:
                session.execute(insert(revision_plan_days), day_rows)
            review_rows = [
                {
                    "version_id": version_id,
                    "user_id": plan.user_id,
                    "card_id": review.card_id,
                    "study_day": review.study_day.value,
                    "reason": review.reason.value,
                    "predicted_recall_before": review.predicted_recall_before,
                    "predicted_recall_at_target": review.predicted_recall_at_target,
                    "stability_before": review.stability_before,
                    "priority_weight": review.priority_weight,
                }
                for day in plan.days
                for review in day.reviews
            ]
            if review_rows:
                session.execute(insert(revision_planned_reviews), review_rows)
            adjustment_rows = [
                {
                    "adjustment_id": uuid4(),
                    "user_id": plan.user_id,
                    "version_id": version_id,
                    "card_id": adjustment.card_id,
                    "old_day": (
                        None
                        if adjustment.old_day is None
                        else adjustment.old_day.value
                    ),
                    "new_day": (
                        None
                        if adjustment.new_day is None
                        else adjustment.new_day.value
                    ),
                    "kind": adjustment.kind.value,
                    "reason": adjustment.reason,
                }
                for adjustment in plan.adjustments
            ]
            if adjustment_rows:
                session.execute(
                    insert(revision_plan_adjustments),
                    adjustment_rows,
                )
            session.commit()

    def save_diff(
        self,
        user_id: UserId,
        plan_id: PlanId,
        version: int,
        diff: PlanDiff | None,
    ) -> None:
        if diff is None:
            return
        with self._session_factory() as session:
            session.execute(
                update(revision_plan_versions)
                .where(
                    revision_plan_versions.c.user_id == user_id,
                    revision_plan_versions.c.plan_id == plan_id,
                    revision_plan_versions.c.version == version,
                )
                .values(diff_json=diff_to_dict(diff))
            )
            session.commit()

    def save_result_summary(
        self,
        user_id: UserId,
        plan_id: PlanId,
        version: int,
        summary: dict[str, Any],
    ) -> None:
        with self._session_factory() as session:
            session.execute(
                update(revision_plan_versions)
                .where(
                    revision_plan_versions.c.user_id == user_id,
                    revision_plan_versions.c.plan_id == plan_id,
                    revision_plan_versions.c.version == version,
                )
                .values(result_json=summary)
            )
            session.commit()

    def _plan_row(self, session: Session, plan_id: PlanId) -> Any:
        return session.execute(
            select(revision_plans).where(revision_plans.c.plan_id == plan_id)
        ).mappings().first()

    def get_plan(self, user_id: UserId, plan_id: PlanId) -> Plan | None:
        with self._session_factory() as session:
            row = self._plan_row(session, plan_id)
            if row is None:
                return None
            if row["user_id"] != user_id:
                raise CrossUserAccess("plan belongs to another user")
            plan_json = session.execute(
                select(revision_plan_versions.c.plan_json)
                .where(
                    revision_plan_versions.c.plan_id == plan_id,
                    revision_plan_versions.c.user_id == user_id,
                )
                .order_by(revision_plan_versions.c.version.desc())
                .limit(1)
            ).scalar_one_or_none()
            return plan_from_dict(plan_json) if plan_json is not None else None

    def latest_plan(self, user_id: UserId) -> Plan | None:
        with self._session_factory() as session:
            plan_json = session.execute(
                select(revision_plan_versions.c.plan_json)
                .where(revision_plan_versions.c.user_id == user_id)
                .order_by(
                    revision_plan_versions.c.created_at.desc(),
                    revision_plan_versions.c.version.desc(),
                )
                .limit(1)
            ).scalar_one_or_none()
            return plan_from_dict(plan_json) if plan_json is not None else None

    def get_plan_bundle(
        self,
        user_id: UserId,
        plan_id: PlanId,
    ) -> tuple[Plan, dict[str, Any] | None, PlanMetadata] | None:
        with self._session_factory() as session:
            row = self._plan_row(session, plan_id)
            if row is None:
                return None
            if row["user_id"] != user_id:
                raise CrossUserAccess("plan belongs to another user")
            version = session.execute(
                select(
                    revision_plan_versions.c.plan_json,
                    revision_plan_versions.c.result_json,
                )
                .where(
                    revision_plan_versions.c.user_id == user_id,
                    revision_plan_versions.c.plan_id == plan_id,
                )
                .order_by(revision_plan_versions.c.version.desc())
                .limit(1)
            ).first()
            if version is None:
                return None
            return (
                plan_from_dict(version[0]),
                version[1],
                _metadata_from_row(row),
            )

    def latest_plan_bundle(
        self,
        user_id: UserId,
    ) -> tuple[Plan, dict[str, Any] | None, PlanMetadata] | None:
        with self._session_factory() as session:
            version = session.execute(
                select(
                    revision_plan_versions.c.plan_json,
                    revision_plan_versions.c.result_json,
                    revision_plan_versions.c.plan_id,
                )
                .where(revision_plan_versions.c.user_id == user_id)
                .order_by(
                    revision_plan_versions.c.created_at.desc(),
                    revision_plan_versions.c.version.desc(),
                )
                .limit(1)
            ).first()
            if version is None:
                return None
            row = self._plan_row(session, version[2])
            if row is None:
                return None
            return (
                plan_from_dict(version[0]),
                version[1],
                _metadata_from_row(row),
            )

    def list_versions(self, user_id: UserId) -> Sequence[PlanVersion]:
        with self._session_factory() as session:
            rows = session.execute(
                select(revision_plan_versions)
                .where(revision_plan_versions.c.user_id == user_id)
                .order_by(
                    revision_plan_versions.c.created_at,
                    revision_plan_versions.c.plan_id,
                    revision_plan_versions.c.version,
                )
            ).mappings()
            versions: list[PlanVersion] = []
            for row in rows:
                plan = plan_from_dict(row["plan_json"])
                versions.append(
                    PlanVersion(
                        plan_id=plan.plan_id,
                        version=plan.version,
                        reason=plan.reason,
                        created_at=plan.created_at,
                        capacity=capacity_from_dict(row["capacity_json"]),
                        forecast=forecast_from_dict(row["forecast_json"]),
                        total_reviews=plan.review_count,
                    )
                )
            return tuple(versions)

    def save_capacity_observation(self, observation: CapacityObservation) -> None:
        values = observation_to_dict(observation)
        user_id = observation.user_id
        study_day = observation.study_day.value
        with self._session_factory() as session:
            exists = session.execute(
                select(revision_capacity_observations.c.user_id).where(
                    revision_capacity_observations.c.user_id == user_id,
                    revision_capacity_observations.c.study_day == study_day,
                )
            ).scalar_one_or_none()
            if exists is None:
                session.execute(
                    insert(revision_capacity_observations).values(
                        user_id=user_id,
                        study_day=study_day,
                        reviews_completed=values["reviews_completed"],
                        minutes_used=values["minutes_used"],
                        queue_had_work=values["queue_had_work"],
                        marked_unusual=values["marked_unusual"],
                        is_blackout=values["is_blackout"],
                        source=values["source"],
                        day_type=values["day_type"],
                        seconds_per_review=values["seconds_per_review"],
                    )
                )
            else:
                session.execute(
                    update(revision_capacity_observations)
                    .where(
                        revision_capacity_observations.c.user_id == user_id,
                        revision_capacity_observations.c.study_day == study_day,
                    )
                    .values(
                        reviews_completed=values["reviews_completed"],
                        minutes_used=values["minutes_used"],
                        queue_had_work=values["queue_had_work"],
                        marked_unusual=values["marked_unusual"],
                        is_blackout=values["is_blackout"],
                        source=values["source"],
                        day_type=values["day_type"],
                        seconds_per_review=values["seconds_per_review"],
                    )
                )
            session.commit()

    def list_capacity_observations(
        self,
        user_id: UserId,
        limit: int,
    ) -> Sequence[CapacityObservation]:
        with self._session_factory() as session:
            statement = (
                select(revision_capacity_observations)
                .where(revision_capacity_observations.c.user_id == user_id)
                .order_by(revision_capacity_observations.c.study_day.desc())
            )
            if limit <= 0:
                return ()
            if limit > 0:
                statement = statement.limit(limit)
            rows = session.execute(statement).mappings()
            values = [
                CapacityObservation(
                    user_id=UserId(row["user_id"]),
                    study_day=StudyDay(row["study_day"]),
                    reviews_completed=row["reviews_completed"],
                    minutes_used=row["minutes_used"],
                    queue_had_work=row["queue_had_work"],
                    marked_unusual=row["marked_unusual"],
                    is_blackout=row["is_blackout"],
                    source=ObservationSource(row["source"]),
                    day_type=DayType(row["day_type"]),
                    seconds_per_review=row["seconds_per_review"],
                )
                for row in rows
            ]
            values.reverse()
            return tuple(values)

    # -- app metadata / staleness -----------------------------------------

    def get_plan_meta(self, user_id: UserId, plan_id: UUID) -> PlanMetadata | None:
        with self._session_factory() as session:
            row = session.execute(
                select(revision_plans).where(revision_plans.c.plan_id == plan_id)
            ).mappings().first()
            if row is None:
                return None
            if row["user_id"] != user_id:
                raise CrossUserAccess("plan belongs to another user")
            return _metadata_from_row(row)

    def latest_plan_meta(self, user_id: UserId) -> PlanMetadata | None:
        with self._session_factory() as session:
            row = session.execute(
                select(revision_plans)
                .where(revision_plans.c.user_id == user_id)
                .order_by(revision_plans.c.created_at.desc())
                .limit(1)
            ).mappings().first()
            return _metadata_from_row(row) if row is not None else None

    def mark_stale(
        self,
        user_id: UserId,
        plan_id: UUID,
        *,
        reason: str,
        at: datetime,
    ) -> None:
        with self._session_factory() as session:
            session.execute(
                update(revision_plans)
                .where(
                    revision_plans.c.user_id == user_id,
                    revision_plans.c.plan_id == plan_id,
                )
                .values(
                    stale_at=at,
                    stale_reason=reason,
                    stale_resolution=None,
                )
            )
            session.commit()

    def resolve_stale(
        self,
        user_id: UserId,
        plan_id: UUID,
        *,
        resolution: str,
    ) -> None:
        with self._session_factory() as session:
            session.execute(
                update(revision_plans)
                .where(
                    revision_plans.c.user_id == user_id,
                    revision_plans.c.plan_id == plan_id,
                )
                .values(stale_resolution=resolution)
            )
            session.commit()

    def planned_days_for_card(
        self,
        user_id: UserId,
        plan_id: PlanId,
        card_id: CardId,
    ) -> tuple[StudyDay, ...]:
        with self._session_factory() as session:
            version_id = session.execute(
                select(revision_plan_versions.c.version_id)
                .where(
                    revision_plan_versions.c.user_id == user_id,
                    revision_plan_versions.c.plan_id == plan_id,
                )
                .order_by(revision_plan_versions.c.version.desc())
                .limit(1)
            ).scalar_one_or_none()
            if version_id is None:
                return ()
            rows = session.execute(
                select(revision_planned_reviews.c.study_day)
                .where(
                    revision_planned_reviews.c.user_id == user_id,
                    revision_planned_reviews.c.version_id == version_id,
                    revision_planned_reviews.c.card_id == card_id,
                )
                .order_by(revision_planned_reviews.c.study_day)
            ).scalars()
            return tuple(StudyDay(row) for row in rows)

    def delete_plan(self, user_id: UserId, plan_id: PlanId) -> None:
        """Only used by tests/tools; plans are append-only in normal flows."""
        with self._session_factory() as session:
            session.execute(
                delete(revision_plans).where(
                    revision_plans.c.user_id == user_id,
                    revision_plans.c.plan_id == plan_id,
                )
            )
            session.commit()


__all__ = ["SqlPlanRepository"]
