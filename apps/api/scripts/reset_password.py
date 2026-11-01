"""Reset a hosted user's password and revoke all of their API tokens.

There is no email-based password recovery in this release; an operator with
database access runs this script.

    echo "new-long-password" | python scripts/reset_password.py \\
        --email learner@example.com --password-stdin --database-url ...

Exit codes: 0 success, 1 no such user, 2 bad input or weak password.
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, datetime
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.identity.passwords import (
    hash_password,
    validate_password_strength,
)
from fsrs_cards_api.infrastructure.identity.tokens import revoke_all_tokens_for_user
from fsrs_cards_api.infrastructure.identity.users import (
    find_user_by_email,
    find_user_by_id,
    normalize_email,
    update_password_hash,
)
from fsrs_cards_api.modules.identity.service import IdentitySettings


def main() -> int:
    parser = argparse.ArgumentParser(description="Reset a hosted user's password")
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--email", default=None)
    target.add_argument("--user-id", default=None)
    parser.add_argument(
        "--password-stdin",
        action="store_true",
        help="Read the new password from stdin",
    )
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL")
        or "sqlite+pysqlite:///data/library.sqlite",
    )
    args = parser.parse_args()

    if not args.password_stdin:
        parser.error("--password-stdin is required")
    if args.user_id is not None:
        try:
            user_id = UserId(UUID(args.user_id))
        except ValueError:
            print("user id must be a UUID", file=sys.stderr)
            return 2
    else:
        user_id = None

    password = sys.stdin.readline().rstrip("\r\n")
    min_length = IdentitySettings.from_env("bearer").password_min_length
    try:
        validate_password_strength(password, min_length)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    password_hash = hash_password(password)
    now = datetime.now(UTC)

    engine = create_db_engine(args.database_url)
    session_factory = create_session_factory(engine)
    try:
        with session_factory() as session:
            if args.email is not None:
                user = find_user_by_email(session, normalize_email(args.email))
            else:
                user = find_user_by_id(session, user_id) if user_id is not None else None
            if user is None:
                print("no such user", file=sys.stderr)
                return 1
            update_password_hash(session, user.user_id, password_hash, now=now)
            revoked = revoke_all_tokens_for_user(session, user.user_id, now=now)
            session.commit()
    finally:
        engine.dispose()

    print(f"user_id={user.user_id}")
    print(f"revoked_tokens={revoked}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
