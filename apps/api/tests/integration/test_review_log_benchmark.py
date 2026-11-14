"""Tests for the read-only review-log benchmark harness."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION

API_ROOT = Path(__file__).resolve().parents[2]
SCRIPT = API_ROOT / "scripts" / "benchmark_review_logs.py"


def _load_harness() -> ModuleType:
    spec = importlib.util.spec_from_file_location("benchmark_review_logs", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_build_is_deterministic_and_measure_is_read_only(tmp_path: Path) -> None:
    harness = _load_harness()
    first = tmp_path / "first" / "library.sqlite"
    second = tmp_path / "second" / "library.sqlite"

    harness.build_database(first, logs=2_000, seed=42)
    report = harness.measure_database(first)
    assert report["rows"] == 2_000
    assert report["schema_version"] == EXPECTED_SCHEMA_VERSION
    assert report["bytes_per_log"] > 0
    assert report["logical_table_bytes_per_log"] > 0

    before = _digest(first)
    again = harness.measure_database(first)
    assert _digest(first) == before
    assert again["bytes_per_log"] == report["bytes_per_log"]

    harness.build_database(second, logs=2_000, seed=42)
    other = harness.measure_database(second)
    assert other["bytes_per_log"] == report["bytes_per_log"]


def test_benchmark_reports_query_plans(tmp_path: Path) -> None:
    harness = _load_harness()
    db_path = tmp_path / "library.sqlite"
    harness.build_database(db_path, logs=2_000, seed=42)

    report = harness.benchmark_database(db_path, repeats=3)

    assert report["rows"] == 2_000
    assert set(report["paths"]) == {
        "daily_slot",
        "retention_no_learning",
        "retention_all",
        "list_for_card",
        "list_for_user",
        "browser_500",
    }
    for path in report["paths"].values():
        assert path["p95_ms"] >= path["p50_ms"] >= 0
        assert path["plan"]


def test_compare_reports_enforces_both_gates() -> None:
    harness = _load_harness()
    baseline = {
        "bytes_per_log": 849.3,
        "paths": {"daily_slot": {"p95_ms": 2.0}},
    }
    passing = {
        "bytes_per_log": 661.6,
        "paths": {"daily_slot": {"p95_ms": 2.2}},
    }
    failing = {
        "bytes_per_log": 700.0,
        "paths": {"daily_slot": {"p95_ms": 3.0}},
    }

    result = harness.compare_reports(
        baseline,
        passing,
        max_bytes_per_log=679.0,
        max_p95_ratio=1.2,
    )
    assert result["pass"] is True

    result = harness.compare_reports(
        baseline,
        failing,
        max_bytes_per_log=679.0,
        max_p95_ratio=1.2,
    )
    assert result["pass"] is False
    assert {check["name"] for check in result["checks"]} == {
        "bytes_per_log",
        "p95:daily_slot",
    }


def test_uuid_closure_is_read_only(tmp_path: Path) -> None:
    harness = _load_harness()
    db_path = tmp_path / "library.sqlite"
    harness.build_database(db_path, logs=200, seed=42)
    before = _digest(db_path)

    report = harness.uuid_closure(db_path)

    assert _digest(db_path) == before
    assert report["tables"] > 0
    assert report["columns"] >= report["tables"]
    assert isinstance(report["details"], dict)
    assert isinstance(json.dumps(report), str)
