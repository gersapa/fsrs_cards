"""HTTP API for the companion image media store."""

from __future__ import annotations

from typing import Annotated, cast
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    File,
    Header,
    Query,
    Response,
    UploadFile,
    status,
)

from fsrs_cards_api.modules.media.errors import MediaTooLarge
from fsrs_cards_api.modules.media.models import (
    MediaDeleteResult,
    MediaDetail,
    MediaFile,
    MediaKindFilter,
    MediaListItem,
    MediaListResult,
    MediaMetadata,
    MediaSort,
    MediaUsageFilter,
    SortDirection,
)
from fsrs_cards_api.modules.media.probe import MAX_UPLOAD_BYTES
from fsrs_cards_api.modules.media.query import MediaQuery
from fsrs_cards_api.modules.media.schemas import (
    MediaBulkDeleteOut,
    MediaBulkDeleteSchema,
    MediaBulkTagsOut,
    MediaBulkTagsSchema,
    MediaDeleteUnusedSchema,
    MediaDetailOut,
    MediaEmptyRecycleOut,
    MediaKindCountsOut,
    MediaListItemOut,
    MediaListOut,
    MediaMimeType,
    MediaOut,
    MediaPurgeOut,
    MediaRestoreOut,
    MediaTagCountOut,
    MediaTagDeleteOut,
    MediaTagDeleteSchema,
    MediaTagRenameOut,
    MediaTagRenameSchema,
    MediaTagSuggestionOut,
    MediaTagSuggestionsOut,
    MediaUpdateSchema,
    MediaUsageNoteOut,
)
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.modules.media.tag_suggestions import (
    MediaTagSuggestionOptions,
    MediaTagSuggestionService,
)
from fsrs_cards_api.modules.media.tags import normalize_tags
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["media"])

UserDep = LocalUserDep


def _service(context: ContextDep) -> MediaService:
    return context.media_service


ServiceDep = Annotated[MediaService, Depends(_service)]


def _tag_suggestion_service(context: ContextDep) -> MediaTagSuggestionService:
    return context.media_tag_suggestion_service


TagSuggestionDep = Annotated[
    MediaTagSuggestionService, Depends(_tag_suggestion_service)
]

_CACHE_CONTROL = "private, max-age=0, must-revalidate"


def _media_out(
    record: MediaMetadata,
    tags: tuple[str, ...] = (),
) -> MediaOut:
    return MediaOut(
        media_id=record.media_id,
        original_name=record.original_name,
        description=record.description,
        mime_type=cast(MediaMimeType, record.mime_type),
        kind=record.kind,
        byte_size=record.byte_size,
        width=record.width,
        height=record.height,
        duration_ms=record.duration_ms,
        tags=list(tags),
        created_at=record.created_at,
        deleted_at=record.deleted_at,
    )


def _list_item_out(item: MediaListItem) -> MediaListItemOut:
    return MediaListItemOut(
        **_media_out(item, item.tags).model_dump(),
        usage_count=item.usage_count,
    )


def _list_out(result: MediaListResult) -> MediaListOut:
    return MediaListOut(
        items=[_list_item_out(item) for item in result.items],
        total=result.total,
        offset=result.offset,
        limit=result.limit,
        total_bytes=result.total_bytes,
        unused_count=result.unused_count,
        kind_counts=MediaKindCountsOut(
            all=result.kind_counts.all,
            image=result.kind_counts.image,
            audio=result.kind_counts.audio,
            video=result.kind_counts.video,
        ),
        tag_counts=[
            MediaTagCountOut(tag=item.tag, count=item.count)
            for item in result.tag_counts
        ],
        recycled_count=result.recycled_count,
    )


def _detail_out(detail: MediaDetail) -> MediaDetailOut:
    return MediaDetailOut(
        **_list_item_out(detail.item).model_dump(),
        used_by=[
            MediaUsageNoteOut(
                note_id=reference.note_id,
                title=reference.title,
                deck_id=reference.deck_id,
                deck_path=reference.deck_path,
                updated_at=reference.updated_at,
            )
            for reference in detail.used_by
        ],
        used_by_truncated=detail.used_by_truncated,
    )


def _delete_out(result: MediaDeleteResult) -> MediaBulkDeleteOut:
    return MediaBulkDeleteOut(
        deleted=list(result.deleted),
        in_use=list(result.in_use),
        missing=list(result.missing),
    )


