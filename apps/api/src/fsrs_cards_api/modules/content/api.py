"""HTTP API for notes, decks, presets, importance, groups, and weights."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.browser_settings import (
    BrowserSettingsPatch,
)
from fsrs_cards_api.modules.content.daily_limits import DeckDailyLimits
from fsrs_cards_api.modules.content.duplicates import DuplicateScan
from fsrs_cards_api.modules.content.errors import (
    InvalidImportanceLabels,
    InvalidSearch,
)
from fsrs_cards_api.modules.content.importance import (
    INT_TO_TIER,
    TIER_TO_INT,
)
from fsrs_cards_api.modules.content.models import (
    BrowserPage,
    BrowserRow,
    CreateNoteCommand,
    Deck,
    Group,
    ImportanceLabel,
    NoteOptionInput,
    NoteTypeFieldEdit,
    NoteTypeTemplateEdit,
    NoteView,
    PresetOptimization,
    PresetOptimizationOutcome,
    PresetOptimizationStatus,
    PresetOptions,
    UpdateNoteCommand,
    WeightProfile,
)
from fsrs_cards_api.modules.content.rsd import RsdCondition
from fsrs_cards_api.modules.content.schemas import (
    BrowserCountsOut,
    BrowserImportanceOut,
    BrowserPageOut,
    BrowserRowOut,
    BrowserSettingsOut,
    CardBulkFlagOut,
    CardBulkUpdateOut,
    CardBurialOut,
    CardFlagBulkUpdateSchema,
    CardFlagChangeOut,
    CardFlagOut,
    CardFlagRestoreSchema,
    CardFlagUpdateSchema,
    CardImportanceBulkUpdateSchema,
    CardImportanceOut,
    CardOut,
    CardRescheduleContextOut,
    CardRescheduleOut,
    CardRescheduleSchema,
    CardRetentionOut,
    CardRetentionUpdateSchema,
    CardSuspensionOut,
    DailyLimitScopeOut,
    DeckCountsOut,
    DeckCreateSchema,
    DeckDailyLimitsOut,
    DeckMoveSchema,
    DeckOut,
    DeckTodayLimitsUpdateSchema,
    DeckUpdateSchema,
    DuplicateGroupOut,
    DuplicateNoteOut,
    DuplicateScanOut,
    GroupCreateSchema,
    GroupMembersUpdateSchema,
    GroupOut,
    GroupUpdateSchema,
    ImportanceLabelOut,
    ImportanceLabelsUpdateSchema,
    ImportanceSource,
    ImportanceTier,
    ImportanceUpdateSchema,
    NoteBulkDeckOut,
    NoteBulkTagsOut,
    NoteBulkUpdateOut,
    NoteCreateSchema,
    NoteDeckBulkUpdateSchema,
    NoteDeckChangeOut,
    NoteDeckRestoreSchema,
    NoteImportanceBulkUpdateSchema,
    NoteImportanceOut,
    NoteMarkedUpdateSchema,
    NoteOptionOut,
    NoteOut,
    NotePageOut,
    NoteTagsBulkUpdateSchema,
    NoteTagsChangeOut,
    NoteTagsOut,
    NoteTagsRemoveSchema,
    NoteTypeCreateSchema,
    NoteTypeDefaultOut,
    NoteTypeFieldsUpdateSchema,
    NoteTypeOptionsUpdateSchema,
    NoteTypeOut,
    NoteTypeTemplatesUpdateSchema,
    NoteTypeUpdateSchema,
    NoteUpdateSchema,
    PresetCreateSchema,
    PresetOptimizationOut,
    PresetOptimizationStatusOut,
    PresetOptimizeResultOut,
    PresetOptionsOut,
    PresetOptionsUpdateSchema,
    PresetOut,
    PresetUpdateSchema,
    SettingsOut,
    SettingsUpdateSchema,
    SkipCardSchema,
    SuggestionSettingsOut,
    TagOut,
    WeightProfileCreateSchema,
    WeightProfileOut,
    WeightProfileUpdateSchema,
    note_type_out,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.content.suggestion_settings import (
    SuggestionSettingsPatch,
)
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["content"])


def _service(context: ContextDep) -> ContentService:
    return context.content_service


UserDep = LocalUserDep
ServiceDep = Annotated[ContentService, Depends(_service)]


def _tenths(value: float) -> int:
    return int(round(value * 10))


def _decimal(tenths: int) -> float:
    return tenths / 10


def _tier_letter(tier: int) -> ImportanceTier:
    return INT_TO_TIER[tier]


def _tier_int(tier: ImportanceTier | None) -> int | None:
    return None if tier is None else TIER_TO_INT[tier]


def _deck_out(deck: Deck) -> DeckOut:
    return DeckOut(
        deck_id=deck.id,
        parent_id=deck.parent_id,
        name=deck.name,
        preset_id=deck.preset_id,
        retention_override=deck.retention_override,
        branch_importance=_decimal(deck.branch_importance_tenths),
        new_per_day=deck.new_per_day,
        reviews_per_day=deck.reviews_per_day,
        position=deck.position,
        created_at=deck.created_at,
        updated_at=deck.updated_at,
    )


def _daily_limits_out(limits: DeckDailyLimits) -> DeckDailyLimitsOut:
    return DeckDailyLimitsOut(
        deck_id=limits.deck_id,
        study_day=limits.study_day.value,
        new_per_day=limits.new_per_day,
        reviews_per_day=limits.reviews_per_day,
        new_source=limits.new_source,
        reviews_source=limits.reviews_source,
        today=DailyLimitScopeOut(
            new_per_day=limits.today_new_per_day,
            reviews_per_day=limits.today_reviews_per_day,
        ),
        deck=DailyLimitScopeOut(
            new_per_day=limits.deck_new_per_day,
            reviews_per_day=limits.deck_reviews_per_day,
        ),
        preset=DailyLimitScopeOut(
            new_per_day=limits.preset_new_per_day,
            reviews_per_day=limits.preset_reviews_per_day,
        ),
    )


def _note_out(view: NoteView) -> NoteOut:
    overrides = {card.card.retention_override for card in view.cards}
    common_retention = next(iter(overrides)) if len(overrides) == 1 else None
    return NoteOut(
        note_id=view.note.id,
        guid=view.note.guid,
        content_hash=view.note.content_hash,
        revision=view.note.revision,
        note_type=view.note.note_type_key,
        deck_id=view.note.deck_id,
        fields=dict(view.note.fields),
        options=[
            NoteOptionOut(
                option_id=option.id,
                position=option.position,
                text=option.text,
                is_correct=option.is_correct,
            )
            for option in view.options
        ],
        tags=list(view.tags),
        cards=[
            CardOut(
                card_definition_id=card.definition.id,
                card_id=card.card.id,
                template=card.definition.template_key,
                ordinal=card.definition.ordinal,
                importance_tier=_tier_letter(card.importance),
                importance_source=cast(
                    ImportanceSource,
                    card.importance_source,
                ),
                state=int(card.card.state),
                due=card.card.due,
                reps=card.card.reps,
                lapses=card.card.lapses,
                stability=card.card.stability,
                difficulty=card.card.difficulty,
                retention_override=card.card.retention_override,
            )
            for card in view.cards
        ],
        importance_tier=(
            None
            if view.note.importance is None
            else _tier_letter(view.note.importance)
        ),
        retention_override=common_retention,
        retention_mixed=len(overrides) > 1,
        created_at=view.note.created_at,
        updated_at=view.note.updated_at,
    )


def _browser_row_out(row: BrowserRow) -> BrowserRowOut:
    return BrowserRowOut(
        card_id=row.card_id,
        card_definition_id=row.card_definition_id,
        note_id=row.note_id,
        guid=row.guid,
        note_type=row.note_type,
        note_type_name=row.note_type_name,
        template=row.template,
        template_name=row.template_name,
        template_ordinal=row.template_ordinal,
        deck_id=row.deck_id,
        deck_path=row.deck_path,
        fields=dict(row.fields),
        field_names=list(row.field_names),
        sort_field_name=row.sort_field_name,
        sort_field=row.sort_field,
        answer=row.answer,
        tags=list(row.tags),
        state=row.state,
        due=row.due,
        reps=row.reps,
        lapses=row.lapses,
        stability=row.stability,
        difficulty=row.difficulty,
        importance_tier=_tier_letter(row.importance),
        importance_source=cast(ImportanceSource, row.importance_source),
        importance_value=_decimal(row.importance_value_tenths),
        importance_label=row.importance_label,
        flag=row.flag,
        suspended=row.suspended,
        buried=row.buried,
        marked=row.marked,
        created_at=row.created_at,
        updated_at=row.updated_at,
        created_day=row.created_day,
        updated_day=row.updated_day,
        last_review=row.last_review,
        retention=row.retention,
        interval_days=row.interval_days,
        first_review=row.first_review,
        first_review_day=row.first_review_day,
        last_review_day=row.last_review_day,
        review_count=row.review_count,
        postponed_count=row.postponed_count,
        importance_average=row.importance_average,
        importance_breakdown=[
            BrowserImportanceOut(
                template_name=item.template_name,
                ordinal=item.ordinal,
                importance_tier=_tier_letter(item.tier),
                importance_value=_decimal(item.value_tenths),
                importance_label=item.label,
            )
            for item in row.importance_breakdown
        ],
        time_average_seconds=row.time_average_seconds,
        retrievability=row.retrievability,
        rsd=row.rsd,
        due_day=row.due_day,
        days_until_due=row.days_until_due,
    )


def _browser_page_out(page: BrowserPage) -> BrowserPageOut:
    return BrowserPageOut(
        total=page.total,
        offset=page.offset,
        limit=page.limit,
        items=[_browser_row_out(row) for row in page.items],
    )


def _duplicate_scan_out(scan: DuplicateScan) -> DuplicateScanOut:
    return DuplicateScanOut(
        scanned=scan.scanned,
        group_count=scan.group_count,
        duplicate_note_count=scan.duplicate_note_count,
        truncated=scan.truncated,
        groups=[
            DuplicateGroupOut(
                value=group.value,
                display_value=group.display_value,
                note_count=group.note_count,
                notes=[
                    DuplicateNoteOut(
                        note_id=note.note_id,
                        guid=note.guid,
                        deck_id=note.deck_id,
                        value=note.value,
                        preview=note.preview,
                        card_count=note.card_count,
                        created_at=note.created_at,
                        tags=list(note.tags),
                        reps=note.reps,
                        recent_grades=list(note.recent_grades),
                        last_grade=note.last_grade,
                        last_grade_day=note.last_grade_day,
                    )
                    for note in group.notes
                ],
            )
            for group in scan.groups
        ],
    )


def _parse_rsd(
    rsd_date: date | None,
    rsd_min: float | None,
    rsd_max: float | None,
    rsd_mode: Literal["include", "exclude"] | None,
) -> RsdCondition | None:
    """Validate the optional RSD parts into one condition.

    RSD is a scope beside the query, never search grammar; every part without a
    target date is a malformed request, and a date without a bound selects
    nothing.
    """
    if rsd_date is None:
        if rsd_min is not None or rsd_max is not None or rsd_mode is not None:
            raise InvalidSearch("RSD requires a target date.")
        return None
    if rsd_min is None and rsd_max is None:
        raise InvalidSearch("RSD requires at least one bound.")
    return RsdCondition(
        target_day=rsd_date,
        min_fraction=rsd_min,
        max_fraction=rsd_max,
        mode=rsd_mode or "include",
    )


def _preset_out(preset: SchedulingPreset) -> PresetOut:
    return PresetOut(
        preset_id=preset.id,
        name=preset.name,
        desired_retention=preset.scheduler.desired_retention,
        parameters=list(preset.scheduler.parameters),
        learning_steps=[
            int(step.total_seconds()) for step in preset.scheduler.learning_steps
        ],
        relearning_steps=[
            int(step.total_seconds()) for step in preset.scheduler.relearning_steps
        ],
        maximum_interval=preset.scheduler.maximum_interval,
        enable_fuzzing=preset.scheduler.enable_fuzzing,
        new_per_day=preset.limits.new_per_day,
        reviews_per_day=preset.limits.reviews_per_day,
        version=preset.version,
        created_at=preset.created_at,
        updated_at=preset.updated_at,
    )


def _preset_options_out(options: PresetOptions) -> PresetOptionsOut:
    return PresetOptionsOut(
        preset_id=options.preset_id,
        version=options.version,
        leech_threshold=options.leech_threshold,
        leech_action=options.leech_action,
        max_answer_seconds=options.max_answer_seconds,
        show_timer=options.show_timer,
        stop_timer_on_answer=options.stop_timer_on_answer,
        auto_advance_question_seconds=options.auto_advance_question_seconds,
        auto_advance_answer_seconds=options.auto_advance_answer_seconds,
        auto_advance_question_action=options.auto_advance_question_action,
        auto_advance_answer_action=options.auto_advance_answer_action,
        new_gather_order=options.new_gather_order,
        new_sort_order=options.new_sort_order,
        new_review_order=options.new_review_order,
        interday_order=options.interday_order,
        review_sort_order=options.review_sort_order,
        bury_new_siblings=options.bury_new_siblings,
        bury_review_siblings=options.bury_review_siblings,
        bury_interday_learning_siblings=(
            options.bury_interday_learning_siblings
        ),
        new_cards_ignore_review_limit=options.new_cards_ignore_review_limit,
        limits_start_from_top=options.limits_start_from_top,
        reschedule_on_change=options.reschedule_on_change,
        updated_at=options.updated_at,
    )


def _optimization_out(
    optimization: PresetOptimization,
) -> PresetOptimizationOut:
    return PresetOptimizationOut(
        optimization_id=optimization.id,
        preset_id=optimization.preset_id,
        preset_version_before=optimization.preset_version_before,
        preset_version_after=optimization.preset_version_after,
        review_count=optimization.review_count,
        card_count=optimization.card_count,
        duration_ms=optimization.duration_ms,
        parameters=list(optimization.parameters),
        previous_parameters=list(optimization.previous_parameters),
        optimized_at=optimization.created_at,
    )


def _optimization_status_out(
    status: PresetOptimizationStatus,
) -> PresetOptimizationStatusOut:
    return PresetOptimizationStatusOut(
        preset_id=status.preset_id,
        review_count=status.review_count,
        card_count=status.card_count,
        state=status.state,
        recommended=status.recommended,
        last_optimized_at=status.last_optimized_at,
        last_review_count=status.last_review_count,
    )


def _optimize_result_out(
    outcome: PresetOptimizationOutcome,
    preset: SchedulingPreset | None,
) -> PresetOptimizeResultOut:
    return PresetOptimizeResultOut(
        preset_id=outcome.preset_id,
        status=outcome.status,
        review_count=outcome.review_count,
        card_count=outcome.card_count,
        reason=outcome.reason,
        optimization=(
            _optimization_out(outcome.optimization)
            if outcome.optimization is not None
            else None
        ),
        preset=_preset_out(preset) if preset is not None else None,
    )


def _group_out(group: Group) -> GroupOut:
    return GroupOut(
        group_id=group.id,
        name=group.name,
        kind=group.kind,
        filter=dict(group.filter_json),
        filter_schema_version=group.filter_schema_version,
        retention_override=group.retention_override,
        member_card_ids=list(group.member_card_ids),
        created_at=group.created_at,
        updated_at=group.updated_at,
    )


def _weight_profile_out(profile: WeightProfile) -> WeightProfileOut:
    return WeightProfileOut(
        profile_id=profile.id,
        name=profile.name,
        weights={deck_id: weight for deck_id, weight in profile.weights.items()},
        created_at=profile.created_at,
        updated_at=profile.updated_at,
    )


def _importance_label_out(label: ImportanceLabel) -> ImportanceLabelOut:
    return ImportanceLabelOut(
        tier=_tier_letter(label.tier),
        label=label.label,
        value=_decimal(label.value_tenths),
    )


# -- note types ------------------------------------------------------------


@router.get("/note-types", response_model=list[NoteTypeOut])
def list_note_types(user: UserDep, service: ServiceDep) -> list[NoteTypeOut]:
    counts = service.note_type_note_counts(user)
    return [
        note_type_out(note_type, counts.get(note_type.id, 0))
        for note_type in service.list_note_types(user)
    ]


@router.get("/note-types/defaults", response_model=list[NoteTypeDefaultOut])
def list_default_note_types(
    user: UserDep,
    service: ServiceDep,
) -> list[NoteTypeDefaultOut]:
    counts = service.note_type_note_counts(user)
    return [
        NoteTypeDefaultOut(
            note_type_id=state.id,
            key=state.key,
            name=state.name,
            current_name=state.current_name,
            hidden=state.hidden,
            modified=state.modified,
            note_count=counts.get(state.id, 0),
        )
        for state in service.list_default_note_types(user)
    ]


@router.post(
    "/note-types",
    response_model=NoteTypeOut,
    status_code=status.HTTP_201_CREATED,
)
def create_note_type(
    payload: NoteTypeCreateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteTypeOut:
    note_type = service.create_note_type(
        user,
        payload.name,
        payload.clone_from,
        reuse_reserved_name=payload.reuse_reserved_name,
    )
    return note_type_out(note_type)


@router.patch("/note-types/{note_type_id}", response_model=NoteTypeOut)
def rename_note_type(
    note_type_id: UUID,
    payload: NoteTypeUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteTypeOut:
    note_type = service.rename_note_type(
        user,
        note_type_id,
        payload.name,
        reuse_reserved_name=payload.reuse_reserved_name,
    )
    counts = service.note_type_note_counts(user)
    return note_type_out(note_type, counts.get(note_type.id, 0))


@router.put("/note-types/{note_type_id}/options", response_model=NoteTypeOut)
def update_note_type_options(
    note_type_id: UUID,
    payload: NoteTypeOptionsUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteTypeOut:
    note_type = service.update_note_type_options(
        user,
        note_type_id,
        latex_header=payload.latex_header,
        latex_footer=payload.latex_footer,
        latex_svg=payload.latex_svg,
        allows_multiple_correct=payload.allows_multiple_correct,
        quick_add=payload.quick_add,
    )
    counts = service.note_type_note_counts(user)
    return note_type_out(note_type, counts.get(note_type.id, 0))


@router.put("/note-types/{note_type_id}/fields", response_model=NoteTypeOut)
def update_note_type_fields(
    note_type_id: UUID,
    payload: NoteTypeFieldsUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteTypeOut:
    note_type = service.update_note_type_fields(
        user,
        note_type_id,
        fields=tuple(
            NoteTypeFieldEdit(
                name=field.name,
                original_name=field.original_name,
                description=field.description,
                font_name=field.font_name,
                font_size=field.font_size,
                html_editor=field.html_editor,
                rtl=field.rtl,
                collapsed=field.collapsed,
                exclude_from_search=field.exclude_from_search,
            )
            for field in payload.fields
        ),
        sort_field_index=payload.sort_field_index,
    )
    counts = service.note_type_note_counts(user)
    return note_type_out(note_type, counts.get(note_type.id, 0))


@router.put("/note-types/{note_type_id}/templates", response_model=NoteTypeOut)
def update_note_type_templates(
    note_type_id: UUID,
    payload: NoteTypeTemplatesUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteTypeOut:
    note_type = service.update_note_type_templates(
        user,
        note_type_id,
        templates=tuple(
            NoteTypeTemplateEdit(
                name=template.name,
                original_key=template.original_key,
                question=template.question,
                answer=template.answer,
                requires_field=template.requires_field,
                answer_mode=template.answer_mode,
                css=template.css,
            )
            for template in payload.templates
        ),
    )
    counts = service.note_type_note_counts(user)
    return note_type_out(note_type, counts.get(note_type.id, 0))


@router.post("/note-types/{note_type_id}/restore", response_model=NoteTypeOut)
def restore_note_type(
    note_type_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> NoteTypeOut:
    note_type = service.restore_note_type(user, note_type_id)
    counts = service.note_type_note_counts(user)
    return note_type_out(note_type, counts.get(note_type.id, 0))


@router.delete("/note-types/{note_type_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note_type(
    note_type_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> Response:
    service.delete_note_type(user, note_type_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# -- decks -----------------------------------------------------------------


@router.get("/decks", response_model=list[DeckOut])
def list_decks(user: UserDep, service: ServiceDep) -> list[DeckOut]:
    return [_deck_out(deck) for deck in service.list_decks(user)]


@router.get("/decks/counts", response_model=list[DeckCountsOut])
def deck_counts(user: UserDep, service: ServiceDep) -> list[DeckCountsOut]:
    return [
        DeckCountsOut(
            deck_id=counts.deck_id,
            new=counts.new,
            learn=counts.learn,
            due=counts.due,
            total=counts.total,
            mature=counts.mature,
            young=counts.young,
        )
        for counts in service.deck_counts(user)
    ]


@router.post("/decks", response_model=DeckOut, status_code=status.HTTP_201_CREATED)
def create_deck(
    payload: DeckCreateSchema,
    user: UserDep,
    service: ServiceDep,
) -> DeckOut:
    deck = service.create_deck(
        user,
        name=payload.name,
        preset_id=payload.preset_id,
        parent_id=payload.parent_id,
        retention_override=payload.retention_override,
        branch_importance_tenths=_tenths(payload.branch_importance),
        new_per_day=payload.new_per_day,
        reviews_per_day=payload.reviews_per_day,
        position=payload.position,
    )
    return _deck_out(deck)


@router.patch("/decks/{deck_id}", response_model=DeckOut)
def update_deck(
    deck_id: UUID,
    payload: DeckUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> DeckOut:
    deck = service.update_deck(
        user,
        deck_id,
        name=payload.name,
        preset_id=payload.preset_id,
        parent_id=payload.parent_id,
        change_parent="parent_id" in payload.model_fields_set,
        retention_override=payload.retention_override,
        change_retention="retention_override" in payload.model_fields_set,
        branch_importance_tenths=(
            None
            if payload.branch_importance is None
            else _tenths(payload.branch_importance)
        ),
        new_per_day=payload.new_per_day,
        change_new_per_day="new_per_day" in payload.model_fields_set,
        reviews_per_day=payload.reviews_per_day,
        change_reviews_per_day="reviews_per_day" in payload.model_fields_set,
        position=payload.position,
    )
    return _deck_out(deck)


@router.get("/decks/{deck_id}/daily-limits/today", response_model=DeckDailyLimitsOut)
def get_deck_today_limits(
    deck_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> DeckDailyLimitsOut:
    return _daily_limits_out(service.get_deck_today_limits(user, deck_id))


@router.put("/decks/{deck_id}/daily-limits/today", response_model=DeckDailyLimitsOut)
def set_deck_today_limits(
    deck_id: UUID,
    payload: DeckTodayLimitsUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> DeckDailyLimitsOut:
    return _daily_limits_out(
        service.set_deck_today_limits(
            user,
            deck_id,
            new_per_day=payload.new_per_day,
            reviews_per_day=payload.reviews_per_day,
        )
    )


@router.delete(
    "/decks/{deck_id}/daily-limits/today",
    status_code=status.HTTP_204_NO_CONTENT,
)
def clear_deck_today_limits(
    deck_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> Response:
    service.clear_deck_today_limits(user, deck_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/decks/{deck_id}/move", response_model=DeckOut)
def move_deck(
    deck_id: UUID,
    payload: DeckMoveSchema,
    user: UserDep,
    service: ServiceDep,
) -> DeckOut:
    deck = service.move_deck(
        user,
        deck_id,
        parent_id=payload.parent_id,
        position=payload.position,
    )
    return _deck_out(deck)


@router.delete("/decks/{deck_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_deck(deck_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.delete_deck(user, deck_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# -- notes -----------------------------------------------------------------


@router.get("/notes", response_model=NotePageOut)
def list_notes(
    user: UserDep,
    service: ServiceDep,
    deck_id: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    cursor: UUID | None = None,
) -> NotePageOut:
    page = service.list_notes(
        user,
        deck_id=deck_id,
        limit=limit,
        cursor=cursor,
    )
    return NotePageOut(
        items=[_note_out(item) for item in page.items],
        next_cursor=page.next_cursor,
    )


@router.get("/browser/counts", response_model=BrowserCountsOut)
def browse_counts(
    user: UserDep,
    service: ServiceDep,
    query: str = "",
    case_sensitive: bool = False,
    rsd_date: date | None = None,
    rsd_min: Annotated[float | None, Query(ge=0, le=1)] = None,
    rsd_max: Annotated[float | None, Query(ge=0, le=1)] = None,
    rsd_mode: Literal["include", "exclude"] | None = None,
) -> BrowserCountsOut:
    counts = service.browse_counts(
        user,
        query=query,
        case_sensitive=case_sensitive,
        rsd=_parse_rsd(rsd_date, rsd_min, rsd_max, rsd_mode),
    )
    return BrowserCountsOut(
        flags=dict(counts.flags),
        states=dict(counts.states),
        today=dict(counts.today),
        decks=dict(counts.decks),
        note_types=dict(counts.note_types),
    )


@router.get("/browser/cards", response_model=BrowserPageOut)
def browse_cards(
    user: UserDep,
    service: ServiceDep,
    query: str = "",
    sort: str = "sort_field",
    direction: Literal["asc", "desc"] = "asc",
    limit: Annotated[int, Query(ge=1, le=1000)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
    note_ids: Annotated[list[UUID] | None, Query(max_length=200)] = None,
    case_sensitive: bool = False,
    rsd_date: date | None = None,
    rsd_min: Annotated[float | None, Query(ge=0, le=1)] = None,
    rsd_max: Annotated[float | None, Query(ge=0, le=1)] = None,
    rsd_mode: Literal["include", "exclude"] | None = None,
) -> BrowserPageOut:
    page = service.browse_cards(
        user,
        query=query,
        sort=sort,
        direction=direction,
        limit=limit,
        offset=offset,
        note_ids=(
            None
            if note_ids is None
            else tuple(dict.fromkeys(note_ids))
        ),
        case_sensitive=case_sensitive,
        rsd=_parse_rsd(rsd_date, rsd_min, rsd_max, rsd_mode),
    )
    return _browser_page_out(page)


@router.get("/browser/duplicates", response_model=DuplicateScanOut)
def browser_duplicates(
    user: UserDep,
    service: ServiceDep,
    note_type_id: UUID,
    field: str,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    member_limit: Annotated[int, Query(ge=1, le=100)] = 10,
) -> DuplicateScanOut:
    """Find active notes of one type that share a normalized field value.

    Read-only. ``limit`` bounds the returned groups and ``member_limit`` the
    notes per group; the scan still reports the true totals and sets
    ``truncated`` when either cap drops data.
    """
    scan = service.find_duplicate_notes(
        user,
        note_type_id,
        field,
        max_groups=limit,
        max_members=member_limit,
    )
    return _duplicate_scan_out(scan)


@router.post("/notes", response_model=NoteOut, status_code=status.HTTP_201_CREATED)
def create_note(
    payload: NoteCreateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteOut:
    command = CreateNoteCommand(
        note_type_key=payload.note_type,
        deck_id=payload.deck_id,
        fields=payload.fields,
        options=tuple(
            NoteOptionInput(
                text=option.text,
                is_correct=option.is_correct,
                option_id=option.option_id,
            )
            for option in payload.options
        ),
        tags=tuple(payload.tags),
        importance_tier=_tier_int(payload.importance_tier),
        retention_override=payload.retention_override,
    )
    return _note_out(service.create_note(user, command))


@router.get("/notes/{note_id}", response_model=NoteOut)
def get_note(note_id: UUID, user: UserDep, service: ServiceDep) -> NoteOut:
    return _note_out(service.get_note(user, note_id))


@router.patch("/notes/{note_id}", response_model=NoteOut)
def update_note(
    note_id: UUID,
    payload: NoteUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteOut:
    command = UpdateNoteCommand(
        note_type_key=payload.note_type,
        fields=payload.fields,
        options=(
            tuple(
                NoteOptionInput(
                    text=option.text,
                    is_correct=option.is_correct,
                    option_id=option.option_id,
                )
                for option in payload.options
            )
            if payload.options is not None
            else None
        ),
        tags=tuple(payload.tags) if payload.tags is not None else None,
        deck_id=payload.deck_id,
        importance_tier=_tier_int(payload.importance_tier),
        change_importance=payload.change_importance,
        retention_override=payload.retention_override,
        change_retention="retention_override" in payload.model_fields_set,
    )
    return _note_out(service.update_note(user, note_id, command))


@router.delete("/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(note_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.delete_note(user, note_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/cards/{card_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_card(card_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.delete_card(user, card_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/card-definitions/{card_definition_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_card_definition(
    card_definition_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> Response:
    service.delete_card_definition(user, card_definition_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/tags", response_model=list[TagOut])
def list_tags(user: UserDep, service: ServiceDep) -> list[TagOut]:
    return [
        TagOut(name=tag.name, note_count=tag.note_count)
        for tag in service.list_tags(user)
    ]


# -- presets ---------------------------------------------------------------


@router.get("/presets", response_model=list[PresetOut])
def list_presets(user: UserDep, service: ServiceDep) -> list[PresetOut]:
    return [_preset_out(preset) for preset in service.list_presets(user)]


@router.post("/presets", response_model=PresetOut, status_code=status.HTTP_201_CREATED)
def create_preset(
    payload: PresetCreateSchema,
    user: UserDep,
    service: ServiceDep,
) -> PresetOut:
    preset = service.create_preset(
        user,
        name=payload.name,
        desired_retention=payload.desired_retention,
        parameters=payload.parameters,
        learning_steps=payload.learning_steps,
        relearning_steps=payload.relearning_steps,
        maximum_interval=payload.maximum_interval,
        enable_fuzzing=payload.enable_fuzzing,
        new_per_day=payload.new_per_day,
        reviews_per_day=payload.reviews_per_day,
    )
    return _preset_out(preset)


@router.patch("/presets/{preset_id}", response_model=PresetOut)
def update_preset(
    preset_id: UUID,
    payload: PresetUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> PresetOut:
    preset = service.update_preset(
        user,
        preset_id,
        expected_version=payload.version,
        name=payload.name,
        desired_retention=payload.desired_retention,
        parameters=payload.parameters,
        learning_steps=payload.learning_steps,
        relearning_steps=payload.relearning_steps,
        maximum_interval=payload.maximum_interval,
        enable_fuzzing=payload.enable_fuzzing,
        new_per_day=payload.new_per_day,
        reviews_per_day=payload.reviews_per_day,
    )
    return _preset_out(preset)


@router.delete("/presets/{preset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_preset(preset_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.delete_preset(user, preset_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/presets/{preset_id}/options", response_model=PresetOptionsOut)
def get_preset_options(
    preset_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> PresetOptionsOut:
    return _preset_options_out(service.get_preset_options(user, preset_id))


@router.patch("/presets/{preset_id}/options", response_model=PresetOptionsOut)
def update_preset_options(
    preset_id: UUID,
    payload: PresetOptionsUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> PresetOptionsOut:
    options = service.update_preset_options(
        user,
        preset_id,
        expected_version=payload.version,
        leech_threshold=payload.leech_threshold,
        leech_action=payload.leech_action,
        max_answer_seconds=payload.max_answer_seconds,
        show_timer=payload.show_timer,
        stop_timer_on_answer=payload.stop_timer_on_answer,
        auto_advance_question_seconds=payload.auto_advance_question_seconds,
        auto_advance_answer_seconds=payload.auto_advance_answer_seconds,
        auto_advance_question_action=payload.auto_advance_question_action,
        auto_advance_answer_action=payload.auto_advance_answer_action,
        new_gather_order=payload.new_gather_order,
        new_sort_order=payload.new_sort_order,
        new_review_order=payload.new_review_order,
        interday_order=payload.interday_order,
        review_sort_order=payload.review_sort_order,
        bury_new_siblings=payload.bury_new_siblings,
        bury_review_siblings=payload.bury_review_siblings,
        bury_interday_learning_siblings=(
            payload.bury_interday_learning_siblings
        ),
        new_cards_ignore_review_limit=payload.new_cards_ignore_review_limit,
        limits_start_from_top=payload.limits_start_from_top,
        reschedule_on_change=payload.reschedule_on_change,
    )
    return _preset_options_out(options)


@router.get("/presets/optimizations", response_model=list[PresetOptimizationOut])
def list_preset_optimizations(
    user: UserDep,
    service: ServiceDep,
) -> list[PresetOptimizationOut]:
    return [
        _optimization_out(optimization)
        for optimization in service.optimization_status(user)
    ]


@router.get(
    "/presets/optimization-status",
    response_model=list[PresetOptimizationStatusOut],
)
def preset_optimization_status(
    user: UserDep,
    service: ServiceDep,
) -> list[PresetOptimizationStatusOut]:
    return [
        _optimization_status_out(status)
        for status in service.optimization_overview(user)
    ]


@router.post("/presets/optimize-all", response_model=list[PresetOptimizeResultOut])
def optimize_all_presets(
    user: UserDep,
    service: ServiceDep,
) -> list[PresetOptimizeResultOut]:
    outcomes = service.optimize_all_presets(user)
    presets = list(service.list_presets(user))
    return [
        _optimize_result_out(
            outcome,
            next(
                (preset for preset in presets if preset.id == outcome.preset_id),
                None,
            ),
        )
        for outcome in outcomes
    ]


@router.post(
    "/presets/{preset_id}/optimize",
    response_model=PresetOptimizeResultOut,
)
def optimize_preset(
    preset_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> PresetOptimizeResultOut:
    outcome = service.optimize_preset(user, preset_id)
    preset = next(
        (item for item in service.list_presets(user) if item.id == preset_id),
        None,
    )
    return _optimize_result_out(outcome, preset)


# -- settings --------------------------------------------------------------


def _settings_out(
    service: ContentService,
    user: UserId,
    settings: UserSettings,
) -> SettingsOut:
    suggestions = service.get_suggestion_settings(user)
    browser = service.get_browser_settings(user)
    return SettingsOut(
        timezone=settings.timezone,
        day_start_hour=settings.day_start_hour,
        default_preset_id=settings.default_preset_id,
        retention_options=list(service.get_retention_options(user)),
        rating_keys=service.get_rating_keys(user),
        suggestions=SuggestionSettingsOut(
            max_tags=suggestions.max_tags,
            tag_min_similarity=suggestions.tag_min_similarity,
            max_decks=suggestions.max_decks,
            deck_min_similarity=suggestions.deck_min_similarity,
        ),
        browser=BrowserSettingsOut(editor_open=browser.editor_open),
        version=settings.version,
    )


@router.get("/settings", response_model=SettingsOut)
def get_settings(user: UserDep, service: ServiceDep) -> SettingsOut:
    return _settings_out(service, user, service.get_settings(user))


@router.patch("/settings", response_model=SettingsOut)
def update_settings(
    payload: SettingsUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> SettingsOut:
    patch = (
        SuggestionSettingsPatch(**payload.suggestions.model_dump())
        if payload.suggestions is not None
        else None
    )
    browser_patch = (
        BrowserSettingsPatch(**payload.browser.model_dump())
        if payload.browser is not None
        else None
    )
    settings = service.update_settings(
        user,
        expected_version=payload.version,
        timezone=payload.timezone,
        day_start_hour=payload.day_start_hour,
        default_preset_id=payload.default_preset_id,
        change_default_preset="default_preset_id" in payload.model_fields_set,
        retention_options=payload.retention_options,
        rating_keys=payload.rating_keys,
        suggestion_settings=patch,
        browser_settings=browser_patch,
    )
    return _settings_out(service, user, settings)


# -- importance ------------------------------------------------------------


@router.get("/importance-labels", response_model=list[ImportanceLabelOut])
def list_importance_labels(
    user: UserDep,
    service: ServiceDep,
) -> list[ImportanceLabelOut]:
    return [
        _importance_label_out(label)
        for label in service.get_importance_labels(user)
    ]


@router.put("/importance-labels", response_model=list[ImportanceLabelOut])
def save_importance_labels(
    payload: ImportanceLabelsUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> list[ImportanceLabelOut]:
    try:
        labels = [
            ImportanceLabel(
                tier=_tier_int(label.tier) or 3,
                label=label.label,
                value_tenths=_tenths(label.value),
            )
            for label in payload.labels
        ]
    except ValueError as error:
        # Whitespace-only labels pass min_length but fail the domain check.
        raise InvalidImportanceLabels(str(error)) from error
    return [
        _importance_label_out(label)
        for label in service.save_importance_labels(user, labels)
    ]


# -- bulk actions -----------------------------------------------------------


@router.post("/cards/bulk/flag", response_model=CardBulkFlagOut)
def set_cards_flag(
    payload: CardFlagBulkUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> CardBulkFlagOut:
    result = service.set_cards_flag(user, payload.card_ids, payload.flag)
    return CardBulkFlagOut(
        cards=result.cards,
        changes=[
            CardFlagChangeOut(card_id=card_id, previous_flag=flag)
            for card_id, flag in result.changes
        ],
    )


@router.post("/cards/bulk/flag/restore", response_model=CardBulkUpdateOut)
def restore_cards_flag(
    payload: CardFlagRestoreSchema,
    user: UserDep,
    service: ServiceDep,
) -> CardBulkUpdateOut:
    return CardBulkUpdateOut(
        cards=service.restore_cards_flag(
            user,
            [(item.card_id, item.flag) for item in payload.items],
        ),
    )


@router.post("/notes/bulk/deck", response_model=NoteBulkDeckOut)
def move_notes_to_deck(
    payload: NoteDeckBulkUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteBulkDeckOut:
    result = service.move_notes_to_deck(
        user,
        payload.note_ids,
        payload.deck_id,
    )
    return NoteBulkDeckOut(
        notes=result.notes,
        changes=[
            NoteDeckChangeOut(
                note_id=note_id,
                previous_deck_id=previous_deck_id,
            )
            for note_id, previous_deck_id in result.changes
        ],
    )


@router.post("/notes/bulk/deck/restore", response_model=NoteBulkUpdateOut)
def restore_notes_deck(
    payload: NoteDeckRestoreSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteBulkUpdateOut:
    return NoteBulkUpdateOut(
        notes=service.restore_notes_deck(
            user,
            [(item.note_id, item.deck_id) for item in payload.items],
        ),
    )


@router.post("/notes/bulk/tags", response_model=NoteBulkTagsOut)
def add_tags_to_notes(
    payload: NoteTagsBulkUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteBulkTagsOut:
    result = service.add_tags_to_notes(
        user,
        payload.note_ids,
        payload.tags,
    )
    return NoteBulkTagsOut(
        notes=result.notes,
        changes=[
            NoteTagsChangeOut(note_id=note_id, added=list(added))
            for note_id, added in result.changes
        ],
    )


@router.post("/notes/bulk/tags/remove", response_model=NoteBulkUpdateOut)
def remove_tags_from_notes(
    payload: NoteTagsRemoveSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteBulkUpdateOut:
    return NoteBulkUpdateOut(
        notes=service.remove_tags_from_notes(
            user,
            [(item.note_id, item.tags) for item in payload.items],
        ),
    )


@router.post("/cards/bulk/importance", response_model=CardBulkUpdateOut)
def set_cards_importance(
    payload: CardImportanceBulkUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> CardBulkUpdateOut:
    return CardBulkUpdateOut(
        cards=service.set_cards_importance(
            user,
            payload.card_ids,
            _tier_int(payload.tier),
        ),
    )


@router.post("/notes/bulk/importance", response_model=NoteBulkUpdateOut)
def set_notes_importance(
    payload: NoteImportanceBulkUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteBulkUpdateOut:
    return NoteBulkUpdateOut(
        notes=service.set_notes_importance(
            user,
            payload.note_ids,
            _tier_int(payload.tier),
        ),
    )


@router.get("/cards/{card_id}/importance", response_model=CardImportanceOut)
def get_card_importance(
    card_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> CardImportanceOut:
    resolution = service.get_card_importance(user, card_id)
    return CardImportanceOut(
        card_id=card_id,
        tier=_tier_letter(resolution.tier),
        source=resolution.source,
        value=_decimal(resolution.value_tenths),
        label=resolution.label,
    )


@router.patch("/cards/{card_id}/importance", response_model=CardImportanceOut)
def set_card_importance(
    card_id: UUID,
    payload: ImportanceUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> CardImportanceOut:
    resolution = service.set_card_importance(
        user,
        card_id,
        _tier_int(payload.tier),
    )
    return CardImportanceOut(
        card_id=card_id,
        tier=_tier_letter(resolution.tier),
        source=resolution.source,
        value=_decimal(resolution.value_tenths),
        label=resolution.label,
    )


@router.get("/notes/{note_id}/importance", response_model=NoteImportanceOut)
def get_note_importance(
    note_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> NoteImportanceOut:
    resolution = service.get_note_importance(user, note_id)
    return NoteImportanceOut(
        note_id=note_id,
        tier=_tier_letter(resolution.tier),
        source=resolution.source,
        value=_decimal(resolution.value_tenths),
        label=resolution.label,
    )


@router.patch("/notes/{note_id}/importance", response_model=NoteImportanceOut)
def set_note_importance(
    note_id: UUID,
    payload: ImportanceUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteImportanceOut:
    resolution = service.set_note_importance(
        user,
        note_id,
        _tier_int(payload.tier),
    )
    return NoteImportanceOut(
        note_id=note_id,
        tier=_tier_letter(resolution.tier),
        source=resolution.source,
        value=_decimal(resolution.value_tenths),
        label=resolution.label,
    )


@router.get("/cards/{card_id}/suspension", response_model=CardSuspensionOut)
def get_card_suspension(
    card_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> CardSuspensionOut:
    return CardSuspensionOut(
        card_id=card_id,
        suspended=service.is_card_suspended(user, card_id),
    )


@router.post("/cards/{card_id}/suspend", status_code=status.HTTP_204_NO_CONTENT)
def suspend_card(card_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.suspend_card(user, card_id, reason="manual")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/cards/{card_id}/suspend", status_code=status.HTTP_204_NO_CONTENT)
def unsuspend_card(card_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.unsuspend_card(user, card_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/cards/{card_id}/flag", response_model=CardFlagOut)
def get_card_flag(
    card_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> CardFlagOut:
    return CardFlagOut(
        card_id=card_id,
        flag=service.get_card_flag(user, card_id),
    )


@router.put("/cards/{card_id}/flag", response_model=CardFlagOut)
def set_card_flag(
    card_id: UUID,
    payload: CardFlagUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> CardFlagOut:
    return CardFlagOut(
        card_id=card_id,
        flag=service.set_card_flag(user, card_id, payload.flag),
    )


@router.get("/cards/{card_id}/burial", response_model=CardBurialOut)
def get_card_burial(
    card_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> CardBurialOut:
    until_day = service.card_burial_until(user, card_id)
    return CardBurialOut(
        card_id=card_id,
        buried=until_day is not None,
        until_day=until_day,
    )


@router.post("/cards/{card_id}/bury", status_code=status.HTTP_204_NO_CONTENT)
def bury_card(card_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.bury_card(user, card_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/cards/{card_id}/bury", status_code=status.HTTP_204_NO_CONTENT)
def unbury_card(card_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.unbury_card(user, card_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/cards/{card_id}/skip", status_code=status.HTTP_204_NO_CONTENT)
def skip_card(
    card_id: UUID,
    payload: SkipCardSchema,
    user: UserDep,
    service: ServiceDep,
) -> Response:
    service.skip_card(user, card_id, payload.count)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/cards/{card_id}/reset", status_code=status.HTTP_204_NO_CONTENT)
def reset_card(card_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.reset_card(user, card_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/cards/{card_id}/reschedule", response_model=CardRescheduleOut)
def reschedule_card(
    card_id: UUID,
    payload: CardRescheduleSchema,
    user: UserDep,
    service: ServiceDep,
) -> CardRescheduleOut:
    due, outcome, count = service.reschedule_card(
        user,
        card_id,
        days=payload.days,
        due_date=payload.date,
    )
    return CardRescheduleOut(
        due=due,
        outcome=outcome,
        postponed_count=count,
    )


@router.get(
    "/cards/{card_id}/reschedule-context",
    response_model=CardRescheduleContextOut,
)
def reschedule_context(
    card_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> CardRescheduleContextOut:
    today, due_day, days_until_due, state, importance_tier = (
        service.reschedule_context(
            user,
            card_id,
        )
    )
    return CardRescheduleContextOut(
        today=today,
        due_day=due_day,
        days_until_due=days_until_due,
        state=state,
        importance_tier=_tier_letter(importance_tier),
    )


@router.post("/notes/{note_id}/bury", status_code=status.HTTP_204_NO_CONTENT)
def bury_note(note_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.bury_note(user, note_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/notes/{note_id}/suspend", status_code=status.HTTP_204_NO_CONTENT)
def suspend_note(note_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.suspend_note(user, note_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/notes/{note_id}/suspend", status_code=status.HTTP_204_NO_CONTENT)
def unsuspend_note(note_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.unsuspend_note(user, note_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/notes/{note_id}/marked", response_model=NoteTagsOut)
def set_note_marked(
    note_id: UUID,
    payload: NoteMarkedUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> NoteTagsOut:
    return NoteTagsOut(
        note_id=note_id,
        tags=list(service.set_note_marked(user, note_id, marked=payload.marked)),
    )


@router.get("/cards/{card_id}/retention", response_model=CardRetentionOut)
def get_card_retention(
    card_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> CardRetentionOut:
    retention = service.resolve_card_retention(user, card_id)
    return CardRetentionOut(
        card_id=retention.card_id,
        retention=retention.retention,
        source=retention.source,
    )


@router.put("/cards/{card_id}/retention", response_model=CardRetentionOut)
def set_card_retention(
    card_id: UUID,
    payload: CardRetentionUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> CardRetentionOut:
    retention = service.set_card_retention(user, card_id, payload.retention)
    return CardRetentionOut(
        card_id=retention.card_id,
        retention=retention.retention,
        source=retention.source,
    )


# -- groups ----------------------------------------------------------------


@router.get("/groups", response_model=list[GroupOut])
def list_groups(user: UserDep, service: ServiceDep) -> list[GroupOut]:
    return [_group_out(group) for group in service.list_groups(user)]


@router.post("/groups", response_model=GroupOut, status_code=status.HTTP_201_CREATED)
def create_group(
    payload: GroupCreateSchema,
    user: UserDep,
    service: ServiceDep,
) -> GroupOut:
    group = service.create_group(
        user,
        name=payload.name,
        kind=payload.kind,
        filter_json=payload.filter,
        retention_override=payload.retention_override,
    )
    return _group_out(group)


@router.get("/groups/{group_id}", response_model=GroupOut)
def get_group(group_id: UUID, user: UserDep, service: ServiceDep) -> GroupOut:
    return _group_out(service.get_group(user, group_id))


@router.patch("/groups/{group_id}", response_model=GroupOut)
def update_group(
    group_id: UUID,
    payload: GroupUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> GroupOut:
    group = service.update_group(
        user,
        group_id,
        name=payload.name,
        filter_json=payload.filter,
        retention_override=payload.retention_override,
        change_retention="retention_override" in payload.model_fields_set,
    )
    return _group_out(group)


@router.delete("/groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_group(group_id: UUID, user: UserDep, service: ServiceDep) -> Response:
    service.delete_group(user, group_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/groups/{group_id}/members", response_model=GroupOut)
def set_group_members(
    group_id: UUID,
    payload: GroupMembersUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> GroupOut:
    group = service.set_group_members(user, group_id, payload.card_ids)
    return _group_out(group)


# -- weight profiles -------------------------------------------------------


@router.get("/weight-profiles", response_model=list[WeightProfileOut])
def list_weight_profiles(
    user: UserDep,
    service: ServiceDep,
) -> list[WeightProfileOut]:
    return [
        _weight_profile_out(profile)
        for profile in service.list_weight_profiles(user)
    ]


@router.post(
    "/weight-profiles",
    response_model=WeightProfileOut,
    status_code=status.HTTP_201_CREATED,
)
def create_weight_profile(
    payload: WeightProfileCreateSchema,
    user: UserDep,
    service: ServiceDep,
) -> WeightProfileOut:
    return _weight_profile_out(
        service.create_weight_profile(
            user,
            name=payload.name,
            weights=payload.weights,
        )
    )


@router.patch("/weight-profiles/{profile_id}", response_model=WeightProfileOut)
def update_weight_profile(
    profile_id: UUID,
    payload: WeightProfileUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> WeightProfileOut:
    return _weight_profile_out(
        service.update_weight_profile(
            user,
            profile_id,
            name=payload.name,
            weights=payload.weights,
        )
    )


@router.delete(
    "/weight-profiles/{profile_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_weight_profile(
    profile_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> Response:
    service.delete_weight_profile(user, profile_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
