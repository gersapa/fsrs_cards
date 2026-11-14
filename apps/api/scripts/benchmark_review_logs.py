"""Measure review-log storage and query performance on a synthetic library.

The fixture is built through the real Alembic schema, then populated with
deterministic review rows. Only ``review_logs`` and its indexes are measured;
parent rows are intentionally omitted and foreign keys are disabled during the
synthetic build because the harness compares physical log storage and query
plans, not library integrity.

Typical use:

    uv run python scripts/benchmark_review_logs.py build --dir .bench/head
    uv run python scripts/benchmark_review_logs.py report \\
        --db .bench/head/library.sqlite --json baseline.json

    uv run python scripts/benchmark_review_logs.py build --dir .bench/candidate \\
        --revision 0045_review_log_compact
    uv run python scripts/benchmark_review_logs.py report \\
        --db .bench/candidate/library.sqlite --json candidate.json
    uv run python scripts/benchmark_review_logs.py compare baseline.json candidate.json

The output is JSON. ``report`` combines storage measurements and query timings;
``measure`` and ``bench`` run only one side.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import sqlite3
import statistics
import subprocess
import time
from collections.abc import Iterator, Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_DNS, uuid5

from alembic import command
from alembic.config import Config

API_ROOT = Path(__file__).resolve().parents[1]
EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
EPOCH_DATE = date(1970, 1, 1)
START = datetime(2025, 11, 1, 8, 0, 0, tzinfo=UTC)
CARDS = 400
SECONDS_PER_SLOT = 100
DEFAULT_LOGS = 146_000
DEFAULT_SEED = 42
DEFAULT_REPEATS = 50


def _alembic_config(url: str) -> Config:
    config = Config(str(API_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(API_ROOT / "migrations"))
    config.set_main_option("sqlalchemy.url", url)
    return config


def _sqlite_url(path: Path) -> str:
    return f"sqlite+pysqlite:///{path.as_posix()}"


def _open_read_only(path: Path) -> sqlite3.Connection:
    connection = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    connection.execute("PRAGMA query_only=ON")
    return connection


def _remove_database(path: Path) -> None:
    for suffix in ("", "-wal", "-shm"):
        candidate = Path(f"{path}{suffix}")
        if candidate.exists():
            candidate.unlink()


def build_database(
    db_path: Path,
    *,
    revision: str = "head",
    logs: int = DEFAULT_LOGS,
    seed: int = DEFAULT_SEED,
) -> dict[str, Any]:
    """Build a deterministic synthetic library at an Alembic revision."""
    if logs < 1:
        raise ValueError("logs must be positive")
    if db_path.exists():
        raise FileExistsError(f"{db_path} already exists; remove it or use --force")
    db_path.parent.mkdir(parents=True, exist_ok=True)
    command.upgrade(_alembic_config(_sqlite_url(db_path)), revision)
    connection = sqlite3.connect(db_path)
    try:
        connection.execute("PRAGMA foreign_keys=OFF")
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA synchronous=OFF")
        columns = _review_log_columns(connection)
        placeholders = ", ".join(f":{column}" for column in columns)
        insert_sql = (
            f"INSERT INTO review_logs ({', '.join(columns)}) VALUES ({placeholders})"
        )
        batch: list[dict[str, Any]] = []
        for row in _iter_rows(seed, logs, _review_log_types(connection)):
            batch.append(row)
            if len(batch) >= 10_000:
                connection.executemany(insert_sql, batch)
                batch.clear()
        if batch:
            connection.executemany(insert_sql, batch)
        connection.commit()
        connection.execute("ANALYZE review_logs")
        connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        connection.commit()
    finally:
        connection.close()
    return measure_database(db_path)


def report_database(db_path: Path, *, repeats: int = DEFAULT_REPEATS) -> dict[str, Any]:
    """Measure storage and query timings for one database."""
    report = measure_database(db_path)
    benchmark = benchmark_database(db_path, repeats=repeats)
    report["paths"] = benchmark["paths"]
    report["list_for_user_window_rows"] = benchmark["list_for_user_window_rows"]
    return report


def measure_database(db_path: Path) -> dict[str, Any]:
    """Read-only storage report for ``review_logs`` and its indexes."""
    connection = _open_read_only(db_path)
    try:
        rows = int(connection.execute("SELECT COUNT(*) FROM review_logs").fetchone()[0])
        schema_version = int(
            connection.execute("SELECT schema_version FROM library_meta").fetchone()[0]
        )
        page_size = int(connection.execute("PRAGMA page_size").fetchone()[0])
        page_count = int(connection.execute("PRAGMA page_count").fetchone()[0])
        freelist_count = int(connection.execute("PRAGMA freelist_count").fetchone()[0])
        journal_mode = str(connection.execute("PRAGMA journal_mode").fetchone()[0])
        logical_table = _logical_record_bytes(connection)
        objects = _dbstat_objects(db_path)
    finally:
        connection.close()

    file_bytes = db_path.stat().st_size
    wal_path = Path(f"{db_path}-wal")
    shm_path = Path(f"{db_path}-shm")
    wal_bytes = wal_path.stat().st_size if wal_path.exists() else 0
    shm_bytes = shm_path.stat().st_size if shm_path.exists() else 0

    table_bytes: int | None = None
    index_bytes: int | None = None
    total_bytes: int | None = None
    if objects is not None:
        table_bytes = sum(
            int(item["bytes"]) for item in objects if item["name"] == "review_logs"
        )
        index_bytes = sum(
            int(item["bytes"]) for item in objects if item["name"] != "review_logs"
        )
        total_bytes = table_bytes + index_bytes

    if rows:
        bytes_per_log = (
            (total_bytes / rows) if total_bytes is not None else logical_table
        )
        table_per_log = (
            (table_bytes / rows) if table_bytes is not None else logical_table
        )
        index_per_log = (index_bytes / rows) if index_bytes is not None else None
    else:
        bytes_per_log = 0.0
        table_per_log = 0.0
        index_per_log = None

    return {
        "db": str(db_path),
        "rows": rows,
        "schema_version": schema_version,
        "file_bytes": file_bytes,
        "wal_bytes": wal_bytes,
        "shm_bytes": shm_bytes,
        "page_size": page_size,
        "page_count": page_count,
        "freelist_count": freelist_count,
        "journal_mode": journal_mode,
        "dbstat_available": objects is not None,
        "objects": objects or [],
        "review_logs_bytes": total_bytes,
        "table_bytes": table_bytes,
        "index_bytes": index_bytes,
        "bytes_per_log": round(bytes_per_log, 2),
        "table_bytes_per_log": round(table_per_log, 2),
        "index_bytes_per_log": (
            round(index_per_log, 2) if index_per_log is not None else None
        ),
        "logical_table_bytes_per_log": round(logical_table, 2),
        "annual_mb_at_400_per_day": round(
            bytes_per_log * 400 * 365 / 1_000_000, 2
        ),
    }


def benchmark_database(
    db_path: Path, *, repeats: int = DEFAULT_REPEATS
) -> dict[str, Any]:
    """Time the hot review-log queries and capture their query plans."""
    if repeats < 1:
        raise ValueError("repeats must be positive")
    connection = _open_read_only(db_path)
    try:
        row = connection.execute(
            "SELECT user_id, preset_id, card_id, study_day, review_time "
            "FROM review_logs ORDER BY review_time LIMIT 1"
        ).fetchone()
        if row is None:
            raise ValueError("the database has no review_logs rows")
        user_id, preset_id, card_id, study_day, review_time = row
        first_time = review_time
        total_rows = int(
            connection.execute("SELECT COUNT(*) FROM review_logs").fetchone()[0]
        )
        window_rows = min(total_rows - 1, 12_000)
        window_end = connection.execute(
            "SELECT review_time FROM review_logs ORDER BY review_time "
            "LIMIT 1 OFFSET ?",
            (window_rows,),
        ).fetchone()[0]
        card_ids = [
            item[0]
            for item in connection.execute(
                "SELECT DISTINCT card_id FROM review_logs LIMIT 500"
            ).fetchall()
        ]
        has_session_items = (
            connection.execute(
                "SELECT 1 FROM sqlite_master "
                "WHERE type='table' AND name='review_session_items'"
            ).fetchone()
            is not None
        )
        paths = {
            "daily_slot": _measure_query(
                connection,
                _daily_slot_sql(has_session_items),
                (user_id, preset_id, 2, study_day),
                repeats,
            ),
            "retention_no_learning": _measure_query(
                connection,
                "SELECT rating, COUNT(*) FROM review_logs "
                "WHERE user_id=? AND preset_id=? AND study_day>=? AND study_day<=? "
                "AND state_before=2 GROUP BY rating",
                (user_id, preset_id, study_day, study_day),
                repeats,
            ),
            "retention_all": _measure_query(
                connection,
                "SELECT rating, COUNT(*) FROM review_logs "
                "WHERE user_id=? AND preset_id=? AND study_day>=? AND study_day<=? "
                "GROUP BY rating",
                (user_id, preset_id, study_day, study_day),
                repeats,
            ),
            "list_for_card": _measure_query(
                connection,
                "SELECT * FROM review_logs WHERE user_id=? AND card_id=? "
                "ORDER BY review_time DESC, log_id DESC LIMIT 50",
                (user_id, card_id),
                repeats,
            ),
            "list_for_user": _measure_query(
                connection,
                "SELECT * FROM review_logs WHERE user_id=? "
                "AND review_time>=? AND review_time<? "
                "ORDER BY review_time, log_id LIMIT 100",
                (user_id, first_time, window_end),
                repeats,
            ),
            "browser_500": _measure_query(
                connection,
                "SELECT card_id, MIN(review_time), MIN(study_day), MAX(study_day), "
                "SUM(CASE WHEN state_before IN (2, 3) THEN 1 ELSE 0 END), "
                "SUM(duration_ms), COUNT(duration_ms) FROM review_logs "
                "WHERE user_id=? AND card_id IN ("
                + ", ".join("?" for _ in card_ids)
                + ") GROUP BY card_id",
                (user_id, *card_ids),
                repeats,
            ),
        }
        schema_version = int(
            connection.execute("SELECT schema_version FROM library_meta").fetchone()[0]
        )
        rows = total_rows
    finally:
        connection.close()
    return {
        "db": str(db_path),
        "rows": rows,
        "schema_version": schema_version,
        "list_for_user_window_rows": window_rows,
        "paths": paths,
    }


def compare_reports(
    baseline: Mapping[str, Any],
    candidate: Mapping[str, Any],
    *,
    max_bytes_per_log: float,
    max_p95_ratio: float,
    noise_floor_ms: float = 0.0,
) -> dict[str, Any]:
    """Compare two reports and return a machine-readable pass/fail result."""
    checks: list[dict[str, Any]] = []
    candidate_bytes = candidate.get("bytes_per_log")
    checks.append(
        {
            "name": "bytes_per_log",
            "baseline": baseline.get("bytes_per_log"),
            "candidate": candidate_bytes,
            "limit": max_bytes_per_log,
            "pass": candidate_bytes is not None
            and float(candidate_bytes) <= max_bytes_per_log,
        }
    )
    baseline_paths = baseline.get("paths") or {}
    candidate_paths = candidate.get("paths") or {}
    for name, base in baseline_paths.items():
        other = candidate_paths.get(name)
        if not isinstance(base, Mapping) or not isinstance(other, Mapping):
            continue
        base_p95 = base.get("p95_ms")
        other_p95 = other.get("p95_ms")
        if base_p95 is None or other_p95 is None:
            continue
        limit = float(base_p95) * max_p95_ratio + noise_floor_ms
        checks.append(
            {
                "name": f"p95:{name}",
                "baseline": base_p95,
                "candidate": other_p95,
                "limit": round(limit, 3),
                "pass": float(other_p95) <= limit,
            }
        )
    return {"pass": all(check["pass"] for check in checks), "checks": checks}


def uuid_closure(db_path: Path) -> dict[str, Any]:
    """Read-only estimate of the UUID key graph in a library."""
    connection = _open_read_only(db_path)
    try:
        tables = [
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            )
        ]
        uuid_columns: dict[str, list[str]] = {}
        for table in tables:
            columns = [
                (row[1], str(row[2]).upper())
                for row in connection.execute(
                    f"PRAGMA table_info({_quote_identifier(table)})"
                )
            ]
            found = [
                name
                for name, declared in columns
                if declared == "CHAR(32)" or declared == "UUID"
            ]
            if found:
                uuid_columns[table] = found
        indexes = connection.execute(
            "SELECT name, tbl_name, sql FROM sqlite_master "
            "WHERE type='index' AND sql IS NOT NULL"
        ).fetchall()
        uuid_indexes: list[str] = []
        for name, table, sql in indexes:
            columns = uuid_columns.get(table, [])
            if any(column in sql for column in columns):
                uuid_indexes.append(name)
    finally:
        connection.close()
    return {
        "tables": len(uuid_columns),
        "columns": sum(len(columns) for columns in uuid_columns.values()),
        "indexes": len(uuid_indexes),
        "details": uuid_columns,
        "index_names": uuid_indexes,
    }


def _review_log_columns(connection: sqlite3.Connection) -> list[str]:
    return [row[1] for row in connection.execute("PRAGMA table_info(review_logs)")]


def _review_log_types(connection: sqlite3.Connection) -> dict[str, str]:
    return {
        row[1]: str(row[2]).upper()
        for row in connection.execute("PRAGMA table_info(review_logs)")
    }


def _iter_rows(
    seed: int, count: int, types: Mapping[str, str]
) -> Iterator[dict[str, Any]]:
    rng = random.Random(seed)
    user_id = uuid5(NAMESPACE_DNS, f"review-log-bench-user-{seed}").hex
    preset_id = uuid5(NAMESPACE_DNS, f"review-log-bench-preset-{seed}").hex
    card_ids = [
        uuid5(NAMESPACE_DNS, f"review-log-bench-card-{seed}-{index}").hex
        for index in range(CARDS)
    ]
    parameters_hash = hashlib.sha256(f"review-log-bench-{seed}".encode()).hexdigest()[
        :16
    ]
    compact_time = "INT" in types.get("review_time", "")
    compact_day = "INT" in types.get("study_day", "")
    compact_retention = "INT" in types.get("retention_source", "")
    blob_log_id = "BLOB" in types.get("log_id", "")
    for index in range(count):
        day = index // CARDS
        slot = index % CARDS
        card_id = card_ids[slot]
        sequence = day
        review_time = START + timedelta(days=day, seconds=slot * SECONDS_PER_SLOT)
        study_day = review_time.date()
        if sequence == 0:
            state_before, step_before = 0, 0
            stability_before = difficulty_before = None
            state_after, step_after = 1, 0
        elif sequence == 1:
            state_before, step_before = 1, 0
            stability_before = 0.5 + slot / 100
            difficulty_before = 5.0 + slot / 100
            state_after, step_after = 2, None
        else:
            state_before, step_before = 2, None
            stability_before = 5.0 + slot / 100
            difficulty_before = 5.0 + slot / 100
            if rng.random() < 0.1:
                state_after, step_after = 3, 0
            else:
                state_after, step_after = 2, None
        if state_after == 2:
            interval_days = rng.randint(1, 365)
            interval_seconds = interval_days * 86_400
        else:
            interval_days = 0
            interval_seconds = rng.choice((60, 600, 1200))
        created_at = review_time
        if index % 997 == 0:
            created_at = review_time + timedelta(hours=1)
        stored_day = study_day
        if index % 1499 == 0 and study_day > EPOCH_DATE:
            stored_day = study_day - timedelta(days=1)
        log_uuid = uuid5(NAMESPACE_DNS, f"review-log-bench-log-{seed}-{index}")
        yield {
            "log_id": log_uuid.bytes if blob_log_id else log_uuid.hex,
            "user_id": user_id,
            "card_id": card_id,
            "preset_id": preset_id,
            "preset_version": 1,
            "sequence": sequence,
            "parameters_hash": parameters_hash,
            "rating": rng.randint(1, 4),
            "review_time": _encode_time(review_time, compact_time),
            "study_day": _encode_day(stored_day, compact_day),
            "timezone": "UTC",
            "day_start_hour": 4,
            "utc_offset_minutes": 0,
            "elapsed_study_days": 0 if sequence == 0 else rng.randint(1, 30),
            "elapsed_engine_days": 0 if sequence == 0 else rng.randint(1, 30),
            "effective_desired_retention": 0.9,
            "retention_source": _encode_retention(
                "card" if rng.random() < 0.05 else "preset", compact_retention
            ),
            "state_before": state_before,
            "step_before": step_before,
            "stability_before": stability_before,
            "difficulty_before": difficulty_before,
            "state_after": state_after,
            "step_after": step_after,
            "stability_after": 10.0 + slot / 100,
            "difficulty_after": 5.0 + slot / 100,
            "scheduled_interval_days": interval_days,
            "scheduled_interval_seconds": interval_seconds,
            "duration_ms": None if index % 37 == 0 else rng.randint(2_000, 30_000),
            "created_at": _encode_time(created_at, compact_time),
        }


def _encode_time(value: datetime, compact: bool) -> str | int:
    if compact:
        delta = value - EPOCH
        return (
            delta.days * 86_400_000_000
            + delta.seconds * 1_000_000
            + delta.microseconds
        )
    return value.strftime("%Y-%m-%d %H:%M:%S.%f")


def _encode_day(value: date, compact: bool) -> str | int:
    if compact:
        return (value - EPOCH_DATE).days
    return value.isoformat()


def _encode_retention(value: str, compact: bool) -> str | int:
    if compact:
        return {"card": 0, "deck": 1, "preset": 2}[value]
    return value


def _daily_slot_sql(has_session_items: bool) -> str:
    sql = (
        "SELECT COUNT(*) FROM review_logs WHERE user_id=? AND preset_id=? "
        "AND state_before=? AND study_day=?"
    )
    if has_session_items:
        sql += (
            " AND NOT EXISTS (SELECT 1 FROM review_session_items item "
            "WHERE item.user_id = review_logs.user_id "
            "AND item.log_id = review_logs.log_id "
            "AND item.source_kind IN ('ahead', 'filtered'))"
        )
    return sql


def _measure_query(
    connection: sqlite3.Connection,
    sql: str,
    params: Sequence[Any],
    repeats: int,
) -> dict[str, Any]:
    plan = [
        row[-1]
        for row in connection.execute("EXPLAIN QUERY PLAN " + sql, params).fetchall()
    ]
    connection.execute(sql, params).fetchall()
    timings: list[float] = []
    for _ in range(repeats):
        started = time.perf_counter()
        connection.execute(sql, params).fetchall()
        timings.append((time.perf_counter() - started) * 1_000)
    timings.sort()
    p95_index = min(len(timings) - 1, max(0, round(0.95 * (len(timings) - 1))))
    return {
        "p50_ms": round(statistics.median(timings), 3),
        "p95_ms": round(timings[p95_index], 3),
        "plan": plan,
    }


def _dbstat_objects(db_path: Path) -> list[dict[str, Any]] | None:
    executable = shutil.which("sqlite3")
    if executable is None:
        return None
    sql = (
        "SELECT name, SUM(pgsize), COUNT(*) FROM dbstat "
        "WHERE name='review_logs' OR name LIKE '%review_logs%' "
        "GROUP BY name ORDER BY name;"
    )
    try:
        result = subprocess.run(
            [executable, "-readonly", str(db_path), sql],
            capture_output=True,
            check=False,
            text=True,
            timeout=120,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0 or "no such table: dbstat" in result.stderr:
        return None
    objects: list[dict[str, Any]] = []
    for line in result.stdout.splitlines():
        parts = line.split("|")
        if len(parts) != 3:
            continue
        try:
            objects.append(
                {"name": parts[0], "bytes": int(parts[1]), "pages": int(parts[2])}
            )
        except ValueError:
            continue
    return objects or None


def _logical_record_bytes(connection: sqlite3.Connection) -> float:
    cursor = connection.execute("SELECT * FROM review_logs")
    rows = cursor.fetchall()
    if not rows:
        return 0.0
    total = 0
    for row in rows:
        serial_types: list[int] = []
        payload = 0
        for value in row:
            serial_type, length = _serial_type(value)
            serial_types.append(serial_type)
            payload += length
        header_length = sum(_varint_length(item) for item in serial_types)
        total += _varint_length(header_length) + header_length + payload
    return total / len(rows)


def _serial_type(value: Any) -> tuple[int, int]:
    if value is None:
        return 0, 0
    if isinstance(value, int):
        if value == 0:
            return 8, 0
        if value == 1:
            return 9, 0
        if -128 <= value <= 127:
            return 1, 1
        if -32_768 <= value <= 32_767:
            return 2, 2
        if -8_388_608 <= value <= 8_388_607:
            return 3, 3
        if -2_147_483_648 <= value <= 2_147_483_647:
            return 4, 4
        if -140_737_488_355_328 <= value <= 140_737_488_355_327:
            return 5, 6
        return 6, 8
    if isinstance(value, float):
        return 7, 8
    if isinstance(value, bytes):
        return 12 + 2 * len(value), len(value)
    if isinstance(value, str):
        length = len(value.encode("utf-8"))
        return 13 + 2 * length, length
    raise TypeError(f"unsupported SQLite value: {type(value)!r}")


def _varint_length(value: int) -> int:
    if value < 0:
        raise ValueError("SQLite varints are non-negative")
    if value < 0x80:
        return 1
    if value < 0x4000:
        return 2
    if value < 0x200000:
        return 3
    if value < 0x10000000:
        return 4
    if value < 0x800000000:
        return 5
    if value < 0x40000000000:
        return 6
    if value < 0x2000000000000:
        return 7
    if value < 0x100000000000000:
        return 8
    return 9


def _quote_identifier(value: str) -> str:
    return '"' + value.replace('"', '""') + '"'


def _write_json(value: Mapping[str, Any], path: Path | None) -> None:
    text = json.dumps(value, indent=2, sort_keys=True)
    if path is None:
        print(text)
    else:
        path.write_text(text + "\n", encoding="utf-8")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)

    build = subcommands.add_parser("build", help="build a deterministic fixture")
    build.add_argument("--dir", type=Path, required=True)
    build.add_argument("--revision", default="head")
    build.add_argument("--logs", type=int, default=DEFAULT_LOGS)
    build.add_argument("--seed", type=int, default=DEFAULT_SEED)
    build.add_argument("--force", action="store_true")

    measure = subcommands.add_parser("measure", help="measure storage")
    measure.add_argument("--db", type=Path, required=True)
    measure.add_argument("--json", type=Path)

    bench = subcommands.add_parser("bench", help="time hot queries")
    bench.add_argument("--db", type=Path, required=True)
    bench.add_argument("--repeats", type=int, default=DEFAULT_REPEATS)
    bench.add_argument("--json", type=Path)

    report = subcommands.add_parser("report", help="measure storage and time queries")
    report.add_argument("--db", type=Path, required=True)
    report.add_argument("--repeats", type=int, default=DEFAULT_REPEATS)
    report.add_argument("--json", type=Path)

    compare = subcommands.add_parser("compare", help="compare two reports")
    compare.add_argument("baseline", type=Path)
    compare.add_argument("candidate", type=Path)
    compare.add_argument("--max-bytes-per-log", type=float, default=679.0)
    compare.add_argument("--max-p95-ratio", type=float, default=1.2)
    compare.add_argument("--noise-floor-ms", type=float, default=1.0)

    closure = subcommands.add_parser(
        "uuid-closure", help="count the UUID key graph"
    )
    closure.add_argument("--db", type=Path, required=True)
    closure.add_argument("--json", type=Path)

    args = parser.parse_args(argv)
    if args.command == "build":
        db_path = args.dir / "library.sqlite"
        if args.force:
            _remove_database(db_path)
        deployment = build_database(
            db_path, revision=args.revision, logs=args.logs, seed=args.seed
        )
        _write_json(deployment, None)
        return 0
    if args.command == "measure":
        _write_json(measure_database(args.db), args.json)
        return 0
    if args.command == "bench":
        _write_json(benchmark_database(args.db, repeats=args.repeats), args.json)
        return 0
    if args.command == "report":
        _write_json(report_database(args.db, repeats=args.repeats), args.json)
        return 0
    if args.command == "compare":
        baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
        candidate = json.loads(args.candidate.read_text(encoding="utf-8"))
        result = compare_reports(
            baseline,
            candidate,
            max_bytes_per_log=args.max_bytes_per_log,
            max_p95_ratio=args.max_p95_ratio,
            noise_floor_ms=args.noise_floor_ms,
        )
        _write_json(result, None)
        return 0 if result["pass"] else 1
    if args.command == "uuid-closure":
        _write_json(uuid_closure(args.db), args.json)
        return 0
    parser.error(f"unknown command: {args.command}")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
