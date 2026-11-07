"""Application service wrapping exam_revision's Planner."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from exam_revision.adapters.fsrs_retrieval import FsrsRetrievalModel
from exam_revision.application.planner import Planner, review_days_for_target
from exam_revision.domain.errors import PlanNotFound
from exam_revision.domain.models import (
    ExamTarget,
    Plan,
    PlanId,
    PlanRequest,
    PlanResult,
    PlanVersion,
    RevisionScope,
)
from exam_revision.domain.policies import ReplanReason
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import CardId, PresetId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.infrastructure.planning.reader import SqlPlanningReader
from fsrs_cards_api.infrastructure.planning.repositories import SqlPlanRepository
from fsrs_cards_api.infrastructure.planning.serialization import result_summary_to_dict
from fsrs_cards_api.modules.content.models import CardFilter
from fsrs_cards_api.modules.content.service import ContentService

from .errors import PlanRequestInvalid
from .models import CreatePlanCommand, PlanMetadata


class PlanningService:
    def __init__(
        self,
        reader: SqlPlanningReader,
        repository: SqlPlanRepository,
        content: ContentService,
        clock: Clock,
    ) -> None:
        self._reader = reader
        self._repository = repository
        self._content = content
        self._clock = clock

    # -- request building --------------------------------------------------

    def _scope_cards(
        self,
        user_id: UserId,
        command: CreatePlanCommand,
    ) -> tuple[CardId, ...]:
        scope = command.scope
        if not scope.deck_ids:
            return tuple(scope.card_ids)
        resolved: set[CardId] = set()
        for deck_id in scope.deck_ids:
            resolved |= set(
                self._content.scope_card_ids(
                    user_id,
                    CardFilter(
                        deck_ids=(deck_id,),
                        include_subdecks=scope.include_subdecks,
                    ),
                )
            )
        if scope.card_ids:
            resolved &= set(scope.card_ids)
        if not resolved:
            # RevisionScope uses an empty card_ids tuple to mean "all cards", so
            # an explicitly empty deck must select a card that cannot exist.
            return (CardId(UUID(int=0)),)
        return tuple(sorted(resolved, key=str))

    def _resolve_window(
        self,
        settings: UserSettings,
        target: ExamTarget,
        *,
        start_day: StudyDay | None,
        available_days: int | None,
        include_target_day: bool,
    ) -> tuple[StudyDay, int]:
        if start_day is not None and available_days is not None:
            raise PlanRequestInvalid(
                "provide either start_day or available_days, not both"
            )
        if start_day is not None:
            return (
                start_day,
                max(
                    0,
                    review_days_for_target(
                        target,
                        start_day,
                        settings=settings,
                        include_target_day=include_target_day,
                    ),
                ),
            )
        if available_days is not None:
            target_day = settings.calendar.study_day(target.at_utc)
            last_day = (
                target_day
                if include_target_day
                else target_day.add_days(-1)
            )
            return last_day.add_days(1 - available_days), available_days
        start_day = settings.calendar.study_day(self._clock.now_utc())
        return (
            start_day,
            max(
                0,
                review_days_for_target(
                    target,
                    start_day,
                    settings=settings,
                    include_target_day=include_target_day,
                ),
            ),
        )

    @staticmethod
    def _resolve_blackouts(
        start_day: StudyDay,
        available_days: int,
        count: int,
    ) -> tuple[StudyDay, ...]:
        if count < 0:
            raise PlanRequestInvalid(
                "blackout_before_target_days must be non-negative"
            )
        if count == 0:
            return ()
        if count >= available_days:
            if available_days <= 0:
                raise PlanRequestInvalid(
                    "blackout_before_target_days must be 0 when the "
                    "revision window has no days"
                )
            raise PlanRequestInvalid(
                f"blackout of {count} day(s) must be fewer than the "
                f"{available_days}-day revision window "
                f"(maximum {available_days - 1})"
            )
        return tuple(
            start_day.add_days(offset)
            for offset in range(available_days - count, available_days)
        )

    def _build_request(
        self,
        user_id: UserId,
        command: CreatePlanCommand,
    ) -> PlanRequest:
        target_at = command.target_at
        if target_at.tzinfo is None:
            target_at = target_at.replace(tzinfo=UTC)
        settings = self._reader.get_settings(user_id)
        target = ExamTarget(
            at_utc=target_at,
            timezone=command.target_timezone,
            label=command.label,
        )
        start_day, available_days = self._resolve_window(
            settings,
            target,
            start_day=command.start_day,
            available_days=command.available_days,
            include_target_day=command.include_target_day,
        )
        blackout_days = self._resolve_blackouts(
            start_day,
            available_days,
            command.blackout_before_target_days,
        )
        return PlanRequest(
            user_id=user_id,
            target=target,
            start_day=start_day,
            available_days=available_days,
            target_retention=command.target_retention,
            include_target_day=command.include_target_day,
            time_per_day_minutes=command.time_per_day_minutes,
            scope=RevisionScope(
                preset_ids=tuple(PresetId(value) for value in command.scope.preset_ids),
                card_ids=self._scope_cards(user_id, command),
                tags=tuple(command.scope.tags),
                include_new_cards=command.scope.include_new_cards,
                exclude_card_ids=tuple(command.scope.exclude_card_ids),
            ),
            blackout_days=blackout_days,
            session_time_local=command.session_time_local,
            allow_second_pass=command.allow_second_pass,
            max_reviews_per_day=command.max_reviews_per_day,
        )

    def _planner(self, user_id: UserId, request: PlanRequest) -> Planner:
        presets = self._reader.get_presets(user_id, request.scope.preset_ids)
        retrieval = FsrsRetrievalModel(presets)
        return Planner(
            self._reader,
            retrieval,
            repository=self._repository,
            clock=self._clock,
        )

    # -- public API --------------------------------------------------------

    def resolve_window(
        self,
        user_id: UserId,
        *,
        target_at: datetime,
        start_day: StudyDay | None,
        available_days: int | None,
        include_target_day: bool,
    ) -> tuple[StudyDay, int, StudyDay]:
        """Resolve the start/day pair without creating or saving a plan."""
        if target_at.tzinfo is None:
            target_at = target_at.replace(tzinfo=UTC)
        settings = self._reader.get_settings(user_id)
        # The preview only uses the settings calendar; the target timezone is
        # create-time metadata and cannot affect the study-day window.
        target = ExamTarget(
            at_utc=target_at,
            timezone=settings.timezone,
            label=None,
        )
        resolved_start, resolved_days = self._resolve_window(
            settings,
            target,
            start_day=start_day,
            available_days=available_days,
            include_target_day=include_target_day,
        )
        target_day = settings.calendar.study_day(target_at)
        return resolved_start, resolved_days, target_day

    def create_plan(self, user_id: UserId, command: CreatePlanCommand) -> PlanResult:
        request = self._build_request(user_id, command)
        planner = self._planner(user_id, request)
        result = planner.generate_plan(request)
        self._repository.save_plan(result.plan)
        self._repository.save_diff(
            user_id,
            result.plan.plan_id,
            result.plan.version,
            result.diff,
        )
        self._repository.save_result_summary(
            user_id,
            result.plan.plan_id,
            result.plan.version,
            result_summary_to_dict(result),
        )
        return result

    def replan(
        self,
        user_id: UserId,
        plan_id: UUID,
        *,
        reason: ReplanReason | None = None,
    ) -> PlanResult:
        previous = self._repository.get_plan(user_id, PlanId(plan_id))
        if previous is None:
            raise PlanNotFound(str(plan_id))
        planner = self._planner(user_id, previous.request)
        result = planner.replan(
            user_id,
            PlanId(plan_id),
            reason=reason,
        )
        self._repository.save_plan(result.plan)
        self._repository.save_diff(
            user_id,
            result.plan.plan_id,
            result.plan.version,
            result.diff,
        )
        self._repository.save_result_summary(
            user_id,
            result.plan.plan_id,
            result.plan.version,
            result_summary_to_dict(result),
        )
        return result

    def latest_plan(self, user_id: UserId) -> Plan | None:
        return self._repository.latest_plan(user_id)

    def latest_bundle(
        self,
        user_id: UserId,
    ) -> tuple[Plan, dict[str, object] | None, PlanMetadata] | None:
        return self._repository.latest_plan_bundle(user_id)

    def get_bundle(
        self,
        user_id: UserId,
        plan_id: UUID,
    ) -> tuple[Plan, dict[str, object] | None, PlanMetadata] | None:
        return self._repository.get_plan_bundle(user_id, PlanId(plan_id))

    def get_plan(self, user_id: UserId, plan_id: UUID) -> Plan:
        plan = self._repository.get_plan(user_id, PlanId(plan_id))
        if plan is None:
            raise PlanNotFound(str(plan_id))
        return plan

    def list_versions(self, user_id: UserId) -> tuple[PlanVersion, ...]:
        return tuple(self._repository.list_versions(user_id))

    def latest_meta(self, user_id: UserId) -> PlanMetadata | None:
        return self._repository.latest_plan_meta(user_id)

    def get_meta(self, user_id: UserId, plan_id: UUID) -> PlanMetadata | None:
        return self._repository.get_plan_meta(user_id, plan_id)

    def resolve_stale(
        self,
        user_id: UserId,
        plan_id: UUID,
        *,
        resolution: str,
    ) -> PlanResult | None:
        if resolution == "continue":
            self._repository.resolve_stale(user_id, plan_id, resolution="continue")
            return None
        if resolution == "replan":
            return self.replan(user_id, plan_id, reason=ReplanReason.MANUAL)
        raise ValueError(f"unknown stale resolution: {resolution}")

    # -- staleness hook (called after ahead/filtered reviews) -------------

    def on_review(
        self,
        user_id: UserId,
        card_id: UUID,
        source_kind: str,
        original_due: datetime,
        at: datetime,
    ) -> None:
        if source_kind not in ("ahead", "filtered"):
            return
        meta = self._repository.latest_plan_meta(user_id)
        if meta is None:
            return
        plan_id = PlanId(meta.plan_id)
        if source_kind == "filtered":
            self._repository.mark_stale(
                user_id,
                plan_id,
                reason="filtered_review",
                at=at,
            )
            return

        planned_days = self._repository.planned_days_for_card(
            user_id,
            plan_id,
            CardId(card_id),
        )
        if not planned_days:
            self._repository.mark_stale(
                user_id,
                plan_id,
                reason="ahead_outside_plan",
                at=at,
            )
            return
        settings = self._reader.get_settings(user_id)
        original_day: StudyDay = settings.calendar.study_day(original_due)
        if original_day != planned_days[0]:
            self._repository.mark_stale(
                user_id,
                plan_id,
                reason="ahead_due_mismatch",
                at=at,
            )


__all__ = ["PlanningService"]
