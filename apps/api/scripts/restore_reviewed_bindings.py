"""Restore scheduling for cards reset by a legacy note-type conversion.

The default run is a read-only report. ``--apply`` snapshots the library,
parks each fresh binding, and reactivates the reviewed one in place, leaving
card rows and review logs untouched. See ADR 0219.

    python scripts/restore_reviewed_bindings.py
    python scripts/restore_reviewed_bindings.py --apply --report-json report.json

Stop the API server before ``--apply``: SQLite serializes writers, and a busy
server can hold the database long enough to exhaust the driver's busy timeout.
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from fsrs_core.kernel.clock import SystemClock
from fsrs_core.kernel.ids import UserId
from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError

from fsrs_cards_api.infrastructure.backup.service import BackupService
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.modules.maintenance.reviewed_binding_repair import (
    RepairReport,
    RepairVerificationError,
    apply,
    discover,
    report_to_dict,
    verify,
)

_MAX_PRINTED_PAIRS = 200


def _sqlite_path(database_url: str) -> Path | None:
    parsed = make_url(database_url)
    if parsed.get_backend_name() != "sqlite":
        return None
    database = parsed.database
    if not database or database == ":memory:":
        return None
    return Path(database)


def _integrity_ok(path: Path) -> bool:
    uri = f"file:{path.as_posix()}?mode=ro"
    try:
        with sqlite3.connect(uri, uri=True) as connection:
            row = connection.execute("PRAGMA integrity_check").fetchone()
    except sqlite3.Error:
        return False
    return row is not None and row[0] == "ok"


def _print_report(report: RepairReport) -> None:
    print(
        f"candidates: {len(report.pairs)} pairs, "
        f"{report.review_total} reviews, "
        f"{report.ignored_unreviewed} unreviewed deleted bindings ignored, "
        f"{report.notes_considered} notes considered"
    )
    for pair in report.pairs[:_MAX_PRINTED_PAIRS]:
        due = pair.card.due.date().isoformat()
        print(
            f"  {pair.note_id}  {pair.template_name}  "
            f"state={pair.card.state} reps={pair.card.reps} due={due}  "
            f"restore {pair.old.fsrs_card_id} (park {pair.fresh.fsrs_card_id})"
        )
    if len(report.pairs) > _MAX_PRINTED_PAIRS:
        print(f"  ... {len(report.pairs) - _MAX_PRINTED_PAIRS} more")
    for skip in report.skipped:
        print(f"  skip {skip.note_id} {skip.definition_id}: {skip.reason}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--database-url",
        default="sqlite+pysqlite:///data/library.sqlite",
        help="application database URL",
    )
    parser.add_argument(
        "--user",
        type=UUID,
        default=None,
        help="repair one user; default is every user in the library",
    )
    parser.add_argument(
        "--note",
        type=UUID,
        default=None,
        help="limit the repair to one note id",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="write the repair; without it the run only reports",
    )
    parser.add_argument(
        "--backup-dir",
        type=Path,
        default=None,
        help="snapshot directory; defaults to the library's backups folder",
    )
    parser.add_argument(
        "--report-json",
        type=Path,
        default=None,
        help="write the full report as JSON",
    )
    parser.add_argument(
        "--max-changes",
        type=int,
        default=100,
        help="abort when more pairs would be written than this",
    )
    parser.add_argument(
        "--allow-fresh-side-rows",
        action="store_true",
        help="also replace fresh cards that carry flags, burials, and so on",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="print the report as JSON",
    )
    args = parser.parse_args()

    engine = create_db_engine(args.database_url)
    session_factory = create_session_factory(engine)
    report = RepairReport()
    try:
        with session_factory() as session:
            user_ids = (
                [UserId(args.user)]
                if args.user is not None
                else [
                    UserId(user_id)
                    for user_id in session.execute(
                        select(users.c.user_id).order_by(users.c.user_id)
                    ).scalars()
                ]
            )
            for user_id in user_ids:
                report.merge(
                    discover(
                        session,
                        user_id=user_id,
                        note_id=args.note,
                        allow_fresh_side_rows=args.allow_fresh_side_rows,
                    )
                )
    finally:
        engine.dispose()

    if args.report_json is not None:
        args.report_json.parent.mkdir(parents=True, exist_ok=True)
        args.report_json.write_text(
            json.dumps(report_to_dict(report), indent=2),
            encoding="utf-8",
        )
        print(f"report written to {args.report_json}")
    if args.json:
        print(json.dumps(report_to_dict(report), indent=2))
    else:
        _print_report(report)

    if len(report.pairs) > args.max_changes:
        print(
            f"refusing to change {len(report.pairs)} pairs "
            f"(limit {args.max_changes}); raise --max-changes deliberately"
        )
        return 1
    if not args.apply:
        print("dry run; pass --apply to write the repair")
        return 0
    if not report.pairs:
        print("nothing to repair")
        return 0

    library_path = _sqlite_path(args.database_url)
    if library_path is None:
        print("--apply needs a file-backed SQLite library to snapshot")
        return 1
    library_path = library_path.expanduser().resolve()
    if not library_path.is_file():
        print(f"library file does not exist: {library_path}")
        return 1

    snapshot = BackupService(
        library_path,
        SystemClock(),
        backup_dir=args.backup_dir,
    ).create("pre-restore")
    print(f"snapshot: {snapshot.path}")
    if (
        snapshot.schema_version is not None
        and snapshot.schema_version != EXPECTED_SCHEMA_VERSION
    ):
        print(
            "snapshot schema "
            f"{snapshot.schema_version} != {EXPECTED_SCHEMA_VERSION}; aborting"
        )
        return 1
    if not _integrity_ok(library_path):
        print("library failed PRAGMA integrity_check; aborting")
        return 1

    engine = create_db_engine(args.database_url)
    session_factory = create_session_factory(engine)
    content_factory = SqlContentUnitOfWorkFactory(session_factory)
    try:
        with content_factory() as uow:
            result = apply(uow, report.pairs, now=datetime.now(UTC))
            verify(uow, result.applied)
            uow.commit()
    except RepairVerificationError as error:
        print(f"verification failed: {error}")
        print(f"the snapshot is at {snapshot.path}")
        return 2
    except OperationalError as error:
        print(f"database is busy: {error}")
        print("stop the API server and run --apply again")
        return 1
    finally:
        engine.dispose()

    print(
        f"restored {len(result.applied)} cards "
        f"({report.review_total} reviews); "
        f"{len(result.skipped)} skipped, {len(report.skipped)} unusable"
    )
    for skip in result.skipped:
        print(f"  skipped {skip.note_id} {skip.definition_id}: {skip.reason}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
