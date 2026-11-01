"""Create a hosted user (and optionally an API token).

Run against a migrated library/database:

    python scripts/create_user.py --display-name "Learner" --database-url postgresql+psycopg://...
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, datetime
from uuid import uuid4

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.identity.tokens import create_api_token


def main() -> int:
    parser = argparse.ArgumentParser(description="Create a user and API token")
    parser.add_argument("--display-name", required=True)
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL")
        or "sqlite+pysqlite:///data/library.sqlite",
    )
    parser.add_argument("--local", action="store_true", help="Mark as the local profile")
    parser.add_argument("--token-label", default="hosted")
    parser.add_argument(
        "--no-token",
        action="store_true",
        help="Only create the user; do not issue a token",
    )
    args = parser.parse_args()

    engine = create_db_engine(args.database_url)
    session_factory = create_session_factory(engine)
    user_id = UserId(uuid4())
    now = datetime.now(UTC)
    try:
        with session_factory() as session:
            if args.local:
                existing = session.execute(
                    select(users.c.user_id).where(users.c.is_local.is_(True))
                ).scalar_one_or_none()
                if existing is not None:
                    print(f"Local profile already exists: {existing}", file=sys.stderr)
                    return 1
            session.execute(
                insert(users).values(
                    user_id=user_id,
                    display_name=args.display_name,
                    is_local=args.local,
                    created_at=now,
                    updated_at=now,
                )
            )
            token = None
            if not args.no_token:
                _token_id, token = create_api_token(
                    session,
                    user_id,
                    label=args.token_label,
                    now=now,
                )
            session.commit()
    finally:
        engine.dispose()

    print(f"user_id={user_id}")
    if token is not None:
        print(f"token={token}")
        print("Store the token now; only its hash is saved.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
