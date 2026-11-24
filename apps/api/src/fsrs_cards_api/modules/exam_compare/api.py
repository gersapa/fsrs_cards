"""Advisory, read-only four-policy comparison endpoint (ADR 0183)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from fsrs_cards_api.modules.exam_compare.schemas import (
    CompareExamPoliciesSchema,
    PolicyComparisonOut,
    policy_comparison_out,
)
from fsrs_cards_api.modules.exam_compare.service import ExamCompareService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1/exam-plans", tags=["exam-compare"])


def _service(context: ContextDep) -> ExamCompareService:
    return ExamCompareService(context.session_factory, context.clock)


ServiceDep = Annotated[ExamCompareService, Depends(_service)]


@router.post("/compare", response_model=PolicyComparisonOut)
def compare_exam_policies(
    payload: CompareExamPoliciesSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> PolicyComparisonOut:
    return policy_comparison_out(service.compare(user, payload))
