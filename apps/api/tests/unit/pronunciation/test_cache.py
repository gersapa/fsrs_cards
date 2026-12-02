"""Unit tests for the pronunciation audio cache."""

from __future__ import annotations

from pathlib import Path
from uuid import UUID

from fsrs_cards_api.infrastructure.pronunciation.cache import DiskAudioCache

USER = UUID("00000000-0000-0000-0000-000000000001")
KEY = "a" * 64


def test_cache_round_trip(tmp_path: Path) -> None:
    cache = DiskAudioCache(tmp_path)

    assert cache.get(USER, "voice", KEY) is None
    cache.put(USER, "voice", KEY, b"wav")
    assert cache.get(USER, "voice", KEY) == b"wav"
    assert (tmp_path / str(USER) / "voice" / f"{KEY}.wav").is_file()


def test_cache_rejects_path_segments(tmp_path: Path) -> None:
    cache = DiskAudioCache(tmp_path)

    cache.put(USER, "../escape", KEY, b"wav")
    cache.put(USER, "voice", "../" + KEY, b"wav")

    assert list(tmp_path.rglob("*.wav")) == []


def test_cache_prunes_oldest_files(tmp_path: Path) -> None:
    cache = DiskAudioCache(tmp_path, max_files=2)
    for index, key in enumerate(("1" * 64, "2" * 64, "3" * 64)):
        cache.put(USER, "voice", key, bytes([index]))

    remaining = sorted(path.name for path in tmp_path.rglob("*.wav"))
    assert remaining == [f"{'2' * 64}.wav", f"{'3' * 64}.wav"]


def test_cache_prunes_by_size(tmp_path: Path) -> None:
    cache = DiskAudioCache(tmp_path, max_bytes=5)
    cache.put(USER, "voice", "1" * 64, b"1234")
    cache.put(USER, "voice", "2" * 64, b"5678")

    remaining = list(tmp_path.rglob("*.wav"))
    assert len(remaining) == 1
