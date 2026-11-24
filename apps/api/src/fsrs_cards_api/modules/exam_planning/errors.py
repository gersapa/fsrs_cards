"""Errors for the advisory exam-plan API."""

from __future__ import annotations


class ExamPlanningError(Exception):
    """Base error for exam plan requests."""


class ExamPlanNotFound(ExamPlanningError):
    def __init__(self, plan_id: object) -> None:
        super().__init__(f"Exam plan {plan_id} was not found.")
        self.plan_id = plan_id


class ExamPlanRequestInvalid(ExamPlanningError):
    """The requested plan cannot be built."""


class ExamPlanSuperseded(ExamPlanningError):
    """Another replan superseded the plan before this one could be saved."""
