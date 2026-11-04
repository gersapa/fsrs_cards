"""Canonical content hashing for note versions."""

from __future__ import annotations

from fsrs_cards_api.modules.content.hashing import note_content_hash


def test_hash_is_deterministic_and_order_independent() -> None:
    first = note_content_hash(
        "basic",
        {"front": "Q", "back": "A"},
        ["x", "y"],
    )
    second = note_content_hash(
        "basic",
        {"back": "A", "front": "Q"},
        ["Y", " x ", "x"],
    )
    assert first == second
    assert len(first) == 64


def test_hash_tracks_master_content_only() -> None:
    base = note_content_hash("basic", {"front": "Q", "back": "A"}, ["x"])
    assert base != note_content_hash("basic", {"front": "Q", "back": "A "}, ["x"])
    assert base != note_content_hash("basic", {"front": "Q", "back": "A"}, ["x", "y"])
    assert base != note_content_hash("cloze", {"front": "Q", "back": "A"}, ["x"])


def test_hash_normalizes_unicode() -> None:
    composed = note_content_hash("basic", {"front": "é"}, [])
    decomposed = note_content_hash("basic", {"front": "é"}, [])
    assert composed == decomposed
