"""Dedicated child process that runs one Revision Simulator request.

The library's adaptive scoring starts a ``ProcessPoolExecutor``; running that
inside an ASGI request thread multiplies app workers and leaks pools. The
service launches this module in its own process and owns its lifetime.
Progress and the final payload travel as JSON lines on stdout; the parent
terminates the process to cancel a run.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID

from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.exam_optimizer.config import normalize_config
from fsrs_cards_api.infrastructure.exam_optimizer.errors import (
    json_safe,
    sanitize_error,
)
from fsrs_cards_api.infrastructure.exam_optimizer.profile import (
    build_profile_snapshot,
)
from fsrs_cards_api.infrastructure.exam_optimizer.runner import run_request

Send = Callable[[dict[str, Any]], None]


def _send(send: Send, message: dict[str, Any]) -> None:
    try:
        send(message)
    except (BrokenPipeError, EOFError, OSError):
        pass


def _session_factory(database_url: str) -> sessionmaker[Session]:
    return create_session_factory(create_db_engine(database_url))


def run_revision_job(payload: object, send: Send) -> None:
    try:
        data = cast(dict[str, Any], payload)
        request = data["request"]
        source = str(data["source"])
        workers = int(data.get("workers", 1))
        user_id = UUID(str(data["user_id"]))
        observed_at = datetime.fromisoformat(str(data["observed_at"]))
        if observed_at.tzinfo is None:
            observed_at = observed_at.replace(tzinfo=UTC)
        profile = None
        if source == "profile":
            database_url = str(data.get("database_url") or "")
            if not database_url:
                raise ValueError("Profile mode needs a database URL.")
            config = normalize_config(
                request, source=source, observed_at=observed_at
            )
            with _session_factory(database_url)() as session:
                profile = build_profile_snapshot(
                    session, user_id, observed_at, config
                )

        def report(message: str) -> None:
            _send(send, {"type": "progress", "phase": message, "message": message})

        def progress(update: dict[str, object]) -> None:
            _send(send, {"type": "progress", **update})

        result = run_request(
            request,
            source=source,
            observed_at=observed_at,
            user_id=user_id,
            profile=profile,
            workers=workers,
            report=report,
            progress=progress,
        )
        _send(send, {"type": "result", "result": result})
    except Exception as exc:  # noqa: BLE001 - the child must never leak a traceback
        code, message = sanitize_error(exc)
        _send(send, {"type": "error", "code": code, "message": message})


def main(argv: Sequence[str] | None = None) -> int:
    del argv
    try:
        payload = json.load(sys.stdin)
    except ValueError:
        payload = None
    if not isinstance(payload, dict):
        print(
            json.dumps(
                {
                    "type": "error",
                    "code": "revision_request_invalid",
                    "message": "The worker received no request.",
                }
            ),
            flush=True,
        )
        return 2

    def send(message: dict[str, Any]) -> None:
        print(json.dumps(json_safe(message), allow_nan=False), flush=True)

    run_revision_job(payload, send)
    return 0


def job_command() -> list[str]:
    """Command line for the job process in this build."""
    if getattr(sys, "frozen", False):
        return [sys.executable, "--revision-job"]
    return [
        sys.executable,
        "-m",
        "fsrs_cards_api.infrastructure.exam_optimizer.worker",
    ]


__all__ = ["job_command", "main", "run_revision_job"]


if __name__ == "__main__":
    raise SystemExit(main())
