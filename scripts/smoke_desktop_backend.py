"""Launch the frozen desktop backend and verify readiness, auth, and migrations."""

from __future__ import annotations

import json
import os
import queue
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXE_NAME = "fsrs-cards-api.exe" if os.name == "nt" else "fsrs-cards-api"
EXE = ROOT / "apps" / "desktop" / "src-tauri" / "backend-dist" / "fsrs-cards-api" / EXE_NAME
# Read from the schema module so the smoke check cannot drift from the app.
SCHEMA_SOURCE = (
    ROOT
    / "apps"
    / "api"
    / "src"
    / "fsrs_cards_api"
    / "infrastructure"
    / "database"
    / "schema.py"
)
_SCHEMA_MATCH = re.search(
    r"^EXPECTED_SCHEMA_VERSION = (\d+)$",
    SCHEMA_SOURCE.read_text(encoding="utf-8"),
    re.MULTILINE,
)
assert _SCHEMA_MATCH, "EXPECTED_SCHEMA_VERSION not found in schema.py"
EXPECTED_SCHEMA_VERSION = int(_SCHEMA_MATCH.group(1))
TOKEN = "smoke-test-token-0123456789"
MODEL_SOURCE = (
    ROOT
    / "apps"
    / "api"
    / "data"
    / "models"
    / "paraphrase-multilingual-MiniLM-L12-v2"
)
PRONUNCIATION_SOURCE = Path(
    os.environ.get(
        "FSRS_SMOKE_PRONUNCIATION_DIR",
        ROOT / "apps" / "api" / "data" / "models" / "pronunciation",
    )
)


def request(url: str, token: str | None = None) -> tuple[int, bytes]:
    req = urllib.request.Request(url)
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


def post_json(
    url: str,
    payload: dict[str, object],
    token: str | None = None,
) -> tuple[int, bytes]:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


def wait_for_ready(child: subprocess.Popen[str], timeout: float) -> int:
    stdout = child.stdout
    if stdout is None:
        raise RuntimeError("backend stdout is not piped")
    lines: queue.Queue[str | None] = queue.Queue()

    def pump() -> None:
        for line in stdout:
            lines.put(line.strip())
        lines.put(None)

    threading.Thread(target=pump, daemon=True).start()
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            line = lines.get(timeout=0.5)
        except queue.Empty:
            if child.poll() is not None:
                raise RuntimeError(f"backend exited with {child.returncode} before ready")
            continue
        if line is None:
            raise RuntimeError("backend closed stdout before ready")
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if event.get("event") == "ready":
            return int(event["port"])
        if event.get("event") == "error":
            raise RuntimeError(str(event.get("message", "backend startup failed")))
    raise RuntimeError(f"backend did not become ready within {timeout}s")


def check_revision_simulator(base: str, token: str) -> None:
    """Run one tiny synthetic job through the frozen worker entry point."""
    status, body = request(f"{base}/v1/revision-simulations/defaults", token)
    assert status == 200, (status, body)
    defaults = json.loads(body)
    assert defaults["schema_version"] == 1, defaults
    config = dict(defaults["synthetic"])
    config.update(
        collection_size=24,
        days=2,
        cap=50,
        strategies=["regular_fsrs"],
        scoring_workers=1,
        rollouts=1,
        seed=7,
    )
    tiers = [dict(tier) for tier in config["tiers"]]
    for tier, size in zip(tiers, (4, 8, 12), strict=True):
        tier["size"] = size
        tier["unseen_count"] = 0
    config["tiers"] = tiers
    status, body = post_json(
        f"{base}/v1/revision-simulations",
        {"source": "synthetic", "request": config, "workers": 1},
        token,
    )
    assert status == 202, (status, body)
    job_id = json.loads(body)["job_id"]
    deadline = time.monotonic() + 180
    while time.monotonic() < deadline:
        status, body = request(f"{base}/v1/revision-simulations/{job_id}", token)
        assert status == 200, (status, body)
        job = json.loads(body)
        if job["status"] == "succeeded":
            assert job["result"]["source"] == "synthetic", job
            assert "regular_fsrs" in job["result"]["results"], job
            return
        if job["status"] == "failed":
            raise AssertionError(job.get("error"))
        time.sleep(0.25)
    raise AssertionError("revision simulator job did not finish")


