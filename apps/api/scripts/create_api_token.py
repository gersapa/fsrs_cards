"""Issue another API token for an existing user."""

from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import select

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.identity.tokens import create_api_token


def main() -> int:
    parser = argparse.ArgumentParser(description="Issue an API token")
    parser.add_argument("--user-id", required=True)
    parser.add_argument("--label", default="hosted")
    parser.add_argument(
        "--expires-in-days",
        type=int,
        default=None,
        help="Optional expiry; omitted means the token never expires",
    )
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL")
        or "sqlite+pysqlite:///data/library.sqlite",
    )
    args = parser.parse_args()
    try:
        user_id = UserId(UUID(args.user_id))
    except ValueError:
        print("user id must be a UUID", file=sys.stderr)
        return 2

    engine = create_db_engine(args.database_url)
    session_factory = create_session_factory(engine)
    try:
        with session_factory() as session:
            exists = session.execute(
                select(users.c.user_id).where(users.c.user_id == user_id)
            ).scalar_one_or_none()
            if exists is None:
                print(f"no such user: {user_id}", file=sys.stderr)
                return 1
            now = datetime.now(UTC)
            if args.expires_in_days is not None and args.expires_in_days <= 0:
                print("--expires-in-days must be positive", file=sys.stderr)
                return 2
            expires_at = (
                now + timedelta(days=args.expires_in_days)
                if args.expires_in_days is not None
                else None
            )
            _token_id, token = create_api_token(
                session,
                user_id,
                label=args.label,
                now=now,
                expires_at=expires_at,
            )
            session.commit()
    finally:
        engine.dispose()
    print(f"token={token}")
    print("Store the token now; only its hash is saved.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
