"""Application service for advisory exam plans."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any, cast
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.exam_optimizer import (
    ExamOptimizerError,
    ExamPlanRequest,
    ExamPlanView,
    PolicyComparisonOptions,
    ScenarioInvalid,
    SnapshotScope,
    SnapshotUnavailable,
    build_memory_snapshot,
    optimize_for_user,
    read_user_settings,
    rolling_replan_for_user,
)
from fsrs_cards_api.infrastructure.exam_planning import (
    ExamPlanRecord,
    SqlExamPlanRepository,
)

from .errors import ExamPlanNotFound, ExamPlanRequestInvalid
from .models import CreateExamPlanCommand


class ExamPlanService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        repository: SqlExamPlanRepository,
        clock: Clock,
    ) -> None:
        self._session_factory = session_factory
        self._repository = repository
        self._clock = clock

    def create(self, user_id: UserId, command: CreateExamPlanCommand) -> ExamPlanRecord:
        now = self._clock.now_utc()
        request = self._request(
            command,
            plan_start_at=command.plan_start_at or now,
        )
        return self._run_and_save(user_id, request, now=now)

    def replan(self, user_id: UserId, plan_id: UUID) -> ExamPlanRecord:
        previous = self._repository.get(user_id, plan_id)
        if previous is None:
            raise ExamPlanNotFound(plan_id)
        if previous.superseded_at is not None:
            raise ExamPlanRequestInvalid("The plan has already been superseded.")
        now = self._clock.now_utc()
        request = _request_from_payload(
            previous.request,
            scenario_id=str(uuid4()),
            plan_start_at=now,
        )
        return self._run_and_save(
            user_id,
            request,
            now=now,
            supersedes_plan_id=previous.plan_id,
            previous_plan_id=previous.plan_id,
        )

    def rolling_replan(
        self,
        user_id: UserId,
        plan_id: UUID,
        *,
        options: PolicyComparisonOptions | None = None,
    ) -> ExamPlanRecord:
        previous = self._repository.get(user_id, plan_id)
        if previous is None:
            raise ExamPlanNotFound(plan_id)
        if previous.superseded_at is not None:
            raise ExamPlanRequestInvalid("The plan has already been superseded.")
        now = self._clock.now_utc()
        request = _request_from_payload(
            previous.request,
            scenario_id=str(uuid4()),
            plan_start_at=now,
        )
        try:
            view = rolling_replan_for_user(
                self._session_factory,
                user_id,
                request,
                now=now,
                since=previous.created_at,
                existing_plan_id=previous.plan_id,
                options=options,
            )
        except (ExamOptimizerError, SnapshotUnavailable, ScenarioInvalid) as exc:
            raise ExamPlanRequestInvalid(str(exc)) from exc
        settings = read_user_settings(self._session_factory, user_id)
        record = _record(
            user_id,
            view,
            request,
            time_zone=settings.timezone,
            now=now,
            supersedes_plan_id=previous.plan_id,
            optimizer_override="rolling",
        )
        self._repository.supersede_and_save(
            user_id,
            previous.plan_id,
            record,
        )
        return record

    def latest(self, user_id: UserId) -> ExamPlanRecord | None:
        return self._repository.latest(user_id)

    def get(self, user_id: UserId, plan_id: UUID) -> ExamPlanRecord:
        record = self._repository.get(user_id, plan_id)
        if record is None:
            raise ExamPlanNotFound(plan_id)
        return record

    def is_stale(self, user_id: UserId, record: ExamPlanRecord) -> bool:
        """True when the current card scope no longer matches the plan snapshot."""
        request = _request_from_payload(
            record.request,
            scenario_id=str(record.result.get("scenario_id") or record.plan_id),
            plan_start_at=record.plan_start_at,
        )
        try:
            snapshot = build_memory_snapshot(
                self._session_factory,
                user_id,
                now=self._clock.now_utc(),
                scope=request.scope,
            )
        except (ExamOptimizerError, SnapshotUnavailable):
            return True
        return snapshot.source_fingerprint != record.snapshot_fingerprint

    # -- internals ---------------------------------------------------------

    def _run_and_save(
        self,
        user_id: UserId,
        request: ExamPlanRequest,
        *,
        now: datetime,
        supersedes_plan_id: UUID | None = None,
        previous_plan_id: UUID | None = None,
    ) -> ExamPlanRecord:
        try:
            view = optimize_for_user(
                self._session_factory,
                user_id,
                request,
                now=now,
            )
        except (ExamOptimizerError, SnapshotUnavailable, ScenarioInvalid) as exc:
            raise ExamPlanRequestInvalid(str(exc)) from exc
        settings = read_user_settings(self._session_factory, user_id)
        record = _record(
            user_id,
            view,
            request,
            time_zone=settings.timezone,
            now=now,
            supersedes_plan_id=supersedes_plan_id,
        )
        if previous_plan_id is None:
            self._repository.save(record)
        else:
            self._repository.supersede_and_save(
                user_id,
                previous_plan_id,
                record,
            )
        return record

    @staticmethod
    def _request(
        command: CreateExamPlanCommand,
        *,
        plan_start_at: datetime,
    ) -> ExamPlanRequest:
        scope = command.scope
        return ExamPlanRequest(
            scenario_id=command.scenario_id or str(uuid4()),
            exam_at=command.exam_at,
            plan_start_at=plan_start_at,
            daily_attempt_cap=command.daily_attempt_cap,
            total_attempt_cap=command.total_attempt_cap,
            allowed_study_dates=command.allowed_study_dates,
            blackout_dates=command.blackout_dates,
            optimizer=command.optimizer,
            scope=SnapshotScope(
                preset_ids=scope.preset_ids,
                deck_ids=scope.deck_ids,
                card_ids=scope.card_ids,
                tags=scope.tags,
                include_new_cards=scope.include_new_cards,
                exclude_card_ids=scope.exclude_card_ids,
            ),
        )


def _record(
    user_id: UserId,
    view: ExamPlanView,
    request: ExamPlanRequest,
    *,
    time_zone: str,
    now: datetime,
    supersedes_plan_id: UUID | None,
    optimizer_override: str | None = None,
) -> ExamPlanRecord:
    return ExamPlanRecord(
        plan_id=uuid4(),
        user_id=UUID(str(user_id)),
        status=view.status,
        exam_at=request.exam_at,
        plan_start_at=request.plan_start_at,
        time_zone=time_zone,
        optimizer=optimizer_override or request.optimizer,
        daily_attempt_cap=(
            None
            if request.daily_attempt_caps is not None
            else request.daily_attempt_cap
        ),
        request=_request_payload(request),
        result=view.to_dict(),
        snapshot_fingerprint=(
            view.source_fingerprint or view.snapshot_fingerprint
        ),
        engine_id=view.engine_id,
        engine_version=view.engine_version,
        memory_model_id=view.memory_model_id,
        memory_model_version=view.memory_model_version,
        created_at=now,
        supersedes_plan_id=supersedes_plan_id,
    )


def _iso(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).isoformat()


def _request_payload(request: ExamPlanRequest) -> dict[str, Any]:
    scope = request.scope
    return {
        "scenario_id": request.scenario_id,
        "exam_at": _iso(request.exam_at),
        "plan_start_at": _iso(request.plan_start_at),
        "daily_attempt_cap": request.daily_attempt_cap,
        "daily_attempt_caps": {
            day.isoformat(): count
            for day, count in (request.daily_attempt_caps or {}).items()
        },
        "total_attempt_cap": request.total_attempt_cap,
        "allowed_study_dates": (
            None
            if request.allowed_study_dates is None
            else [day.isoformat() for day in request.allowed_study_dates]
        ),
        "blackout_dates": [day.isoformat() for day in request.blackout_dates],
        "optimizer": request.optimizer,
        "scope": {
            "preset_ids": [str(value) for value in scope.preset_ids],
            "deck_ids": [str(value) for value in scope.deck_ids],
            "card_ids": [str(value) for value in scope.card_ids],
            "tags": list(scope.tags),
            "include_new_cards": scope.include_new_cards,
            "exclude_card_ids": [str(value) for value in scope.exclude_card_ids],
        },
    }


def _request_from_payload(
    payload: dict[str, Any],
    *,
    scenario_id: str,
    plan_start_at: datetime,
) -> ExamPlanRequest:
    scope_payload = cast(dict[str, Any], payload.get("scope") or {})
    daily_caps = cast(dict[str, int], payload.get("daily_attempt_caps") or {})
    allowed = payload.get("allowed_study_dates")
    return ExamPlanRequest(
        scenario_id=scenario_id,
        exam_at=datetime.fromisoformat(str(payload["exam_at"])),
        plan_start_at=plan_start_at,
        daily_attempt_cap=(
            None
            if payload.get("daily_attempt_cap") is None
            else int(payload["daily_attempt_cap"])
        ),
        daily_attempt_caps=(
            None
            if not daily_caps
            else {date.fromisoformat(day): int(count) for day, count in daily_caps.items()}
        ),
        total_attempt_cap=(
            None
            if payload.get("total_attempt_cap") is None
            else int(payload["total_attempt_cap"])
        ),
        allowed_study_dates=(
            None
            if allowed is None
            else tuple(date.fromisoformat(day) for day in allowed)
        ),
        blackout_dates=tuple(
            date.fromisoformat(day)
            for day in payload.get("blackout_dates") or []
        ),
        optimizer=cast(str, payload.get("optimizer") or "greedy"),
        scope=SnapshotScope(
            preset_ids=tuple(
                UUID(value) for value in scope_payload.get("preset_ids", [])
            ),
            deck_ids=tuple(
                UUID(value) for value in scope_payload.get("deck_ids", [])
            ),
            card_ids=tuple(
                UUID(value) for value in scope_payload.get("card_ids", [])
            ),
            tags=tuple(scope_payload.get("tags", [])),
            include_new_cards=bool(scope_payload.get("include_new_cards", True)),
            exclude_card_ids=tuple(
                UUID(value) for value in scope_payload.get("exclude_card_ids", [])
            ),
        ),
    )
