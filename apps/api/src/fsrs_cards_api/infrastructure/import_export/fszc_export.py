"""UWorld `.fszc` v3 export from one Multiple Choice note type."""

from __future__ import annotations

import hashlib
import json
import mimetypes
import re
import tempfile
import zipfile
from collections.abc import Collection, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, BinaryIO, cast
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
    note_tags,
    note_types,
    notes,
    tags,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from fsrs_cards_api.modules.content.importance import INT_TO_TIER
from fsrs_cards_api.modules.content.multiple_choice import (
    choice_letter,
    choice_number,
    choice_spec,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.archive_export import (
    ArchiveExportBundle,
)
from fsrs_cards_api.modules.import_export.errors import (
    ArchiveCancelled,
    ExportScopeError,
)
from fsrs_cards_api.modules.import_export.fszc import (
    FSZC_FORMAT,
    FSZC_FORMAT_VERSION,
)
from fsrs_cards_api.modules.import_export.note_type import note_type_document
from fsrs_cards_api.modules.import_export.progress import ProgressReporter
from fsrs_cards_api.modules.media.errors import MediaBlobMissing, MediaNotFound
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.shared.media_references import MEDIA_REF_PATTERN

_EXTENSION_FALLBACK = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
    "audio/mpeg": ".mp3",
    "audio/ogg": ".ogg",
    "audio/wav": ".wav",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
}


def _extension(mime_type: str, original_name: str) -> str:
    suffix = Path(original_name).suffix.lower()
    if suffix:
        return suffix
    guessed = mimetypes.guess_extension(mime_type)
    return guessed or _EXTENSION_FALLBACK.get(mime_type, "")


def _tags_for(
    session: Session, user_id: UserId, note_ids: Collection[UUID]
) -> dict[UUID, list[str]]:
    result: dict[UUID, list[str]] = {}
    if not note_ids:
        return result
    for note_id, name in session.execute(
        select(note_tags.c.note_id, tags.c.name)
        .join(
            tags,
            (tags.c.tag_id == note_tags.c.tag_id)
            & (tags.c.user_id == note_tags.c.user_id),
        )
        .where(
            note_tags.c.user_id == user_id,
            note_tags.c.note_id.in_(list(note_ids)),
        )
        .order_by(tags.c.name)
    ).all():
        result.setdefault(note_id, []).append(str(name))
    return result


def _check_cancel(reporter: ProgressReporter | None) -> None:
    if reporter is not None and reporter.cancelled:
        raise ArchiveCancelled()


