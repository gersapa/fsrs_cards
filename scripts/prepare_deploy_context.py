"""Stage a build context for the hosted Docker image.

The image needs this repository plus its two read-only sibling packages. Docker
cannot copy files outside the build context, so this script copies all three and
rewrites the API's path dependencies into the staged tree.
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import stat
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
WORKSPACE = REPO_ROOT.parent
DEFAULT_FSRS = WORKSPACE / "Kuremo" / "fsrs-full"
DEFAULT_EXAM = WORKSPACE / "Kuremo" / "exam_revision"

_IGNORE = shutil.ignore_patterns(
    ".git",
    ".venv",
    "__pycache__",
    "*.pyc",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    "target",
    "dist",
    "data",
    "tests",
)


def _remove_readonly(func, path, _exc_info) -> None:
    """Clear the read-only bit so rmtree can remove Git objects on Windows."""
    os.chmod(path, stat.S_IWRITE)
    func(path)


def _rmtree(path: Path) -> None:
    shutil.rmtree(path, onerror=_remove_readonly)


def _copy(source: Path, target: Path) -> None:
    if not source.is_dir():
        raise SystemExit(f"missing source directory: {source}")
    if target.exists():
        _rmtree(target)
    shutil.copytree(source, target, ignore=_IGNORE)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=REPO_ROOT / "deploy" / "build")
    parser.add_argument("--fsrs-full", type=Path, default=DEFAULT_FSRS)
    parser.add_argument("--exam-revision", type=Path, default=DEFAULT_EXAM)
    args = parser.parse_args()

    output: Path = args.output.resolve()
    if output.exists():
        _rmtree(output)
    output.mkdir(parents=True)

    _copy(REPO_ROOT / "apps" / "api", output / "apps" / "api")
    _copy(args.fsrs_full, output / "deps" / "fsrs-full")
    _copy(args.exam_revision, output / "deps" / "exam-revision")
    shutil.copy2(REPO_ROOT / "deploy" / "entrypoint.sh", output / "entrypoint.sh")

    pyproject = output / "apps" / "api" / "pyproject.toml"
    text = pyproject.read_text(encoding="utf-8")
    text = re.sub(
        r'fsrs-full = \{ path = "[^"]+", editable = true \}',
        'fsrs-full = { path = "../../deps/fsrs-full", editable = true }',
        text,
    )
    text = re.sub(
        r'exam-revision = \{ path = "[^"]+", editable = true \}',
        'exam-revision = { path = "../../deps/exam-revision", editable = true }',
        text,
    )
    pyproject.write_text(text, encoding="utf-8")
    print(f"staged build context at {output}")
    print("Next: cd deploy && cp .env.example .env && docker compose up --build -d")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
