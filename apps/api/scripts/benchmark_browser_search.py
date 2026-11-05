"""Benchmark the card-browser search path against a synthetic library.

The library is built in a temporary directory through the real Alembic schema,
then seeded with notes, cards, tags, and decks. The script calls the service
directly (no HTTP) so the numbers measure the database and search path:

    uv run python scripts/benchmark_browser_search.py --cards 30000
    uv run python scripts/benchmark_browser_search.py --cards 100000 --queries 40

Output is one JSON object per line (indexed, then one per query, then counts).
Timing is a recorded benchmark, not a pass/fail gate.
"""

from __future__ import annotations

import argparse
import json
import statistics
import tempfile
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

from alembic import command
from alembic.config import Config
from fsrs_core.kernel.ids import UserId
from sqlalchemy import create_engine, insert, select, text
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)
from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
    card_templates,
    decks,
    note_tags,
    note_type_fields,
    note_types,
    notes,
    tags,
)
from fsrs_cards_api.infrastructure.content.repositories import (
    SqlBrowserRepository,
    SqlDeckRepository,
    SqlNoteRepository,
    SqlNoteTypeRepository,
    SqlTagRepository,
)
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from fsrs_cards_api.infrastructure.identity.users import users
from fsrs_cards_api.modules.content.service import ContentService

API_ROOT = Path(__file__).resolve().parents[1]
FIXED_NOW = datetime(2026, 11, 5, 12, 0, tzinfo=UTC)
QUERIES = [
    "",
    "casa",
    "casa 12345",
    "front:casa",
    "back:house",
    "deck:Spanish",
    "deck:Spanish::Verbs",
    "note:basic",
    "tag:unit001",
    "tag:unit0",
    "is:new",
    "is:review",
    "is:due",
    "is:young",
    "is:marked",
    "flag:0",
    "added:7",
    "edited:30",
    "rated:30",
    "due:3",
    "prop:lapses>=2",
    "prop:stability>=21",
    "prop:difficulty<5",
    "prop:priority>=4",
    "casa or house",
    "-casa",
    "casa*",
    "ca_a",
    "(casa or house) -tag:unit099",
]


class _FixedClock:
    def now_utc(self) -> datetime:
        return FIXED_NOW


