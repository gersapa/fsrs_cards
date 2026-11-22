"""Build the frozen desktop backend with PyInstaller."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API_ROOT = ROOT / "apps" / "api"
DESKTOP_ROOT = ROOT / "apps" / "desktop"
SPEC = DESKTOP_ROOT / "backend" / "fsrs_cards_api.spec"
DIST = DESKTOP_ROOT / "src-tauri" / "backend-dist"
WORK = DESKTOP_ROOT / "backend" / "build"
SIBLINGS = (
    ROOT.parent / "Kuremo" / "fsrs-full",
    ROOT.parent / "Kuremo" / "exam_revision",
)


def run(command: list[str], *, cwd: Path) -> None:
    print("+ " + " ".join(command), flush=True)
    subprocess.run(command, cwd=cwd, check=True)


def executable_path() -> Path:
    name = "fsrs-cards-api.exe" if os.name == "nt" else "fsrs-cards-api"
    return DIST / "fsrs-cards-api" / name


def source_fsrs_version() -> str:
    with (SIBLINGS[0] / "pyproject.toml").open("rb") as handle:
        return str(tomllib.load(handle)["project"]["version"])


def usable_environment(source_version: str) -> bool:
    """True when the venv can build and already has the current fsrs-full.

    A running dev server keeps ``_native.pyd`` open, so maturin cannot replace
    the editable extension even when it is already current. The frozen backend
    only reads that file, so the existing environment is safe to reuse then.
    """

    probe = subprocess.run(
        [
            "uv",
            "run",
            "--no-sync",
            "python",
            "-c",
            "import PyInstaller, fsrs_core; print(fsrs_core.__version__)",
        ],
        cwd=API_ROOT,
        capture_output=True,
        text=True,
    )
    return probe.returncode == 0 and probe.stdout.strip() == source_version


def verify_gpu_runtime(exe: Path) -> None:
    """Fail fast when the frozen Windows build lacks the DirectML payload."""
    if os.name != "nt":
        return
    dlls = {
        path.name.lower()
        for path in exe.parent.rglob("*.dll")
        if path.is_file()
    }
    if "directml.dll" not in dlls:
        raise SystemExit(
            "frozen backend is missing DirectML.dll; expected "
            "onnxruntime-windowsml in apps/api (found: "
            + ", ".join(sorted(dlls)[:20])
            + ")"
        )
    print("desktop backend GPU runtime: DirectML.dll present")


def main() -> int:
    for sibling in SIBLINGS:
        if not sibling.is_dir():
            raise SystemExit(f"missing sibling package: {sibling}")
    if shutil.which("uv") is None:
        raise SystemExit("uv is required to build the desktop backend")

    try:
        run(["uv", "sync", "--group", "build"], cwd=API_ROOT)
    except subprocess.CalledProcessError:
        # A running dev server can hold the editable _native extension, which
        # makes maturin's copy fail even when the installed build is current.
        version = source_fsrs_version()
        if not usable_environment(version):
            raise
        print(
            f"using the installed build: fsrs-full {version} is current and "
            "its native extension is locked by a running process",
            flush=True,
        )
    run(
        [
            "uv",
            "run",
            "--no-sync",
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
    verify_gpu_runtime(exe)
    print(f"desktop backend: {exe}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
