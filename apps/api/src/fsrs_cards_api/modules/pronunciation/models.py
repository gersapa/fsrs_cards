"""Frozen models for local pronunciation."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class VoiceInfo:
    """One installed voice as the API and client describe it."""

    id: str
    name: str
    language: str
    sample_rate: int


@dataclass(frozen=True, slots=True)
class PronunciationStatus:
    available: bool
    engine: str | None
    voices: tuple[VoiceInfo, ...]
    hint: str | None


@dataclass(frozen=True, slots=True)
class SpeechResult:
    audio: bytes
    cache_hit: bool


@dataclass(frozen=True, slots=True)
class CustomWord:
    """One learner-supplied word or phrase and its spoken IPA."""

    word: str
    ipa: str
