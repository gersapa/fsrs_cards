"""FastAPI application entry point."""

from __future__ import annotations

from fsrs_cards_api.app_factory import create_app

__all__ = ["app", "create_app"]

app = create_app()
