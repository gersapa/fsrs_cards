"""Disposable on-disk cache for generated pronunciation audio."""

from __future__ import annotations

import logging
import os
import tempfile
from pathlib import Path

from fsrs_core.kernel.ids import UserId

logger = logging.getLogger(__name__)

MAX_BYTES = 25 * 1024 * 1024
MAX_FILES = 400


class DiskAudioCache:
    """Best-effort WAV cache partitioned by user and voice.

    Cache failures never fail a pronunciation request; the next synthesis
    simply regenerates the audio.
    """

    def __init__(
        self,
        root: Path,
        *,
        max_bytes: int = MAX_BYTES,
        max_files: int = MAX_FILES,
    ) -> None:
        self._root = root
        self._max_bytes = max_bytes
        self._max_files = max_files

    def get(self, user_id: UserId, voice_id: str, key: str) -> bytes | None:
        path = self._path(user_id, voice_id, key)
        if path is None:
            return None
        try:
            audio = path.read_bytes()
        except FileNotFoundError:
            return None
        except OSError as exc:
            logger.debug("Pronunciation cache read failed: %s", exc)
            return None
        try:
            os.utime(path, None)
        except OSError:
            pass
        return audio

    def put(
        self,
        user_id: UserId,
        voice_id: str,
        key: str,
        audio: bytes,
    ) -> None:
        path = self._path(user_id, voice_id, key)
        if path is None:
            return
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            handle, temp_name = tempfile.mkstemp(
                dir=path.parent,
                prefix=".tmp-",
                suffix=".wav",
            )
            try:
                with os.fdopen(handle, "wb") as temp:
                    temp.write(audio)
                os.replace(temp_name, path)
            except BaseException:
                try:
                    os.unlink(temp_name)
                except OSError:
                    pass
                raise
        except OSError as exc:
            logger.debug("Pronunciation cache write failed: %s", exc)
            return
        self._prune(user_id)

    def _path(self, user_id: UserId, voice_id: str, key: str) -> Path | None:
        if not _safe_segment(str(user_id)) or not _safe_segment(voice_id):
            return None
        if not _safe_segment(key):
            return None
        return self._root / str(user_id) / voice_id / f"{key}.wav"

    def _prune(self, user_id: UserId) -> None:
        directory = self._root / str(user_id)
        try:
            entries: list[tuple[float, int, Path]] = []
            for path in directory.rglob("*.wav"):
                try:
                    stat = path.stat()
                except OSError:
                    continue
                entries.append((stat.st_mtime, stat.st_size, path))
        except OSError:
            return
        if not entries:
            return

        total_bytes = sum(size for _, size, _ in entries)
        entries.sort(key=lambda item: item[0])
        remaining = len(entries)
        while entries and (
            remaining > self._max_files or total_bytes > self._max_bytes
        ):
            _, size, path = entries.pop(0)
            try:
                path.unlink()
            except OSError:
                continue
            remaining -= 1
            total_bytes -= size
        _remove_empty_dirs(directory)


def _safe_segment(value: str) -> bool:
    return bool(value) and value not in {".", ".."} and not any(
        separator in value for separator in ("/", "\\", "\0")
    )


def _remove_empty_dirs(directory: Path) -> None:
    for path in sorted(
        (candidate for candidate in directory.rglob("*") if candidate.is_dir()),
        key=lambda candidate: len(candidate.parts),
        reverse=True,
    ):
        try:
            path.rmdir()
        except OSError:
            pass