def main() -> int:
    if not EXE.is_file():
        raise SystemExit(f"missing backend executable: {EXE} (run desktop:backend:build)")
    with tempfile.TemporaryDirectory(prefix="fsrs-desktop-smoke-") as directory:
        temp = Path(directory)
        library = temp / "library.sqlite"
        stderr_path = temp / "stderr.log"
        if MODEL_SOURCE.is_dir():
            shutil.copytree(
                MODEL_SOURCE,
                temp / "models" / "paraphrase-multilingual-MiniLM-L12-v2",
            )
        if PRONUNCIATION_SOURCE.is_dir():
            shutil.copytree(
                PRONUNCIATION_SOURCE,
                temp / "models" / "pronunciation",
            )
        env = os.environ.copy()
        env.pop("DATABASE_URL", None)
        env.update(
            {
                "LIBRARY_PATH": str(library),
                "AUTH_MODE": "local",
                "APP_ENV": "production",
                "FSRS_API_TOKEN": TOKEN,
            }
        )
        with stderr_path.open("w", encoding="utf-8", errors="replace") as stderr_file:
            child = subprocess.Popen(
                [str(EXE), "--host", "127.0.0.1", "--port", "0"],
                cwd=temp,
                env=env,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=stderr_file,
                text=True,
                bufsize=1,
            )
            try:
                port = wait_for_ready(child, timeout=60)
                base = f"http://127.0.0.1:{port}"

                status, body = request(f"{base}/health")
                assert status == 200, (status, body)
                assert json.loads(body)["status"] == "ok"

                status, _ = request(f"{base}/v1/decks")
                assert status == 401, f"expected 401 without token, got {status}"

                status, body = request(f"{base}/v1/decks", TOKEN)
                assert status == 200, (status, body)
                assert len(json.loads(body)) == 1

                status, body = request(f"{base}/v1/auth/config")
                assert status == 200, (status, body)
                auth_config = json.loads(body)
                assert auth_config["auth_mode"] == "local"
                assert auth_config["login_enabled"] is False

                status, body = request(f"{base}/v1/auth/me", TOKEN)
                assert status == 200, (status, body)
                assert json.loads(body)["is_local"] is True

                status, body = request(f"{base}/v1/retrieval/status", TOKEN)
                assert status == 200, (status, body)
                retrieval = json.loads(body)
                assert retrieval["available"] is MODEL_SOURCE.is_dir(), retrieval
                if MODEL_SOURCE.is_dir():
                    assert (
                        retrieval["model_id"]
                        == "paraphrase-multilingual-MiniLM-L12-v2-onnx-v1"
                    ), retrieval
                    assert retrieval["dimension"] == 384, retrieval

                    # Status alone never creates an ONNX session. Run one
                    # embedding so the frozen runtime and its execution
                    # provider are exercised.
                    status, body = post_json(
                        f"{base}/v1/retrieval/search",
                        {"query": "cardiac physiology", "limit": 5},
                        TOKEN,
                    )
                    assert status == 200, (status, body)
                    search = json.loads(body)
                    assert search["items"] == [], search
                    assert search["total"] == 0, search

                status, body = request(f"{base}/v1/pronunciation/status", TOKEN)
                assert status == 200, (status, body)
                pronunciation = json.loads(body)
                assert pronunciation["available"] is PRONUNCIATION_SOURCE.is_dir(), (
                    pronunciation
                )
                if PRONUNCIATION_SOURCE.is_dir():
                    assert pronunciation["voices"], pronunciation
                    status, body = post_json(
                        f"{base}/v1/pronunciation",
                        {
                            "text": "hepatomegaly",
                            "voice_id": pronunciation["voices"][0]["id"],
                        },
                        TOKEN,
                    )
                    assert status == 200, (status, body[:200])
                    assert body[:4] == b"RIFF", body[:16]

                check_revision_simulator(base, TOKEN)

                status, body = request(f"{base}/v1/maintenance/backups", TOKEN)
                assert status == 200, (status, body)
                assert json.loads(body)["supported"] is True

                status, body = post_json(
                    f"{base}/v1/maintenance/backups",
                    {"reason": "manual"},
                    TOKEN,
                )
                assert status == 201, (status, body)
                backup_name = json.loads(body)["name"]
                check_revision_simulator(base, TOKEN)

                status, body = request(f"{base}/v1/maintenance/backups", TOKEN)
                assert status == 200, (status, body)
                names = {
                    entry["name"] for entry in json.loads(body)["backups"]
                }
                assert backup_name in names
                assert (temp / "backups" / backup_name).is_file()

                connection = sqlite3.connect(library)
                try:
                    version = connection.execute(
                        "SELECT schema_version FROM library_meta"
                    ).fetchone()[0]
                finally:
                    connection.close()
                assert version == EXPECTED_SCHEMA_VERSION, version

                if child.stdin is not None:
                    child.stdin.close()
                child.wait(timeout=10)
                assert child.returncode == 0, child.returncode
            except BaseException:
                if child.poll() is None:
                    if os.name == "nt":
                        subprocess.run(
                            ["taskkill", "/F", "/T", "/PID", str(child.pid)],
                            capture_output=True,
                            check=False,
                        )
                    else:
                        child.kill()
                    child.wait(timeout=10)
                stderr_file.flush()
                print(stderr_path.read_text(encoding="utf-8", errors="replace"))
                raise
        print(f"desktop backend smoke ok (schema {EXPECTED_SCHEMA_VERSION})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
