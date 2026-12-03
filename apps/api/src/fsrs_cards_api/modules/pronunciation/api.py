"""HTTP API for local pronunciation."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Response

from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

from .models import CustomWord, SpeechResult
from .schemas import (
    PronunciationCustomWordOut,
    PronunciationCustomWordSchema,
    PronunciationSpeechSchema,
    PronunciationStatusOut,
    PronunciationSyllabifyOut,
    PronunciationSyllabifySchema,
    PronunciationVoiceOut,
)
from .service import PronunciationService
from .syllables import syllabify_ipa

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


def _custom_word_out(entry: CustomWord) -> PronunciationCustomWordOut:
    return PronunciationCustomWordOut(
        word=entry.word,
        ipa=entry.ipa,
        syllables=syllabify_ipa(entry.ipa),
    )


@router.get(
    "/custom-words",
    response_model=list[PronunciationCustomWordOut],
)
def list_custom_words(
    user_id: UserDep,
    service: ServiceDep,
) -> list[PronunciationCustomWordOut]:
    del user_id  # The custom word file is shared by every local profile.
    return [_custom_word_out(entry) for entry in service.custom_words()]


@router.put("/custom-words", response_model=PronunciationCustomWordOut)
def save_custom_word(
    body: PronunciationCustomWordSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> PronunciationCustomWordOut:
    del user_id
    return _custom_word_out(service.save_custom_word(body.word, body.ipa))


@router.post(
    "/custom-words/syllabify",
    response_model=PronunciationSyllabifyOut,
)
def syllabify_custom_word(
    body: PronunciationSyllabifySchema,
    user_id: UserDep,
    service: ServiceDep,
) -> PronunciationSyllabifyOut:
    del user_id
    normalized, syllables = service.syllabify(body.ipa)
    return PronunciationSyllabifyOut(ipa=normalized, syllables=syllables)


@router.delete("/custom-words/{word}", status_code=204)
def delete_custom_word(
    word: str,
    user_id: UserDep,
    service: ServiceDep,
) -> Response:
    del user_id
    service.delete_custom_word(word)
    return Response(status_code=204)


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
