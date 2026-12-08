"""Migration 0063: unique card bindings only while they are active."""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid4

from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import insert, select

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.content.models import card_definitions
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from tests.support import alembic_config, sqlite_url, upgrade

PREVIOUS = "0062_statistics_rule_version"
INDEX_NAME = "uq_card_definitions_user_id_note_id_template_id_ordinal"


def _seed_converted_note(tmp_path: Path) -> tuple[str, UUID]:
    """Leave an active and a soft-deleted binding for the same card type.

    A two-card note gives a Forward and a Reverse binding. A legacy row with
    the Reverse template/ordinal and its own card is inserted soft-deleted, so
    that key has both a deleted and an active row.
    """
    url = sqlite_url(tmp_path / "library.sqlite")
    upgrade(url)
    context = create_app_context(database_url=url, environment="test")
    try:
        client = TestClient(create_app(context))
        deck = client.get("/v1/decks").json()[0]
        note = client.post(
            "/v1/notes",
            json={
                "note_type": "basic_reversed",
                "deck_id": deck["deck_id"],
                "fields": {"front": "hola", "back": "hello"},
                "importance_tier": "a",
            },
        ).json()
        note_id = UUID(note["note_id"])
        reverse_id = UUID(note["cards"][1]["card_id"])
        with context.session_factory() as session:
            card = dict(
                session.execute(
                    select(cards).where(cards.c.card_id == reverse_id)
                ).mappings().one()
            )
            definition = dict(
                session.execute(
                    select(card_definitions).where(
                        card_definitions.c.fsrs_card_id == reverse_id
                    )
                ).mappings().one()
            )
            now = datetime.now(UTC)
            legacy_card_id = uuid4()
            card["card_id"] = legacy_card_id
            session.execute(insert(cards).values(**card))
            session.execute(
                insert(card_definitions).values(
                    card_definition_id=uuid4(),
                    user_id=definition["user_id"],
                    note_id=definition["note_id"],
                    template_id=definition["template_id"],
                    fsrs_card_id=legacy_card_id,
                    ordinal=definition["ordinal"],
                    deleted_at=now,
                    deleted_reason="system",
                    deletion_batch_id=None,
                    created_at=definition["created_at"],
                    updated_at=now,
                )
            )
            session.commit()
    finally:
        context.dispose()
    return url, note_id


def test_active_binding_index_round_trips(tmp_path: Path) -> None:
    url, note_id = _seed_converted_note(tmp_path)
    database = tmp_path / "library.sqlite"
    config = alembic_config(url)

    with sqlite3.connect(database) as connection:
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 65
        index_sql = connection.execute(
            "select sql from sqlite_master where type = 'index' and name = ?",
            (INDEX_NAME,),
        ).fetchone()
        assert index_sql is not None
        assert "WHERE deleted_at IS NULL" in index_sql[0]
        # The forward binding is active. The reverse template has its active
        # row plus the legacy soft-deleted one.
        assert sorted(
            connection.execute(
                "select count(*), sum(deleted_at is null) from card_definitions "
                "where note_id = ? group by template_id, ordinal",
                (note_id.hex,),
            ).fetchall()
        ) == [(1, 1), (2, 1)]

    command.downgrade(config, PREVIOUS)
    with sqlite3.connect(database) as connection:
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 60
        assert connection.execute(
            "select sql from sqlite_master where type = 'index' and name = ?",
            (INDEX_NAME,),
        ).fetchone() is None
        table_sql = connection.execute(
            "select sql from sqlite_master where type = 'table' "
            "and name = 'card_definitions'"
        ).fetchone()[0]
        assert INDEX_NAME in table_sql
        # The downgrade keeps one binding per key (the active one).
        assert sorted(
            connection.execute(
                "select count(*), sum(deleted_at is null) from card_definitions "
                "where note_id = ? group by template_id, ordinal",
                (note_id.hex,),
            ).fetchall()
        ) == [(1, 1), (1, 1)]

    command.upgrade(config, "head")
    with sqlite3.connect(database) as connection:
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 65
        assert connection.execute(
            "select count(*) from card_definitions "
            "where note_id = ? and deleted_at is null",
            (note_id.hex,),
        ).fetchone()[0] == 2
