"""Discover installed pronunciation voices without importing the runtime."""

from __future__ import annotations

import json
import logging
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from fsrs_cards_api.modules.pronunciation.models import VoiceInfo

logger = logging.getLogger(__name__)

VOICE_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
MANIFEST_NAME = "voice.json"
DEFAULT_SAMPLE_RATE = 22_050

_ENGINE_ID = "piper"
_SUPPORTED_ENGINES = {"piper"}


@dataclass(frozen=True, slots=True)
class VoiceFiles:
    id: str
    name: str
    language: str
    sample_rate: int
    speaker: int
    model: Path
    config: Path
    tokens: Path
    data_dir: Path
    version: str


class FileVoiceCatalog:
    """Scan a directory of voice folders.

    Each folder holds ``model.onnx``, ``tokens.txt``, ``espeak-ng-data/``, and
    a ``voice.json`` manifest. Malformed or unsupported folders are ignored so
    one bad download cannot break pronunciation.
    """

    engine_id: str | None = _ENGINE_ID

    def __init__(self, root: Path) -> None:
        self._root = root
        self._files: dict[str, VoiceFiles] | None = None
        self._signature: (
            tuple[tuple[str, int, int], ...] | None
        ) = None

    def voices(self) -> tuple[VoiceInfo, ...]:
        return tuple(
            VoiceInfo(
                id=files.id,
                name=files.name,
                language=files.language,
                sample_rate=files.sample_rate,
            )
            for files in self._scan().values()
        )

    def has(self, voice_id: str) -> bool:
        return voice_id in self._scan()

    def version(self, voice_id: str) -> str:
        files = self._scan().get(voice_id)
        if files is None:
            raise KeyError(voice_id)
        # The speaker is part of the cache identity: changing voice.json to
        # select another speaker of a multi-speaker model must not replay the
        # previous speaker's cached audio.
        return f"{files.version}#{files.speaker}"

    def files(self, voice_id: str) -> VoiceFiles:
        files = self._scan().get(voice_id)
        if files is None:
            raise KeyError(voice_id)
        return files

    def _scan(self) -> dict[str, VoiceFiles]:
        try:
            entries = sorted(
                (path for path in self._root.iterdir() if path.is_dir()),
                key=lambda path: path.name.lower(),
            )
        except FileNotFoundError:
            entries = []
        except OSError as exc:
            logger.warning("Could not read pronunciation models: %s", exc)
            entries = []

        signature = tuple(
            (
                entry.name,
                _directory_mtime_ns(entry),
                _file_mtime_ns(entry / MANIFEST_NAME),
            )
            for entry in entries
        )
        if signature == self._signature and self._files is not None:
            return self._files

        files: dict[str, VoiceFiles] = {}
        for entry in entries:
            parsed = _read_voice(entry)
            if parsed is not None:
                files[parsed.id] = parsed
        self._signature = signature
        self._files = files
        return files


def _directory_mtime_ns(path: Path) -> int:
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return 0


def _file_mtime_ns(path: Path) -> int:
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return 0


def _read_voice(directory: Path) -> VoiceFiles | None:
    voice_id = directory.name
    if not VOICE_ID_PATTERN.fullmatch(voice_id):
        logger.warning("Ignoring pronunciation voice with invalid id: %s", voice_id)
        return None
    manifest_path = directory / MANIFEST_NAME
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        logger.info("Pronunciation voice %s has no manifest; ignored.", voice_id)
        return None
    except (OSError, ValueError) as exc:
        logger.warning("Ignoring pronunciation voice %s: %s", voice_id, exc)
        return None
    if not isinstance(manifest, dict):
        logger.warning("Ignoring pronunciation voice %s: bad manifest.", voice_id)
        return None

    engine = manifest.get("engine", "piper")
    if engine not in _SUPPORTED_ENGINES:
        logger.info("Pronunciation voice %s uses unsupported engine %r.", voice_id, engine)
        return None

    name = manifest.get("name")
    language = manifest.get("language")
    model_path = _single_model(directory)
    config_path = (
        Path(f"{model_path}.json") if model_path is not None else None
    )
    tokens = directory / "tokens.txt"
    data_dir = directory / "espeak-ng-data"
    if (
        not isinstance(name, str)
        or not name.strip()
        or not isinstance(language, str)
        or not language.strip()
        or model_path is None
        or config_path is None
        or not config_path.is_file()
        or not tokens.is_file()
        or not data_dir.is_dir()
    ):
        logger.warning("Ignoring incomplete pronunciation voice %s.", voice_id)
        return None

    sample_rate = _positive_int(manifest.get("sample_rate"), DEFAULT_SAMPLE_RATE)
    speaker = _non_negative_int(manifest.get("speaker"), 0)
    version = manifest.get("version")
    if not isinstance(version, str) or not version.strip():
        version = _fallback_version(model_path)
    return VoiceFiles(
        id=voice_id,
        name=unicodedata.normalize("NFC", name.strip()),
        language=language.strip(),
        sample_rate=sample_rate,
        speaker=speaker,
        model=model_path,
        config=config_path,
        tokens=tokens,
        data_dir=data_dir,
        version=version.strip(),
    )


def _single_model(directory: Path) -> Path | None:
    models = sorted(directory.glob("*.onnx"))
    return models[0] if len(models) == 1 else None


def _fallback_version(model_path: Path) -> str:
    try:
        stat = model_path.stat()
    except OSError:
        return "unknown"
    return f"{stat.st_size}-{stat.st_mtime_ns}"


def _positive_int(value: object, fallback: int) -> int:
    if isinstance(value, int) and value > 0:
        return value
    return fallback


def _non_negative_int(value: object, fallback: int) -> int:
    if isinstance(value, int) and value >= 0:
        return value
    return fallback
