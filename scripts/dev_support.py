"""Shared helpers for the collision-proof dev launcher and its smoke test.

Everything here is stdlib-only, cross-platform, and deliberately small: allocate
loopback ports by binding to port 0 (or derive a worktree-stable one for the
desktop webview), resolve a per-worktree Cargo target with an optional exclusive
build lock, and start/stop child process trees.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import IO, Iterator

ROOT = Path(__file__).resolve().parents[1]
API_DIR = ROOT / "apps" / "api"
WORKBENCH_DIR = ROOT / "apps" / "workbench"
DESKTOP_DIR = ROOT / "apps" / "desktop"
STATE_DIR = ROOT / ".dev"
CARGO_BASE = ROOT / ".cargo-target"

# Ports the tooling used to hardcode. A launcher allocation must never land on
# one of these; the smoke test asserts that.
LEGACY_FIXED_PORTS = {8000, 5173, 5174, 5175, 5182, 1420}


def free_port(exclude: set[int] | None = None) -> int:
    """Ask the OS for a free loopback TCP port."""
    exclude = exclude or set()
    for _ in range(50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("127.0.0.1", 0))
            port = int(sock.getsockname()[1])
        if port not in exclude:
            return port
    raise RuntimeError("could not allocate a free loopback port")


# Desktop dev keeps one web origin across launches. WebView2 scopes
# localStorage by origin, so a freshly allocated Vite port means an empty
# profile: assistant keys, saved searches, and layout all disappear. The port
# is derived from the worktree path instead, which stays stable across
# restarts while separate worktrees still get separate origins. The range sits
# below the Windows ephemeral range (49152-65535), so OS allocations never
# collide with it.
STABLE_PORT_BASE = 20000
STABLE_PORT_SPAN = 20000
STABLE_PORT_ATTEMPTS = 64


def stable_port(kind: str, exclude: set[int] | None = None) -> int:
    """A worktree-stable loopback port, falling back to an OS-allocated one."""
    excluded = set(exclude or ()) | LEGACY_FIXED_PORTS
    top = _git("rev-parse", "--show-toplevel") or str(ROOT)
    seed = f"{Path(top).resolve()}:{kind}".lower().encode("utf-8")
    first = STABLE_PORT_BASE + int.from_bytes(
        hashlib.sha1(seed).digest()[:2], "big"
    ) % STABLE_PORT_SPAN
    listeners = listener_table()
    for offset in range(STABLE_PORT_ATTEMPTS):
        candidate = first + offset
        if candidate > 65535:
            break
        if candidate in excluded or candidate in listeners:
            continue
        return candidate
    return free_port(excluded)


def _resolve(command: str) -> str:
    found = shutil.which(command)
    return found or command


def pnpm_cmd(*args: str) -> list[str]:
    executable = _resolve("pnpm")
    if os.name == "nt" and not executable.lower().endswith(".exe"):
        return ["cmd", "/c", executable, *args]
    return [executable, *args]


def uv_cmd(*args: str) -> list[str]:
    return [_resolve("uv"), *args]


def stop_process_tree(proc: subprocess.Popen[bytes] | subprocess.Popen[str]) -> None:
    if proc.poll() is not None:
        return
    if os.name != "nt":
        with contextlib.suppress(OSError, AttributeError):
            os.killpg(os.getpgid(proc.pid), 15)  # type: ignore[attr-defined]
    else:
        stop_pid_tree(proc.pid)
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
        with contextlib.suppress(subprocess.TimeoutExpired):
            proc.wait(timeout=5)


def stop_pid_tree(pid: int) -> None:
    """Stop a verified process and its descendants."""
    if pid <= 0:
        return
    if os.name == "nt":
        with contextlib.suppress(OSError):
            subprocess.run(
                ["taskkill", "/pid", str(pid), "/T", "/F"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
        return
    with contextlib.suppress(OSError):
        os.kill(pid, 15)


_JOB_HANDLE: int | None = None


def _kernel32():
    import ctypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = ctypes.c_void_p
    kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p]
    kernel.SetInformationJobObject.restype = ctypes.c_int
    kernel.SetInformationJobObject.argtypes = [
        ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_void_p,
        ctypes.c_uint32,
    ]
    kernel.AssignProcessToJobObject.restype = ctypes.c_int
    kernel.AssignProcessToJobObject.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
    ]
    return kernel


def _job_handle() -> int | None:
    """A kill-on-close job so hard-killing the launcher reaps its children."""
    global _JOB_HANDLE
    if os.name != "nt":
        return None
    if _JOB_HANDLE is not None:
        return _JOB_HANDLE
    import ctypes

    class IoCounters(ctypes.Structure):
        _fields_ = [
            ("ReadOperationCount", ctypes.c_ulonglong),
            ("WriteOperationCount", ctypes.c_ulonglong),
            ("OtherOperationCount", ctypes.c_ulonglong),
            ("ReadTransferCount", ctypes.c_ulonglong),
            ("WriteTransferCount", ctypes.c_ulonglong),
            ("OtherTransferCount", ctypes.c_ulonglong),
        ]

    class BasicLimits(ctypes.Structure):
        _fields_ = [
            ("PerProcessUserTimeLimit", ctypes.c_int64),
            ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", ctypes.c_uint32),
            ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t),
            ("ActiveProcessLimit", ctypes.c_uint32),
            ("Affinity", ctypes.c_size_t),
            ("PriorityClass", ctypes.c_uint32),
            ("SchedulingClass", ctypes.c_uint32),
        ]

    class ExtendedLimits(ctypes.Structure):
        _fields_ = [
            ("BasicLimitInformation", BasicLimits),
            ("IoInfo", IoCounters),
            ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t),
            ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    kernel = _kernel32()
    handle = kernel.CreateJobObjectW(None, None)
    if not handle:
        return None
    info = ExtendedLimits()
    # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    info.BasicLimitInformation.LimitFlags = 0x2000
    ok = kernel.SetInformationJobObject(
        handle,
        9,  # JobObjectExtendedLimitInformation
        ctypes.byref(info),
        ctypes.sizeof(info),
    )
    if not ok:
        kernel.CloseHandle(handle)
        return None
    _JOB_HANDLE = int(handle)
    return _JOB_HANDLE


def _assign_to_job(proc: subprocess.Popen[str]) -> None:
    if os.name != "nt":
        return
    handle = _job_handle()
    if handle is None:
        return
    raw = getattr(proc, "_handle", None)
    if raw is None:
        return
    with contextlib.suppress(Exception):
        _kernel32().AssignProcessToJobObject(handle, raw)


def spawn(
    command: list[str],
    *,
    cwd: Path,
    env: dict[str, str] | None = None,
    unset: tuple[str, ...] = (),
    log_path: Path | None = None,
) -> subprocess.Popen[str]:
    """Start a child that outlives a Ctrl+C handled by the launcher."""
    merged = os.environ.copy()
    for name in unset:
        merged.pop(name, None)
    if env:
        merged.update(env)
    kwargs: dict[str, object] = {}
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    stream: IO[str] | int | None = None
    log_file = None
    if log_path is not None:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        log_file = log_path.open("a", encoding="utf-8", errors="replace")
        stream = log_file
    proc = subprocess.Popen(
        command,
        cwd=str(cwd),
        env=merged,
        stdin=subprocess.DEVNULL,
        stdout=stream,
        stderr=subprocess.STDOUT,
        text=True,
        **kwargs,  # type: ignore[arg-type]
    )
    _assign_to_job(proc)
    if log_file is not None:
        # The child inherited the descriptor; the parent copy can close.
        log_file.close()
    return proc


def wait_for_http(
    url: str,
    proc: subprocess.Popen[str],
    *,
    timeout: float = 90.0,
    accepted_status: tuple[int, ...] = (200,),
) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            return False
        try:
            with urllib.request.urlopen(url, timeout=2) as response:
                if response.status in accepted_status:
                    return True
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError):
            pass
        time.sleep(0.25)
    return False


def run_checked(
    command: list[str], *, cwd: Path, env: dict[str, str] | None = None
) -> None:
    merged = os.environ.copy()
    if env:
        merged.update(env)
    subprocess.run(command, cwd=str(cwd), env=merged, check=True)


# ---------------------------------------------------------------------------
# Cargo target resolution and the exclusive build lock
# ---------------------------------------------------------------------------


def _git(*args: str) -> str | None:
    try:
        result = subprocess.run(
            ["git", *args],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return None
    if result.returncode != 0:
        return None
    return result.stdout.strip()


def _sanitize(value: str, limit: int = 40) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", value).strip("-._")
    return (cleaned or "local")[:limit]


def worktree_slug() -> str:
    top = _git("rev-parse", "--show-toplevel") or str(ROOT)
    branch = _git("rev-parse", "--abbrev-ref", "HEAD") or "local"
    digest = hashlib.sha1(
        str(Path(top).resolve()).lower().encode("utf-8")
    ).hexdigest()[:8]
    slug = f"{_sanitize(branch)}-{digest}"
    session = os.environ.get("FSRS_SESSION_ID")
    if session:
        slug = f"{slug}-{_sanitize(session, 16)}"
    return slug


def cargo_target_dir(shared: bool = False) -> Path:
    override = os.environ.get("FSRS_CARGO_TARGET_DIR")
    if override:
        target = Path(override).expanduser()
        if not target.is_absolute():
            target = (ROOT / target).resolve()
    elif shared or os.environ.get("FSRS_CARGO_SHARED_TARGET") == "1":
        target = CARGO_BASE / "shared"
    else:
        target = CARGO_BASE / worktree_slug()
    target.mkdir(parents=True, exist_ok=True)
    return target


class BuildLock:
    """Exclusive lock over a shared Cargo target directory."""

    def __init__(self, target: Path, *, timeout: float = 600.0):
        self.path = target / ".build.lock"
        self.timeout = timeout
        self._handle: IO[str] | None = None

    def _try_acquire(self, handle: IO[str]) -> bool:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            try:
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                return True
            except OSError:
                return False
        import fcntl

        try:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except OSError:
            return False

    def _release(self, handle: IO[str]) -> None:
        if os.name == "nt":
            import msvcrt

            with contextlib.suppress(OSError):
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            with contextlib.suppress(OSError):
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)

    def __enter__(self) -> "BuildLock":
        self.path.parent.mkdir(parents=True, exist_ok=True)
        handle = self.path.open("a+", encoding="utf-8")
        handle.seek(0, os.SEEK_END)
        if handle.tell() == 0:
            handle.write("\n")
            handle.flush()
        deadline = time.monotonic() + self.timeout
        while not self._try_acquire(handle):
            if time.monotonic() >= deadline:
                handle.close()
                raise TimeoutError(
                    f"timed out waiting for the Cargo build lock at {self.path}"
                )
            time.sleep(0.25)
        self._handle = handle
        handle.seek(0)
        handle.truncate()
        handle.write(
            json.dumps(
                {
                    "pid": os.getpid(),
                    "slug": worktree_slug(),
                    "started": time.strftime("%Y-%m-%dT%H:%M:%S"),
                }
            )
            + "\n"
        )
        handle.flush()
        return self

    def __exit__(self, *exc_info: object) -> None:
        handle = self._handle
        if handle is not None:
            self._release(handle)
            handle.close()
            self._handle = None


def lock_is_held(target: Path) -> tuple[bool, str]:
    """Best-effort read-only probe used by the doctor command."""
    lock_path = target / ".build.lock"
    if not lock_path.exists():
        return False, ""
    owner = ""
    with contextlib.suppress(OSError):
        owner = lock_path.read_text(encoding="utf-8").strip()
    probe = BuildLock(target, timeout=0)
    try:
        with probe:
            return False, owner
    except TimeoutError:
        return True, owner


def listener_table() -> dict[int, int]:
    """Return {port: pid} for loopback TCP listeners."""
    listeners: dict[int, int] = {}
    if os.name == "nt":
        result = subprocess.run(
            ["netstat", "-ano", "-p", "TCP"],
            capture_output=True,
            text=True,
            check=False,
        )
        for line in result.stdout.splitlines():
            parts = line.split()
            if len(parts) < 5 or parts[-2] != "LISTENING":
                continue
            local = parts[1]
            if ":" not in local:
                continue
            address, _, raw_port = local.rpartition(":")
            if not raw_port.isdigit():
                continue
            if not (
                address.startswith("127.0.0.1")
                or address.startswith("0.0.0.0")
                or address == "[::]"
            ):
                continue
            pid = int(parts[-1]) if parts[-1].isdigit() else -1
            listeners[int(raw_port)] = pid
    else:
        result = subprocess.run(
            ["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"],
            capture_output=True,
            text=True,
            check=False,
        )
        for line in result.stdout.splitlines()[1:]:
            parts = line.split()
            if len(parts) < 9:
                continue
            local = parts[8]
            if ":" not in local:
                continue
            _, _, raw_port = local.rpartition(":")
            if raw_port.isdigit():
                listeners[int(raw_port)] = int(parts[1])
    return listeners


def process_name(pid: int) -> str:
    if pid <= 0:
        return "?"
    if os.name == "nt":
        result = subprocess.run(
            ["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"],
            capture_output=True,
            text=True,
            check=False,
        )
        fields = result.stdout.strip().split('","')
        if fields and "No tasks" not in result.stdout:
            return fields[0].strip('"')
        return "?"
    result = subprocess.run(
        ["ps", "-o", "comm=", "-p", str(pid)],
        capture_output=True,
        text=True,
        check=False,
    )
    return result.stdout.strip() or "?"


def dev_state_files() -> Iterator[Path]:
    if not STATE_DIR.is_dir():
        return iter(())
    return iter(sorted(STATE_DIR.glob("*.json")))


def load_state() -> list[dict[str, object]]:
    states: list[dict[str, object]] = []
    for path in dev_state_files():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and isinstance(data.get("kind"), str):
            data["_file"] = str(path)
            states.append(data)
    return states


def write_state(name: str, payload: dict[str, object]) -> Path:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    path = STATE_DIR / f"{name}.json"
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


def python_exe() -> str:
    return sys.executable
