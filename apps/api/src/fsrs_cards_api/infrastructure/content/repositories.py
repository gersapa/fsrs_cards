"""SQLAlchemy repositories for authored content and app-owned metadata."""

from __future__ import annotations

from collections.abc import Collection, Iterator, Mapping, Sequence
from dataclasses import replace
from datetime import date, datetime
from typing import Any, Literal, cast
from uuid import UUID, uuid4

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_day import StudyDay
from sqlalchemy import (
    and_,
    bindparam,
    case,
    delete,
    false,
    func,
    insert,
    or_,
    select,
    update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.fsrs_adapter.errors import (
    describe,
    unique_conflict_columns,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.modules.content.browser_settings import BrowserSettings
from fsrs_cards_api.modules.content.daily_limits import DeckTodayLimits
from fsrs_cards_api.modules.content.deletion import TEMPLATE
from fsrs_cards_api.modules.content.errors import (
    ContentError,
    DuplicateName,
    InvalidImportance,
    InvalidNote,
)
from fsrs_cards_api.modules.content.hashing import canonical_tag
from fsrs_cards_api.modules.content.importance import (
    DEFAULT_IMPORTANCE_LABELS,
    validate_tenths,
    validate_tier,
)
from fsrs_cards_api.modules.content.models import (
    BrowserAggregateCounts,
    BrowserImportance,
    BrowserRecord,
    BrowserSearchContext,
    BrowserSearchPage,
    BuiltinNoteTypeState,
    CardDefinition,
    CardTemplate,
    Deck,
    Group,
    ImportanceLabel,
    Note,
    NoteGuidEntry,
    NoteImportCandidate,
    NoteOption,
    NoteReference,
    NoteStudySummary,
    NoteType,
    PresetOptimization,
    PresetOptions,
    PresetRescheduleCounts,
    StatisticsCardSource,
    TagSummary,
    WeightProfile,
)
from fsrs_cards_api.modules.content.note_tags import MAX_TAG_LENGTH
from fsrs_cards_api.modules.content.ports import Cursor, ScheduleChangeRecord
from fsrs_cards_api.modules.content.search import SearchExpression
from fsrs_cards_api.modules.content.search_projection import (
    FieldSpec,
    SearchFieldProjection,
    deck_paths,
    project_note,
    project_tags,
)
from fsrs_cards_api.modules.content.suggestion_settings import SuggestionSettings
from fsrs_cards_api.modules.revision_simulator.models import (
    SavedRevisionSimulationDefault,
)
from fsrs_cards_api.shared.generation import bump_retrieval_generation

from .browser_index import (
    SqlBrowserIndexRepository,
    mark_card_dirty,
    mark_importance_dirty,
    mark_note_dirty,
)
from .mappers import (
    card_definition_from_row,
    card_definition_to_values,
    deck_from_row,
    deck_to_values,
    fields_values,
    group_from_row,
    group_to_values,
    importance_label_from_row,
    note_from_row,
    note_to_values,
    note_type_from_rows,
    option_from_row,
    option_to_values,
    weight_profile_from_row,
    weight_profile_to_values,
)
from .models import (
    browser_cards,
    browser_settings,
    card_burials,
    card_definitions,
    card_flags,
    card_importance,
    card_schedule_changes,
    card_skips,
    card_suspensions,
    card_templates,
    deck_daily_limits_today,
    decks,
    group_members,
    groups,
    importance_labels,
    note_options,
    note_search_fields,
    note_tags,
    note_type_fields,
    note_type_prefs,
    note_types,
    notes,
    preset_optimizations,
    preset_options,
    retention_options,
    review_rating_keys,
    revision_simulator_defaults,
    suggestion_settings,
    tags,
    weight_profile_decks,
    weight_profiles,
)
from .search_sql import compile_order, compile_search


def _raise_storage_error(exc: IntegrityError) -> None:
    raise InvalidNote(describe(exc)) from exc


_BULK_CHUNK_SIZE = 500
"""Rows per statement in note-type bulk edits and search rebuilds."""


_NOTE_SAVE_COLUMNS = (
    "note_type_id",
    "deck_id",
    "guid",
    "content_hash",
    "revision",
    "fields",
    "importance",
    "deleted_at",
    "deleted_reason",
    "deletion_batch_id",
    "created_at",
    "updated_at",
    "search_text_raw",
    "search_text_fold",
    "has_searchable_fields",
    "sort_text",
    "answer_text",
)

_NOTE_SEARCH_COLUMNS = (
    "search_text_raw",
    "search_text_fold",
    "has_searchable_fields",
    "sort_text",
    "tags_text",
    "answer_text",
)

_CARD_DEFINITION_SAVE_COLUMNS = (
    "note_id",
    "template_id",
    "fsrs_card_id",
    "ordinal",
    "deleted_at",
    "deleted_reason",
    "deletion_batch_id",
    "created_at",
    "updated_at",
)


def _bulk_update(
    table: Any,
    key_column: Any,
    columns: Sequence[str],
) -> Any:
    """An UPDATE bound by (user_id, primary key) for ``executemany`` use."""
    return (
        update(table)
        .where(
            table.c.user_id == bindparam("b_user_id"),
            key_column == bindparam("b_pk"),
        )
        .values({name: bindparam(f"v_{name}") for name in columns})
    )


def _bulk_row(
    user_id: UserId,
    primary_key: Any,
    values: Mapping[str, Any],
) -> dict[str, Any]:
    row = {f"v_{name}": value for name, value in values.items()}
    row["b_user_id"] = user_id
    row["b_pk"] = primary_key
    return row


class SqlNoteTypeRepository:
    """Built-in (shared) and custom (user-owned) note types.

    Built-in rows live once; each user's rename, LaTeX options, and hidden flag
    come from ``note_type_user_prefs``. Custom rows belong to one user.
    """

    def __init__(self, session: Session) -> None:
        self._session = session
        self._catalogue: dict[tuple[UserId, bool], tuple[NoteType, ...]] = {}

    def _invalidate(self) -> None:
        self._catalogue.clear()
        bump_retrieval_generation()

    def _visible_rows(
        self,
        user_id: UserId,
        *,
        include_hidden: bool = False,
    ) -> list[dict[str, Any]]:
        pref = note_type_prefs.alias("pref")
        query = (
            select(
                note_types.c.note_type_id,
                note_types.c.user_id,
                note_types.c.key,
                func.coalesce(pref.c.name, note_types.c.name).label("name"),
                note_types.c.schema_version,
                func.coalesce(pref.c.latex_header, note_types.c.latex_header).label(
                    "latex_header"
                ),
                func.coalesce(pref.c.latex_footer, note_types.c.latex_footer).label(
                    "latex_footer"
                ),
                func.coalesce(pref.c.latex_svg, note_types.c.latex_svg).label(
                    "latex_svg"
                ),
                func.coalesce(
                    pref.c.allows_multiple_correct,
                    note_types.c.allows_multiple_correct,
                ).label("allows_multiple_correct"),
                func.coalesce(
                    pref.c.quick_add, note_types.c.quick_add
                ).label("quick_add"),
                note_types.c.sort_field_ordinal,
            )
            .outerjoin(
                pref,
                and_(
                    pref.c.note_type_id == note_types.c.note_type_id,
                    pref.c.user_id == user_id,
                ),
            )
            .where(or_(note_types.c.user_id.is_(None), note_types.c.user_id == user_id))
            .order_by(note_types.c.name, note_types.c.key)
        )
        if not include_hidden:
            query = query.where(or_(pref.c.hidden.is_(None), pref.c.hidden.is_(False)))
        return [dict(row) for row in self._session.execute(query).mappings().all()]

    def _assemble(self, rows: Sequence[Any]) -> tuple[NoteType, ...]:
        if not rows:
            return ()
        ids = [row["note_type_id"] for row in rows]
        field_rows = self._session.execute(
            select(note_type_fields)
            .where(note_type_fields.c.note_type_id.in_(ids))
            .order_by(note_type_fields.c.note_type_id, note_type_fields.c.ordinal)
        ).mappings().all()
        template_rows = self._session.execute(
            select(card_templates)
            .where(
                card_templates.c.note_type_id.in_(ids),
                card_templates.c.deleted_at.is_(None),
            )
            .order_by(card_templates.c.note_type_id, card_templates.c.ordinal)
        ).mappings().all()
        fields_by_type: dict[UUID, list[dict[str, object]]] = {}
        for row in field_rows:
            fields_by_type.setdefault(row["note_type_id"], []).append(dict(row))
        templates_by_type: dict[UUID, list[dict[str, object]]] = {}
        for row in template_rows:
            templates_by_type.setdefault(row["note_type_id"], []).append(dict(row))
        return tuple(
            note_type_from_rows(
                row,
                fields_by_type.get(row["note_type_id"], []),
                templates_by_type.get(row["note_type_id"], []),
            )
            for row in rows
        )

    def list_for_user(
        self,
        user_id: UserId,
        *,
        include_hidden: bool = False,
    ) -> Sequence[NoteType]:
        """Read the catalogue once per unit of work.

        Note-type lookups happen inside per-item loops (assistant batches,
        note writes, retrieval documents). The catalogue is small and changes
        only through this repository's mutators, which clear the cache.
        """
        key = (user_id, include_hidden)
        cached = self._catalogue.get(key)
        if cached is None:
            cached = self._assemble(
                self._visible_rows(user_id, include_hidden=include_hidden)
            )
            self._catalogue[key] = cached
        return cached

    def get(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        include_hidden: bool = False,
    ) -> NoteType | None:
        return next(
            (
                note_type
                for note_type in self.list_for_user(
                    user_id,
                    include_hidden=include_hidden,
                )
                if note_type.id == note_type_id
            ),
            None,
        )

    def get_by_key(
        self,
        user_id: UserId,
        key: str,
        *,
        include_hidden: bool = False,
    ) -> NoteType | None:
        return next(
            (
                note_type
                for note_type in self.list_for_user(
                    user_id,
                    include_hidden=include_hidden,
                )
                if note_type.key == key
            ),
            None,
        )

    def count_notes(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> int:
        query = (
            select(func.count())
            .select_from(notes)
            .where(
                notes.c.user_id == user_id,
                notes.c.note_type_id == note_type_id,
            )
        )
        if not include_deleted:
            query = query.where(notes.c.deleted_at.is_(None))
        return int(self._session.execute(query).scalar_one())

    def list_builtin_states(
        self,
        user_id: UserId,
    ) -> Sequence[BuiltinNoteTypeState]:
        """Every shared default with this user's overrides, visible or not."""
        pref = note_type_prefs.alias("pref")
        rows = (
            self._session.execute(
                select(
                    note_types.c.note_type_id,
                    note_types.c.key,
                    note_types.c.name,
                    note_types.c.latex_header,
                    note_types.c.latex_footer,
                    note_types.c.latex_svg,
                    note_types.c.allows_multiple_correct,
                    note_types.c.quick_add,
                    pref.c.name.label("pref_name"),
                    pref.c.latex_header.label("pref_latex_header"),
                    pref.c.latex_footer.label("pref_latex_footer"),
                    pref.c.latex_svg.label("pref_latex_svg"),
                    pref.c.allows_multiple_correct.label(
                        "pref_allows_multiple_correct"
                    ),
                    pref.c.quick_add.label("pref_quick_add"),
                    func.coalesce(pref.c.hidden, false()).label("hidden"),
                )
                .select_from(
                    note_types.outerjoin(
                        pref,
                        and_(
                            pref.c.note_type_id == note_types.c.note_type_id,
                            pref.c.user_id == user_id,
                        ),
                    )
                )
                .where(note_types.c.user_id.is_(None))
                .order_by(note_types.c.name)
            )
            .mappings()
            .all()
        )
        states: list[BuiltinNoteTypeState] = []
        for row in rows:
            modified = any(
                value is not None and value != default
                for default, value in (
                    (row["name"], row["pref_name"]),
                    (row["latex_header"], row["pref_latex_header"]),
                    (row["latex_footer"], row["pref_latex_footer"]),
                    (row["latex_svg"], row["pref_latex_svg"]),
                    (
                        row["allows_multiple_correct"],
                        row["pref_allows_multiple_correct"],
                    ),
                    (row["quick_add"], row["pref_quick_add"]),
                )
            )
            states.append(
                BuiltinNoteTypeState(
                    id=row["note_type_id"],
                    key=row["key"],
                    name=row["name"],
                    current_name=(
                        row["pref_name"]
                        if row["pref_name"] is not None
                        else row["name"]
                    ),
                    hidden=bool(row["hidden"]),
                    modified=modified,
                )
            )
        return tuple(states)

    def add(self, note_type: NoteType, *, now: datetime) -> None:
        self._invalidate()
        self._session.execute(
            insert(note_types).values(
                note_type_id=note_type.id,
                user_id=note_type.user_id,
                key=note_type.key,
                name=note_type.name,
                schema_version=note_type.schema_version,
                latex_header=note_type.latex_header,
                latex_footer=note_type.latex_footer,
                latex_svg=note_type.latex_svg,
                sort_field_ordinal=note_type.sort_field_ordinal,
                allows_multiple_correct=note_type.allows_multiple_correct,
                quick_add=note_type.quick_add,
                created_at=now,
                updated_at=now,
            )
        )
        for field in note_type.fields:
            self._session.execute(
                insert(note_type_fields).values(
                    note_type_id=note_type.id,
                    ordinal=field.ordinal,
                    name=field.name,
                    field_type=field.field_type,
                    required=field.required,
                    description=field.description,
                    font_name=field.font_name,
                    font_size=field.font_size,
                    html_editor=field.html_editor,
                    rtl=field.rtl,
                    collapsed=field.collapsed,
                    exclude_from_search=field.exclude_from_search,
                )
            )
        for template in note_type.templates:
            self._session.execute(
                insert(card_templates).values(
                    template_id=template.id,
                    note_type_id=note_type.id,
                    key=template.key,
                    name=template.name,
                    name_fold=template.name.casefold(),
                    ordinal=template.ordinal,
                    render=dict(template.render),
                )
            )

    def save(
        self,
        user_id: UserId,
        note_type: NoteType,
        *,
        now: datetime,
    ) -> None:
        self._invalidate()
        if note_type.user_id is None:
            self._save_prefs(
                user_id,
                note_type.id,
                now=now,
                name=note_type.name,
                latex_header=note_type.latex_header,
                latex_footer=note_type.latex_footer,
                latex_svg=note_type.latex_svg,
                allows_multiple_correct=note_type.allows_multiple_correct,
                quick_add=note_type.quick_add,
            )
            return
        self._session.execute(
            update(note_types)
            .where(note_types.c.note_type_id == note_type.id)
            .values(
                name=note_type.name,
                latex_header=note_type.latex_header,
                latex_footer=note_type.latex_footer,
                latex_svg=note_type.latex_svg,
                sort_field_ordinal=note_type.sort_field_ordinal,
                allows_multiple_correct=note_type.allows_multiple_correct,
                quick_add=note_type.quick_add,
                updated_at=now,
            )
        )

    def _save_prefs(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        now: datetime,
        **values: object,
    ) -> None:
        self._invalidate()
        pref = note_type_prefs.alias("pref")
        existing = self._session.execute(
            select(pref).where(
                pref.c.user_id == user_id,
                pref.c.note_type_id == note_type_id,
            )
        ).mappings().first()
        if existing is None:
            initial = {"hidden": False, **values}
            self._session.execute(
                insert(note_type_prefs).values(
                    user_id=user_id,
                    note_type_id=note_type_id,
                    updated_at=now,
                    **initial,
                )
            )
            return
        self._session.execute(
            update(note_type_prefs)
            .where(
                note_type_prefs.c.user_id == user_id,
                note_type_prefs.c.note_type_id == note_type_id,
            )
            .values(updated_at=now, **values)
        )

    def replace_fields(
        self,
        note_type_id: UUID,
        fields: Sequence[Any],
    ) -> None:
        self._invalidate()
        self._session.execute(
            delete(note_type_fields).where(
                note_type_fields.c.note_type_id == note_type_id
            )
        )
        for field in fields:
            self._session.execute(
                insert(note_type_fields).values(
                    note_type_id=note_type_id,
                    ordinal=field.ordinal,
                    name=field.name,
                    field_type=field.field_type,
                    required=field.required,
                    description=field.description,
                    font_name=field.font_name,
                    font_size=field.font_size,
                    html_editor=field.html_editor,
                    rtl=field.rtl,
                    collapsed=field.collapsed,
                    exclude_from_search=field.exclude_from_search,
                )
            )

    def update_template(
        self,
        template_id: UUID,
        *,
        name: str | None = None,
        render: Mapping[str, Any] | None = None,
    ) -> None:
        self._invalidate()
        values: dict[str, Any] = {}
        if name is not None:
            values["name"] = name
            values["name_fold"] = name.casefold()
        if render is not None:
            values["render"] = dict(render)
        if not values:
            return
        self._session.execute(
            update(card_templates)
            .where(card_templates.c.template_id == template_id)
            .values(**values)
        )

    def add_template(
        self,
        note_type_id: UUID,
        template: CardTemplate,
        *,
        ordinal: int,
    ) -> None:
        self._invalidate()
        self._session.execute(
            insert(card_templates).values(
                template_id=template.id,
                note_type_id=note_type_id,
                key=template.key,
                name=template.name,
                name_fold=template.name.casefold(),
                ordinal=ordinal,
                render=dict(template.render),
            )
        )

    def rebuild_template_name_folds(self, user_id: UserId) -> None:
        rows = self._session.execute(
            select(card_templates.c.template_id, card_templates.c.name)
            .join(note_types, note_types.c.note_type_id == card_templates.c.note_type_id)
            .where(
                or_(
                    note_types.c.user_id.is_(None),
                    note_types.c.user_id == user_id,
                )
            )
        ).all()
        for template_id, name in rows:
            self._session.execute(
                update(card_templates)
                .where(card_templates.c.template_id == template_id)
                .values(name_fold=str(name).casefold())
            )

    def soft_delete_template(self, template_id: UUID, *, now: datetime) -> None:
        self._invalidate()
        self._session.execute(
            update(card_templates)
            .where(card_templates.c.template_id == template_id)
            .values(deleted_at=now)
        )

    def reorder_templates(
        self,
        note_type_id: UUID,
        ordered_ids: Sequence[UUID],
    ) -> None:
        self._invalidate()
        # Unique (note_type_id, ordinal): move every row out of the target range
        # first, then assign the final positions.
        self._session.execute(
            update(card_templates)
            .where(card_templates.c.note_type_id == note_type_id)
            .values(ordinal=card_templates.c.ordinal + 10000)
        )
        for ordinal, template_id in enumerate(ordered_ids):
            self._session.execute(
                update(card_templates)
                .where(card_templates.c.template_id == template_id)
                .values(ordinal=ordinal)
            )

    def hide(self, user_id: UserId, note_type_id: UUID, *, now: datetime) -> None:
        self._save_prefs(user_id, note_type_id, now=now, hidden=True)

    def restore_prefs(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        name: str | None,
        now: datetime,
    ) -> None:
        """Clear this user's overrides and hidden flag on a shared default."""
        self._invalidate()
        self._session.execute(
            delete(note_type_prefs).where(
                note_type_prefs.c.user_id == user_id,
                note_type_prefs.c.note_type_id == note_type_id,
            )
        )
        if name is not None:
            self._save_prefs(user_id, note_type_id, now=now, name=name)

    def delete(self, note_type_id: UUID) -> None:
        self._invalidate()
        self._session.execute(
            delete(note_type_fields).where(
                note_type_fields.c.note_type_id == note_type_id
            )
        )
        self._session.execute(
            delete(card_templates).where(card_templates.c.note_type_id == note_type_id)
        )
        self._session.execute(
            delete(note_types).where(note_types.c.note_type_id == note_type_id)
        )


class SqlDeckRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(self, user_id: UserId, deck_id: UUID) -> Deck | None:
        row = self._session.execute(
            select(decks).where(
                decks.c.user_id == user_id,
                decks.c.deck_id == deck_id,
            )
        ).mappings().first()
        return deck_from_row(row) if row is not None else None

    def list_for_user(
        self,
        user_id: UserId,
        *,
        include_deleted: bool = False,
    ) -> Sequence[Deck]:
        conditions = [decks.c.user_id == user_id]
        if not include_deleted:
            conditions.append(decks.c.deleted_at.is_(None))
        rows = self._session.execute(
            select(decks)
            .where(*conditions)
            .order_by(decks.c.position, decks.c.created_at, decks.c.deck_id)
        ).mappings()
        return tuple(deck_from_row(row) for row in rows)

    def add(self, user_id: UserId, deck: Deck) -> None:
        if deck.user_id != user_id:
            raise InvalidNote("deck does not belong to this user")
        try:
            self._session.execute(insert(decks).values(**deck_to_values(deck)))
        except IntegrityError as exc:
            _raise_storage_error(exc)
        self._sync_paths(user_id)

    def save(self, user_id: UserId, deck: Deck) -> None:
        if deck.user_id != user_id:
            raise InvalidNote("deck does not belong to this user")
        self._session.execute(
            update(decks)
            .where(decks.c.user_id == user_id, decks.c.deck_id == deck.id)
            .values(**deck_to_values(deck))
        )
        # A move or rename changes the rendered deck path for descendant
        # cards; the browser projection joins paths at read time, so only the
        # cached note content needs its generation bumped.
        self._sync_paths(user_id)

    def rebuild_paths(self, user_id: UserId) -> None:
        self._sync_paths(user_id)

    def _sync_paths(self, user_id: UserId) -> None:
        rows = self._session.execute(
            select(decks).where(decks.c.user_id == user_id)
        ).mappings()
        user_decks = [deck_from_row(row) for row in rows]
        paths = deck_paths(user_decks)
        for deck in user_decks:
            path = paths.get(deck.id, "")
            self._session.execute(
                update(decks)
                .where(decks.c.user_id == user_id, decks.c.deck_id == deck.id)
                .values(path_text=path, path_fold=path.casefold())
            )
        # {{Deck}}/{{Subdeck}} render from the path, so cached card content
        # must refresh when a deck is added, renamed, or moved.
        bump_retrieval_generation()

    def list_ancestors(self, user_id: UserId, deck_id: UUID) -> Sequence[Deck]:
        chain: list[Deck] = []
        seen: set[UUID] = set()
        current_id: UUID | None = deck_id
        while current_id is not None and current_id not in seen and len(chain) < 100:
            seen.add(current_id)
            deck = self.get(user_id, current_id)
            if deck is None:
                break
            chain.append(deck)
            current_id = deck.parent_id
        return tuple(chain)

    def count_active_children(self, user_id: UserId, deck_id: UUID) -> int:
        return int(
            self._session.execute(
                select(func.count())
                .select_from(decks)
                .where(
                    decks.c.user_id == user_id,
                    decks.c.parent_deck_id == deck_id,
                    decks.c.deleted_at.is_(None),
                )
            ).scalar_one()
        )

    def max_position(self, user_id: UserId, parent_id: UUID | None) -> int:
        condition = (
            decks.c.parent_deck_id.is_(None)
            if parent_id is None
            else decks.c.parent_deck_id == parent_id
        )
        value = self._session.execute(
            select(func.max(decks.c.position)).where(
                decks.c.user_id == user_id,
                condition,
            )
        ).scalar_one_or_none()
        return -1 if value is None else int(value)

    def today_limits(
        self,
        user_id: UserId,
        deck_ids: Collection[UUID],
        study_day: StudyDay,
    ) -> Mapping[UUID, DeckTodayLimits]:
        if not deck_ids:
            return {}
        rows = self._session.execute(
            select(deck_daily_limits_today).where(
                deck_daily_limits_today.c.user_id == user_id,
                deck_daily_limits_today.c.deck_id.in_(tuple(deck_ids)),
                deck_daily_limits_today.c.study_day == study_day.value,
            )
        ).mappings()
        return {
            row["deck_id"]: DeckTodayLimits(
                deck_id=row["deck_id"],
                study_day=study_day,
                new_per_day=row["new_per_day"],
                reviews_per_day=row["reviews_per_day"],
                updated_at=row["updated_at"],
            )
            for row in rows
        }

    def set_today_limits(self, user_id: UserId, limits: DeckTodayLimits) -> None:
        self._session.execute(
            delete(deck_daily_limits_today).where(
                deck_daily_limits_today.c.user_id == user_id,
                deck_daily_limits_today.c.deck_id == limits.deck_id,
                deck_daily_limits_today.c.study_day == limits.study_day.value,
            )
        )
        if limits.new_per_day is None and limits.reviews_per_day is None:
            return
        self._session.execute(
            insert(deck_daily_limits_today).values(
                user_id=user_id,
                deck_id=limits.deck_id,
                study_day=limits.study_day.value,
                new_per_day=limits.new_per_day,
                reviews_per_day=limits.reviews_per_day,
                updated_at=limits.updated_at,
            )
        )

    def delete_today_limits(
        self,
        user_id: UserId,
        deck_id: UUID,
        study_day: StudyDay,
    ) -> bool:
        result = self._session.execute(
            delete(deck_daily_limits_today).where(
                deck_daily_limits_today.c.user_id == user_id,
                deck_daily_limits_today.c.deck_id == deck_id,
                deck_daily_limits_today.c.study_day == study_day.value,
            )
        )
        return int(cast(Any, result).rowcount) > 0


class SqlNoteRepository:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._projection_specs: dict[
            UUID, tuple[tuple[FieldSpec, ...], int]
        ] = {}
        self._browser_index = SqlBrowserIndexRepository(session)

    def _projection_for(self, note_type_id: UUID) -> tuple[tuple[FieldSpec, ...], int]:
        cached = self._projection_specs.get(note_type_id)
        if cached is not None:
            return cached
        sort_ordinal = self._session.execute(
            select(note_types.c.sort_field_ordinal).where(
                note_types.c.note_type_id == note_type_id
            )
        ).scalar_one_or_none()
        specs = tuple(
            FieldSpec(
                name=str(row.name),
                ordinal=int(row.ordinal),
                exclude_from_search=bool(row.exclude_from_search),
            )
            for row in self._session.execute(
                select(
                    note_type_fields.c.ordinal,
                    note_type_fields.c.name,
                    note_type_fields.c.exclude_from_search,
                )
                .where(note_type_fields.c.note_type_id == note_type_id)
                .order_by(note_type_fields.c.ordinal)
            )
        )
        cached = (specs, int(sort_ordinal) if sort_ordinal is not None else 0)
        self._projection_specs[note_type_id] = cached
        return cached

    def _derived_values(
        self,
        note: Note,
    ) -> tuple[dict[str, Any], tuple[SearchFieldProjection, ...]]:
        specs, sort_ordinal = self._projection_for(note.note_type_id)
        projection = project_note(note.fields, specs, sort_ordinal)
        return (
            {
                "search_text_raw": projection.search_text_raw,
                "search_text_fold": projection.search_text_fold,
                "has_searchable_fields": projection.has_searchable_fields,
                "sort_text": projection.sort_text,
                "answer_text": projection.answer_text,
            },
            projection.fields,
        )

    def _replace_search_fields(
        self,
        user_id: UserId,
        note_id: UUID,
        fields: Collection[SearchFieldProjection],
        *,
        replace: bool = True,
    ) -> None:
        if replace:
            self._session.execute(
                delete(note_search_fields).where(
                    note_search_fields.c.user_id == user_id,
                    note_search_fields.c.note_id == note_id,
                )
            )
        if not fields:
            return
        self._session.execute(
            insert(note_search_fields),
            [
                {
                    "user_id": user_id,
                    "note_id": note_id,
                    "ordinal": field.ordinal,
                    "field_name": field.field_name,
                    "field_name_fold": field.field_name_fold,
                    "field_text": field.field_text,
                    "field_fold": field.field_fold,
                    "searchable": field.searchable,
                }
                for field in fields
            ],
        )

    def rebuild_search_index(
        self,
        user_id: UserId,
        note_type_id: UUID | None = None,
    ) -> None:
        """Recompute the search projection for one note type or the whole user."""
        if note_type_id is None:
            self._projection_specs.clear()
        else:
            self._projection_specs.pop(note_type_id, None)
        conditions = [notes.c.user_id == user_id]
        if note_type_id is not None:
            conditions.append(notes.c.note_type_id == note_type_id)
        rows = self._session.execute(
            select(
                notes.c.note_id,
                notes.c.note_type_id,
                notes.c.fields,
            ).where(*conditions)
        ).all()
        tag_rows = self._session.execute(
            select(note_tags.c.note_id, tags.c.name)
            .join(tags, tags.c.tag_id == note_tags.c.tag_id)
            .where(note_tags.c.user_id == user_id)
        ).all()
        tags_by_note: dict[UUID, list[str]] = {}
        for note_id, name in tag_rows:
            tags_by_note.setdefault(note_id, []).append(str(name))
        for start in range(0, len(rows), _BULK_CHUNK_SIZE):
            batch = rows[start : start + _BULK_CHUNK_SIZE]
            note_ids = [row.note_id for row in batch]
            note_rows: list[dict[str, Any]] = []
            search_rows: list[dict[str, Any]] = []
            for row in batch:
                specs, sort_ordinal = self._projection_for(row.note_type_id)
                projection = project_note(
                    fields_values(row.fields),
                    specs,
                    sort_ordinal,
                )
                note_rows.append(
                    _bulk_row(
                        user_id,
                        row.note_id,
                        {
                            "search_text_raw": projection.search_text_raw,
                            "search_text_fold": projection.search_text_fold,
                            "has_searchable_fields": (
                                projection.has_searchable_fields
                            ),
                            "sort_text": projection.sort_text,
                            "tags_text": project_tags(
                                tags_by_note.get(row.note_id, [])
                            ),
                            "answer_text": projection.answer_text,
                        },
                    )
                )
                search_rows.extend(
                    {
                        "user_id": user_id,
                        "note_id": row.note_id,
                        "ordinal": field.ordinal,
                        "field_name": field.field_name,
                        "field_name_fold": field.field_name_fold,
                        "field_text": field.field_text,
                        "field_fold": field.field_fold,
                        "searchable": field.searchable,
                    }
                    for field in projection.fields
                )
            self._session.execute(
                _bulk_update(notes, notes.c.note_id, _NOTE_SEARCH_COLUMNS),
                note_rows,
            )
            self._session.execute(
                delete(note_search_fields).where(
                    note_search_fields.c.user_id == user_id,
                    note_search_fields.c.note_id.in_(note_ids),
                )
            )
            if search_rows:
                self._session.execute(insert(note_search_fields), search_rows)
        if note_type_id is None:
            self._browser_index.rebuild_user(user_id)
        else:
            self._browser_index.rebuild_note_type(user_id, note_type_id)

    def _row(self, user_id: UserId, note_id: UUID, *, include_deleted: bool) -> dict[str, object] | None:
        conditions = [notes.c.user_id == user_id, notes.c.note_id == note_id]
        if not include_deleted:
            conditions.append(notes.c.deleted_at.is_(None))
        row = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(*conditions)
        ).mappings().first()
        return dict(row) if row is not None else None

    def get(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Note | None:
        row = self._row(user_id, note_id, include_deleted=include_deleted)
        if row is None:
            return None
        return note_from_row(row, str(row["key"]))

    def get_many(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
        *,
        include_deleted: bool = False,
    ) -> Sequence[Note]:
        ids = list(note_ids)
        if not ids:
            return ()
        conditions = [notes.c.user_id == user_id, notes.c.note_id.in_(ids)]
        if not include_deleted:
            conditions.append(notes.c.deleted_at.is_(None))
        rows = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(*conditions)
        ).mappings()
        return tuple(note_from_row(row, str(row["key"])) for row in rows)

    def list_for_user(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None,
        limit: int,
        cursor: Cursor | None = None,
    ) -> Sequence[Note]:
        if limit <= 0:
            return ()
        conditions = [
            notes.c.user_id == user_id,
            notes.c.deleted_at.is_(None),
        ]
        if deck_id is not None:
            conditions.append(notes.c.deck_id == deck_id)
        if cursor is not None:
            cursor_time, cursor_id = cursor
            conditions.append(
                or_(
                    notes.c.created_at < cursor_time,
                    and_(notes.c.created_at == cursor_time, notes.c.note_id < cursor_id),
                )
            )
        rows = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(*conditions)
            .order_by(notes.c.created_at.desc(), notes.c.note_id.desc())
            .limit(limit)
        ).mappings()
        return tuple(note_from_row(row, str(row["key"])) for row in rows)

    def list_live_fields(self, user_id: UserId) -> Sequence[object]:
        """Raw field envelopes for live notes, without assembling note models."""
        return tuple(
            self._session.execute(
                select(notes.c.fields).where(
                    notes.c.user_id == user_id,
                    notes.c.deleted_at.is_(None),
                )
            ).scalars()
        )

    def list_all_fields(self, user_id: UserId) -> Sequence[object]:
        """Raw field envelopes for every note, including the recycle bin."""
        return tuple(
            self._session.execute(
                select(notes.c.fields).where(notes.c.user_id == user_id)
            ).scalars()
        )

    def list_live_reference_rows(
        self, user_id: UserId
    ) -> Sequence[NoteReference]:
        """Live notes with the projections used by media usage details."""
        rows = self._session.execute(
            select(
                notes.c.note_id,
                notes.c.fields,
                notes.c.sort_text,
                notes.c.answer_text,
                notes.c.deck_id,
                notes.c.updated_at,
                decks.c.path_text,
            )
            .join(
                decks,
                and_(
                    decks.c.user_id == notes.c.user_id,
                    decks.c.deck_id == notes.c.deck_id,
                ),
            )
            .where(
                notes.c.user_id == user_id,
                notes.c.deleted_at.is_(None),
            )
        ).mappings()
        return tuple(
            NoteReference(
                note_id=row["note_id"],
                fields=row["fields"],
                sort_text=row["sort_text"],
                answer_text=row["answer_text"],
                deck_id=row["deck_id"],
                deck_path=row["path_text"],
                updated_at=row["updated_at"],
            )
            for row in rows
        )

    def add(self, user_id: UserId, note: Note) -> None:
        if note.user_id != user_id:
            raise InvalidNote("note does not belong to this user")
        derived, fields = self._derived_values(note)
        try:
            self._session.execute(
                insert(notes).values(**note_to_values(note), **derived)
            )
        except IntegrityError as exc:
            _raise_storage_error(exc)
        self._replace_search_fields(
            user_id, note.id, fields, replace=False
        )
        mark_note_dirty(self._session, user_id, note.id)
        bump_retrieval_generation()

    def save(self, user_id: UserId, note: Note) -> None:
        if note.user_id != user_id:
            raise InvalidNote("note does not belong to this user")
        derived, fields = self._derived_values(note)
        self._session.execute(
            update(notes)
            .where(notes.c.user_id == user_id, notes.c.note_id == note.id)
            .values(**note_to_values(note), **derived)
        )
        self._replace_search_fields(
            user_id,
            note.id,
            () if note.deleted_at is not None else fields,
        )
        mark_note_dirty(self._session, user_id, note.id)
        bump_retrieval_generation()

    def save_many(self, user_id: UserId, notes: Sequence[Note]) -> None:
        """Persist several notes with one ``executemany`` per projection.

        Equivalent to calling :meth:`save` for each note: the same row values,
        search-field replacement, dirty markers, and one retrieval bump.
        """
        if not notes:
            return
        for start in range(0, len(notes), _BULK_CHUNK_SIZE):
            self._save_many_chunk(
                user_id, notes[start : start + _BULK_CHUNK_SIZE]
            )
        bump_retrieval_generation()

    def _save_many_chunk(
        self,
        user_id: UserId,
        note_updates: Sequence[Note],
    ) -> None:
        rows: list[dict[str, Any]] = []
        search_rows: list[dict[str, Any]] = []
        for note in note_updates:
            if note.user_id != user_id:
                raise InvalidNote("note does not belong to this user")
            derived, fields = self._derived_values(note)
            values = note_to_values(note)
            values.update(derived)
            rows.append(
                _bulk_row(
                    user_id,
                    note.id,
                    {name: values[name] for name in _NOTE_SAVE_COLUMNS},
                )
            )
            if note.deleted_at is None:
                search_rows.extend(
                    {
                        "user_id": user_id,
                        "note_id": note.id,
                        "ordinal": field.ordinal,
                        "field_name": field.field_name,
                        "field_name_fold": field.field_name_fold,
                        "field_text": field.field_text,
                        "field_fold": field.field_fold,
                        "searchable": field.searchable,
                    }
                    for field in fields
                )
            mark_note_dirty(self._session, user_id, note.id)
        self._session.execute(
            _bulk_update(notes, notes.c.note_id, _NOTE_SAVE_COLUMNS),
            rows,
        )
        note_ids = [note.id for note in note_updates]
        self._session.execute(
            delete(note_search_fields).where(
                note_search_fields.c.user_id == user_id,
                note_search_fields.c.note_id.in_(note_ids),
            )
        )
        if search_rows:
            self._session.execute(insert(note_search_fields), search_rows)

    def save_if_hash(
        self,
        user_id: UserId,
        note: Note,
        expected_hash: str,
    ) -> bool:
        if note.user_id != user_id:
            raise InvalidNote("note does not belong to this user")
        derived, fields = self._derived_values(note)
        values = note_to_values(note)
        values.pop("note_id", None)
        values.pop("user_id", None)
        values.update(derived)
        result = self._session.execute(
            update(notes)
            .where(
                notes.c.user_id == user_id,
                notes.c.note_id == note.id,
                notes.c.content_hash == expected_hash,
                notes.c.deleted_at.is_(None),
            )
            .values(**values)
        )
        if bool(getattr(result, "rowcount", 0)):
            self._replace_search_fields(user_id, note.id, fields)
            mark_note_dirty(self._session, user_id, note.id)
            bump_retrieval_generation()
            return True
        return False

    def list_for_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
    ) -> Sequence[Note]:
        rows = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(
                notes.c.user_id == user_id,
                notes.c.note_type_id == note_type_id,
            )
            .order_by(notes.c.note_id)
        ).mappings()
        return tuple(note_from_row(row, str(row["key"])) for row in rows)

    def iter_for_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        chunk_size: int = 500,
    ) -> Iterator[Sequence[Note]]:
        """Yield the type's notes in note-id order, one bounded chunk at a time.

        The keyset cursor is the note id, which no bulk edit changes, so chunks
        stay stable while earlier chunks are rewritten.
        """
        last: UUID | None = None
        while True:
            conditions = [
                notes.c.user_id == user_id,
                notes.c.note_type_id == note_type_id,
            ]
            if last is not None:
                conditions.append(notes.c.note_id > last)
            rows = self._session.execute(
                select(notes, note_types.c.key)
                .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
                .where(*conditions)
                .order_by(notes.c.note_id)
                .limit(chunk_size)
            ).mappings()
            chunk = tuple(
                note_from_row(row, str(row["key"])) for row in rows
            )
            if not chunk:
                return
            yield chunk
            last = chunk[-1].id

    def list_import_candidates(
        self,
        user_id: UserId,
        note_type_id: UUID,
        deck_ids: Collection[UUID] | None,
    ) -> Sequence[NoteImportCandidate]:
        conditions = [
            notes.c.user_id == user_id,
            notes.c.note_type_id == note_type_id,
            notes.c.deleted_at.is_(None),
        ]
        if deck_ids is not None:
            resolved = list(deck_ids)
            if not resolved:
                return ()
            conditions.append(notes.c.deck_id.in_(resolved))
        rows = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(*conditions)
            .order_by(notes.c.created_at, notes.c.note_id)
        ).mappings().all()
        if not rows:
            return ()
        note_ids = [row["note_id"] for row in rows]

        tags_map: dict[UUID, list[str]] = {}
        for note_id, name in self._session.execute(
            select(note_tags.c.note_id, tags.c.name)
            .join(
                tags,
                and_(
                    tags.c.tag_id == note_tags.c.tag_id,
                    tags.c.user_id == note_tags.c.user_id,
                ),
            )
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id.in_(note_ids),
            )
            .order_by(tags.c.name)
        ).all():
            tags_map.setdefault(note_id, []).append(name)

        cards_map: dict[UUID, list[tuple[int | None, float | None]]] = {}
        for note_id, tier, retention in self._session.execute(
            select(
                card_definitions.c.note_id,
                card_importance.c.tier,
                cards.c.retention_override,
            )
            .select_from(
                card_definitions.join(
                    cards,
                    and_(
                        cards.c.user_id == card_definitions.c.user_id,
                        cards.c.card_id == card_definitions.c.fsrs_card_id,
                    ),
                ).outerjoin(
                    card_importance,
                    and_(
                        card_importance.c.user_id == card_definitions.c.user_id,
                        card_importance.c.card_id == card_definitions.c.fsrs_card_id,
                    ),
                )
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id.in_(note_ids),
                card_definitions.c.deleted_at.is_(None),
            )
            .order_by(card_definitions.c.note_id, card_definitions.c.ordinal)
        ).all():
            cards_map.setdefault(note_id, []).append(
                (None if tier is None else int(tier), retention)
            )

        return tuple(
            NoteImportCandidate(
                note_id=row["note_id"],
                guid=str(row["guid"]),
                note_type_key=str(row["key"]),
                deck_id=row["deck_id"],
                fields=fields_values(row["fields"]),
                tags=tuple(tags_map.get(row["note_id"], ())),
                importance_tiers=tuple(
                    tier for tier, _retention in cards_map.get(row["note_id"], ())
                ),
                retentions=tuple(
                    retention
                    for _tier, retention in cards_map.get(row["note_id"], ())
                ),
                content_hash=str(row["content_hash"]),
                revision=int(row["revision"]),
                created_at=row["created_at"],
                note_importance=row["importance"],
            )
            for row in rows
        )

    def list_guid_index(self, user_id: UserId) -> Sequence[NoteGuidEntry]:
        rows = self._session.execute(
            select(
                notes.c.note_id,
                notes.c.guid,
                notes.c.note_type_id,
                notes.c.deleted_at,
                note_types.c.key,
            )
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(notes.c.user_id == user_id)
        ).all()
        return tuple(
            NoteGuidEntry(
                guid=str(row[1]),
                note_id=row[0],
                note_type_id=row[2],
                note_type_key=str(row[4]),
                deleted_at=row[3],
            )
            for row in rows
        )

    def get_by_guid(self, user_id: UserId, guid: str) -> Note | None:
        row = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(
                notes.c.user_id == user_id,
                notes.c.guid == guid,
                notes.c.deleted_at.is_(None),
            )
        ).mappings().first()
        if row is None:
            return None
        return note_from_row(row, str(row["key"]))

    def list_hashes(self, user_id: UserId) -> dict[UUID, str]:
        rows = self._session.execute(
            select(notes.c.note_id, notes.c.content_hash).where(
                notes.c.user_id == user_id,
                notes.c.deleted_at.is_(None),
            )
        ).all()
        return {row[0]: str(row[1]) for row in rows}

    def list_retrieval_sources(
        self,
        user_id: UserId,
    ) -> dict[UUID, tuple[UUID, str]]:
        rows = self._session.execute(
            select(
                notes.c.note_id,
                notes.c.note_type_id,
                notes.c.content_hash,
            ).where(
                notes.c.user_id == user_id,
                notes.c.deleted_at.is_(None),
            )
        ).all()
        return {row[0]: (row[1], str(row[2])) for row in rows}

    def find_by_content_hash(
        self,
        user_id: UserId,
        note_type_key: str,
        content_hash: str,
    ) -> Note | None:
        row = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(
                notes.c.user_id == user_id,
                note_types.c.key == note_type_key,
                notes.c.content_hash == content_hash,
                notes.c.deleted_at.is_(None),
            )
            .order_by(notes.c.created_at)
        ).mappings().first()
        if row is None:
            return None
        return note_from_row(row, str(row["key"]))

    def reassign_note_type(
        self,
        user_id: UserId,
        old_note_type_id: UUID,
        new_note_type_id: UUID,
    ) -> None:
        self._session.execute(
            update(notes)
            .where(
                notes.c.user_id == user_id,
                notes.c.note_type_id == old_note_type_id,
            )
            .values(note_type_id=new_note_type_id)
        )


class SqlNoteOptionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def list_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Sequence[NoteOption]:
        conditions = [
            note_options.c.user_id == user_id,
            note_options.c.note_id == note_id,
        ]
        if not include_deleted:
            conditions.append(note_options.c.deleted_at.is_(None))
        rows = self._session.execute(
            select(note_options)
            .where(*conditions)
            .order_by(note_options.c.position)
        ).mappings()
        return tuple(option_from_row(row) for row in rows)

    def list_for_notes(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
        *,
        include_deleted: bool = False,
    ) -> dict[UUID, Sequence[NoteOption]]:
        ids = list(note_ids)
        if not ids:
            return {}
        conditions = [
            note_options.c.user_id == user_id,
            note_options.c.note_id.in_(ids),
        ]
        if not include_deleted:
            conditions.append(note_options.c.deleted_at.is_(None))
        rows = self._session.execute(
            select(note_options)
            .where(*conditions)
            .order_by(note_options.c.note_id, note_options.c.position)
        ).mappings()
        grouped: dict[UUID, list[NoteOption]] = {}
        for row in rows:
            option = option_from_row(row)
            grouped.setdefault(option.note_id, []).append(option)
        return {
            note_id: tuple(options) for note_id, options in grouped.items()
        }

    def add(self, user_id: UserId, option: NoteOption) -> None:
        if option.user_id != user_id:
            raise InvalidNote("option does not belong to this user")
        try:
            self._session.execute(
                insert(note_options).values(**option_to_values(option))
            )
        except IntegrityError as exc:
            _raise_storage_error(exc)
        bump_retrieval_generation()

    def save(self, user_id: UserId, option: NoteOption) -> None:
        if option.user_id != user_id:
            raise InvalidNote("option does not belong to this user")
        self._session.execute(
            update(note_options)
            .where(
                note_options.c.user_id == user_id,
                note_options.c.option_id == option.id,
            )
            .values(**option_to_values(option))
        )
        bump_retrieval_generation()

    def max_updated_at(self, user_id: UserId, note_id: UUID) -> datetime | None:
        value = self._session.execute(
            select(func.max(note_options.c.updated_at)).where(
                note_options.c.user_id == user_id,
                note_options.c.note_id == note_id,
            )
        ).scalar_one_or_none()
        return value

    def list_texts(
        self,
        user_id: UserId,
        *,
        include_deleted_notes: bool = False,
    ) -> Sequence[tuple[UUID, str]]:
        conditions = [
            note_options.c.user_id == user_id,
            note_options.c.deleted_at.is_(None),
        ]
        statement = select(note_options.c.note_id, note_options.c.text)
        if not include_deleted_notes:
            statement = statement.join(
                notes,
                and_(
                    notes.c.user_id == note_options.c.user_id,
                    notes.c.note_id == note_options.c.note_id,
                ),
            )
            conditions.append(notes.c.deleted_at.is_(None))
        rows = self._session.execute(statement.where(*conditions)).all()
        return tuple((row[0], row[1]) for row in rows)


