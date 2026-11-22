"""Enforce one ordering rule for every review-log read.

Review logs order by ``(review_time, sequence, log_id)``. ``sequence`` is the
card's append order and is unique per card, so it settles a timestamp tie;
``log_id`` settles the remaining tie across cards. A local order that omits
``sequence`` lets a shared clock instant decide the result arbitrarily.
"""

from __future__ import annotations

import ast
from pathlib import Path

SRC = Path(__file__).resolve().parents[2] / "src" / "fsrs_cards_api"


def _call_segments(source: str, tree: ast.AST, name: str) -> list[str]:
    segments: list[str] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        function = node.func
        called = (
            function.id
            if isinstance(function, ast.Name)
            else function.attr
            if isinstance(function, ast.Attribute)
            else None
        )
        if called == name:
            segments.append(ast.get_source_segment(source, node) or "")
    return segments


def _sql_violations() -> list[str]:
    found: list[str] = []
    for path in sorted(SRC.rglob("*.py")):
        source = path.read_text(encoding="utf-8")
        tree = ast.parse(source)
        for segment in _call_segments(source, tree, "order_by"):
            if "review_time" in segment and "review_logs" in segment:
                found.append(str(path.relative_to(SRC)))
    return found


def _python_violations() -> list[str]:
    found: list[str] = []
    for path in sorted(SRC.rglob("*.py")):
        source = path.read_text(encoding="utf-8")
        tree = ast.parse(source)
        for name in ("sorted", "sort"):
            for segment in _call_segments(source, tree, name):
                if "review_time" in segment and "review_log_sort_key" not in segment:
                    found.append(str(path.relative_to(SRC)))
    return found


def test_review_log_sql_reads_use_the_shared_order() -> None:
    violations = _sql_violations()
    assert not violations, (
        "Review-log ORDER BY must use review_log_order() from "
        f"fsrs_adapter/review_order.py; found local orders in: {violations}"
    )


def test_review_log_python_sorts_use_the_shared_key() -> None:
    violations = _python_violations()
    assert not violations, (
        "Review-log sorts must use review_log_sort_key() from "
        f"fsrs_adapter/review_order.py; found local sorts in: {violations}"
    )
