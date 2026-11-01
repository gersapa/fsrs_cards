"""Desktop sidecar migration, schema preflight, and socket helpers."""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

import pytest

from fsrs_cards_api import desktop
from tests.support import sqlite_url


def test_migrations_dir_resolves_in_source_tree() -> None:
    assert (desktop.migrations_dir() / "env.py").is_file()


def test_migrate_creates_the_expected_schema_version(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    assert desktop.read_schema_version(url) is None

    desktop.migrate(url)

    assert desktop.read_schema_version(url) == desktop.EXPECTED_SCHEMA_VERSION
    assert desktop.EXPECTED_SCHEMA_VERSION == 8


def test_migrate_ignores_an_inherited_database_url(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    target = sqlite_url(tmp_path / "target.sqlite")
    inherited = sqlite_url(tmp_path / "inherited.sqlite")
    monkeypatch.setenv("DATABASE_URL", inherited)

    desktop.migrate(target)

    assert desktop.read_schema_version(target) == desktop.EXPECTED_SCHEMA_VERSION
    assert not (tmp_path / "inherited.sqlite").exists()
    assert os.environ["DATABASE_URL"] == inherited


def test_newer_library_schema_is_refused(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "newer.sqlite")
    connection = sqlite3.connect(tmp_path / "newer.sqlite")
    try:
        connection.execute("CREATE TABLE library_meta (schema_version INTEGER)")
        connection.execute("INSERT INTO library_meta (schema_version) VALUES (99)")
        connection.commit()
    finally:
        connection.close()

    assert desktop.read_schema_version(url) == 99
    with pytest.raises(RuntimeError, match="newer than this app supports"):
        desktop.assert_supported_schema(url)


def test_bind_socket_uses_an_ephemeral_port() -> None:
    sock = desktop.bind_socket("127.0.0.1", 0)
    try:
        assert sock.getsockname()[1] > 0
    finally:
        sock.close()
