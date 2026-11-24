"""Shared library schema metadata.

The library schema version is a public interoperability contract. Migrations
set ``library_meta.schema_version``; the desktop entry point and the import
formats compare against the same constant so they cannot drift.
"""

from __future__ import annotations

EXPECTED_SCHEMA_VERSION = 51

# The Alembic head this build knows. Bump this with **every** revision,
# including data-only revisions (for example 0031 and 0032), which deliberately
# do not change ``library_meta.schema_version``. The desktop sidecar uses it to
# skip a no-op migration on launch; a test compares it with the migration head.
EXPECTED_ALEMBIC_REVISION = "0053_exam_plan_grade_model_provenance"
