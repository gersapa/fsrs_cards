"""Review submission, preview, history, and statistics orchestration."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Protocol, cast
from uuid import UUID, uuid4

from fsrs_core.application.elapsed import elapsed_days as core_elapsed_days
from fsrs_core.application.review_service import ReviewService as CoreReviewService
from fsrs_core.application.stats_service import StatsService
from fsrs_core.domain.card import Card
from fsrs_core.domain.dto import ReviewPreview, ReviewResult
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.defaults import FSRS_DEFAULT_DECAY
from fsrs_core.kernel.enums import Rating, State
from fsrs_core.kernel.errors import (
    CardNotFound,
    ConcurrencyConflict,
    DuplicateReview,
    FsrsCoreError,
    PresetNotFound,
)
from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.scheduler_engine import SchedulerEngine
from fsrs_core.ports.unit_of_work import UnitOfWorkFactory

from fsrs_cards_api.modules.content.errors import (
    CardDefinitionNotFound,
    CardSuspended,
)
from fsrs_cards_api.modules.content.models import PresetRescheduleScope
from fsrs_cards_api.modules.content.ports import ScheduleChangeRecord
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.sessions.errors import (
    SessionItemNotFound,
    SessionItemNotPlanned,
    SessionNotActive,
    SessionNotFound,
)
from fsrs_cards_api.modules.sessions.models import ReviewSession
from fsrs_cards_api.modules.sessions.ports import (
    SessionReviewFactory,
    SessionReviewLogRepository,
    SessionUnitOfWork,
    SessionUnitOfWorkFactory,
)
from fsrs_cards_api.modules.sessions.service import SessionService
from fsrs_cards_api.shared.generation import library_generation

from .errors import (
    CramAlreadyGraded,
    PresentationConflict,
    PresentationNotAnswered,
    PresetRescheduleBusy,
    PresetRescheduleConflict,
    PresetRescheduleDisabled,
    PresetRescheduleProgressNotFound,
    ReviewNotFound,
    ReviewNotLatest,
    ReviewUndoConflict,
    ReviewUndoSessionClosed,
    ReviewUndoUnavailable,
)
from .forgetting_curve import CurveEngine, build_forgetting_curve
from .history_decay import decay_for_preset, decay_resolver
from .models import (
    CardFrameRow,
    CardHistoryBundle,
    CardStats,
    CramSubmission,
    CurveMode,
    CurveRange,
    ForgettingCurve,
    HistoryRescheduleItem,
    NextReviewRow,
    PresetRescheduleReport,
    ReviewHistoryRow,
    ReviewSubmission,
    ReviewUndo,
    StatsReport,
    SubmitReviewCommand,
)
from .presentation_service import PresentationService
from .reschedule_progress import (
    PresetRescheduleRegistry,
    RescheduleProgressSnapshot,
    valid_progress_id,
)

logger = logging.getLogger(__name__)

PRESET_RESCHEDULE_BATCH = 100


def _review_type(log: ReviewLog) -> str:
    """The revlog type the history dialog groups a review under."""

    if log.state_before in (State.NEW, State.LEARNING):
        return "Learning"
    if log.state_before is State.REVIEW:
        return "Relearning" if log.rating is Rating.AGAIN else "Review"
    return "Relearning"


class _RetrievabilityEngine(Protocol):
    def retrievability_at(
        self,
        stability: float,
        elapsed_days: int,
        decay: float,
    ) -> float: ...


def _card_stats(
    logs: Sequence[ReviewLog],
    changes: Sequence[ScheduleChangeRecord],
    card_state: State | None,
) -> CardStats:
    """Aggregate the per-card facts the Review stats sidebar shows.

    The caller already loaded every log for the card to build the history
    page, so this pass adds no second scan.
    """

    review_state_count = 0
    correct_review_count = 0
    durations: list[int] = []
    for log in logs:
        if log.state_before is State.REVIEW:
            review_state_count += 1
            if log.rating is not Rating.AGAIN:
                correct_review_count += 1
        if log.duration_ms is not None:
            durations.append(log.duration_ms)

    measured_count = len(durations)
    total_duration_ms = sum(durations)
    scheduled_interval_seconds: int | None = None
    if card_state is not None and card_state is not State.NEW and logs:
        scheduled_interval_seconds = max(0, logs[-1].scheduled_interval_seconds)

    return CardStats(
        review_state_count=review_state_count,
        correct_review_count=correct_review_count,
        postponement_count=sum(
            1 for change in changes if change.kind == "postponed"
        ),
        measured_count=measured_count,
        fastest_duration_ms=min(durations) if durations else None,
        slowest_duration_ms=max(durations) if durations else None,
        average_duration_ms=(
            total_duration_ms / measured_count if measured_count else None
        ),
        total_duration_ms=total_duration_ms,
        scheduled_interval_seconds=scheduled_interval_seconds,
    )


def _next_review_type(state: State) -> str:
    """The state the next repetition starts in, shown in the Next row."""

    if state is State.NEW:
        return "New"
    if state is State.REVIEW:
        return "Review"
    if state is State.LEARNING:
        return "Learning"
    return "Relearning"


def _review_retrievability(
    log: ReviewLog,
    engine: _RetrievabilityEngine,
    decay: float | None,
) -> float | None:
    """Recall probability just before the answer, evaluated by ``fsrs_core``.

    The first review of a card has no prior stability, so it has no estimate.
    """

    if log.stability_before is None or log.state_before is State.NEW:
        return None
    return engine.retrievability_at(
        log.stability_before,
        log.elapsed_engine_days,
        decay if decay is not None else -FSRS_DEFAULT_DECAY,
    )


def _close(left: float | None, right: float | None) -> bool:
    if left is None or right is None:
        return left is None and right is None
    return abs(left - right) <= 1e-9


def _card_matches_log_after(card: Card, log: ReviewLog) -> bool:
    """True when the stored card is still exactly the state this review wrote."""

    if card.state is not log.state_after or card.step != log.step_after:
        return False
    if not _close(card.stability, log.stability_after):
        return False
    if not _close(card.difficulty, log.difficulty_after):
        return False
    if card.last_review != log.review_time:
        return False
    expected_due = log.review_time + timedelta(seconds=log.scheduled_interval_seconds)
    return abs((card.due - expected_due).total_seconds()) <= 1


class ReviewSubmissionService:
    def __init__(
        self,
        *,
        fsrs_unit_of_work: UnitOfWorkFactory,
        reschedule_unit_of_work: UnitOfWorkFactory,
        session_unit_of_work: SessionUnitOfWorkFactory,
        session_review_factory: SessionReviewFactory,
        engine: SchedulerEngine,
        content: ContentService,
        sessions: SessionService,
        presentations: PresentationService,
        reschedule_progress: PresetRescheduleRegistry,
        clock: Clock,
    ) -> None:
        self._fsrs_uow = fsrs_unit_of_work
        self._reschedule_uow = reschedule_unit_of_work
        self._session_uow = session_unit_of_work
        self._session_review_factory = session_review_factory
        self._engine = engine
        self._content = content
        self._sessions = sessions
        self._presentations = presentations
        self._reschedule_progress = reschedule_progress
        self._clock = clock
        self._stats = StatsService(fsrs_unit_of_work, clock)

    # -- submission --------------------------------------------------------

    def _preflight(
        self,
        user_id: UserId,
        session_id: UUID,
        command: SubmitReviewCommand,
    ) -> tuple[bool, ReviewLogId, str, ReviewSession]:
        with self._session_uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None:
                raise SessionNotFound(session_id)
            item = uow.session_items.find_for_card(
                user_id,
                session.id,
                CardId(command.card_id),
            )
            if item is None:
                raise SessionItemNotFound(command.card_id)
            supplied_log = (
                ReviewLogId(command.review_log_id)
                if command.review_log_id is not None
                else None
            )
            retry = (
                item.status == "reviewed"
                and supplied_log is not None
                and item.log_id == supplied_log
            )
            if not retry and session.status != "active":
                raise SessionNotActive(session.status)
            if item.status != "planned" and not retry:
                raise SessionItemNotPlanned(item.id)
            if supplied_log is not None and not retry:
                if uow.review_logs.get(user_id, supplied_log) is not None:
                    raise DuplicateReview(supplied_log)
            source_kind = item.source_kind
        return retry, supplied_log or ReviewLogId(uuid4()), source_kind, session

    def _validate_presentation(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        log_id: ReviewLogId,
    ) -> None:
        if command.presentation_id is None:
            return
        presentation = self._presentations.get(
            user_id,
            command.presentation_id,
        )
        if presentation.card_id != command.card_id:
            raise PresentationConflict("presentation belongs to another card")
        if presentation.answered_at is None:
            raise PresentationNotAnswered()
        if (
            presentation.review_log_id is not None
            and presentation.review_log_id != log_id
        ):
            raise PresentationConflict("presentation is linked to another review")

    def submit(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
    ) -> ReviewSubmission:
        if command.bypass_limits and command.session_id is not None:
            raise ValueError("bypass_limits is only valid for a sessionless review")
        if command.session_id is None:
            return self._submit_stream(user_id, command)
        return self._submit_in_session(
            user_id,
            command,
            session_id=command.session_id,
        )

    def _submit_in_session(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        session_id: UUID,
    ) -> ReviewSubmission:
        _retry, log_id, source_kind, session = self._preflight(
            user_id,
            session_id,
            command,
        )
        self._validate_presentation(user_id, command, log_id)
        review_at = command.at or self._clock.now_utc()
        deck_override, daily_claim = self._content.card_deck_options(
            user_id,
            command.card_id,
            at=review_at,
            pool_policy=(
                session.limit_pool_policy if session.mode == "normal" else None
            ),
        )

        def hook(uow: SessionUnitOfWork) -> None:
            item = uow.session_items.find_for_card(
                user_id,
                session_id,
                CardId(command.card_id),
            )
            if item is None:
                raise SessionItemNotFound(command.card_id)
            if not _retry:
                if uow.cards.get(user_id, CardId(command.card_id)) is None:
                    raise CardNotFound(command.card_id)
                if not uow.card_definitions.is_active_for_card(
                    user_id, command.card_id
                ):
                    raise CardDefinitionNotFound(command.card_id)
                if uow.card_suspensions.is_suspended(
                    user_id, command.card_id
                ):
                    raise CardSuspended(command.card_id)
            if not uow.session_items.mark_reviewed(
                user_id,
                item.id,
                log_id=log_id,
                reviewed_at=review_at,
            ):
                raise SessionItemNotPlanned(item.id)
            if command.presentation_id is not None and not (
                uow.presentation_links.link_review_log(
                    user_id,
                    command.presentation_id,
                    log_id=log_id,
                    linked_at=review_at,
                )
            ):
                raise PresentationConflict("presentation could not be linked")
            session = uow.sessions.get(user_id, session_id)
            if session is not None and session.status == "active":
                completed = uow.session_items.counts(user_id, session_id).planned == 0
                if completed:
                    uow.sessions.save(
                        user_id,
                        replace(
                            session,
                            status="ended" if completed else session.status,
                            ended_reason=(
                                "completed" if completed else session.ended_reason
                            ),
                            ended_at=review_at if completed else session.ended_at,
                            updated_at=review_at,
                        ),
                    )

        factory = self._session_review_factory.with_hook(
            hook,
            bypass_claims=source_kind in ("ahead", "filtered"),
            daily_claim=daily_claim,
        )
        # Captured before the commit: the post-review state can be patched only
        # when the cached state came from this exact generation.
        pre_generation = library_generation()
        result = self._submit_with_factory(
            user_id,
            command,
            factory=factory,
            log_id=log_id,
            review_at=review_at,
            deck_override=deck_override,
        )
        if source_kind in ("ahead", "filtered") and not _retry:
            self._ensure_item_linked(
                user_id,
                command,
                session_id=session_id,
                log_id=log_id,
                review_at=review_at,
            )
        if not _retry:
            self._apply_leech(user_id, command, result)
            self._apply_sibling_burial(user_id, command, result)
        state = self._sessions.state_after_review(
            user_id,
            session_id,
            command.card_id,
            expected_generation=pre_generation,
        )
        return ReviewSubmission(result=result, state=state)

    def _submit_stream(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        first_of_day: tuple[CardId, StudyDay] | None = None,
    ) -> ReviewSubmission:
        """Submit a review with no session membership or source-kind tag."""
        log_id = (
            ReviewLogId(command.review_log_id)
            if command.review_log_id is not None
            else ReviewLogId(uuid4())
        )
        retry = False
        if command.review_log_id is not None:
            with self._fsrs_uow() as uow:
                retry = uow.review_logs.get(user_id, log_id) is not None
        if not retry:
            content = self._content.card_contents(
                user_id,
                (CardId(command.card_id),),
            ).get(CardId(command.card_id))
            if content is None:
                raise CardDefinitionNotFound(command.card_id)
            if self._content.is_card_suspended(user_id, command.card_id):
                raise CardSuspended(command.card_id)
        self._validate_presentation(user_id, command, log_id)
        review_at = command.at or self._clock.now_utc()
        deck_override, daily_claim = self._content.card_deck_options(
            user_id,
            command.card_id,
            at=review_at,
            derive_adhoc_pool_policy=True,
        )

        def hook(uow: SessionUnitOfWork) -> None:
            if first_of_day is not None and cast(
                SessionReviewLogRepository,
                uow.review_logs,
            ).has_log_for_card_on_day(
                user_id,
                first_of_day[0],
                first_of_day[1],
                exclude_log_id=log_id,
            ):
                raise CramAlreadyGraded()
            if command.presentation_id is not None and not (
                uow.presentation_links.link_review_log(
                    user_id,
                    command.presentation_id,
                    log_id=log_id,
                    linked_at=review_at,
                )
            ):
                raise PresentationConflict("presentation could not be linked")

        factory = self._session_review_factory.with_hook(
            hook,
            bypass_claims=command.bypass_limits,
            daily_claim=daily_claim,
        )
        result = self._submit_with_factory(
            user_id,
            command,
            factory=factory,
            log_id=log_id,
            review_at=review_at,
            deck_override=deck_override,
        )
        if command.presentation_id is not None and retry:
            self._ensure_presentation_linked(
                user_id,
                command,
                log_id=log_id,
                review_at=review_at,
            )
        if not retry:
            self._apply_leech(user_id, command, result)
            self._apply_sibling_burial(user_id, command, result)
        return ReviewSubmission(result=result, state=None)

    def submit_cram(
        self,
        user_id: UserId,
        *,
        card_id: UUID,
        rating: int,
        duration_ms: int | None = None,
        presentation_id: UUID | None = None,
        review_log_id: UUID | None = None,
        at: datetime | None = None,
    ) -> CramSubmission:
        """Grade a Cram card, scheduling only the first log of its study day.

        The first grade of the day is a real review with a bypassed daily
        claim. Every later grade that day is practice-only: the card and the
        review log are left untouched, and the FSRS preview is returned so the
        UI can show what the schedule would have been.
        """
        review_at = at or self._clock.now_utc()
        with self._session_uow() as uow:
            settings = uow.settings.get(user_id)
            if settings is None:
                raise SessionNotActive("user settings are missing")
            day = settings.calendar.study_day(review_at)

        content = self._content.card_contents(
            user_id,
            (CardId(card_id),),
        ).get(CardId(card_id))
        if content is None:
            raise CardDefinitionNotFound(card_id)
        if self._content.is_card_suspended(user_id, card_id):
            raise CardSuspended(card_id)

        command = SubmitReviewCommand(
            session_id=None,
            card_id=card_id,
            rating=rating,
            duration_ms=duration_ms,
            review_log_id=review_log_id,
            presentation_id=presentation_id,
            at=review_at,
            bypass_limits=True,
        )
        try:
            submission = self._submit_stream(
                user_id,
                command,
                first_of_day=(CardId(card_id), day),
            )
        except CramAlreadyGraded:
            return self._cram_practice(user_id, card_id, rating, review_at)
        except ConcurrencyConflict:
            if self._has_log_for_day(user_id, card_id, day):
                return self._cram_practice(user_id, card_id, rating, review_at)
            raise
        return CramSubmission(
            scheduled=True,
            card=submission.result.card,
            rating=rating,
            result=submission.result,
        )

    def _has_log_for_day(
        self,
        user_id: UserId,
        card_id: UUID,
        day: StudyDay,
    ) -> bool:
        with self._session_uow() as uow:
            return cast(
                SessionReviewLogRepository,
                uow.review_logs,
            ).has_log_for_card_on_day(
                user_id,
                CardId(card_id),
                day,
            )

    def _cram_practice(
        self,
        user_id: UserId,
        card_id: UUID,
        rating: int,
        review_at: datetime,
    ) -> CramSubmission:
        preview = self.preview(user_id, card_id, at=review_at)
        outcome = preview.outcomes.get(Rating(rating))
        if outcome is None:
            raise ValueError(f"Unsupported rating: {rating}")
        with self._fsrs_uow() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
        if card is None:
            raise CardDefinitionNotFound(card_id)
        return CramSubmission(
            scheduled=False,
            card=card,
            rating=rating,
            preview=outcome,
        )

    def _submit_with_factory(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        factory: UnitOfWorkFactory,
        log_id: ReviewLogId,
        review_at: datetime,
        deck_override: float | None,
    ) -> ReviewResult:
        service = CoreReviewService(
            factory,
            self._engine,
            self._clock,
        )
        result = service.submit(
            user_id,
            CardId(command.card_id),
            Rating(command.rating),
            expected_version=command.expected_version,
            at=review_at,
            duration_ms=command.duration_ms,
            review_log_id=log_id,
            deck_retention_override=deck_override,
        )
        return self._with_persisted_log(user_id, result)

    def _with_persisted_log(
        self,
        user_id: UserId,
        result: ReviewResult,
    ) -> ReviewResult:
        """Return the result with the row's allocated append sequence.

        A reset zeroes ``reps`` but keeps the logs, so the SQL repository may
        move a new log past the card's existing maximum sequence. The core
        returns its pre-insert log object, so read the persisted row back.
        """

        with self._fsrs_uow() as uow:
            persisted = uow.review_logs.get(user_id, result.log.id)
        if persisted is None or persisted.sequence == result.log.sequence:
            return result
        return replace(result, log=persisted)

    # -- full-history reschedule -------------------------------------------

    def reschedule_from_history(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
        *,
        require_preset_id: UUID | None = None,
    ) -> list[HistoryRescheduleItem]:
        """Replay each card's full review history and save the replayed state.

        This is the native FSRS Helper-style reschedule. It never appends a
        review log and never writes ``card_schedule_changes``; the core service
        saves the replayed stability, difficulty, and due date with cas. Only
        review-state cards are eligible. When ``require_preset_id`` is given,
        cards whose scheduling preset no longer matches are skipped instead of
        replayed, so a card moved while a bulk run is in flight is left alone.
        The returned list preserves the input order and reports per-card
        outcomes, so one bad card does not abort the batch.
        """

        ids = tuple(dict.fromkeys(CardId(card_id) for card_id in card_ids))
        if not ids:
            return []

        active, suspended, buried = self._content.card_membership(user_id, ids)
        contexts = self._content.card_contexts(user_id, ids)
        service = CoreReviewService(self._reschedule_uow, self._engine, self._clock)
        items: list[HistoryRescheduleItem] = []

        for card_id in ids:
            if card_id not in active:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=None,
                        new_due=None,
                        old_stability=None,
                        new_stability=None,
                        old_difficulty=None,
                        new_difficulty=None,
                        message="Card is not active.",
                    )
                )
                continue
            if card_id in suspended:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=None,
                        new_due=None,
                        old_stability=None,
                        new_stability=None,
                        old_difficulty=None,
                        new_difficulty=None,
                        message="Card is suspended.",
                    )
                )
                continue
            if card_id in buried:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=None,
                        new_due=None,
                        old_stability=None,
                        new_stability=None,
                        old_difficulty=None,
                        new_difficulty=None,
                        message="Card is buried.",
                    )
                )
                continue

            with self._fsrs_uow() as uow:
                before = uow.cards.get(user_id, card_id)
            if before is None:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=None,
                        new_due=None,
                        old_stability=None,
                        new_stability=None,
                        old_difficulty=None,
                        new_difficulty=None,
                        message="Card was not found.",
                    )
                )
                continue
            if (
                require_preset_id is not None
                and before.preset_id != require_preset_id
            ):
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=before.due,
                        new_due=None,
                        old_stability=before.stability,
                        new_stability=None,
                        old_difficulty=before.difficulty,
                        new_difficulty=None,
                        message="Card is in another preset.",
                    )
                )
                continue
            if before.state is not State.REVIEW:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=before.due,
                        new_due=None,
                        old_stability=before.stability,
                        new_stability=None,
                        old_difficulty=before.difficulty,
                        new_difficulty=None,
                        message="Only review-state cards are rescheduled.",
                    )
                )
                continue

            context = contexts.get(card_id)
            override = (
                context.deck_retention_override if context is not None else None
            )
            try:
                after = service.reschedule(
                    user_id,
                    card_id,
                    deck_retention_override=override,
                )
            except (CardNotFound, FsrsCoreError) as exc:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="failed",
                        old_due=before.due,
                        new_due=None,
                        old_stability=before.stability,
                        new_stability=None,
                        old_difficulty=before.difficulty,
                        new_difficulty=None,
                        message=str(exc),
                    )
                )
                continue

            if after.due > before.due:
                outcome = "postponed"
            elif after.due < before.due:
                outcome = "advanced"
            else:
                outcome = "unchanged"
            items.append(
                HistoryRescheduleItem(
                    card_id=card_id,
                    outcome=outcome,
                    old_due=before.due,
                    new_due=after.due,
                    old_stability=before.stability,
                    new_stability=after.stability,
                    old_difficulty=before.difficulty,
                    new_difficulty=after.difficulty,
                )
            )

        return items

    # -- preset-scoped reschedule ------------------------------------------

    def preset_reschedule_preview(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> PresetRescheduleScope:
        """The preset's switch, version, and eligible-card breakdown."""

        return self._content.preset_reschedule_scope(user_id, preset_id)

    def preset_reschedule_progress(
        self,
        user_id: UserId,
        preset_id: UUID,
        progress_id: str,
    ) -> RescheduleProgressSnapshot:
        snapshot = self._reschedule_progress.snapshot(
            user_id,
            preset_id,
            progress_id,
        )
        if snapshot is None:
            raise PresetRescheduleProgressNotFound(progress_id)
        return snapshot

    def cancel_preset_reschedule(
        self,
        user_id: UserId,
        preset_id: UUID,
        progress_id: str,
    ) -> RescheduleProgressSnapshot:
        snapshot = self._reschedule_progress.request_cancel(
            user_id,
            preset_id,
            progress_id,
        )
        if snapshot is None:
            raise PresetRescheduleProgressNotFound(progress_id)
        return snapshot

    def preset_reschedule(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        expected_preset_version: int,
        progress_id: str,
    ) -> PresetRescheduleReport:
        """Replay every active review card whose preset matches, in batches.

        The run is cancellable between batches and keeps completed cards. It
        stops without touching the remaining cards when the preset version
        changes (for example a mid-run optimize) or the switch is turned off.
        No review log, schedule-change row, or session row is written.
        """

        if not valid_progress_id(progress_id):
            raise PresetRescheduleConflict("Invalid progress identifier.")

        scope = self._content.preset_reschedule_scope(user_id, preset_id)
        if not scope.reschedule_on_change:
            raise PresetRescheduleDisabled(preset_id)
        if scope.preset_version != expected_preset_version:
            raise PresetRescheduleConflict(
                "The preset changed. Reload it and try again."
            )

        eligible = scope.counts.review_scope
        if not self._reschedule_progress.begin(
            user_id,
            preset_id,
            progress_id,
            total=eligible,
        ):
            raise PresetRescheduleBusy(
                self._reschedule_progress.active_for_user(user_id)
            )

        status = "completed"
        reason: str | None = None
        message: str | None = None
        outcomes = {
            "postponed": 0,
            "advanced": 0,
            "unchanged": 0,
            "skipped": 0,
            "failed": 0,
        }
        processed = 0
        after: UUID | None = None

        try:
            while True:
                version, enabled = self._content.preset_reschedule_guard(
                    user_id,
                    preset_id,
                )
                if version != expected_preset_version:
                    status, reason = "stopped", "preset_changed"
                    message = "The preset changed; the run stopped early."
                    break
                if not enabled:
                    status, reason = "stopped", "disabled"
                    message = "Reschedule on change was turned off."
                    break
                if self._reschedule_progress.cancel_requested(
                    user_id,
                    progress_id,
                ):
                    status, reason = "cancelled", "cancelled"
                    break

                card_ids = self._content.preset_reschedule_page(
                    user_id,
                    preset_id,
                    after=after,
                    limit=PRESET_RESCHEDULE_BATCH,
                )
                if not card_ids:
                    break
                after = card_ids[-1]

                for item in self.reschedule_from_history(
                    user_id,
                    card_ids,
                    require_preset_id=preset_id,
                ):
                    processed += 1
                    if item.outcome in outcomes:
                        outcomes[item.outcome] += 1
                    else:
                        outcomes["failed"] += 1
                    self._reschedule_progress.record(
                        user_id,
                        progress_id,
                        item.outcome,
                    )
        except PresetNotFound:
            status, reason = "stopped", "preset_changed"
            message = "The preset was deleted; the run stopped early."
        except Exception:  # noqa: BLE001 - keep completed cards, report failure
            logger.exception("Preset reschedule failed")
            status, reason = "failed", "error"
            message = "The reschedule stopped unexpectedly."

        self._reschedule_progress.finish(
            user_id,
            progress_id,
            phase="done" if status == "completed" else status,
            message=message,
        )
        return PresetRescheduleReport(
            preset_id=preset_id,
            preset_version=expected_preset_version,
            status=status,
            reason=reason,
            eligible=eligible,
            processed=processed,
            postponed=outcomes["postponed"],
            advanced=outcomes["advanced"],
            unchanged=outcomes["unchanged"],
            skipped=outcomes["skipped"],
            failed=outcomes["failed"],
            message=message,
        )

    def _apply_leech(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        result: ReviewResult,
    ) -> None:
        if not (
            result.log.rating is Rating.AGAIN
            and result.log.state_before is State.REVIEW
        ):
            return
        try:
            action = self._content.apply_leech_action(
                user_id,
                command.card_id,
                lapses=result.card.lapses,
            )
        except Exception:  # noqa: BLE001 - never fail a committed review
            logger.exception("Leech action failed after review")
            return
        if action is None:
            return
        try:
            with self._session_uow() as uow:
                uow.undo.set_leech_action(user_id, result.log.id, action)
                uow.commit()
        except Exception:  # noqa: BLE001 - undo just cannot reverse the leech
            logger.exception("Leech action could not be recorded for undo")

    def _apply_sibling_burial(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        result: ReviewResult,
    ) -> None:
        """Bury same-note siblings after the first grade of the study day."""
        log = result.log
        interday = (
            log.state_before in (State.LEARNING, State.RELEARNING)
            and log.elapsed_study_days > 0
        )
        if (
            log.state_before is not State.NEW
            and log.state_before is not State.REVIEW
            and not interday
        ):
            return
        try:
            with self._session_uow() as uow:
                if cast(
                    SessionReviewLogRepository,
                    uow.review_logs,
                ).has_log_for_card_on_day(
                    user_id,
                    CardId(command.card_id),
                    log.study_day,
                    exclude_log_id=log.id,
                ):
                    return
            self._content.bury_review_siblings(
                user_id,
                command.card_id,
                log_id=log.id,
                state_before=log.state_before,
                interday=interday,
                study_day=log.study_day,
            )
        except Exception:  # noqa: BLE001 - never fail a committed review
            logger.exception("Sibling burial failed after review")

    def _ensure_presentation_linked(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        log_id: ReviewLogId,
        review_at: datetime,
    ) -> None:
        if command.presentation_id is None:
            return
        with self._session_uow() as uow:
            if uow.presentation_links.link_review_log(
                user_id,
                command.presentation_id,
                log_id=log_id,
                linked_at=review_at,
            ):
                uow.commit()

    def _ensure_item_linked(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        session_id: UUID,
        log_id: ReviewLogId,
        review_at: datetime,
    ) -> None:
        """Recover the item link if an idempotent log pre-existed the commit."""
        with self._session_uow() as uow:
            item = uow.session_items.find_for_card(
                user_id,
                session_id,
                CardId(command.card_id),
            )
            if item is None or item.status != "planned":
                return
            if not uow.session_items.mark_reviewed(
                user_id,
                item.id,
                log_id=log_id,
                reviewed_at=review_at,
            ):
                return
            if command.presentation_id is not None:
                uow.presentation_links.link_review_log(
                    user_id,
                    command.presentation_id,
                    log_id=log_id,
                    linked_at=review_at,
                )
            session = uow.sessions.get(user_id, session_id)
            if session is not None and session.status == "active":
                counts = uow.session_items.counts(user_id, session_id)
                if counts.planned == 0:
                    uow.sessions.save(
                        user_id,
                        replace(
                            session,
                            status="ended",
                            ended_reason="completed",
                            ended_at=review_at,
                            updated_at=review_at,
                        ),
                    )
            uow.commit()

    # -- undo --------------------------------------------------------------

    def undo(self, user_id: UserId, log_id: UUID) -> ReviewUndo:
        """Restore the card and remove its latest review in one transaction.

        The undo is available only for the card's latest review, only while the
        card still matches what that review wrote, and only while the review is
        still open for undo: an active or paused session, or a session that
        completed with this review and has no competing active session. The
        review disappears from history, statistics, exports, and the daily
        allowance because the log row is removed.
        """

        now = self._clock.now_utc()
        with self._session_uow() as uow:
            log = uow.review_logs.get(user_id, ReviewLogId(log_id))
            if log is None:
                raise ReviewNotFound(log_id)
            card = uow.cards.get(user_id, log.card_id)
            if card is None:
                raise ReviewUndoConflict("The card no longer exists")
            # ``sequence`` is the card's append order and is unique per card,
            # including after a reset. ``reps`` is the FSRS counter and is
            # zeroed by a reset, so the highest sequence identifies the latest
            # review even when ``reps`` is smaller.
            latest = cast(
                SessionReviewLogRepository, uow.review_logs
            ).latest_sequence(user_id, card.id)
            if latest is None or latest != log.sequence:
                raise ReviewNotLatest()
            if not _card_matches_log_after(card, log):
                raise ReviewUndoConflict()
            snapshot = uow.undo.get_snapshot(user_id, log.id)
            if snapshot is None:
                raise ReviewUndoUnavailable()

            item = uow.session_items.find_by_log(user_id, log.id)
            session = None
            reopen = False
            if item is not None:
                session = uow.sessions.get(user_id, item.session_id)
                if session is None:
                    raise SessionNotFound(item.session_id)
                if uow.sessions.exists_after(
                    user_id,
                    created_at=session.created_at,
                    exclude_session_id=session.id,
                ):
                    raise ReviewUndoSessionClosed(
                        "Another session was started after this one; "
                        "this review cannot be undone"
                    )
                if session.status == "ended":
                    if session.ended_reason != "completed":
                        raise ReviewUndoSessionClosed()
                    active = uow.sessions.get_active(user_id)
                    if active is not None and active.id != session.id:
                        raise ReviewUndoSessionClosed(
                            "Another session is active; this review cannot be undone"
                        )
                    reopen = True
                elif session.status not in ("active", "paused"):
                    raise ReviewUndoSessionClosed()

            lapsed = (
                1
                if log.rating is Rating.AGAIN and log.state_before is State.REVIEW
                else 0
            )
            lapses_before = card.lapses - lapsed
            if lapses_before < 0:
                raise ReviewUndoConflict()
            # The core increments ``reps`` by one for every review, so the
            # pre-review counter is one lower. This stays correct after a reset
            # (0) and for truncated histories whose sequence is ahead of reps.
            reps_before = card.reps - 1
            if reps_before < 0:
                raise ReviewUndoConflict()
            if log.state_before is State.NEW:
                if reps_before != 0:
                    raise ReviewUndoConflict()
            elif reps_before < 1:
                raise ReviewUndoConflict()
            restored = Card(
                id=card.id,
                user_id=user_id,
                preset_id=card.preset_id,
                state=log.state_before,
                step=log.step_before,
                stability=log.stability_before,
                difficulty=log.difficulty_before,
                due=snapshot.due_before,
                last_review=snapshot.last_review_before,
                created_at=card.created_at,
                updated_at=now,
                reps=reps_before,
                lapses=lapses_before,
                retention_override=card.retention_override,
                version=card.version,
            )
            saved = uow.cards.save(user_id, restored, expected_version=card.version)
            uow.presentation_links.reset_for_log(user_id, log.id)
            if item is not None:
                if not uow.session_items.revert_review(
                    user_id,
                    item.id,
                    updated_at=now,
                ):
                    raise ReviewUndoConflict(
                        "The session item changed since this review"
                    )
                if reopen and session is not None:
                    uow.sessions.save(
                        user_id,
                        replace(
                            session,
                            status="active",
                            ended_reason=None,
                            ended_at=None,
                            updated_at=now,
                        ),
                    )
            if not uow.undo.delete_review(user_id, log.id):
                raise ReviewUndoConflict("The review could not be removed")
            uow.commit()

        if snapshot.leech_action is not None:
            try:
                self._content.reverse_leech_action(
                    user_id,
                    log.card_id,
                    snapshot.leech_action,
                )
            except Exception:  # noqa: BLE001 - undo already committed
                logger.exception("Leech reversal failed after undo")

        state = (
            self._sessions.get_session_state(user_id, item.session_id)
            if item is not None
            else None
        )
        return ReviewUndo(log=log, card=saved, session=state)

    # -- preview and history ----------------------------------------------

    def preview(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        at: datetime | None = None,
    ) -> ReviewPreview:
        deck_override = self._content.deck_retention_override(user_id, card_id)
        service = CoreReviewService(self._fsrs_uow, self._engine, self._clock)
        return service.preview(
            user_id,
            CardId(card_id),
            at=at,
            deck_retention_override=deck_override,
        )

    def history(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        limit: int = 50,
    ) -> tuple[ReviewLog, ...]:
        with self._fsrs_uow() as uow:
            logs = uow.review_logs.list_for_card(
                user_id,
                CardId(card_id),
                ascending=False,
                limit=max(1, min(limit, 200)),
            )
            return tuple(logs)

    def history_rows(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        limit: int = 50,
    ) -> tuple[ReviewHistoryRow, ...]:
        return self.history_bundle(user_id, card_id, limit=limit).rows

    def history_bundle(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        limit: int = 50,
    ) -> CardHistoryBundle:
        """Build one history page and the full-history stats in one scan."""
        resolved_limit = max(1, min(limit, 200))
        with self._content.unit_of_work() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
            logs = tuple(
                uow.review_logs.list_for_card(
                    user_id,
                    CardId(card_id),
                    ascending=True,
                    limit=None,
                )
            )
            presets = {preset.id: preset for preset in uow.presets.list_for_user(user_id)}
            changes = uow.schedule_changes.list_for_card(user_id, card_id)
            optimizations = {
                preset_id: tuple(uow.optimizations.list_for_preset(user_id, preset_id))
                for preset_id in presets
            }
            card_state = card.state if card is not None else None

        stats = _card_stats(logs, changes, card_state)
        if not logs:
            return CardHistoryBundle(rows=(), stats=stats)

        decay_for_log = decay_resolver(presets, optimizations)

        # Cumulative lapses and the explicit postponements since the previous
        # review are historical facts, so they are computed over the whole
        # history and only then sliced to the requested page.
        rows: list[ReviewHistoryRow] = []
        lapses = 0
        episode_reps = 0
        next_change = 0
        for index, log in enumerate(logs):
            previous = logs[index - 1] if index > 0 else None
            # `sequence` continues past a reset, but reps restart when the card
            # is reviewed from NEW again, matching the Next row's counter.
            if log.state_before is State.NEW:
                episode_reps = 1
            else:
                episode_reps += 1
            previous_time = previous.review_time if previous is not None else None
            # The interval that owns this repetition's due date was scheduled
            # by the previous review. A reset returns the card to NEW and
            # re-dates it, so the old interval no longer owns anything.
            previous_scheduled_interval_seconds = (
                previous.scheduled_interval_seconds
                if previous is not None and log.state_before is not State.NEW
                else None
            )
            postponements = 0
            while (
                next_change < len(changes)
                and changes[next_change].created_at <= log.review_time
            ):
                change = changes[next_change]
                if change.kind == "postponed" and (
                    previous_time is None or change.created_at > previous_time
                ):
                    postponements += 1
                next_change += 1
            if log.rating is Rating.AGAIN and log.state_before is State.REVIEW:
                lapses += 1
            rows.append(
                ReviewHistoryRow(
                    log=log,
                    reps=episode_reps,
                    lapses=lapses,
                    postponements=postponements,
                    previous_scheduled_interval_seconds=previous_scheduled_interval_seconds,
                    retrievability=None,
                    review_type=_review_type(log),
                )
            )

        selected = rows[-resolved_limit:]
        enriched = [
            replace(
                row,
                retrievability=_review_retrievability(
                    row.log,
                    cast(_RetrievabilityEngine, self._engine),
                    decay_for_log(row.log),
                ),
            )
            for row in selected
        ]
        enriched.reverse()
        return CardHistoryBundle(rows=tuple(enriched), stats=stats)

    def forgetting_curve(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        range_: CurveRange,
        mode: CurveMode,
    ) -> ForgettingCurve:
        """The card's sampled recall history and forecast, read-only.

        The curve is built over the full log history, not the history page, so
        a range may reach further back than the dialog's visible rows.
        """

        with self._content.unit_of_work() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
            if card is None:
                raise CardNotFound(card_id)
            logs = tuple(
                uow.review_logs.list_for_card(
                    user_id,
                    CardId(card_id),
                    ascending=True,
                    limit=None,
                )
            )
            presets = {preset.id: preset for preset in uow.presets.list_for_user(user_id)}
            optimizations = {
                preset_id: tuple(uow.optimizations.list_for_preset(user_id, preset_id))
                for preset_id in presets
            }

        preset = presets.get(card.preset_id)
        tail_decay = (
            decay_for_preset(preset.scheduler.parameters)
            if preset is not None
            else -FSRS_DEFAULT_DECAY
        )
        return build_forgetting_curve(
            card=card,
            logs=logs,
            range_=range_,
            mode=mode,
            now=self._clock.now_utc(),
            engine=cast(CurveEngine, self._engine),
            decay_for=decay_resolver(presets, optimizations),
            tail_decay=tail_decay,
        )

    def next_review_row(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> NextReviewRow:
        """The schedule the card is currently waiting on.

        This is the history dialog's synthetic ``Next`` row: the due instant,
        the interval that produced it, and the memory state a future review
        will start from. It is read-only and never schedules anything.
        """

        with self._content.unit_of_work() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
            if card is None:
                raise CardNotFound(card_id)
            presets = {preset.id: preset for preset in uow.presets.list_for_user(user_id)}
            changes = uow.schedule_changes.list_for_card(user_id, card_id)
            last_logs = uow.review_logs.list_for_card(
                user_id,
                CardId(card_id),
                ascending=False,
                limit=1,
            )
            settings = uow.settings.get(user_id)
            frame_records = uow.browser.records_for_ids(user_id, (card_id,))
            frame_record = frame_records[0] if frame_records else None

        last_log = last_logs[0] if last_logs else None
        frame: CardFrameRow | None = None
        if frame_record is not None:
            calendar = settings.calendar if settings is not None else None
            added_day = (
                calendar.study_day(frame_record.created_at).value
                if calendar is not None
                else frame_record.created_at.date()
            )
            edited_day = (
                calendar.study_day(frame_record.updated_at).value
                if calendar is not None
                else frame_record.updated_at.date()
            )
            frame = CardFrameRow(
                added_day=added_day,
                edited_day=edited_day,
                first_review_day=frame_record.first_review_day,
                last_review_day=frame_record.last_review_day,
            )
        # The next due lies in the future, so render it with the clock offset
        # the calendar will use then (DST included), not the last review's.
        next_offset: int | None = None
        if settings is not None:
            calendar = settings.calendar
            delta = calendar.tz.utcoffset(card.due)
            if delta is not None:
                next_offset = int(delta.total_seconds() // 60)
        if next_offset is None and last_log is not None:
            next_offset = last_log.utc_offset_minutes
        since = last_log.review_time if last_log is not None else card.created_at
        postponements = sum(
            1
            for change in changes
            if change.kind == "postponed" and change.created_at > since
        )

        # The ideal interval is the one the last review scheduled. It is not
        # `due - last_review`, because a review card's due instant is the next
        # day-start, so a 2-day interval would otherwise read as 1 day.
        scheduled_interval_seconds: int | None = None
        if card.state is not State.NEW and last_log is not None:
            scheduled_interval_seconds = max(
                0,
                last_log.scheduled_interval_seconds,
            )

        retrievability: float | None = None
        if (
            card.state is not State.NEW
            and card.stability is not None
            and card.last_review is not None
        ):
            # Evaluate the wait with the same rule a real review uses: raw
            # wall-clock floor loses a day when due is clamped to day-start.
            if settings is not None:
                _, elapsed_days = core_elapsed_days(
                    card,
                    card.due,
                    settings.calendar,
                )
            else:
                elapsed_days = max(
                    0,
                    int((card.due - card.last_review).total_seconds() // 86_400),
                )
            preset = presets.get(card.preset_id)
            decay = (
                decay_for_preset(preset.scheduler.parameters)
                if preset is not None
                else -FSRS_DEFAULT_DECAY
            )
            retrievability = cast(_RetrievabilityEngine, self._engine).retrievability_at(
                card.stability,
                elapsed_days,
                decay,
            )

        return NextReviewRow(
            card_id=card_id,
            state=int(card.state),
            due=card.due,
            last_review=card.last_review,
            # The Next row describes the repetition that is still to come.
            reps=card.reps + 1,
            lapses=card.lapses,
            stability=card.stability,
            difficulty=card.difficulty,
            scheduled_interval_seconds=scheduled_interval_seconds,
            postponements=postponements,
            retrievability=retrievability,
            review_type=_next_review_type(card.state),
            utc_offset_minutes=next_offset,
            frame=frame,
        )

    # -- statistics --------------------------------------------------------

    def stats_summary(
        self,
        user_id: UserId,
        *,
        from_day: StudyDay | None = None,
        to_day: StudyDay | None = None,
    ) -> StatsReport:
        summary = self._stats.summary(
            user_id,
            from_day=from_day,
            to_day=to_day,
        )
        with self._session_uow() as uow:
            breakdown = dict(
                uow.session_items.breakdown(
                    user_id,
                    from_day=summary.retention.from_day,
                    to_day=summary.retention.to_day,
                )
            )
        total_reviews = sum(day.reviews for day in summary.workload.days)
        untagged = total_reviews - sum(breakdown.values())
        if untagged > 0:
            breakdown["normal"] = breakdown.get("normal", 0) + untagged
        return StatsReport(summary=summary, kind_breakdown=breakdown)
