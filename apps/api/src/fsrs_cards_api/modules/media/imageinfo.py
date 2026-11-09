"""Image signature and dimension detection without an image library.

Only the header is parsed. The browser remains the decoder; this module's job
is to reject non-images, mislabeled files, and absurd dimensions before bytes
are stored.
"""

from __future__ import annotations

from dataclasses import dataclass

from .errors import InvalidMedia, UnsupportedMediaType

MAX_MEDIA_BYTES = 10 * 1024 * 1024
MAX_IMAGE_PIXELS = 50_000_000
SUPPORTED_MIME_TYPES = ("image/png", "image/jpeg", "image/webp")

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_JPEG_SOF_MARKERS = frozenset(
    {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
)


@dataclass(frozen=True, slots=True)
class ImageInfo:
    mime_type: str
    width: int
    height: int


def parse_image(data: bytes) -> ImageInfo:
    """Return the format and dimensions, or raise a media domain error."""
    if data.startswith(_PNG_SIGNATURE):
        return _parse_png(data)
    if data.startswith(b"\xff\xd8"):
        return _parse_jpeg(data)
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return _parse_webp(data)
    raise UnsupportedMediaType()


def _checked(mime_type: str, width: int, height: int) -> ImageInfo:
    if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
        raise InvalidMedia()
    return ImageInfo(mime_type=mime_type, width=width, height=height)


def _parse_png(data: bytes) -> ImageInfo:
    if len(data) < 24:
        raise InvalidMedia()
    if int.from_bytes(data[8:12], "big") != 13 or data[12:16] != b"IHDR":
        raise InvalidMedia()
    width = int.from_bytes(data[16:20], "big")
    height = int.from_bytes(data[20:24], "big")
    return _checked("image/png", width, height)


def _parse_jpeg(data: bytes) -> ImageInfo:
    index = 2
    length = len(data)
    while index < length:
        if data[index] != 0xFF:
            index += 1
            continue
        while index < length and data[index] == 0xFF:
            index += 1
        if index >= length:
            break
        marker = data[index]
        index += 1
        if marker in (0x01, 0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
            continue
        if index + 2 > length:
            raise InvalidMedia()
        segment_length = int.from_bytes(data[index : index + 2], "big")
        if segment_length < 2:
            raise InvalidMedia()
        segment_end = index + segment_length
        if segment_end > length:
            raise InvalidMedia()
        if marker in _JPEG_SOF_MARKERS:
            if segment_length < 7:
                raise InvalidMedia()
            height = int.from_bytes(data[index + 3 : index + 5], "big")
            width = int.from_bytes(data[index + 5 : index + 7], "big")
            return _checked("image/jpeg", width, height)
        if marker == 0xDA:  # Start of scan: no frame header was found.
            break
        index = segment_end
    raise InvalidMedia()


def _parse_webp(data: bytes) -> ImageInfo:
    if len(data) < 20:
        raise InvalidMedia()
    chunk = data[12:16]
    chunk_size = int.from_bytes(data[16:20], "little")
    payload_start = 20
    payload_end = payload_start + chunk_size
    if payload_end > len(data):
        raise InvalidMedia()
    payload = data[payload_start:payload_end]

    if chunk == b"VP8 ":
        if len(payload) < 10 or payload[3:6] != b"\x9d\x01\x2a":
            raise InvalidMedia()
        width = int.from_bytes(payload[6:8], "little") & 0x3FFF
        height = int.from_bytes(payload[8:10], "little") & 0x3FFF
        return _checked("image/webp", width, height)

    if chunk == b"VP8L":
        if len(payload) < 5 or payload[0] != 0x2F:
            raise InvalidMedia()
        bits = int.from_bytes(payload[1:5], "little")
        width = (bits & 0x3FFF) + 1
        height = ((bits >> 14) & 0x3FFF) + 1
        return _checked("image/webp", width, height)

    if chunk == b"VP8X":
        if len(payload) < 10:
            raise InvalidMedia()
        width = int.from_bytes(payload[4:7], "little") + 1
        height = int.from_bytes(payload[7:10], "little") + 1
        return _checked("image/webp", width, height)

    raise InvalidMedia()
