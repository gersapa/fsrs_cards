"""Pure duplicate-field grouping rules."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

from fsrs_cards_api.modules.content.duplicates import (
    DuplicateCandidate,
    attach_study_summaries,
    find_duplicate_groups,
    normalize_duplicate_value,
    summarize,
)
from fsrs_cards_api.modules.content.models import NoteStudySummary


def _candidate(
    value: str,
    *,
    created_at: datetime,
    note_id: UUID | None = None,
    preview: str = "preview",
    cards: int = 1,
) -> DuplicateCandidate:
    resolved = note_id or uuid4()
    return DuplicateCandidate(
        note_id=resolved,
        guid=str(resolved),
        deck_id=uuid4(),
        fields={"front": preview, "question_id": value},
        created_at=created_at,
        card_count=cards,
    )


def test_normalize_matches_import_identity() -> None:
    assert normalize_duplicate_value("  Q-1 \t\n") == "q-1"
    # NFC so a decomposed accent matches its composed form.
    assert normalize_duplicate_value("é") == normalize_duplicate_value("é")
    assert normalize_duplicate_value("A   B") == "a b"


def test_empty_values_are_not_duplicates() -> None:
    now = datetime.now(UTC)
    scan = find_duplicate_groups(
        [
            _candidate("", created_at=now),
            _candidate("   ", created_at=now),
            _candidate("\t", created_at=now),
        ],
        field="question_id",
        preview_field="front",
        max_groups=50,
        max_members=10,
    )
    assert scan.scanned == 3
    assert scan.group_count == 0
    assert scan.duplicate_note_count == 0
    assert scan.groups == ()


def test_groups_are_case_and_whitespace_insensitive() -> None:
    now = datetime.now(UTC)
    first = uuid4()
    second = uuid4()
    third = uuid4()
    scan = find_duplicate_groups(
        [
            _candidate(" Q-1 ", created_at=now, note_id=first),
            _candidate("q-1", created_at=now + timedelta(seconds=1), note_id=second),
            _candidate("unique", created_at=now, note_id=third),
        ],
        field="question_id",
        preview_field="front",
        max_groups=50,
        max_members=10,
    )
    assert scan.scanned == 3
    assert scan.group_count == 1
    assert scan.duplicate_note_count == 1
    assert scan.groups[0].value == "q-1"
    assert scan.groups[0].note_count == 2
    assert [note.note_id for note in scan.groups[0].notes] == [first, second]


def test_oldest_note_is_the_default_keeper() -> None:
    now = datetime.now(UTC)
    newest = uuid4()
    oldest = uuid4()
    middle = uuid4()
    scan = find_duplicate_groups(
        [
            _candidate("q", created_at=now + timedelta(days=2), note_id=newest),
            _candidate("Q", created_at=now, note_id=oldest),
            _candidate("q ", created_at=now + timedelta(days=1), note_id=middle),
        ],
        field="question_id",
        preview_field="front",
        max_groups=50,
        max_members=10,
    )
    notes = scan.groups[0].notes
    assert [note.note_id for note in notes] == [oldest, middle, newest]
    assert scan.groups[0].display_value == "Q"


def test_group_and_member_caps_report_truncation() -> None:
    now = datetime.now(UTC)
    candidates = [
        _candidate("shared", created_at=now + timedelta(seconds=index))
        for index in range(5)
    ]
    candidates.extend(
        [
            _candidate("other", created_at=now),
            _candidate("OTHER", created_at=now + timedelta(seconds=1)),
            _candidate("third", created_at=now),
            _candidate("Third", created_at=now + timedelta(seconds=1)),
        ]
    )
    scan = find_duplicate_groups(
        candidates,
        field="question_id",
        preview_field="front",
        max_groups=1,
        max_members=2,
    )
    assert scan.group_count == 3
    assert scan.duplicate_note_count == 6
    assert scan.truncated is True
    assert len(scan.groups) == 1
    assert scan.groups[0].note_count == 5
    # The keeper (oldest) survives the member cap.
    assert len(scan.groups[0].notes) == 2
    assert scan.groups[0].notes[0].created_at < scan.groups[0].notes[1].created_at


def test_attach_study_summaries_fills_only_known_notes() -> None:
    now = datetime.now(UTC)
    first = uuid4()
    second = uuid4()
    scan = find_duplicate_groups(
        [
            _candidate("q", created_at=now, note_id=first),
            _candidate("q", created_at=now + timedelta(days=1), note_id=second),
        ],
        field="question_id",
        preview_field="front",
        max_groups=50,
        max_members=10,
    )
    enriched = attach_study_summaries(
        scan,
        {
            first: NoteStudySummary(
                reps=6,
                recent_grades=(3, 4, 2, 2, 3, 3),
                last_grade=3,
                last_grade_day=date(2026, 12, 2),
            )
        },
    )
    studied, unstudied = enriched.groups[0].notes
    assert studied.reps == 6
    assert studied.recent_grades == (3, 4, 2, 2, 3, 3)
    assert studied.last_grade == 3
    assert studied.last_grade_day == date(2026, 12, 2)
    assert unstudied.reps == 0
    assert unstudied.recent_grades == ()
    assert unstudied.last_grade is None
    assert unstudied.last_grade_day is None


def test_summarize_caps_long_values() -> None:
    short = "x" * 20
    assert summarize(short) == short
    long = summarize("y" * 600)
    assert long.endswith("…")
    assert len(long) == 500
