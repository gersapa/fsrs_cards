"""Migration 0066 adds the per-user Revision Simulator defaults table."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-12-01 12:00:00.000000"


def _seed_user(connection: sqlite3.Connection) -> str:
    user_id = uuid4().hex
    connection.execute(
        "insert into users (user_id, display_name, is_local, created_at, updated_at) "
        "values (?, 'Simulator', 1, ?, ?)",
        (user_id, NOW, NOW),
    )
    return user_id


def test_revision_simulator_defaults_table(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    config = alembic_config(url)
    command.upgrade(config, "0065_retire_exam_planner")
    with sqlite3.connect(path) as connection:
        user_id = _seed_user(connection)

    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {
            row[1]: row
            for row in connection.execute(
                "pragma table_info(revision_simulator_defaults)"
            )
        }
        assert set(columns) == {
            "user_id",
            "source",
            "config_schema_version",
            "config",
            "updated_at",
        }
        assert columns["user_id"][5] == 1
        assert columns["source"][5] == 2
        assert columns["config"][3] == 1
        table_sql = connection.execute(
            "select sql from sqlite_master "
            "where name = 'revision_simulator_defaults'"
        ).fetchone()[0]
        assert "ck_revision_simulator_defaults_source" in table_sql
        assert "ck_revision_simulator_defaults_config_schema_version" in table_sql
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 68
        connection.execute(
            "insert into revision_simulator_defaults "
            "(user_id, source, config_schema_version, config, updated_at) "
            "values (?, 'synthetic', 1, ?, ?)",
            (user_id, json.dumps({"days": 10, "tiers": []}), NOW),
        )
        stored = connection.execute(
            "select config, config_schema_version from revision_simulator_defaults "
            "where user_id = ? and source = 'synthetic'",
            (user_id,),
        ).fetchone()
        assert json.loads(stored[0]) == {"days": 10, "tiers": []}
        assert stored[1] == 1

    command.downgrade(config, "0065_retire_exam_planner")

    with sqlite3.connect(path) as connection:
        tables = {
            str(row[0])
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "revision_simulator_defaults" not in tables
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 63
