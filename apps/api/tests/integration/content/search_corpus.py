"""Shared browser-search corpus for API and equivalence tests.

The corpus is deliberately data-only so the same queries and sorts can be run
against the Python evaluator and, from slice 2 of ADR 0076, the SQL path.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.enums import State
from sqlalchemy import select, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)
from fsrs_cards_api.infrastructure.content.models import (
    browser_cards,
    card_schedule_changes,
    note_search_fields,
    notes,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs

QUERIES = (
    "",
    "paris",
    "PARIS",
    "capital",
    "Straße",
    "STRASSE",
    "alpha",
    "alpha beta",
    "capital or science",
    "-science",
    "(capital or science) -tag:geography",
    "front:capital",
    "back:paris",
    "text:alpha",
    "field_that_does_not_exist:value",
    "deck:Default",
    "deck:Default::Spanish",
    "deck:span",
    "note:basic",
    "note:Cloze",
    "tag:geography",
    "tag:geo",
    "tag:mark*",
    "tagexact:geography",
    "tagexact:geo",
    "tagexact:geo::europe",
    "is:new",
    "is:learn",
    "is:review",
    "is:due",
    "is:suspended",
    "is:buried",
    "is:flagged",
    "is:marked",
    "is:young",
    "is:mature",
    "flag:0",
    "flag:1",
    "added:1",
    "added:7",
    "edited:1",
    "rated:7",
    "due:0",
    "due:7",
    "prop:reps>=1",
    "prop:lapses=0",
    "prop:difficulty<5",
    "prop:stability>=21",
    "prop:importance>=b",
    "prop:importance=a",
    "prop:importance>=5",
    "prop:due<=0",
    "prop:due<=0 -is:new -is:suspended -is:buried",
    "prop:due=0 -is:new -is:suspended -is:buried",
    "prop:due<0 -is:new -is:suspended -is:buried",
    "prop:retention>=0.9",
    "prop:interval>=0",
    "prop:last_review>=0",
    "prop:postpones>=0",
    "prop:last_day>=2000-01-01",
    "prop:due_day<=2099-12-31",
    "prop:added_day>=2000-01-01",
    "prop:added_day<=2099-12-31",
    "prop:added_day=2000-01-01",
    "prop:added_day>=2000-01-01 prop:added_day<=2099-12-31",
    "deckexact:Default",
    "deckexact:Default::Spanish",
    "noteexact:basic",
    "noteexact:Cloze",
    "((prop:retention>=0.85) (is:learn or is:review) "
    '(deckexact:Default) (noteexact:basic))',
    "cap*",
    "c_pital",
    'field:front "capital of france"',
)

SORTS = (
    "sort_field",
    "answer",
    "card",
    "card_type",
    "note_type",
    "deck",
    "due",
    "retention",
    "interval",
    "first_review",
    "last_review",
    "reviews",
    "postponed",
    "easyness",
    "time_average",
    "none",
    "state",
    "reps",
    "lapses",
    "difficulty",
    "stability",
    "importance",
    "flag",
    "added",
    "edited",
    "tags",
    "field:front",
    "field:text",
)


def seed_browser_corpus(client: TestClient) -> dict[str, Any]:
    """Create a varied library through the public API."""
    decks = client.get("/v1/decks").json()
    assert decks, "the bootstrap deck is required"
    deck_id = decks[0]["deck_id"]
    payloads = (
        {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Capital of France?", "back": "Paris"},
            "tags": ["Geography", "geo::europe"],
        },
        {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Straße", "back": "Street"},
            "tags": ["German"],
        },
        {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Alpha beta", "back": "Greek letters"},
            "tags": ["Science", "marker"],
        },
        {
            "note_type": "cloze",
            "deck_id": deck_id,
            "fields": {"text": "Alpha {{c1::beta}} and {{c2::gamma}}"},
            "tags": ["Science"],
        },
    )
    created = []
    for payload in payloads:
        response = client.post("/v1/notes", json=payload)
        assert response.status_code == 201, response.text
        created.append(response.json())
    rows = client.get("/v1/browser/cards", params={"limit": 500}).json()["items"]
    card_ids = [row["card_id"] for row in rows]
    assert len(card_ids) >= 4
    client.put(f"/v1/cards/{card_ids[0]}/flag", json={"flag": 2})
    client.put(f"/v1/cards/{card_ids[1]}/flag", json={"flag": 7})
    client.post(f"/v1/cards/{card_ids[2]}/suspend")
    client.post(f"/v1/cards/{card_ids[3]}/bury")
    client.put(f"/v1/notes/{created[0]['note_id']}/marked", json={"marked": True})
    return {"decks": decks, "notes": created, "card_ids": card_ids}


def seed_mixed_browser_corpus(
    client: TestClient,
    context: AppContext,
) -> dict[str, Any]:
    """A small library mixing reviewed, new, blank, and zero-count rows."""
    deck = client.get("/v1/decks").json()[0]
    deck_id = deck["deck_id"]
    payloads = {
        "reviewed_a": {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Alpha reviewed", "back": "Answer A"},
            "tags": ["mixed"],
            "importance_tier": "a",
        },
        "new_b": {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Beta new", "back": "Answer B"},
            "tags": ["mixed"],
        },
        "case_variant_h": {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "alpha reviewed", "back": "Answer H"},
            "tags": [],
        },
        "reviewed_c": {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Gamma reviewed", "back": "Answer C"},
            "tags": ["zeta", "Alpha"],
            "importance_tier": "b",
        },
        "blank_answer_d": {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Delta blank answer", "back": ""},
            "tags": [],
        },
        "cloze_e": {
            "note_type": "cloze",
            "deck_id": deck_id,
            "fields": {"text": "Epsilon {{c1::zeta}}"},
            "tags": [],
        },
        "blank_sort_f": {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Zeta blank sort", "back": "Answer F"},
            "tags": [],
        },
        "zero_interval_g": {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Eta zero interval", "back": "Answer G"},
            "tags": [],
        },
    }
    created: dict[str, dict[str, Any]] = {}
    for key, payload in payloads.items():
        response = client.post("/v1/notes", json=payload)
        assert response.status_code == 201, (key, response.text)
        created[key] = response.json()
    rows = client.get("/v1/browser/cards", params={"limit": 500}).json()["items"]
    card_by_note = {row["note_id"]: row["card_id"] for row in rows}
    card_ids = {
        key: UUID(card_by_note[note["note_id"]]) for key, note in created.items()
    }
    for key, flag in (("new_b", 4), ("blank_answer_d", 1)):
        response = client.put(f"/v1/cards/{card_ids[key]}/flag", json={"flag": flag})
        assert response.status_code == 200, response.text

    user = context.local_profile_id()
    now = context.clock.now_utc()
    with context.session_factory() as session:
        presets = dict(
            session.execute(
                select(cards.c.card_id, cards.c.preset_id).where(
                    cards.c.user_id == user
                )
            ).all()
        )

        def review_card(
            key: str,
            *,
            due: Any,
            last_review: Any,
            stability: float,
            difficulty: float,
            reps: int,
            lapses: int,
        ) -> None:
            session.execute(
                update(cards)
                .where(cards.c.user_id == user, cards.c.card_id == card_ids[key])
                .values(
                    state=State.REVIEW.value,
                    due=due,
                    last_review=last_review,
                    stability=stability,
                    difficulty=difficulty,
                    reps=reps,
                    lapses=lapses,
                    step=None,
                )
            )

        review_card(
            "reviewed_a",
            due=now + timedelta(days=10),
            last_review=now - timedelta(days=5),
            stability=10.0,
            difficulty=5.0,
            reps=5,
            lapses=1,
        )
        review_card(
            "reviewed_c",
            due=now + timedelta(days=3),
            last_review=now - timedelta(days=10),
            stability=2.0,
            difficulty=8.0,
            reps=2,
            lapses=0,
        )
        review_card(
            "zero_interval_g",
            due=now - timedelta(days=1),
            last_review=now - timedelta(days=1),
            stability=1.0,
            difficulty=2.0,
            reps=1,
            lapses=0,
        )

        def log(
            key: str,
            sequence: int,
            review_time: Any,
            state_before: int,
            duration_ms: int,
        ) -> dict[str, Any]:
            return {
                "log_id": uuid4(),
                "user_id": user,
                "card_id": card_ids[key],
                "preset_id": presets[card_ids[key]],
                "preset_version": 1,
                "sequence": sequence,
                "parameters_hash": "0" * 64,
                "rating": 3,
                "review_time": review_time,
                "study_day": review_time.date(),
                "timezone": "UTC",
                "day_start_hour": 0,
                "utc_offset_minutes": 0,
                "elapsed_study_days": 1,
                "elapsed_engine_days": 1,
                "effective_desired_retention": 0.9,
                "retention_source": "preset",
                "state_before": state_before,
                "step_before": None,
                "stability_before": 1.0,
                "difficulty_before": 5.0,
                "state_after": 2,
                "step_after": None,
                "stability_after": 1.0,
                "difficulty_after": 5.0,
                "scheduled_interval_days": 10,
                "scheduled_interval_seconds": 864000,
                "duration_ms": duration_ms,
                "created_at": review_time,
            }

        session.execute(
            review_logs.insert(),
            [
                log("reviewed_a", 1, now - timedelta(days=20), 2, 2000),
                log("reviewed_a", 2, now - timedelta(days=5), 2, 4000),
                log("reviewed_c", 1, now - timedelta(days=10), 3, 1000),
                log("zero_interval_g", 1, now - timedelta(days=1), 2, 0),
            ],
        )
        session.execute(
            card_schedule_changes.insert().values(
                event_id=uuid4(),
                user_id=user,
                card_id=card_ids["reviewed_a"],
                kind="postponed",
                old_due=now + timedelta(days=1),
                new_due=now + timedelta(days=10),
                days=9,
                created_at=now,
            )
        )
        # Required fields are normally validated; this row exercises a blank
        # sort field in both sort engines.
        session.execute(
            update(notes)
            .where(
                notes.c.user_id == user,
                notes.c.note_id == UUID(created["blank_sort_f"]["note_id"]),
            )
            .values(
                fields={
                    "schema_version": 1,
                    "values": {"front": "", "back": "Answer F"},
                },
                sort_text="",
                answer_text="Answer F",
                updated_at=now,
            )
        )
        session.execute(
            update(note_search_fields)
            .where(
                note_search_fields.c.user_id == user,
                note_search_fields.c.note_id
                == UUID(created["blank_sort_f"]["note_id"]),
                note_search_fields.c.field_name == "front",
            )
            .values(field_text="", field_fold="")
        )
        session.commit()

    with context.session_factory() as session:
        SqlBrowserIndexRepository(session).rebuild_user(user)
        # Two odd millisecond averages that truncate to the same integer. The
        # Python oracle keeps 0.999 and 0.9995 seconds distinct, so the SQL
        # expression must divide as a float rather than an integer.
        for key, total_ms in (("reviewed_c", 1998), ("reviewed_a", 1999)):
            session.execute(
                update(browser_cards)
                .where(
                    browser_cards.c.user_id == user,
                    browser_cards.c.card_id == card_ids[key],
                )
                .values(duration_total_ms=total_ms, duration_count=2)
            )
        session.commit()
    return {"deck": deck, "notes": created, "card_ids": card_ids}


def page_signature(payload: dict[str, Any], *, limit: int = 100) -> tuple[int, ...]:
    """A comparable identity for a BrowserPageOut payload."""
    return (
        int(payload["total"]),
        int(payload["offset"]),
        int(payload["limit"]),
        *(str(row["card_id"]) for row in payload["items"][:limit]),
    )
