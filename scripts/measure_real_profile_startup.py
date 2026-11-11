"""Time the frozen desktop backend from launch to ``ready`` on a real profile copy.

``measure_frozen_startup.py`` used an empty temp library, which runs the whole
migration chain and has no media or backups. This probe copies an existing
profile so the measurement matches what a user actually waits for.

The source profile is never opened writable. Each repeat copies the library and
media database through SQLite's online backup, copies the image folder and the
backups folder, then nulls the backup destinations in the copy so the benchmark
cannot write into a real backup location.

Examples (from the repository root)::

    python .perf-analysis/scripts/measure_real_profile_startup.py ^
        --profile "%LOCALAPPDATA%/app.fsrscards.workbench/profiles/<id>" ^
        --exe apps/desktop/src-tauri/target/debug/backend-dist/fsrs-cards-api/fsrs-cards-api.exe ^
        --model-dir "%LOCALAPPDATA%/app.fsrscards.workbench/models/paraphrase-multilingual-MiniLM-L12-v2" ^
        --repeats 5 --out .perf-analysis/results/startup_real_before.json
"""

from __future__ import annotations

import argparse
import json
import os
import queue
import shutil
import sqlite3
import statistics
import subprocess
import tempfile
import threading
import time
from pathlib import Path

TOKEN = "desktop-smoke-token-0123456789abcdef"
COPY_FILES = (
    "library.sqlite",
    "library.media.sqlite",
    "library.sqlite.assistant-index.sqlite",
)
COPY_DIRECTORIES = ("library.media", "backups")


def _snapshot(source: Path, target: Path) -> None:
    if not source.is_file():
        return
    source_connection = sqlite3.connect(
        f"{source.resolve().as_uri()}?mode=ro",
        uri=True,
        timeout=5,
    )
    target_connection = sqlite3.connect(target)
    try:
        target_connection.execute("PRAGMA journal_mode=DELETE")
        source_connection.backup(target_connection)
    finally:
        target_connection.close()
        source_connection.close()


def _clear_backup_destinations(path: Path) -> None:
    if not path.is_file():
        return
    connection = sqlite3.connect(path)
    try:
        columns = {
            row[1] for row in connection.execute("PRAGMA table_info(backup_settings)")
        }
        if not columns:
            return
        updates = []
        if "directory" in columns:
            updates.append("directory = NULL")
        if "external_default_directory" in columns:
            updates.append("external_default_directory = NULL")
        if "external_reminder_enabled" in columns:
            updates.append("external_reminder_enabled = 0")
        if updates:
            connection.execute("UPDATE backup_settings SET " + ", ".join(updates))
            connection.commit()
    finally:
        connection.close()


def prepare_profile(source: Path, target: Path) -> None:
    for name in COPY_FILES:
        origin = source / name
        if not origin.is_file():
            continue
        if name.endswith(".sqlite") and name != "library.sqlite.assistant-index.sqlite":
            _snapshot(origin, target / name)
        else:
            shutil.copy2(origin, target / name)
    for name in COPY_DIRECTORIES:
        origin = source / name
        if origin.is_dir():
            shutil.copytree(origin, target / name)
    _clear_backup_destinations(target / "library.sqlite")


def _pump_stdout(stream, lines: queue.Queue[str | None]) -> None:
    for line in stream:
        lines.put(line.strip())
    lines.put(None)


def _pump_stderr(stream, phases: list[dict[str, object]]) -> None:
    for line in stream:
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(event, dict) and event.get("event") == "boot_phase":
            phases.append(event)


def run_once(
    exe: Path,
    profile: Path,
    model_dir: Path | None,
) -> dict[str, object]:
    with tempfile.TemporaryDirectory(prefix="fsrs-real-start-") as directory:
        temp = Path(directory)
        prepare_profile(profile, temp)
        env = os.environ.copy()
        env.pop("DATABASE_URL", None)
        env.update(
            {
                "LIBRARY_PATH": str(temp / "library.sqlite"),
                "AUTH_MODE": "local",
                "APP_ENV": "production",
                "FSRS_API_TOKEN": TOKEN,
                "FSRS_BOOT_TRACE": "1",
            }
        )
        if model_dir is not None:
            env["FSRS_EMBEDDING_MODEL_DIR"] = str(model_dir)
        started = time.perf_counter()
        child = subprocess.Popen(
            [str(exe), "--host", "127.0.0.1", "--port", "0"],
            cwd=temp,
            env=env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        assert child.stdout is not None
        assert child.stderr is not None
        lines: queue.Queue[str | None] = queue.Queue()
        phases: list[dict[str, object]] = []
        threading.Thread(
            target=_pump_stdout, args=(child.stdout, lines), daemon=True
        ).start()
        threading.Thread(
            target=_pump_stderr, args=(child.stderr, phases), daemon=True
        ).start()
        try:
            deadline = time.monotonic() + 120
            while time.monotonic() < deadline:
                try:
                    line = lines.get(timeout=0.5)
                except queue.Empty:
                    if child.poll() is not None:
                        raise RuntimeError("backend exited before ready")
                    continue
                if line is None:
                    raise RuntimeError("backend closed stdout before ready")
                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if event.get("event") == "ready":
                    elapsed = time.perf_counter() - started
                    # Give the stderr pump a moment to flush the final phase.
                    time.sleep(0.05)
                    return {
                        "seconds": round(elapsed, 3),
                        "phases_ms": {
                            str(phase.get("phase")): phase.get("ms")
                            for phase in phases
                        },
                    }
                if event.get("event") == "error":
                    raise RuntimeError(str(event.get("message")))
            raise RuntimeError("backend did not become ready")
        finally:
            child.terminate()
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                child.kill()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--profile", required=True, type=Path)
    parser.add_argument("--exe", required=True, type=Path)
    parser.add_argument("--model-dir", type=Path, default=None)
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    runs = [run_once(args.exe, args.profile, args.model_dir) for _ in range(args.repeats)]
    totals = [float(run["seconds"]) for run in runs]
    phase_values: dict[str, list[float]] = {}
    for run in runs:
        for name, value in dict(run["phases_ms"]).items():
            if isinstance(value, (int, float)):
                phase_values.setdefault(name, []).append(float(value))
    report = {
        "profile": str(args.profile),
        "exe": str(args.exe),
        "repeats": args.repeats,
        "total_p50_s": round(statistics.median(totals), 3),
        "total_min_s": round(min(totals), 3),
        "total_max_s": round(max(totals), 3),
        "phases_p50_ms": {
            name: round(statistics.median(values), 1)
            for name, values in sorted(phase_values.items())
        },
        "runs": runs,
    }
    print(json.dumps(report, indent=2))
    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
