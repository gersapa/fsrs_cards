"""Rebuild statistics projections after a projection-rule change.

Run against a migrated library/database whenever ``STATISTICS_RULE_VERSION``
changes, or when an imported library carries an older version:

    python scripts/recompute_statistics.py --all
    python scripts/recompute_statistics.py --user <user-id>

Reads fall back to the exact raw review log for any user whose stored version
differs, so statistics stay correct while a rebuild is pending; this command
only replaces the slow fallback with the projection again.
"""

from __future__ import annotations

import argparse
import os
import sys
from uuid import UUID

from sqlalchemy import select

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.statistics.projections import (
    STATISTICS_RULE_VERSION,
    rebuild_user,
)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--all", action="store_true", help="rebuild every user")
    target.add_argument("--user", type=UUID, help="rebuild one user id")
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL")
        or "sqlite+pysqlite:///data/library.sqlite",
    )
    args = parser.parse_args()

    engine = create_db_engine(args.database_url)
    session_factory = create_session_factory(engine)
    rebuilt = 0
    try:
        with session_factory() as session:
            statement = select(users.c.user_id).order_by(users.c.user_id)
            if args.user is not None:
                statement = statement.where(users.c.user_id == args.user)
            identifiers = [row for row in session.execute(statement).scalars()]
            if args.user is not None and not identifiers:
                print(f"user not found: {args.user}", file=sys.stderr)
                return 1
            for user_id in identifiers:
                rebuild_user(session, user_id)
                session.commit()
                rebuilt += 1
                print(f"rebuilt {user_id}", flush=True)
    finally:
        engine.dispose()

    print(f"rule version {STATISTICS_RULE_VERSION}; users rebuilt: {rebuilt}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
