"""HTTP API for the companion image media store."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Header, Response, UploadFile, status

from fsrs_cards_api.modules.media.errors import MediaTooLarge
from fsrs_cards_api.modules.media.imageinfo import MAX_MEDIA_BYTES
from fsrs_cards_api.modules.media.models import (
    MediaFile,
    MediaListResult,
    MediaMetadata,
)
from fsrs_cards_api.modules.media.schemas import (
    MediaListItemOut,
    MediaListOut,
    MediaOut,
)
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["media"])

UserDep = LocalUserDep


def _service(context: ContextDep) -> MediaService:
    return context.media_service


ServiceDep = Annotated[MediaService, Depends(_service)]

_CACHE_CONTROL = "private, max-age=0, must-revalidate"


def _media_out(record: MediaMetadata) -> MediaOut:
    return MediaOut(
        media_id=record.media_id,
        original_name=record.original_name,
        mime_type=record.mime_type,  # type: ignore[arg-type]
        byte_size=record.byte_size,
        width=record.width,
        height=record.height,
        created_at=record.created_at,
    )


def _list_out(result: MediaListResult) -> MediaListOut:
    return MediaListOut(
        items=[
            MediaListItemOut(
                **_media_out(item).model_dump(),
                usage_count=item.usage_count,
            )
            for item in result.items
        ],
        total_bytes=result.total_bytes,
    )


@router.post(
    "/media",
    response_model=MediaOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_media(
    user_id: UserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="PNG, JPEG, or WebP image")],
) -> MediaOut:
    data = await file.read(MAX_MEDIA_BYTES + 1)
    if len(data) > MAX_MEDIA_BYTES:
        raise MediaTooLarge(MAX_MEDIA_BYTES)
    return _media_out(service.upload(user_id, data, file.filename))


@router.get("/media", response_model=MediaListOut)
def list_media(user_id: UserDep, service: ServiceDep) -> MediaListOut:
    return _list_out(service.list_media(user_id))


@router.get(
    "/media/{media_id}/content",
    response_class=Response,
    responses={
        200: {
            "content": {
                "image/png": {},
                "image/jpeg": {},
                "image/webp": {},
            }
        },
        304: {"description": "Not modified"},
        404: {"description": "Not found"},
    },
)
def media_content(
    media_id: UUID,
    user_id: UserDep,
    service: ServiceDep,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    record: MediaFile = service.get_content(user_id, media_id)
    etag = f'"{record.sha256}"'
    headers = {
        "ETag": etag,
        "Cache-Control": _CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff",
    }
    if if_none_match is not None:
        candidates = {part.strip() for part in if_none_match.split(",")}
        if etag in candidates or "*" in candidates:
            return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return Response(
        content=record.content,
        media_type=record.mime_type,
        headers=headers,
    )


@router.delete(
    "/media/{media_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"description": "Not found"}, 409: {"description": "In use"}},
)
def delete_media(media_id: UUID, user_id: UserDep, service: ServiceDep) -> Response:
    service.delete_media(user_id, media_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
