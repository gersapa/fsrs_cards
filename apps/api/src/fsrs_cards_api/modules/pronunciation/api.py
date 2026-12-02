"""HTTP API for local pronunciation."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Response

from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

from .models import SpeechResult
from .schemas import (
    PronunciationSpeechSchema,
    PronunciationStatusOut,
    PronunciationVoiceOut,
)
from .service import PronunciationService

router = APIRouter(prefix="/v1/pronunciation", tags=["pronunciation"])
UserDep = LocalUserDep


def _service(context: ContextDep) -> PronunciationService:
    return context.pronunciation_service


ServiceDep = Annotated[PronunciationService, Depends(_service)]


@router.get("/status", response_model=PronunciationStatusOut)
def pronunciation_status(
    user_id: UserDep,
    service: ServiceDep,
) -> PronunciationStatusOut:
    del user_id  # Authentication and profile scope; status carries no user data.
    status = service.status()
    return PronunciationStatusOut(
        available=status.available,
        engine=status.engine,
        voices=[
            PronunciationVoiceOut(
                id=voice.id,
                name=voice.name,
                language=voice.language,
                sample_rate=voice.sample_rate,
            )
            for voice in status.voices
        ],
        hint=status.hint,
    )


@router.post(
    "",
    responses={
        200: {
            "content": {"audio/wav": {}},
            "description": "A complete 16-bit mono WAV pronunciation.",
        }
    },
)
def pronounce(
    body: PronunciationSpeechSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> Response:
    result: SpeechResult = service.synthesize(user_id, body.text, body.voice_id)
    return Response(
        content=result.audio,
        media_type="audio/wav",
        headers={
            "Cache-Control": "no-store",
            "X-Pronunciation-Cache": "hit" if result.cache_hit else "miss",
            "X-Content-Type-Options": "nosniff",
        },
    )
