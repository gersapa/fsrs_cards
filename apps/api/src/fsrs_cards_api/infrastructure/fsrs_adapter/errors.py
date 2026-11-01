"""Translate storage exceptions into fsrs-core domain errors.

SQL/ORM exception types never cross the port boundary. SQLite reports
constraint failures as messages; PostgreSQL uses constraint names. These
helpers recognise both shapes and are intentionally narrow.
"""

from __future__ import annotations

from sqlalchemy.exc import IntegrityError


def _message(exc: IntegrityError) -> str:
    return f"{exc} {exc.orig!r}"


def unique_conflict_columns(exc: IntegrityError) -> tuple[str, ...] | None:
    """Return the ``table.column`` list of a SQLite UNIQUE failure, if any."""
    message = str(exc.orig)
    marker = "UNIQUE constraint failed:"
    if marker not in message:
        return None
    tail = message.split(marker, 1)[1]
    return tuple(part.strip() for part in tail.split(",") if part.strip())


def mentions_constraint(exc: IntegrityError, name: str) -> bool:
    return name in _message(exc)


def is_foreign_key_violation(exc: IntegrityError) -> bool:
    message = str(exc.orig).lower()
    return "foreign key constraint failed" in message or "violates foreign key" in message


def is_not_null_violation(exc: IntegrityError) -> bool:
    return "not null constraint failed" in str(exc.orig).lower()


def is_check_violation(exc: IntegrityError) -> bool:
    return "check constraint failed" in str(exc.orig).lower()


def describe(exc: IntegrityError) -> str:
    """A stable, non-leaking description for ValidationError messages."""
    if is_foreign_key_violation(exc):
        return "storage rejected the write: referenced row is missing or in use"
    if unique_conflict_columns(exc):
        return "storage rejected the write: duplicate value"
    if is_check_violation(exc):
        return "storage rejected the write: value violates a constraint"
    if is_not_null_violation(exc):
        return "storage rejected the write: a required value is missing"
    return "storage rejected the write"
