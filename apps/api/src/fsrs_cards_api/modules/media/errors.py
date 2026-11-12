"""Image media domain errors.

They map to the API error envelope in ``shared/errors.py``.
"""

from __future__ import annotations


class MediaError(Exception):
    """Base class for media-module failures."""


class UnsupportedMediaType(MediaError, ValueError):
    def __init__(self) -> None:
        super().__init__("Only PNG, JPEG, and WebP images are supported.")


class MediaTooLarge(MediaError, ValueError):
    def __init__(self, limit: int) -> None:
        super().__init__(f"Images must be {limit // (1024 * 1024)} MB or smaller.")


class InvalidMedia(MediaError, ValueError):
    def __init__(self) -> None:
        super().__init__("The image file is damaged or unreadable.")


class InvalidMediaName(MediaError, ValueError):
    def __init__(self, message: str) -> None:
        super().__init__(message)


class InvalidMediaTag(MediaError, ValueError):
    def __init__(self, message: str) -> None:
        super().__init__(message)


class MediaNotFound(MediaError, LookupError):
    def __init__(self, media_id: object) -> None:
        super().__init__("Image not found.")
        self.media_id = media_id


class MediaBlobMissing(MediaError, LookupError):
    """The metadata exists but its image file is missing from the blob root."""

    def __init__(self, storage_name: str) -> None:
        super().__init__(
            "The image file is missing from the media library. "
            "Restore the media store from a backup or re-upload the image."
        )
        self.storage_name = storage_name


class MediaInUse(MediaError, ValueError):
    def __init__(self, usage_count: int) -> None:
        super().__init__(
            f"This image is used by {usage_count} note(s) and cannot be deleted."
        )
        self.usage_count = usage_count
