"""Build the frozen desktop backend with PyInstaller."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API_ROOT = ROOT / "apps" / "api"
DESKTOP_ROOT = ROOT / "apps" / "desktop"
SPEC = DESKTOP_ROOT / "backend" / "fsrs_cards_api.spec"
DIST = DESKTOP_ROOT / "src-tauri" / "backend-dist"
WORK = DESKTOP_ROOT / "backend" / "build"
SIBLINGS = (
    ROOT.parent / "Kuremo" / "fsrs-core",
    ROOT.parent / "Kuremo" / "exam_revision",
)


def run(command: list[str], *, cwd: Path) -> None:
    print("+ " + " ".join(command), flush=True)
    subprocess.run(command, cwd=cwd, check=True)


def executable_path() -> Path:
    name = "fsrs-cards-api.exe" if os.name == "nt" else "fsrs-cards-api"
    return DIST / "fsrs-cards-api" / name


def main() -> int:
    for sibling in SIBLINGS:
        if not sibling.is_dir():
            raise SystemExit(f"missing sibling package: {sibling}")
    if shutil.which("uv") is None:
        raise SystemExit("uv is required to build the desktop backend")

    run(["uv", "sync", "--group", "build"], cwd=API_ROOT)
    run(
        [
            "uv",
            "run",
            "pyinstaller",
            "--clean",
            "--noconfirm",
            "--distpath",
            str(DIST),
            "--workpath",
            str(WORK),
            str(SPEC),
        ],
        cwd=API_ROOT,
    )

    exe = executable_path()
    if not exe.is_file():
        raise SystemExit(f"PyInstaller did not produce {exe}")
    print(f"desktop backend: {exe}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