def _upgrade(url: str) -> None:
    config = Config(str(API_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(API_ROOT / "migrations"))
    config.set_main_option("sqlalchemy.url", url)
    command.upgrade(config, "head")


def _seed(session_factory: sessionmaker[Session], count: int) -> tuple[UserId, UUID]:
    user_id = UserId(uuid4())
    now = FIXED_NOW
    with session_factory() as session:
        session.execute(
            insert(users).values(
                user_id=user_id,
                display_name="Benchmark",
                is_local=True,
                is_active=True,
                created_at=now,
                updated_at=now,
            )
        )
        session.commit()

    service = ContentService(
        SqlContentUnitOfWorkFactory(session_factory),
        _FixedClock(),
    )
    service.ensure_defaults(user_id)
    preset_id = service.default_preset_id(user_id)

    with session_factory() as session:
        note_type = session.execute(
            select(note_types.c.note_type_id, note_types.c.key).where(note_types.c.key == "basic")
        ).one()
        note_type_id = note_type.note_type_id
        template_id = session.execute(
            select(card_templates.c.template_id).where(
                card_templates.c.note_type_id == note_type_id,
                card_templates.c.key == "basic_forward",
            )
        ).scalar_one()
        field_names = list(
            session.execute(
                select(note_type_fields.c.name)
                .where(note_type_fields.c.note_type_id == note_type_id)
                .order_by(note_type_fields.c.ordinal)
            ).scalars()
        )
        root_deck_id = (
            session.execute(select(decks.c.deck_id).where(decks.c.user_id == user_id))
            .scalars()
            .first()
        )
        if root_deck_id is None:
            raise SystemExit("ensure_defaults did not create a deck")
        child_deck_id = uuid4()
        session.execute(
            insert(decks).values(
                deck_id=child_deck_id,
                user_id=user_id,
                parent_deck_id=root_deck_id,
                name="Verbs",
                preset_id=preset_id,
                retention_override=None,
                position=1,
                deleted_at=None,
                created_at=now,
                updated_at=now,
                priority_weight=50,
            )
        )
        tag_ids = []
        for index in range(100):
            tag_id = uuid4()
            tag_ids.append(tag_id)
            session.execute(
                insert(tags).values(
                    tag_id=tag_id,
                    user_id=user_id,
                    name=f"unit{index:03d}",
                    created_at=now,
                )
            )
        session.commit()

    front, back = field_names[0], field_names[1]
    batch = 2_000
    for start in range(0, count, batch):
        note_rows: list[dict[str, object]] = []
        card_rows: list[dict[str, object]] = []
        definition_rows: list[dict[str, object]] = []
        tag_rows: list[dict[str, object]] = []
        for index in range(start, min(start + batch, count)):
            note_id = uuid4()
            card_id = uuid4()
            fields = {
                front: f"casa {index} palabra espanola de ejemplo numero {index}",
                back: f"house {index} example sentence with several words {index}",
            }
            created = now - timedelta(days=index % 400)
            updated = now - timedelta(days=index % 100)
            due = now + timedelta(days=(index % 40) - 15)
            last_review = now - timedelta(days=index % 250)
            note_rows.append(
                {
                    "note_id": note_id,
                    "user_id": user_id,
                    "note_type_id": note_type_id,
                    "deck_id": child_deck_id if index % 2 else root_deck_id,
                    "fields": {"schema_version": 1, "values": fields},
                    "deleted_at": None,
                    "created_at": created,
                    "updated_at": updated,
                    "guid": note_id.hex,
                    "content_hash": note_id.hex,
                    "revision": 1,
                }
            )
            card_rows.append(
                {
                    "card_id": card_id,
                    "user_id": user_id,
                    "preset_id": preset_id,
                    "state": 2 if index % 3 else 0,
                    "step": None,
                    "stability": float(1 + (index % 60)),
                    "difficulty": float(1 + (index % 9)),
                    "due": due,
                    "last_review": last_review,
                    "created_at": created,
                    "updated_at": updated,
                    "reps": index % 20,
                    "lapses": index % 5,
                    "retention_override": None,
                    "version": 1,
                }
            )
            definition_rows.append(
                {
                    "card_definition_id": uuid4(),
                    "user_id": user_id,
                    "note_id": note_id,
                    "template_id": template_id,
                    "fsrs_card_id": card_id,
                    "ordinal": 0,
                    "deleted_at": None,
                    "created_at": created,
                    "updated_at": updated,
                }
            )
            tag_rows.append(
                {
                    "user_id": user_id,
                    "note_id": note_id,
                    "tag_id": tag_ids[index % 100],
                }
            )
            tag_rows.append(
                {
                    "user_id": user_id,
                    "note_id": note_id,
                    "tag_id": tag_ids[(index * 7 + 1) % 100],
                }
            )
        with session_factory() as session:
            session.execute(insert(notes), note_rows)
            session.execute(insert(cards), card_rows)
            session.execute(insert(card_definitions), definition_rows)
            session.execute(insert(note_tags), tag_rows)
            session.commit()
    return user_id, root_deck_id


def _percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    index = min(len(ordered) - 1, int(len(ordered) * fraction))
    return ordered[index]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cards", type=int, default=30_000)
    parser.add_argument("--queries", type=int, default=len(QUERIES))
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--keep", action="store_true")
    args = parser.parse_args()
    if args.cards < 1 or args.queries < 1 or args.repeats < 1:
        parser.error("cards, queries, and repeats must be positive")

    directory = Path(tempfile.mkdtemp(prefix="fsrs-browser-bench-"))
    library = directory / "library.sqlite"
    url = f"sqlite+pysqlite:///{library.as_posix()}"
    _upgrade(url)
    engine = create_engine(url)
    session_factory = sessionmaker(bind=engine, expire_on_commit=False)

    started = time.perf_counter()
    user_id, _deck_id = _seed(session_factory, args.cards)
    with session_factory() as session:
        SqlNoteRepository(session).rebuild_search_index(user_id)
        SqlDeckRepository(session).rebuild_paths(user_id)
        SqlTagRepository(session).rebuild_name_folds(user_id)
        SqlNoteTypeRepository(session).rebuild_template_name_folds(user_id)
        SqlBrowserIndexRepository(session).rebuild_user(user_id)
        session.execute(text("ANALYZE"))
        session.commit()
    index_seconds = time.perf_counter() - started
    print(
        json.dumps(
            {
                "event": "seeded",
                "cards": args.cards,
                "seconds": round(index_seconds, 1),
                "library_mb": round(library.stat().st_size / 1_000_000, 1),
            }
        ),
        flush=True,
    )

    service = ContentService(
        SqlContentUnitOfWorkFactory(session_factory),
        _FixedClock(),
    )
    queries = QUERIES[: args.queries]
    service.browse_cards(user_id, query="warmup", limit=100)
    for query in queries:
        durations: list[float] = []
        total = 0
        for _ in range(args.repeats):
            started = time.perf_counter()
            page = service.browse_cards(user_id, query=query, limit=100)
            durations.append((time.perf_counter() - started) * 1_000)
            total = page.total
        print(
            json.dumps(
                {
                    "event": "browse",
                    "query": query,
                    "total": total,
                    "p50_ms": round(statistics.median(durations), 1),
                    "p95_ms": round(_percentile(durations, 0.95), 1),
                    "max_ms": round(max(durations), 1),
                }
            ),
            flush=True,
        )

    count_durations: list[float] = []
    for _ in range(args.repeats):
        started = time.perf_counter()
        service.browse_counts(user_id)
        count_durations.append((time.perf_counter() - started) * 1_000)
    print(
        json.dumps(
            {
                "event": "counts",
                "p50_ms": round(statistics.median(count_durations), 1),
                "p95_ms": round(_percentile(count_durations, 0.95), 1),
                "max_ms": round(max(count_durations), 1),
            }
        ),
        flush=True,
    )

    with session_factory() as session:
        started = time.perf_counter()
        records = SqlBrowserRepository(session).list_for_user(user_id)
        elapsed = (time.perf_counter() - started) * 1_000
    print(
        json.dumps(
            {
                "event": "list_for_user",
                "records": len(records),
                "ms": round(elapsed, 1),
            }
        ),
        flush=True,
    )

    engine.dispose()
    if args.keep:
        print(json.dumps({"event": "kept", "library": str(library)}), flush=True)
    else:
        import shutil

        shutil.rmtree(directory, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
