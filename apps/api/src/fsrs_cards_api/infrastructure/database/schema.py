"""Shared library schema metadata.

The library schema version is a public interoperability contract. Migrations
set ``library_meta.schema_version``; the desktop entry point and the import
formats compare against the same constant so they cannot drift.
"""

from __future__ import annotations

EXPECTED_SCHEMA_VERSION = 35
