"""Text preparation for pronunciation."""

from __future__ import annotations

import unicodedata

MAX_SPEECH_CODEPOINTS = 500
MAX_WORD_CODEPOINTS = 80


def normalize_speech_text(raw: str) -> str:
    """Collapse rendered text into one speakable line.

    The source is always rendered card text, never Markdown or HTML. Control,
    format, separator, and zero-width characters become single spaces; NFKC
    folds compatibility forms such as non-breaking spaces. Punctuation is kept
    because it carries sentence rhythm.
    """

    folded = unicodedata.normalize("NFKC", raw)
    characters: list[str] = []
    for character in folded:
        category = unicodedata.category(character)
        if category in {"Cc", "Cf", "Zs", "Zl", "Zp"}:
            characters.append(" ")
        else:
            characters.append(character)
    return " ".join("".join(characters).split())


def has_speakable_content(text: str) -> bool:
    """True when the text still contains at least one letter or digit."""

    return any(character.isalnum() for character in text)


def exceed_reason(text: str) -> str | None:
    """Describe why the text is too long, or ``None`` when it fits."""

    if len(text) <= MAX_SPEECH_CODEPOINTS:
        return None
    return f"Select at most {MAX_SPEECH_CODEPOINTS} characters to pronounce."
