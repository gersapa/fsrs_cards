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


def test_desktop_imports_alembic_lazily() -> None:
    """A current library skips Alembic, so it must not be imported at module scope.

    The frozen sidecar pays every module-scope import on each launch. Alembic is
    imported inside ``migrate`` so the common at-head path never loads it.
    """
    tree = ast.parse((SRC / "desktop.py").read_text(encoding="utf-8"))
    modules: set[str] = set()
    for node in tree.body:
        if isinstance(node, ast.Import):
            modules.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            modules.add(node.module)
    assert not any(
        module == "alembic" or module.startswith("alembic.")
        for module in modules
    ), "desktop.py must import Alembic lazily"


def test_exam_optimizer_stays_inside_the_adapter() -> None:
    """The optimizer may be imported only by its app-owned adapter package.

    The adapter is the single boundary described by ADR 0174; modules and routes
    consume its neutral entry points, never ``revision_planner`` directly.
    """
    adapter = SRC / "infrastructure" / "exam_optimizer"
    violations: list[tuple[Path, str]] = []
    for path in python_files():
        if path.is_relative_to(adapter):
            continue
        for module in imported_modules(path):
            if module == "revision_planner" or module.startswith(
                "revision_planner."
            ):
                violations.append((path.relative_to(SRC), module))
    assert not violations, f"optimizer imports outside its adapter: {violations}"


def imported_from_names(path: Path) -> set[str]:
    """Fully-qualified names introduced by ``from package import name``."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module:
            names.update(
                f"{node.module}.{alias.name}" for alias in node.names
            )
    return names


def test_fsrs_native_modules_stay_inside_fsrs_full() -> None:
    """The app must use fsrs-full's ports and adapters, never its native layer.

    ``fsrs-full`` ships the Rust extension as ``fsrs_core._native`` and keeps
    py-fsrs as a parity-only development dependency. Neither may be imported here.
    """
    forbidden = ("fsrs", "fsrs_rs_python", "fsrs_core._native")
    violations: list[tuple[Path, str]] = []
    for path in python_files():
        for module in imported_modules(path) | imported_from_names(path):
            if (
                module in forbidden
                or module.startswith(("fsrs.", "fsrs_rs_python."))
                or module.startswith("fsrs_core._native")
            ):
                violations.append((path.relative_to(SRC), module))
    assert not violations, f"native FSRS imports leaked into the app: {violations}"
