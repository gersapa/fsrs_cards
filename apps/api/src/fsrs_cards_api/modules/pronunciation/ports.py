"""Ports for local speech synthesis."""

from __future__ import annotations

from typing import Protocol

from fsrs_core.kernel.ids import UserId

from .models import CustomWord, VoiceInfo


class VoiceCatalog(Protocol):
    """Installed voices, discovered without importing the speech runtime."""

    engine_id: str | None

    def voices(self) -> tuple[VoiceInfo, ...]: ...

    def has(self, voice_id: str) -> bool: ...

    def version(self, voice_id: str) -> str:
        """A value that changes when the voice model or speaker changes.

        The value joins the audio cache key, so replacing a model or selecting
        another speaker cannot serve stale speech.
        """
        ...


class SpeechEngine(Protocol):
    """A local text-to-speech engine bound to one catalog."""

    def warm(self, voice_id: str) -> None:
        """Load a voice ahead of the first request; best-effort."""
        ...

    def synthesize(self, text: str, voice_id: str) -> bytes:
        """Return a complete 16-bit mono WAV payload."""
        ...


class CustomWordStore(Protocol):
    """Learner-supplied words and the IPA the engine should speak."""

    def entries(self) -> tuple[CustomWord, ...]: ...

    def upsert(self, word: str, ipa: str) -> CustomWord: ...

    def delete(self, word: str) -> bool: ...


class AudioCache(Protocol):
    """Best-effort storage for generated speech."""

    def get(self, user_id: UserId, voice_id: str, key: str) -> bytes | None: ...

    def put(
        self,
        user_id: UserId,
        voice_id: str,
        key: str,
        audio: bytes,
    ) -> None: ...
