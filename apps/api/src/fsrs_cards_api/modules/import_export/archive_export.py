"""`.fsz` archive export."""

from __future__ import annotations

import tempfile
import zipfile
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, BinaryIO, cast
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.ids import PresetId, UserId
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.assistant.models import (
    assistant_proposal_batches,
    assistant_proposal_events,
    assistant_proposal_items,
)
from fsrs_cards_api.infrastructure.content.mappers import fields_values
from fsrs_cards_api.infrastructure.content.models import (
    browser_settings,
    card_burials,
    card_definitions,
    card_flags,
    card_priorities,
    card_schedule_changes,
    card_suspensions,
    card_templates,
    decks,
    group_members,
    groups,
    note_options,
    note_tags,
    note_type_fields,
    note_type_prefs,
    note_types,
    notes,
    preset_optimizations,
    preset_options,
    priority_labels,
    retention_options,
    review_rating_keys,
    suggestion_settings,
    tags,
    weight_profile_decks,
    weight_profiles,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.mappers import (
    card_to_values,
    preset_from_row,
    settings_to_values,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (
    cards,
    presets,
    review_logs,
    user_settings,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.review_order import review_log_order
from fsrs_cards_api.infrastructure.import_export.library import _preset_dict
from fsrs_cards_api.infrastructure.media.blobs import extension_for
from fsrs_cards_api.infrastructure.planning.models import (
    revision_capacity_observations,
    revision_plan_adjustments,
    revision_plan_days,
    revision_plan_versions,
    revision_planned_reviews,
    revision_plans,
)
from fsrs_cards_api.infrastructure.reviews.models import (
    card_presentation_options,
    card_presentations,
)
from fsrs_cards_api.infrastructure.sessions.models import (
    review_session_items,
    review_sessions,
)
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.shared.media_references import (
    media_ids_in_fields,
    media_ids_in_text,
)

from . import archive as fmt
from .errors import ArchiveCancelled
from .progress import ProgressReporter


@dataclass
class ArchiveExportBundle:
    fileobj: BinaryIO
    size: int
    filename: str
    counts: dict[str, int]
    media_included: bool
    media_count: int
    media_bytes: int

    def close(self) -> None:
        self.fileobj.close()


@dataclass(slots=True)
class _FreshPlan:
    preset_id: UUID
    preset_row: dict[str, Any]
    settings_row: dict[str, Any]
    card_rows: list[dict[str, Any]]
    definition_rows: list[dict[str, Any]]


_DIRECT_TABLES = {
    "presets": presets,
    "preset_options": preset_options,
    "preset_optimizations": preset_optimizations,
    "user_settings": user_settings,
    "decks": decks,
    "tags": tags,
    "note_options": note_options,
    "cards": cards,
    "card_definitions": card_definitions,
    "card_priorities": card_priorities,
    "priority_labels": priority_labels,
    "review_logs": review_logs,
    "card_flags": card_flags,
    "card_suspensions": card_suspensions,
    "card_burials": card_burials,
    "card_schedule_changes": card_schedule_changes,
    "review_sessions": review_sessions,
    "review_session_items": review_session_items,
    "card_presentations": card_presentations,
    "card_presentation_options": card_presentation_options,
    "revision_plans": revision_plans,
    "revision_plan_versions": revision_plan_versions,
    "revision_plan_days": revision_plan_days,
    "revision_planned_reviews": revision_planned_reviews,
    "revision_capacity_observations": revision_capacity_observations,
    "revision_plan_adjustments": revision_plan_adjustments,
    "assistant_proposal_batches": assistant_proposal_batches,
    "assistant_proposal_items": assistant_proposal_items,
    "assistant_proposal_events": assistant_proposal_events,
    "retention_options": retention_options,
    "review_rating_keys": review_rating_keys,
    "browser_settings": browser_settings,
    "suggestion_settings": suggestion_settings,
}


@dataclass(frozen=True, slots=True)
class ScopeSelection:
    """The rows that belong to a deck/notes archive."""

    note_ids: frozenset[UUID]
    card_ids: frozenset[UUID]
    deck_ids: frozenset[UUID]
    note_type_ids: frozenset[UUID]
    preset_ids: frozenset[UUID]
    tag_ids: frozenset[UUID]
    session_ids: frozenset[UUID]
    group_ids: frozenset[UUID]
    profile_ids: frozenset[UUID]
    presentation_ids: frozenset[UUID]
    plan_ids: frozenset[UUID]
    version_ids: frozenset[UUID]
    assistant_batch_ids: frozenset[UUID]


def _deck_closure(
    session: Session,
    user_id: UserId,
    seed_ids: set[UUID],
) -> set[UUID]:
    rows = session.execute(
        select(decks.c.deck_id, decks.c.parent_deck_id, decks.c.deleted_at).where(
            decks.c.user_id == user_id
        )
    ).all()
    by_id = {row.deck_id: row for row in rows}
    keep: set[UUID] = set()
    for seed in seed_ids:
        current: UUID | None = seed
        while current is not None and current not in keep:
            row = by_id.get(current)
            if row is None or row.deleted_at is not None:
                break
            keep.add(current)
            current = row.parent_deck_id
    return keep


def _plan_scope(
    session: Session,
    user_id: UserId,
    card_ids: set[UUID],
) -> tuple[set[UUID], set[UUID]]:
    version_plan = {
        row.version_id: row.plan_id
        for row in session.execute(
            select(revision_plan_versions.c.version_id, revision_plan_versions.c.plan_id).where(
                revision_plan_versions.c.user_id == user_id
            )
        ).all()
    }
    cards_by_version: dict[UUID, set[UUID]] = {}
    for row in session.execute(
        select(
            revision_planned_reviews.c.version_id,
            revision_planned_reviews.c.card_id,
        ).where(revision_planned_reviews.c.user_id == user_id)
    ).all():
        cards_by_version.setdefault(row.version_id, set()).add(row.card_id)
    plan_cards: dict[UUID, set[UUID]] = {}
    for version_id, plan_id in version_plan.items():
        plan_cards.setdefault(plan_id, set()).update(
            cards_by_version.get(version_id, set())
        )
    plan_ids = {
        plan_id
        for plan_id, cards in plan_cards.items()
        if cards and cards <= card_ids
    }
    version_ids = {
        version_id
        for version_id, plan_id in version_plan.items()
        if plan_id in plan_ids
    }
    return plan_ids, version_ids


def _assistant_scope(
    session: Session,
    user_id: UserId,
    note_ids: set[UUID],
    deck_ids: set[UUID],
    note_type_ids: set[UUID],
) -> set[UUID]:
    by_batch: dict[UUID, set[tuple[UUID | None, UUID | None, UUID | None]]] = {}
    for row in session.execute(
        select(
            assistant_proposal_items.c.batch_id,
            assistant_proposal_items.c.target_note_id,
            assistant_proposal_items.c.target_deck_id,
            assistant_proposal_items.c.target_note_type_id,
        ).where(assistant_proposal_items.c.user_id == user_id)
    ).all():
        by_batch.setdefault(row.batch_id, set()).add(
            (row.target_note_id, row.target_deck_id, row.target_note_type_id)
        )
    keep: set[UUID] = set()
    for batch_id, targets in by_batch.items():
        if not targets:
            continue
        notes_t = {target[0] for target in targets if target[0] is not None}
        decks_t = {target[1] for target in targets if target[1] is not None}
        types_t = {target[2] for target in targets if target[2] is not None}
        if (
            (notes_t or decks_t or types_t)
            and notes_t <= note_ids
            and decks_t <= deck_ids
            and types_t <= note_type_ids
        ):
            keep.add(batch_id)
    return keep


def _scope_selection(
    session: Session,
    user_id: UserId,
    *,
    note_ids: set[UUID] | None,
    deck_ids: set[UUID] | None,
) -> ScopeSelection:
    note_stmt = select(
        notes.c.note_id, notes.c.deck_id, notes.c.note_type_id
    ).where(notes.c.user_id == user_id, notes.c.deleted_at.is_(None))
    if note_ids is not None:
        note_stmt = note_stmt.where(notes.c.note_id.in_(note_ids))
    if deck_ids is not None:
        note_stmt = note_stmt.where(notes.c.deck_id.in_(deck_ids))
    note_rows = session.execute(note_stmt).all()
    selected_note_ids = {row.note_id for row in note_rows}
    note_type_ids = {row.note_type_id for row in note_rows}
    kept_deck_ids = _deck_closure(
        session,
        user_id,
        set(deck_ids or ()) | {row.deck_id for row in note_rows},
    )

    card_ids: set[UUID] = set()
    if selected_note_ids:
        card_ids = set(
            session.execute(
                select(card_definitions.c.fsrs_card_id).where(
                    card_definitions.c.user_id == user_id,
                    card_definitions.c.note_id.in_(selected_note_ids),
                )
            ).scalars()
        )

    preset_ids: set[UUID] = set()
    if card_ids:
        preset_ids.update(
            session.execute(
                select(cards.c.preset_id).where(
                    cards.c.user_id == user_id,
                    cards.c.card_id.in_(card_ids),
                )
            ).scalars()
        )
    if kept_deck_ids:
        preset_ids.update(
            session.execute(
                select(decks.c.preset_id).where(
                    decks.c.user_id == user_id,
                    decks.c.deck_id.in_(kept_deck_ids),
                )
            ).scalars()
        )
    default_preset = session.execute(
        select(user_settings.c.default_preset_id).where(
            user_settings.c.user_id == user_id
        )
    ).scalar_one_or_none()
    if default_preset is not None:
        preset_ids.add(default_preset)

    tag_ids: set[UUID] = set()
    if selected_note_ids:
        tag_ids = set(
            session.execute(
                select(note_tags.c.tag_id).where(
                    note_tags.c.user_id == user_id,
                    note_tags.c.note_id.in_(selected_note_ids),
                )
            ).scalars()
        )

    session_ids: set[UUID] = set()
    by_session: dict[UUID, set[UUID]] = {}
    for row in session.execute(
        select(
            review_session_items.c.session_id,
            review_session_items.c.card_id,
        ).where(review_session_items.c.user_id == user_id)
    ).all():
        by_session.setdefault(row.session_id, set()).add(row.card_id)
    for session_id, cards_in_session in by_session.items():
        if cards_in_session and cards_in_session <= card_ids:
            session_ids.add(session_id)

    group_ids: set[UUID] = set()
    by_group: dict[UUID, set[UUID]] = {}
    for row in session.execute(
        select(group_members.c.group_id, group_members.c.card_id).where(
            group_members.c.user_id == user_id
        )
    ).all():
        by_group.setdefault(row.group_id, set()).add(row.card_id)
    for group_id, members in by_group.items():
        if members and members <= card_ids:
            group_ids.add(group_id)

    profile_ids: set[UUID] = set()
    by_profile: dict[UUID, set[UUID]] = {}
    for row in session.execute(
        select(
            weight_profile_decks.c.profile_id,
            weight_profile_decks.c.deck_id,
        ).where(weight_profile_decks.c.user_id == user_id)
    ).all():
        by_profile.setdefault(row.profile_id, set()).add(row.deck_id)
    for profile_id, weighted_decks in by_profile.items():
        if weighted_decks and weighted_decks <= kept_deck_ids:
            profile_ids.add(profile_id)

    presentation_ids: set[UUID] = set()
    if card_ids:
        presentation_ids = set(
            session.execute(
                select(card_presentations.c.presentation_id).where(
                    card_presentations.c.user_id == user_id,
                    card_presentations.c.card_id.in_(card_ids),
                )
            ).scalars()
        )

    plan_ids, version_ids = _plan_scope(session, user_id, card_ids)
    assistant_batch_ids = _assistant_scope(
        session,
        user_id,
        selected_note_ids,
        kept_deck_ids,
        note_type_ids,
    )
    return ScopeSelection(
        note_ids=frozenset(selected_note_ids),
        card_ids=frozenset(card_ids),
        deck_ids=frozenset(kept_deck_ids),
        note_type_ids=frozenset(note_type_ids),
        preset_ids=frozenset(preset_ids),
        tag_ids=frozenset(tag_ids),
        session_ids=frozenset(session_ids),
        group_ids=frozenset(group_ids),
        profile_ids=frozenset(profile_ids),
        presentation_ids=frozenset(presentation_ids),
        plan_ids=frozenset(plan_ids),
        version_ids=frozenset(version_ids),
        assistant_batch_ids=frozenset(assistant_batch_ids),
    )


def export_archive(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    mode: str,
    include_media: bool,
    media_service: MediaService,
    now: datetime,
    reporter: ProgressReporter | None = None,
    note_ids: set[UUID] | None = None,
    deck_ids: set[UUID] | None = None,
    kind: str = "collection",
    scope: Mapping[str, Any] | None = None,
    include_presets: bool = True,
) -> ArchiveExportBundle:
    if mode not in ("full", "fresh"):
        raise ValueError("mode must be 'full' or 'fresh'")
    if kind not in fmt.ARCHIVE_KINDS:
        raise ValueError("kind must be 'collection', 'deck', or 'notes'")
    exported_at = now.astimezone(UTC)
    temp = tempfile.SpooledTemporaryFile(max_size=16 * 1024 * 1024, mode="w+b")
    counts: dict[str, int] = {}
    sections: list[fmt.SectionMeta] = []
    referenced_media: set[UUID] = set()

    try:
        with zipfile.ZipFile(
            temp,
            "w",
            compression=zipfile.ZIP_DEFLATED,
            allowZip64=True,
        ) as archive:
            with session_factory() as session:
                section_names = (
                    fmt.FRESH_SECTION_NAMES
                    if mode == "fresh"
                    else fmt.SECTION_NAMES
                )
                if not include_presets:
                    section_names = tuple(
                        name
                        for name in section_names
                        if name
                        not in {
                            "presets",
                            "preset_options",
                            "preset_optimizations",
                        }
                    )
                selection = (
                    _scope_selection(
                        session,
                        user_id,
                        note_ids=note_ids,
                        deck_ids=deck_ids,
                    )
                    if kind != "collection"
                    else None
                )
                fresh_plan = (
                    _fresh_plan(session, user_id, exported_at, selection)
                    if mode == "fresh"
                    else None
                )
                if reporter is not None:
                    reporter.phase(
                        "reading", total=len(section_names), processed=0
                    )
                for index, name in enumerate(section_names, start=1):
                    _check_cancel(reporter)
                    rows, referenced = _section_rows(
                        session,
                        user_id,
                        name,
                        mode=mode,
                        now=exported_at,
                        fresh_plan=fresh_plan,
                        selection=selection,
                    )
                    referenced_media.update(referenced)
                    metas = fmt.write_sections(archive, name, rows)
                    sections.extend(metas)
                    counts[name] = sum(meta.records for meta in metas)
                    if reporter is not None:
                        reporter.advance(index, current=name)

            media_entries = _write_media(
                archive,
                user_id,
                referenced_media,
                include_media=include_media,
                media_service=media_service,
                reporter=reporter,
            )
            manifest = fmt.build_manifest(
                schema_version=_library_schema_version(),
                exported_at=exported_at.isoformat(),
                mode=mode,
                sections=sections,
                media=media_entries,
                media_included=include_media,
                counts=counts,
                kind=kind,
                scope=scope,
            )
            fmt.write_manifest(archive, manifest)

        size = temp.tell()
        temp.seek(0)
    except BaseException:
        temp.close()
        raise

    filename = _filename(mode, exported_at, kind)
    return ArchiveExportBundle(
        fileobj=cast(BinaryIO, temp),
        size=size,
        filename=filename,
        counts=counts,
        media_included=include_media,
        media_count=len(media_entries),
        media_bytes=sum(entry.byte_size for entry in media_entries),
    )


_SECTION_FILTERS: dict[str, tuple[str, str]] = {
    "preset_options": ("preset_id", "preset_ids"),
    "preset_optimizations": ("preset_id", "preset_ids"),
    "tags": ("tag_id", "tag_ids"),
    "card_priorities": ("card_id", "card_ids"),
    "review_logs": ("card_id", "card_ids"),
    "card_flags": ("card_id", "card_ids"),
    "card_suspensions": ("card_id", "card_ids"),
    "card_burials": ("card_id", "card_ids"),
    "card_schedule_changes": ("card_id", "card_ids"),
    "review_sessions": ("session_id", "session_ids"),
    "review_session_items": ("session_id", "session_ids"),
    "card_presentations": ("card_id", "card_ids"),
    "revision_plans": ("plan_id", "plan_ids"),
    "revision_plan_versions": ("plan_id", "plan_ids"),
    "revision_plan_days": ("version_id", "version_ids"),
    "revision_planned_reviews": ("version_id", "version_ids"),
    "revision_plan_adjustments": ("version_id", "version_ids"),
    "assistant_proposal_batches": ("batch_id", "assistant_batch_ids"),
    "assistant_proposal_items": ("batch_id", "assistant_batch_ids"),
    "assistant_proposal_events": ("batch_id", "assistant_batch_ids"),
}


def _section_rows(
    session: Session,
    user_id: UserId,
    name: str,
    *,
    mode: str,
    now: datetime,
    fresh_plan: _FreshPlan | None,
    selection: ScopeSelection | None = None,
) -> tuple[Iterable[Mapping[str, Any]], set[UUID]]:
    """Return the rows for one section and the media ids its notes reference."""
    referenced: set[UUID] = set()
    note_type_ids = (
        selection.note_type_ids if selection is not None else None
    )
    note_ids = selection.note_ids if selection is not None else None
    card_ids = selection.card_ids if selection is not None else None
    deck_ids = selection.deck_ids if selection is not None else None
    preset_ids = selection.preset_ids if selection is not None else None
    if name == "note_types":
        return (
            _note_type_rows(
                session,
                user_id,
                custom_only=False,
                note_type_ids=note_type_ids,
            ),
            referenced,
        )
    if name == "note_type_prefs":
        return (
            _note_type_pref_rows(
                session,
                user_id,
                note_type_ids=note_type_ids,
            ),
            referenced,
        )
    if name == "notes":
        rows, referenced = _note_rows(
            session,
            user_id,
            active_only=mode == "fresh",
            note_ids=note_ids,
        )
        return rows, referenced
    if name == "note_options":
        rows = list(
            _note_option_rows(
                session,
                user_id,
                active_only=mode == "fresh",
                note_ids=note_ids,
            )
        )
        for row in rows:
            referenced.update(media_ids_in_text(str(row.get("text") or "")))
        return rows, referenced
    if name == "card_definitions":
        if fresh_plan is not None:
            return fresh_plan.definition_rows, referenced
        return (
            _card_definition_rows(
                session,
                user_id,
                active_only=False,
                note_ids=note_ids,
            ),
            referenced,
        )
    if name == "groups":
        return (
            _group_rows(
                session,
                user_id,
                group_ids=selection.group_ids if selection is not None else None,
            ),
            referenced,
        )
    if name == "weight_profiles":
        return (
            _weight_profile_rows(
                session,
                user_id,
                profile_ids=(
                    selection.profile_ids if selection is not None else None
                ),
            ),
            referenced,
        )
    if name == "card_presentation_options":
        rows = list(
            _presentation_option_rows(
                session,
                user_id,
                presentation_ids=(
                    selection.presentation_ids
                    if selection is not None
                    else None
                ),
            )
        )
        for row in rows:
            referenced.update(media_ids_in_text(str(row.get("text") or "")))
        return rows, referenced
    if name == "decks":
        return (
            _deck_rows(
                session,
                user_id,
                mode=mode,
                fresh_plan=fresh_plan,
                deck_ids=deck_ids,
            ),
            referenced,
        )
    if name == "presets":
        if fresh_plan is not None:
            return [fresh_plan.preset_row], referenced
        return (
            _preset_rows(session, user_id, preset_ids=preset_ids),
            referenced,
        )
    if name == "user_settings":
        if fresh_plan is not None:
            return [fresh_plan.settings_row], referenced
        return _direct_rows(session, user_settings, user_id), referenced
    if name == "cards":
        if fresh_plan is not None:
            return fresh_plan.card_rows, referenced
        return (
            _direct_rows(
                session,
                cards,
                user_id,
                filter_column="card_id",
                filter_values=card_ids,
            ),
            referenced,
        )

    table = _DIRECT_TABLES.get(name)
    if table is None:
        raise ValueError(f"Unknown archive section {name!r}.")
    filter_spec = _SECTION_FILTERS.get(name)
    if filter_spec is None or selection is None:
        return _direct_rows(session, table, user_id), referenced
    filter_column, selection_attr = filter_spec
    return (
        _direct_rows(
            session,
            table,
            user_id,
            filter_column=filter_column,
            filter_values=getattr(selection, selection_attr),
        ),
        referenced,
    )


def _direct_rows(
    session: Session,
    table: Any,
    user_id: UserId,
    *,
    filter_column: str | None = None,
    filter_values: Iterable[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if "user_id" not in table.c:
        raise ValueError(
            f"Archive section table {table.name!r} has no user_id column."
        )
    stmt = select(table).where(table.c.user_id == user_id)
    if filter_values is not None:
        values = tuple(filter_values)
        if not values:
            return
        if filter_column is None or filter_column not in table.c:
            raise ValueError(
                f"Archive section table {table.name!r} has no filter column."
            )
        stmt = stmt.where(table.c[filter_column].in_(values))
    # Every other section follows its primary key; review logs follow the
    # canonical chronological rule so the archive is stable and replayable.
    if table is review_logs:
        stmt = stmt.order_by(*review_log_order())
    else:
        order = list(table.primary_key.columns) or [table.c.user_id]
        stmt = stmt.order_by(*order)
    excluded = {"user_id"} | set(fmt.DERIVED_COLUMNS.get(table.name, ()))
    for row in session.execute(stmt).mappings():
        yield {key: value for key, value in row.items() if key not in excluded}


def _note_type_rows(
    session: Session,
    user_id: UserId,
    *,
    custom_only: bool,
    note_type_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    stmt = select(note_types)
    if custom_only:
        stmt = stmt.where(note_types.c.user_id == user_id)
    else:
        stmt = stmt.where(
            (note_types.c.user_id == user_id)
            | (note_types.c.user_id.is_(None))
        )
    if note_type_ids is not None:
        if not note_type_ids:
            return
        stmt = stmt.where(note_types.c.note_type_id.in_(note_type_ids))
    excluded = {"user_id"} | set(fmt.DERIVED_COLUMNS.get("note_types", ()))
    fields_stmt = select(note_type_fields)
    templates_stmt = select(card_templates)
    for row in session.execute(stmt.order_by(note_types.c.key)).mappings():
        note_type_id = row["note_type_id"]
        fields = []
        for field in session.execute(
            fields_stmt.where(note_type_fields.c.note_type_id == note_type_id)
            .order_by(note_type_fields.c.ordinal)
        ).mappings():
            fields.append(
                {key: value for key, value in field.items() if key != "note_type_id"}
            )
        templates = []
        for template in session.execute(
            templates_stmt.where(card_templates.c.note_type_id == note_type_id)
            .order_by(card_templates.c.ordinal)
        ).mappings():
            templates.append(
                {
                    key: value
                    for key, value in template.items()
                    if key not in ("note_type_id", "name_fold")
                }
            )
        yield {
            **{key: value for key, value in row.items() if key not in excluded},
            "builtin": row["user_id"] is None,
            "fields": fields,
            "templates": templates,
        }


def _note_type_pref_rows(
    session: Session,
    user_id: UserId,
    *,
    note_type_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if note_type_ids is not None and not note_type_ids:
        return
    stmt = (
        select(note_type_prefs, note_types.c.key)
        .join(
            note_types,
            note_types.c.note_type_id == note_type_prefs.c.note_type_id,
        )
        .where(note_type_prefs.c.user_id == user_id)
        .order_by(note_types.c.key)
    )
    if note_type_ids is not None:
        stmt = stmt.where(
            note_type_prefs.c.note_type_id.in_(note_type_ids)
        )
    for row in session.execute(stmt).mappings():
        yield {
            key: value
            for key, value in row.items()
            if key not in ("user_id", "note_type_id")
        }


def _deck_rows(
    session: Session,
    user_id: UserId,
    *,
    mode: str,
    fresh_plan: _FreshPlan | None,
    deck_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if deck_ids is not None and not deck_ids:
        return
    stmt = select(decks).where(decks.c.user_id == user_id)
    if mode == "fresh":
        stmt = stmt.where(decks.c.deleted_at.is_(None))
    if deck_ids is not None:
        stmt = stmt.where(decks.c.deck_id.in_(deck_ids))
    rows = list(session.execute(stmt.order_by(decks.c.position)).mappings())
    paths = _deck_paths(rows)
    excluded = {"user_id"} | set(fmt.DERIVED_COLUMNS.get("decks", ()))
    for row in rows:
        data = {key: value for key, value in row.items() if key not in excluded}
        data["path"] = paths.get(row["deck_id"], "")
        if mode == "fresh" and fresh_plan is not None:
            data["preset_id"] = fresh_plan.preset_id
            data["retention_override"] = None
            data["priority_weight"] = 50
        yield data


def _deck_paths(rows: Sequence[Any]) -> dict[UUID, str]:
    by_id = {row["deck_id"]: row for row in rows}

    def build(deck_id: UUID, seen: set[UUID]) -> str:
        row = by_id.get(deck_id)
        if row is None or deck_id in seen:
            return ""
        parent = row.get("parent_deck_id")
        name = str(row.get("name") or "")
        if parent is None:
            return name
        prefix = build(parent, seen | {deck_id})
        return f"{prefix}::{name}" if prefix else name

    return {deck_id: build(deck_id, set()) for deck_id in by_id}


def _preset_rows(
    session: Session,
    user_id: UserId,
    *,
    preset_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if preset_ids is not None and not preset_ids:
        return
    stmt = (
        select(presets)
        .where(presets.c.user_id == user_id)
        .order_by(presets.c.created_at)
    )
    if preset_ids is not None:
        stmt = stmt.where(presets.c.preset_id.in_(preset_ids))
    for row in session.execute(stmt).mappings():
        yield _preset_dict(preset_from_row(row))


def _note_rows(
    session: Session,
    user_id: UserId,
    *,
    active_only: bool,
    note_ids: frozenset[UUID] | None = None,
) -> tuple[list[Mapping[str, Any]], set[UUID]]:
    if note_ids is not None and not note_ids:
        return [], set()
    deck_rows = list(
        session.execute(
            select(decks).where(decks.c.user_id == user_id)
        ).mappings()
    )
    paths = _deck_paths(deck_rows)
    tag_map: dict[UUID, list[str]] = {}
    tag_stmt = (
        select(note_tags.c.note_id, tags.c.name)
        .join(tags, tags.c.tag_id == note_tags.c.tag_id)
        .where(note_tags.c.user_id == user_id)
        .order_by(tags.c.name)
    )
    if note_ids is not None:
        tag_stmt = tag_stmt.where(note_tags.c.note_id.in_(note_ids))
    for note_id, tag_name in session.execute(tag_stmt):
        tag_map.setdefault(note_id, []).append(tag_name)

    stmt = (
        select(notes, note_types.c.key)
        .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
        .where(notes.c.user_id == user_id)
    )
    if active_only:
        stmt = stmt.where(notes.c.deleted_at.is_(None))
    if note_ids is not None:
        stmt = stmt.where(notes.c.note_id.in_(note_ids))
    excluded = {"user_id", "key"} | set(fmt.DERIVED_COLUMNS.get("notes", ()))
    rows: list[Mapping[str, Any]] = []
    referenced: set[UUID] = set()
    for row in session.execute(stmt.order_by(notes.c.note_id)).mappings():
        fields = fields_values(row.get("fields"))
        referenced.update(media_ids_in_fields(fields))
        rows.append(
            {
                **{key: value for key, value in row.items() if key not in excluded},
                "fields": fields,
                "note_type_key": row["key"],
                "deck_path": paths.get(row["deck_id"], ""),
                "tags": tag_map.get(row["note_id"], []),
            }
        )
    return rows, referenced


def _note_option_rows(
    session: Session,
    user_id: UserId,
    *,
    active_only: bool,
    note_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if note_ids is not None and not note_ids:
        return
    stmt = select(note_options).where(note_options.c.user_id == user_id)
    if active_only:
        stmt = stmt.where(
            note_options.c.deleted_at.is_(None),
            note_options.c.note_id.in_(
                select(notes.c.note_id).where(
                    notes.c.user_id == user_id,
                    notes.c.deleted_at.is_(None),
                )
            ),
        )
    if note_ids is not None:
        stmt = stmt.where(note_options.c.note_id.in_(note_ids))
    for row in session.execute(
        stmt.order_by(note_options.c.note_id, note_options.c.position)
    ).mappings():
        yield {
            key: value for key, value in row.items() if key != "user_id"
        }


def _card_definition_rows(
    session: Session,
    user_id: UserId,
    *,
    active_only: bool,
    note_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if note_ids is not None and not note_ids:
        return
    type_keys = {
        note_id: key
        for note_id, key in session.execute(
            select(notes.c.note_id, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(notes.c.user_id == user_id)
        )
    }
    template_keys = {
        template_id: key
        for template_id, key in session.execute(
            select(card_templates.c.template_id, card_templates.c.key)
        )
    }
    stmt = (
        select(card_definitions)
        .join(notes, notes.c.note_id == card_definitions.c.note_id)
        .where(card_definitions.c.user_id == user_id)
    )
    if active_only:
        stmt = stmt.where(
            card_definitions.c.deleted_at.is_(None),
            notes.c.deleted_at.is_(None),
        )
    if note_ids is not None:
        stmt = stmt.where(card_definitions.c.note_id.in_(note_ids))
    for row in session.execute(
        stmt.order_by(card_definitions.c.note_id, card_definitions.c.ordinal)
    ).mappings():
        yield {
            **{key: value for key, value in row.items() if key != "user_id"},
            "note_type_key": type_keys.get(row["note_id"]),
            "template_key": template_keys.get(row["template_id"]),
        }


def _presentation_option_rows(
    session: Session,
    user_id: UserId,
    *,
    presentation_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if presentation_ids is not None and not presentation_ids:
        return
    stmt = (
        select(card_presentation_options)
        .join(
            card_presentations,
            card_presentations.c.presentation_id
            == card_presentation_options.c.presentation_id,
        )
        .where(card_presentations.c.user_id == user_id)
        .order_by(
            card_presentation_options.c.presentation_id,
            card_presentation_options.c.display_position,
        )
    )
    if presentation_ids is not None:
        stmt = stmt.where(
            card_presentation_options.c.presentation_id.in_(presentation_ids)
        )
    for row in session.execute(stmt).mappings():
        yield dict(row)


def _group_rows(
    session: Session,
    user_id: UserId,
    *,
    group_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if group_ids is not None and not group_ids:
        return
    members: dict[UUID, list[UUID]] = {}
    for group_id, card_id in session.execute(
        select(group_members.c.group_id, group_members.c.card_id)
        .where(group_members.c.user_id == user_id)
        .order_by(group_members.c.card_id)
    ):
        members.setdefault(group_id, []).append(card_id)
    for row in session.execute(
        select(groups)
        .where(
            groups.c.user_id == user_id,
            *(
                [groups.c.group_id.in_(group_ids)]
                if group_ids is not None
                else []
            ),
        )
        .order_by(groups.c.name)
    ).mappings():
        yield {
            **{key: value for key, value in row.items() if key != "user_id"},
            "member_card_ids": members.get(row["group_id"], []),
        }


def _weight_profile_rows(
    session: Session,
    user_id: UserId,
    *,
    profile_ids: frozenset[UUID] | None = None,
) -> Iterable[Mapping[str, Any]]:
    if profile_ids is not None and not profile_ids:
        return
    weights: dict[UUID, dict[str, int]] = {}
    for profile_id, deck_id, weight in session.execute(
        select(
            weight_profile_decks.c.profile_id,
            weight_profile_decks.c.deck_id,
            weight_profile_decks.c.weight_tenths,
        ).where(weight_profile_decks.c.user_id == user_id)
    ):
        weights.setdefault(profile_id, {})[str(deck_id)] = weight
    for row in session.execute(
        select(weight_profiles)
        .where(
            weight_profiles.c.user_id == user_id,
            *(
                [weight_profiles.c.profile_id.in_(profile_ids)]
                if profile_ids is not None
                else []
            ),
        )
        .order_by(weight_profiles.c.name)
    ).mappings():
        yield {
            **{key: value for key, value in row.items() if key != "user_id"},
            "weights": weights.get(row["profile_id"], {}),
        }


def _fresh_plan(
    session: Session,
    user_id: UserId,
    now: datetime,
    selection: ScopeSelection | None = None,
) -> _FreshPlan:
    preset = SchedulingPreset.default(user_id, now=now)
    preset_row = _preset_dict(preset)
    settings = UserSettings(
        user_id=user_id,
        timezone="UTC",
        default_preset_id=preset.id,
    )
    settings_row = settings_to_values(settings)
    settings_row.pop("user_id", None)

    note_filter = [notes.c.user_id == user_id]
    definition_filter = [
        card_definitions.c.user_id == user_id,
        card_definitions.c.deleted_at.is_(None),
        notes.c.deleted_at.is_(None),
    ]
    if selection is not None:
        note_filter.append(notes.c.note_id.in_(selection.note_ids))
        definition_filter.append(
            notes.c.note_id.in_(selection.note_ids)
        )
    type_keys = {
        note_id: key
        for note_id, key in session.execute(
            select(notes.c.note_id, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(*note_filter)
        )
    }
    template_keys = {
        template_id: key
        for template_id, key in session.execute(
            select(card_templates.c.template_id, card_templates.c.key)
        )
    }
    definitions = list(
        session.execute(
            select(card_definitions)
            .join(notes, notes.c.note_id == card_definitions.c.note_id)
            .where(*definition_filter)
            .order_by(card_definitions.c.note_id, card_definitions.c.ordinal)
        ).mappings()
    )
    card_rows: list[dict[str, Any]] = []
    definition_rows: list[dict[str, Any]] = []
    for definition in definitions:
        card = Card.new(user_id, PresetId(preset.id), now)
        values = card_to_values(card)
        values.pop("user_id", None)
        card_rows.append(values)
        definition_rows.append(
            {
                **{
                    key: value
                    for key, value in definition.items()
                    if key not in ("user_id", "deleted_at")
                },
                "fsrs_card_id": values["card_id"],
                "deleted_at": None,
                "note_type_key": type_keys.get(definition["note_id"]),
                "template_key": template_keys.get(definition["template_id"]),
            }
        )
    return _FreshPlan(
        preset_id=preset.id,
        preset_row=preset_row,
        settings_row=settings_row,
        card_rows=card_rows,
        definition_rows=definition_rows,
    )


def _write_media(
    archive: zipfile.ZipFile,
    user_id: UserId,
    referenced: set[UUID],
    *,
    include_media: bool,
    media_service: MediaService,
    reporter: ProgressReporter | None,
) -> tuple[fmt.MediaEntry, ...]:
    entries: list[fmt.MediaEntry] = []
    records = [
        (metadata, tags)
        for metadata, tags in media_service.list_archive_media(user_id)
        if metadata.media_id in referenced
    ]
    if reporter is not None:
        reporter.phase("media", total=len(records), processed=0)
    for index, (metadata, media_tags) in enumerate(records, start=1):
        _check_cancel(reporter)
        path = (
            f"media/{metadata.sha256}{extension_for(metadata.mime_type)}"
            if include_media
            else None
        )
        if path is not None:
            content = media_service.get_content(user_id, metadata.media_id)
            if content.sha256 != metadata.sha256:
                raise ValueError(
                    f"Media {metadata.media_id} does not match its stored SHA-256."
                )
            archive.writestr(path, content.content, compress_type=zipfile.ZIP_STORED)
        entries.append(
            fmt.MediaEntry(
                media_id=metadata.media_id,
                path=path,
                sha256=metadata.sha256,
                byte_size=metadata.byte_size,
                mime_type=metadata.mime_type,
                original_name=metadata.original_name,
                description=metadata.description,
                created_at=metadata.created_at,
                width=metadata.width,
                height=metadata.height,
                duration_ms=metadata.duration_ms,
                tags=tuple(media_tags),
            )
        )
        if reporter is not None:
            reporter.advance(index, current=metadata.original_name)
    return tuple(entries)


def _check_cancel(reporter: ProgressReporter | None) -> None:
    if reporter is not None and reporter.cancelled:
        raise ArchiveCancelled()


def _library_schema_version() -> int:
    from fsrs_cards_api.infrastructure.database.schema import (
        EXPECTED_SCHEMA_VERSION,
    )

    return EXPECTED_SCHEMA_VERSION


def _filename(
    mode: str,
    exported_at: datetime,
    kind: str = "collection",
) -> str:
    stamp = exported_at.strftime("%Y%m%d-%H%M%S")
    label = "fresh" if mode == "fresh" else kind
    extension = ".fsz" if kind == "collection" else ".fszd"
    return f"fsrs-cards-{label}-{stamp}{extension}"
