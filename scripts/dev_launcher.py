"""Collision-proof dev launcher for the workbench, API, and desktop shell.

Every server gets a free loopback port allocated by binding to port 0; the
launcher passes the chosen ports to the child processes and retries when a bind
race loses the port. No mode relies on the old fixed 8000/5173/5174 ports.

Modes:
    api          FastAPI dev server on an allocated port
    workbench    Vite dev server pointed at an API (allocated port)
    stack        API + workbench together
    desktop      Vite + Tauri dev with a generated --config override
    hosted-e2e   Playwright hosted auth flow on allocated API/web ports
    doctor       report port and Cargo target holders (read-only)

Examples:
    python scripts/dev_launcher.py stack
    python scripts/dev_launcher.py workbench --api-target http://127.0.0.1:54321
    python scripts/dev_launcher.py desktop
    python scripts/dev_launcher.py doctor
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import re
import subprocess
import time
import urllib.request
from pathlib import Path

from dev_support import (
    API_DIR,
    CARGO_BASE,
    DESKTOP_DIR,
    LEGACY_FIXED_PORTS,
    ROOT,
    STATE_DIR,
    BuildLock,
    cargo_target_dir,
    free_port,
    listener_table,
    load_state,
    lock_is_held,
    pnpm_cmd,
    process_name,
    run_checked,
    spawn,
    stable_port,
    stop_pid_tree,
    stop_process_tree,
    uv_cmd,
    wait_for_http,
    write_state,
)

ATTEMPTS = 6
API_READY_TIMEOUT = 120.0
WEB_READY_TIMEOUT = 120.0
TAURI_CONFIG_RETENTION_SECONDS = 7 * 24 * 60 * 60


def log(message: str) -> None:
    print(f"[dev] {message}", flush=True)


def _log_path(directory: Path, name: str) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    return directory / f"{name}.log"


def migrate(env: dict[str, str] | None = None) -> None:
    run_checked(uv_cmd("run", "alembic", "upgrade", "head"), cwd=API_DIR, env=env)


def start_api(
    *,
    env_extra: dict[str, str] | None = None,
    log_dir: Path | None = None,
    attempts: int = ATTEMPTS,
    reload: bool = False,
) -> tuple[subprocess.Popen[str], int]:
    """Start uvicorn on an allocated port and wait for /health."""
    last_error = "unknown error"
    for attempt in range(1, attempts + 1):
        port = free_port()
        environment = {"HOST": "127.0.0.1", "PORT": str(port)}
        if env_extra:
            environment.update(env_extra)
        command = uv_cmd(
            "run",
            "uvicorn",
            "fsrs_cards_api.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        )
        if reload:
            command.append("--reload")
        log_path = (
            _log_path(log_dir, f"api-{port}") if log_dir is not None else None
        )
        proc = spawn(command, cwd=API_DIR, env=environment, log_path=log_path)
        if wait_for_http(
            f"http://127.0.0.1:{port}/health", proc, timeout=API_READY_TIMEOUT
        ):
            log(f"API ready at http://127.0.0.1:{port}")
            return proc, port
        stop_process_tree(proc)
        last_error = f"API attempt {attempt} failed on port {port}"
        log(f"{last_error}; retrying")
    raise RuntimeError(f"could not start the API: {last_error}")


def start_web(
    api_origin: str,
    *,
    log_dir: Path | None = None,
    attempts: int = ATTEMPTS,
) -> tuple[subprocess.Popen[str], int]:
    """Start Vite on an allocated port with its proxy pointed at api_origin."""
    last_error = "unknown error"
    for attempt in range(1, attempts + 1):
        port = free_port()
        environment = {
            "WORKBENCH_PORT": str(port),
            "WORKBENCH_API_TARGET": api_origin,
            "WORKBENCH_CACHE_DIR": str(STATE_DIR / "vite-cache" / str(port)),
        }
        command = pnpm_cmd(
            "--filter",
            "@fsrs-cards/workbench",
            "exec",
            "vite",
            "--port",
            str(port),
            "--strictPort",
        )
        log_path = (
            _log_path(log_dir, f"web-{port}") if log_dir is not None else None
        )
        proc = spawn(command, cwd=ROOT, env=environment, log_path=log_path)
        if wait_for_http(
            f"http://127.0.0.1:{port}/", proc, timeout=WEB_READY_TIMEOUT
        ):
            log(f"workbench ready at http://127.0.0.1:{port}")
            return proc, port
        stop_process_tree(proc)
        last_error = f"workbench attempt {attempt} failed on port {port}"
        log(f"{last_error}; retrying")
    raise RuntimeError(f"could not start the workbench: {last_error}")


def _api_target_from_state() -> str | None:
    candidates = sorted(
        STATE_DIR.glob("api-*.json") if STATE_DIR.is_dir() else [],
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    for path in candidates:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            url = str(data.get("url", ""))
        except (OSError, ValueError):
            continue
        if not url:
            continue
        with contextlib.suppress(OSError):
            with urllib.request.urlopen(f"{url}/health", timeout=2) as response:
                if response.status == 200:
                    return url
    return None


def resolve_api_target(explicit: str | None) -> str:
    if explicit:
        return explicit
    if os.environ.get("WORKBENCH_API_TARGET"):
        return os.environ["WORKBENCH_API_TARGET"]
    discovered = _api_target_from_state()
    if discovered:
        return discovered
    raise SystemExit(
        "no API target: start `python scripts/dev_launcher.py api`, pass "
        "--api-target URL, set WORKBENCH_API_TARGET, or use `... stack`."
    )


def _wait_until_exit(procs: list[subprocess.Popen[str]]) -> int:
    try:
        while True:
            for proc in procs:
                code = proc.poll()
                if code is not None:
                    return code
            time.sleep(0.5)
    except KeyboardInterrupt:
        return 0


def _forget_state(path: Path) -> None:
    """Remove a session state file once its launcher mode has exited."""
    with contextlib.suppress(OSError):
        path.unlink()


def _prune_stale_states() -> None:
    """Drop session state files left behind by a force-killed launcher."""
    states = load_state()
    if not states:
        return
    table = _process_table()
    if not table:
        return
    removed = 0
    for state in states:
        pids: list[int] = []
        for key in ("pid", "api_pid", "web_pid"):
            value = state.get(key)
            if isinstance(value, int):
                pids.append(value)
        if pids and not any(pid in table for pid in pids):
            path = Path(str(state.get("_file", "")))
            if path.is_file():
                _forget_state(path)
                removed += 1
    if removed:
        log(f"removed {removed} stale session state file(s)")


def _prune_tauri_configs(keep: Path) -> None:
    """Delete old generated --config overrides; each launch regenerates one."""
    if not STATE_DIR.is_dir():
        return
    cutoff = time.time() - TAURI_CONFIG_RETENTION_SECONDS
    for path in STATE_DIR.glob("tauri-dev-*.json"):
        if path == keep:
            continue
        with contextlib.suppress(OSError):
            if path.stat().st_mtime < cutoff:
                path.unlink()


def mode_api(args: argparse.Namespace) -> int:
    migrate()
    proc, port = start_api(log_dir=args.log_dir, reload=True)
    url = f"http://127.0.0.1:{port}"
    state_path = write_state(
        f"api-{port}",
        {"kind": "api", "pid": proc.pid, "port": port, "url": url},
    )
    log(f"API URL {url}")
    log(f"workbench proxy: WORKBENCH_API_TARGET={url}")
    log("run `python scripts/dev_launcher.py workbench` to open the UI")
    try:
        return _wait_until_exit([proc])
    finally:
        try:
            stop_process_tree(proc)
        finally:
            _forget_state(state_path)


def mode_workbench(args: argparse.Namespace) -> int:
    api_origin = resolve_api_target(args.api_target)
    proc, port = start_web(api_origin, log_dir=args.log_dir)
    state_path = write_state(
        f"web-{port}",
        {
            "kind": "workbench",
            "pid": proc.pid,
            "port": port,
            "url": f"http://127.0.0.1:{port}",
            "api": api_origin,
        },
    )
    log(f"open http://127.0.0.1:{port} (API {api_origin})")
    try:
        return _wait_until_exit([proc])
    finally:
        try:
            stop_process_tree(proc)
        finally:
            _forget_state(state_path)


def mode_stack(args: argparse.Namespace) -> int:
    migrate()
    api_proc, api_port = start_api(log_dir=args.log_dir)
    api_origin = f"http://127.0.0.1:{api_port}"
    web_proc: subprocess.Popen[str] | None = None
    state_path: Path | None = None
    try:
        web_proc, web_port = start_web(api_origin, log_dir=args.log_dir)
        state_path = write_state(
            f"stack-{api_port}-{web_port}",
            {
                "kind": "stack",
                "api_pid": api_proc.pid,
                "web_pid": web_proc.pid,
                "api_port": api_port,
                "web_port": web_port,
                "url": f"http://127.0.0.1:{web_port}",
                "api": api_origin,
            },
        )
        log(f"stack ready: UI http://127.0.0.1:{web_port} API {api_origin}")
        procs = [api_proc, web_proc]
        return _wait_until_exit(procs)
    finally:
        try:
            if web_proc is not None:
                stop_process_tree(web_proc)
            stop_process_tree(api_proc)
        finally:
            if state_path is not None:
                _forget_state(state_path)


def mode_desktop(args: argparse.Namespace) -> int:
    migrate()
    api_proc, api_port = start_api(log_dir=args.log_dir)
    api_origin = f"http://127.0.0.1:{api_port}"
    # A worktree-stable web port keeps the WebView2 origin, and therefore
    # browser-local state (assistant API keys, layout, saved searches), alive
    # across launcher restarts.
    port = stable_port("desktop-web", exclude={api_port})
    target = cargo_target_dir(shared=args.shared_target)
    config_path = STATE_DIR / f"tauri-dev-{port}.json"
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    _prune_tauri_configs(config_path)
    origin = f"http://127.0.0.1:{port}"
    config_path.write_text(
        json.dumps(
            {
                "build": {
                    "beforeDevCommand": "pnpm --dir ../workbench dev",
                    "devUrl": origin,
                }
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    environment = {
        "WORKBENCH_PORT": str(port),
        "WORKBENCH_API_TARGET": api_origin,
        "WORKBENCH_CACHE_DIR": str(STATE_DIR / "vite-cache" / f"desktop-{port}"),
        "FSRS_DEV_CORS_ORIGIN": origin,
        "CARGO_TARGET_DIR": str(target),
    }
    # Default the dev shell to the launcher's API so a stale bundled backend
    # cannot serve outdated migrations. An explicit opt-in still lets the shell
    # launch its own sidecar, which is the only way to exercise desktop profiles
    # (the shell reports profiles_managed: false for an external backend).
    if "FSRS_CARDS_SPAWN_BACKEND" not in os.environ:
        environment["FSRS_CARDS_SPAWN_BACKEND"] = "0"
    elif os.environ["FSRS_CARDS_SPAWN_BACKEND"] == "1":
        log("Desktop shell will launch its own bundled backend (profiles available).")
    command = pnpm_cmd(
        "--filter",
        "@fsrs-cards/desktop",
        "exec",
        "tauri",
        "dev",
        "--config",
        str(config_path),
    )
    log(f"API {api_origin}; Vite {origin}; Tauri config override {config_path}")
    log(f"Cargo target {target}")

    def run() -> int:
        state_path = write_state(
            f"desktop-{api_port}",
            {
                "kind": "desktop",
                "pid": api_proc.pid,
                "port": api_port,
                "url": api_origin,
            },
        )
        try:
            proc = spawn(
                command,
                cwd=ROOT,
                env=environment,
                unset=("FSRS_CARDS_API_URL", "FSRS_CARDS_API_TOKEN"),
            )
            try:
                return _wait_until_exit([proc, api_proc])
            finally:
                stop_process_tree(proc)
                stop_process_tree(api_proc)
        finally:
            _forget_state(state_path)

    try:
        if args.shared_target:
            with BuildLock(target):
                return run()
        return run()
    except BaseException:
        if not args.shared_target:
            stop_process_tree(api_proc)
        raise


def mode_hosted_e2e(args: argparse.Namespace) -> int:
    api_port = free_port()
    web_port = free_port({api_port})
    environment = {
        "E2E_API_PORT": str(api_port),
        "E2E_WEB_PORT": str(web_port),
        "WORKBENCH_CACHE_DIR": str(STATE_DIR / "vite-cache" / f"e2e-{web_port}"),
    }
    log(f"hosted E2E API port {api_port}, web port {web_port}")
    command = pnpm_cmd(
        "--filter",
        "@fsrs-cards/workbench",
        "exec",
        "playwright",
        "test",
        "-c",
        "playwright.auth.config.ts",
    )
    merged = os.environ.copy()
    merged.update(environment)
    return subprocess.call(command, cwd=str(ROOT), env=merged)


def _cargo_processes() -> list[str]:
    lines: list[str] = []
    if os.name == "nt":
        script = (
            "Get-CimInstance Win32_Process | "
            "Where-Object { $_.Name -match '^(cargo|rustc|tauri)\\.exe$' } | "
            "ForEach-Object { \"$($_.ProcessId) $($_.Name) $($_.CommandLine)\" }"
        )
        result = subprocess.run(
            ["powershell", "-NoProfile", "-Command", script],
            capture_output=True,
            text=True,
            check=False,
        )
        lines = [line for line in result.stdout.splitlines() if line.strip()]
    else:
        result = subprocess.run(
            ["ps", "-eo", "pid,args"], capture_output=True, text=True, check=False
        )
        lines = [
            line
            for line in result.stdout.splitlines()
            if re.search(r"cargo|rustc", line) and "dev_support" not in line
        ]
    return lines[:20]


def _process_table() -> dict[int, tuple[int, str, str]]:
    """Return {pid: (parent_pid, name, command_line)} for this machine."""
    table: dict[int, tuple[int, str, str]] = {}
    if os.name == "nt":
        script = (
            "Get-CimInstance Win32_Process | "
            "ForEach-Object { \"$($_.ProcessId)`t$($_.ParentProcessId)`t"
            "$($_.Name)`t$($_.CommandLine)\" }"
        )
        result = subprocess.run(
            ["powershell", "-NoProfile", "-Command", script],
            capture_output=True,
            text=True,
            check=False,
        )
        for line in result.stdout.splitlines():
            parts = line.split("\t", 3)
            if len(parts) != 4 or not parts[0].strip().isdigit():
                continue
            table[int(parts[0])] = (
                int(parts[1]) if parts[1].strip().isdigit() else 0,
                parts[2].strip(),
                parts[3],
            )
    else:
        result = subprocess.run(
            ["ps", "-eo", "pid,ppid,comm,args"],
            capture_output=True,
            text=True,
            check=False,
        )
        for line in result.stdout.splitlines()[1:]:
            parts = line.split(maxsplit=3)
            if len(parts) != 4 or not parts[0].isdigit():
                continue
            table[int(parts[0])] = (
                int(parts[1]) if parts[1].isdigit() else 0,
                parts[2],
                parts[3],
            )
    return table


def _repo_owned(command_line: str) -> bool:
    text = command_line.lower()
    return (
        str(ROOT).lower() in text
        or "fsrs_cards_api" in text
        or "fsrs-cards/workbench" in text
    )


def _stopping_root(
    pid: int, table: dict[int, tuple[int, str, str]]
) -> int | None:
    """Climb to the highest repo-owned ancestor so reloaders do not respawn."""
    entry = table.get(pid)
    if entry is None or not _repo_owned(entry[2]):
        return None
    root = pid
    for _ in range(10):
        parent = table.get(table[root][0])
        if parent is None or not _repo_owned(parent[2]):
            break
        if parent[1].lower() in {"explorer.exe", "code.exe", "claude.exe"}:
            break
        root = table[root][0]
    return root


def _clean_processes(
    states: list[dict[str, object]],
    listeners: dict[int, int],
    ports: set[int],
    table: dict[int, tuple[int, str, str]],
) -> int:
    candidates: dict[int, str] = {}
    dead_states: list[Path] = []
    for state in states:
        pids = [
            state.get(key)
            for key in ("pid", "api_pid", "web_pid")
            if isinstance(state.get(key), int)
        ]
        if pids and not any(pid in table for pid in pids):
            dead_states.append(Path(str(state.get("_file", ""))))
        for key in ("pid", "api_pid", "web_pid"):
            value = state.get(key)
            if isinstance(value, int) and value in table:
                candidates[value] = f"{state.get('kind')} session"
    for path in dead_states:
        if path.is_file():
            print(f"  remove stale state {path.name}")
            with contextlib.suppress(OSError):
                path.unlink()
    for port in ports:
        pid = listeners.get(port)
        if pid is not None:
            candidates[pid] = f"listener on {port}"

    stopped: list[int] = []
    skipped: list[int] = []
    for pid, reason in sorted(candidates.items()):
        root = _stopping_root(pid, table)
        if root is None:
            skipped.append(pid)
            continue
        print(f"  stop {root} ({reason})")
        stop_pid_tree(root)
        stopped.append(root)

    for path in sorted(STATE_DIR.glob("*.json")) if STATE_DIR.is_dir() else []:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(data, dict) or not isinstance(data.get("kind"), str):
            continue
        owned = any(
            isinstance(data.get(key), int) and data[key] in stopped
            for key in ("pid", "api_pid", "web_pid")
        )
        if owned:
            with contextlib.suppress(OSError):
                path.unlink()
    print(
        f"  cleaned {len(stopped)} process tree(s); "
        f"skipped {len(skipped)} unverified process(es)"
    )
    return 0


def mode_doctor(args: argparse.Namespace) -> int:
    table = _process_table()
    print("== dev sessions ==")
    states = load_state()
    if not states:
        print("  none recorded under .dev/")
    for state in states:
        pids: list[int] = []
        for key in ("pid", "api_pid", "web_pid"):
            value = state.get(key)
            if isinstance(value, int):
                pids.append(value)
        alive = not table or any(pid in table for pid in pids)
        status = "" if alive else " [stale]"
        print(
            "  {kind}: {url} (pid {pid}){status}".format(
                kind=state.get("kind"),
                url=state.get("url") or state.get("api"),
                pid=state.get("pid") or state.get("web_pid"),
                status=status,
            )
        )

    interesting = set(LEGACY_FIXED_PORTS)
    for state in states:
        for key in ("port", "api_port", "web_port"):
            value = state.get(key)
            if isinstance(value, int):
                interesting.add(value)
    listeners = listener_table()
    print("\n== port holders ==")
    for port in sorted(interesting):
        pid = listeners.get(port)
        if pid is None:
            print(f"  {port}: free")
        else:
            print(f"  {port}: pid {pid} ({process_name(pid)})")

    print("\n== cargo targets ==")
    if not CARGO_BASE.is_dir():
        print("  none under .cargo-target/")
    else:
        for target in sorted(CARGO_BASE.iterdir()):
            if not target.is_dir():
                continue
            held, owner = lock_is_held(target)
            stamp = time.strftime(
                "%Y-%m-%d %H:%M", time.localtime(target.stat().st_mtime)
            )
            status = "held" if held else "free"
            extra = f" owner={owner.replace(chr(10), ' ')}" if held and owner else ""
            print(f"  {target.relative_to(ROOT)} ({stamp}): lock {status}{extra}")

    default_target = DESKTOP_DIR / "src-tauri" / "target"
    if default_target.exists():
        print(
            f"\nWARNING: default Cargo target exists at {default_target}. "
            "Builds should use .cargo-target/<slug>."
        )

    print("\n== cargo/tauri processes ==")
    processes = _cargo_processes()
    if not processes:
        print("  none")
    for line in processes:
        print(f"  {line}")

    if args.clean:
        print("\n== clean ==")
        return _clean_processes(states, listeners, interesting, table)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "mode",
        choices=["api", "workbench", "stack", "desktop", "hosted-e2e", "doctor"],
    )
    parser.add_argument(
        "--api-target",
        default=None,
        help="API origin for workbench mode (defaults to env or last launcher API)",
    )
    parser.add_argument(
        "--shared-target",
        action="store_true",
        help="use .cargo-target/shared and hold its exclusive build lock",
    )
    parser.add_argument(
        "--log-dir",
        type=Path,
        default=None,
        help="write child output to this directory instead of the console",
    )
    parser.add_argument(
        "--clean",
        action="store_true",
        help="doctor: stop verified stale sessions and fixed-port holders",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.log_dir is not None:
        args.log_dir = (
            args.log_dir
            if args.log_dir.is_absolute()
            else (ROOT / args.log_dir).resolve()
        )
    modes = {
        "api": mode_api,
        "workbench": mode_workbench,
        "stack": mode_stack,
        "desktop": mode_desktop,
        "hosted-e2e": mode_hosted_e2e,
        "doctor": mode_doctor,
    }
    if args.mode != "doctor":
        _prune_stale_states()
    try:
        return modes[args.mode](args)
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
