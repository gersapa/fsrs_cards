"""Unit tests for automatic stress-boundary spacing."""

from __future__ import annotations

from fsrs_cards_api.modules.pronunciation.syllables import (
    normalize_ipa,
    syllabify_ipa,
)


def test_thiazide_gets_the_accepted_syllable_space() -> None:
    assert syllabify_ipa(normalize_ipa("ˈθaɪəˌzaɪd")) == "ˈθaɪə zˌaɪd"


def test_hypoxemia_gets_the_primary_stress_boundary() -> None:
    assert syllabify_ipa(normalize_ipa("ˌhaɪpɒkˈsiːmiə")) == "ˌhaɪpɒk ˈsiːmiə"


def test_secondary_stress_moves_behind_the_onset() -> None:
    assert syllabify_ipa("ˈhɛpətəˌmɛɡəli") == "ˈhɛpətə mˌɛɡəli"


def test_single_stress_after_the_first_syllable_gets_a_boundary() -> None:
    assert syllabify_ipa("hɛpətəˈmɛɡəli") == "hɛpətə ˈmɛɡəli"


def test_initial_stress_alone_does_not_add_a_boundary() -> None:
    assert syllabify_ipa("ˈhɛpətə") == "ˈhɛpətə"


def test_existing_boundaries_are_preserved() -> None:
    assert syllabify_ipa("ˈθaɪə zˌaɪd") == "ˈθaɪə zˌaɪd"
    assert syllabify_ipa("ˌhaɪpɒk ˈsiːmiə") == "ˌhaɪpɒk ˈsiːmiə"


def test_dictionary_separators_are_normalized() -> None:
    assert normalize_ipa(" /ˈθaɪəˌzaɪd/ ") == "ˈθaɪəˌzaɪd"
    assert normalize_ipa("ˈθaɪə.zˌaɪd") == "ˈθaɪə zˌaɪd"
    assert syllabify_ipa(normalize_ipa("ˈθaɪə.zˌaɪd")) == "ˈθaɪə zˌaɪd"


def test_empty_and_unstressed_inputs_are_safe() -> None:
    assert syllabify_ipa("") == ""
    assert syllabify_ipa("θaɪəzaɪd") == "θaɪəzaɪd"
