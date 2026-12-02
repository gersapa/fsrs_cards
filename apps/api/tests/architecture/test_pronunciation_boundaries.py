"""Keep pronunciation local, read-only, and out of backups."""

from __future__ import annotations

import ast
from pathlib import Path

API_ROOT = Path(__file__).resolve().parents[2]
SRC = API_ROOT / "src" / "fsrs_cards_api"
PRONUNCIATION = [
    SRC / "modules" / "pronunciation",
    SRC / "infrastructure" / "pronunciation",
]
NETWORK_MODULES = {"aiohttp", "httpx", "requests", "socket", "urllib"}
FORBIDDEN_FSRS_PREFIXES = (
    "fsrs_core.adapters",
    "fsrs_core.domain",
    "fsrs_core.ports",
)


def _imports(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            names.add(node.module)
    return names


def test_pronunciation_has_no_network_or_scheduling_imports() -> None:
    for root in PRONUNCIATION:
        for path in sorted(root.rglob("*.py")):
            for module in _imports(path):
                top = module.split(".", 1)[0]
                assert top not in NETWORK_MODULES, f"{path} imports {module}"
                assert not module.startswith(FORBIDDEN_FSRS_PREFIXES), (
                    f"{path} imports {module}"
                )


def test_pronunciation_cache_stays_out_of_backups() -> None:
    backup = (SRC / "infrastructure" / "backup" / "service.py").read_text(
        encoding="utf-8"
    )
    assert "pronunciation" not in backup.lower()
