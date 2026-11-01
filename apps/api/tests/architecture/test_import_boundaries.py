"""Enforce cross-repository and adapter import boundaries with an AST scan."""

from __future__ import annotations

import ast
from pathlib import Path

SRC = Path(__file__).resolve().parents[2] / "src" / "fsrs_cards_api"


def imported_modules(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    modules: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            modules.add(node.module)
    return modules


def python_files() -> list[Path]:
    return sorted(SRC.rglob("*.py"))


def test_never_imports_the_legacy_application() -> None:
    forbidden = ("learning_api", "learning_app")
    violations = [
        path
        for path in python_files()
        for module in imported_modules(path)
        if module.startswith(forbidden)
    ]
    assert not violations, f"Legacy application imports found in: {violations}"


def test_py_fsrs_is_confined_to_the_adapter() -> None:
    violations: list[Path] = []
    for path in python_files():
        for module in imported_modules(path):
            if module == "fsrs" or module.startswith("fsrs."):
                relative = path.relative_to(SRC)
                if "fsrs_adapter" not in relative.parts:
                    violations.append(relative)
    assert not violations, f"py-fsrs must stay in infrastructure/fsrs_adapter: {violations}"
