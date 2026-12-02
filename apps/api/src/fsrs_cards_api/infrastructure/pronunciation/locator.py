"""Filesystem layout of the model and cache roots."""

from __future__ import annotations

import os
from pathlib import Path

MODEL_DIR_ENV = "FSRS_PRONUNCIATION_MODEL_DIR"
MODEL_DIR_NAME = "pronunciation"


def resolve_model_root(library_file: str | None) -> Path:
    """Resolve the shared voice directory.

    Desktop sets ``FSRS_PRONUNCIATION_MODEL_DIR`` so every profile shares one
    voice install. Dev and hosted runs fall back to a models directory beside
    the library, matching the embedding-model convention.
    """

    configured = os.environ.get(MODEL_DIR_ENV)
    if configured:
        return Path(configured).expanduser()
    if library_file:
        return (
            Path(library_file).expanduser().resolve().parent
            / "models"
            / MODEL_DIR_NAME
        )
    return Path("data") / "models" / MODEL_DIR_NAME


def resolve_cache_root(library_file: str | None) -> Path:
    """Resolve the disposable cache beside the library."""

    if library_file:
        return (
            Path(library_file).expanduser().resolve().parent
            / "cache"
            / MODEL_DIR_NAME
        )
    return Path("data") / "cache" / MODEL_DIR_NAME
