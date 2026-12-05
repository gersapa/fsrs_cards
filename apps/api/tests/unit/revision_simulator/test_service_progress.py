"""Structured stage progress and cancellation for simulator jobs."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, cast
from uuid import uuid4

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.revision_simulator.models import RevisionSimulationJob
from fsrs_cards_api.modules.revision_simulator.service import (
    RevisionSimulationService,
)

USER_ID: UserId = UserId(uuid4())
NOW = datetime(2026, 12, 5, 12, 0, tzinfo=UTC)


class FixedClock:
    def now_utc(self) -> datetime:
        return NOW


def build_service() -> RevisionSimulationService:
    return RevisionSimulationService(
        session_factory=cast(Any, lambda: None),
        clock=FixedClock(),
        database_url="sqlite://",
    )


def build_job(**overrides: Any) -> RevisionSimulationJob:
    return RevisionSimulationJob(
        job_id="job-1",
        user_id=USER_ID,
        source="synthetic",
        workers=1,
        created_at=NOW,
        updated_at=NOW,
        status="running",
        **overrides,
    )


def apply_plan(service: RevisionSimulationService, job: RevisionSimulationJob) -> None:
    service._apply(
        job,
        {
            "type": "stage_plan",
            "mode": "forward",
            "weight_source": "planned-work",
            "stages": [
                {"id": "strategy:a", "label": "A", "index": 1, "count": 2, "weight": 1},
                {"id": "strategy:b", "label": "B", "index": 2, "count": 2, "weight": 3},
            ],
        },
    )


def test_stage_plan_and_progress_define_segments_and_stage() -> None:
    service = build_service()
    job = build_job()
    apply_plan(service, job)
    service._apply(
        job,
        {
            "type": "progress",
            "phase": "Strategy 2 of 2 · b",
            "completed": 50,
            "total": 100,
            "unit": "work units",
            "current_done": 3,
            "current_total": 5,
            "stage": {
                "id": "strategy:b",
                "label": "B",
                "index": 2,
                "count": 2,
            },
        },
    )

    out = service._out(job)

    assert out.message == "Strategy 2 of 2 · b"
    assert [stage.state for stage in out.stages] == ["done", "active"]
    assert out.stages[0].progress == 1.0
    assert out.stages[1].progress == 0.5
    assert out.overall is not None
    assert out.overall.completed_stages == 1
    assert out.overall.total_stages == 2
    assert out.overall.progress == 0.5
    assert out.stage is not None
    assert out.stage.label == "B"
    assert out.stage.unit == "work units"
    assert out.stage.current_done == 3


def test_result_marks_every_stage_done() -> None:
    service = build_service()
    job = build_job()
    apply_plan(service, job)
    service._apply(job, {"type": "result", "result": {"ok": True}})

    out = service._out(job)

    assert out.status == "succeeded"
    assert [stage.state for stage in out.stages] == ["done", "done"]
    assert out.overall is not None
    assert out.overall.progress == 1.0


def test_cancel_is_idempotent_and_cannot_become_a_failure() -> None:
    service = build_service()
    job = build_job(stage_id="strategy:b", stage_label="B", stage_index=2, stage_count=2)
    apply_plan(service, job)
    service._jobs[job.job_id] = job

    first = service.cancel(USER_ID, job.job_id)
    service._apply(job, {"type": "progress", "phase": "late", "completed": 1})
    service._fail(job, "late", "late failure")
    second = service.cancel(USER_ID, job.job_id)

    assert first.status == "cancelled"
    assert first.cancel_requested is True
    assert second.status == "cancelled"
    assert job.phase == "Cancelled"
    assert job.error_code is None
    assert [stage.state for stage in second.stages] == ["done", "cancelled"]


def test_failed_job_marks_the_active_stage_as_error() -> None:
    service = build_service()
    job = build_job()
    apply_plan(service, job)
    service._apply(
        job,
        {
            "type": "progress",
            "phase": "Strategy 1 of 2 · a",
            "completed": 1,
            "total": 10,
            "stage": {"id": "strategy:a", "label": "A", "index": 1, "count": 2},
        },
    )
    service._fail(job, "boom", "The simulation failed.")

    out = service._out(job)

    assert [stage.state for stage in out.stages] == ["error", "pending"]
    assert out.overall is not None
    assert out.overall.completed_stages == 0
