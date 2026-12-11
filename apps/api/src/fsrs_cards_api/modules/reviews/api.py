"""Review submission, preview, card history, and statistics endpoints."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fsrs_core.kernel.ids import CardId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.content.api import (
    get_card_burial,
    get_card_flag,
    get_card_importance,
    get_card_retention,
    get_card_suspension,
)
from fsrs_cards_api.modules.content.errors import CardDefinitionNotFound
from fsrs_cards_api.modules.reviews.models import (
    CurveMode,
    CurveRange,
    SubmitReviewCommand,
)
from fsrs_cards_api.modules.reviews.presentation_service import PresentationService
from fsrs_cards_api.modules.reviews.schemas import (
    AnswerPresentationSchema,
    CardContextOut,
    CramGradeOut,
    CramGradeSchema,
    ForgettingCurveOut,
    HistoryRescheduleOut,
    HistoryRescheduleSchema,
    NextReviewOut,
    PresentationOut,
    PresetReschedulePreviewOut,
    PresetRescheduleProgressOut,
    PresetRescheduleReportOut,
    PresetRescheduleSchema,
    PreviewOut,
    ReviewHistoryRowOut,
    ServePresentationSchema,
    StatsSummaryOut,
    SubmitReviewOut,
    SubmitReviewSchema,
    UndoReviewOut,
    card_stats_out,
    cram_grade_out,
    forgetting_curve_out,
    history_reschedule_out,
    next_review_out,
    presentation_out,
    preset_reschedule_preview_out,
    preset_reschedule_progress_out,
    preset_reschedule_report_out,
    preview_out,
    review_history_row_out,
    stats_summary_out,
    submit_review_out,
    undo_review_out,
)
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.schemas import (
    SessionCardContentOut,
    card_content_out,
)
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["reviews"])


def _service(context: ContextDep) -> ReviewSubmissionService:
    return context.review_service


def _presentations(context: ContextDep) -> PresentationService:
    return context.presentation_service


ServiceDep = Annotated[ReviewSubmissionService, Depends(_service)]
PresentationServiceDep = Annotated[PresentationService, Depends(_presentations)]


@router.post(
    "/presentations",
    response_model=PresentationOut,
    status_code=status.HTTP_201_CREATED,
)
def serve_presentation(
    payload: ServePresentationSchema,
    user: LocalUserDep,
    service: PresentationServiceDep,
) -> PresentationOut:
    return presentation_out(
        service.serve(user, payload.card_id, payload.session_id)
    )


@router.get("/presentations/{presentation_id}", response_model=PresentationOut)
def get_presentation(
    presentation_id: UUID,
    user: LocalUserDep,
    service: PresentationServiceDep,
) -> PresentationOut:
    return presentation_out(service.get(user, presentation_id))


@router.post(
    "/presentations/{presentation_id}/answer",
    response_model=PresentationOut,
)
def answer_presentation(
    presentation_id: UUID,
    payload: AnswerPresentationSchema,
    user: LocalUserDep,
    service: PresentationServiceDep,
) -> PresentationOut:
    selected = payload.selected_option_ids
    if not selected and payload.selected_option_id is not None:
        selected = [payload.selected_option_id]
    return presentation_out(
        service.answer(
            user,
            presentation_id,
            selected_option_ids=selected,
        )
    )


@router.post("/reviews", response_model=SubmitReviewOut)
def submit_review(
    payload: SubmitReviewSchema,
    user: LocalUserDep,
    service: ServiceDep,
    include: Annotated[Literal["full", "delta"], Query()] = "full",
) -> SubmitReviewOut:
    submission = service.submit(
        user,
        SubmitReviewCommand(
            session_id=payload.session_id,
            card_id=payload.card_id,
            rating=payload.rating,
            expected_version=payload.expected_version,
            duration_ms=payload.duration_ms,
            review_log_id=payload.review_log_id,
            presentation_id=payload.presentation_id,
            bypass_limits=payload.bypass_limits,
        ),
    )
    return submit_review_out(
        submission.result, submission.state, include=include
    )


@router.post("/reviews/cram", response_model=CramGradeOut)
def cram_review(
    payload: CramGradeSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> CramGradeOut:
    """Grade a Cram card; only the first grade of the study day schedules."""
    return cram_grade_out(
        service.submit_cram(
            user,
            card_id=payload.card_id,
            rating=payload.rating,
            duration_ms=payload.duration_ms,
            presentation_id=payload.presentation_id,
            review_log_id=payload.review_log_id,
        )
    )


@router.post("/reviews/{log_id}/undo", response_model=UndoReviewOut)
def undo_review(
    log_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> UndoReviewOut:
    return undo_review_out(service.undo(user, log_id))


@router.get("/reviews/preview", response_model=PreviewOut)
def preview_review(
    card_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> PreviewOut:
    return preview_out(service.preview(user, card_id))


@router.get(
    "/cards/{card_id}/history",
    response_model=list[ReviewHistoryRowOut],
)
def card_history(
    card_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[ReviewHistoryRowOut]:
    return [
        review_history_row_out(row)
        for row in service.history_rows(user, card_id, limit=limit)
    ]


@router.get(
    "/cards/{card_id}/history/next",
    response_model=NextReviewOut,
)
def next_review(
    card_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> NextReviewOut:
    """The schedule the card is currently waiting on (the Next row)."""

    return next_review_out(service.next_review_row(user, card_id))


@router.get(
    "/cards/{card_id}/forgetting-curve",
    response_model=ForgettingCurveOut,
)
def card_forgetting_curve(
    card_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
    curve_range: Annotated[CurveRange, Query(alias="range")] = "all",
    mode: Annotated[CurveMode, Query()] = "first",
) -> ForgettingCurveOut:
    """Sampled recall history and forecast for the card's history dialog.

    Read-only: the series is computed from stored review logs and the FSRS
    engine, and never writes cards, logs, or schedules.
    """

    return forgetting_curve_out(
        card_id,
        service.forgetting_curve(user, card_id, range_=curve_range, mode=mode),
    )


@router.get("/review/cards/{card_id}/context", response_model=CardContextOut)
def review_card_context(
    card_id: UUID,
    context: ContextDep,
    user: LocalUserDep,
) -> CardContextOut:
    """Read every per-card detail the Review panel needs in one request."""
    content = context.content_service
    reviews = _service(context)
    bundle = reviews.history_bundle(user, card_id, limit=5)
    return CardContextOut(
        preview=preview_review(card_id, user, reviews),
        history=[review_history_row_out(row) for row in bundle.rows],
        stats=card_stats_out(bundle.stats),
        flag=get_card_flag(card_id, user, content),
        burial=get_card_burial(card_id, user, content),
        suspension=get_card_suspension(card_id, user, content),
        importance=get_card_importance(card_id, user, content),
        retention=get_card_retention(card_id, user, content),
    )


@router.get(
    "/review/cards/{card_id}/content",
    response_model=SessionCardContentOut,
)
def review_card_content(
    card_id: UUID,
    context: ContextDep,
    user: LocalUserDep,
) -> SessionCardContentOut:
    """Render one card for a read-only preview, including suspended or buried.

    Quick Find previews any card the learner can still find in search, so this
    never consults a review queue and writes nothing. Scheduling eligibility is
    a grading concern; a deleted card is a 404.
    """
    key = CardId(card_id)
    content = context.content_service.card_contents(user, (key,)).get(key)
    if content is None:
        raise CardDefinitionNotFound(card_id)
    return card_content_out(content)


@router.post("/cards/reschedule-history", response_model=HistoryRescheduleOut)
def reschedule_cards_from_history(
    payload: HistoryRescheduleSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> HistoryRescheduleOut:
    """Replay full review history for the selected cards and save the result."""

    return history_reschedule_out(
        service.reschedule_from_history(user, payload.card_ids)
    )


@router.get(
    "/presets/{preset_id}/reschedule/preview",
    response_model=PresetReschedulePreviewOut,
)
def preset_reschedule_preview(
    preset_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> PresetReschedulePreviewOut:
    """The preset's switch, version, and eligible reschedule counts."""

    return preset_reschedule_preview_out(
        service.preset_reschedule_preview(user, preset_id)
    )


