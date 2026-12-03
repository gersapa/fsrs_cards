"""Unit tests for learner-supplied pronunciation words."""

from __future__ import annotations

import pytest

from fsrs_cards_api.modules.pronunciation.custom_words import (
    MAX_CUSTOM_IPA_CODEPOINTS,
    MAX_CUSTOM_WORD_CODEPOINTS,
    apply_custom_words,
    format_custom_word,
    normalize_custom_word,
    parse_custom_words,
)


def test_word_and_ipa_are_trimmed_and_syllabified() -> None:
    entry = normalize_custom_word("  thiazide  ", " /ˈθaɪəˌzaɪd/ ")

    assert entry.word == "thiazide"
    assert entry.ipa == "ˈθaɪə zˌaɪd"


def test_existing_spacing_is_left_alone() -> None:
    entry = normalize_custom_word("hypoxemia", "ˌhaɪpɒk ˈsiːmiə")

    assert entry.ipa == "ˌhaɪpɒk ˈsiːmiə"


def test_parse_file_supports_tabs_equals_comments_and_duplicates() -> None:
    entries = parse_custom_words(
        "\n".join(
            [
                "# medical words",
                "thiazide\tˈθaɪə zˌaɪd",
                "hypoxemia = ˌhaɪpɒkˈsiːmiə",
                "thiazide\tˈθaɪə zˌaɪd",
                "not a valid line",
            ]
        )
    )

    assert [entry.word for entry in entries] == ["thiazide", "hypoxemia"]
    assert entries[1].ipa == "ˌhaɪpɒk ˈsiːmiə"


def test_apply_matches_whole_words_case_insensitively() -> None:
    entries = (
        normalize_custom_word("thiazide", "ˈθaɪə zˌaɪd"),
        normalize_custom_word("myocardial infarction", "ˌmaɪəˈkɑːdiəl ɪnˈfɑːrkʃən"),
    )

    assert (
        apply_custom_words("The THIAZIDE dose, not thiazides.", entries)
        == "The [[ˈθaɪə zˌaɪd]] dose, not thiazides."
    )
    assert (
        apply_custom_words("myocardial infarction", entries)
        == "[[ˌmaɪəˈkɑːdiəl ɪnˈfɑːrkʃən]]"
    )


def test_longer_phrase_wins_over_a_word_inside_it() -> None:
    entries = (
        normalize_custom_word("infarction", "ɪnˈfɑːrkʃən"),
        normalize_custom_word("myocardial infarction", "ˌmaɪəˈkɑːdiəl ɪnˈfɑːrkʃən"),
    )

    assert (
        apply_custom_words("myocardial infarction", entries)
        == "[[ˌmaɪəˈkɑːdiəl ɪnˈfɑːrkʃən]]"
    )


def test_multiple_custom_words_are_separate_ipa_blocks() -> None:
    entries = (
        normalize_custom_word("thiazide", "ˈθaɪə zˌaɪd"),
        normalize_custom_word("hypoxemia", "ˌhaɪpɒkˈsiːmiə"),
    )

    assert (
        apply_custom_words("thiazide and hypoxemia", entries)
        == "[[ˈθaɪə zˌaɪd]] and [[ˌhaɪpɒk ˈsiːmiə]]"
    )


def test_format_round_trips_the_plain_text_file() -> None:
    entry = normalize_custom_word("thiazide", "ˈθaɪəˌzaɪd")

    assert format_custom_word(entry) == "thiazide\tˈθaɪə zˌaɪd"
    assert parse_custom_words(format_custom_word(entry)) == (entry,)


@pytest.mark.parametrize(
    "word",
    ["", "   ", "x" * (MAX_CUSTOM_WORD_CODEPOINTS + 1), "123", "bad/word"],
)
def test_invalid_words_are_rejected(word: str) -> None:
    with pytest.raises(ValueError):
        normalize_custom_word(word, "ˈθaɪə zˌaɪd")


@pytest.mark.parametrize(
    "ipa",
    [
        "",
        "   ",
        "x" * (MAX_CUSTOM_IPA_CODEPOINTS + 1),
        "[[ˈθaɪə zˌaɪd]]",
        "123",
    ],
)
def test_invalid_ipa_is_rejected(ipa: str) -> None:
    with pytest.raises(ValueError):
        normalize_custom_word("thiazide", ipa)
