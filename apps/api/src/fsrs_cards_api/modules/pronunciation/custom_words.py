"""Learner-supplied pronunciations for words the voice gets wrong.

A custom word is deliberately small: a term and the IPA to speak for it. The
IPA is wrapped in Piper's ``[[...]]`` block when the term occurs in the text, so
the engine skips its own phonemization for that term. No dictionary, pack, or
per-language metadata is involved.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence

from .models import CustomWord
from .syllables import normalize_ipa, syllabify_ipa

MAX_CUSTOM_WORD_CODEPOINTS = 80
MAX_CUSTOM_IPA_CODEPOINTS = 200

_ALLOWED_WORD_PUNCTUATION = frozenset(" '-’.")


def normalize_custom_word(word: str, ipa: str) -> CustomWord:
    """Validate one custom word and return its effective, spaced IPA.

    When the supplied IPA has no spaces, the stress-boundary syllabifier adds
    them. That is the form Piper needs to pronounce ``thiazide`` as
    ``THIGH-uh-zighd`` rather than its default. A caller who has already
    chosen boundaries keeps them exactly.
    """

    normalized_word = _normalize_word(word)
    normalized_ipa = _normalize_ipa(ipa)
    if not any(character.isspace() for character in normalized_ipa):
        normalized_ipa = syllabify_ipa(normalized_ipa)
    return CustomWord(word=normalized_word, ipa=normalized_ipa)


def normalize_custom_ipa(ipa: str) -> str:
    """Validate an IPA-only value, for a spacing preview."""

    return _normalize_ipa(ipa)


def apply_custom_words(text: str, entries: Sequence[CustomWord]) -> str:
    """Wrap every matching custom term in Piper's IPA block marker.

    Matching is case-insensitive and whole-word only. Longer entries win over
    shorter ones, so a phrase such as ``myocardial infarction`` is preferred to
    a single word inside it.
    """

    if not entries:
        return text
    by_word: dict[str, CustomWord] = {}
    for entry in entries:
        by_word.setdefault(entry.word.casefold(), entry)
    ordered = sorted(
        by_word.values(),
        key=lambda entry: len(entry.word),
        reverse=True,
    )
    pattern = re.compile(
        r"(?<!\w)(?:"
        + "|".join(re.escape(entry.word) for entry in ordered)
        + r")(?!\w)",
        re.IGNORECASE,
    )

    def replace(match: re.Match[str]) -> str:
        entry = by_word.get(match.group(0).casefold())
        if entry is None:  # pragma: no cover - defensive
            return match.group(0)
        return f"[[{entry.ipa}]]"

    return pattern.sub(replace, text)


def parse_custom_words(text: str) -> tuple[CustomWord, ...]:
    """Read ``word<TAB>IPA`` or ``word = IPA`` lines, ignoring comments."""

    entries: dict[str, CustomWord] = {}
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if "\t" in stripped:
            word, ipa = stripped.split("\t", 1)
        elif "=" in stripped:
            word, ipa = stripped.split("=", 1)
        else:
            continue
        try:
            entry = normalize_custom_word(word, ipa)
        except ValueError:
            continue
        entries[entry.word.casefold()] = entry
    return tuple(entries.values())


def format_custom_word(entry: CustomWord) -> str:
    return f"{entry.word}\t{entry.ipa}"


def _normalize_word(raw: str) -> str:
    word = " ".join(raw.split())
    if not word:
        raise ValueError("Enter a word or short phrase.")
    if len(word) > MAX_CUSTOM_WORD_CODEPOINTS:
        raise ValueError(
            f"Use at most {MAX_CUSTOM_WORD_CODEPOINTS} characters for the word."
        )
    if not any(character.isalpha() for character in word):
        raise ValueError("The custom word needs at least one letter.")
    for character in word:
        category = unicodedata.category(character)
        if category in {"Cc", "Cf", "Zl", "Zp"}:
            raise ValueError("The custom word contains an unsupported character.")
        if not (
            character.isalnum()
            or character in _ALLOWED_WORD_PUNCTUATION
        ):
            raise ValueError(
                "Use letters, digits, spaces, hyphens, apostrophes, or periods."
            )
    return word


def _normalize_ipa(raw: str) -> str:
    if "[[" in raw or "]]" in raw:
        raise ValueError("Enter bare IPA, without [[...]] markers.")
    ipa = normalize_ipa(raw)
    if not ipa:
        raise ValueError("Enter the IPA to speak for this word.")
    if len(ipa) > MAX_CUSTOM_IPA_CODEPOINTS:
        raise ValueError(
            f"Use at most {MAX_CUSTOM_IPA_CODEPOINTS} characters for the IPA."
        )
    if any(marker in ipa for marker in ("[", "]")):
        raise ValueError("Enter bare IPA, without [[...]] markers.")
    if not any(character.isalpha() for character in ipa):
        raise ValueError("The IPA needs at least one phonetic letter.")
    for character in ipa:
        if unicodedata.category(character) in {"Cc", "Zl", "Zp"}:
            raise ValueError("The IPA contains an unsupported character.")
    return ipa


class EmptyCustomWords:
    """A no-op store used when the service is constructed without a library."""

    def entries(self) -> tuple[CustomWord, ...]:
        return ()

    def upsert(self, word: str, ipa: str) -> CustomWord:
        return normalize_custom_word(word, ipa)

    def delete(self, word: str) -> bool:
        return False
