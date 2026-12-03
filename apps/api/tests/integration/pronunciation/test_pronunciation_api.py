"""Integration tests for the pronunciation API."""

from __future__ import annotations

import io
import json
import wave
from pathlib import Path

from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.pronunciation.cache import DiskAudioCache
from fsrs_cards_api.infrastructure.pronunciation.catalog import FileVoiceCatalog
from fsrs_cards_api.infrastructure.pronunciation.custom_words import (
    CUSTOM_WORDS_FILE,
    FileCustomWords,
)
from fsrs_cards_api.modules.pronunciation.service import PronunciationService

VOICE_ID = "en_US-test-medium"


def _wav_bytes() -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(22050)
        handle.writeframes(b"\0\0" * 220)
    return buffer.getvalue()


class FakeEngine:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    def warm(self, voice_id: str) -> None:
        return None

    def synthesize(self, text: str, voice_id: str) -> bytes:
        self.calls.append((text, voice_id))
        return _wav_bytes()


def _install_voice(root: Path) -> None:
    directory = root / VOICE_ID
    (directory / "espeak-ng-data").mkdir(parents=True)
    (directory / "model.onnx").write_bytes(b"onnx")
    (directory / "model.onnx.json").write_text("{}", encoding="utf-8")
    (directory / "tokens.txt").write_text("a 1\n", encoding="utf-8")
    (directory / "voice.json").write_text(
        json.dumps(
            {
                "name": "English test",
                "language": "en",
                "sample_rate": 22050,
                "version": "v1",
            }
        ),
        encoding="utf-8",
    )


def _client(
    database_url: str,
    tmp_path: Path,
    *,
    with_voice: bool = True,
) -> tuple[TestClient, FakeEngine]:
    root = tmp_path / "models"
    root.mkdir()
    if with_voice:
        _install_voice(root)
    catalog = FileVoiceCatalog(root)
    engine = FakeEngine()
    service = PronunciationService(
        catalog,
        engine,
        DiskAudioCache(tmp_path / "cache"),
        runtime_available=True,
        custom_words=FileCustomWords(root / CUSTOM_WORDS_FILE),
    )
    context = create_app_context(
        database_url=database_url,
        environment="test",
        pronunciation_service=service,
    )
    return TestClient(create_app(context), raise_server_exceptions=False), engine


def test_status_lists_installed_voices(
    database_url: str, tmp_path: Path
) -> None:
    client, _ = _client(database_url, tmp_path)

    response = client.get("/v1/pronunciation/status")

    assert response.status_code == 200
    body = response.json()
    assert body["available"] is True
    assert body["engine"] == "piper"
    assert body["hint"] is None
    assert body["voices"] == [
        {
            "id": VOICE_ID,
            "name": "English test",
            "language": "en",
            "sample_rate": 22050,
        }
    ]


def test_pronounce_returns_wav_and_reuses_the_cache(
    database_url: str, tmp_path: Path
) -> None:
    client, engine = _client(database_url, tmp_path)

    first = client.post(
        "/v1/pronunciation",
        json={"text": "  hepatomegaly ", "voice_id": VOICE_ID},
    )
    second = client.post(
        "/v1/pronunciation",
        json={"text": "hepatomegaly", "voice_id": VOICE_ID},
    )

    assert first.status_code == 200
    assert first.headers["content-type"] == "audio/wav"
    assert first.headers["x-pronunciation-cache"] == "miss"
    assert second.headers["x-pronunciation-cache"] == "hit"
    assert first.content == second.content
    assert engine.calls == [("hepatomegaly", VOICE_ID)]


def test_unknown_voice_is_rejected(database_url: str, tmp_path: Path) -> None:
    client, _ = _client(database_url, tmp_path)

    response = client.post(
        "/v1/pronunciation",
        json={"text": "hello", "voice_id": "missing"},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "pronunciation_unknown_voice"


def test_selection_without_letters_is_rejected(
    database_url: str, tmp_path: Path
) -> None:
    client, _ = _client(database_url, tmp_path)

    response = client.post(
        "/v1/pronunciation",
        json={"text": "...", "voice_id": VOICE_ID},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "pronunciation_empty_text"


def test_feature_without_a_voice_is_unavailable(
    database_url: str, tmp_path: Path
) -> None:
    client, _ = _client(database_url, tmp_path, with_voice=False)

    status = client.get("/v1/pronunciation/status")
    response = client.post(
        "/v1/pronunciation",
        json={"text": "hello", "voice_id": VOICE_ID},
    )

    assert status.json()["available"] is False
    assert status.json()["hint"]
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "pronunciation_unavailable"


def test_custom_words_are_saved_syllabified_and_applied(
    database_url: str, tmp_path: Path
) -> None:
    client, engine = _client(database_url, tmp_path)

    saved = client.put(
        "/v1/pronunciation/custom-words",
        json={"word": "thiazide", "ipa": "ˈθaɪəˌzaɪd"},
    )

    assert saved.status_code == 200
    assert saved.json() == {
        "word": "thiazide",
        "ipa": "ˈθaɪə zˌaɪd",
        "syllables": "ˈθaɪə zˌaɪd",
    }
    assert client.get("/v1/pronunciation/custom-words").json() == [
        saved.json()
    ]

    response = client.post(
        "/v1/pronunciation",
        json={"text": "The thiazide dose.", "voice_id": VOICE_ID},
    )

    assert response.status_code == 200
    assert engine.calls == [("The [[ˈθaɪə zˌaɪd]] dose.", VOICE_ID)]


def test_custom_word_spacing_preview(database_url: str, tmp_path: Path) -> None:
    client, _ = _client(database_url, tmp_path)

    response = client.post(
        "/v1/pronunciation/custom-words/syllabify",
        json={"ipa": "/ˌhaɪpɒkˈsiːmiə/"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "ipa": "ˌhaɪpɒkˈsiːmiə",
        "syllables": "ˌhaɪpɒk ˈsiːmiə",
    }


def test_custom_word_can_be_deleted(database_url: str, tmp_path: Path) -> None:
    client, _ = _client(database_url, tmp_path)
    client.put(
        "/v1/pronunciation/custom-words",
        json={"word": "thiazide", "ipa": "ˈθaɪə zˌaɪd"},
    )

    response = client.delete(
        "/v1/pronunciation/custom-words/thiazide"
    )

    assert response.status_code == 204
    assert client.get("/v1/pronunciation/custom-words").json() == []


def test_invalid_custom_word_is_rejected(
    database_url: str, tmp_path: Path
) -> None:
    client, _ = _client(database_url, tmp_path)

    response = client.put(
        "/v1/pronunciation/custom-words",
        json={"word": "thiazide", "ipa": "[[ˈθaɪə zˌaɪd]]"},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == (
        "pronunciation_custom_word_invalid"
    )
