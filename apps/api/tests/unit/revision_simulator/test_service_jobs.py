"""Service-level tests with a fake worker process."""

from __future__ import annotations

import json
import threading
import time
from typing import Any, cast
from uuid import uuid4

import pytest
from fsrs_core.kernel.clock import SystemClock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.exam_optimizer.revision import generic_preset
from fsrs_cards_api.modules.revision_simulator.errors import RevisionJobActive
from fsrs_cards_api.modules.revision_simulator.service import (
    RevisionSimulationService,
)

TIMEOUT_SECONDS = 5.0


class BlockingStdout:
    """Iterate the supplied lines, then block until the service closes it."""

    def __init__(self, messages: list[tuple[object, ...]]) -> None:
        self._lines = [json.dumps(list(message)) + "\n" for message in messages]
        self._closed = threading.Event()

    def __iter__(self) -> BlockingStdout:
        return self

    def __next__(self) -> str:
        if self._lines:
            return self._lines.pop(0)
        self._closed.wait(timeout=TIMEOUT_SECONDS)
        raise StopIteration

    def close(self) -> None:
        self._closed.set()


class FakeProcess:
    def __init__(self, messages: list[tuple[object, ...]]) -> None:
        self.stdout = BlockingStdout(messages)
        self.pid = 4242

    def poll(self) -> int:
        return 0

    def wait(self, timeout: float | None = None) -> int:
        return 0


def _payload() -> dict[str, Any]:
    return {
        "schema_version": "0.1.0",
        "scenario": {
            "scenario_id": "unit",
            "exam_at": "2027-03-05T04:00:00+00:00",
            "plan_start_at": "2027-03-01T04:00:00+00:00",
            "time_zone": "UTC",
            "day_start_hour": 4,
        },
        "collection": {
            "tiers": [
                {"studied": 4, "recall_target": 0.95},
                {"studied": 4, "recall_target": 0.85},
                {"studied": 4, "recall_target": None},
            ],
            "preset": generic_preset(),
            "subject_id": "unit",
            "deck_weights": [5.0, 5.0],
        },
        "options": {"search_rollouts": 1, "validation_rollouts": 1},
        "strategies": ["NO_REVIEWS"],
        "reverse": None,
        "recall_at": None,
        "card_sample_per_tier": 0,
    }


def _service(
    monkeypatch: pytest.MonkeyPatch,
    messages: list[tuple[object, ...]],
) -> RevisionSimulationService:
    process = FakeProcess(messages)
    monkeypatch.setattr(
        RevisionSimulationService,
        "_start_process",
        staticmethod(lambda payload, workers: process),
    )
    factory = cast(sessionmaker[Session], None)
    return RevisionSimulationService(factory, SystemClock())


def _wait_status(
    service: RevisionSimulationService,
    user: UserId,
    job_id: str,
    status: str,
) -> Any:
    deadline = time.monotonic() + TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        body = service.get(user, job_id)
        if body.status == status:
            return body
        time.sleep(0.01)
    raise AssertionError(f"job never reached {status}: {service.get(user, job_id)}")


def test_one_active_job_per_user(monkeypatch: pytest.MonkeyPatch) -> None:
    service = _service(monkeypatch, [])
    user = UserId(uuid4())
    service.create(user, _payload(), 1)
    with pytest.raises(RevisionJobActive):
        service.create(user, _payload(), 1)
    service.dispose()


def test_progress_and_result_are_applied(monkeypatch: pytest.MonkeyPatch) -> None:
    service = _service(
        monkeypatch,
        [
            ("progress", "Screening protection policies", 2, 4),
            ("result", {"schema_version": "0.1.0", "engine_id": "revision_planner"}),
        ],
    )
    user = UserId(uuid4())
    job_id = service.create(user, _payload(), 1)
    body = _wait_status(service, user, job_id, "succeeded")
    assert body.progress == 1.0
    assert body.result == {
        "schema_version": "0.1.0",
        "engine_id": "revision_planner",
    }
    service.dispose()


def test_a_worker_error_is_sanitized(monkeypatch: pytest.MonkeyPatch) -> None:
    service = _service(
        monkeypatch,
        [("error", "revision_request_invalid", "tier 1 is invalid")],
    )
    user = UserId(uuid4())
    job_id = service.create(user, _payload(), 1)
    body = _wait_status(service, user, job_id, "failed")
    assert body.error is not None
    assert body.error.code == "revision_request_invalid"
    assert body.error.message == "tier 1 is invalid"
    service.dispose()
