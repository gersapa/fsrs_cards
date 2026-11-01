"""Health endpoint; proves the app, database, and sibling libraries are wired."""

from __future__ import annotations

import exam_revision
import fsrs_core
from fastapi import APIRouter
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from fsrs_cards_api.shared.dependencies import ContextDep
from fsrs_cards_api.shared.errors import ApiError

router = APIRouter(tags=["health"])


@router.get("/health")
def health(context: ContextDep) -> dict[str, str]:
    try:
        with context.db_engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise ApiError(
            503,
            "database_unavailable",
            "The library database is unavailable.",
        ) from exc
    return {
        "status": "ok",
        "database": "ok",
        "fsrs_core_version": fsrs_core.__version__,
        "exam_revision_version": exam_revision.__version__,
        "library_file": context.library_file or "",
    }
