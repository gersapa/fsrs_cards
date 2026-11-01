"""Health endpoint tests; these also prove the sibling packages import."""

from __future__ import annotations

import exam_revision
import fsrs_core
from fastapi.testclient import TestClient


def test_health_reports_status(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"


def test_health_reports_dependency_versions(client: TestClient) -> None:
    body = client.get("/health").json()
    assert body["fsrs_core_version"] == fsrs_core.__version__
    assert body["exam_revision_version"] == exam_revision.__version__
    assert body["library_file"].endswith("library.sqlite")
