"""Canonical tag normalization shared by notes and documents."""

from __future__ import annotations

import unicodedata


def canonical_tag(name: str) -> str:
    """Trim, lowercase, and NFC-normalize one tag name."""
    return unicodedata.normalize("NFC", name.strip().lower())
