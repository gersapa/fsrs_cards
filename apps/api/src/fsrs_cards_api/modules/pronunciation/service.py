"""Pronunciation service: validate text, reuse cache, synthesize locally."""

from __future__ import annotations

import hashlib
import logging
import threading

from fsrs_core.kernel.ids import UserId

from .custom_words import (
    EmptyCustomWords,
    apply_custom_words,
    normalize_custom_ipa,
)
from .errors import (
    PronunciationBusy,
    PronunciationCustomWordInvalid,
    PronunciationCustomWordsUnavailable,
    PronunciationSynthesisError,
    PronunciationTextEmpty,
    PronunciationTextTooLong,
    PronunciationUnavailable,
    PronunciationUnknownVoice,
)
from .models import CustomWord, PronunciationStatus, SpeechResult
from .ports import AudioCache, CustomWordStore, SpeechEngine, VoiceCatalog
from .syllables import syllabify_ipa
from .text import MAX_SPEECH_CODEPOINTS, has_speakable_content, normalize_speech_text

logger = logging.getLogger(__name__)

_ENGINE_LABEL = "piper"
_BUSY_TIMEOUT_SECONDS = 5.0


class PronunciationService:
    """One process-wide local speech service.

    The service never writes notes, cards, reviews, or settings; its only
    storage is a best-effort audio cache.
    """

    def __init__(
        self,
        catalog: VoiceCatalog,
        engine: SpeechEngine,
        cache: AudioCache,
        *,
        runtime_available: bool,
        custom_words: CustomWordStore | None = None,
    ) -> None:
        self._catalog = catalog
        self._engine = engine
        self._cache = cache
        self._runtime_available = runtime_available
        self._custom_words = custom_words or EmptyCustomWords()
        self._lock = threading.Lock()
        self._warm_lock = threading.Lock()
        self._warm_started = False

    def status(self) -> PronunciationStatus:
        voices = self._catalog.voices()
        available = self._runtime_available and bool(voices)
        hint: str | None = None
        if not self._runtime_available:
            hint = "The local speech runtime is not installed."
        elif not voices:
            hint = (
                "No pronunciation voice is installed. "
                "See Settings → Pronunciation."
            )
        if available:
            self._warm_async(voices[0].id)
        return PronunciationStatus(
            available=available,
            engine=_ENGINE_LABEL if voices else None,
            voices=voices,
            hint=hint,
        )

    def _warm_async(self, voice_id: str) -> None:
        """Load the model off the request path, once per process."""

        if self._warm_started:
            return
        with self._warm_lock:
            if self._warm_started:
                return
            self._warm_started = True
        threading.Thread(
            target=self._engine.warm,
            args=(voice_id,),
            name="pronunciation-warm",
            daemon=True,
        ).start()

    def custom_words(self) -> tuple[CustomWord, ...]:
        return self._custom_words.entries()

    def syllabify(self, ipa: str) -> tuple[str, str]:
        try:
            normalized = normalize_custom_ipa(ipa)
        except ValueError as exc:
            raise PronunciationCustomWordInvalid(str(exc)) from exc
        return normalized, syllabify_ipa(normalized)

    def save_custom_word(self, word: str, ipa: str) -> CustomWord:
        try:
            return self._custom_words.upsert(word, ipa)
        except ValueError as exc:
            raise PronunciationCustomWordInvalid(str(exc)) from exc
        except OSError as exc:
            raise PronunciationCustomWordsUnavailable(
                "The custom words file could not be saved."
            ) from exc

    def delete_custom_word(self, word: str) -> bool:
        try:
            return self._custom_words.delete(word)
        except OSError as exc:
            raise PronunciationCustomWordsUnavailable(
                "The custom words file could not be updated."
            ) from exc

    def synthesize(
        self,
        user_id: UserId,
        raw_text: str,
        voice_id: str,
    ) -> SpeechResult:
        status = self.status()
        if not status.available:
            raise PronunciationUnavailable(
                status.hint or "Pronunciation is unavailable."
            )
        text = normalize_speech_text(raw_text)
        if not has_speakable_content(text):
            raise PronunciationTextEmpty(
                "There is nothing to pronounce in that selection."
            )
        if len(text) > MAX_SPEECH_CODEPOINTS:
            raise PronunciationTextTooLong(
                f"Select at most {MAX_SPEECH_CODEPOINTS} characters to pronounce."
            )
        if not self._catalog.has(voice_id):
            raise PronunciationUnknownVoice(
                "The selected pronunciation voice is not installed."
            )

        spoken = apply_custom_words(text, self._custom_words.entries())
        key = hashlib.sha256(
            f"{self._catalog.version(voice_id)}\0{spoken}".encode()
        ).hexdigest()
        cached = self._cache.get(user_id, voice_id, key)
        if cached is not None:
            return SpeechResult(audio=cached, cache_hit=True)

        if not self._lock.acquire(timeout=_BUSY_TIMEOUT_SECONDS):
            raise PronunciationBusy(
                "Another pronunciation is still being generated."
            )
        try:
            # A second request may have filled the cache while this one waited.
            cached = self._cache.get(user_id, voice_id, key)
            if cached is not None:
                return SpeechResult(audio=cached, cache_hit=True)
            try:
                audio = self._engine.synthesize(spoken, voice_id)
            except PronunciationUnavailable:
                raise
            except Exception as exc:
                logger.warning("Pronunciation synthesis failed: %s", exc)
                raise PronunciationSynthesisError(
                    "The local speech engine could not pronounce that text."
                ) from exc
            if not audio:
                raise PronunciationSynthesisError(
                    "The local speech engine returned no audio."
                )
            self._cache.put(user_id, voice_id, key, audio)
            return SpeechResult(audio=audio, cache_hit=False)
        finally:
            self._lock.release()
