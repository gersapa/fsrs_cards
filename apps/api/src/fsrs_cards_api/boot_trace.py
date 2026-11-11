"""Opt-in boot phase tracing for the desktop sidecar.

Set ``FSRS_BOOT_TRACE=1`` to write one JSON line per boot phase to standard
error. Standard output is reserved for the ``ready``/``error`` protocol the
Tauri shell parses, so tracing never mixes with it.
"""

from __future__ import annotations

import json
import os
import sys
import time

_ENABLED = os.environ.get("FSRS_BOOT_TRACE") == "1"
_STARTED = time.perf_counter()


def phase(name: str) -> None:
    """Record that ``name`` finished, measured from this module's import."""
    if not _ENABLED:
        return
    elapsed_ms = round((time.perf_counter() - _STARTED) * 1000, 1)
    print(
        json.dumps({"event": "boot_phase", "phase": name, "ms": elapsed_ms}),
        file=sys.stderr,
        flush=True,
    )
