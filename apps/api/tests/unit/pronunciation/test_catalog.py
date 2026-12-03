"""Unit tests for the voice catalog."""

from __future__ import annotations

import json
from pathlib import Path

from fsrs_cards_api.infrastructure.pronunciation.catalog import FileVoiceCatalog


def _install_voice(root: Path, voice_id: str = "en_US-test-medium") -> Path:
    directory = root / voice_id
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
                "speaker": 0,
                "engine": "piper",
                "version": "v1",
            }
        ),
        encoding="utf-8",
    )
    return directory


def test_catalog_reads_a_valid_voice(tmp_path: Path) -> None:
    _install_voice(tmp_path)
    catalog = FileVoiceCatalog(tmp_path)

    voices = catalog.voices()

    assert [voice.id for voice in voices] == ["en_US-test-medium"]
    assert voices[0].name == "English test"
    assert voices[0].language == "en"
    assert catalog.version("en_US-test-medium") == "v1#0"
    assert catalog.has("en_US-test-medium")


def test_catalog_ignores_incomplete_and_unsupported_voices(
    tmp_path: Path,
) -> None:
    _install_voice(tmp_path, "good")
    (tmp_path / "no-manifest").mkdir()
    (tmp_path / "no-model").mkdir()
    (tmp_path / "no-model" / "espeak-ng-data").mkdir()
    (tmp_path / "no-model" / "tokens.txt").write_text("a 1\n", encoding="utf-8")
    (tmp_path / "no-model" / "voice.json").write_text(
        json.dumps({"name": "x", "language": "en"}),
        encoding="utf-8",
    )
    bad = _install_voice(tmp_path, "bad-engine")
    manifest = json.loads((bad / "voice.json").read_text(encoding="utf-8"))
    manifest["engine"] = "other"
    (bad / "voice.json").write_text(json.dumps(manifest), encoding="utf-8")

    assert [voice.id for voice in FileVoiceCatalog(tmp_path).voices()] == [
        "good"
    ]


def test_version_includes_the_selected_speaker(tmp_path: Path) -> None:
    directory = _install_voice(tmp_path)
    before = FileVoiceCatalog(tmp_path).version("en_US-test-medium")
    manifest = json.loads(
        (directory / "voice.json").read_text(encoding="utf-8")
    )
    manifest["speaker"] = 300
    (directory / "voice.json").write_text(json.dumps(manifest), encoding="utf-8")

    after = FileVoiceCatalog(tmp_path).version("en_US-test-medium")

    assert before == "v1#0"
    assert after == "v1#300"


def test_catalog_falls_back_to_model_metadata_for_version(
    tmp_path: Path,
) -> None:
    directory = _install_voice(tmp_path)
    manifest = json.loads(
        (directory / "voice.json").read_text(encoding="utf-8")
    )
    manifest.pop("version")
    (directory / "voice.json").write_text(json.dumps(manifest), encoding="utf-8")

    version = FileVoiceCatalog(tmp_path).version("en_US-test-medium")

    assert version.isdigit() or "-" in version