@router.post(
    "/presets/{preset_id}/reschedule",
    response_model=PresetRescheduleReportOut,
)
def preset_reschedule(
    preset_id: UUID,
    payload: PresetRescheduleSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> PresetRescheduleReportOut:
    """Replay every active review card under the preset, in batches."""

    return preset_reschedule_report_out(
        service.preset_reschedule(
            user,
            preset_id,
            expected_preset_version=payload.expected_preset_version,
            progress_id=payload.progress_id,
        )
    )


@router.get(
    "/presets/{preset_id}/reschedule/progress/{progress_id}",
    response_model=PresetRescheduleProgressOut,
)
def preset_reschedule_progress(
    preset_id: UUID,
    progress_id: str,
    user: LocalUserDep,
    service: ServiceDep,
) -> PresetRescheduleProgressOut:
    return preset_reschedule_progress_out(
        service.preset_reschedule_progress(user, preset_id, progress_id)
    )


@router.post(
    "/presets/{preset_id}/reschedule/progress/{progress_id}/cancel",
    response_model=PresetRescheduleProgressOut,
)
def cancel_preset_reschedule(
    preset_id: UUID,
    progress_id: str,
    user: LocalUserDep,
    service: ServiceDep,
) -> PresetRescheduleProgressOut:
    return preset_reschedule_progress_out(
        service.cancel_preset_reschedule(user, preset_id, progress_id)
    )


@router.get("/stats/summary", response_model=StatsSummaryOut)
def stats_summary(
    user: LocalUserDep,
    service: ServiceDep,
    from_day: date | None = None,
    to_day: date | None = None,
) -> StatsSummaryOut:
    report = service.stats_summary(
        user,
        from_day=StudyDay(from_day) if from_day is not None else None,
        to_day=StudyDay(to_day) if to_day is not None else None,
    )
    return stats_summary_out(report)