def export_fszc(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    content_service: ContentService,
    media_service: MediaService,
    note_ids: Collection[UUID] | None,
    deck_ids: Collection[UUID] | None,
    qbank_id: str,
    year: str,
    deck_path: str | None,
    include_media: bool,
    now: datetime,
    reporter: ProgressReporter | None = None,
) -> ArchiveExportBundle:
    with session_factory() as session:
        conditions = [
            notes.c.user_id == user_id,
            notes.c.deleted_at.is_(None),
        ]
        if deck_ids is not None:
            conditions.append(notes.c.deck_id.in_(list(deck_ids)))
        rows = session.execute(
            select(notes, note_types.c.key)
            .join(
                note_types,
                note_types.c.note_type_id == notes.c.note_type_id,
            )
            .where(*conditions)
            .order_by(notes.c.created_at, notes.c.note_id)
        ).mappings().all()
        if note_ids is not None:
            wanted = set(note_ids)
            rows = [row for row in rows if row["note_id"] in wanted]
        if not rows:
            raise ExportScopeError("Choose at least one note to export.")
        type_ids = {row["note_type_id"] for row in rows}
        if len(type_ids) != 1:
            raise ExportScopeError(
                "A UWorld container can hold one note type; narrow the scope."
            )
        selected_id = next(iter(type_ids))

        note_id_list = [row["note_id"] for row in rows]
        tags_map = _tags_for(session, user_id, note_id_list)
        first_card: dict[UUID, UUID] = {}
        card_rows = session.execute(
            select(cards.c.card_id, cards.c.retention_override)
            .where(cards.c.user_id == user_id)
        ).all()
        retention = {row[0]: row[1] for row in card_rows}
        # Map each note to its first card for retention.
        for note_id, card_id in session.execute(
            select(card_definitions.c.note_id, card_definitions.c.fsrs_card_id)
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id.in_(note_id_list),
                card_definitions.c.deleted_at.is_(None),
            )
            .order_by(
                card_definitions.c.note_id, card_definitions.c.ordinal
            )
        ).all():
            first_card.setdefault(note_id, card_id)

    # Resolve the note type after the read transaction closes; the content
    # service opens its own unit of work (SQLite uses BEGIN IMMEDIATE).
    note_type = content_service.get_note_type(user_id, selected_id)
    if note_type.kind != "multiple_choice":
        raise ExportScopeError(
            "A UWorld container needs a Multiple Choice note type."
        )
    spec = choice_spec(note_type)

    media_ids: dict[UUID, tuple[str, bytes, str]] = {}
    records: list[dict[str, Any]] = []
    used_assets: dict[UUID, str] = {}
    missing_question_ids: list[tuple[str, str]] = []
    if reporter is not None:
        reporter.phase("reading", total=len(rows), processed=0)
    for index, row in enumerate(rows, start=1):
        _check_cancel(reporter)
        fields_envelope = row["fields"] or {}
        values = (
            fields_envelope.get("values")
            if isinstance(fields_envelope, Mapping)
            else None
        )
        fields = dict(values if isinstance(values, Mapping) else fields_envelope)
        for name, value in list(fields.items()):
            if not isinstance(value, str):
                fields[name] = str(value)
        if not str(fields.get("question_id") or "").strip():
            front = " ".join(
                str(fields.get("front") or "").split()
            )[:80]
            missing_question_ids.append((str(row["guid"]), front))
            if reporter is not None:
                reporter.advance(index, current=str(row["guid"]))
            continue
        if spec is not None:
            for name in spec.fields:
                if name in fields and str(fields[name]).strip():
                    number = choice_number(name)
                    if number is not None:
                        fields[name] = f"{choice_letter(number)}) {fields[name]}"
            if spec.correct_field in fields:
                letters = [
                    part.strip()
                    for part in str(fields[spec.correct_field]).split(",")
                    if part.strip()
                ]
                fields[spec.correct_field] = "".join(
                    f"({letter})" for letter in letters
                )
        referenced = {
            UUID(match.group(1))
            for value in fields.values()
            for match in MEDIA_REF_PATTERN.finditer(value)
        }
        if include_media:
            for media_id in referenced:
                if media_id in used_assets:
                    continue
                try:
                    media = media_service.get_content(user_id, media_id)
                except (MediaNotFound, MediaBlobMissing):
                    # A stale or purged reference must not abort the export;
                    # leave the media: reference unchanged in the record.
                    continue
                extension = _extension(media.mime_type, media.original_name)
                asset_path = f"media/{media.sha256}{extension}"
                used_assets[media_id] = asset_path
                media_ids[media_id] = (
                    asset_path,
                    media.content,
                    media.mime_type,
                )

        def rewrite(match: re.Match[str]) -> str:
            try:
                media_id = UUID(match.group(1))
            except ValueError:
                return match.group(0)
            asset_path = used_assets.get(media_id)
            return f"asset:{asset_path}" if asset_path else match.group(0)

        if include_media:
            fields = {
                name: MEDIA_REF_PATTERN.sub(rewrite, value)
                for name, value in fields.items()
            }
        card_id = first_card.get(row["note_id"])
        record_tags = list(
            dict.fromkeys(
                (
                    *tags_map.get(row["note_id"], []),
                    f"qbank::{qbank_id}",
                    f"year::{year}",
                )
            )
        )
        record: dict[str, Any] = {
            "guid": row["guid"],
            "fields": fields,
            "tags": record_tags,
        }
        note_importance = row["importance"]
        if note_importance is not None:
            record["importance"] = INT_TO_TIER[int(note_importance)]
        if card_id is not None and retention.get(card_id) is not None:
            record["retention"] = float(retention[card_id])
        records.append(record)
        if reporter is not None:
            reporter.advance(index, current=str(row["guid"]))

    if missing_question_ids:
        preview = "; ".join(
            f"{guid}: {front or '(no front field)'}"
            for guid, front in missing_question_ids[:5]
        )
        extra = len(missing_question_ids) - 5
        suffix = f"; and {extra} more" if extra > 0 else ""
        raise ExportScopeError(
            "Every exported record needs a non-empty question_id. "
            f"Fix these notes first: {preview}{suffix}."
        )

    if reporter is not None:
        reporter.phase(
            "media", total=len(media_ids), processed=len(media_ids)
        )
    note_type_payload = note_type_document(
        note_type, exported_at=now
    ).model_dump(mode="json")
    manifest: dict[str, Any] = {
        "format": FSZC_FORMAT,
        "format_version": FSZC_FORMAT_VERSION,
        "qbank_id": qbank_id,
        "year": year,
        "note_type": "note_type.json",
        "record_count": len(records),
        "media": [
            {
                "path": asset_path,
                "sha256": hashlib.sha256(data).hexdigest(),
                "byte_size": len(data),
                "mime_type": mime_type,
            }
            for asset_path, data, mime_type in media_ids.values()
        ],
        "generator": "fsrs_cards",
    }
    if deck_path:
        manifest["deck_path"] = deck_path

    temp = tempfile.SpooledTemporaryFile(
        max_size=16 * 1024 * 1024, mode="w+b"
    )
    try:
        with zipfile.ZipFile(
            temp,
            "w",
            compression=zipfile.ZIP_DEFLATED,
            allowZip64=True,
        ) as archive:
            written = 0
            total_entries = 2 + len(records) + len(media_ids)
            if reporter is not None:
                reporter.phase("writing", total=total_entries, processed=0)

            def advance(name: str) -> None:
                nonlocal written
                written += 1
                if reporter is not None:
                    reporter.advance(written, current=name)

            def write_json(name: str, payload: Any) -> None:
                _check_cancel(reporter)
                archive.writestr(
                    name,
                    json.dumps(
                        payload, ensure_ascii=False, indent=2, sort_keys=True
                    ).encode("utf-8"),
                )
                advance(name)

            write_json("manifest.json", manifest)
            write_json("note_type.json", note_type_payload)
            for index, record in enumerate(records, start=1):
                write_json(f"records/{index:04d}.json", record)
            for asset_path, data, _mime in media_ids.values():
                _check_cancel(reporter)
                archive.writestr(asset_path, data)
                advance(asset_path)
        size = temp.tell()
        temp.seek(0)
    except BaseException:
        temp.close()
        raise

    stamp = now.astimezone(UTC).strftime("%Y%m%d")
    return ArchiveExportBundle(
        fileobj=cast(BinaryIO, temp),
        size=size,
        filename=f"{qbank_id}_{year}_{stamp}.fszc",
        counts={"records": len(records)},
        media_included=include_media,
        media_count=len(media_ids),
        media_bytes=sum(len(data) for _path, data, _mime in media_ids.values()),
    )
