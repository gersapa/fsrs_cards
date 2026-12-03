"""Pronunciation domain errors."""

from __future__ import annotations


class PronunciationError(Exception):
    """Base class for pronunciation failures."""


class PronunciationUnavailable(PronunciationError):
    """The speech runtime or a usable voice is not installed."""


class PronunciationTextEmpty(PronunciationError):
    """The request had no letters or digits to speak."""


class PronunciationTextTooLong(PronunciationError):
    """The request exceeded the speech length cap after normalization."""


class PronunciationUnknownVoice(PronunciationError):
    """The requested voice is not in the installed catalog."""


class PronunciationBusy(PronunciationError):
    """Another synthesis request is already running."""


class PronunciationSynthesisError(PronunciationError):
    """The local engine failed to produce audio."""


class PronunciationCustomWordInvalid(PronunciationError):
    """A custom word or its IPA is not usable."""


class PronunciationCustomWordsUnavailable(PronunciationError):
    """The custom words file could not be read or written."""
