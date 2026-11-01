"""Email/password accounts and expiring API tokens.

Downgrading destroys stored email addresses, password hashes, active flags, and
token expiries. The data must be recreated after a downgrade.

The ``users`` table is referenced by most other tables, so batch-mode recreation
fails while SQLite foreign keys are enabled. These are simple column additions
and removals, which SQLite supports directly.

Revision ID: 0008_identity
Revises: 0007_auth
Create Date: 2026-10-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_identity"
down_revision: str | None = "0007_auth"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 8


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("email", sa.String(length=320), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("password_hash", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.create_index("uq_users_email", "users", ["email"], unique=True)

    op.add_column(
        "api_tokens",
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_index("uq_users_email", table_name="users")
    op.drop_column("api_tokens", "expires_at")
    op.drop_column("users", "is_active")
    op.drop_column("users", "password_hash")
    op.drop_column("users", "email")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 7"))
