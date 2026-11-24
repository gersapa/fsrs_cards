"""Write a read-only exam-model calibration readiness report.

The report shows whether one user's reset-safe review history is sufficient for
a future per-user fit and validates the optimizer's synthetic calibration
pipeline when an explicit fixture is supplied. It never calls
``fit_grade_model``/``calibrate_grade_model`` with ``source="real"``: real
fitting stays gated on the optimizer's SLICE-07B decision (ADR 0184).

``--observations-output`` additionally writes the portable observations
artifact (schema ``exam_calibration_observations/1``, ADR 0187): the eligible,
pre-reset ``ReviewObservation`` rows in canonical order, plus provenance and the
gate statement. The artifact is **local-only** and contains per-review detail
for one user; do not upload it, commit it, or include it in a shared backup
without an explicit request. Enable ``--include-post-reset`` only for
diagnostics: those rows are excluded from any future fit by design (F-10).

The database is opened read-only (SQLite ``mode=ro``), so neither the report nor
the export can mutate the library.

Examples:

    uv run python scripts/calibrate_exam_model.py --user-id <uuid>
    uv run python scripts/calibrate_exam_model.py --user-id <uuid> \\
        --database-url sqlite+pysqlite:///data/library.sqlite --output report.json
    uv run python scripts/calibrate_exam_model.py --user-id <uuid> \\
        --output report.json --observations-output observations.json
    uv run python scripts/calibrate_exam_model.py --user-id <uuid> \\
        --synthetic-fixture synthetic_observations.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, make_url

from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.exam_optimizer.observations import (
    OBSERVATIONS_EXPORT_SCHEMA,
    REAL_FITTING_GATE,
    ObservationReadiness,
    calibration_pipeline_check,
    observations_export_payload,
    observations_from_payload,
    read_observations,
)

REPORT_SCHEMA = "exam_calibration_readiness/1"


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    user_id = UserId(args.user_id)

    engine = _read_only_engine(args.database_url)
    try:
        session_factory = create_session_factory(engine)
        readiness = read_observations(
            session_factory,
            user_id,
            since=args.since,
            until=args.until,
        )
    finally:
        engine.dispose()

    synthetic_pipeline = None
    if args.synthetic_fixture is not None:
        payload = json.loads(
            Path(args.synthetic_fixture).read_text(encoding="utf-8")
        )
        observations = observations_from_payload(payload)
        synthetic_pipeline = calibration_pipeline_check(
            observations,
            minimum_observations=args.minimum_observations,
        )

    export_metadata = None
    if args.observations_output is not None:
        export_payload = observations_export_payload(
            readiness,
            user_id=user_id,
            since=args.since,
            until=args.until,
            include_post_reset=args.include_post_reset,
        )
        Path(args.observations_output).write_text(
            json.dumps(export_payload, indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )
        export_metadata = {
            "schema": OBSERVATIONS_EXPORT_SCHEMA,
            "path": str(Path(args.observations_output)),
            "count": export_payload["count"],
            "eligible": readiness.eligible_observations,
            "included": export_payload["count"],
            "include_post_reset": args.include_post_reset,
        }

    report = build_report(
        readiness,
        database_label=_database_label(args.database_url),
        user_id=user_id,
        minimum_observations=args.minimum_observations,
        since=args.since,
        until=args.until,
        synthetic_pipeline=synthetic_pipeline,
        observations_export=export_metadata,
    )
    rendered = json.dumps(report, indent=2, sort_keys=True)

    if args.output is None:
        print(rendered)
        return 0

    Path(args.output).write_text(rendered + "\n", encoding="utf-8")
    check = readiness.minimum_check(args.minimum_observations)
    message = (
        f"Wrote calibration readiness report to {args.output} "
        f"({readiness.total_observations} observation(s), "
        f"minimum met: {check.meets_minimum})."
    )
    if export_metadata is not None:
        message += (
            f" Wrote {export_metadata['count']} observation(s) to "
            f"{export_metadata['path']}."
        )
    print(message)
    return 0


def build_report(
    readiness: ObservationReadiness,
    *,
    database_label: str,
    user_id: UserId,
    minimum_observations: int,
    since: datetime | None,
    until: datetime | None,
    synthetic_pipeline: dict[str, object] | None,
    observations_export: dict[str, object] | None,
) -> dict[str, object]:
    """Build the JSON-ready report without touching the database."""

    return {
        "schema": REPORT_SCHEMA,
        "generated_at": datetime.now(UTC).isoformat(),
        "source": "real",
        "database": database_label,
        "user_id": str(user_id),
        "window": {
            "since": None if since is None else since.isoformat(),
            "until": None if until is None else until.isoformat(),
        },
        "readiness": readiness.to_dict(),
        "minimum_data": readiness.minimum_check(minimum_observations).to_dict(),
        "observations_export": observations_export,
        "real_fitting": {
            "gated": True,
            "statement": REAL_FITTING_GATE,
        },
        "synthetic_pipeline": synthetic_pipeline,
    }


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Write a read-only calibration readiness report for one user. "
            "Real fitting is gated by the optimizer's SLICE-07B decision."
        )
    )
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL") or _default_database_url(),
        help="SQLAlchemy URL; defaults to DATABASE_URL or the app library path",
    )
    parser.add_argument(
        "--user-id",
        required=True,
        type=UUID,
        help="User whose review history is summarized",
    )
    parser.add_argument(
        "--output",
        default=None,
        help="Write the JSON report to this path instead of stdout",
    )
    parser.add_argument(
        "--observations-output",
        default=None,
        help=(
            "Write the local-only observations artifact "
            f"({OBSERVATIONS_EXPORT_SCHEMA}) to this path; the database is "
            "never written"
        ),
    )
    parser.add_argument(
        "--include-post-reset",
        action="store_true",
        help=(
            "Diagnostics only: include post-reset observations in the export. "
            "They are excluded from any future fit by design (F-10)."
        ),
    )
    parser.add_argument(
        "--minimum-observations",
        type=int,
        default=50,
        help="Eligible (pre-reset) observation count required for a future fit",
    )
    parser.add_argument(
        "--synthetic-fixture",
        default=None,
        help=(
            "Optional JSON fixture; exercises calibrate_grade_model with "
            "source='synthetic' and includes its report"
        ),
    )
    parser.add_argument(
        "--since",
        type=_parse_datetime,
        default=None,
        help="Inclusive lower review_time bound (ISO-8601, timezone-aware)",
    )
    parser.add_argument(
        "--until",
        type=_parse_datetime,
        default=None,
        help="Exclusive upper review_time bound (ISO-8601, timezone-aware)",
    )
    return parser


def _default_database_url() -> str:
    library_path = Path(
        os.environ.get("LIBRARY_PATH", "data/library.sqlite")
    ).expanduser().resolve()
    return f"sqlite+pysqlite:///{library_path.as_posix()}"


def _read_only_engine(url: str) -> Engine:
    """Open SQLite with ``mode=ro`` so the readiness report cannot write."""

    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite":
        return create_engine(url)
    database = parsed.database
    if database is None or database == ":memory:":
        raise SystemExit("a file-backed SQLite database is required")
    path = Path(database).expanduser()
    if not path.is_absolute():
        path = path.resolve()
    if not path.exists():
        raise SystemExit(f"database not found: {path}")
    read_only_url = (
        f"sqlite+pysqlite:///file:{path.as_posix()}?mode=ro&uri=true"
    )
    return create_engine(read_only_url, connect_args={"uri": True})


def _database_label(url: str) -> str:
    try:
        return make_url(url).render_as_string(hide_password=True)
    except Exception:  # pragma: no cover - defensive for malformed input
        return "<unparsed database url>"


def _parse_datetime(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise argparse.ArgumentTypeError("datetime must be timezone-aware")
    return parsed


if __name__ == "__main__":
    sys.exit(main())
