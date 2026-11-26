"""Application service for advisory exam plans."""

from __future__ import annotations

import threading
from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime
from typing import Any, cast
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_day import StudyDay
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
    evaluate_policy_for_user,
    optimize_for_user,
    read_completed_card_ids,
    read_progress_ledger,
    read_user_settings,
    rolling_replan_for_user,
)
from fsrs_cards_api.infrastructure.exam_planning import (
    ExamPlanRecord,
    GradeModelArtifactRecord,
    SqlExamPlanRepository,
    SqlGradeModelRepository,
)
from fsrs_cards_api.modules.sessions.ports import (
    OptimizerQueue,
    OptimizerQueuePlan,
    OptimizerReplanOptions,
)
from fsrs_cards_api.shared.generation import library_generation

from .errors import (
    ExamPlanNotFound,
    ExamPlanRequestInvalid,
    ExamPlanSuperseded,
)
from .models import CreateExamPlanCommand, ExamPlanAdvisory


class ExamPlanService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        repository: SqlExamPlanRepository,
        clock: Clock,
    ) -> None:
        self._session_factory = session_factory
        self._repository = repository
        self._grade_models = SqlGradeModelRepository(session_factory)
        self._clock = clock
        self._eval_cache: dict[tuple[UserId, UUID, int], _Evaluation] = {}
        self._eval_guard = threading.Lock()

    def create(self, user_id: UserId, command: CreateExamPlanCommand) -> ExamPlanRecord:
        now = self._clock.now_utc()
        request = self._request(
            command,
            plan_start_at=command.plan_start_at or now,
        )
        return self._run_and_save(user_id, request, now=now)

    def create_from_policy(
        self,
        user_id: UserId,
        command: CreateExamPlanCommand,
        *,
        options: PolicyComparisonOptions | None = None,
    ) -> ExamPlanRecord:
        """Create an active plan from one evaluated strategy result."""
        now = self._clock.now_utc()
        request = replace(
            self._request(command, plan_start_at=command.plan_start_at or now),
            policy=command.policy,
            policy_options=options,
        )
        previous = self._repository.latest(user_id)
        return self._run_and_save(
            user_id,
            request,
            now=now,
            supersedes_plan_id=None if previous is None else previous.plan_id,
            previous_plan_id=None if previous is None else previous.plan_id,
        )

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
        view = self._compute_rolling(
            user_id,
            request,
            now=now,
            since=previous.created_at,
            existing_plan_id=previous.plan_id,
            options=options,
        )
        settings = read_user_settings(self._session_factory, user_id)
        record = _record(
            user_id,
            view,
            request,
            time_zone=settings.timezone,
            now=now,
            supersedes_plan_id=previous.plan_id,
            optimizer_override=request.policy or "rolling",
        )
        self._repository.supersede_and_save(
            user_id,
            previous.plan_id,
            record,
        )
        return record

    def build_live_replan(
        self,
        user_id: UserId,
        *,
        anchor_plan_id: UUID,
        options: OptimizerReplanOptions,
    ) -> OptimizerQueuePlan:
        """Build and save one live plan from a session's budget anchor.

        The plan is computed from the anchor, not the latest queue plan: the
        stored request keeps the original attempt cap, so a chained replan would
        otherwise under-count usage and over-allocate today. The saved row
        supersedes the current chain tip with a compare-and-set.
        """
        anchor = self._repository.get(user_id, anchor_plan_id)
        if anchor is None:
            return _empty_queue_plan("plan_unavailable")
        now = self._clock.now_utc()
        request = _request_from_payload(
            anchor.request,
            scenario_id=str(uuid4()),
            plan_start_at=now,
        )
        try:
            view = self._compute_rolling(
                user_id,
                request,
                now=now,
                since=anchor.created_at,
                existing_plan_id=anchor.plan_id,
                options=PolicyComparisonOptions(
                    evaluation_rollouts=options.evaluation_rollouts,
                    search_rollouts=options.search_rollouts,
                    search_seed=options.search_seed,
                    evaluation_seed=options.evaluation_seed,
                ),
            )
        except ExamPlanRequestInvalid:
            return _empty_queue_plan("compute_failed")
        if view.status not in ("feasible", "partial"):
            return _empty_queue_plan("plan_not_actionable")
        settings = read_user_settings(self._session_factory, user_id)
        today = settings.calendar.study_day(now)
        day = next(
            (
                item
                for item in view.days
                if item.study_date == today.value.isoformat()
            ),
            None,
        )
        if day is None:
            return _empty_queue_plan("no_plan_today")
        try:
            card_ids = tuple(
                CardId(UUID(str(action.card_id))) for action in day.actions
            )
        except ValueError:
            return _empty_queue_plan("compute_failed")
        if not card_ids:
            return _empty_queue_plan("today_complete")
        tip = self._repository.latest(user_id)
        record = _record(
            user_id,
            view,
            request,
            time_zone=settings.timezone,
            now=now,
            supersedes_plan_id=None if tip is None else tip.plan_id,
            optimizer_override="rolling",
        )
        try:
            if tip is None:
                self._repository.save(record)
            else:
                self._repository.supersede_and_save(
                    user_id,
                    tip.plan_id,
                    record,
                )
        except ExamPlanSuperseded:
            return _empty_queue_plan("plan_superseded")
        return OptimizerQueuePlan(
            plan_id=record.plan_id,
            created_at=record.created_at,
            status=view.status,
            snapshot_fingerprint=record.snapshot_fingerprint,
            card_ids=card_ids,
            attempt_cap=day.attempt_cap,
            reason=None,
        )

    def _compute_rolling(
        self,
        user_id: UserId,
        request: ExamPlanRequest,
        *,
        now: datetime,
        since: datetime,
        existing_plan_id: UUID,
        options: PolicyComparisonOptions | None,
    ) -> ExamPlanView:
        stored = self._stored_grade_model(user_id, request)
        try:
            return rolling_replan_for_user(
                self._session_factory,
                user_id,
                request,
                now=now,
                since=since,
                existing_plan_id=existing_plan_id,
                options=options,
                policy=request.policy or "FULLY_OPTIMIZED",
                personalized_model=request.personalized_model,
                stored_model_json=None if stored is None else stored.model,
                stored_disclosure=(
                    None if stored is None else stored.disclosure
                ),
            )
        except (ExamOptimizerError, SnapshotUnavailable, ScenarioInvalid) as exc:
            raise ExamPlanRequestInvalid(str(exc)) from exc

    def latest(self, user_id: UserId) -> ExamPlanRecord | None:
        return self._repository.latest(user_id)

    def get(self, user_id: UserId, plan_id: UUID) -> ExamPlanRecord:
        record = self._repository.get(user_id, plan_id)
        if record is None:
            raise ExamPlanNotFound(plan_id)
        return record

    def advisory(
        self,
        user_id: UserId,
        record: ExamPlanRecord,
    ) -> ExamPlanAdvisory:
        """Next recommended card and budget for the advisory mode.

        The normal review queue and submission path are unchanged; this only
        reports a re-validated recommendation from today's plan.
        """
        evaluation = self._evaluate(user_id, record)
        return ExamPlanAdvisory(
            stale=evaluation.stale,
            next_action=evaluation.action,
            reason=evaluation.reason,
            budget=evaluation.budget,
        )

    def today_queue(
        self,
        user_id: UserId,
        *,
        plan_id: UUID | None,
    ) -> OptimizerQueue:
        """Today's validated optimizer queue, or a typed fallback reason."""
        if plan_id is None:
            record = self._repository.latest(user_id)
            if record is None:
                return OptimizerQueue(
                    plan_id=None,
                    card_ids=(),
                    attempt_cap=None,
                    attempts_used=0,
                    plan_created_at=None,
                    snapshot_fingerprint=None,
                    study_day=None,
                    completed_reviews=0,
                    fallback_reason="no_plan",
                )
        else:
            record = self._repository.get(user_id, plan_id)
            if record is None:
                raise ExamPlanNotFound(plan_id)
            if record.superseded_at is not None:
                raise ExamPlanRequestInvalid("The plan has already been superseded.")
        evaluation = self._evaluate(user_id, record)
        return OptimizerQueue(
            plan_id=record.plan_id,
            card_ids=(
                tuple(CardId(UUID(value)) for value in evaluation.card_ids)
                if evaluation.reason is None
                else ()
            ),
            attempt_cap=evaluation.cap,
            attempts_used=evaluation.used,
            plan_created_at=record.created_at,
            snapshot_fingerprint=evaluation.snapshot_fingerprint,
            study_day=evaluation.today,
            completed_reviews=evaluation.completed_reviews,
            fallback_reason=evaluation.reason,
        )

    def _evaluate(
        self,
        user_id: UserId,
        record: ExamPlanRecord,
    ) -> _Evaluation:
        key = (user_id, record.plan_id, library_generation())
        with self._eval_guard:
            cached = self._eval_cache.get(key)
        if cached is not None:
            return cached
        evaluation = self._evaluate_uncached(user_id, record)
        with self._eval_guard:
            if len(self._eval_cache) >= 16:
                self._eval_cache.clear()
            self._eval_cache[key] = evaluation
        return evaluation

    def _evaluate_uncached(
        self,
        user_id: UserId,
        record: ExamPlanRecord,
    ) -> _Evaluation:
        now = self._clock.now_utc()
        settings = read_user_settings(self._session_factory, user_id)
        today = settings.calendar.study_day(now)
        request = _request_from_payload(
            record.request,
            scenario_id=str(record.result.get("scenario_id") or record.plan_id),
            plan_start_at=record.plan_start_at,
        )
        try:
            snapshot = build_memory_snapshot(
                self._session_factory,
                user_id,
                now=now,
                scope=request.scope,
            )
        except (ExamOptimizerError, SnapshotUnavailable):
            return _Evaluation(
                record=record,
                today=today,
                stale=True,
                reason="snapshot_unavailable",
                budget=None,
                action=None,
                card_ids=(),
                cap=None,
                used=0,
                snapshot_fingerprint=None,
                completed_reviews=0,
            )
        stale = snapshot.source_fingerprint != record.snapshot_fingerprint
        ledger = read_progress_ledger(
            self._session_factory,
            user_id,
            since=record.created_at,
            snapshot_fingerprint=snapshot.fingerprint(),
            existing_plan_id=record.plan_id,
        )
        completed = read_completed_card_ids(
            self._session_factory,
            user_id,
            since=record.created_at,
        )
        day = next(
            (
                item
                for item in record.result.get("days", [])
                if item.get("study_date") == today.value.isoformat()
            ),
            None,
        )
        used = ledger.attempts_used_by_study_day.get(today.value, 0)
        cap = None if day is None else day.get("attempt_cap")
        budget = (
            None
            if day is None
            else {
                "study_date": today.value.isoformat(),
                "attempts_used": used,
                "attempts_allowed": cap,
                "remaining": (None if cap is None else max(0, int(cap) - used)),
                "completed_reviews": len(ledger.completed_review_ids),
            }
        )

        def result(
            *,
            stale: bool,
            reason: str | None,
            action: dict[str, Any] | None = None,
            card_ids: tuple[str, ...] = (),
        ) -> _Evaluation:
            return _Evaluation(
                record=record,
                today=today,
                stale=stale,
                reason=reason,
                budget=budget,
                action=action,
                card_ids=card_ids,
                cap=cap,
                used=used,
                snapshot_fingerprint=snapshot.fingerprint(),
                completed_reviews=len(ledger.completed_review_ids),
            )

        if stale:
            return result(stale=True, reason="stale")
        if record.status not in ("feasible", "partial"):
            return result(stale=False, reason="plan_not_actionable")
        if day is None:
            return result(stale=False, reason="no_plan_today")
        if cap is not None and used >= int(cap):
            return result(stale=False, reason="budget_exhausted")
        cards = {card.card_id: card for card in snapshot.cards}
        eligible = _eligible_actions(
            list(day.get("actions", [])),
            cards,
            completed,
        )
        if not eligible:
            return result(stale=False, reason="today_complete")
        remaining = None if cap is None else max(0, int(cap) - used)
        selected = eligible if remaining is None else eligible[:remaining]
        return result(
            stale=False,
            reason=None,
            action=_action_view(eligible[0], cards),
            card_ids=tuple(str(action.get("card_id")) for action in selected),
        )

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
        stored = self._stored_grade_model(user_id, request)
        stored_model = None if stored is None else stored.model
        stored_disclosure = None if stored is None else stored.disclosure
        try:
            if request.policy is not None:
                view = evaluate_policy_for_user(
                    self._session_factory,
                    user_id,
                    request,
                    now=now,
                    policy=request.policy,
                    options=request.policy_options,
                    personalized_model=request.personalized_model,
                    stored_model_json=stored_model,
                    stored_disclosure=stored_disclosure,
                )
            else:
                view = optimize_for_user(
                    self._session_factory,
                    user_id,
                    request,
                    now=now,
                    personalized_model=request.personalized_model,
                    stored_model_json=stored_model,
                    stored_disclosure=stored_disclosure,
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
            optimizer_override=request.policy,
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

    def _stored_grade_model(
        self,
        user_id: UserId,
        request: ExamPlanRequest,
    ) -> GradeModelArtifactRecord | None:
        artifact_id = request.grade_model_artifact_id
        if artifact_id is None:
            return None
        record = self._grade_models.get(user_id, artifact_id)
        if record is None:
            raise ExamPlanRequestInvalid(
                "The selected grade model is not available for this profile."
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
            daily_attempt_caps=command.daily_attempt_caps,
            total_attempt_cap=command.total_attempt_cap,
            allowed_study_dates=command.allowed_study_dates,
            blackout_dates=command.blackout_dates,
            optimizer=command.optimizer,
            personalized_model=command.personalized_model,
            grade_model_artifact_id=command.grade_model_artifact_id,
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
    disclosure = view.grade_model or {}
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
        grade_model_id=_optional_text(disclosure.get("model_id")),
        grade_model_version=_optional_text(disclosure.get("model_version")),
        grade_model_source=_optional_text(disclosure.get("source")),
        grade_model_artifact_hash=_optional_text(
            disclosure.get("artifact_hash")
        ),
        grade_model_label=_optional_text(disclosure.get("label")),
        grade_model_personalized=disclosure.get("personalized") is True,
        created_at=now,
        supersedes_plan_id=supersedes_plan_id,
    )


def _optional_text(value: object) -> str | None:
    return None if value is None else str(value)


def _empty_queue_plan(reason: str) -> OptimizerQueuePlan:
    return OptimizerQueuePlan(
        plan_id=None,
        created_at=None,
        status=None,
        snapshot_fingerprint=None,
        card_ids=(),
        attempt_cap=None,
        reason=reason,
    )


@dataclass(frozen=True, slots=True)
class _Evaluation:
    record: ExamPlanRecord
    today: StudyDay
    stale: bool
    reason: str | None
    budget: dict[str, Any] | None
    action: dict[str, Any] | None
    card_ids: tuple[str, ...]
    cap: int | None
    used: int
    snapshot_fingerprint: str | None
    completed_reviews: int


def _eligible_actions(
    actions: list[dict[str, Any]],
    cards: Mapping[str, Any],
    completed: set[str],
) -> list[dict[str, Any]]:
    eligible: list[dict[str, Any]] = []
    seen: set[str] = set()
    for action in actions:
        card_id = str(action.get("card_id") or "")
        if not card_id or card_id in seen:
            continue
        card = cards.get(card_id)
        if card is None or card.suspended or card.buried or card_id in completed:
            continue
        seen.add(card_id)
        eligible.append(action)
    return eligible


def _action_view(
    action: dict[str, Any],
    cards: Mapping[str, Any],
) -> dict[str, Any]:
    card_id = str(action.get("card_id") or "")
    card = cards.get(card_id)
    due = getattr(card, "due_at", None)
    return {
        "card_id": card_id,
        "plan_order": int(
            action.get("plan_order", action.get("priority", 1))
        ),
        "estimated_marginal_gain": action.get("estimated_marginal_gain"),
        "due_at": None if due is None else due.isoformat(),
    }


def _next_action(
    actions: list[dict[str, Any]],
    cards: Mapping[str, Any],
    completed: set[str],
) -> dict[str, Any] | None:
    eligible = _eligible_actions(actions, cards, completed)
    if not eligible:
        return None
    return _action_view(eligible[0], cards)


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
        "personalized_model": request.personalized_model,
        "grade_model_artifact_id": (
            None
            if request.grade_model_artifact_id is None
            else str(request.grade_model_artifact_id)
        ),
        "policy": request.policy,
        "policy_options": (
            None
            if request.policy_options is None
            else request.policy_options.to_dict()
        ),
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
    policy_options_payload = payload.get("policy_options")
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
        personalized_model=bool(payload.get("personalized_model", False)),
        grade_model_artifact_id=(
            None
            if payload.get("grade_model_artifact_id") is None
            else UUID(str(payload["grade_model_artifact_id"]))
        ),
        policy=cast(str | None, payload.get("policy")),
        policy_options=(
            None
            if not isinstance(policy_options_payload, dict)
            else PolicyComparisonOptions(
                **cast(dict[str, Any], policy_options_payload)
            )
        ),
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
            include_new_cards=bool(scope_payload.get("include_new_cards", False)),
            exclude_card_ids=tuple(
                UUID(value) for value in scope_payload.get("exclude_card_ids", [])
            ),
        ),
    )
