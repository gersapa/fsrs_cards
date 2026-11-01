"""Create a hosted user (optionally with email/password) and an API token.

Run against a migrated library/database:

    python scripts/create_user.py --display-name "Learner" --database-url postgresql+psycopg://...
    echo "long-password" | python scripts/create_user.py --display-name "Learner" \\
        --email learner@example.com --password-stdin --no-token
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, datetime
from uuid import uuid4

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select
from sqlalchemy.exc import IntegrityError

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.identity.passwords import (
    hash_password,
    validate_password_strength,
)
from fsrs_cards_api.infrastructure.identity.tokens import create_api_token
from fsrs_cards_api.infrastructure.identity.users import (
    find_user_by_email,
    normalize_email,
)
from fsrs_cards_api.modules.identity.service import IdentitySettings


def main() -> int:
    parser = argparse.ArgumentParser(description="Create a user and API token")
    parser.add_argument("--display-name", required=True)
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL")
        or "sqlite+pysqlite:///data/library.sqlite",
    )
    parser.add_argument("--local", action="store_true", help="Mark as the local profile")
    parser.add_argument("--email", default=None, help="Hosted account email")
    parser.add_argument(
        "--password-stdin",
        action="store_true",
        help="Read the account password from stdin (requires --email)",
    )
    parser.add_argument("--token-label", default="hosted")
    parser.add_argument(
        "--no-token",
        action="store_true",
        help="Only create the user; do not issue a token",
    )
    args = parser.parse_args()

    if args.email is None and args.password_stdin:
        parser.error("--password-stdin requires --email")
    if args.email is not None and not args.password_stdin:
        parser.error("--email requires --password-stdin")
    if args.local and args.email is not None:
        parser.error("--local cannot be combined with --email")

    password: str | None = None
    normalized_email: str | None = None
    password_hash: str | None = None
    if args.email is not None:
        normalized_email = normalize_email(args.email)
        if "@" not in normalized_email:
            print("email must contain @", file=sys.stderr)
            return 2
        password = sys.stdin.readline().rstrip("\r\n")
        min_length = IdentitySettings.from_env("bearer").password_min_length
        try:
            validate_password_strength(password, min_length)
        except ValueError as exc:
            print(str(exc), file=sys.stderr)
            return 2
        password_hash = hash_password(password)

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
            if normalized_email is not None and find_user_by_email(
                session, normalized_email
            ) is not None:
                print(f"Email already exists: {normalized_email}", file=sys.stderr)
                return 1

            values: dict[str, object] = {
                "user_id": user_id,
                "display_name": args.display_name,
                "is_local": args.local,
                "created_at": now,
                "updated_at": now,
            }
            if normalized_email is not None:
                values["email"] = normalized_email
                values["password_hash"] = password_hash
                values["is_active"] = True

            token = None
            try:
                session.execute(insert(users).values(**values))
                if not args.no_token:
                    _token_id, token = create_api_token(
                        session,
                        user_id,
                        label=args.token_label,
                        now=now,
                    )
                session.commit()
            except IntegrityError as exc:
                session.rollback()
                print(f"Could not create user: {exc.orig}", file=sys.stderr)
                return 1
    finally:
        engine.dispose()

    print(f"user_id={user_id}")
    if token is not None:
        print(f"token={token}")
        print("Store the token now; only its hash is saved.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
