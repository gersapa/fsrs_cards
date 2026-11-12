"""Sequential media snapshot merging preserves rename and tag edits."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

from fsrs_cards_api.infrastructure.backup.media import merge_media_databases

LIBRARY = "00000000-0000-0000-0000-000000000001"


def _database(
    path: Path,
    *,
    version: int,
    rows: list[tuple[str, str]],
    tags: dict[str, list[str]] | None = None,
) -> None:
    connection = sqlite3.connect(path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, ?, ?, '2026-11-10 09:00:00')",
            (version, LIBRARY),
        )
        connection.execute(
            "CREATE TABLE media_files (media_id TEXT PRIMARY KEY, user_id TEXT, "
            "sha256 TEXT, mime_type TEXT, original_name TEXT, byte_size INTEGER, "
            "width INTEGER, height INTEGER, content BLOB, storage_name TEXT, "
            "created_at TEXT, deleted_at TEXT)"
        )
        for media_id, name in rows:
            connection.execute(
                "INSERT INTO media_files VALUES (?, ?, ?, 'image/png', ?, 10, 1, 1, "
                "NULL, ?, '2026-11-10 09:00:00', NULL)",
                (
                    media_id,
                    "00000000-0000-0000-0000-000000000002",
                    media_id.replace("-", "").ljust(64, "0")[:64],
                    name,
                    f"2026/11/{media_id[:8]}-x.png",
                ),
            )
        if tags is not None:
            connection.execute(
                "CREATE TABLE media_tags (user_id TEXT, media_id TEXT, tag TEXT, "
                "created_at TEXT, PRIMARY KEY (user_id, media_id, tag))"
            )
            for media_id, names in tags.items():
                for tag in names:
                    connection.execute(
                        "INSERT INTO media_tags VALUES (?, ?, ?, "
                        "'2026-11-10 09:00:00')",
                        (
                            "00000000-0000-0000-0000-000000000002",
                            media_id,
                            tag,
                        ),
                    )
        connection.commit()
    finally:
        connection.close()


def _read(path: Path) -> tuple[dict[str, str], dict[str, list[str]], int]:
    connection = sqlite3.connect(path)
    try:
        names = dict(connection.execute("SELECT media_id, original_name FROM media_files"))
        grouped: dict[str, list[str]] = {}
        for media_id, tag in connection.execute(
            "SELECT media_id, tag FROM media_tags ORDER BY media_id, tag"
        ):
            grouped.setdefault(media_id, []).append(tag)
        version = connection.execute("SELECT schema_version FROM media_meta").fetchone()[0]
        return names, grouped, int(version)
    finally:
        connection.close()


def test_later_snapshot_wins_for_names_and_tags(tmp_path: Path) -> None:
    shared = str(uuid4())
    only_a = str(uuid4())
    only_b = str(uuid4())
    before = tmp_path / "before.sqlite"
    after = tmp_path / "after.sqlite"
    target = tmp_path / "merged.sqlite"
    _database(
        before,
        version=3,
        rows=[(shared, "old.png"), (only_a, "only-a.png")],
        tags={shared: ["old", "keep"], only_a: ["a"]},
    )
    _database(
        after,
        version=3,
        rows=[(shared, "new.png"), (only_b, "only-b.png")],
        tags={shared: ["keep", "new"], only_b: []},
    )

    merge_media_databases(target, [before, after])

    names, tags, version = _read(target)
    assert names == {
        shared: "new.png",
        only_a: "only-a.png",
        only_b: "only-b.png",
    }
    assert tags[shared] == ["keep", "new"]
    assert tags[only_a] == ["a"]
    assert tags.get(only_b, []) == []
    assert version == 3


def test_b_snapshot_without_tags_clears_the_earlier_set(tmp_path: Path) -> None:
    media_id = str(uuid4())
    before = tmp_path / "before.sqlite"
    after = tmp_path / "after.sqlite"
    target = tmp_path / "merged.sqlite"
    _database(
        before,
        version=3,
        rows=[(media_id, "old.png")],
        tags={media_id: ["old-tag"]},
    )
    _database(after, version=3, rows=[(media_id, "new.png")], tags={media_id: []})

    merge_media_databases(target, [before, after])

    names, tags, _version = _read(target)
    assert names[media_id] == "new.png"
    assert tags.get(media_id, []) == []


def test_legacy_snapshot_without_a_tag_table_is_tolerated(tmp_path: Path) -> None:
    shared = str(uuid4())
    before = tmp_path / "before.sqlite"
    after = tmp_path / "after.sqlite"
    target = tmp_path / "merged.sqlite"
    _database(before, version=2, rows=[(shared, "old.png")], tags={shared: ["keep"]})
    _database(after, version=2, rows=[(shared, "new.png")], tags=None)

    merge_media_databases(target, [before, after])

    names, tags, version = _read(target)
    assert names[shared] == "new.png"
    assert tags[shared] == ["keep"]
    assert version == 2


def test_later_snapshot_wins_for_deleted_at(tmp_path: Path) -> None:
    deleted_later = str(uuid4())
    restored_later = str(uuid4())
    before = tmp_path / "before.sqlite"
    after = tmp_path / "after.sqlite"
    target = tmp_path / "merged.sqlite"
    _database(
        before,
        version=4,
        rows=[(deleted_later, "shared.png"), (restored_later, "restored.png")],
    )
    _database(
        after,
        version=4,
        rows=[(deleted_later, "shared.png"), (restored_later, "restored.png")],
    )
    connection = sqlite3.connect(before)
    try:
        connection.execute(
            "UPDATE media_files SET deleted_at = '2026-11-10 09:00:00' "
            "WHERE media_id = ?",
            (restored_later,),
        )
        connection.commit()
    finally:
        connection.close()
    connection = sqlite3.connect(after)
    try:
        connection.execute(
            "UPDATE media_files SET deleted_at = '2026-11-11 10:00:00' "
            "WHERE media_id = ?",
            (deleted_later,),
        )
        connection.commit()
    finally:
        connection.close()

    merge_media_databases(target, [before, after])

    connection = sqlite3.connect(target)
    try:
        states = dict(
            connection.execute("SELECT media_id, deleted_at FROM media_files")
        )
    finally:
        connection.close()
    assert states[deleted_later] == "2026-11-11 10:00:00"
    assert states[restored_later] is None


def test_later_snapshot_wins_for_duration(tmp_path: Path) -> None:
    shared = str(uuid4())
    before = tmp_path / "before.sqlite"
    after = tmp_path / "after.sqlite"
    target = tmp_path / "merged.sqlite"
    _database(before, version=5, rows=[(shared, "clip.mp4")])
    _database(after, version=5, rows=[(shared, "clip.mp4")])
    for path, duration in ((before, 1000), (after, 2500)):
        connection = sqlite3.connect(path)
        try:
            connection.execute(
                "ALTER TABLE media_files ADD COLUMN duration_ms INTEGER"
            )
            connection.execute(
                "UPDATE media_files SET duration_ms = ? WHERE media_id = ?",
                (duration, shared),
            )
            connection.commit()
        finally:
            connection.close()

    merge_media_databases(target, [before, after])

    connection = sqlite3.connect(target)
    try:
        assert connection.execute(
            "SELECT duration_ms FROM media_files WHERE media_id = ?",
            (shared,),
        ).fetchone() == (2500,)
        version = connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone()[0]
    finally:
        connection.close()
    assert version == 5
