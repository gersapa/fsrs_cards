"""Pydantic schemas for pronunciation."""

from __future__ import annotations

from pydantic import BaseModel, Field

from .text import MAX_SPEECH_CODEPOINTS

VOICE_ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$"


class PronunciationVoiceOut(BaseModel):
    id: str
    name: str
    language: str
    sample_rate: int


class PronunciationStatusOut(BaseModel):
    available: bool
    engine: str | None
    voices: list[PronunciationVoiceOut]
    hint: str | None


class PronunciationSpeechSchema(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_SPEECH_CODEPOINTS)
    voice_id: str = Field(min_length=1, max_length=80, pattern=VOICE_ID_PATTERN)
