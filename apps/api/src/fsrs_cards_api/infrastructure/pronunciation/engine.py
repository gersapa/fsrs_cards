"""Piper adapter for local speech synthesis.

``piper-tts`` uses the application's existing ONNX Runtime, so it does not
bundle a second ``onnxruntime.dll`` and cannot collide with the DirectML build
used by semantic retrieval. Piper's espeak-ng bridge is loaded lazily, and the
voice catalog supplies the model folder's own espeak data.
"""

from __future__ import annotations

import io
import logging
import threading
import wave
from collections import OrderedDict
from typing import Any

from fsrs_cards_api.modules.pronunciation.errors import (
    PronunciationSynthesisError,
    PronunciationUnavailable,
)

from .catalog import FileVoiceCatalog, VoiceFiles

logger = logging.getLogger(__name__)

MAX_LOADED_VOICES = 2


class PiperSpeechEngine:
    """Synthesize with one cached Piper voice session per model."""

    def __init__(self, catalog: FileVoiceCatalog) -> None:
        self._catalog = catalog
        self._sessions: OrderedDict[str, Any] = OrderedDict()
        self._lock = threading.Lock()

    def warm(self, voice_id: str) -> None:
        try:
            files = self._catalog.files(voice_id)
        except KeyError:
            return
        with self._lock:
            try:
                self._voice(files)
            except Exception as exc:  # pragma: no cover - best effort
                logger.info("Could not warm pronunciation voice: %s", exc)

    def synthesize(self, text: str, voice_id: str) -> bytes:
        files = self._catalog.files(voice_id)
        with self._lock:
            voice = self._voice(files)
            try:
                from piper import SynthesisConfig

                chunks = list(
                    voice.synthesize(
                        text,
                        SynthesisConfig(speaker_id=files.speaker),
                    )
                )
            except Exception as exc:
                raise PronunciationSynthesisError(
                    "The local speech engine failed."
                ) from exc
            if not chunks:
                raise PronunciationSynthesisError(
                    "The local speech engine returned no audio."
                )
            sample_rate = int(chunks[0].sample_rate)
            audio = b"".join(chunk.audio_int16_bytes for chunk in chunks)
            if sample_rate <= 0 or not audio:
                raise PronunciationSynthesisError(
                    "The local speech engine returned no audio."
                )
            return _wav_bytes(audio, sample_rate)

    def _voice(self, files: VoiceFiles) -> Any:
        key = f"{files.id}:{files.version}"
        cached = self._sessions.get(key)
        if cached is not None:
            self._sessions.move_to_end(key)
            return cached
        try:
            from piper import PiperVoice

            voice = PiperVoice.load(
                files.model,
                config_path=files.config,
                espeak_data_dir=files.data_dir,
            )
        except ImportError as exc:  # pragma: no cover - packaging guard
            raise PronunciationUnavailable(
                "The local speech runtime is not installed."
            ) from exc
        except Exception as exc:
            raise PronunciationSynthesisError(
                f"Could not load the pronunciation voice {files.id}."
            ) from exc
        self._sessions[key] = voice
        self._sessions.move_to_end(key)
        while len(self._sessions) > MAX_LOADED_VOICES:
            self._sessions.popitem(last=False)
        return voice


def _wav_bytes(pcm: bytes, sample_rate: int) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(pcm)
    return buffer.getvalue()