class SqlTagRepository:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._browser_index = SqlBrowserIndexRepository(session)
        # Tag ids resolved in this unit of work; an import resolves the same
        # names once per chunk instead of once per note.
        self._resolved: dict[tuple[UserId, str], UUID] = {}

    def ensure(
        self,
        user_id: UserId,
        names: Sequence[str],
        *,
        now: datetime,
    ) -> Sequence[tuple[str, UUID]]:
        result: list[tuple[str, UUID]] = []
        seen: set[str] = set()
        for raw in names:
            name = canonical_tag(raw)
            if not name:
                raise InvalidNote("tags must not be empty")
            if len(name) > MAX_TAG_LENGTH:
                raise InvalidNote(
                    f"tags must be at most {MAX_TAG_LENGTH} characters"
                )
            if name in seen:
                continue
            seen.add(name)
            cached = self._resolved.get((user_id, name))
            if cached is not None:
                result.append((name, cached))
                continue
            existing = self._session.execute(
                select(tags.c.tag_id).where(
                    tags.c.user_id == user_id,
                    tags.c.name == name,
                )
            ).scalar_one_or_none()
            if existing is None:
                tag_id = uuid4()
                self._session.execute(
                    insert(tags).values(
                        tag_id=tag_id,
                        user_id=user_id,
                        name=name,
                        name_fold=name.casefold(),
                        created_at=now,
                    )
                )
                self._resolved[(user_id, name)] = tag_id
                result.append((name, tag_id))
            else:
                self._resolved[(user_id, name)] = existing
                result.append((name, existing))
        return tuple(result)

    def set_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
        tag_ids: Collection[UUID],
        *,
        replace: bool = True,
        names: Sequence[str] | None = None,
    ) -> None:
        if replace:
            self._session.execute(
                delete(note_tags).where(
                    note_tags.c.user_id == user_id,
                    note_tags.c.note_id == note_id,
                )
            )
        unique_ids = list(dict.fromkeys(tag_ids))
        if unique_ids:
            self._session.execute(
                insert(note_tags),
                [
                    {"user_id": user_id, "note_id": note_id, "tag_id": tag_id}
                    for tag_id in unique_ids
                ],
            )
        if names is not None:
            known: Sequence[str] = names
        else:
            known = (
                list(
                    self._session.execute(
                        select(tags.c.name).where(
                            tags.c.user_id == user_id,
                            tags.c.tag_id.in_(unique_ids),
                        )
                    ).scalars()
                )
                if unique_ids
                else []
            )
        self._session.execute(
            update(notes)
            .where(
                notes.c.user_id == user_id,
                notes.c.note_id == note_id,
            )
            .values(tags_text=project_tags([str(name) for name in known]))
        )
        mark_note_dirty(self._session, user_id, note_id)
        # {{Tags}} renders into card content; refresh it when tags change.
        bump_retrieval_generation()

    def rebuild_name_folds(self, user_id: UserId) -> None:
        rows = self._session.execute(
            select(tags.c.tag_id, tags.c.name).where(tags.c.user_id == user_id)
        ).all()
        for tag_id, name in rows:
            self._session.execute(
                update(tags)
                .where(tags.c.user_id == user_id, tags.c.tag_id == tag_id)
                .values(name_fold=str(name).casefold())
            )

    def list_for_note(self, user_id: UserId, note_id: UUID) -> tuple[str, ...]:
        rows = self._session.execute(
            select(tags.c.name)
            .join(note_tags, note_tags.c.tag_id == tags.c.tag_id)
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id == note_id,
                tags.c.user_id == user_id,
            )
            .order_by(tags.c.name)
        ).scalars()
        return tuple(rows)

    def list_for_notes(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
    ) -> dict[UUID, tuple[str, ...]]:
        ids = list(note_ids)
        if not ids:
            return {}
        rows = self._session.execute(
            select(note_tags.c.note_id, tags.c.name)
            .join(tags, tags.c.tag_id == note_tags.c.tag_id)
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id.in_(ids),
                tags.c.user_id == user_id,
            )
            .order_by(tags.c.name)
        )
        grouped: dict[UUID, list[str]] = {}
        for note_id, name in rows:
            grouped.setdefault(note_id, []).append(str(name))
        return {
            note_id: tuple(names) for note_id, names in grouped.items()
        }

    def list_pairs_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> tuple[tuple[str, UUID], ...]:
        rows = self._session.execute(
            select(tags.c.name, tags.c.tag_id)
            .join(note_tags, note_tags.c.tag_id == tags.c.tag_id)
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id == note_id,
                tags.c.user_id == user_id,
            )
            .order_by(tags.c.name)
        ).all()
        return tuple((name, tag_id) for name, tag_id in rows)

    def list_for_user(self, user_id: UserId) -> Sequence[TagSummary]:
        rows = self._session.execute(
            select(tags.c.name, func.count(note_tags.c.note_id))
            .select_from(
                tags.join(
                    note_tags,
                    and_(
                        note_tags.c.tag_id == tags.c.tag_id,
                        note_tags.c.user_id == user_id,
                    ),
                ).join(
                    notes,
                    and_(
                        notes.c.note_id == note_tags.c.note_id,
                        notes.c.user_id == user_id,
                    ),
                )
            )
            .where(tags.c.user_id == user_id, notes.c.deleted_at.is_(None))
            .group_by(tags.c.name)
            .order_by(tags.c.name)
        ).all()
        return tuple(TagSummary(name=name, note_count=int(count)) for name, count in rows)


class SqlCardDefinitionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._browser_index = SqlBrowserIndexRepository(session)

    def soft_delete_for_template(
        self,
        user_id: UserId,
        template_id: UUID,
        *,
        now: datetime,
    ) -> None:
        note_ids = list(
            self._session.execute(
                select(card_definitions.c.note_id)
                .where(
                    card_definitions.c.user_id == user_id,
                    card_definitions.c.template_id == template_id,
                    card_definitions.c.deleted_at.is_(None),
                )
                .distinct()
            ).scalars()
        )
        self._session.execute(
            update(card_definitions)
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.template_id == template_id,
                card_definitions.c.deleted_at.is_(None),
            )
            .values(
                deleted_at=now,
                deleted_reason=TEMPLATE,
                deletion_batch_id=None,
                updated_at=now,
            )
        )
        for note_id in note_ids:
            mark_note_dirty(self._session, user_id, note_id)
        bump_retrieval_generation()

    def reassign_template(
        self,
        user_id: UserId,
        old_template_id: UUID,
        new_template_id: UUID,
    ) -> None:
        self._session.execute(
            update(card_definitions)
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.template_id == old_template_id,
            )
            .values(template_id=new_template_id)
        )
        bump_retrieval_generation()

    def count_for_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
    ) -> int:
        """Every card definition whose template belongs to the note type.

        Includes soft-deleted definitions: changing a note's type leaves its old
        bindings behind so the review history stays append-only, and the row
        still references the old template.
        """
        return int(
            self._session.execute(
                select(func.count())
                .select_from(card_definitions)
                .join(
                    card_templates,
                    card_templates.c.template_id
                    == card_definitions.c.template_id,
                )
                .where(
                    card_definitions.c.user_id == user_id,
                    card_templates.c.note_type_id == note_type_id,
                )
            ).scalar_one()
        )

    def is_active_for_card(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> bool:
        return (
            self._session.execute(
                select(card_definitions.c.card_definition_id).where(
                    card_definitions.c.user_id == user_id,
                    card_definitions.c.fsrs_card_id == card_id,
                    card_definitions.c.deleted_at.is_(None),
                )
            ).first()
            is not None
        )

    def _select(self) -> Any:
        return (
            select(card_definitions, card_templates.c.key)
            .join(
                card_templates,
                card_templates.c.template_id == card_definitions.c.template_id,
            )
        )

    def list_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Sequence[CardDefinition]:
        statement = self._select().where(
            card_definitions.c.user_id == user_id,
            card_definitions.c.note_id == note_id,
        )
        if not include_deleted:
            statement = statement.where(card_definitions.c.deleted_at.is_(None))
        rows = self._session.execute(
            statement.order_by(
                card_definitions.c.deleted_at,
                card_definitions.c.ordinal,
                card_definitions.c.template_id,
            )
        ).mappings()
        return tuple(
            card_definition_from_row(row, str(row["key"])) for row in rows
        )

    def list_active_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> Sequence[CardDefinition]:
        return self.list_for_note(user_id, note_id)

    def template_names_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> Mapping[UUID, str]:
        rows = self._session.execute(
            select(card_templates.c.template_id, card_templates.c.name)
            .select_from(
                card_definitions.join(
                    card_templates,
                    card_templates.c.template_id
                    == card_definitions.c.template_id,
                )
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id == note_id,
            )
            .distinct()
        ).all()
        return {template_id: name for template_id, name in rows}

    def list_active_for_notes(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
    ) -> dict[UUID, tuple[CardDefinition, ...]]:
        ids = list(note_ids)
        if not ids:
            return {}
        rows = self._session.execute(
            self._select()
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id.in_(ids),
                card_definitions.c.deleted_at.is_(None),
            )
            .order_by(
                card_definitions.c.note_id,
                card_definitions.c.ordinal,
                card_definitions.c.template_id,
            )
        ).mappings()
        grouped: dict[UUID, list[CardDefinition]] = {}
        for row in rows:
            definition = card_definition_from_row(row, str(row["key"]))
            grouped.setdefault(definition.note_id, []).append(definition)
        return {
            note_id: tuple(definitions)
            for note_id, definitions in grouped.items()
        }

    def list_active_for_card_ids(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> Sequence[CardDefinition]:
        wanted = list(card_ids)
        if not wanted:
            return ()
        rows = self._session.execute(
            self._select()
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id.in_(wanted),
                card_definitions.c.deleted_at.is_(None),
            )
            .order_by(card_definitions.c.ordinal, card_definitions.c.template_id)
        ).mappings()
        return tuple(
            card_definition_from_row(row, str(row["key"])) for row in rows
        )

    def list_scope_card_ids(
        self,
        user_id: UserId,
        *,
        deck_ids: Collection[UUID] | None,
        tag: str | None,
        card_ids: Collection[CardId] | None,
        snapshot_members: Collection[CardId] | None,
    ) -> Sequence[CardId]:
        statement = (
            select(card_definitions.c.fsrs_card_id)
            .join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
            .join(
                decks,
                and_(
                    decks.c.user_id == notes.c.user_id,
                    decks.c.deck_id == notes.c.deck_id,
                ),
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.deleted_at.is_(None),
                notes.c.deleted_at.is_(None),
                decks.c.deleted_at.is_(None),
            )
            .distinct()
        )
        if deck_ids is not None:
            statement = statement.where(notes.c.deck_id.in_(list(deck_ids)))
        if tag is not None:
            statement = (
                statement.join(
                    note_tags,
                    and_(
                        note_tags.c.user_id == card_definitions.c.user_id,
                        note_tags.c.note_id == card_definitions.c.note_id,
                    ),
                )
                .join(
                    tags,
                    and_(
                        tags.c.user_id == note_tags.c.user_id,
                        tags.c.tag_id == note_tags.c.tag_id,
                    ),
                )
                .where(tags.c.name == tag)
            )
        if card_ids is not None:
            statement = statement.where(
                card_definitions.c.fsrs_card_id.in_([CardId(value) for value in card_ids])
            )
        if snapshot_members is not None:
            statement = statement.where(
                card_definitions.c.fsrs_card_id.in_(
                    [CardId(value) for value in snapshot_members]
                )
            )
        rows = self._session.execute(statement).scalars()
        return tuple(CardId(row) for row in rows)

    def list_review_card_ids_for_preset(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        after: UUID | None,
        limit: int,
    ) -> Sequence[CardId]:
        statement = (
            select(cards.c.card_id)
            .select_from(
                cards.join(
                    card_definitions,
                    and_(
                        card_definitions.c.user_id == cards.c.user_id,
                        card_definitions.c.fsrs_card_id == cards.c.card_id,
                    ),
                ).join(
                    notes,
                    and_(
                        notes.c.user_id == card_definitions.c.user_id,
                        notes.c.note_id == card_definitions.c.note_id,
                    ),
                ).join(
                    decks,
                    and_(
                        decks.c.user_id == notes.c.user_id,
                        decks.c.deck_id == notes.c.deck_id,
                    ),
                )
            )
            .where(
                cards.c.user_id == user_id,
                cards.c.preset_id == preset_id,
                cards.c.state == State.REVIEW.value,
                card_definitions.c.deleted_at.is_(None),
                notes.c.deleted_at.is_(None),
                decks.c.deleted_at.is_(None),
            )
            .order_by(cards.c.card_id)
            .limit(limit)
        )
        if after is not None:
            statement = statement.where(cards.c.card_id > after)
        return tuple(
            CardId(value) for value in self._session.execute(statement).scalars()
        )

    def count_preset_reschedule_scope(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        on_day: str,
    ) -> PresetRescheduleCounts:
        base = cards.join(
            card_definitions,
            and_(
                card_definitions.c.user_id == cards.c.user_id,
                card_definitions.c.fsrs_card_id == cards.c.card_id,
            ),
        ).join(
            notes,
            and_(
                notes.c.user_id == card_definitions.c.user_id,
                notes.c.note_id == card_definitions.c.note_id,
            ),
        ).join(
            decks,
            and_(
                decks.c.user_id == notes.c.user_id,
                decks.c.deck_id == notes.c.deck_id,
            ),
        )
        active = (
            cards.c.user_id == user_id,
            cards.c.preset_id == preset_id,
            card_definitions.c.deleted_at.is_(None),
            notes.c.deleted_at.is_(None),
            decks.c.deleted_at.is_(None),
        )
        suspended = (
            select(1)
            .select_from(card_suspensions)
            .where(
                card_suspensions.c.user_id == cards.c.user_id,
                card_suspensions.c.card_id == cards.c.card_id,
            )
            .exists()
        )
        buried = (
            select(1)
            .select_from(card_burials)
            .where(
                card_burials.c.user_id == cards.c.user_id,
                card_burials.c.card_id == cards.c.card_id,
                card_burials.c.until_day > on_day,
            )
            .exists()
        )
        state_rows = self._session.execute(
            select(cards.c.state, func.count())
            .select_from(base)
            .where(*active, ~suspended, ~buried)
            .group_by(cards.c.state)
        ).all()
        by_state = {int(state): int(count) for state, count in state_rows}
        suspended_count = int(
            self._session.scalar(
                select(func.count()).select_from(base).where(*active, suspended)
            )
            or 0
        )
        buried_count = int(
            self._session.scalar(
                select(func.count())
                .select_from(base)
                .where(*active, ~suspended, buried)
            )
            or 0
        )
        total = int(
            self._session.scalar(
                select(func.count())
                .select_from(cards)
                .where(
                    cards.c.user_id == user_id,
                    cards.c.preset_id == preset_id,
                )
            )
            or 0
        )
        active_total = sum(by_state.values())
        inactive = max(0, total - active_total - suspended_count - buried_count)
        review_scope = int(
            self._session.scalar(
                select(func.count())
                .select_from(base)
                .where(
                    *active,
                    cards.c.state == State.REVIEW.value,
                )
            )
            or 0
        )
        return PresetRescheduleCounts(
            active_review=by_state.get(State.REVIEW.value, 0),
            new=by_state.get(State.NEW.value, 0),
            learning=(
                by_state.get(State.LEARNING.value, 0)
                + by_state.get(State.RELEARNING.value, 0)
            ),
            suspended=suspended_count,
            buried=buried_count,
            inactive=inactive,
            review_scope=review_scope,
        )

    def card_deck_map(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> dict[CardId, UUID]:
        wanted = list(card_ids)
        if not wanted:
            return {}
        rows = self._session.execute(
            select(card_definitions.c.fsrs_card_id, notes.c.deck_id)
            .join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id.in_(wanted),
                card_definitions.c.deleted_at.is_(None),
                notes.c.deleted_at.is_(None),
            )
        ).all()
        return {CardId(card_id): deck_id for card_id, deck_id in rows}

    def deck_state_counts(
        self,
        user_id: UserId,
        *,
        due_before: datetime,
        today: date,
    ) -> Sequence[tuple[UUID, int, int, int, int, int, int]]:
        new_state = State.NEW.value
        learning_states = (State.LEARNING.value, State.RELEARNING.value)
        review_state = State.REVIEW.value
        mature_threshold_days = 21.0
        today_iso = today.isoformat()
        suspended = (
            select(1)
            .select_from(card_suspensions)
            .where(
                card_suspensions.c.user_id == cards.c.user_id,
                card_suspensions.c.card_id == cards.c.card_id,
            )
            .exists()
        )
        buried = (
            select(1)
            .select_from(card_burials)
            .where(
                card_burials.c.user_id == cards.c.user_id,
                card_burials.c.card_id == cards.c.card_id,
                card_burials.c.until_day > today_iso,
            )
            .exists()
        )
        rows = self._session.execute(
            select(
                notes.c.deck_id,
                func.sum(
                    case((cards.c.state == new_state, 1), else_=0)
                ).label("new_count"),
                func.sum(
                    case(
                        (
                            and_(
                                cards.c.state.in_(learning_states),
                                cards.c.due < due_before,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("learn_count"),
                func.sum(
                    case(
                        (
                            and_(
                                cards.c.state == review_state,
                                cards.c.due < due_before,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("due_count"),
                func.count().label("total_count"),
                func.sum(
                    case(
                        (
                            and_(
                                cards.c.state == review_state,
                                cards.c.stability >= mature_threshold_days,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("mature_count"),
                func.sum(
                    case(
                        (
                            and_(
                                cards.c.state == review_state,
                                cards.c.stability < mature_threshold_days,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("young_count"),
            )
            .select_from(
                card_definitions.join(
                    notes,
                    and_(
                        notes.c.user_id == card_definitions.c.user_id,
                        notes.c.note_id == card_definitions.c.note_id,
                    ),
                ).join(
                    cards,
                    and_(
                        cards.c.user_id == card_definitions.c.user_id,
                        cards.c.card_id == card_definitions.c.fsrs_card_id,
                    ),
                )
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.deleted_at.is_(None),
                notes.c.deleted_at.is_(None),
                ~suspended,
                ~buried,
            )
            .group_by(notes.c.deck_id)
        ).all()
        return tuple(
            (
                deck_id,
                int(new_count),
                int(learn_count),
                int(due_count),
                int(total_count),
                int(mature_count),
                int(young_count),
            )
            for (
                deck_id,
                new_count,
                learn_count,
                due_count,
                total_count,
                mature_count,
                young_count,
            ) in rows
        )

    def get(self, user_id: UserId, definition_id: UUID) -> CardDefinition | None:
        row = self._session.execute(
            self._select().where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.card_definition_id == definition_id,
            )
        ).mappings().first()
        return card_definition_from_row(row, str(row["key"])) if row is not None else None

    def find_active_by_fsrs_card(
        self,
        user_id: UserId,
        card_id: CardId,
    ) -> CardDefinition | None:
        row = self._session.execute(
            self._select().where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id == card_id,
                card_definitions.c.deleted_at.is_(None),
            )
        ).mappings().first()
        return card_definition_from_row(row, str(row["key"])) if row is not None else None

    def add(self, user_id: UserId, definition: CardDefinition) -> None:
        if definition.user_id != user_id:
            raise InvalidNote("card definition does not belong to this user")
        try:
            self._session.execute(
                insert(card_definitions).values(
                    **card_definition_to_values(definition)
                )
            )
        except IntegrityError as exc:
            _raise_storage_error(exc)
        mark_note_dirty(self._session, user_id, definition.note_id)
        bump_retrieval_generation()

    def save(self, user_id: UserId, definition: CardDefinition) -> None:
        if definition.user_id != user_id:
            raise InvalidNote("card definition does not belong to this user")
        self._session.execute(
            update(card_definitions)
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.card_definition_id == definition.id,
            )
            .values(**card_definition_to_values(definition))
        )
        mark_note_dirty(self._session, user_id, definition.note_id)
        bump_retrieval_generation()

    def save_many(
        self,
        user_id: UserId,
        definitions: Sequence[CardDefinition],
    ) -> None:
        """Persist several definitions with the same effects as ``save``."""
        if not definitions:
            return
        for start in range(0, len(definitions), _BULK_CHUNK_SIZE):
            chunk = definitions[start : start + _BULK_CHUNK_SIZE]
            rows: list[dict[str, Any]] = []
            for definition in chunk:
                if definition.user_id != user_id:
                    raise InvalidNote(
                        "card definition does not belong to this user"
                    )
                values = card_definition_to_values(definition)
                rows.append(
                    _bulk_row(
                        user_id,
                        definition.id,
                        {
                            name: values[name]
                            for name in _CARD_DEFINITION_SAVE_COLUMNS
                        },
                    )
                )
                mark_note_dirty(self._session, user_id, definition.note_id)
            self._session.execute(
                _bulk_update(
                    card_definitions,
                    card_definitions.c.card_definition_id,
                    _CARD_DEFINITION_SAVE_COLUMNS,
                ),
                rows,
            )
        bump_retrieval_generation()


class SqlImportanceRepository:
    """Explicit card/note importance overrides and the global tier labels."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def get_card(self, user_id: UserId, card_id: CardId) -> int | None:
        value = self._session.execute(
            select(card_importance.c.tier).where(
                card_importance.c.user_id == user_id,
                card_importance.c.card_id == card_id,
            )
        ).scalar_one_or_none()
        return None if value is None else int(value)

    def get_many(
        self,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> dict[CardId, int]:
        """Read explicit card overrides only; absent cards inherit."""
        ids = [CardId(card_id) for card_id in card_ids]
        if not ids:
            return {}
        rows = self._session.execute(
            select(card_importance.c.card_id, card_importance.c.tier).where(
                card_importance.c.user_id == user_id,
                card_importance.c.card_id.in_(ids),
            )
        )
        return {CardId(row[0]): int(row[1]) for row in rows}

    def set_card(
        self,
        user_id: UserId,
        card_id: CardId,
        tier: int,
        *,
        now: datetime,
    ) -> None:
        try:
            value = validate_tier(tier)
        except ValueError as error:
            raise InvalidImportance(error) from error
        existing = self._session.execute(
            select(card_importance.c.card_id).where(
                card_importance.c.user_id == user_id,
                card_importance.c.card_id == card_id,
            )
        ).scalar_one_or_none()
        if existing is None:
            self._session.execute(
                insert(card_importance).values(
                    user_id=user_id,
                    card_id=card_id,
                    tier=value,
                    updated_at=now,
                )
            )
        else:
            self._session.execute(
                update(card_importance)
                .where(
                    card_importance.c.user_id == user_id,
                    card_importance.c.card_id == card_id,
                )
                .values(tier=value, updated_at=now)
            )
        mark_importance_dirty(self._session, user_id, card_id=card_id)

    def clear_card(self, user_id: UserId, card_id: CardId) -> None:
        self._session.execute(
            delete(card_importance).where(
                card_importance.c.user_id == user_id,
                card_importance.c.card_id == card_id,
            )
        )
        mark_importance_dirty(self._session, user_id, card_id=card_id)

    def get_note(self, user_id: UserId, note_id: UUID) -> int | None:
        value = self._session.execute(
            select(notes.c.importance).where(
                notes.c.user_id == user_id,
                notes.c.note_id == note_id,
            )
        ).scalar_one_or_none()
        return None if value is None else int(value)

    def set_note(self, user_id: UserId, note_id: UUID, tier: int) -> None:
        try:
            value = validate_tier(tier)
        except ValueError as error:
            raise InvalidImportance(error) from error
        self._session.execute(
            update(notes)
            .where(notes.c.user_id == user_id, notes.c.note_id == note_id)
            .values(importance=value)
        )
        mark_importance_dirty(self._session, user_id, note_id=note_id)

    def clear_note(self, user_id: UserId, note_id: UUID) -> None:
        self._session.execute(
            update(notes)
            .where(notes.c.user_id == user_id, notes.c.note_id == note_id)
            .values(importance=None)
        )
        mark_importance_dirty(self._session, user_id, note_id=note_id)

    def labels(self, user_id: UserId) -> Sequence[ImportanceLabel]:
        rows = self._session.execute(
            select(importance_labels)
            .where(importance_labels.c.user_id == user_id)
            .order_by(importance_labels.c.tier)
        ).mappings()
        return tuple(importance_label_from_row(row) for row in rows)

    def save_labels(
        self,
        user_id: UserId,
        labels: Sequence[ImportanceLabel],
        *,
        now: datetime,
    ) -> None:
        for label in labels:
            try:
                value = validate_tenths(label.value_tenths)
            except ValueError as error:
                raise InvalidImportance(error) from error
            existing = self._session.execute(
                select(importance_labels.c.tier).where(
                    importance_labels.c.user_id == user_id,
                    importance_labels.c.tier == label.tier,
                )
            ).scalar_one_or_none()
            if existing is None:
                self._session.execute(
                    insert(importance_labels).values(
                        user_id=user_id,
                        tier=label.tier,
                        label=label.label,
                        value_tenths=value,
                        updated_at=now,
                    )
                )
            else:
                self._session.execute(
                    update(importance_labels)
                    .where(
                        importance_labels.c.user_id == user_id,
                        importance_labels.c.tier == label.tier,
                    )
                    .values(
                        label=label.label,
                        value_tenths=value,
                        updated_at=now,
                    )
                )
        # The projection stores the per-note value average and sorts on it, so
        # a label edit must refresh the derived rows for this user.
        SqlBrowserIndexRepository(self._session).rebuild_user(user_id)


class SqlGroupRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _members(self, user_id: UserId, group_id: UUID) -> tuple[CardId, ...]:
        rows = self._session.execute(
            select(group_members.c.card_id)
            .where(
                group_members.c.user_id == user_id,
                group_members.c.group_id == group_id,
            )
            .order_by(group_members.c.card_id)
        ).scalars()
        return tuple(CardId(row) for row in rows)

    def get(self, user_id: UserId, group_id: UUID) -> Group | None:
        row = self._session.execute(
            select(groups).where(
                groups.c.user_id == user_id,
                groups.c.group_id == group_id,
                groups.c.deleted_at.is_(None),
            )
        ).mappings().first()
        if row is None:
            return None
        return group_from_row(row, self._members(user_id, group_id))

    def list_for_user(self, user_id: UserId) -> Sequence[Group]:
        rows = self._session.execute(
            select(groups)
            .where(groups.c.user_id == user_id, groups.c.deleted_at.is_(None))
            .order_by(groups.c.created_at, groups.c.group_id)
        ).mappings()
        return tuple(group_from_row(row) for row in rows)

    def add(self, user_id: UserId, group: Group) -> None:
        if group.user_id != user_id:
            raise ContentError("group does not belong to this user")
        try:
            self._session.execute(insert(groups).values(**group_to_values(group)))
        except IntegrityError as exc:
            _raise_storage_error(exc)

    def save(self, user_id: UserId, group: Group) -> None:
        if group.user_id != user_id:
            raise ContentError("group does not belong to this user")
        self._session.execute(
            update(groups)
            .where(groups.c.user_id == user_id, groups.c.group_id == group.id)
            .values(**group_to_values(group))
        )

    def set_members(
        self,
        user_id: UserId,
        group_id: UUID,
        card_ids: Sequence[CardId],
    ) -> None:
        self._session.execute(
            delete(group_members).where(
                group_members.c.user_id == user_id,
                group_members.c.group_id == group_id,
            )
        )
        for card_id in dict.fromkeys(card_ids):
            self._session.execute(
                insert(group_members).values(
                    user_id=user_id,
                    group_id=group_id,
                    card_id=card_id,
                )
            )


class SqlWeightProfileRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _weights(self, user_id: UserId, profile_id: UUID) -> dict[UUID, int]:
        rows = self._session.execute(
            select(
                weight_profile_decks.c.deck_id,
                weight_profile_decks.c.weight_tenths,
            ).where(
                weight_profile_decks.c.user_id == user_id,
                weight_profile_decks.c.profile_id == profile_id,
            )
        ).all()
        return {deck_id: int(weight) for deck_id, weight in rows}

    def get(self, user_id: UserId, profile_id: UUID) -> WeightProfile | None:
        row = self._session.execute(
            select(weight_profiles).where(
                weight_profiles.c.user_id == user_id,
                weight_profiles.c.profile_id == profile_id,
            )
        ).mappings().first()
        if row is None:
            return None
        return weight_profile_from_row(row, self._weights(user_id, profile_id))

    def list_for_user(self, user_id: UserId) -> Sequence[WeightProfile]:
        rows = self._session.execute(
            select(weight_profiles)
            .where(weight_profiles.c.user_id == user_id)
            .order_by(weight_profiles.c.name)
        ).mappings()
        return tuple(
            weight_profile_from_row(row, self._weights(user_id, row["profile_id"]))
            for row in rows
        )

    def add(self, user_id: UserId, profile: WeightProfile) -> None:
        if profile.user_id != user_id:
            raise ContentError("weight profile does not belong to this user")
        try:
            self._session.execute(
                insert(weight_profiles).values(**weight_profile_to_values(profile))
            )
        except IntegrityError as exc:
            columns = unique_conflict_columns(exc)
            if columns:
                raise DuplicateName("weight profile", profile.name) from exc
            _raise_storage_error(exc)
        self._replace_weights(user_id, profile)

    def save(self, user_id: UserId, profile: WeightProfile) -> None:
        if profile.user_id != user_id:
            raise ContentError("weight profile does not belong to this user")
        self._session.execute(
            update(weight_profiles)
            .where(
                weight_profiles.c.user_id == user_id,
                weight_profiles.c.profile_id == profile.id,
            )
            .values(**weight_profile_to_values(profile))
        )
        self._replace_weights(user_id, profile)

    def _replace_weights(self, user_id: UserId, profile: WeightProfile) -> None:
        self._session.execute(
            delete(weight_profile_decks).where(
                weight_profile_decks.c.user_id == user_id,
                weight_profile_decks.c.profile_id == profile.id,
            )
        )
        for deck_id, weight in profile.weights.items():
            self._session.execute(
                insert(weight_profile_decks).values(
                    user_id=user_id,
                    profile_id=profile.id,
                    deck_id=deck_id,
                    weight_tenths=weight,
                )
            )

    def delete(self, user_id: UserId, profile_id: UUID) -> None:
        self._session.execute(
            delete(weight_profile_decks).where(
                weight_profile_decks.c.user_id == user_id,
                weight_profile_decks.c.profile_id == profile_id,
            )
        )
        self._session.execute(
            delete(weight_profiles).where(
                weight_profiles.c.user_id == user_id,
                weight_profiles.c.profile_id == profile_id,
            )
        )


class SqlPresetOptimizationRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    @staticmethod
    def _from_row(row: Any) -> PresetOptimization:
        return PresetOptimization(
            id=row["optimization_id"],
            user_id=row["user_id"],
            preset_id=row["preset_id"],
            preset_version_before=int(row["preset_version_before"]),
            preset_version_after=int(row["preset_version_after"]),
            review_count=int(row["review_count"]),
            card_count=int(row["card_count"]),
            duration_ms=int(row["duration_ms"]),
            parameters=tuple(float(value) for value in row["parameters"]),
            previous_parameters=tuple(
                float(value) for value in row["previous_parameters"]
            ),
            created_at=row["created_at"],
        )

    def latest(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> PresetOptimization | None:
        row = self._session.execute(
            select(preset_optimizations)
            .where(
                preset_optimizations.c.user_id == user_id,
                preset_optimizations.c.preset_id == preset_id,
            )
            .order_by(
                preset_optimizations.c.created_at.desc(),
                preset_optimizations.c.optimization_id.desc(),
            )
            .limit(1)
        ).mappings().first()
        return self._from_row(row) if row is not None else None

    def latest_for_user(self, user_id: UserId) -> Sequence[PresetOptimization]:
        rows = self._session.execute(
            select(preset_optimizations)
            .where(preset_optimizations.c.user_id == user_id)
            .order_by(
                preset_optimizations.c.created_at.desc(),
                preset_optimizations.c.optimization_id.desc(),
            )
        ).mappings()
        latest: dict[UUID, PresetOptimization] = {}
        for row in rows:
            value = self._from_row(row)
            latest.setdefault(value.preset_id, value)
        return tuple(latest.values())

    def list_for_preset(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> Sequence[PresetOptimization]:
        rows = self._session.execute(
            select(preset_optimizations)
            .where(
                preset_optimizations.c.user_id == user_id,
                preset_optimizations.c.preset_id == preset_id,
            )
            .order_by(
                preset_optimizations.c.preset_version_after,
                preset_optimizations.c.created_at,
                preset_optimizations.c.optimization_id,
            )
        ).mappings()
        return tuple(self._from_row(row) for row in rows)

    def review_stats(self, user_id: UserId, preset_id: UUID) -> tuple[int, int]:
        reviews, cards_seen = self._session.execute(
            select(
                func.count(),
                func.count(func.distinct(review_logs.c.card_id)),
            ).where(
                review_logs.c.user_id == user_id,
                review_logs.c.preset_id == preset_id,
            )
        ).one()
        return int(reviews), int(cards_seen)

    def add(self, user_id: UserId, optimization: PresetOptimization) -> None:
        if optimization.user_id != user_id:
            raise ContentError("optimization does not belong to this user")
        self._session.execute(
            insert(preset_optimizations).values(
                optimization_id=optimization.id,
                user_id=user_id,
                preset_id=optimization.preset_id,
                preset_version_before=optimization.preset_version_before,
                preset_version_after=optimization.preset_version_after,
                review_count=optimization.review_count,
                card_count=optimization.card_count,
                duration_ms=optimization.duration_ms,
                parameters=list(optimization.parameters),
                previous_parameters=list(optimization.previous_parameters),
                created_at=optimization.created_at,
            )
        )


class SqlPresetOptionsRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(self, user_id: UserId, preset_id: UUID) -> PresetOptions | None:
        row = self._session.execute(
            select(preset_options).where(
                preset_options.c.user_id == user_id,
                preset_options.c.preset_id == preset_id,
            )
        ).mappings().first()
        if row is None:
            return None
        return PresetOptions(
            user_id=row["user_id"],
            preset_id=row["preset_id"],
            version=int(row["version"]),
            leech_threshold=int(row["leech_threshold"]),
            leech_action=row["leech_action"],
            max_answer_seconds=int(row["max_answer_seconds"]),
            show_timer=bool(row["show_timer"]),
            stop_timer_on_answer=bool(row["stop_timer_on_answer"]),
            auto_advance_question_seconds=float(row["auto_advance_question_seconds"]),
            auto_advance_answer_seconds=float(row["auto_advance_answer_seconds"]),
            auto_advance_question_action=row["auto_advance_question_action"],
            auto_advance_answer_action=row["auto_advance_answer_action"],
            new_gather_order=row["new_gather_order"],
            new_sort_order=row["new_sort_order"],
            new_review_order=row["new_review_order"],
            interday_order=row["interday_order"],
            review_sort_order=row["review_sort_order"],
            bury_new_siblings=bool(row["bury_new_siblings"]),
            bury_review_siblings=bool(row["bury_review_siblings"]),
            bury_interday_learning_siblings=bool(
                row["bury_interday_learning_siblings"]
            ),
            new_cards_ignore_review_limit=bool(
                row["new_cards_ignore_review_limit"]
            ),
            limits_start_from_top=bool(row["limits_start_from_top"]),
            reschedule_on_change=bool(row["reschedule_on_change"]),
            updated_at=row["updated_at"],
        )

    def add(self, user_id: UserId, options: PresetOptions) -> None:
        if options.user_id != user_id:
            raise ContentError("preset options do not belong to this user")
        self._session.execute(
            insert(preset_options).values(_preset_options_values(options))
        )

    def save(
        self,
        user_id: UserId,
        options: PresetOptions,
    ) -> PresetOptions:
        existing = self.get(user_id, options.preset_id)
        if existing is None:
            raise ContentError("preset options are missing")
        if existing.version != options.version:
            raise ContentError("preset options changed concurrently")
        saved = replace(options, version=existing.version + 1)
        self._session.execute(
            update(preset_options)
            .where(
                preset_options.c.user_id == user_id,
                preset_options.c.preset_id == options.preset_id,
                preset_options.c.version == options.version,
            )
            .values(_preset_options_values(saved))
        )
        return saved


def _preset_options_values(options: PresetOptions) -> dict[str, Any]:
    return {
        "user_id": options.user_id,
        "preset_id": options.preset_id,
        "version": options.version,
        "leech_threshold": options.leech_threshold,
        "leech_action": options.leech_action,
        "max_answer_seconds": options.max_answer_seconds,
        "show_timer": options.show_timer,
        "stop_timer_on_answer": options.stop_timer_on_answer,
        "auto_advance_question_seconds": options.auto_advance_question_seconds,
        "auto_advance_answer_seconds": options.auto_advance_answer_seconds,
        "auto_advance_question_action": options.auto_advance_question_action,
        "auto_advance_answer_action": options.auto_advance_answer_action,
        "new_gather_order": options.new_gather_order,
        "new_sort_order": options.new_sort_order,
        "new_review_order": options.new_review_order,
        "interday_order": options.interday_order,
        "review_sort_order": options.review_sort_order,
        "bury_new_siblings": options.bury_new_siblings,
        "bury_review_siblings": options.bury_review_siblings,
        "bury_interday_learning_siblings": (
            options.bury_interday_learning_siblings
        ),
        "new_cards_ignore_review_limit": options.new_cards_ignore_review_limit,
        "limits_start_from_top": options.limits_start_from_top,
        "reschedule_on_change": options.reschedule_on_change,
        "updated_at": options.updated_at,
    }


class SqlCardSuspensionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._browser_index = SqlBrowserIndexRepository(session)

    def is_suspended(self, user_id: UserId, card_id: UUID) -> bool:
        return (
            self._session.execute(
                select(card_suspensions.c.card_id).where(
                    card_suspensions.c.user_id == user_id,
                    card_suspensions.c.card_id == card_id,
                )
            ).scalar_one_or_none()
            is not None
        )

    def reason_for(self, user_id: UserId, card_id: UUID) -> str | None:
        return self._session.execute(
            select(card_suspensions.c.reason).where(
                card_suspensions.c.user_id == user_id,
                card_suspensions.c.card_id == card_id,
            )
        ).scalar_one_or_none()

    def suspended_ids(
        self,
        user_id: UserId,
        card_ids: Collection[UUID],
    ) -> set[UUID]:
        if not card_ids:
            return set()
        rows = self._session.execute(
            select(card_suspensions.c.card_id).where(
                card_suspensions.c.user_id == user_id,
                card_suspensions.c.card_id.in_(list(card_ids)),
            )
        ).scalars()
        return {row for row in rows}

    def suspend(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        reason: str,
        now: datetime,
        note: str | None = None,
    ) -> None:
        existing = self.is_suspended(user_id, card_id)
        if existing:
            return
        self._session.execute(
            insert(card_suspensions).values(
                user_id=user_id,
                card_id=card_id,
                suspended_at=now,
                reason=reason,
                note=note,
            )
        )
        mark_card_dirty(self._session, user_id, card_id)

    def unsuspend(self, user_id: UserId, card_id: UUID) -> None:
        self._session.execute(
            delete(card_suspensions).where(
                card_suspensions.c.user_id == user_id,
                card_suspensions.c.card_id == card_id,
            )
        )
        mark_card_dirty(self._session, user_id, card_id)


class SqlCardFlagRepository:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._browser_index = SqlBrowserIndexRepository(session)

    def get(self, user_id: UserId, card_id: UUID) -> int:
        value = self._session.execute(
            select(card_flags.c.flag).where(
                card_flags.c.user_id == user_id,
                card_flags.c.card_id == card_id,
            )
        ).scalar_one_or_none()
        return int(value) if value is not None else 0

    def get_many(self, user_id: UserId, card_ids: Sequence[UUID]) -> dict[UUID, int]:
        """Flags for a batch of cards; unflagged cards are absent."""
        ids = list(dict.fromkeys(card_ids))
        if not ids:
            return {}
        rows = self._session.execute(
            select(card_flags.c.card_id, card_flags.c.flag).where(
                card_flags.c.user_id == user_id,
                card_flags.c.card_id.in_(ids),
            )
        ).all()
        return {card_id: int(flag) for card_id, flag in rows}

    def set(
        self,
        user_id: UserId,
        card_id: UUID,
        flag: int,
        *,
        now: datetime,
    ) -> None:
        if not 0 <= flag <= 7:
            raise ValueError("flag must be between 0 and 7")
        self._session.execute(
            delete(card_flags).where(
                card_flags.c.user_id == user_id,
                card_flags.c.card_id == card_id,
            )
        )
        if flag == 0:
            mark_card_dirty(self._session, user_id, card_id)
            bump_retrieval_generation()
            return
        self._session.execute(
            insert(card_flags).values(
                user_id=user_id,
                card_id=card_id,
                flag=flag,
                updated_at=now,
            )
        )
        mark_card_dirty(self._session, user_id, card_id)
        # {{CardFlag}} renders into card content.
        bump_retrieval_generation()


class SqlCardBurialRepository:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._browser_index = SqlBrowserIndexRepository(session)

    def buried_ids(
        self,
        user_id: UserId,
        card_ids: Collection[UUID],
        *,
        on_day: str,
    ) -> set[UUID]:
        if not card_ids:
            return set()
        rows = self._session.execute(
            select(card_burials.c.card_id).where(
                card_burials.c.user_id == user_id,
                card_burials.c.card_id.in_(list(card_ids)),
                card_burials.c.until_day > on_day,
            )
        ).scalars()
        return {row for row in rows}

    def until_day(self, user_id: UserId, card_id: UUID, *, on_day: str) -> str | None:
        value = self._session.execute(
            select(card_burials.c.until_day).where(
                card_burials.c.user_id == user_id,
                card_burials.c.card_id == card_id,
                card_burials.c.until_day > on_day,
            )
        ).scalar_one_or_none()
        return str(value) if value is not None else None

    def bury(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        now: datetime,
        until_day: str,
        reason: Literal["manual", "auto"] = "manual",
        source_log_id: UUID | None = None,
    ) -> None:
        if reason == "auto":
            existing = self._session.execute(
                select(card_burials.c.reason).where(
                    card_burials.c.user_id == user_id,
                    card_burials.c.card_id == card_id,
                )
            ).scalar_one_or_none()
            if existing == "manual":
                # An automatic burial never replaces a manual one; otherwise
                # undoing the review would remove the user's own burial.
                return
        self.unbury(user_id, card_id)
        self._session.execute(
            insert(card_burials).values(
                user_id=user_id,
                card_id=card_id,
                buried_at=now,
                until_day=until_day,
                reason=reason,
                source_log_id=source_log_id,
            )
        )
        mark_card_dirty(self._session, user_id, card_id)

    def unbury(self, user_id: UserId, card_id: UUID) -> None:
        self._session.execute(
            delete(card_burials).where(
                card_burials.c.user_id == user_id,
                card_burials.c.card_id == card_id,
            )
        )
        mark_card_dirty(self._session, user_id, card_id)


class SqlCardSkipRepository:
    """Same-day order deferrals backed by today's review-log count."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def grade_count_on_day(self, user_id: UserId, day: StudyDay) -> int:
        return int(
            self._session.execute(
                select(func.count())
                .select_from(review_logs)
                .where(
                    review_logs.c.user_id == user_id,
                    review_logs.c.study_day == day.value,
                )
            ).scalar_one()
        )

    def skipped_ids(
        self,
        user_id: UserId,
        card_ids: Collection[UUID],
        *,
        on_day: str,
        grades_today: int,
    ) -> set[UUID]:
        if not card_ids:
            return set()
        rows = self._session.execute(
            select(card_skips.c.card_id).where(
                card_skips.c.user_id == user_id,
                card_skips.c.card_id.in_(list(card_ids)),
                card_skips.c.study_day == on_day,
                card_skips.c.after_grade_count > grades_today,
            )
        ).scalars()
        return {row for row in rows}

    def skip(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        study_day: str,
        after_grade_count: int,
        created_at: datetime,
    ) -> None:
        self.clear(user_id, card_id)
        self._session.execute(
            insert(card_skips).values(
                user_id=user_id,
                card_id=card_id,
                study_day=study_day,
                after_grade_count=after_grade_count,
                created_at=created_at,
            )
        )

    def clear(self, user_id: UserId, card_id: UUID) -> None:
        self._session.execute(
            delete(card_skips).where(
                card_skips.c.user_id == user_id,
                card_skips.c.card_id == card_id,
            )
        )


class SqlScheduleChangeRepository:
    """Append-only explicit reschedules plus the per-card counters."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def add(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        kind: str,
        old_due: datetime,
        new_due: datetime,
        days: int,
        created_at: datetime,
    ) -> int:
        self._session.execute(
            insert(card_schedule_changes).values(
                event_id=uuid4(),
                user_id=user_id,
                card_id=card_id,
                kind=kind,
                old_due=old_due,
                new_due=new_due,
                days=days,
                created_at=created_at,
            )
        )
        return self.count_for_card(user_id, card_id, kind="postponed")

    def count_for_card(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        kind: str | None = None,
    ) -> int:
        query = (
            select(func.count())
            .select_from(card_schedule_changes)
            .where(
                card_schedule_changes.c.user_id == user_id,
                card_schedule_changes.c.card_id == card_id,
            )
        )
        if kind is not None:
            query = query.where(card_schedule_changes.c.kind == kind)
        return int(self._session.execute(query).scalar_one())

    def list_for_card(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> Sequence[ScheduleChangeRecord]:
        rows = self._session.execute(
            select(
                card_schedule_changes.c.kind,
                card_schedule_changes.c.created_at,
                card_schedule_changes.c.days,
            )
            .where(
                card_schedule_changes.c.user_id == user_id,
                card_schedule_changes.c.card_id == card_id,
            )
            .order_by(card_schedule_changes.c.created_at)
        )
        return tuple(
            ScheduleChangeRecord(
                kind=str(row.kind),
                created_at=row.created_at,
                days=int(row.days),
            )
            for row in rows
        )


# The projection keeps wide search text (raw/folded fields, prefixes, sort and
# answer text) so the SQL search path can filter without a join. Plain reads
# only need the columns `_browser_record` actually consumes; selecting the wide
# text as well makes every full-library scan decode megabytes it never uses.
_BROWSER_RECORD_COLUMNS = (
    browser_cards.c.card_id,
    browser_cards.c.card_definition_id,
    browser_cards.c.note_id,
    notes.c.guid.label("note_guid"),
    browser_cards.c.note_type_id,
    browser_cards.c.deck_id,
    browser_cards.c.template_key,
    browser_cards.c.template_name,
    browser_cards.c.definition_ordinal,
    browser_cards.c.fields,
    browser_cards.c.tags,
    browser_cards.c.state,
    browser_cards.c.due,
    browser_cards.c.reps,
    browser_cards.c.lapses,
    browser_cards.c.stability,
    browser_cards.c.difficulty,
    browser_cards.c.last_review,
    browser_cards.c.note_type_name,
    browser_cards.c.retention,
    browser_cards.c.interval_days,
    browser_cards.c.first_review,
    browser_cards.c.first_review_day,
    browser_cards.c.last_review_day,
    browser_cards.c.review_count,
    browser_cards.c.duration_total_ms,
    browser_cards.c.duration_count,
    browser_cards.c.importance_avg,
    browser_cards.c.importance_breakdown,
    browser_cards.c.postponed_count,
    browser_cards.c.importance_tier,
    browser_cards.c.importance_source,
    browser_cards.c.flag,
    browser_cards.c.suspended,
    browser_cards.c.burial_until,
    browser_cards.c.created_at,
    browser_cards.c.updated_at,
)


class SqlBrowserRepository:
    """One denormalized read of every actionable card for the browser.

    The browser filters and sorts in the service so the same search semantics
    work on SQLite and PostgreSQL without dialect-specific JSON extraction.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    @staticmethod
    def _projection_from() -> Any:
        """The browser projection joined to the note it belongs to."""
        return browser_cards.join(
            notes,
            and_(
                notes.c.user_id == browser_cards.c.user_id,
                notes.c.note_id == browser_cards.c.note_id,
            ),
        )

    def list_for_user(self, user_id: UserId) -> Sequence[BrowserRecord]:
        labels = self._importance_labels(user_id)
        rows = self._session.execute(
            select(*_BROWSER_RECORD_COLUMNS)
            .select_from(self._projection_from())
            .where(browser_cards.c.user_id == user_id)
        ).mappings()
        return [self._browser_record(row, labels) for row in rows]

    def list_statistics_for_user(
        self,
        user_id: UserId,
    ) -> Sequence[StatisticsCardSource]:
        rows = self._session.execute(
            select(
                browser_cards.c.card_id,
                browser_cards.c.note_id,
                browser_cards.c.deck_id,
                browser_cards.c.state,
                browser_cards.c.due,
                browser_cards.c.stability,
                browser_cards.c.difficulty,
                browser_cards.c.last_review,
                browser_cards.c.created_at,
                browser_cards.c.burial_until,
                browser_cards.c.suspended,
            ).where(browser_cards.c.user_id == user_id)
        )
        return tuple(StatisticsCardSource(*row) for row in rows)

    def note_study_summaries(
        self,
        user_id: UserId,
        note_ids: Collection[UUID],
        *,
        recent_limit: int = 6,
    ) -> Mapping[UUID, NoteStudySummary]:
        if recent_limit < 1 or not note_ids:
            return {}
        summaries: dict[UUID, NoteStudySummary] = {}
        unique = list(dict.fromkeys(note_ids))
        for start in range(0, len(unique), 400):
            chunk = unique[start : start + 400]
            ranked = (
                select(
                    card_definitions.c.note_id.label("note_id"),
                    review_logs.c.rating.label("rating"),
                    review_logs.c.review_time.label("review_time"),
                    review_logs.c.study_day.label("study_day"),
                    func.row_number()
                    .over(
                        partition_by=card_definitions.c.note_id,
                        order_by=(
                            review_logs.c.review_time.desc(),
                            review_logs.c.sequence.desc(),
                            review_logs.c.log_id.desc(),
                        ),
                    )
                    .label("rank"),
                    func.count()
                    .over(partition_by=card_definitions.c.note_id)
                    .label("review_total"),
                )
                .select_from(
                    review_logs.join(
                        card_definitions,
                        and_(
                            card_definitions.c.user_id
                            == review_logs.c.user_id,
                            card_definitions.c.fsrs_card_id
                            == review_logs.c.card_id,
                        ),
                    )
                )
                .where(
                    review_logs.c.user_id == user_id,
                    card_definitions.c.note_id.in_(chunk),
                    card_definitions.c.deleted_at.is_(None),
                )
                .subquery()
            )
            rows = self._session.execute(
                select(
                    ranked.c.note_id,
                    ranked.c.rating,
                    ranked.c.study_day,
                    ranked.c.review_total,
                )
                .where(ranked.c.rank <= recent_limit)
                .order_by(ranked.c.note_id, ranked.c.review_time)
            ).all()
            grades: dict[UUID, list[int]] = {}
            totals: dict[UUID, int] = {}
            last_days: dict[UUID, date] = {}
            for note_id, rating, study_day, review_total in rows:
                grades.setdefault(note_id, []).append(int(rating))
                totals[note_id] = int(review_total)
                last_days[note_id] = study_day
            for note_id, ratings in grades.items():
                summaries[note_id] = NoteStudySummary(
                    reps=totals[note_id],
                    recent_grades=tuple(ratings),
                    last_grade=ratings[-1],
                    last_grade_day=last_days[note_id],
                )
        return summaries

    def _records_for_card_ids(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> tuple[BrowserRecord, ...]:
        return self._browser_records_for_ids(user_id, card_ids)

    def _search_from(self, sort: str) -> Any:
        base: Any = browser_cards
        if sort.startswith("field:"):
            field_name = sort.split(":", 1)[1]
            base = base.outerjoin(
                note_search_fields,
                and_(
                    note_search_fields.c.user_id
                    == browser_cards.c.user_id,
                    note_search_fields.c.note_id
                    == browser_cards.c.note_id,
                    note_search_fields.c.field_name == field_name,
                ),
            )
        if sort == "deck":
            base = base.outerjoin(
                decks,
                and_(
                    decks.c.user_id == browser_cards.c.user_id,
                    decks.c.deck_id == browser_cards.c.deck_id,
                ),
            )
        return base

    def _search_conditions(
        self,
        user_id: UserId,
        predicate: Any,
        note_ids: frozenset[UUID] | None,
    ) -> list[Any]:
        conditions: list[Any] = [
            browser_cards.c.user_id == user_id,
            predicate,
        ]
        if note_ids is not None:
            if not note_ids:
                conditions.append(false())
            else:
                ids = list(note_ids)
                conditions.append(
                    or_(
                        *(
                            browser_cards.c.note_id.in_(
                                ids[index : index + 400]
                            )
                            for index in range(0, len(ids), 400)
                        )
                    )
                )
        return conditions

    def _importance_labels(
        self,
        user_id: UserId,
    ) -> dict[int, ImportanceLabel]:
        """The user's tier labels, falling back to the seeded defaults.

        The projection stores tiers only, so label edits need no reindex; the
        value and label are joined here when a row is read.
        """
        rows = self._session.execute(
            select(importance_labels).where(
                importance_labels.c.user_id == user_id
            )
        ).mappings()
        labels = {int(row["tier"]): importance_label_from_row(row) for row in rows}
        for default in DEFAULT_IMPORTANCE_LABELS:
            labels.setdefault(default.tier, default)
        return labels

    @staticmethod
    def _browser_record(
        row: Any,
        labels: Mapping[int, ImportanceLabel],
    ) -> BrowserRecord:
        fields = row.fields if isinstance(row.fields, Mapping) else {}
        tags = row.tags if isinstance(row.tags, list) else []
        tier = int(row.importance_tier)
        own_label = labels[tier]
        raw_breakdown = (
            row.importance_breakdown
            if isinstance(row.importance_breakdown, list)
            else []
        )
        breakdown: list[BrowserImportance] = []
        for item in raw_breakdown:
            if not isinstance(item, Mapping):
                continue
            item_tier = int(item.get("tier", tier))
            item_label = labels[item_tier]
            breakdown.append(
                BrowserImportance(
                    template_name=str(item.get("template_name", "")),
                    ordinal=int(item.get("ordinal", 0)),
                    tier=item_tier,
                    value_tenths=item_label.value_tenths,
                    label=item_label.label,
                )
            )
        return BrowserRecord(
            card_id=row.card_id,
            card_definition_id=row.card_definition_id,
            note_id=row.note_id,
            guid=str(row.note_guid),
            note_type_id=row.note_type_id,
            deck_id=row.deck_id,
            template_key=str(row.template_key),
            template_name=str(row.template_name),
            template_ordinal=int(row.definition_ordinal),
            fields={str(key): str(value) for key, value in fields.items()},
            state=int(row.state),
            due=row.due,
            reps=int(row.reps),
            lapses=int(row.lapses),
            stability=row.stability,
            difficulty=row.difficulty,
            last_review=row.last_review,
            importance=tier,
            importance_source=str(row.importance_source),
            flag=int(row.flag),
            suspended=bool(row.suspended),
            burial_until=(
                None if row.burial_until is None else str(row.burial_until)
            ),
            created_at=row.created_at,
            updated_at=row.updated_at,
            tags=tuple(str(tag) for tag in tags),
            note_type_name=str(row.note_type_name),
            retention=float(row.retention),
            interval_days=row.interval_days,
            first_review=row.first_review,
            first_review_day=row.first_review_day,
            last_review_day=row.last_review_day,
            review_count=int(row.review_count),
            duration_total_ms=int(row.duration_total_ms),
            duration_count=int(row.duration_count),
            importance_avg=float(row.importance_avg),
            importance_breakdown=tuple(breakdown),
            importance_value_tenths=own_label.value_tenths,
            importance_label=own_label.label,
            postponed_count=int(row.postponed_count),
        )

    def _browser_records_for_ids(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> tuple[BrowserRecord, ...]:
        if not card_ids:
            return ()
        labels = self._importance_labels(user_id)
        rows = {
            row["card_id"]: row
            for row in self._session.execute(
                select(*_BROWSER_RECORD_COLUMNS)
                .select_from(self._projection_from())
                .where(
                    browser_cards.c.user_id == user_id,
                    browser_cards.c.card_id.in_(list(card_ids)),
                )
            ).mappings()
        }
        return tuple(
            self._browser_record(rows[card_id], labels)
            for card_id in card_ids
            if card_id in rows
        )

    def search_page(
        self,
        user_id: UserId,
        expression: SearchExpression,
        context: BrowserSearchContext,
        *,
        sort: str,
        direction: str,
        limit: int,
        offset: int,
        note_ids: frozenset[UUID] | None = None,
        relevance_order: Sequence[UUID] | None = None,
    ) -> BrowserSearchPage | None:
        predicate = compile_search(expression, context)
        if predicate is None:
            return None
        from_clause = self._search_from(sort)
        conditions = self._search_conditions(user_id, predicate, note_ids)
        dialect = self._session.get_bind().dialect.name
        rows = self._session.execute(
            select(
                browser_cards.c.card_id,
                func.count().over().label("total"),
            )
            .select_from(from_clause)
            .where(*conditions)
            .order_by(
                *compile_order(
                    sort,
                    direction,
                    context,
                    dialect,
                    relevance_order,
                )
            )
            .limit(limit)
            .offset(offset)
        ).all()
        if rows:
            total = int(rows[0].total)
            ids = [row[0] for row in rows]
        else:
            total = int(
                self._session.execute(
                    select(func.count())
                    .select_from(from_clause)
                    .where(*conditions)
                ).scalar_one()
            )
            ids = []
        return BrowserSearchPage(
            total=total,
            records=self._browser_records_for_ids(user_id, ids),
        )

    def note_ids_for_search(
        self,
        user_id: UserId,
        expression: SearchExpression,
        context: BrowserSearchContext,
    ) -> tuple[UUID, ...] | None:
        predicate = compile_search(expression, context)
        if predicate is None:
            return None
        rows = self._session.execute(
            select(browser_cards.c.note_id)
            .distinct()
            .where(
                *self._search_conditions(user_id, predicate, None),
            )
        ).scalars()
        return tuple(rows)

    def card_ids_for_search(
        self,
        user_id: UserId,
        expression: SearchExpression,
        context: BrowserSearchContext,
        *,
        note_ids: frozenset[UUID] | None = None,
    ) -> tuple[UUID, ...] | None:
        predicate = compile_search(expression, context)
        if predicate is None:
            return None
        rows = self._session.execute(
            select(browser_cards.c.card_id).where(
                *self._search_conditions(user_id, predicate, note_ids),
            )
        ).scalars()
        return tuple(rows)

    def ordered_card_ids_for_search(
        self,
        user_id: UserId,
        expression: SearchExpression,
        context: BrowserSearchContext,
        *,
        sort: str,
        direction: str,
        note_ids: frozenset[UUID] | None = None,
        relevance_order: Sequence[UUID] | None = None,
    ) -> tuple[UUID, ...] | None:
        """Every matching card id in the requested SQL order.

        The RSD path resolves the full passing set before paging, so it needs
        the same ordering the normal page query would produce without a limit.
        """
        predicate = compile_search(expression, context)
        if predicate is None:
            return None
        from_clause = self._search_from(sort)
        conditions = self._search_conditions(user_id, predicate, note_ids)
        dialect = self._session.get_bind().dialect.name
        rows = self._session.execute(
            select(browser_cards.c.card_id)
            .select_from(from_clause)
            .where(*conditions)
            .order_by(
                *compile_order(
                    sort,
                    direction,
                    context,
                    dialect,
                    relevance_order,
                )
            )
        ).scalars()
        return tuple(rows)

    def records_for_ids(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> tuple[BrowserRecord, ...]:
        """Project browser records for the given ids, preserving their order."""
        return self._browser_records_for_ids(user_id, card_ids)

    def aggregate_counts(
        self,
        user_id: UserId,
        *,
        today: date,
        today_start: datetime,
        tomorrow_start: datetime,
        yesterday_start: datetime,
        card_ids: Sequence[UUID] | None = None,
    ) -> BrowserAggregateCounts:
        today_iso = today.isoformat()
        base_query = select(
            browser_cards.c.state.label("state"),
            browser_cards.c.due.label("due"),
            browser_cards.c.last_review.label("last_review"),
            browser_cards.c.created_at.label("created_at"),
            browser_cards.c.updated_at.label("updated_at"),
            browser_cards.c.flag.label("flag"),
            browser_cards.c.suspended.label("suspended"),
            browser_cards.c.burial_until.label("until_day"),
            browser_cards.c.deck_id.label("deck_id"),
            browser_cards.c.note_type_id.label("note_type_id"),
        ).where(browser_cards.c.user_id == user_id)
        def run(query: Any) -> Sequence[Any]:
            base = query.subquery()
            suspended = base.c.suspended.is_(True)
            buried = and_(
                base.c.until_day.is_not(None),
                base.c.until_day > today_iso,
            )
            active = and_(
                base.c.state != State.NEW.value,
                ~suspended,
                ~buried,
            )
            all_due = and_(active, base.c.due < tomorrow_start)
            due_today = and_(
                active,
                base.c.due >= today_start,
                base.c.due < tomorrow_start,
            )
            overdue = and_(active, base.c.due < today_start)
            studied = and_(
                base.c.last_review.is_not(None),
                base.c.last_review >= yesterday_start,
            )
            return self._session.execute(
                select(
                    base.c.flag,
                    base.c.deck_id,
                    base.c.note_type_id,
                    func.count().label("cards"),
                    func.sum(case((base.c.state == State.NEW.value, 1), else_=0)),
                    func.sum(
                        case(
                            (
                                base.c.state.in_(
                                    (
                                        State.LEARNING.value,
                                        State.RELEARNING.value,
                                    )
                                ),
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    func.sum(
                        case((base.c.state == State.REVIEW.value, 1), else_=0)
                    ),
                    func.sum(case((suspended, 1), else_=0)),
                    func.sum(case((buried, 1), else_=0)),
                    func.sum(case((all_due, 1), else_=0)),
                    func.sum(case((due_today, 1), else_=0)),
                    func.sum(
                        case((base.c.created_at >= yesterday_start, 1), else_=0)
                    ),
                    func.sum(
                        case((base.c.updated_at >= yesterday_start, 1), else_=0)
                    ),
                    func.sum(case((studied, 1), else_=0)),
                    func.sum(case((overdue, 1), else_=0)),
                )
                .select_from(base)
                .group_by(
                    base.c.flag,
                    base.c.deck_id,
                    base.c.note_type_id,
                )
            ).all()

        if card_ids is None:
            rows = run(base_query)
        else:
            ids = list(card_ids)
            merged: dict[tuple[Any, Any, Any], list[int]] = {}
            for index in range(0, len(ids), 400):
                for row in run(
                    base_query.where(
                        browser_cards.c.card_id.in_(ids[index : index + 400])
                    )
                ):
                    key = (row[0], row[1], row[2])
                    bucket = merged.setdefault(key, [0] * 12)
                    for position in range(3, 15):
                        bucket[position - 3] += int(row[position] or 0)
            rows = [(*key, *values) for key, values in merged.items()]
        flags: dict[int, int] = {}
        decks: dict[UUID, int] = {}
        note_types: dict[UUID, int] = {}
        states = {
            "new": 0,
            "learn": 0,
            "review": 0,
            "suspended": 0,
            "buried": 0,
        }
        today_counts = {
            "all_due": 0,
            "due_today": 0,
            "added": 0,
            "edited": 0,
            "studied": 0,
            "overdue": 0,
        }
        for row in rows:
            count = int(row[3])
            flag = int(row[0])
            if 0 <= flag <= 6:
                flags[flag] = flags.get(flag, 0) + count
            decks[row[1]] = decks.get(row[1], 0) + count
            note_types[row[2]] = note_types.get(row[2], 0) + count
            states["new"] += int(row[4])
            states["learn"] += int(row[5])
            states["review"] += int(row[6])
            states["suspended"] += int(row[7])
            states["buried"] += int(row[8])
            today_counts["all_due"] += int(row[9])
            today_counts["due_today"] += int(row[10])
            today_counts["added"] += int(row[11])
            today_counts["edited"] += int(row[12])
            today_counts["studied"] += int(row[13])
            today_counts["overdue"] += int(row[14])
        return BrowserAggregateCounts(
            flags=flags,
            states=states,
            today=today_counts,
            decks=decks,
            note_types=note_types,
        )


class SqlRetentionOptionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def list_for_user(self, user_id: UserId) -> tuple[float, ...]:
        rows = self._session.execute(
            select(retention_options.c.retention)
            .where(retention_options.c.user_id == user_id)
            .order_by(retention_options.c.position)
        ).scalars()
        return tuple(float(row) for row in rows)

    def replace_for_user(self, user_id: UserId, values: Sequence[float]) -> None:
        if not 1 <= len(values) <= 5:
            raise ValueError("one to five retention choices are required")
        self._session.execute(
            delete(retention_options).where(
                retention_options.c.user_id == user_id,
            )
        )
        for position, value in enumerate(values, start=1):
            self._session.execute(
                insert(retention_options).values(
                    user_id=user_id,
                    position=position,
                    retention=value,
                )
            )


class SqlBrowserSettingsRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get_for_user(self, user_id: UserId) -> BrowserSettings | None:
        row = (
            self._session.execute(
                select(browser_settings).where(
                    browser_settings.c.user_id == user_id
                )
            )
            .mappings()
            .first()
        )
        if row is None:
            return None
        return BrowserSettings(editor_open=bool(row["editor_open"]))

    def upsert_for_user(
        self,
        user_id: UserId,
        settings: BrowserSettings,
        *,
        updated_at: datetime,
    ) -> None:
        values = {
            "editor_open": settings.editor_open,
            "updated_at": updated_at,
        }
        existing = self._session.execute(
            select(browser_settings.c.user_id).where(
                browser_settings.c.user_id == user_id
            )
        ).first()
        if existing is None:
            self._session.execute(
                insert(browser_settings).values(user_id=user_id, **values)
            )
        else:
            self._session.execute(
                update(browser_settings)
                .where(browser_settings.c.user_id == user_id)
                .values(**values)
            )


class SqlSuggestionSettingsRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get_for_user(self, user_id: UserId) -> SuggestionSettings | None:
        row = (
            self._session.execute(
                select(suggestion_settings).where(
                    suggestion_settings.c.user_id == user_id
                )
            )
            .mappings()
            .first()
        )
        if row is None:
            return None
        return SuggestionSettings(
            max_tags=int(row["max_tags"]),
            tag_min_similarity=float(row["tag_min_similarity"]),
            max_decks=int(row["max_decks"]),
            deck_min_similarity=float(row["deck_min_similarity"]),
        )

    def upsert_for_user(
        self,
        user_id: UserId,
        settings: SuggestionSettings,
        *,
        updated_at: datetime,
    ) -> None:
        values = {
            "max_tags": settings.max_tags,
            "tag_min_similarity": settings.tag_min_similarity,
            "max_decks": settings.max_decks,
            "deck_min_similarity": settings.deck_min_similarity,
            "updated_at": updated_at,
        }
        existing = self._session.execute(
            select(suggestion_settings.c.user_id).where(
                suggestion_settings.c.user_id == user_id
            )
        ).first()
        if existing is None:
            self._session.execute(
                insert(suggestion_settings).values(user_id=user_id, **values)
            )
        else:
            self._session.execute(
                update(suggestion_settings)
                .where(suggestion_settings.c.user_id == user_id)
                .values(**values)
            )


class SqlRevisionSimulationDefaultsRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def list_for_user(
        self, user_id: UserId
    ) -> tuple[SavedRevisionSimulationDefault, ...]:
        rows = (
            self._session.execute(
                select(revision_simulator_defaults).where(
                    revision_simulator_defaults.c.user_id == user_id
                )
            )
            .mappings()
            .all()
        )
        return tuple(
            SavedRevisionSimulationDefault(
                source=row["source"],
                config_schema_version=int(row["config_schema_version"]),
                config=dict(row["config"]),
                updated_at=row["updated_at"],
            )
            for row in rows
        )

    def get_for_user(
        self, user_id: UserId, source: str
    ) -> SavedRevisionSimulationDefault | None:
        row = (
            self._session.execute(
                select(revision_simulator_defaults).where(
                    revision_simulator_defaults.c.user_id == user_id,
                    revision_simulator_defaults.c.source == source,
                )
            )
            .mappings()
            .first()
        )
        if row is None:
            return None
        return SavedRevisionSimulationDefault(
            source=row["source"],
            config_schema_version=int(row["config_schema_version"]),
            config=dict(row["config"]),
            updated_at=row["updated_at"],
        )

    def upsert_for_user(
        self,
        user_id: UserId,
        source: str,
        config: dict[str, Any],
        *,
        config_schema_version: int,
        updated_at: datetime,
    ) -> None:
        values = {
            "config_schema_version": config_schema_version,
            "config": config,
            "updated_at": updated_at,
        }
        existing = self._session.execute(
            select(revision_simulator_defaults.c.source).where(
                revision_simulator_defaults.c.user_id == user_id,
                revision_simulator_defaults.c.source == source,
            )
        ).first()
        if existing is None:
            self._session.execute(
                insert(revision_simulator_defaults).values(
                    user_id=user_id, source=source, **values
                )
            )
        else:
            self._session.execute(
                update(revision_simulator_defaults)
                .where(
                    revision_simulator_defaults.c.user_id == user_id,
                    revision_simulator_defaults.c.source == source,
                )
                .values(**values)
            )

    def delete_for_user(self, user_id: UserId, source: str) -> bool:
        result = self._session.execute(
            delete(revision_simulator_defaults).where(
                revision_simulator_defaults.c.user_id == user_id,
                revision_simulator_defaults.c.source == source,
            )
        )
        return int(cast(Any, result).rowcount) > 0


class SqlReviewRatingKeyRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def list_for_user(self, user_id: UserId) -> dict[int, str]:
        rows = self._session.execute(
            select(review_rating_keys.c.rating, review_rating_keys.c.key).where(
                review_rating_keys.c.user_id == user_id
            )
        )
        return {int(rating): str(key) for rating, key in rows}

    def replace_for_user(self, user_id: UserId, bindings: Mapping[int, str]) -> None:
        self._session.execute(
            delete(review_rating_keys).where(
                review_rating_keys.c.user_id == user_id,
            )
        )
        for rating, key in sorted(bindings.items()):
            self._session.execute(
                insert(review_rating_keys).values(
                    user_id=user_id,
                    rating=rating,
                    key=key,
                )
            )
