"""Unit tests for pronunciation text preparation."""

from __future__ import annotations

from fsrs_cards_api.modules.pronunciation.text import (
    MAX_SPEECH_CODEPOINTS,
    exceed_reason,
    has_speakable_content,
    normalize_speech_text,
)


def test_normalization_folds_space_and_control_characters() -> None:
    assert normalize_speech_text("  hépato megaly \r\n\t") == "hépato megaly"


def test_normalization_keeps_sentence_punctuation() -> None:
    assert normalize_speech_text("Lead, lead!") == "Lead, lead!"


def test_normalization_drops_zero_width_characters() -> None:
    assert normalize_speech_text("myo​cards") == "myo cards"


def test_has_speakable_content_requires_a_letter_or_digit() -> None:
    assert has_speakable_content("HIV")
    assert has_speakable_content("42")
    assert not has_speakable_content("... — !")


def test_length_cap_reports_a_hint() -> None:
    assert exceed_reason("x" * MAX_SPEECH_CODEPOINTS) is None
    hint = exceed_reason("x" * (MAX_SPEECH_CODEPOINTS + 1))
    assert hint is not None
    assert str(MAX_SPEECH_CODEPOINTS) in hint
