"""Run a Cargo/Tauri command against a per-worktree target directory.

The default Cargo target is shared by every worktree on a machine, so two
sessions can corrupt each other's build cache. This wrapper always sets
``CARGO_TARGET_DIR`` to ``.cargo-target/<slug>`` (or takes an explicit target)
and can hold an exclusive lock when a target is intentionally shared.

Usage:
    python scripts/cargo_target.py -- <command ...>
    python scripts/cargo_target.py --shared -- pnpm exec tauri build
    python scripts/cargo_target.py --print
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys

from dev_support import BuildLock, cargo_target_dir


def resolve_command(command: list[str]) -> list[str]:
    """Resolve the executable and wrap Windows .cmd/.bat shims."""
    executable = shutil.which(command[0]) or command[0]
    if os.path.dirname(executable):
        executable = os.path.abspath(executable)
    resolved = [executable, *command[1:]]
    if os.name == "nt" and executable.lower().endswith((".cmd", ".bat")):
        return ["cmd", "/c", *resolved]
    return resolved


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--shared",
        action="store_true",
        help="use .cargo-target/shared and hold the exclusive build lock",
    )
    parser.add_argument(
        "--target-dir",
        default=None,
        help="explicit target directory (overrides FSRS_CARGO_TARGET_DIR)",
    )
    parser.add_argument(
        "--print",
        action="store_true",
        dest="print_only",
        help="print the resolved target directory and exit",
    )
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args(argv)

    command = list(args.command)
    if command and command[0] == "--":
        command = command[1:]

    shared = args.shared
    if args.target_dir:
        os.environ["FSRS_CARGO_TARGET_DIR"] = args.target_dir
    target = cargo_target_dir(shared=shared)

    if args.print_only:
        print(target)
        return 0
    if not command:
        parser.error("no command given; use '-- <command ...>'")

    environment = os.environ.copy()
    environment["CARGO_TARGET_DIR"] = str(target)
    print(f"[cargo] target={target}", file=sys.stderr, flush=True)

    def run() -> int:
        return subprocess.call(resolve_command(command), env=environment)

    if shared:
        with BuildLock(target):
            return run()
    return run()


if __name__ == "__main__":
    raise SystemExit(main())
