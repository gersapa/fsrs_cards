"""Compact SQLite storage types for the FSRS review log.

The logical values are unchanged: aware UTC datetimes, calendar dates, and the
``card``/``deck``/``preset`` retention strings. SQLite stores them as epoch
microseconds, epoch days, and a one-byte code; PostgreSQL keeps its native
timestamp, date, and small-integer types.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

from fsrs_core.domain.overrides import RetentionSource
from sqlalchemy import BigInteger, Date, DateTime, Integer, LargeBinary, SmallInteger, Uuid
from sqlalchemy.engine import Dialect
from sqlalchemy.types import TypeDecorator, TypeEngine

EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
EPOCH_DATE = date(1970, 1, 1)

_RETENTION_CODES = {
    RetentionSource.CARD.value: 0,
    RetentionSource.DECK.value: 1,
    RetentionSource.PRESET.value: 2,
}
_RETENTION_NAMES = {code: name for name, code in _RETENTION_CODES.items()}


class UtcDateTimeMicros(TypeDecorator[datetime]):
    """Store aware UTC datetimes as microseconds since the Unix epoch on SQLite."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine[Any]:
        if dialect.name == "sqlite":
            return dialect.type_descriptor(BigInteger())
        return dialect.type_descriptor(DateTime(timezone=True))

    def process_bind_param(
        self, value: datetime | None, dialect: Dialect
    ) -> int | datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("Naive datetimes are not allowed; pass an aware UTC datetime.")
        normalized = value.astimezone(UTC)
        if dialect.name == "sqlite":
            delta = normalized - EPOCH
            return (
                delta.days * 86_400_000_000
                + delta.seconds * 1_000_000
                + delta.microseconds
            )
        return normalized

    def process_result_value(self, value: Any, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
        if isinstance(value, str):
            parsed = datetime.fromisoformat(value)
            return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed.astimezone(UTC)
        if isinstance(value, int):
            return EPOCH + timedelta(microseconds=value)
        raise TypeError(f"Unsupported stored timestamp: {type(value)!r}")


class StudyDayInt(TypeDecorator[date]):
    """Store a calendar day as days since 1970-01-01 on SQLite."""

    impl = Date
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine[Any]:
        if dialect.name == "sqlite":
            return dialect.type_descriptor(Integer())
        return dialect.type_descriptor(Date())

    def process_bind_param(
        self, value: date | None, dialect: Dialect
    ) -> int | date | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            value = value.date()
        if not isinstance(value, date):
            raise TypeError(f"Expected a date, got {type(value)!r}")
        if dialect.name == "sqlite":
            return (value - EPOCH_DATE).days
        return value

    def process_result_value(self, value: Any, dialect: Dialect) -> date | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            return value.date()
        if isinstance(value, date):
            return value
        if isinstance(value, str):
            return date.fromisoformat(value)
        if isinstance(value, int):
            return EPOCH_DATE + timedelta(days=value)
        raise TypeError(f"Unsupported stored study day: {type(value)!r}")


class UuidBlob(TypeDecorator[UUID]):
    """Store a UUID as 16 raw bytes on SQLite and native UUID on PostgreSQL."""

    impl = Uuid(as_uuid=True)
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine[Any]:
        if dialect.name == "sqlite":
            return dialect.type_descriptor(LargeBinary(16))
        return dialect.type_descriptor(Uuid(as_uuid=True))

    def process_bind_param(
        self, value: UUID | str | bytes | None, dialect: Dialect
    ) -> UUID | bytes | None:
        if value is None:
            return None
        if isinstance(value, bytes):
            decoded = UUID(bytes=value)
        elif isinstance(value, str):
            decoded = UUID(value)
        elif isinstance(value, UUID):
            decoded = value
        else:
            raise TypeError(f"Expected a UUID, got {type(value)!r}")
        if dialect.name == "sqlite":
            return decoded.bytes
        return decoded

    def process_result_value(self, value: Any, dialect: Dialect) -> UUID | None:
        if value is None:
            return None
        if isinstance(value, UUID):
            return value
        if isinstance(value, bytes):
            return UUID(bytes=value)
        if isinstance(value, str):
            return UUID(value)
        raise TypeError(f"Unsupported stored UUID: {type(value)!r}")


class RetentionSourceCode(TypeDecorator[str]):
    """Store the retention source as a one-byte code on both dialects."""

    impl = SmallInteger
    cache_ok = True

    def process_bind_param(
        self, value: RetentionSource | str | int | None, dialect: Dialect
    ) -> int | None:
        if value is None:
            return None
        if isinstance(value, RetentionSource):
            return _RETENTION_CODES[value.value]
        if isinstance(value, int):
            if value not in _RETENTION_NAMES:
                raise ValueError(f"Invalid retention source code: {value}")
            return value
        try:
            return _RETENTION_CODES[value]
        except KeyError as exc:
            raise ValueError(f"Invalid retention source: {value!r}") from exc

    def process_result_value(self, value: Any, dialect: Dialect) -> str | None:
        if value is None:
            return None
        if isinstance(value, int):
            try:
                return _RETENTION_NAMES[value]
            except KeyError as exc:
                raise ValueError(f"Invalid retention source code: {value}") from exc
        if isinstance(value, str) and value in _RETENTION_CODES:
            return value
        raise TypeError(f"Unsupported stored retention source: {value!r}")
