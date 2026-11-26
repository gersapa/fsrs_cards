"""Two-stack smoke test for the collision-proof dev tooling.

Starts two API + workbench stacks at the same time on OS-allocated ports and
asserts both become ready. It also fails when a fixed dev/E2E port or the
default shared Cargo target sneaks back into the configuration.

Run with: python scripts/smoke_dev_stacks.py
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import shutil
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

from dev_support import (
    CARGO_BASE,
    LEGACY_FIXED_PORTS,
    ROOT,
    stop_process_tree,
    uv_cmd,
    worktree_slug,
)

FAILURES: list[str] = []


def check(condition: bool, message: str) -> None:
    if condition:
        return
    FAILURES.append(message)
    print(f"FAIL: {message}")


def read(relative: str) -> str:
    path = ROOT / relative
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def static_guards() -> None:
    print("== static config guards ==")
    vite = read("apps/workbench/vite.config.ts")
    check("8000" not in vite, "vite.config.ts hardcodes the old API port 8000")

    auth_config = read("apps/workbench/playwright.auth.config.ts")
    check(
        "8000" not in auth_config,
        "playwright.auth.config.ts hardcodes the old API port 8000",
    )
    check(
        "5174" not in auth_config,
        "playwright.auth.config.ts hardcodes the old web port 5174",
    )
    check(
        "allocatePort" in auth_config,
        "playwright.auth.config.ts does not allocate its ports dynamically",
    )

    main_config = read("apps/workbench/playwright.config.ts")
    check(
        "allocatePort" in main_config,
        "playwright.config.ts does not allocate its web port dynamically",
    )

    gitignore = read(".gitignore")
    check(".cargo-target/" in gitignore, ".cargo-target/ is missing from .gitignore")
    check(".dev/" in gitignore, ".dev/ is missing from .gitignore")

    scripts = json.loads(read("package.json"))["scripts"]
    for name, command in scripts.items():
        if any(token in command for token in ("cargo ", "tauri ")) and not (
            "cargo_target.py" in command or "dev_launcher.py" in command
        ):
            check(
                False,
                f"package script '{name}' runs cargo/tauri without the target wrapper",
            )

    for package_path in ("package.json", "apps/desktop/package.json"):
        data = json.loads(read(package_path))["scripts"]
        for name, command in data.items():
            if "cargo check" in command or "tauri build" in command:
                check(
                    "cargo_target.py" in command,
                    f"{package_path} script '{name}' bypasses the Cargo target wrapper",
                )

    # Two sessions must not share a target directory. Resolve paths without
    # creating them so the guard itself leaves no state behind.
    previous = os.environ.get("FSRS_SESSION_ID")
    try:
        os.environ["FSRS_SESSION_ID"] = "smoke-a"
        first = CARGO_BASE / worktree_slug()
        os.environ["FSRS_SESSION_ID"] = "smoke-b"
        second = CARGO_BASE / worktree_slug()
    finally:
        if previous is None:
            os.environ.pop("FSRS_SESSION_ID", None)
        else:
            os.environ["FSRS_SESSION_ID"] = previous
    check(first != second, "two sessions resolved to the same Cargo target")
    check(
        first.parent == CARGO_BASE,
        f"Cargo target {first} is outside {CARGO_BASE}",
    )
    check(bool(worktree_slug()), "worktree slug is empty")


def migrate(database_url: str) -> None:
    result = subprocess.run(
        uv_cmd("run", "alembic", "upgrade", "head"),
        cwd=str(ROOT / "apps" / "api"),
        env={**os.environ, "DATABASE_URL": database_url, "APP_ENV": "test"},
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(
            f"alembic upgrade failed for {database_url}\n"
            f"{result.stdout[-2000:]}\n{result.stderr[-2000:]}"
        )


def start_stack(
    index: int, directory: str, database_url: str, logs: Path
) -> dict[str, object]:
    # Imported here so the static guards run before any heavy process starts.
    from dev_launcher import start_api, start_web

    log_dir = logs / f"stack-{index}"
    api_proc = None
    web_proc = None
    try:
        api_proc, api_port = start_api(
            env_extra={"DATABASE_URL": database_url, "APP_ENV": "test"},
            log_dir=log_dir,
        )
        api_origin = f"http://127.0.0.1:{api_port}"
        web_proc, web_port = start_web(api_origin, log_dir=log_dir)
        with urllib.request.urlopen(
            f"http://127.0.0.1:{web_port}/", timeout=10
        ) as response:
            body = response.read().decode("utf-8", errors="replace")
        if 'id="root"' not in body:
            raise RuntimeError("workbench root did not look like the Vite app")
        return {
            "index": index,
            "api_port": api_port,
            "web_port": web_port,
            "api_proc": api_proc,
            "web_proc": web_proc,
            "directory": directory,
        }
    except Exception:
        if web_proc is not None:
            stop_process_tree(web_proc)
        if api_proc is not None:
            stop_process_tree(api_proc)
        shutil.rmtree(directory, ignore_errors=True)
        raise


def run_concurrent_stacks(logs: Path) -> list[dict[str, object]]:
    print("== two concurrent stacks ==")
    prepared: list[tuple[str, str]] = []
    for index in (1, 2):
        directory = tempfile.mkdtemp(prefix=f"fsrs-smoke-{index}-")
        database_path = Path(directory) / "library.sqlite"
        database_url = f"sqlite+pysqlite:///{database_path.as_posix()}"
        migrate(database_url)
        prepared.append((directory, database_url))

    results: list[dict[str, object]] = []
    errors: list[Exception] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures = [
            pool.submit(start_stack, index, directory, database_url, logs)
            for index, (directory, database_url) in enumerate(prepared, start=1)
        ]
        for future in futures:
            try:
                results.append(future.result())
            except Exception as error:  # noqa: BLE001 - reported by the caller
                errors.append(error)
    if errors:
        raise errors[0]
    return results


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--keep-logs",
        action="store_true",
        help="keep the allocated-port smoke logs under .dev/smoke-logs",
    )
    args = parser.parse_args(argv)

    static_guards()

    stamp = time.strftime("%Y%m%d-%H%M%S")
    logs = ROOT / ".dev" / "smoke-logs" / stamp
    logs.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()
    stacks: list[dict[str, object]] = []
    try:
        stacks = run_concurrent_stacks(logs)
        print(f"both stacks became ready in {time.monotonic() - started:.1f}s")
        ports = {int(stack["api_port"]) for stack in stacks} | {
            int(stack["web_port"]) for stack in stacks
        }
        print(f"allocated ports: {sorted(ports)}")
        check(len(ports) == 4, f"expected 4 distinct ports, got {sorted(ports)}")
        check(
            not (ports & LEGACY_FIXED_PORTS),
            f"a legacy fixed port was allocated: {sorted(ports & LEGACY_FIXED_PORTS)}",
        )
        for stack in stacks:
            check(
                int(stack["api_port"]) != int(stack["web_port"]),
                f"stack {stack['index']} reused one port for API and web",
            )
    except Exception as error:  # noqa: BLE001 - the smoke test reports clearly
        check(False, f"stack startup failed: {error}")
        print(f"logs: {logs}")
    finally:
        for stack in stacks:
            stop_process_tree(stack["web_proc"])  # type: ignore[arg-type]
            stop_process_tree(stack["api_proc"])  # type: ignore[arg-type]
            shutil.rmtree(str(stack["directory"]), ignore_errors=True)
        if not args.keep_logs and not FAILURES:
            shutil.rmtree(logs, ignore_errors=True)

    if FAILURES:
        print(f"\n{len(FAILURES)} failure(s)")
        return 1
    print("\nOK: two stacks were ready concurrently on allocated ports")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
