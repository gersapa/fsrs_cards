"""Dedicated child process that runs one revision simulation.

The library's ``workers > 1`` mode starts a ``ProcessPoolExecutor``. Running
that inside an ASGI request thread multiplies app workers and leaks pools, so
the service launches this module in its own process and owns its lifetime.
Progress and the final payload travel as JSON lines on stdout; the parent
terminates the process to cancel a run.

The frozen desktop build starts the same module through a hidden desktop flag
instead of ``-m``. Frozen ``multiprocessing`` spawn hangs during interpreter
initialization on Windows, so a plain subprocess is used there as well.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable, Sequence

Message = tuple[object, ...]
Send = Callable[[Message], None]


def _send(send: Send, message: Message) -> None:
    try:
        send(message)
    except (BrokenPipeError, EOFError, OSError):
        pass


def run_revision_job(
    payload: object,
    workers: int,
    send: Send,
) -> None:
    """Run one simulation and stream ``progress``/``result``/``error`` messages."""
    try:
        from fsrs_cards_api.infrastructure.exam_optimizer.revision import (
            RevisionRequestInvalid,
            run_revision_request,
        )

        def progress(phase: str, completed: int, total: int) -> None:
            _send(send, ("progress", phase, completed, total))

        result = run_revision_request(payload, workers=workers, progress=progress)
        _send(send, ("result", result.to_dict()))
    except RevisionRequestInvalid as exc:
        _send(send, ("error", "revision_request_invalid", str(exc)[:500]))
    except Exception as exc:  # noqa: BLE001 - the child must never leak a traceback
        _send(
            send,
            (
                "error",
                "revision_simulation_failed",
                (str(exc).strip() or exc.__class__.__name__)[:500],
            ),
        )


def main(argv: Sequence[str] | None = None) -> int:
    """Read a JSON request from stdin, run it, and emit JSON lines on stdout."""
    args = list(sys.argv[1:] if argv is None else argv)
    try:
        workers = int(args[0]) if args else 1
    except ValueError:
        workers = 1
    payload = json.load(sys.stdin)

    def send(message: Message) -> None:
        print(json.dumps(message), flush=True)

    run_revision_job(payload, workers, send)
    return 0


def job_command(workers: int) -> list[str]:
    """Command line for the job process in this build."""
    if getattr(sys, "frozen", False):
        return [sys.executable, "--revision-job", str(workers)]
    return [
        sys.executable,
        "-m",
        "fsrs_cards_api.infrastructure.exam_optimizer.revision_job",
        str(workers),
    ]


__all__ = ["job_command", "main", "run_revision_job"]


if __name__ == "__main__":
    raise SystemExit(main())