@router.post(
    "/media",
    response_model=MediaOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_media(
    user_id: UserDep,
    service: ServiceDep,
    file: Annotated[
        UploadFile,
        File(
            description=(
                "PNG, JPEG, WebP, or SVG image; MP4 video; or MP3, WAV, M4A, "
                "AAC, OGG, or FLAC audio"
            )
        ),
    ],
) -> MediaOut:
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise MediaTooLarge(MAX_UPLOAD_BYTES)
    return _media_out(service.upload(user_id, data, file.filename))


@router.get("/media", response_model=MediaListOut)
def list_media(
    user_id: UserDep,
    service: ServiceDep,
    kind: MediaKindFilter = "all",
    usage: MediaUsageFilter = "all",
    q: Annotated[str, Query(max_length=200)] = "",
    tags: Annotated[list[str] | None, Query()] = None,
    deleted: Annotated[bool, Query()] = False,
    sort: MediaSort = "created",
    direction: SortDirection = "desc",
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> MediaListOut:
    return _list_out(
        service.list_media(
            user_id,
            MediaQuery(
                kind=kind,
                usage=usage,
                q=q,
                tags=normalize_tags(tags or ()),
                deleted=deleted,
                sort=sort,
                direction=direction,
                limit=limit,
                offset=offset,
            ),
        )
    )


@router.get("/media/tags", response_model=list[MediaTagCountOut])
def list_media_tags(
    user_id: UserDep,
    service: ServiceDep,
) -> list[MediaTagCountOut]:
    return [
        MediaTagCountOut(tag=item.tag, count=item.count)
        for item in service.list_tags(user_id)
    ]


@router.post("/media/tags/rename", response_model=MediaTagRenameOut)
def rename_media_tag(
    payload: MediaTagRenameSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> MediaTagRenameOut:
    return MediaTagRenameOut(
        affected=service.rename_tag(user_id, payload.from_tag, payload.to_tag)
    )


@router.post("/media/tags/delete", response_model=MediaTagDeleteOut)
def delete_media_tag(
    payload: MediaTagDeleteSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> MediaTagDeleteOut:
    return MediaTagDeleteOut(affected=service.delete_tag(user_id, payload.tag))


@router.patch("/media/{media_id}", response_model=MediaDetailOut)
def update_media(
    media_id: UUID,
    payload: MediaUpdateSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> MediaDetailOut:
    return _detail_out(
        service.update_media(
            user_id,
            media_id,
            original_name=payload.original_name,
            tags=payload.tags,
            description=payload.description,
            description_set="description" in payload.model_fields_set,
        )
    )


@router.post("/media/bulk-tags", response_model=MediaBulkTagsOut)
def bulk_tag_media(
    payload: MediaBulkTagsSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> MediaBulkTagsOut:
    result = service.bulk_tags(
        user_id,
        payload.media_ids,
        add=payload.add,
        remove=payload.remove,
    )
    return MediaBulkTagsOut(
        updated=list(result.updated),
        missing=list(result.missing),
    )


@router.post("/media/restore", response_model=MediaRestoreOut)
def restore_media(
    payload: MediaBulkDeleteSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> MediaRestoreOut:
    result = service.restore_media(user_id, payload.media_ids)
    return MediaRestoreOut(
        restored=list(result.restored),
        missing=list(result.missing),
    )


@router.post("/media/purge", response_model=MediaPurgeOut)
def purge_media(
    payload: MediaBulkDeleteSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> MediaPurgeOut:
    result = service.purge_media(user_id, payload.media_ids)
    return MediaPurgeOut(
        purged=list(result.purged),
        in_use=list(result.in_use),
        missing=list(result.missing),
    )


@router.post("/media/recycle/empty", response_model=MediaEmptyRecycleOut)
def empty_media_recycle(
    user_id: UserDep,
    service: ServiceDep,
) -> MediaEmptyRecycleOut:
    result = service.empty_recycle(user_id)
    return MediaEmptyRecycleOut(
        purged=list(result.purged),
        in_use=list(result.in_use),
    )


@router.get(
    "/media/{media_id}/tag-suggestions",
    response_model=MediaTagSuggestionsOut,
)
def media_tag_suggestions(
    media_id: UUID,
    user_id: UserDep,
    service: TagSuggestionDep,
    limit: Annotated[int, Query(ge=1, le=20)] = 8,
    semantic: bool = True,
    semantic_min_score: Annotated[float, Query(ge=0.0, le=1.0)] = 0.30,
    semantic_limit: Annotated[int, Query(ge=0, le=5)] = 2,
    note_limit: Annotated[int, Query(ge=1, le=10)] = 5,
) -> MediaTagSuggestionsOut:
    result = service.suggest(
        user_id,
        media_id,
        options=MediaTagSuggestionOptions(
            limit=limit,
            semantic=semantic,
            semantic_min_score=semantic_min_score,
            semantic_limit=semantic_limit,
            note_limit=note_limit,
        ),
    )
    return MediaTagSuggestionsOut(
        items=[
            MediaTagSuggestionOut(
                tag=item.tag,
                score=item.score,
                support=item.support,
                tier=item.tier,
                reason=item.reason,
            )
            for item in result.items
        ],
        mode=result.mode,
        indexed=result.indexed,
        total=result.total,
        coverage=result.coverage,
    )


@router.get("/media/{media_id}", response_model=MediaDetailOut)
def get_media(
    media_id: UUID,
    user_id: UserDep,
    service: ServiceDep,
    include_deleted: Annotated[bool, Query()] = False,
) -> MediaDetailOut:
    return _detail_out(
        service.get_detail(
            user_id,
            media_id,
            include_deleted=include_deleted,
        )
    )


@router.post("/media/bulk-delete", response_model=MediaBulkDeleteOut)
def bulk_delete_media(
    payload: MediaBulkDeleteSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> MediaBulkDeleteOut:
    return _delete_out(service.bulk_delete(user_id, payload.media_ids))


@router.post("/media/delete-unused", response_model=MediaBulkDeleteOut)
def delete_unused_media(
    payload: MediaDeleteUnusedSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> MediaBulkDeleteOut:
    return _delete_out(
        service.delete_unused(
            user_id,
            kind=payload.kind,
            query=payload.q,
            tags=payload.tags,
        )
    )


@router.get(
    "/media/{media_id}/content",
    response_class=Response,
    responses={
        200: {
            "content": {
                "image/png": {},
                "image/jpeg": {},
                "image/webp": {},
                "image/svg+xml": {},
                "video/mp4": {},
                "audio/mpeg": {},
                "audio/wav": {},
                "audio/mp4": {},
                "audio/aac": {},
                "audio/ogg": {},
                "audio/flac": {},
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
    if record.mime_type == "image/svg+xml":
        # SVGs are rendered only through <img>, where scripts never run. The
        # policy also protects a direct navigation or a downloaded copy.
        headers["Content-Security-Policy"] = (
            "default-src 'none'; img-src data:; style-src 'unsafe-inline'; "
            "font-src data:; script-src 'none'; object-src 'none'; "
            "frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
        )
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
