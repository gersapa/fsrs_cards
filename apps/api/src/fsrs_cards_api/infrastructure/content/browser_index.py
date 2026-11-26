"""Maintained one-row-per-actionable-card projection for the browser.

The table is derived and rebuildable. Writes that can change a browser row call
into this module inside the same transaction, so search reads a single indexed
table instead of joining cards, definitions, notes, and templates per request.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping, Sequence
from datetime import datetime
from typing import Any, cast
from uuid import UUID

from sqlalchemy import (
    CursorResult,
    and_,
    case,
    delete,
    func,
    insert,
    inspect,
    select,
    update,
)
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.fsrs_adapter.models import (
    cards,
    presets,
    review_logs,
)
from fsrs_cards_api.modules.content.importance import (
    DEFAULT_TIER,
    resolve_importance,
)
from fsrs_cards_api.modules.content.search_projection import (
    FieldSpec,
    project_tags,
)

from .mappers import fields_values
from .models import (
    browser_cards,
    card_burials,
    card_definitions,
    card_flags,
    card_importance,
    card_priorities,
    card_schedule_changes,
    card_suspensions,
    card_templates,
    decks,
    importance_labels,
    note_tags,
    note_type_fields,
    note_types,
    notes,
    tags,
)

IMPORTANCE_DEFAULT_TIER = DEFAULT_TIER
IMPORTANCE_DEFAULT_AVG = 2.0
_CHUNK = 500


class SqlBrowserIndexRepository:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._specs: dict[UUID, tuple[tuple[FieldSpec, ...], int]] = {}
        self._columns: set[str] | None = None
        self._has_schedule_changes: bool | None = None
        self._capabilities: dict[str, Any] | None = None

    # -- derivation -------------------------------------------------------

    def _specs_for(self, note_type_id: UUID) -> tuple[tuple[FieldSpec, ...], int]:
        cached = self._specs.get(note_type_id)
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
        self._specs[note_type_id] = cached
        return cached

    def _tags(self, user_id: UUID, note_ids: Sequence[UUID]) -> dict[UUID, list[str]]:
        if not note_ids:
            return {}
        result: dict[UUID, list[str]] = {}
        rows = self._session.execute(
            select(note_tags.c.note_id, tags.c.name)
            .select_from(
                note_tags.join(
                    tags,
                    and_(
                        tags.c.user_id == note_tags.c.user_id,
                        tags.c.tag_id == note_tags.c.tag_id,
                    ),
                )
            )
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id.in_(list(note_ids)),
            )
            .order_by(note_tags.c.note_id, tags.c.name)
        ).all()
        for note_id, name in rows:
            result.setdefault(note_id, []).append(str(name))
        return result

    def _notes(
        self,
        user_id: UUID,
        note_ids: Sequence[UUID],
    ) -> dict[UUID, Any]:
        if not note_ids:
            return {}
        rows = self._session.execute(
            select(
                notes.c.note_id,
                notes.c.note_type_id,
                notes.c.deck_id,
                notes.c.fields,
                notes.c.created_at,
                notes.c.updated_at,
                notes.c.search_text_raw,
                notes.c.search_text_fold,
                notes.c.has_searchable_fields,
                notes.c.sort_text,
                notes.c.answer_text,
                notes.c.tags_text,
                *(
                    (notes.c.importance,)
                    if self._caps()["notes_importance"]
                    else ()
                ),
                note_types.c.name.label("note_type_name"),
                decks.c.retention_override.label("deck_retention_override"),
            )
            .select_from(
                notes.outerjoin(
                    note_types,
                    note_types.c.note_type_id == notes.c.note_type_id,
                ).outerjoin(
                    decks,
                    and_(
                        decks.c.user_id == notes.c.user_id,
                        decks.c.deck_id == notes.c.deck_id,
                    ),
                )
            )
            .where(
                notes.c.user_id == user_id,
                notes.c.note_id.in_(list(note_ids)),
                notes.c.deleted_at.is_(None),
            )
        ).all()
        return {row.note_id: row for row in rows}

    def _card_rows(
        self,
        user_id: UUID,
        note_ids: Sequence[UUID],
    ) -> Sequence[Any]:
        if not note_ids:
            return ()
        caps = self._caps()
        columns: list[Any] = [
            cards.c.card_id,
            cards.c.state,
            cards.c.due,
            cards.c.reps,
            cards.c.lapses,
            cards.c.stability,
            cards.c.difficulty,
            cards.c.last_review,
            cards.c.preset_id,
            cards.c.retention_override,
            presets.c.desired_retention,
            card_definitions.c.card_definition_id,
            card_definitions.c.note_id,
            card_definitions.c.ordinal.label("definition_ordinal"),
            card_templates.c.key.label("template_key"),
            card_templates.c.name.label("template_name"),
            func.coalesce(card_flags.c.flag, 0).label("flag"),
            card_suspensions.c.card_id.label("suspended_card_id"),
            card_burials.c.until_day.label("burial_until"),
        ]
        from_clause: Any = (
            cards.join(
                card_definitions,
                and_(
                    card_definitions.c.user_id == cards.c.user_id,
                    card_definitions.c.fsrs_card_id == cards.c.card_id,
                ),
            )
            .join(
                card_templates,
                card_templates.c.template_id == card_definitions.c.template_id,
            )
            .join(
                presets,
                and_(
                    presets.c.user_id == cards.c.user_id,
                    presets.c.preset_id == cards.c.preset_id,
                ),
            )
        )
        if caps["card_importance"]:
            from_clause = from_clause.outerjoin(
                card_importance,
                and_(
                    card_importance.c.user_id == cards.c.user_id,
                    card_importance.c.card_id == cards.c.card_id,
                ),
            )
            columns.append(card_importance.c.tier.label("card_tier"))
        if caps["card_priorities"]:
            from_clause = from_clause.outerjoin(
                card_priorities,
                and_(
                    card_priorities.c.user_id == cards.c.user_id,
                    card_priorities.c.card_id == cards.c.card_id,
                ),
            )
            columns.append(card_priorities.c.priority.label("legacy_priority"))
        from_clause = (
            from_clause.outerjoin(
                card_flags,
                and_(
                    card_flags.c.user_id == cards.c.user_id,
                    card_flags.c.card_id == cards.c.card_id,
                ),
            )
            .outerjoin(
                card_suspensions,
                and_(
                    card_suspensions.c.user_id == cards.c.user_id,
                    card_suspensions.c.card_id == cards.c.card_id,
                ),
            )
            .outerjoin(
                card_burials,
                and_(
                    card_burials.c.user_id == cards.c.user_id,
                    card_burials.c.card_id == cards.c.card_id,
                ),
            )
        )
        return self._session.execute(
            select(*columns)
            .select_from(from_clause)
            .where(
                cards.c.user_id == user_id,
                card_definitions.c.note_id.in_(list(note_ids)),
                card_definitions.c.deleted_at.is_(None),
                card_templates.c.deleted_at.is_(None),
            )
        ).all()

    def _review_stats(
        self,
        user_id: UUID,
        card_ids: Sequence[UUID],
    ) -> dict[UUID, Any]:
        if not card_ids:
            return {}
        rows = self._session.execute(
            select(
                review_logs.c.card_id,
                func.min(
                    review_logs.c.review_time,
                    type_=review_logs.c.review_time.type,
                ).label("first_review"),
                func.min(
                    review_logs.c.study_day,
                    type_=review_logs.c.study_day.type,
                ).label("first_review_day"),
                func.max(
                    review_logs.c.study_day,
                    type_=review_logs.c.study_day.type,
                ).label("last_review_day"),
                func.count(
                    case((review_logs.c.state_before.in_((2, 3)), 1))
                ).label("review_count"),
                func.coalesce(
                    func.sum(review_logs.c.duration_ms),
                    0,
                ).label("duration_total_ms"),
                func.count(review_logs.c.duration_ms).label("duration_count"),
            )
            .where(
                review_logs.c.user_id == user_id,
                review_logs.c.card_id.in_(list(card_ids)),
            )
            .group_by(review_logs.c.card_id)
        ).all()
        return {row.card_id: row for row in rows}

    def _postponed_counts(
        self,
        user_id: UUID,
        card_ids: Sequence[UUID],
    ) -> dict[UUID, int]:
        if not card_ids:
            return {}
        # Historical migrations rebuild the index before this table exists.
        if not self._has_table("card_schedule_changes"):
            return {}
        rows = self._session.execute(
            select(
                card_schedule_changes.c.card_id,
                func.count().label("postponed_count"),
            )
            .where(
                card_schedule_changes.c.user_id == user_id,
                card_schedule_changes.c.card_id.in_(list(card_ids)),
                card_schedule_changes.c.kind == "postponed",
            )
            .group_by(card_schedule_changes.c.card_id)
        ).all()
        return {
            row.card_id: int(row.postponed_count) for row in rows
        }

    def _rows(
        self,
        user_id: UUID,
        note_ids: Sequence[UUID],
    ) -> list[dict[str, Any]]:
        note_rows = self._notes(user_id, note_ids)
        if not note_rows:
            return []
        caps = self._caps()
        tag_map = self._tags(user_id, list(note_rows))
        card_rows = self._card_rows(user_id, list(note_rows))
        deck_map = self._deck_map(user_id)
        importance_values = self._importance_values(user_id)

        resolved: dict[UUID, list[tuple[str, int, int, str, int]]] = {}
        own: dict[UUID, tuple[int, str]] = {}
        legacy: dict[UUID, list[tuple[str, int, int]]] = {}
        for card in card_rows:
            note = note_rows.get(card.note_id)
            if note is None:
                continue
            note_tier = (
                note._mapping.get("importance")
                if caps["notes_importance"]
                else None
            )
            card_tier = card._mapping.get("card_tier")
            defaults = self._deck_default_chain(note.deck_id, deck_map)
            resolution = resolve_importance(card_tier, note_tier, defaults)
            own[card.card_id] = (resolution.tier, resolution.source)
            resolved.setdefault(card.note_id, []).append(
                (
                    str(card.template_name),
                    int(card.definition_ordinal),
                    resolution.tier,
                    resolution.source,
                    importance_values.get(
                        resolution.tier, resolution.value_tenths
                    ),
                )
            )
            legacy_priority = card._mapping.get("legacy_priority")
            legacy.setdefault(card.note_id, []).append(
                (
                    str(card.template_name),
                    int(card.definition_ordinal),
                    3 if legacy_priority is None else int(legacy_priority),
                )
            )

        summary: dict[
            UUID, tuple[float, tuple[tuple[str, int, int, str, int], ...]]
        ] = {}
        legacy_summary: dict[UUID, tuple[float, tuple[tuple[str, int, int], ...]]] = {}
        for note_id, resolved_items in resolved.items():
            resolved_items.sort(key=lambda item: (item[1], item[0]))
            # The browser compares this average to label values (9.0/5.0/2.0),
            # so average the ordering value, not the 1-3 tier.
            summary[note_id] = (
                sum(item[4] for item in resolved_items)
                / (10.0 * len(resolved_items)),
                tuple(resolved_items),
            )
        for note_id, legacy_group in legacy.items():
            legacy_group.sort(key=lambda item: (item[1], item[0]))
            legacy_summary[note_id] = (
                sum(item[2] for item in legacy_group) / len(legacy_group),
                tuple(legacy_group),
            )

        review_stats = self._review_stats(
            user_id,
            [card.card_id for card in card_rows],
        )
        postponed_counts = self._postponed_counts(
            user_id,
            [card.card_id for card in card_rows],
        )
        rows: list[dict[str, Any]] = []
        for card in card_rows:
            note = note_rows.get(card.note_id)
            if note is None:
                continue
            tag_names = tag_map.get(card.note_id, [])
            stats = review_stats.get(card.card_id)
            importance_avg, importance_items = summary.get(
                card.note_id,
                (IMPORTANCE_DEFAULT_AVG, ()),
            )
            legacy_priority_avg, legacy_items = legacy_summary.get(
                card.note_id,
                (3.0, ()),
            )
            own_tier, own_source = own.get(
                card.card_id,
                (IMPORTANCE_DEFAULT_TIER, "default"),
            )
            retention = (
                card.retention_override
                if card.retention_override is not None
                else note.deck_retention_override
                if note.deck_retention_override is not None
                else float(card.desired_retention)
            )
            interval_days = (
                None
                if card.last_review is None
                else max(
                    0.0,
                    (card.due - card.last_review).total_seconds() / 86400.0,
                )
            )
            rows.append(
                {
                    "user_id": user_id,
                    "card_id": card.card_id,
                    "card_definition_id": card.card_definition_id,
                    "note_id": card.note_id,
                    "note_type_id": note.note_type_id,
                    "deck_id": note.deck_id,
                    "template_key": str(card.template_key),
                    "template_name": str(card.template_name),
                    "template_name_fold": str(card.template_name).casefold(),
                    "definition_ordinal": int(card.definition_ordinal),
                    "fields": fields_values(note.fields),
                    "tags": tag_names,
                    "search_text_raw": note.search_text_raw,
                    "search_text_fold": note.search_text_fold,
                    "has_searchable_fields": note.has_searchable_fields,
                    "sort_text": note.sort_text,
                    "answer_text": note.answer_text,
                    "tags_text": note.tags_text,
                    "sort_prefix": note.sort_text[:200],
                    "answer_prefix": note.answer_text[:200],
                    "tags_prefix": note.tags_text[:200],
                    "state": int(card.state),
                    "due": card.due,
                    "reps": int(card.reps),
                    "lapses": int(card.lapses),
                    "stability": card.stability,
                    "difficulty": card.difficulty,
                    "last_review": card.last_review,
                    "note_type_name": str(note.note_type_name or ""),
                    "note_type_name_fold": str(
                        note.note_type_name or ""
                    ).casefold(),
                    "retention": retention,
                    "interval_days": interval_days,
                    "first_review": (
                        None if stats is None else stats.first_review
                    ),
                    "first_review_day": (
                        None if stats is None else stats.first_review_day
                    ),
                    "last_review_day": (
                        (
                            None
                            if card.last_review is None
                            else card.last_review.date()
                        )
                        if stats is None
                        else stats.last_review_day
                    ),
                    "review_count": 0 if stats is None else int(stats.review_count),
                    "duration_total_ms": (
                        0 if stats is None else int(stats.duration_total_ms)
                    ),
                    "duration_count": (
                        0 if stats is None else int(stats.duration_count)
                    ),
                    # New projection columns.
                    "importance_avg": float(importance_avg),
                    "importance_breakdown": [
                        {
                            "template_name": item[0],
                            "ordinal": item[1],
                            "tier": item[2],
                        }
                        for item in importance_items
                    ],
                    "importance_tier": int(own_tier),
                    "importance_source": own_source,
                    # Legacy columns, filtered out by ``_replace`` at head.
                    "priority_avg": float(legacy_priority_avg),
                    "priority_breakdown": [
                        {
                            "template_name": item[0],
                            "ordinal": item[1],
                            "priority": item[2],
                        }
                        for item in legacy_items
                    ],
                    "priority": (
                        3
                        if card._mapping.get("legacy_priority") is None
                        else int(card._mapping.get("legacy_priority"))
                    ),
                    "postponed_count": postponed_counts.get(card.card_id, 0),
                    "flag": int(card.flag),
                    "suspended": card.suspended_card_id is not None,
                    "burial_until": (
                        None
                        if card.burial_until is None
                        else str(card.burial_until)
                    ),
                    "created_at": note.created_at,
                    "updated_at": note.updated_at,
                }
            )
        return rows

    def _caps(self) -> dict[str, Any]:
        """Columns/tables that exist in the schema being written.

        Old migrations rebuild the projection while the database still has the
        legacy priority schema, so the shared rebuild path must not reference
        columns or tables added later.
        """
        if self._capabilities is None:
            inspector = self._inspector()
            tables = set(inspector.get_table_names())
            note_columns = {
                column["name"] for column in inspector.get_columns("notes")
            }
            deck_columns = {
                column["name"] for column in inspector.get_columns("decks")
            }
            self._capabilities = {
                "notes_importance": "importance" in note_columns,
                "decks_default_importance": (
                    "default_importance_tier" in deck_columns
                ),
                "card_importance": "card_importance" in tables,
                "card_priorities": "card_priorities" in tables,
            }
        return self._capabilities

    def _importance_values(self, user_id: UUID) -> dict[int, int]:
        """The user's tier values in tenths, keyed by stored tier.

        The projection stores tiers; the average column stores the ordering
        *value* the UI displays. Guarded because old migrations rebuild the
        index before ``importance_labels`` exists.
        """
        if not self._has_table("importance_labels"):
            return {}
        rows = self._session.execute(
            select(
                importance_labels.c.tier,
                importance_labels.c.value_tenths,
            ).where(importance_labels.c.user_id == user_id)
        ).all()
        return {int(tier): int(value) for tier, value in rows}

    def _deck_map(self, user_id: UUID) -> dict[UUID, tuple[UUID | None, int | None]]:
        result: dict[UUID, tuple[UUID | None, int | None]] = {}
        if self._caps()["decks_default_importance"]:
            rows = self._session.execute(
                select(
                    decks.c.deck_id,
                    decks.c.parent_deck_id,
                    decks.c.default_importance_tier,
                ).where(decks.c.user_id == user_id)
            ).all()
            for row in rows:
                result[row[0]] = (
                    row[1],
                    None if row[2] is None else int(row[2]),
                )
            return result
        legacy_rows = self._session.execute(
            select(
                decks.c.deck_id,
                decks.c.parent_deck_id,
            ).where(decks.c.user_id == user_id)
        ).all()
        for legacy_row in legacy_rows:
            result[legacy_row[0]] = (legacy_row[1], None)
        return result

    @staticmethod
    def _deck_default_chain(
        deck_id: UUID,
        deck_map: Mapping[UUID, tuple[UUID | None, int | None]],
    ) -> tuple[int | None, ...]:
        chain: list[int | None] = []
        current: UUID | None = deck_id
        seen: set[UUID] = set()
        while current is not None and current not in seen and len(chain) < 100:
            seen.add(current)
            parent, default = deck_map.get(current, (None, None))
            chain.append(default)
            current = parent
        return tuple(chain)

    # -- maintenance ------------------------------------------------------

    def _inspector(self) -> Any:
        # Use the Session's live connection so SQLite does not open a second
        # connection and block on its own write transaction.
        connection = getattr(self._session, "connection", None)
        if callable(connection):
            return inspect(connection())
        return inspect(self._session)

    def _has_table(self, name: str) -> bool:
        if name == "card_schedule_changes":
            if self._has_schedule_changes is None:
                self._has_schedule_changes = bool(
                    self._inspector().has_table(name)
                )
            return self._has_schedule_changes
        return bool(self._inspector().has_table(name))

    def _browser_columns(self) -> set[str]:
        if self._columns is None:
            self._columns = {
                column["name"]
                for column in self._inspector().get_columns("browser_cards")
            }
        return self._columns

    def _filtered_rows(
        self,
        rows: Sequence[Mapping[str, Any]],
    ) -> list[dict[str, Any]]:
        # Migrations rebuild the index against older schema revisions; only
        # write columns that exist in that revision.
        columns = self._browser_columns()
        return [
            {key: value for key, value in row.items() if key in columns}
            for row in rows
        ]

    def _replace(
        self,
        user_id: UUID,
        note_ids: Collection[UUID],
        rows: Sequence[Mapping[str, Any]],
    ) -> None:
        if note_ids:
            self._session.execute(
                delete(browser_cards).where(
                    browser_cards.c.user_id == user_id,
                    browser_cards.c.note_id.in_(list(note_ids)),
                )
            )
        if rows:
            self._session.execute(insert(browser_cards), self._filtered_rows(rows))

    def sync_note(self, user_id: UUID, note_id: UUID) -> None:
        self._replace(user_id, (note_id,), self._rows(user_id, (note_id,)))

    def sync_notes(
        self,
        user_id: UUID,
        note_ids: Collection[UUID],
    ) -> None:
        """Rebuild many notes together.

        `_rows` and `_replace` already batch by note-id list, so one pass per
        chunk replaces N per-note rebuilds with a constant number of statements.
        """
        ids = sorted(note_ids, key=str)
        for start in range(0, len(ids), _CHUNK):
            chunk = ids[start : start + _CHUNK]
            self._replace(user_id, chunk, self._rows(user_id, chunk))

    def sync_importance(
        self,
        user_id: UUID,
        *,
        card_id: UUID | None = None,
        note_id: UUID | None = None,
    ) -> None:
        """Refresh the projection after an explicit card or note tier change."""
        if card_id is not None:
            self.sync_card(user_id, card_id)
        elif note_id is not None:
            self.sync_note(user_id, note_id)

    def sync_deck_defaults(self, user_id: UUID, deck_id: UUID) -> None:
        """Refresh every note in a deck subtree after its default tier changes.

        A deck default only affects notes that fall through to it, but a move
        can change the nearest ancestor for the whole subtree. Rebuilding the
        subtree is targeted and safe; descendants with their own default are
        unaffected by the resolution but simply rebuilt.
        """
        deck_ids = self._deck_subtree(user_id, deck_id)
        if not deck_ids:
            return
        last: UUID | None = None
        while True:
            query = select(notes.c.note_id).where(
                notes.c.user_id == user_id,
                notes.c.deck_id.in_(list(deck_ids)),
                notes.c.deleted_at.is_(None),
            )
            if last is not None:
                query = query.where(notes.c.note_id > last)
            note_ids = list(
                self._session.execute(
                    query.order_by(notes.c.note_id).limit(_CHUNK)
                ).scalars()
            )
            if not note_ids:
                return
            self._replace(user_id, note_ids, self._rows(user_id, note_ids))
            last = note_ids[-1]

    def _deck_subtree(self, user_id: UUID, deck_id: UUID) -> set[UUID]:
        rows = self._session.execute(
            select(decks.c.deck_id, decks.c.parent_deck_id).where(
                decks.c.user_id == user_id,
                decks.c.deleted_at.is_(None),
            )
        ).all()
        children: dict[UUID | None, list[UUID]] = {}
        for child_id, parent_id in rows:
            children.setdefault(parent_id, []).append(child_id)
        found: set[UUID] = set()
        pending = [deck_id]
        while pending:
            current = pending.pop()
            if current in found:
                continue
            found.add(current)
            pending.extend(children.get(current, ()))
        return found

    def sync_card(self, user_id: UUID, card_id: UUID) -> None:
        note_id = self._session.execute(
            select(card_definitions.c.note_id).where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id == card_id,
                card_definitions.c.deleted_at.is_(None),
            )
        ).scalar_one_or_none()
        if note_id is None:
            self._session.execute(
                delete(browser_cards).where(
                    browser_cards.c.user_id == user_id,
                    browser_cards.c.card_id == card_id,
                )
            )
            return
        self.sync_note(user_id, note_id)

    def sync_card_scheduling(
        self,
        user_id: UUID,
        card_id: UUID,
        *,
        state: int,
        due: datetime,
        reps: int,
        lapses: int,
        stability: float | None,
        difficulty: float | None,
        last_review: datetime | None,
    ) -> None:
        """Update only the scheduling columns a review can change.

        Reviews are the hottest write path, and a full note rebuild rewrites
        every row of the note for a change that only touches this card's
        FSRS state. Retention, priority, tags, and note text cannot change
        here, so those columns are left untouched.

        Falls back to a full sync when the projection row is missing (legacy
        libraries), keeping the invariant that a saved card is always indexed.
        """
        interval_days = (
            None
            if last_review is None
            else max(0.0, (due - last_review).total_seconds() / 86400.0)
        )
        result = self._session.execute(
            update(browser_cards)
            .where(
                browser_cards.c.user_id == user_id,
                browser_cards.c.card_id == card_id,
            )
            .values(
                state=int(state),
                due=due,
                reps=int(reps),
                lapses=int(lapses),
                stability=stability,
                difficulty=difficulty,
                last_review=last_review,
                interval_days=interval_days,
            )
        )
        if cast("CursorResult[Any]", result).rowcount == 0:
            self.sync_card(user_id, card_id)

    def sync_review_stats(self, user_id: UUID, card_id: UUID) -> None:
        """Refresh only the review-derived columns after a log is appended.

        The review service saves the card first (a full note rebuild) and then
        appends the log. This targeted update avoids a second note rebuild while
        making first/last repetition and the review/duration aggregates current.
        """
        stats = self._review_stats(user_id, (card_id,)).get(card_id)
        if stats is None:
            return
        self._session.execute(
            update(browser_cards)
            .where(
                browser_cards.c.user_id == user_id,
                browser_cards.c.card_id == card_id,
            )
            .values(
                first_review=stats.first_review,
                first_review_day=stats.first_review_day,
                last_review_day=stats.last_review_day,
                review_count=int(stats.review_count),
                duration_total_ms=int(stats.duration_total_ms),
                duration_count=int(stats.duration_count),
            )
        )

    def sync_tags(self, user_id: UUID, note_id: UUID) -> None:
        names = self._tags(user_id, (note_id,)).get(note_id, [])
        tags_text = project_tags(names)
        self._session.execute(
            browser_cards.update()
            .where(
                browser_cards.c.user_id == user_id,
                browser_cards.c.note_id == note_id,
            )
            .values(
                tags=names,
                tags_text=tags_text,
                tags_prefix=tags_text[:200],
            )
        )

    def delete_note(self, user_id: UUID, note_id: UUID) -> None:
        self._session.execute(
            delete(browser_cards).where(
                browser_cards.c.user_id == user_id,
                browser_cards.c.note_id == note_id,
            )
        )

    def rebuild_user(self, user_id: UUID) -> None:
        self._session.execute(
            delete(browser_cards).where(browser_cards.c.user_id == user_id)
        )
        last: UUID | None = None
        while True:
            query = select(notes.c.note_id).where(
                notes.c.user_id == user_id,
                notes.c.deleted_at.is_(None),
            )
            if last is not None:
                query = query.where(notes.c.note_id > last)
            note_ids = list(
                self._session.execute(
                    query.order_by(notes.c.note_id).limit(_CHUNK)
                ).scalars()
            )
            if not note_ids:
                return
            rows = self._rows(user_id, note_ids)
            if rows:
                self._session.execute(
                    insert(browser_cards),
                    self._filtered_rows(rows),
                )
            last = note_ids[-1]

    def rebuild_note_type(self, user_id: UUID, note_type_id: UUID) -> None:
        self._specs.pop(note_type_id, None)
        last: UUID | None = None
        while True:
            query = select(notes.c.note_id).where(
                notes.c.user_id == user_id,
                notes.c.note_type_id == note_type_id,
                notes.c.deleted_at.is_(None),
            )
            if last is not None:
                query = query.where(notes.c.note_id > last)
            note_ids = list(
                self._session.execute(
                    query.order_by(notes.c.note_id).limit(_CHUNK)
                ).scalars()
            )
            if not note_ids:
                return
            self._replace(user_id, note_ids, self._rows(user_id, note_ids))
            last = note_ids[-1]


_DIRTY_KEY = "fsrs_cards.browser_index_dirty"


def _dirty_state(session: Session) -> dict[str, dict[UUID, set[UUID]]]:
    state = session.info.get(_DIRTY_KEY)
    if state is None:
        state = {"notes": {}, "cards": {}}
        session.info[_DIRTY_KEY] = state
    return state


def mark_note_dirty(session: Session, user_id: UUID, note_id: UUID) -> None:
    """Queue a note projection rebuild for the owning unit of work."""
    _dirty_state(session)["notes"].setdefault(user_id, set()).add(note_id)


def mark_card_dirty(session: Session, user_id: UUID, card_id: UUID) -> None:
    """Queue a card change; its note is resolved once at commit."""
    _dirty_state(session)["cards"].setdefault(user_id, set()).add(card_id)


def mark_importance_dirty(
    session: Session,
    user_id: UUID,
    *,
    card_id: UUID | None = None,
    note_id: UUID | None = None,
) -> None:
    """Queue the projection refresh for a card or note importance change."""
    if card_id is not None:
        mark_card_dirty(session, user_id, card_id)
    if note_id is not None:
        mark_note_dirty(session, user_id, note_id)


def discard_browser_index_changes(session: Session) -> None:
    session.info.pop(_DIRTY_KEY, None)


def flush_browser_index(session: Session) -> None:
    """Rebuild each dirty note exactly once, before the transaction commits.

    Every write used to rebuild its note immediately: creating a note with k
    cards paid 2k+1 full rebuilds, and a bulk action paid one per card. Writes
    now record the affected note (or card, resolved here) and the owning unit of
    work flushes the set once. The projection is derived and only read by other
    transactions, so the deferred window is not observable through the API.
    """
    state = session.info.pop(_DIRTY_KEY, None)
    if not state:
        return
    notes: dict[UUID, set[UUID]] = state["notes"]
    cards: dict[UUID, set[UUID]] = state["cards"]
    for user_id, card_ids in cards.items():
        if not card_ids:
            continue
        wanted = list(card_ids)
        rows = session.execute(
            select(
                card_definitions.c.fsrs_card_id,
                card_definitions.c.note_id,
            ).where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id.in_(wanted),
                card_definitions.c.deleted_at.is_(None),
            )
        ).all()
        resolved = {card_id: note_id for card_id, note_id in rows}
        missing = [card_id for card_id in wanted if card_id not in resolved]
        if missing:
            session.execute(
                delete(browser_cards).where(
                    browser_cards.c.user_id == user_id,
                    browser_cards.c.card_id.in_(missing),
                )
            )
        notes.setdefault(user_id, set()).update(resolved.values())
    index = SqlBrowserIndexRepository(session)
    for user_id, note_ids in notes.items():
        index.sync_notes(user_id, note_ids)
