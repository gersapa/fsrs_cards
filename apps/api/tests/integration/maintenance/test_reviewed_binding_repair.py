"""The legacy reviewed-binding repair restores scheduling without card writes."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import func, insert, select, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import (
    browser_cards,
    card_definitions,
    card_suspensions,
    card_templates,
)
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.mappers import card_from_row
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.modules.content.deletion import SYSTEM
from fsrs_cards_api.modules.maintenance.reviewed_binding_repair import (
    CardState,
    apply,
    discover,
    verify,
)


def _create_reviewed_reverse(
    client: TestClient,
) -> tuple[UUID, UUID]:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic_reversed",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    )
    assert created.status_code == 201, created.text
    note_id = UUID(created.json()["note_id"])
    card_id = UUID(created.json()["cards"][1]["card_id"])
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201, started.text
    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": started.json()["session"]["session_id"],
            "card_id": str(card_id),
            "rating": 3,
            "review_log_id": str(uuid4()),
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    return note_id, card_id


def _damage_note(
    context: AppContext,
    *,
    note_id: UUID,
    card_id: UUID,
) -> tuple[UUID, UUID, UUID]:
    """Reproduce the old conversion shape for one reviewed card.

    The reviewed binding is soft-deleted as ``system`` and a fresh NEW card
    plus active binding is created on a new template with the same name.
    Returns (old definition id, fresh definition id, fresh card id).
    """
    with context.session_factory() as session:
        old_definition = dict(
            session.execute(
                select(card_definitions).where(
                    card_definitions.c.fsrs_card_id == card_id
                )
            ).mappings().one()
        )
        old_card = dict(
            session.execute(
                select(cards).where(cards.c.card_id == card_id)
            ).mappings().one()
        )
        template = dict(
            session.execute(
                select(card_templates).where(
                    card_templates.c.template_id
                    == old_definition["template_id"]
                )
            ).mappings().one()
        )
        max_ordinal = session.execute(
            select(card_templates.c.ordinal)
            .where(
                card_templates.c.note_type_id == template["note_type_id"]
            )
            .order_by(card_templates.c.ordinal.desc())
        ).scalars().first()
        assert max_ordinal is not None
        fresh_template_id = uuid4()
        session.execute(
            insert(card_templates).values(
                template_id=fresh_template_id,
                note_type_id=template["note_type_id"],
                key="reverse_copy",
                name=template["name"],
                name_fold=template["name_fold"],
                ordinal=max_ordinal + 1,
                render=template["render"],
            )
        )
        now = datetime.now(UTC)
        fresh_card_id = uuid4()
        session.execute(
            insert(cards).values(
                card_id=fresh_card_id,
                user_id=old_card["user_id"],
                preset_id=old_card["preset_id"],
                state=0,
                step=0,
                stability=None,
                difficulty=None,
                due=now,
                last_review=None,
                created_at=now,
                updated_at=now,
                reps=0,
                lapses=0,
                retention_override=None,
                version=0,
            )
        )
        session.execute(
            update(card_definitions)
            .where(
                card_definitions.c.card_definition_id
                == old_definition["card_definition_id"]
            )
            .values(
                deleted_at=now,
                deleted_reason=SYSTEM,
                deletion_batch_id=None,
                updated_at=now,
            )
        )
        fresh_definition_id = uuid4()
        session.execute(
            insert(card_definitions).values(
                card_definition_id=fresh_definition_id,
                user_id=old_definition["user_id"],
                note_id=old_definition["note_id"],
                template_id=fresh_template_id,
                fsrs_card_id=fresh_card_id,
                ordinal=old_definition["ordinal"],
                deleted_at=None,
                deleted_reason=None,
                deletion_batch_id=None,
                created_at=now,
                updated_at=now,
            )
        )
        session.commit()
        return (
            UUID(str(old_definition["card_definition_id"])),
            fresh_definition_id,
            fresh_card_id,
        )


def test_repair_restores_the_reviewed_binding(
    client: TestClient,
    context: AppContext,
) -> None:
    note_id, card_id = _create_reviewed_reverse(client)
    old_definition_id, fresh_definition_id, fresh_card_id = _damage_note(
        context, note_id=note_id, card_id=card_id
    )

    with context.session_factory() as session:
        user_id = session.execute(
            select(card_definitions.c.user_id).where(
                card_definitions.c.card_definition_id == old_definition_id
            )
        ).scalar_one()
        card_before = CardState.from_card(
            card_from_row(
                session.execute(
                    select(cards).where(cards.c.card_id == card_id)
                ).mappings().one()
            )
        )
        log_count = session.execute(
            select(func.count())
            .select_from(review_logs)
            .where(review_logs.c.card_id == card_id)
        ).scalar_one()
        report = discover(session, user_id=user_id)

    assert len(report.pairs) == 1
    pair = report.pairs[0]
    assert pair.template_name == "Reverse"
    assert pair.old.id == old_definition_id
    assert pair.fresh.id == fresh_definition_id
    assert pair.card == card_before
    assert pair.review_count == log_count >= 1

    # A dry run writes nothing.
    with context.session_factory() as session:
        still_deleted = session.execute(
            select(card_definitions.c.deleted_at).where(
                card_definitions.c.card_definition_id == old_definition_id
            )
        ).scalar_one()
        assert still_deleted is not None

    content_factory = SqlContentUnitOfWorkFactory(context.session_factory)
    with content_factory() as uow:
        result = apply(uow, report.pairs, now=datetime.now(UTC))
        verify(uow, result.applied)
        uow.commit()
    assert len(result.applied) == 1

    with context.session_factory() as session:
        old_definition = session.execute(
            select(card_definitions).where(
                card_definitions.c.card_definition_id == old_definition_id
            )
        ).mappings().one()
        fresh_definition = session.execute(
            select(card_definitions).where(
                card_definitions.c.card_definition_id == fresh_definition_id
            )
        ).mappings().one()
        assert old_definition["deleted_at"] is None
        assert old_definition["deleted_reason"] is None
        assert old_definition["fsrs_card_id"] == card_id
        assert old_definition["template_id"] == fresh_definition["template_id"]
        assert fresh_definition["deleted_at"] is not None
        assert fresh_definition["deleted_reason"] == SYSTEM

        card_after = CardState.from_card(
            card_from_row(
                session.execute(
                    select(cards).where(cards.c.card_id == card_id)
                ).mappings().one()
            )
        )
        assert card_after == card_before
        assert (
            session.execute(
                select(func.count())
                .select_from(review_logs)
                .where(review_logs.c.card_id == card_id)
            ).scalar_one()
            == log_count
        )

        browser = {
            row.card_id: row.reps
            for row in session.execute(
                select(browser_cards.c.card_id, browser_cards.c.reps).where(
                    browser_cards.c.note_id == note_id
                )
            )
        }
        assert browser[card_id] == card_before.reps
        assert fresh_card_id not in browser

        assert discover(session, user_id=user_id).pairs == []


def test_fresh_card_with_side_rows_is_skipped(
    client: TestClient,
    context: AppContext,
) -> None:
    note_id, card_id = _create_reviewed_reverse(client)
    _, fresh_definition_id, _ = _damage_note(
        context, note_id=note_id, card_id=card_id
    )

    with context.session_factory() as session:
        user_id = session.execute(
            select(card_definitions.c.user_id).where(
                card_definitions.c.card_definition_id == fresh_definition_id
            )
        ).scalar_one()
        fresh = session.execute(
            select(card_definitions).where(
                card_definitions.c.card_definition_id == fresh_definition_id
            )
        ).mappings().one()
        session.execute(
            insert(card_suspensions).values(
                user_id=user_id,
                card_id=fresh["fsrs_card_id"],
                suspended_at=datetime.now(UTC),
                reason="manual",
                note=None,
            )
        )
        session.commit()
        report = discover(session, user_id=user_id)

    assert report.pairs == []
    assert [skip.reason for skip in report.skipped] == ["fresh_side_rows"]

    with context.session_factory() as session:
        report = discover(
            session, user_id=user_id, allow_fresh_side_rows=True
        )
    assert len(report.pairs) == 1
